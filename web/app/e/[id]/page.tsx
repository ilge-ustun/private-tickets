"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import type { Identity } from "@semaphore-protocol/identity";
import { bigIntToBytes32, KIND_CHECKIN, markerPda, msgRsvpRaw, scopeRaw, toHex, type EventAccount, type GroupAccount } from "@ptix/protocol";
import { Card, errMsg, GroupName, short, Status, type StatusT } from "@/components/ui";
import { AttendeePerks } from "@/components/perks";
import { Ticket } from "@/components/ticket";
import { explorerAddress, explorerTx } from "@/lib/config";
import { connection, fetchEvent, fetchGroup } from "@/lib/chain";
import { identityForGroup, loadIdentity, readValue, writeValue } from "@/lib/local";
import { preloadArtifacts, proveMembership } from "@/lib/prove";
import { loadTicketId, saveTicketId } from "@/lib/ticket";
import { callFunction } from "@/lib/supabase";

export default function EventPage() {
  const params = useParams<{ id: string }>();
  const [eventPk, setEventPk] = useState<PublicKey | null>(null);
  const [ev, setEv] = useState<EventAccount | null>(null);
  const [group, setGroup] = useState<GroupAccount | null>(null);
  const [master, setMaster] = useState<Identity | null>(null);
  const [mySig, setMySig] = useState<string | null>(null);
  const [checkedIn, setCheckedIn] = useState<string | null>(null);
  const [provedIn, setProvedIn] = useState<string | null>(null);
  const [ticketId, setTicketId] = useState<Uint8Array | null>(null);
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
    setMaster(loadIdentity());
    setMySig(readValue(`ptix:rsvp:${params.id}`));
    setCheckedIn(readValue(`ptix:checkin:${params.id}`));
    load();
  }, [load, params.id]);

  // The ticket number, and whether the door has checked it in (read from the chain).
  useEffect(() => {
    if (!eventPk || !mySig) return;
    loadTicketId(eventPk, mySig)
      .then(async (id) => {
        setTicketId(id);
        if (id && (await connection().getAccountInfo(markerPda(eventPk, KIND_CHECKIN, id)))) {
          setCheckedIn((c) => c ?? "door");
        }
      })
      .catch(() => {});
  }, [eventPk, mySig]);

  // This browser's identity in this event's group (each group gets its own; see identityForGroup).
  const identity = useMemo(
    () => (master && ev && group ? identityForGroup(master, ev.group, group.commitments) : null),
    [master, ev, group],
  );
  const commitmentHex = identity ? toHex(bigIntToBytes32(identity.commitment)) : "";
  const isMember = !!group && !!identity && group.commitments.some((c) => toHex(c) === commitmentHex);

  const rsvp = async () => {
    if (!identity || !eventPk || !ev) return;
    try {
      // Use the group as it is on-chain right now (proveMembership checks its root).
      const g = await fetchGroup(ev.group);
      const fields = await proveMembership(identity, g, msgRsvpRaw(), scopeRaw(eventPk.toBytes()), (stage) =>
        setStatus({
          kind: "busy",
          text: stage === "download" ? "Downloading the proving files (about 4 MB, once)…" : "Building your proof in this browser…",
        }),
      );
      setStatus({ kind: "busy", text: `Proof built in ${fields.secs} s. Sending it through the relayer…` });
      const { secs, ...proof } = fields;
      // The proof's nullifier is this member's ticket for this event (the same on every proof).
      saveTicketId(eventPk, proof.nullifier);
      const res = await callFunction("relay", { action: "rsvp", event: eventPk.toBase58(), ...proof });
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
      <div className="row" style={{ marginTop: 16 }}>
        <span className={open ? "pill live" : "pill"}>{open ? "Registration open" : now < ev.rsvpOpen ? "Opens soon" : "Registration closed"}</span>
      </div>
      <h1>{ev.title || "Untitled event"}</h1>
      <p className="lead">
        RSVPs {now < ev.rsvpOpen ? "open" : "opened"} {new Date(ev.rsvpOpen * 1000).toLocaleString()} and{" "}
        {now > ev.rsvpClose ? "closed" : "close"} {new Date(ev.rsvpClose * 1000).toLocaleString()}.
      </p>

      <div className="stats2">
        <Card title="Going">
          <p className="big-number">
            {ev.rsvpCount}
            <span className="of"> / {ev.capacity}</span>
          </p>
          <p className="muted">Counted on-chain. No names, no wallets.</p>
        </Card>
        <Card title="Checked in">
          <p className="big-number">{ev.checkinCount}</p>
          <p className="muted">Scanned at the door, counted on-chain.</p>
        </Card>
      </div>

      {going ? (
        <>
          <Ticket ticketId={ticketId} stamp={checkedIn ? "Checked in" : "Going"} proofSecs={provedIn} rsvpSig={mySig} />
          {provedIn && (
            <p className="status ok">
              <span>You&apos;re going. Your proof took {provedIn} s to build, and the relayer paid the fee.</span>
            </p>
          )}
          {checkedIn ? (
            <p className="status ok">
              <span>
                You&apos;re checked in.{" "}
                {checkedIn !== "already" && checkedIn !== "door" && (
                  <a href={explorerTx(checkedIn)} target="_blank" rel="noreferrer">
                    Your check-in on Explorer
                  </a>
                )}
              </span>
            </p>
          ) : (
            <div className="card accent">
              <div className="card-head">
                <h2>At the door</h2>
              </div>
              <p className="muted">
                Show your ticket code; the door scans it. Your ticket lives in this browser, so open it on this phone.
              </p>
              <Link href={`/e/${eventPk.toBase58()}/checkin`} className="button wide">
                Show at the door
              </Link>
            </div>
          )}
        </>
      ) : (
        <Card title="Your ticket">
          {!identity ? (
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
                Your browser proves you&apos;re one of the group&apos;s {group.commitments.filter((c) => c.some((b) => b)).length}{" "}
                members without saying which. Nothing that identifies you leaves this device.
              </p>
              <button type="button" className="wide" onClick={rsvp} onPointerEnter={preloadArtifacts} disabled={status?.kind === "busy"}>
                RSVP anonymously
              </button>
            </>
          )}
        </Card>
      )}
      <Status s={status} />

      {identity && going && <AttendeePerks eventPk={eventPk} ev={ev} identity={identity} checkedIn={!!checkedIn} />}

      <p className="muted">
        Event <a href={explorerAddress(eventPk.toBase58())} target="_blank" rel="noreferrer">{short(eventPk.toBase58(), 6)}</a> · group{" "}
        <GroupName group={ev.group} /> ·{" "}
        <Link href={`/sponsor/${eventPk.toBase58()}`}>Sponsor view</Link>
      </p>
    </>
  );
}
