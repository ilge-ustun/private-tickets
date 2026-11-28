"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Keypair, PublicKey } from "@solana/web3.js";
import { createEventInstruction, eventPda, setDoorKeyInstruction, type EventAccount } from "@ptix/protocol";
import { Card, errMsg, GroupName, KeyCard, short, Status, type StatusT } from "@/components/ui";
import { explorerTx } from "@/lib/config";
import { eventsByHost, fetchGroup, groupNames, sendTx } from "@/lib/chain";
import { loadOrCreateKeypair, readList } from "@/lib/local";

const MAX_TITLE_BYTES = 64;
const validKey = (s: string) => {
  try {
    return new PublicKey(s.trim()).toBytes().length === 32 && s.trim().length >= 32;
  } catch {
    return false;
  }
};
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const fromLocalInput = (s: string) => Math.floor(new Date(s).getTime() / 1000);

export default function HostPage() {
  const [kp, setKp] = useState<Keypair | null>(null);
  const [events, setEvents] = useState<{ pubkey: PublicKey; event: EventAccount }[]>([]);
  const [knownGroups, setKnownGroups] = useState<string[]>([]);
  const [knownNames, setKnownNames] = useState<Map<string, string | null>>(new Map());
  const [status, setStatus] = useState<StatusT>(null);
  const [doorForm, setDoorForm] = useState({ event: "", key: "" });
  const [doorStatus, setDoorStatus] = useState<StatusT>(null);
  const [form, setForm] = useState({ group: "", title: "", capacity: "50", opens: "", closes: "", windowSecs: "30" });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    setKp(loadOrCreateKeypair("host"));
    const groups = [...new Set([...readList("ptix:groups:issued"), ...readList("ptix:groups:joined")])];
    setKnownGroups(groups);
    groupNames(groups.map((g) => new PublicKey(g)))
      .then(setKnownNames)
      .catch(() => {});
    const now = new Date();
    setForm((f) => ({
      ...f,
      group: groups[0] ?? "",
      opens: toLocalInput(now),
      closes: toLocalInput(new Date(now.getTime() + 7 * 86_400_000)),
    }));
  }, []);

  const loadEvents = useCallback(async () => {
    if (kp) setEvents(await eventsByHost(kp.publicKey));
  }, [kp]);
  useEffect(() => {
    loadEvents().catch((e) => setStatus({ kind: "error", text: `Could not list events: ${errMsg(e)}` }));
  }, [loadEvents]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kp) return;
    try {
      const group = new PublicKey(form.group.trim());
      const title = form.title.trim();
      const capacity = Number(form.capacity);
      const windowSecs = Number(form.windowSecs);
      const rsvpOpen = fromLocalInput(form.opens);
      const rsvpClose = fromLocalInput(form.closes);
      if (!title) throw new Error("give the event a title");
      if (new TextEncoder().encode(title).length > MAX_TITLE_BYTES) throw new Error(`the title is longer than ${MAX_TITLE_BYTES} bytes`);
      if (!Number.isInteger(capacity) || capacity < 1) throw new Error("capacity must be a whole number, at least 1");
      if (!(rsvpOpen < rsvpClose)) throw new Error("RSVPs must close after they open");
      if (!Number.isInteger(windowSecs) || windowSecs < 1) throw new Error("the door window must be at least 1 second");
      await fetchGroup(group); // fails early with a clear message if it isn't a group

      const eventId = crypto.getRandomValues(new Uint8Array(16));
      setStatus({ kind: "busy", text: "Creating the event…" });
      const sig = await sendTx(
        [createEventInstruction({ host: kp.publicKey, group, eventId, title, lumaId: "", capacity, rsvpOpen, rsvpClose, windowSecs })],
        kp,
      );
      const pda = eventPda(eventId).toBase58();
      setStatus({ kind: "ok", text: `Event created. Share this page with the group: ${window.location.origin}/e/${pda}`, href: explorerTx(sig) });
      setForm((f) => ({ ...f, title: "" }));
      await loadEvents();
    } catch (err) {
      setStatus({ kind: "error", text: `Could not create the event: ${errMsg(err)}` });
    }
  };

  const registerDoor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kp) return;
    try {
      const event = new PublicKey(doorForm.event || events[0]?.pubkey.toBase58());
      const doorKey = new PublicKey(doorForm.key.trim());
      setDoorStatus({ kind: "busy", text: "Registering the door…" });
      const sig = await sendTx([setDoorKeyInstruction({ host: kp.publicKey, event, doorKey })], kp);
      setDoorStatus({ kind: "ok", text: "Door registered. Reload the door screen.", href: explorerTx(sig) });
      setDoorForm((f) => ({ ...f, key: "" }));
      await loadEvents();
    } catch (err) {
      setDoorStatus({ kind: "error", text: `Could not register the door: ${errMsg(err)}` });
    }
  };

  return (
    <>
      <h1>Host</h1>
      <p className="lead">
        An event belongs to one group. Only that group&apos;s members can RSVP, once each, and the counts live on-chain.
      </p>
      <KeyCard title="Host key" keypair={kp} purpose="It pays the rent for event accounts." minSol={0.05} />

      <Card title="New event">
        <form onSubmit={create} className="grid2">
          <label style={{ gridColumn: "1 / -1" }}>
            Group address
            <input value={form.group} onChange={set("group")} list="known-groups" placeholder="The group's address, from the issuer" required />
            <datalist id="known-groups">
              {knownGroups.map((g) => (
                <option key={g} value={g} label={knownNames.get(g) ?? undefined} />
              ))}
            </datalist>
            {validKey(form.group) && (
              <span className="muted" style={{ fontWeight: 400 }}>
                Group: <GroupName group={form.group.trim()} />
              </span>
            )}
          </label>
          <label style={{ gridColumn: "1 / -1" }}>
            Title
            <input value={form.title} onChange={set("title")} maxLength={64} placeholder="Solana builders meetup" required />
          </label>
          <label>
            Capacity
            <input type="number" min={1} value={form.capacity} onChange={set("capacity")} required />
          </label>
          <label>
            Door QR window (seconds)
            <input type="number" min={1} value={form.windowSecs} onChange={set("windowSecs")} required />
          </label>
          <label>
            RSVPs open
            <input type="datetime-local" value={form.opens} onChange={set("opens")} required />
          </label>
          <label>
            RSVPs close
            <input type="datetime-local" value={form.closes} onChange={set("closes")} required />
          </label>
          <div style={{ gridColumn: "1 / -1" }}>
            <button type="submit" disabled={!kp || status?.kind === "busy"}>
              Create event
            </button>
          </div>
        </form>
        <Status s={status} />
      </Card>

      <Card
        title="Your events"
        aside={
          <button type="button" className="secondary small" onClick={() => loadEvents()}>
            Refresh
          </button>
        }
      >
        {events.length === 0 ? (
          <p className="muted">No events yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>RSVPs</th>
                <th>In</th>
                <th>Closes</th>
                <th>Door</th>
              </tr>
            </thead>
            <tbody>
              {events
                .sort((a, b) => b.event.rsvpOpen - a.event.rsvpOpen)
                .map(({ pubkey, event }) => (
                  <tr key={pubkey.toBase58()}>
                    <td>
                      <Link href={`/e/${pubkey.toBase58()}`}>{event.title || short(pubkey.toBase58())}</Link>{" "}
                      <Link href={`/sponsor/${pubkey.toBase58()}`} className="muted">
                        (sponsor view)
                      </Link>
                    </td>
                    <td>
                      {event.rsvpCount} / {event.capacity}
                    </td>
                    <td>{event.checkinCount}</td>
                    <td className="muted">{new Date(event.rsvpClose * 1000).toLocaleString()}</td>
                    <td>
                      <Link href={`/door/${pubkey.toBase58()}`}>
                        {event.doorKey.equals(PublicKey.default) ? "Set up" : "Open"}
                      </Link>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </Card>

      {events.length > 0 && (
        <Card title="Register a door device">
          <p className="muted">
            The simplest way: open the event&apos;s door screen in this browser and press &ldquo;Make this device the
            door&rdquo;. If the door is another device, open its door screen there, copy the key it shows, and paste it
            here.
          </p>
          <form onSubmit={registerDoor} className="grid2">
            <label>
              Event
              <select value={doorForm.event} onChange={(e) => setDoorForm((f) => ({ ...f, event: e.target.value }))}>
                {events.map(({ pubkey, event }) => (
                  <option key={pubkey.toBase58()} value={pubkey.toBase58()}>
                    {event.title || short(pubkey.toBase58())}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Door key
              <input value={doorForm.key} onChange={(e) => setDoorForm((f) => ({ ...f, key: e.target.value }))} placeholder="The key the door screen shows" required />
            </label>
            <div style={{ gridColumn: "1 / -1" }}>
              <button type="submit" disabled={!kp || doorStatus?.kind === "busy"}>
                Set door key
              </button>
            </div>
          </form>
          <Status s={doorStatus} />
        </Card>
      )}
    </>
  );
}
