"use client";
import { useCallback, useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { Identity } from "@semaphore-protocol/identity";
import { decodeInvite, toHex, type Invite } from "@ptix/protocol";
import { CopyButton, errMsg, GroupName, short, Status, Step, type StatusT } from "@/components/ui";
import { fetchGroup } from "@/lib/chain";
import { addToList, commitmentHexOf, forgetIdentity, identityForGroup, loadIdentity, readList, saveIdentity } from "@/lib/local";
import { callFunction, joinRequests } from "@/lib/supabase";

const JOINED = "ptix:groups:joined";
type Membership = { group: string; state: "member" | "pending" | "missing" };

export default function JoinPage() {
  const [ready, setReady] = useState(false);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [status, setStatus] = useState<StatusT>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [showSecret, setShowSecret] = useState(false);
  const [importText, setImportText] = useState("");

  useEffect(() => {
    setIdentity(loadIdentity());
    const m = window.location.hash.match(/inv=([A-Za-z0-9_-]+)/);
    if (m) {
      try {
        setInvite(decodeInvite(m[1]));
      } catch {
        setStatus({ kind: "error", text: "This invite link is damaged. Ask the issuer for a new one." });
      }
    }
    setReady(true);
  }, []);

  // The commitment this identity sends to the invite's group: each group gets its own (see identityForGroup).
  const [inviteCommitment, setInviteCommitment] = useState("");
  useEffect(() => {
    setInviteCommitment("");
    if (!identity || !invite) return;
    fetchGroup(invite.group)
      .then((g) => g.commitments)
      .catch(() => [])
      .then((known) => setInviteCommitment(commitmentHexOf(identityForGroup(identity, invite.group, known))));
  }, [identity, invite]);

  const refreshMemberships = useCallback(async () => {
    if (!identity) return setMemberships([]);
    const groups = readList(JOINED);
    const out = await Promise.all(
      groups.map(async (group): Promise<Membership> => {
        try {
          const g = await fetchGroup(new PublicKey(group));
          const mine = commitmentHexOf(identityForGroup(identity, group, g.commitments));
          return { group, state: g.commitments.some((c) => toHex(c) === mine) ? "member" : "pending" };
        } catch {
          return { group, state: "missing" };
        }
      }),
    );
    setMemberships(out);
  }, [identity]);

  useEffect(() => {
    refreshMemberships();
  }, [refreshMemberships]);

  const create = () => {
    const id = new Identity();
    saveIdentity(id);
    setIdentity(id);
  };

  const doImport = () => {
    try {
      const id = Identity.import(importText.trim());
      saveIdentity(id);
      setIdentity(id);
      setImportText("");
      setStatus({ kind: "ok", text: "Identity imported." });
    } catch {
      setStatus({ kind: "error", text: "That isn't an exported identity." });
    }
  };

  const forget = () => {
    if (!confirm("Forget this identity? Without a backup you can't prove membership again, and the issuer has to admit a new one.")) return;
    forgetIdentity();
    setIdentity(null);
    setShowSecret(false);
  };

  const redeem = async () => {
    if (!identity || !invite || !inviteCommitment) return;
    setStatus({ kind: "busy", text: "Sending your commitment to the issuer's list…" });
    try {
      const res = await callFunction("join", {
        group: invite.group.toBase58(),
        nonce: toHex(invite.nonce),
        sig: toHex(invite.sig),
        commitment: inviteCommitment,
      });
      // A 409 means the invite or this identity was already used; it's fine if the stored request is ours
      // (also one sent before per-group identities, with the master commitment).
      const mineHex = [inviteCommitment, commitmentHexOf(identity)];
      const ours = res.status === 409 && (await joinRequests(invite.group)).some((r) => mineHex.includes(r.commitment));
      if (res.status === 200 || ours) {
        addToList(JOINED, invite.group.toBase58());
        history.replaceState(null, "", window.location.pathname);
        setInvite(null);
        setStatus({ kind: "ok", text: "Request sent. Once the issuer admits you, you can RSVP to this group's events." });
        refreshMemberships();
      } else {
        setStatus({ kind: "error", text: res.error ?? `join failed (${res.status})` });
      }
    } catch (e) {
      setStatus({ kind: "error", text: errMsg(e) });
    }
  };

  if (!ready) return <p className="muted">Loading…</p>;

  // The three steps, in the order you do them.
  const requested = memberships.length > 0;
  const admitted = memberships.some((m) => m.state === "member");
  const step1 = identity ? "done" : "current";
  const step2 = !identity ? "todo" : invite || !requested ? "current" : "done";
  const step3 = admitted ? "done" : requested ? "current" : "todo";

  return (
    <>
      <h1>Join a group</h1>
      <p className="lead">
        Your identity is a secret kept in this browser. Only a <em>commitment</em>, a public fingerprint, is sent to
        the issuer and later stored on-chain. Every group gets a different one, so two groups can&apos;t compare their
        member lists to find you.
      </p>
      <Status s={status} />

      <Step n={1} title="Create your identity" state={step1}>
        {identity ? (
          <>
            <p className="muted">Your identity is ready. One backup covers every group you join.</p>
            <div className="row">
              <button type="button" className="secondary small" onClick={() => setShowSecret((s) => !s)}>
                {showSecret ? "Hide backup" : "Back up"}
              </button>
              <button type="button" className="danger small" onClick={forget}>
                Forget
              </button>
            </div>
            {showSecret && (
              <div className="hint">
                <p>
                  This is your secret. Anyone with it can RSVP as you. Keep it in a password manager; never send it to
                  anyone.
                </p>
                <div className="row">
                  <code>{identity.export()}</code>
                  <CopyButton text={identity.export()} />
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <button type="button" onClick={create}>
              Create identity
            </button>
            <details className="import">
              <summary className="muted">I already have one: import a backup</summary>
              <textarea rows={2} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder="Paste an exported identity" />
              <p>
                <button type="button" className="secondary small" onClick={doImport} disabled={!importText.trim()}>
                  Import
                </button>
              </p>
            </details>
          </>
        )}
      </Step>

      <Step n={2} title="Request to join" state={step2}>
        {invite ? (
          <>
            <p>
              You&apos;re invited to <GroupName group={invite.group} />.
              {inviteCommitment && (
                <>
                  {" "}
                  Your commitment for this group: <code title={inviteCommitment}>{short(inviteCommitment, 8)}</code>
                </>
              )}
            </p>
            <button type="button" onClick={redeem} disabled={!identity || !inviteCommitment || status?.kind === "busy"}>
              Request to join
            </button>
            {!identity && <p className="muted">Create your identity first (step 1).</p>}
          </>
        ) : requested ? (
          <p className="muted">
            Your request reached the issuer{memberships.length > 1 ? ` of ${memberships.length} groups` : ""}. Have another
            invite? Open its link in this browser.
          </p>
        ) : (
          <p className="muted">Open the invite link your issuer sent you, in this browser.</p>
        )}
      </Step>

      <Step n={3} title="Get admitted" state={step3}>
        {requested ? (
          <>
            <table>
              <tbody>
                {memberships.map((m) => (
                  <tr key={m.group}>
                    <td>
                      <GroupName group={m.group} />
                    </td>
                    <td>
                      {m.state === "member" ? (
                        <span className="pill ok">admitted</span>
                      ) : m.state === "pending" ? (
                        <span className="pill">waiting for the issuer</span>
                      ) : (
                        <span className="pill err">group not found</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="row">
              <button type="button" className="secondary small" onClick={refreshMemberships}>
                Refresh
              </button>
              <span className="muted">
                {admitted ? "You're in. Open an event link from your group to RSVP." : "The issuer admits you; check back here."}
              </span>
            </p>
          </>
        ) : (
          <p className="muted">The issuer admits you; this page shows when you&apos;re in.</p>
        )}
      </Step>
    </>
  );
}
