"use client";
// The door screen. It keeps its own Ed25519 key (made here, stored only in this browser) and every
// few seconds signs (event, time) and shows the signature as a QR. Signing needs no network, so
// once the page has loaded and synced its clock, it keeps working offline.
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import QRCode from "qrcode";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair, PublicKey } from "@solana/web3.js";
import { doorMessage, encodeDoorCode, setDoorKeyInstruction, type EventAccount } from "@ptix/protocol";
import { Card, CopyButton, errMsg, Status, type StatusT } from "@/components/ui";
import { connection, fetchEvent, sendTx } from "@/lib/chain";
import { loadOrCreateDoorKeypair, readKeypair } from "@/lib/local";

/** A new code every `period` seconds: half the event's window, between 5 and 15 s. */
const periodFor = (windowSecs: number) => Math.max(5, Math.min(15, Math.floor(windowSecs / 2)));

export default function DoorPage() {
  const params = useParams<{ id: string }>();
  const [eventPk, setEventPk] = useState<PublicKey | null>(null);
  const [ev, setEv] = useState<EventAccount | null>(null);
  const [door, setDoor] = useState<Keypair | null>(null);
  const [host, setHost] = useState<Keypair | null>(null);
  const [offset, setOffset] = useState<number | null>(null); // chain time − this device's time, seconds
  const [online, setOnline] = useState(true);
  const [qr, setQr] = useState<{ img: string; link: string; at: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [loadError, setLoadError] = useState("");
  const [status, setStatus] = useState<StatusT>(null);

  const refreshEvent = useCallback(async (pk: PublicKey) => {
    try {
      setEv(await fetchEvent(pk));
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, []);

  useEffect(() => {
    let pk: PublicKey;
    try {
      pk = new PublicKey(params.id);
    } catch {
      return setLoadError("This isn't an event address.");
    }
    setEventPk(pk);
    setDoor(loadOrCreateDoorKeypair(pk.toBase58()));
    setHost(readKeypair("host"));
    fetchEvent(pk).then(setEv, (e) => setLoadError(errMsg(e)));
    // Read Solana's clock once, so codes carry chain time even if this device's clock is off.
    (async () => {
      const c = connection();
      const blockTime = await c.getBlockTime(await c.getSlot("confirmed"));
      if (blockTime) setOffset(blockTime - Date.now() / 1000);
    })().catch(() => setOffset(0));
  }, [params.id]);

  const registered = !!ev && !!door && ev.doorKey.equals(door.publicKey);
  const period = ev ? periodFor(ev.windowSecs) : 15;

  // Sign and draw a new code every `period` seconds (offline is fine).
  useEffect(() => {
    if (!registered || !eventPk || !door || offset === null) return;
    let stop = false;
    const draw = async () => {
      const unixTime = BigInt(Math.floor(Date.now() / 1000 + offset));
      const sig = ed25519.sign(doorMessage(eventPk.toBytes(), unixTime), door.secretKey.slice(0, 32));
      const link = `${window.location.origin}/e/${eventPk.toBase58()}/checkin#d=${encodeDoorCode({ unixTime, sig })}`;
      const img = await QRCode.toDataURL(link, { margin: 1, width: 560, errorCorrectionLevel: "M" });
      if (!stop) setQr({ img, link, at: Date.now() });
    };
    draw();
    const t = setInterval(draw, period * 1000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [registered, eventPk, door, offset, period]);

  // A 1-second tick for the countdown; the check-in count refreshes every 10 s while online.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!eventPk || !registered) return;
    const t = setInterval(() => refreshEvent(eventPk), 10_000);
    return () => clearInterval(t);
  }, [eventPk, registered, refreshEvent]);

  const register = async () => {
    if (!host || !eventPk || !door) return;
    try {
      setStatus({ kind: "busy", text: "Registering this device as the door…" });
      await sendTx([setDoorKeyInstruction({ host: host.publicKey, event: eventPk, doorKey: door.publicKey })], host);
      setStatus(null);
      await refreshEvent(eventPk);
    } catch (e) {
      setStatus({ kind: "error", text: `Could not register the door: ${errMsg(e)}` });
    }
  };

  if (loadError) return <p className="status error">{loadError}</p>;
  if (!ev || !eventPk || !door) return <p className="muted">Loading the event from devnet…</p>;

  const isHost = !!host && ev.host.equals(host.publicKey);
  if (!registered) {
    return (
      <>
        <h1>Door: {ev.title || "Untitled event"}</h1>
        <Card title="Set up this device as the door">
          <p>
            This browser made a door key for this event. It never leaves this device; the event stores only its public
            half, so the program can tell real door codes from fakes.
          </p>
          <p className="row">
            <code>{door.publicKey.toBase58()}</code> <CopyButton text={door.publicKey.toBase58()} />
          </p>
          {isHost ? (
            <button type="button" onClick={register} disabled={status?.kind === "busy"}>
              Make this device the door
            </button>
          ) : (
            <p className="hint">
              This browser doesn&apos;t hold the event&apos;s host key. Send this key to the host: on the{" "}
              <Link href="/host">host page</Link>, they paste it under &ldquo;Register a door device&rdquo;. Then reload.
            </p>
          )}
          {!ev.doorKey.equals(PublicKey.default) && (
            <p className="muted">Another device is the door right now. Registering this one replaces it.</p>
          )}
          <Status s={status} />
        </Card>
      </>
    );
  }

  const age = qr ? Math.max(0, (now - qr.at) / 1000) : 0;
  const left = Math.max(0, Math.ceil(period - age));
  return (
    <>
      <h1>{ev.title || "Untitled event"}</h1>
      <div className="door-qr">
        {qr ? <img src={qr.img} alt="Door check-in QR code" /> : <p className="muted">Signing the first code…</p>}
        <div className="door-bar" style={{ width: `${Math.max(0, 100 - (age / period) * 100)}%` }} />
        <p>
          Scan with your phone&apos;s camera to check in. New code in {left} s; each one works for{" "}
          {ev.windowSecs} s.
        </p>
        {qr && (
          <details>
            <summary className="muted">Can&apos;t scan?</summary>
            <p>
              <a href={qr.link} className="mono">
                {qr.link}
              </a>
            </p>
          </details>
        )}
      </div>
      <div className="grid2">
        <Card title="Checked in">
          <p className="big-number">
            {ev.checkinCount}
            <span className="muted" style={{ fontSize: "1rem", fontWeight: 400 }}>
              {" "}
              / {ev.rsvpCount} going
            </span>
          </p>
          <p className="muted">{online ? "Updates every 10 s." : "Offline: codes still work; the count updates when you're back online."}</p>
        </Card>
        <Card title="This door">
          <p className="muted">
            Signs codes offline with its own key. Clock {offset === null ? "syncing…" : `synced with Solana (${offset >= 0 ? "+" : ""}${offset.toFixed(0)} s)`}.
          </p>
          <p className="muted">
            Lost this device? The host registers a new one and old codes stop working.
          </p>
        </Card>
      </div>
    </>
  );
}
