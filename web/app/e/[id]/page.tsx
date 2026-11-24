"use client";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import type { Identity } from "@semaphore-protocol/identity";
import {
  bigIntToBytes32,
  msgRsvpRaw,
  proofToBytes,
  scopeRaw,
  toHex,
  TREE_DEPTH,
  type EventAccount,
  type GroupAccount,
} from "@ptix/protocol";
import { Card, errMsg, short, Status, type StatusT } from "@/components/ui";
import { ARTIFACTS, explorerAddress, explorerTx } from "@/lib/config";
import { fetchEvent, fetchGroup, leavesOf, rootMatches, semaphoreGroup } from "@/lib/chain";
import { loadIdentity, readValue, writeValue } from "@/lib/local";
import { callFunction } from "@/lib/supabase";

async function fetchBytes(path: string): Promise<Uint8Array> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`could not download ${path} (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

export default function EventPage() {
  const params = useParams<{ id: string }>();
  const [eventPk, setEventPk] = useState<PublicKey | null>(null);
  const [ev, setEv] = useState<EventAccount | null>(null);
  const [group, setGroup] = useState<GroupAccount | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [mySig, setMySig] = useState<string | null>(null);
  const [provedIn, setProvedIn] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [status, setStatus] = useState<StatusT>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));

  const load = useCallback(async () => {
    let pk: PublicKey;
    try {
      pk = new PublicKey(params.id);
    } catch {
      return setLoadError("This isn't an event address.");
    }
    setEventPk(pk);
    try {
      const e = await fetchEvent(pk);
      setEv(e);
      setGroup(await fetchGroup(e.group));
      setNow(Math.floor(Date.now() / 1000));
    } catch (e) {
      setLoadError(errMsg(e));
    }
  }, [params.id]);

  useEffect(() => {
    setIdentity(loadIdentity());
    setMySig(readValue(`ptix:rsvp:${params.id}`));
    load();
  }, [load, params.id]);

  const commitmentHex = identity ? toHex(bigIntToBytes32(identity.commitment)) : "";
  const isMember = !!group && !!identity && group.commitments.some((c) => toHex(c) === commitmentHex);

  const rsvp = async () => {
    if (!identity || !eventPk || !ev) return;
    try {
      setStatus({ kind: "busy", text: "Downloading the proving files (about 4 MB, once)…" });
      const [{ generateProof }, wasm, zkey] = await Promise.all([
        import("@semaphore-protocol/proof"),
        fetchBytes(ARTIFACTS.wasm),
        fetchBytes(ARTIFACTS.zkey),
      ]);

      // Use the group as it is on-chain right now, and check the posted root matches its leaves.
      const g = await fetchGroup(ev.group);
      if (!rootMatches(g)) throw new Error("the group's posted root doesn't match its members — ask the issuer");

      setStatus({ kind: "busy", text: "Building your proof in this browser…" });
      await new Promise((r) => setTimeout(r, 50)); // let the message paint before the CPU-heavy part
      const t0 = performance.now();
      // snarkjs accepts the files' bytes as well as URLs; Semaphore's type only says string.
      const artifacts = { wasm, zkey } as unknown as { wasm: string; zkey: string };
      const proof = await generateProof(identity, semaphoreGroup(leavesOf(g)), msgRsvpRaw(), scopeRaw(eventPk.toBytes()), TREE_DEPTH, artifacts);
      const secs = ((performance.now() - t0) / 1000).toFixed(2);

      setStatus({ kind: "busy", text: `Proof built in ${secs} s. Sending it through the relayer…` });
      const res = await callFunction("relay", {
        action: "rsvp",
        event: eventPk.toBase58(),
        proof: toHex(proofToBytes(proof.points)),
        root: toHex(bigIntToBytes32(BigInt(proof.merkleTreeRoot))),
        nullifier: toHex(bigIntToBytes32(BigInt(proof.nullifier))),
      });
      if (res.status === 200 && res.sig) {
        writeValue(`ptix:rsvp:${eventPk.toBase58()}`, res.sig);
        setMySig(res.sig);
        setProvedIn(secs);
        setStatus(null);
        load();
      } else if (res.status === 409 && /already/.test(res.error ?? "")) {
        writeValue(`ptix:rsvp:${eventPk.toBase58()}`, "already");
        setMySig("already");
        setStatus({ kind: "info", text: "You had already RSVP'd to this event (the program allows one per member)." });
      } else {
        setStatus({ kind: "error", text: [res.error ?? `relay failed (${res.status})`, res.reason].filter(Boolean).join(": ") });
      }
    } catch (e) {
      setStatus({ kind: "error", text: errMsg(e) });
    }
  };

  if (loadError) return <p className="status error">{loadError}</p>;
  if (!ev || !group || !eventPk) return <p className="muted">Loading the event from devnet…</p>;

  const open = now >= ev.rsvpOpen && now <= ev.rsvpClose;
  const full = ev.rsvpCount >= ev.capacity;
  const going = !!mySig;

  return (
    <>
      <h1>{ev.title || "Untitled event"}</h1>
      <p className="lead">
        RSVPs {now < ev.rsvpOpen ? "open" : "opened"} {new Date(ev.rsvpOpen * 1000).toLocaleString()} and{" "}
        {now > ev.rsvpClose ? "closed" : "close"} {new Date(ev.rsvpClose * 1000).toLocaleString()}.
      </p>

      <div className="grid2">
        <Card title="Going">
          <p className="big-number">
            {ev.rsvpCount}
            <span className="muted" style={{ fontSize: "1rem", fontWeight: 400 }}>
              {" "}
              / {ev.capacity}
            </span>
          </p>
          <p className="muted">Counted on-chain. No names, no wallets.</p>
        </Card>
        <Card title="Checked in">
          <p className="big-number">{ev.checkinCount}</p>
          <p className="muted">Check-in at the door comes next.</p>
        </Card>
      </div>

      <Card title="Your ticket">
        {going ? (
          <p className="status ok">
            <span>
              You&apos;re going.{" "}
              {provedIn && <>Your proof took {provedIn} s to build, and the relayer paid the fee. </>}
              {mySig !== "already" && (
                <a href={explorerTx(mySig)} target="_blank" rel="noreferrer">
                  Your RSVP on Explorer
                </a>
              )}
            </span>
          </p>
        ) : !identity ? (
          <p>
            You need an identity from your group first. <Link href="/join">Create one</Link>.
          </p>
        ) : !isMember ? (
          <p>
            Your identity isn&apos;t a member of this event&apos;s group yet. Ask the issuer to admit you, then reload.
          </p>
        ) : !open ? (
          <p className="muted">RSVPs aren&apos;t open right now.</p>
        ) : full ? (
          <p className="muted">The event is full.</p>
        ) : (
          <>
            <p className="muted">
              Your browser proves you&apos;re one of the group&apos;s {group.commitments.filter((c) => c.some((b) => b)).length} members
              without saying which. Nothing that identifies you leaves this device.
            </p>
            <button type="button" onClick={rsvp} disabled={status?.kind === "busy"}>
              RSVP anonymously
            </button>
          </>
        )}
        <Status s={status} />
      </Card>

      <p className="muted">
        Event <a href={explorerAddress(eventPk.toBase58())} target="_blank" rel="noreferrer">{short(eventPk.toBase58(), 6)}</a> · group{" "}
        <a href={explorerAddress(ev.group.toBase58())} target="_blank" rel="noreferrer">{short(ev.group.toBase58(), 6)}</a>
      </p>
    </>
  );
}
