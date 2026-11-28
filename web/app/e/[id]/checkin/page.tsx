"use client";
// "Show at the door": every few seconds this browser builds a fresh proof, "I hold a ticket for
// this event, made at this time", and shows it as a QR. The door scans it, signs it with its own
// key and checks the ticket in on Solana; this page sees that and turns into "You're in".
// The QR names no person and no wallet. A screenshot stops working after window + 60 s.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import QRCode from "qrcode";
import { PublicKey } from "@solana/web3.js";
import type { Identity } from "@semaphore-protocol/identity";
import {
  bigIntToBytes32,
  encodeTicketCode,
  fromHex,
  KIND_CHECKIN,
  KIND_RSVP,
  markerPda,
  msgCheckinRaw,
  scopeRaw,
  ticketCodeToText,
  toHex,
  type EventAccount,
  type GroupAccount,
} from "@ptix/protocol";
import { CopyButton, errMsg, short, Status, type StatusT } from "@/components/ui";
import { connection, fetchEvent, fetchGroup, perksByEvent } from "@/lib/chain";
import { identityForGroup, loadIdentity, readValue, writeValue } from "@/lib/local";
import { preloadArtifacts, proveMembership } from "@/lib/prove";
import { saveTicketId } from "@/lib/ticket";

/** A new code every `refresh` seconds: half the event's window, between 10 and 20 s. */
const refreshFor = (windowSecs: number) => Math.max(10, Math.min(20, Math.floor(windowSecs / 2)));

type Done = "in" | "used" | "norsvp";

export default function ShowTicketPage() {
  const params = useParams<{ id: string }>();
  const [eventPk, setEventPk] = useState<PublicKey | null>(null);
  const [ev, setEv] = useState<EventAccount | null>(null);
  const [group, setGroup] = useState<GroupAccount | null>(null);
  const [master, setMaster] = useState<Identity | null>(null);
  const [offset, setOffset] = useState<number | null>(null); // chain time − this device's time, seconds
  const [code, setCode] = useState<{ img: string; text: string; at: number; nullifier: string } | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [perkCount, setPerkCount] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [loadError, setLoadError] = useState("");
  const [status, setStatus] = useState<StatusT>(null);
  const first = useRef(true);

  useEffect(() => {
    let pk: PublicKey;
    try {
      pk = new PublicKey(params.id);
    } catch {
      return setLoadError("This isn't an event address.");
    }
    setEventPk(pk);
    setMaster(loadIdentity());
    preloadArtifacts();
    perksByEvent(pk).then((l) => setPerkCount(l.length), () => {});
    (async () => {
      const e = await fetchEvent(pk);
      setEv(e);
      setGroup(await fetchGroup(e.group));
    })().catch((e) => setLoadError(errMsg(e)));
    (async () => {
      const c = connection();
      const blockTime = await c.getBlockTime(await c.getSlot("confirmed"));
      setOffset(blockTime ? blockTime - Date.now() / 1000 : 0);
    })().catch(() => setOffset(0));
  }, [params.id]);

  // This browser's identity in this event's group (each group gets its own; see identityForGroup).
  const identity = useMemo(
    () => (master && ev && group ? identityForGroup(master, ev.group, group.commitments) : null),
    [master, ev, group],
  );
  const commitmentHex = identity ? toHex(bigIntToBytes32(identity.commitment)) : "";
  const isMember = !!group && !!identity && group.commitments.some((c) => toHex(c) === commitmentHex);

  // Build a fresh ticket code: a proof bound to the current (chain-synced) time.
  const makeCode = useCallback(async () => {
    if (!identity || !eventPk || !group || offset === null) return;
    try {
      const guestTime = BigInt(Math.floor(Date.now() / 1000 + offset));
      const f = await proveMembership(identity, group, msgCheckinRaw(guestTime), scopeRaw(eventPk.toBytes()), (stage) => {
        if (first.current) setStatus({ kind: "busy", text: stage === "download" ? "Downloading the proving files…" : "Building your ticket code…" });
      });
      if (first.current) {
        first.current = false;
        saveTicketId(eventPk, f.nullifier);
        const c = connection();
        const nul = fromHex(f.nullifier);
        if (!(await c.getAccountInfo(markerPda(eventPk, KIND_RSVP, nul)))) return setDone("norsvp");
        if (await c.getAccountInfo(markerPda(eventPk, KIND_CHECKIN, nul))) {
          return setDone(readValue(`ptix:checkin:${eventPk.toBase58()}`) ? "in" : "used");
        }
      }
      const bytes = encodeTicketCode({
        event: eventPk.toBytes(),
        guestTime,
        root: fromHex(f.root),
        nullifier: fromHex(f.nullifier),
        proof: fromHex(f.proof),
      });
      const img = await QRCode.toDataURL([{ data: new Uint8ClampedArray(bytes), mode: "byte" }], {
        errorCorrectionLevel: "L",
        margin: 2,
        width: 720,
      });
      setCode({ img, text: ticketCodeToText(bytes), at: Date.now(), nullifier: f.nullifier });
      setStatus(null);
    } catch (e) {
      setStatus({ kind: "error", text: errMsg(e) });
    }
  }, [identity, eventPk, group, offset]);

  const refresh = ev ? refreshFor(ev.windowSecs) : 15;
  const ready = isMember && offset !== null && !done;
  useEffect(() => {
    if (!ready) return;
    makeCode();
    const t = setInterval(makeCode, refresh * 1000);
    return () => clearInterval(t);
  }, [ready, makeCode, refresh]);

  // Watch for the door's check-in of this ticket.
  useEffect(() => {
    if (!eventPk || !code || done) return;
    const marker = markerPda(eventPk, KIND_CHECKIN, fromHex(code.nullifier));
    const t = setInterval(async () => {
      if (await connection().getAccountInfo(marker).catch(() => null)) {
        writeValue(`ptix:checkin:${eventPk.toBase58()}`, "door");
        setDone("in");
      }
    }, 3000);
    return () => clearInterval(t);
  }, [eventPk, code, done]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (loadError) return <p className="status error">{loadError}</p>;
  if (!ev || !group || !eventPk) return <p className="muted">Loading the event from devnet…</p>;
  const title = ev.title || "Untitled event";
  const serial = code ? short(code.nullifier, 6) : null;

  if (done === "in") {
    return (
      <div className="result result-in">
        <div className="result-mark" aria-hidden="true">
          <svg width="60" height="46" viewBox="0 0 66 50" fill="none">
            <path d="M5 27 23 44 61 6" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <h1 className="result-title">You&apos;re in</h1>
        <p>The door checked your ticket in on Solana. Enjoy {title}.</p>
        {serial && <span className="result-chip">№ {serial}</span>}
        {perkCount > 0 && (
          <Link href={`/e/${eventPk.toBase58()}`} className="perk-teaser">
            <span>
              <small>A sponsor perk is waiting</small>
              <b>Claim it anonymously</b>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>
    );
  }
  if (done === "used") {
    return (
      <div className="result result-used">
        <div className="result-mark" aria-hidden="true">
          <svg width="50" height="50" viewBox="0 0 56 56" fill="none">
            <path d="M8 8l40 40M48 8 8 48" stroke="currentColor" strokeWidth="8" strokeLinecap="round" />
          </svg>
        </div>
        <h1 className="result-title">Already used</h1>
        <p>This ticket was checked in earlier and can&apos;t be used to enter again.</p>
      </div>
    );
  }

  let body;
  if (done === "norsvp") {
    body = (
      <p className="status error">
        This identity didn&apos;t RSVP to this event, so there&apos;s no ticket to show.{" "}
        <Link href={`/e/${eventPk.toBase58()}`}>Back to the event</Link>
      </p>
    );
  } else if (!identity) {
    body = (
      <p>
        This browser has no identity. Open this page in the browser where you joined the group, or{" "}
        <Link href="/join">import your backup</Link> here first.
      </p>
    );
  } else if (!isMember) {
    body = <p>This browser&apos;s identity isn&apos;t a member of this event&apos;s group.</p>;
  } else if (!code) {
    body = <p className="muted">Making your ticket code…</p>;
  } else {
    const age = Math.max(0, (now - code.at) / 1000);
    const left = Math.max(0, Math.ceil(refresh - age));
    body = (
      <>
        <div className="show-qr">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={code.img} alt="Your ticket code for the door" />
          <div className="meter">
            <div className="meter-track">
              <div className="meter-bar" style={{ width: `${Math.max(0, 100 - (age / refresh) * 100)}%` }} />
            </div>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span>New code in {left} s</span>
              <span className="mono">№ {serial}</span>
            </div>
          </div>
        </div>
        <p className="muted" style={{ textAlign: "center" }}>
          Turn your screen brightness up. The code changes on its own; a screenshot stops working.
        </p>
        <details>
          <summary className="muted">The door can&apos;t scan it? Show the code as text</summary>
          <textarea aria-label="Ticket code" readOnly rows={4} value={code.text} />
          <p>
            <CopyButton text={code.text} label="Copy code" />
          </p>
        </details>
      </>
    );
  }

  return (
    <>
      <p className="eyebrow" style={{ marginTop: 16 }}>
        {title}
      </p>
      <h1>Show this at the door</h1>
      {body}
      <Status s={status} />
      <p className="muted">
        <Link href={`/e/${eventPk.toBase58()}`}>Back to the event</Link>
      </p>
    </>
  );
}
