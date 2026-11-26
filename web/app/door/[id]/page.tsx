"use client";
// The door screen, run by the organizer at the entrance. It scans each guest's ticket code (a
// fresh proof made in the guest's browser), signs "this door accepted this ticket now" with its own
// door key (made here, stored only in this browser), and sends both through the relayer. The
// program checks the door's signature, the proof and that the ticket wasn't used: the result shows
// HERE, on the organizer's screen, so a guest's screenshot proves nothing.
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  decodeTicketCode,
  doorMessage,
  encodeDoorCode,
  isGuestCodeFresh,
  setDoorKeyInstruction,
  ticketCodeFromText,
  toHex,
  type EventAccount,
} from "@ptix/protocol";
import { Card, CopyButton, errMsg, short, Status, type StatusT } from "@/components/ui";
import { connection, fetchEvent, sendTx } from "@/lib/chain";
import { explorerTx } from "@/lib/config";
import { loadOrCreateDoorKeypair, readKeypair } from "@/lib/local";
import { callFunction } from "@/lib/supabase";

type Result = { ok: boolean; title: string; text: string; serial?: string; sig?: string };

/** Camera → QR codes (binary), using jsQR on video frames; works in any browser with a camera. */
function Scanner({ onCode, paused }: { onCode: (bytes: Uint8Array) => void; paused: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => {
    if (!running) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stop = false;
    (async () => {
      try {
        const jsQR = (await import("jsqr")).default;
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        let last = 0;
        const tick = (t: number) => {
          if (stop) return;
          raf = requestAnimationFrame(tick);
          if (pausedRef.current || t - last < 120 || v.readyState < 2) return;
          last = t;
          const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
          canvas.width = Math.round(v.videoWidth * scale);
          canvas.height = Math.round(v.videoHeight * scale);
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const found = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
          if (found && found.binaryData.length) onCodeRef.current(Uint8Array.from(found.binaryData));
        };
        raf = requestAnimationFrame(tick);
      } catch (e) {
        setError(`Couldn't start the camera: ${errMsg(e)}`);
        setRunning(false);
      }
    })();
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [running]);

  return (
    <div className="camera">
      {running ? (
        <>
          <video ref={video} muted playsInline aria-label="Camera" />
          <div className="camera-frame" aria-hidden="true" />
        </>
      ) : (
        <div className="camera-idle">
          <p>Scan each guest&apos;s ticket code with this device&apos;s camera.</p>
          <button type="button" onClick={() => setRunning(true)}>
            Start the camera
          </button>
          {error && <p className="status error">{error}</p>}
        </div>
      )}
    </div>
  );
}

export default function DoorPage() {
  const params = useParams<{ id: string }>();
  const [eventPk, setEventPk] = useState<PublicKey | null>(null);
  const [ev, setEv] = useState<EventAccount | null>(null);
  const [door, setDoor] = useState<Keypair | null>(null);
  const [host, setHost] = useState<Keypair | null>(null);
  const [offset, setOffset] = useState<number | null>(null); // chain time − this device's time, seconds
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [pasted, setPasted] = useState("");
  const [loadError, setLoadError] = useState("");
  const [status, setStatus] = useState<StatusT>(null);
  const recent = useRef(new Map<string, number>()); // nullifier → when we last handled it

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
    // Read Solana's clock once: the door signs with chain time, even if this device's clock is off.
    (async () => {
      const c = connection();
      const blockTime = await c.getBlockTime(await c.getSlot("confirmed"));
      setOffset(blockTime ? blockTime - Date.now() / 1000 : 0);
    })().catch(() => setOffset(0));
  }, [params.id]);

  const registered = !!ev && !!door && ev.doorKey.equals(door.publicKey);

  useEffect(() => {
    if (!eventPk || !registered) return;
    const t = setInterval(() => refreshEvent(eventPk), 10_000);
    return () => clearInterval(t);
  }, [eventPk, registered, refreshEvent]);

  // A result stays on screen for a few seconds; tap to dismiss sooner.
  useEffect(() => {
    if (!result) return;
    const t = setTimeout(() => setResult(null), result.ok ? 3500 : 6000);
    return () => clearTimeout(t);
  }, [result]);

  const handle = useCallback(
    async (bytes: Uint8Array) => {
      if (!ev || !eventPk || !door || offset === null || busy || result) return;
      let t;
      try {
        t = decodeTicketCode(bytes);
      } catch {
        return setResult({ ok: false, title: "Not a ticket", text: "This QR isn't a Private Tickets code." });
      }
      const nul = toHex(t.nullifier);
      const seen = recent.current.get(nul);
      if (seen && Date.now() - seen < 8000) return; // the same code still in front of the camera
      recent.current.set(nul, Date.now());
      const serial = short(nul, 6);
      if (toHex(t.event) !== toHex(eventPk.toBytes())) {
        return setResult({ ok: false, title: "Other event", text: "This ticket is for a different event.", serial });
      }
      const now = Math.floor(Date.now() / 1000 + offset);
      if (!isGuestCodeFresh(t.guestTime, now, ev.windowSecs)) {
        return setResult({ ok: false, title: "Expired", text: "This code is old (a screenshot?). Ask the guest to show their live code.", serial });
      }
      setBusy(true);
      try {
        const unixTime = BigInt(now);
        const sig = ed25519.sign(doorMessage(eventPk.toBytes(), t.nullifier, unixTime), door.secretKey.slice(0, 32));
        const res = await callFunction("relay", {
          action: "checkin",
          event: eventPk.toBase58(),
          proof: toHex(t.proof),
          root: toHex(t.root),
          nullifier: nul,
          time: t.guestTime.toString(),
          door: encodeDoorCode({ unixTime, sig }),
        });
        const err = [res.error, res.reason].filter(Boolean).join(": ");
        if (res.status === 200 && res.sig) {
          setResult({ ok: true, title: "Admitted", text: "Checked in on Solana. Let them in.", serial, sig: res.sig });
        } else if (/already checked in/.test(err)) {
          setResult({ ok: false, title: "Already used", text: "This ticket was checked in earlier. Don't let it in twice.", serial });
        } else if (/no RSVP/.test(err)) {
          setResult({ ok: false, title: "No ticket", text: "This member didn't RSVP to this event.", serial });
        } else if (/expired/.test(err)) {
          setResult({ ok: false, title: "Expired", text: "This code is old. Ask the guest to show their live code.", serial });
        } else {
          setResult({ ok: false, title: "Not checked in", text: err || `relay failed (${res.status})`, serial });
        }
        refreshEvent(eventPk);
      } catch (e) {
        setResult({ ok: false, title: "Try again", text: `Couldn't reach the relayer: ${errMsg(e)}`, serial });
      } finally {
        setBusy(false);
      }
    },
    [ev, eventPk, door, offset, busy, result, refreshEvent],
  );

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

  const title = ev.title || "Untitled event";
  const isHost = !!host && ev.host.equals(host.publicKey);
  if (!registered) {
    return (
      <>
        <p className="eyebrow" style={{ marginTop: 16 }}>
          {title}
        </p>
        <h1>Set up the door</h1>
        <Card title="This device becomes the door">
          <p>
            This browser made a door key for this event. It never leaves this device; the event stores only its public
            half, so the program can tell this door&apos;s scans from fakes.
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

  return (
    <>
      <p className="eyebrow" style={{ marginTop: 16 }}>
        Door · {title}
      </p>
      <div className="door">
        <div className="door-scan">
          <Scanner onCode={handle} paused={busy || !!result} />
          {busy && <Status s={{ kind: "busy", text: "Checking the ticket on Solana…" }} />}
          <details>
            <summary className="muted">Can&apos;t scan? Paste a ticket code</summary>
            <textarea aria-label="Paste a ticket code" rows={3} value={pasted} onChange={(e) => setPasted(e.target.value)} />
            <p>
              <button
                type="button"
                className="secondary small"
                disabled={!pasted.trim() || busy}
                onClick={() => {
                  try {
                    handle(ticketCodeFromText(pasted));
                    setPasted("");
                  } catch {
                    setResult({ ok: false, title: "Not a ticket", text: "That text isn't a ticket code." });
                  }
                }}
              >
                Check in
              </button>
            </p>
          </details>
        </div>
        <div className="door-info">
          <h1 className="door-title">
            Scan
            <br />
            <span>tickets</span>
          </h1>
          <p className="lead" style={{ margin: 0 }}>
            Guests open their ticket and tap &ldquo;Show at the door&rdquo;. Scan the code: the answer appears here, on
            your screen, never on theirs.
          </p>
          <div className="card door-count" style={{ margin: 0 }}>
            <div className="eyebrow">Checked in</div>
            <p className="big-number">
              {ev.checkinCount}
              <span className="of"> / {ev.rsvpCount} going</span>
            </p>
            <p className="muted">{online ? "Updates every 10 s." : "Offline: scans need the internet to reach Solana."}</p>
          </div>
          <p className="muted">
            Door key <code>{short(door.publicKey.toBase58(), 4)}</code> · clock{" "}
            {offset === null ? "syncing…" : `synced with Solana (${offset >= 0 ? "+" : ""}${offset.toFixed(0)} s)`}. Lost this
            device? The host registers a new one; this one stops working.
          </p>
        </div>
      </div>

      {result && (
        <div className="door-result" role="alert" onClick={() => setResult(null)}>
          <div className={`result ${result.ok ? "result-in" : "result-used"}`}>
            <div className="result-mark" aria-hidden="true">
              {result.ok ? (
                <svg width="60" height="46" viewBox="0 0 66 50" fill="none">
                  <path d="M5 27 23 44 61 6" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : (
                <svg width="50" height="50" viewBox="0 0 56 56" fill="none">
                  <path d="M8 8l40 40M48 8 8 48" stroke="currentColor" strokeWidth="8" strokeLinecap="round" />
                </svg>
              )}
            </div>
            <h2 className="result-title">{result.title}</h2>
            <p>{result.text}</p>
            {result.serial && (
              <span className="result-chip">
                № {result.serial}
                {result.sig && (
                  <a href={explorerTx(result.sig)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                    Explorer ↗
                  </a>
                )}
              </span>
            )}
            <button type="button" onClick={() => setResult(null)}>
              Next guest
            </button>
          </div>
        </div>
      )}
    </>
  );
}
