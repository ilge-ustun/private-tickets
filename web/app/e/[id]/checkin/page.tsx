"use client";
// Opened from the door's QR. The door code arrives in the URL fragment (#d=…), which browsers never
// send to a server. This page checks it, builds a check-in proof bound to that code, and sends it
// through the relayer. It starts by itself: scanning the code is the attendee's "check me in".
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ed25519 } from "@noble/curves/ed25519.js";
import { PublicKey } from "@solana/web3.js";
import type { Identity } from "@semaphore-protocol/identity";
import {
  bigIntToBytes32,
  decodeDoorCode,
  doorMessage,
  msgCheckinRaw,
  scopeRaw,
  toHex,
  type DoorCode,
  type EventAccount,
  type GroupAccount,
} from "@ptix/protocol";
import { Card, errMsg, Status, type StatusT } from "@/components/ui";
import { explorerTx } from "@/lib/config";
import { fetchEvent, fetchGroup, perksByEvent } from "@/lib/chain";
import { loadIdentity, readValue, writeValue } from "@/lib/local";
import { preloadArtifacts, proveMembership } from "@/lib/prove";
import { callFunction } from "@/lib/supabase";

export default function CheckInPage() {
  const params = useParams<{ id: string }>();
  const [eventPk, setEventPk] = useState<PublicKey | null>(null);
  const [ev, setEv] = useState<EventAccount | null>(null);
  const [group, setGroup] = useState<GroupAccount | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [code, setCode] = useState<{ raw: string; parsed: DoorCode } | null>(null);
  const [codeError, setCodeError] = useState("");
  // `now`: this page just checked the ticket in. Otherwise the ticket was checked in before (this
  // browser remembers it, or the relayer says so), and the page must not look like a new entry.
  const [done, setDone] = useState<{ sig: string; secs?: string; now: boolean } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [status, setStatus] = useState<StatusT>(null);
  const [perkCount, setPerkCount] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    let pk: PublicKey;
    try {
      pk = new PublicKey(params.id);
    } catch {
      return setLoadError("This isn't an event address.");
    }
    setEventPk(pk);
    setIdentity(loadIdentity());
    const saved = readValue(`ptix:checkin:${pk.toBase58()}`);
    if (saved) setDone({ sig: saved, now: false });
    // A re-scan with this page already open may only change the fragment (no reload).
    const readCode = () => {
      const m = window.location.hash.match(/[#&]d=([A-Za-z0-9_-]+)/);
      if (!m) return;
      try {
        setCode({ raw: m[1], parsed: decodeDoorCode(m[1]) });
        setCodeError("");
      } catch {
        setCodeError("This QR code is damaged. Scan the door's code again.");
      }
      setStatus(null);
      started.current = false;
    };
    readCode();
    window.addEventListener("hashchange", readCode);
    preloadArtifacts();
    perksByEvent(pk).then((l) => setPerkCount(l.length), () => {});
    (async () => {
      const e = await fetchEvent(pk);
      setEv(e);
      setGroup(await fetchGroup(e.group));
    })().catch((e) => setLoadError(errMsg(e)));
    return () => window.removeEventListener("hashchange", readCode);
  }, [params.id]);

  const commitmentHex = identity ? toHex(bigIntToBytes32(identity.commitment)) : "";
  const isMember = !!group && !!identity && group.commitments.some((c) => toHex(c) === commitmentHex);
  const fromThisDoor =
    !!ev && !!code && eventPk !== null && ed25519.verify(code.parsed.sig, doorMessage(eventPk.toBytes(), code.parsed.unixTime), ev.doorKey.toBytes());

  const checkIn = useCallback(async () => {
    if (!identity || !eventPk || !ev || !code) return;
    try {
      const g = await fetchGroup(ev.group);
      const fields = await proveMembership(identity, g, msgCheckinRaw(code.parsed.sig), scopeRaw(eventPk.toBytes()), (stage) =>
        setStatus({ kind: "busy", text: stage === "download" ? "Downloading the proving files…" : "Building your check-in proof…" }),
      );
      setStatus({ kind: "busy", text: `Proof built in ${fields.secs} s. Checking you in…` });
      const { secs, ...proof } = fields;
      const res = await callFunction("relay", { action: "checkin", event: eventPk.toBase58(), ...proof, door: code.raw });
      if (res.status === 200 && res.sig) {
        writeValue(`ptix:checkin:${eventPk.toBase58()}`, res.sig);
        setDone({ sig: res.sig, secs, now: true });
        setStatus(null);
        window.history.replaceState(null, "", window.location.pathname); // the code is spent
      } else if (res.status === 409 && /already checked in/.test(res.error ?? "")) {
        writeValue(`ptix:checkin:${eventPk.toBase58()}`, "already");
        setDone({ sig: "already", now: false });
        setStatus(null);
      } else {
        const text = [res.error ?? `relay failed (${res.status})`, res.reason].filter(Boolean).join(": ");
        setStatus({ kind: "error", text: /no RSVP/.test(text) ? "This identity didn't RSVP to this event, so there's no ticket to check in." : text });
      }
    } catch (e) {
      setStatus({ kind: "error", text: errMsg(e) });
    }
  }, [identity, eventPk, ev, code]);

  const ready = !done && !!code && isMember && fromThisDoor;
  useEffect(() => {
    if (ready && !started.current) {
      started.current = true;
      checkIn();
    }
  }, [ready, checkIn]);

  if (loadError) return <p className="status error">{loadError}</p>;
  if (!ev || !group || !eventPk) return <p className="muted">Loading the event from devnet…</p>;

  const title = ev.title || "Untitled event";
  let body;
  const explorerLink =
    done && done.sig !== "already" ? (
      <a href={explorerTx(done.sig)} target="_blank" rel="noreferrer">
        Your check-in on Explorer
      </a>
    ) : null;
  if (done?.now) {
    body = (
      <div className="checked-in">
        <p className="big-check" aria-hidden>
          ✓
        </p>
        <p className="big-number">You&apos;re in</p>
        <p>
          {done.secs && <>Your proof took {done.secs} s; the relayer paid the fee. </>}
          {explorerLink}
        </p>
        {perkCount > 0 && (
          <p>
            <Link href={`/e/${eventPk.toBase58()}`}>A sponsor perk is waiting for you →</Link>
          </p>
        )}
      </div>
    );
  } else if (done) {
    body = (
      <div className="checked-in already-in">
        <p className="big-number">Already checked in</p>
        <p>This ticket was checked in earlier and can&apos;t be used to enter again.</p>
        {explorerLink && <p>{explorerLink}</p>}
      </div>
    );
  } else if (codeError) {
    body = <p className="status error">{codeError}</p>;
  } else if (!code) {
    body = <p>Scan the QR code on the door screen to check in.</p>;
  } else if (!identity) {
    body = (
      <p>
        This browser has no identity. Open the code in the browser where you joined the group, or{" "}
        <Link href="/join">import your backup</Link> here first.
      </p>
    );
  } else if (!isMember) {
    body = <p>This browser&apos;s identity isn&apos;t a member of this event&apos;s group.</p>;
  } else if (!fromThisDoor) {
    body = <p className="status error">This QR code isn&apos;t from this event&apos;s door.</p>;
  } else {
    body = (
      <>
        <p className="muted">
          Your browser proves you hold one of this event&apos;s tickets without saying which, bound to this door code.
        </p>
        {status?.kind === "error" && (
          <button
            type="button"
            onClick={() => {
              setStatus(null);
              checkIn();
            }}
          >
            Try again
          </button>
        )}
      </>
    );
  }

  return (
    <>
      <h1>Check in: {title}</h1>
      <Card title="At the door">
        {body}
        <Status s={status} />
      </Card>
      <p className="muted">
        <Link href={`/e/${eventPk.toBase58()}`}>Back to the event</Link>
      </p>
    </>
  );
}
