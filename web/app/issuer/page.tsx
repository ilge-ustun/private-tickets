"use client";
import { useCallback, useEffect, useState } from "react";
import { Keypair, PublicKey } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import QRCode from "qrcode";
import {
  addMembersInstruction,
  bytesToBigInt,
  createGroupInstructions,
  encodeInvite,
  fromHex,
  GROUP_ACCOUNT_SIZE,
  groupNameProblem,
  inviteMessage,
  MAX_GROUP_NAME_LEN,
  removeMemberInstruction,
  setGroupNameInstruction,
  toHex,
  type GroupAccount,
} from "@ptix/protocol";
import { Card, CopyButton, errMsg, KeyCard, short, Status, type StatusT } from "@/components/ui";
import { explorerAddress, explorerTx } from "@/lib/config";
import { connection, fetchGroup, groupNames, groupsByIssuer, leavesOf, rootMatches, rootOf, sendTx } from "@/lib/chain";
import { addToList, loadOrCreateKeypair, readList } from "@/lib/local";
import { joinRequests, type JoinRequest } from "@/lib/supabase";

/** add_members with 25 commitments is about 1,050 bytes, under Solana's 1,232-byte transaction limit. */
const ADMIT_CHUNK = 25;

export default function IssuerPage() {
  const [kp, setKp] = useState<Keypair | null>(null);
  const [groups, setGroups] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [names, setNames] = useState<Map<string, string | null>>(new Map());
  const [newName, setNewName] = useState<string | null>(null); // null: the "new group" form is closed
  const [status, setStatus] = useState<StatusT>(null);

  useEffect(() => setKp(loadOrCreateKeypair("issuer")), []);

  const loadGroups = useCallback(async () => {
    if (!kp) return;
    const found = (await groupsByIssuer(kp.publicKey)).map((g) => g.toBase58());
    const all = [...new Set([...found, ...readList("ptix:groups:issued")])];
    setGroups(all);
    setSelected((s) => s ?? all[0] ?? null);
    setNames(await groupNames(all.map((g) => new PublicKey(g))));
  }, [kp]);

  useEffect(() => {
    loadGroups().catch((e) => setStatus({ kind: "error", text: `Could not list groups: ${errMsg(e)}` }));
  }, [loadGroups]);

  const createGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kp || newName === null) return;
    const name = newName.trim();
    const problem = groupNameProblem(name);
    if (problem) return setStatus({ kind: "error", text: `Group name: ${problem}.` });
    const groupKp = Keypair.generate();
    try {
      const lamports = await connection().getMinimumBalanceForRentExemption(GROUP_ACCOUNT_SIZE);
      setStatus({ kind: "busy", text: `Creating "${name}" (${(lamports / 1e9).toFixed(4)} SOL of rent, kept in the account)…` });
      // One transaction: create the group account, initialize it, and give it its name.
      const ixs = [
        ...createGroupInstructions({ issuer: kp.publicKey, group: groupKp.publicKey, lamports }),
        setGroupNameInstruction({ issuer: kp.publicKey, group: groupKp.publicKey, name }),
      ];
      const sig = await sendTx(ixs, kp, [groupKp]);
      const g = groupKp.publicKey.toBase58();
      addToList("ptix:groups:issued", g);
      setGroups((gs) => [...new Set([...gs, g])]);
      setNames((m) => new Map(m).set(g, name));
      setSelected(g);
      setNewName(null);
      setStatus({ kind: "ok", text: `Group "${name}" created.`, href: explorerTx(sig) });
    } catch (e) {
      setStatus({ kind: "error", text: `Could not create the group: ${errMsg(e)}` });
    }
  };

  return (
    <>
      <h1>Issuer</h1>
      <p className="lead">
        You decide who belongs to the group. You see commitments, never what members do with them: an RSVP can&apos;t be
        traced back to a commitment.
      </p>
      <KeyCard title="Issuer key" keypair={kp} purpose="It pays for the group account and signs invites and member updates." minSol={groups.length ? 0.01 : 0.2} />
      <Status s={status} />

      <Card
        title="Your groups"
        aside={
          <button type="button" className="small" onClick={() => setNewName((n) => (n === null ? "" : null))} disabled={!kp || status?.kind === "busy"}>
            {newName === null ? "New group" : "Cancel"}
          </button>
        }
      >
        {newName !== null && (
          <form onSubmit={createGroup} className="row" style={{ marginBottom: 14 }}>
            <label style={{ flex: 1, minWidth: 220 }}>
              Group name
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={MAX_GROUP_NAME_LEN}
                placeholder="Solana builders Lisbon"
                autoFocus
                required
              />
            </label>
            <button type="submit" disabled={status?.kind === "busy" || !newName.trim()}>
              Create group
            </button>
          </form>
        )}
        {groups.length === 0 ? (
          <p className="muted">No groups yet.</p>
        ) : (
          <>
            <div className="row">
              {groups.map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={g === selected}
                  className={g === selected ? "small" : "secondary small"}
                  onClick={() => {
                    setSelected(g);
                    requestAnimationFrame(() => document.getElementById("group-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }));
                  }}
                >
                  {g === selected ? "✓ " : ""}
                  {names.get(g) ?? short(g, 5)}
                </button>
              ))}
            </div>
            <p className="hint">The selected group is below: its invites, join requests and members.</p>
          </>
        )}
      </Card>

      {kp && selected && (
        <div id="group-panel">
          <GroupPanel
            key={selected}
            issuer={kp}
            group={new PublicKey(selected)}
            name={names.get(selected) ?? null}
            onRenamed={(n) => setNames((m) => new Map(m).set(selected, n))}
          />
        </div>
      )}
    </>
  );
}

function GroupPanel({
  issuer,
  group,
  name,
  onRenamed,
}: {
  issuer: Keypair;
  group: PublicKey;
  name: string | null;
  onRenamed: (name: string) => void;
}) {
  const [draft, setDraft] = useState(name ?? "");
  const [g, setG] = useState<GroupAccount | null>(null);
  const [pending, setPending] = useState<JoinRequest[]>([]);
  const [invite, setInvite] = useState<{ link: string; qr: string } | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [status, setStatus] = useState<StatusT>(null);
  const removedKey = `ptix:removed:${group.toBase58()}`;

  const load = useCallback(async () => {
    const ga = await fetchGroup(group);
    setG(ga);
    setVerified(null);
    const known = new Set([...ga.commitments.map(toHex), ...readList(removedKey)]);
    try {
      setPending((await joinRequests(group)).filter((r) => !known.has(r.commitment)));
    } catch (e) {
      setStatus({ kind: "error", text: errMsg(e) });
    }
  }, [group, removedKey]);

  useEffect(() => {
    load().catch((e) => setStatus({ kind: "error", text: errMsg(e) }));
  }, [load]);

  const newInvite = async () => {
    const nonce = crypto.getRandomValues(new Uint8Array(16));
    const sig = ed25519.sign(inviteMessage(group.toBytes(), nonce), issuer.secretKey.slice(0, 32));
    const link = `${window.location.origin}/join#inv=${encodeInvite({ group, nonce, sig })}`;
    setInvite({ link, qr: await QRCode.toDataURL(link, { margin: 1, width: 400 }) });
  };

  const admit = async () => {
    if (!g) return;
    const leaves = leavesOf(g);
    try {
      for (let i = 0; i < pending.length; i += ADMIT_CHUNK) {
        const chunk = pending.slice(i, i + ADMIT_CHUNK).map((r) => fromHex(r.commitment));
        leaves.push(...chunk.map(bytesToBigInt));
        setStatus({ kind: "busy", text: `Admitting ${Math.min(i + ADMIT_CHUNK, pending.length)} of ${pending.length}…` });
        const sig = await sendTx([addMembersInstruction({ issuer: issuer.publicKey, group, commitments: chunk, newRoot: rootOf(leaves) })], issuer);
        setStatus({ kind: "ok", text: `Admitted ${Math.min(i + ADMIT_CHUNK, pending.length)}. The group has a new root.`, href: explorerTx(sig) });
      }
      await load();
    } catch (e) {
      setStatus({ kind: "error", text: `Could not admit: ${errMsg(e)}` });
      await load().catch(() => {});
    }
  };

  const remove = async (index: number) => {
    if (!g || !confirm(`Remove member #${index}? New proofs won't include them. The previous root stays valid for 15 more minutes, so for that time they could still RSVP.`)) return;
    const leaves = leavesOf(g);
    const removed = toHex(g.commitments[index]);
    leaves[index] = 0n;
    try {
      setStatus({ kind: "busy", text: `Removing member #${index}…` });
      const sig = await sendTx([removeMemberInstruction({ issuer: issuer.publicKey, group, index, newRoot: rootOf(leaves) })], issuer);
      addToList(removedKey, removed);
      setStatus({ kind: "ok", text: `Member #${index} removed.`, href: explorerTx(sig) });
      await load();
    } catch (e) {
      setStatus({ kind: "error", text: `Could not remove: ${errMsg(e)}` });
    }
  };

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = draft.trim();
    const problem = groupNameProblem(n);
    if (problem) return setStatus({ kind: "error", text: `Group name: ${problem}.` });
    try {
      setStatus({ kind: "busy", text: `Saving the name "${n}" on Solana…` });
      const sig = await sendTx([setGroupNameInstruction({ issuer: issuer.publicKey, group, name: n })], issuer);
      onRenamed(n);
      setDraft(n);
      setStatus({ kind: "ok", text: "Name saved. Members see it on their invite; hosts and sponsors on the event.", href: explorerTx(sig) });
    } catch (err) {
      setStatus({ kind: "error", text: `Could not save the name: ${errMsg(err)}` });
    }
  };

  if (!g) return <Card title="Group">Loading…</Card>;
  const active = g.commitments.filter((c) => c.some((b) => b !== 0)).length;

  return (
    <>
      <Card
        title={name ?? `Group ${short(group.toBase58(), 5)}`}
        aside={
          <button type="button" className="secondary small" onClick={() => load()}>
            Refresh
          </button>
        }
      >
        {!name && <p className="hint">Give this group a name: members see it on their invite, hosts and sponsors on each event.</p>}
        <form onSubmit={saveName} className="row">
          <label style={{ flex: 1, minWidth: 220 }}>
            Name
            <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_GROUP_NAME_LEN} placeholder="Solana builders Lisbon" />
          </label>
          <button type="submit" className={name ? "secondary small" : "small"} disabled={status?.kind === "busy" || !draft.trim() || draft.trim() === name}>
            {name ? "Rename" : "Save name"}
          </button>
        </form>
        <p>
          <a className="mono" href={explorerAddress(group.toBase58())} target="_blank" rel="noreferrer">
            {group.toBase58()}
          </a>{" "}
          <CopyButton text={group.toBase58()} />
        </p>
        <p>
          <strong>{active}</strong> member{active === 1 ? "" : "s"} · current root <code>{short(toHex(g.currentRoot), 6)}</code>
        </p>
        <div className="row">
          <button type="button" className="secondary small" onClick={() => setVerified(rootMatches(g))}>
            Verify root
          </button>
          {verified === true && <span className="pill ok">root = hash of the {g.memberCount} stored leaves</span>}
          {verified === false && <span className="pill err">root does not match the stored leaves</span>}
        </div>
        <Status s={status} />
      </Card>

      <Card
        title="Invite someone"
        aside={
          <button type="button" className="small" onClick={newInvite}>
            {invite ? "Another link" : "Create link"}
          </button>
        }
      >
        <p className="muted">Each link works once. It's signed by your key, so the join service can check it without any login.</p>
        {invite && (
          <div className="row" style={{ alignItems: "flex-start" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="qr" src={invite.qr} alt="QR code of the invite link" />
            <div style={{ flex: 1, minWidth: 200 }}>
              <code>{invite.link}</code>
              <p>
                <CopyButton text={invite.link} label="Copy link" />
              </p>
            </div>
          </div>
        )}
      </Card>

      <Card
        title={`Waiting to be admitted (${pending.length})`}
        aside={
          <button type="button" className="small" onClick={admit} disabled={pending.length === 0 || status?.kind === "busy"}>
            Admit all
          </button>
        }
      >
        {pending.length === 0 ? (
          <p className="muted">No requests. Send an invite link.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Commitment</th>
                <th>Asked</th>
              </tr>
            </thead>
            <tbody>
              {pending.map((r) => (
                <tr key={r.commitment}>
                  <td>
                    <code>{short(r.commitment, 8)}</code>
                  </td>
                  <td className="muted">{new Date(r.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Members (on-chain)">
        {g.memberCount === 0 ? (
          <p className="muted">Nobody yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Commitment</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {g.commitments.map((c, i) => {
                const zero = c.every((b) => b === 0);
                return (
                  <tr key={i}>
                    <td>{i}</td>
                    <td>{zero ? <span className="muted">removed</span> : <code>{short(toHex(c), 8)}</code>}</td>
                    <td style={{ textAlign: "right" }}>
                      {!zero && (
                        <button type="button" className="danger small" onClick={() => remove(i)} disabled={status?.kind === "busy"}>
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
