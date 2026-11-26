"use client";
// The sponsor's view of one event. Every number is read from Solana in this browser; the page
// makes no call to our servers, so a sponsor can check the counts without trusting the host,
// the issuer, the relayer or us. Three checks:
//   1. the program's counters (going, checked in)
//   2. a recount: every RSVP and check-in marker of the event, fetched and checked one by one
//   3. the group root: rebuilt from the member commitments stored on-chain
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import {
  KIND_CHECKIN,
  KIND_RSVP,
  markerPda,
  toHex,
  type EventAccount,
  type GroupAccount,
  type MarkerAccount,
} from "@ptix/protocol";
import { Card, errMsg, short } from "@/components/ui";
import { SponsorPerks } from "@/components/perks";
import { explorerAddress } from "@/lib/config";
import { fetchEvent, fetchGroup, markersByEvent, programUpgradeInfo, rootMatches } from "@/lib/chain";

type Marker = MarkerAccount & { address: PublicKey };
type Ticket = { id: string; rsvp?: Marker; checkin?: Marker };

const REPO = "https://github.com/ilge-ustun/private-tickets";
const time = (unix: number) => new Date(unix * 1000).toLocaleString();
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className={ok ? "check-ok" : "check-err"}>
      <span aria-hidden>{ok ? "✓" : "✗"}</span> {children}
    </li>
  );
}

export default function SponsorPage() {
  const params = useParams<{ id: string }>();
  const [eventPk, setEventPk] = useState<PublicKey | null>(null);
  const [ev, setEv] = useState<EventAccount | null>(null);
  const [group, setGroup] = useState<GroupAccount | null>(null);
  const [markers, setMarkers] = useState<Marker[] | null>(null);
  // undefined while loading, null if it couldn't be read.
  const [upgrade, setUpgrade] = useState<{ authority: PublicKey | null; slot: number } | null | undefined>(undefined);
  const [rootOk, setRootOk] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState("");
  const [recountError, setRecountError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    let pk: PublicKey;
    try {
      pk = new PublicKey(params.id);
    } catch {
      return setLoadError("This isn't an event address.");
    }
    setEventPk(pk);
    setBusy(true);
    setRecountError("");
    setRootOk(null);
    try {
      const e = await fetchEvent(pk);
      setEv(e);
      setGroup(await fetchGroup(e.group));
    } catch (e) {
      setBusy(false);
      return setLoadError(errMsg(e));
    }
    try {
      setMarkers(await markersByEvent(pk));
    } catch (e) {
      setRecountError(`Could not fetch the markers: ${errMsg(e)}`);
    }
    programUpgradeInfo().then(setUpgrade, () => setUpgrade(null));
    setBusy(false);
  }, [params.id]);

  useEffect(() => {
    load();
  }, [load]);

  const recount = useMemo(() => {
    if (!markers || !eventPk) return null;
    const rsvps = markers.filter((m) => m.kind === KIND_RSVP);
    const checkins = markers.filter((m) => m.kind === KIND_CHECKIN);
    const tickets = new Map<string, Ticket>();
    for (const m of rsvps) tickets.set(toHex(m.nullifier), { id: toHex(m.nullifier), rsvp: m });
    for (const m of checkins) {
      const id = toHex(m.nullifier);
      tickets.set(id, { ...(tickets.get(id) ?? { id }), checkin: m });
    }
    return {
      rsvps: rsvps.length,
      checkins: checkins.length,
      everyCheckinHasRsvp: checkins.every((m) => tickets.get(toHex(m.nullifier))?.rsvp),
      // Each marker lives at the address the program derives from (event, kind, ticket ID), so the
      // same ticket can't be counted twice.
      addressesMatch: markers.every((m) => m.event.equals(eventPk) && m.address.equals(markerPda(eventPk, m.kind, m.nullifier))),
      tickets: [...tickets.values()].sort((a, b) => (a.rsvp?.createdAt ?? 0) - (b.rsvp?.createdAt ?? 0)),
    };
  }, [markers, eventPk]);

  if (loadError) return <p className="status error">{loadError}</p>;
  if (!ev || !group || !eventPk) return <p className="muted">Loading the event from devnet…</p>;

  const active = group.commitments.filter((c) => c.some((b) => b)).length;
  const removed = group.memberCount - active;
  const showUp = ev.rsvpCount ? Math.round((ev.checkinCount / ev.rsvpCount) * 100) : 0;

  return (
    <>
      <p className="eyebrow" style={{ marginTop: 16 }}>
        Sponsor view
      </p>
      <h1>{ev.title || "Untitled event"}</h1>
      <p className="lead">
        Every number here is read from Solana devnet by your browser. Nothing comes from our servers, so you can check
        the counts without trusting the host, the issuer or us.
      </p>

      <div className="grid3">
        <Card title="Going">
          <p className="big-number">
            {ev.rsvpCount}
            <span className="muted" style={{ fontSize: "1rem", fontWeight: 400 }}>
              {" "}
              / {ev.capacity}
            </span>
          </p>
          <p className="muted">Members who RSVP&apos;d</p>
        </Card>
        <Card title="Checked in">
          <p className="big-number">{ev.checkinCount}</p>
          <p className="muted">Scanned at the door</p>
        </Card>
        <Card title="Showed up" className="stat-accent">
          <p className="big-number">{showUp}%</p>
          <p className="muted">Of those who RSVP&apos;d</p>
        </Card>
      </div>

      <Card
        title="Recount from the chain"
        aside={
          <button type="button" className="secondary small" onClick={load} disabled={busy}>
            {busy ? "Counting…" : "Recount"}
          </button>
        }
      >
        <p className="muted">
          The program writes one marker per ticket, only after it has verified a zero-knowledge proof that the ticket
          belongs to a group member. This fetches every marker of this event and checks them against the counters above.
        </p>
        {recountError && <p className="status error">{recountError}</p>}
        {recount && (
          <>
            <ul className="checks">
              <Check ok={recount.rsvps === ev.rsvpCount}>
                {plural(recount.rsvps, "RSVP marker")} found; the counter says {ev.rsvpCount}
              </Check>
              <Check ok={recount.checkins === ev.checkinCount}>
                {plural(recount.checkins, "check-in marker")} found; the counter says {ev.checkinCount}
              </Check>
              <Check ok={recount.everyCheckinHasRsvp}>Every check-in belongs to a ticket that RSVP&apos;d</Check>
              <Check ok={recount.addressesMatch}>
                Every marker sits at the address derived from its ticket ID, so no ticket is counted twice
              </Check>
            </ul>
            {recount.tickets.length > 0 && (
              <table>
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>RSVP</th>
                    <th>Checked in</th>
                  </tr>
                </thead>
                <tbody>
                  {recount.tickets.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <code title={t.id}>{short(t.id, 6)}</code>
                      </td>
                      <td>
                        {t.rsvp ? (
                          <a href={explorerAddress(t.rsvp.address.toBase58())} target="_blank" rel="noreferrer">
                            {time(t.rsvp.createdAt)}
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        {t.checkin ? (
                          <a href={explorerAddress(t.checkin.address.toBase58())} target="_blank" rel="noreferrer">
                            {time(t.checkin.createdAt)}
                          </a>
                        ) : (
                          <span className="muted">not yet</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="muted">
              A ticket ID is the member&apos;s nullifier for this event: the same member always gets the same one, so
              one member is one ticket, but it can&apos;t be traced back to which member it is.
            </p>
          </>
        )}
      </Card>

      <SponsorPerks eventPk={eventPk} ev={ev} />

      <Card title="Who could RSVP">
        <p>
          Members of group{" "}
          <a href={explorerAddress(ev.group.toBase58())} target="_blank" rel="noreferrer" className="mono">
            {short(ev.group.toBase58(), 6)}
          </a>
          : <strong>{active}</strong> member{active === 1 ? "" : "s"}
          {removed > 0 && <> ({removed} removed)</>}, admitted by issuer{" "}
          <a href={explorerAddress(group.issuer.toBase58())} target="_blank" rel="noreferrer" className="mono">
            {short(group.issuer.toBase58(), 6)}
          </a>
          .
        </p>
        <div className="row">
          <button type="button" className="secondary small" onClick={() => setRootOk(rootMatches(group))}>
            Verify group root
          </button>
          {rootOk === true && <span className="pill ok">root = hash of the {plural(group.memberCount, "stored commitment")}</span>}
          {rootOk === false && <span className="pill err">root does not match the stored commitments</span>}
        </div>
        <p className="muted">
          Proofs are checked against this root. Rebuilding it here shows that every ticket comes from{" "}
          {active === 1 ? "the one member above" : `one of these ${active} members`}. It can&apos;t show that each commitment is a different real person: that is the
          issuer&apos;s job, and extra fake members would show up here as extra commitments.
        </p>
      </Card>

      <Card title="What you still trust">
        <ul>
          <li>
            The program&apos;s code (
            <a href={REPO} target="_blank" rel="noreferrer">
              source
            </a>
            ).{" "}
            {upgrade === undefined
              ? "Checking who can upgrade it…"
              : upgrade === null
                ? "Couldn't read who can upgrade it; check the program on Explorer."
                : upgrade.authority
                ? `Key ${short(upgrade.authority.toBase58(), 4)} can still upgrade it; it was last deployed at slot ${upgrade.slot}.`
                : "It is frozen: nobody can change it."}
          </li>
          <li>The issuer, to admit one commitment per real person.</li>
          <li>The door device: the host registers its key, and each check-in needs a fresh code it signed.</li>
        </ul>
        <p className="muted">
          Event{" "}
          <a href={explorerAddress(eventPk.toBase58())} target="_blank" rel="noreferrer" className="mono">
            {short(eventPk.toBase58(), 6)}
          </a>{" "}
          · host{" "}
          <a href={explorerAddress(ev.host.toBase58())} target="_blank" rel="noreferrer" className="mono">
            {short(ev.host.toBase58(), 6)}
          </a>{" "}
          · <Link href={`/e/${eventPk.toBase58()}`}>event page</Link>
        </p>
      </Card>
    </>
  );
}
