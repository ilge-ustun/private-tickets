"use client";
import { useCallback, useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { Identity } from "@semaphore-protocol/identity";
import { bigIntToBytes32, decodeInvite, toHex, type Invite } from "@ptix/protocol";
import { Card, CopyButton, errMsg, short, Status, type StatusT } from "@/components/ui";
import { fetchGroup } from "@/lib/chain";
import { addToList, forgetIdentity, loadIdentity, readList, saveIdentity } from "@/lib/local";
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

  const commitmentHex = identity ? toHex(bigIntToBytes32(identity.commitment)) : "";

  const refreshMemberships = useCallback(async () => {
    if (!identity) return setMemberships([]);
    const groups = readList(JOINED);
    const out = await Promise.all(
      groups.map(async (group): Promise<Membership> => {
        try {
          const g = await fetchGroup(new PublicKey(group));
          return { group, state: g.commitments.some((c) => toHex(c) === commitmentHex) ? "member" : "pending" };
        } catch {
          return { group, state: "missing" };
        }
      }),
    );
    setMemberships(out);
  }, [identity, commitmentHex]);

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
    if (!identity || !invite) return;
    setStatus({ kind: "busy", text: "Sending your commitment to the issuer's list…" });
    try {
      const res = await callFunction("join", {
        group: invite.group.toBase58(),
        nonce: toHex(invite.nonce),
        sig: toHex(invite.sig),
        commitment: commitmentHex,
      });
      // A 409 means the invite or this identity was already used; it's fine if the stored request is ours.
      const ours = res.status === 409 && (await joinRequests(invite.group)).some((r) => r.commitment === commitmentHex);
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

  return (
    <>
      <h1>Join a group</h1>
      <p className="lead">
        Your identity is a secret kept in this browser. Only its <em>commitment</em>, a public fingerprint, is sent to
        the issuer and later stored on-chain.
      </p>
      <Status s={status} />

      {invite && (
        <Card title="Invite">
          <p>
            You&apos;re invited to group <code>{short(invite.group.toBase58(), 6)}</code>.
          </p>
          {identity ? (
            <button type="button" onClick={redeem} disabled={status?.kind === "busy"}>
              Request to join
            </button>
          ) : (
            <p className="hint">Create an identity below first, then request to join.</p>
          )}
        </Card>
      )}

      <Card title="Your identity">
        {identity ? (
          <>
            <p>
              Commitment: <code title={commitmentHex}>{short(commitmentHex, 8)}</code>
            </p>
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
            <h3>…or import a backup</h3>
            <textarea rows={2} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder="Paste an exported identity" />
            <p>
              <button type="button" className="secondary small" onClick={doImport} disabled={!importText.trim()}>
                Import
              </button>
            </p>
          </>
        )}
      </Card>

      {identity && memberships.length > 0 && (
        <Card
          title="Your groups"
          aside={
            <button type="button" className="secondary small" onClick={refreshMemberships}>
              Refresh
            </button>
          }
        >
          <table>
            <tbody>
              {memberships.map((m) => (
                <tr key={m.group}>
                  <td>
                    <code>{short(m.group, 6)}</code>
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
          <p className="muted">
            Once you&apos;re admitted, open an event link from your group to RSVP.
          </p>
        </Card>
      )}
    </>
  );
}
