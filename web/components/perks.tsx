"use client";
// Perks: a sponsor funds a USDC payout for the people who checked in to an event. Each attendee
// claims once, anonymously, to a fresh wallet kept in their browser, and can spend it on x402
// items (here: the event's slides) without SOL or an account.
import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Keypair, PublicKey } from "@solana/web3.js";
import type { Identity } from "@semaphore-protocol/identity";
import {
  associatedTokenAddress,
  createAtaIdempotentInstruction,
  createPerkInstruction,
  msgPerkRaw,
  perkAddresses,
  scopeRaw,
  splTransferInstruction,
  USDC_DEVNET_MINT,
  type EventAccount,
  type PerkAccount,
  type PerkClaimAccount,
} from "@ptix/protocol";
import { Card, CopyButton, errMsg, KeyCard, short, Status, type StatusT } from "@/components/ui";
import { explorerAddress, explorerTx } from "@/lib/config";
import { claimsByPerk, fetchGroup, perksByEvent, sendTx, tokenBalance, usdc } from "@/lib/chain";
import { loadOrCreateKeypair, readKeypair, readValue, writeValue } from "@/lib/local";
import { proveMembership } from "@/lib/prove";
import { callFunction } from "@/lib/supabase";
import { payAndFetch } from "@/lib/x402-client";

type Perk = PerkAccount & { address: PublicKey };
type Claim = PerkClaimAccount & { address: PublicKey };

const USDC_FAUCET = "https://faucet.circle.com";

// Pollar's SDK loads only when a sponsor opens the Pollar option.
const PollarFunding = dynamic(() => import("@/components/pollar-funding"), {
  ssr: false,
  loading: () => <p className="muted">Loading Pollar…</p>,
});
const toBase = (s: string) => BigInt(Math.round(Number(s) * 1e6));

// ---------------------------------------------------------------- sponsor

/** Sponsor view: fund a perk, then see each perk's claims recounted from the chain. */
export function SponsorPerks({ eventPk, ev }: { eventPk: PublicKey; ev: EventAccount }) {
  const [perks, setPerks] = useState<{ perk: Perk; claims: Claim[]; vault: bigint }[] | null>(null);
  const [sponsor, setSponsor] = useState<Keypair | null>(null);
  const [usdcBal, setUsdcBal] = useState<bigint | null>(null);
  const [form, setForm] = useState({ title: "Spend it on x402", amount: "0.10", count: String(Math.min(ev.capacity, 20)), days: "7" });
  const [status, setStatus] = useState<StatusT>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [method, setMethod] = useState<"pollar" | "key">("pollar");

  const load = useCallback(async () => {
    const list = await perksByEvent(eventPk);
    setPerks(
      await Promise.all(
        list.map(async (perk) => ({ perk, claims: await claimsByPerk(perk.address), vault: await tokenBalance(perk.address, perk.mint) })),
      ),
    );
  }, [eventPk]);

  useEffect(() => {
    load().catch(() => setPerks([]));
    const k = readKeypair("sponsor");
    if (k) setSponsor(k);
  }, [load]);

  useEffect(() => {
    if (sponsor) tokenBalance(sponsor.publicKey).then(setUsdcBal, () => setUsdcBal(null));
  }, [sponsor, status]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sponsor) return;
    try {
      const amount = toBase(form.amount);
      const count = Number(form.count);
      if (!(amount > 0n) || !(count > 0)) throw new Error("Amount and number of attendees must be above zero.");
      const total = amount * BigInt(count);
      if (usdcBal !== null && usdcBal < total) throw new Error(`This needs ${usdc(total)} USDC; the sponsor key holds ${usdc(usdcBal)}.`);
      setStatus({ kind: "busy", text: "Funding the perk…" });
      // The perk's address (and vault) is a hash of all its settings, sponsor included.
      const settings = {
        event: eventPk,
        sponsor: sponsor.publicKey,
        mint: USDC_DEVNET_MINT,
        amount,
        maxClaims: count,
        expiresAt: Math.floor(Date.now() / 1000) + Number(form.days) * 86_400,
        title: form.title.trim(),
      };
      const { perk, vault } = perkAddresses(settings);
      await sendTx(
        [
          createAtaIdempotentInstruction(sponsor.publicKey, perk, USDC_DEVNET_MINT),
          splTransferInstruction(associatedTokenAddress(sponsor.publicKey, USDC_DEVNET_MINT), vault, sponsor.publicKey, total),
          createPerkInstruction({ ...settings, payer: sponsor.publicKey }),
        ],
        sponsor,
      );
      setStatus({ kind: "ok", text: `Perk funded with ${usdc(total)} USDC.` });
      setShowCreate(false);
      await load();
    } catch (err) {
      setStatus({ kind: "error", text: errMsg(err) });
    }
  };

  return (
    <Card
      title="Perks for attendees"
      aside={
        <button type="button" className="secondary small" onClick={() => load()}>
          Recount
        </button>
      }
    >
      <p className="muted">
        A perk pays USDC to each person who checked in, once, to a fresh wallet they choose. Claims are anonymous: you
        see how many, and which wallets, but not who.
      </p>
      {perks === null ? (
        <p className="muted">Loading perks…</p>
      ) : perks.length === 0 ? (
        <p className="muted">No perks for this event yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Perk</th>
              <th>Claimed</th>
              <th>Left in vault</th>
            </tr>
          </thead>
          <tbody>
            {perks.map(({ perk, claims, vault }) => (
              <tr key={perk.address.toBase58()}>
                <td>
                  <a href={explorerAddress(perk.address.toBase58())} target="_blank" rel="noreferrer">
                    {perk.title || "Perk"}
                  </a>
                  <br />
                  <span className="muted">{usdc(perk.amount)} USDC each · until {new Date(perk.expiresAt * 1000).toLocaleDateString()}</span>
                </td>
                <td>
                  <span className={claims.length === perk.claims ? "check-ok" : "check-err"}>
                    <span aria-hidden>{claims.length === perk.claims ? "✓" : "✗"}</span> {claims.length} / {perk.maxClaims}
                  </span>
                  <br />
                  <span className="muted">counter says {perk.claims}</span>
                </td>
                <td>{usdc(vault)} USDC</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {!showCreate ? (
        <p>
          <button type="button" className="secondary small" onClick={() => setShowCreate(true)}>
            Fund a perk
          </button>
        </p>
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="How to pay">
            <button type="button" role="tab" aria-selected={method === "pollar"} className={method === "pollar" ? "tab on" : "tab"} onClick={() => setMethod("pollar")}>
              With Pollar (Google)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={method === "key"}
              className={method === "key" ? "tab on" : "tab"}
              onClick={() => {
                setSponsor(loadOrCreateKeypair("sponsor"));
                setMethod("key");
              }}
            >
              With a key in this browser
            </button>
          </div>
          {method === "pollar" ? (
            <PollarFunding eventPk={eventPk} ev={ev} onDone={() => load()} />
          ) : (
            sponsor && (
              <>
                <KeyCard title="Sponsor key" keypair={sponsor} purpose="It pays the perk's USDC and the account rent." minSol={0.02} />
                <p className="hint">
                  USDC: <strong>{usdcBal === null ? "…" : usdc(usdcBal)}</strong>. Get devnet USDC at{" "}
                  <a href={USDC_FAUCET} target="_blank" rel="noreferrer">
                    faucet.circle.com
                  </a>{" "}
                  (choose Solana Devnet) for <code>{short(sponsor.publicKey.toBase58(), 6)}</code>{" "}
                  <CopyButton text={sponsor.publicKey.toBase58()} />
                </p>
                <form onSubmit={create} className="grid2">
                  <label>
                    Title
                    <input value={form.title} maxLength={64} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                  </label>
                  <label>
                    USDC per attendee
                    <input value={form.amount} inputMode="decimal" onChange={(e) => setForm({ ...form, amount: e.target.value })} />
                  </label>
                  <label>
                    For how many attendees
                    <input value={form.count} inputMode="numeric" onChange={(e) => setForm({ ...form, count: e.target.value })} />
                  </label>
                  <label>
                    Valid for (days)
                    <input value={form.days} inputMode="numeric" onChange={(e) => setForm({ ...form, days: e.target.value })} />
                  </label>
                  <div>
                    <button type="submit" disabled={status?.kind === "busy"}>
                      Fund {(() => {
                        try {
                          return usdc(toBase(form.amount) * BigInt(Number(form.count) || 0));
                        } catch {
                          return "…";
                        }
                      })()}{" "}
                      USDC
                    </button>
                  </div>
                </form>
              </>
            )
          )}
        </>
      )}
      <Status s={status} />
    </Card>
  );
}

// ---------------------------------------------------------------- attendee

/** Event page: claim the event's perks to the perk wallet, and spend from it with x402. */
export function AttendeePerks({ eventPk, ev, identity, checkedIn }: { eventPk: PublicKey; ev: EventAccount; identity: Identity; checkedIn: boolean }) {
  const [perks, setPerks] = useState<Perk[]>([]);
  const [wallet, setWallet] = useState<Keypair | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [claimed, setClaimed] = useState<Record<string, string>>({});
  const [slides, setSlides] = useState<{ title: string; slides: { heading: string; body: string }[]; tx?: string } | null>(null);
  const [status, setStatus] = useState<StatusT>(null);

  const refreshBalance = useCallback(async (w: Keypair | null) => {
    if (w) setBalance(await tokenBalance(w.publicKey).catch(() => null));
  }, []);

  const loadPerks = useCallback(async () => {
    const list = await perksByEvent(eventPk);
    setPerks(list);
    setClaimed(
      Object.fromEntries(
        list.flatMap((p) => {
          const v = readValue(`ptix:perk:${p.address.toBase58()}`);
          return v ? [[p.address.toBase58(), v]] : [];
        }),
      ),
    );
  }, [eventPk]);

  useEffect(() => {
    loadPerks().catch(() => setPerks([]));
    const w = readKeypair("wallet");
    setWallet(w);
    refreshBalance(w);
  }, [loadPerks, refreshBalance]);

  if (perks.length === 0) return null;

  const claim = async (perk: Perk) => {
    const key = perk.address.toBase58();
    try {
      const w = loadOrCreateKeypair("wallet");
      setWallet(w);
      const g = await fetchGroup(ev.group);
      const f = await proveMembership(identity, g, msgPerkRaw(perk.address.toBytes(), w.publicKey.toBytes()), scopeRaw(eventPk.toBytes()), (stage) =>
        setStatus({ kind: "busy", text: stage === "download" ? "Downloading the proving files…" : "Building your claim proof…" }),
      );
      const { secs, ...proof } = f;
      setStatus({ kind: "busy", text: `Proof built in ${secs} s. Claiming…` });
      const res = await callFunction("relay", { action: "perk", event: eventPk.toBase58(), perk: key, ...proof, recipient: w.publicKey.toBase58() });
      if (res.status === 200 && res.sig) {
        writeValue(`ptix:perk:${key}`, res.sig);
        setClaimed((c) => ({ ...c, [key]: res.sig! }));
        setStatus({ kind: "ok", text: `${usdc(perk.amount)} USDC is in your perk wallet.`, href: explorerTx(res.sig), hrefLabel: "Payout on Explorer" });
        await Promise.all([refreshBalance(w), loadPerks().catch(() => {})]);
      } else if (res.status === 409 && /already claimed/.test(res.error ?? "")) {
        writeValue(`ptix:perk:${key}`, "already");
        setClaimed((c) => ({ ...c, [key]: "already" }));
        setStatus({ kind: "info", text: "This ticket already claimed this perk." });
      } else {
        setStatus({ kind: "error", text: [res.error ?? `relay failed (${res.status})`, res.reason].filter(Boolean).join(": ") });
      }
    } catch (e) {
      setStatus({ kind: "error", text: errMsg(e) });
    }
  };

  const buySlides = async () => {
    if (!wallet) return;
    try {
      setStatus({ kind: "busy", text: "Paying 0.01 USDC with x402…" });
      const r = await payAndFetch("/api/paid/slides", wallet);
      if (r.error) throw new Error(r.error);
      setSlides({ ...(r.body as { title: string; slides: { heading: string; body: string }[] }), tx: r.tx });
      setStatus(null);
      await refreshBalance(wallet);
    } catch (e) {
      setStatus({ kind: "error", text: errMsg(e) });
    }
  };

  return (
    <Card title="Perks">
      <ul className="perk-list">
        {perks.map((p) => {
          const key = p.address.toBase58();
          const done = claimed[key];
          const left = p.maxClaims - p.claims;
          return (
            <li key={key}>
              <strong>{p.title || "Perk"}</strong> <span className="muted">· {usdc(p.amount)} USDC · {left} left</span>
              <div className="row">
                {done ? (
                  <span className="pill ok">claimed</span>
                ) : !checkedIn ? (
                  <span className="muted">Check in at the door to claim this.</span>
                ) : (
                  <button type="button" className="small" onClick={() => claim(p)} disabled={status?.kind === "busy" || left <= 0}>
                    Claim anonymously
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {wallet && (
        <div className="hint">
          <p>
            Perk wallet{" "}
            <a href={explorerAddress(wallet.publicKey.toBase58())} target="_blank" rel="noreferrer" className="mono">
              {short(wallet.publicKey.toBase58(), 4)}
            </a>
            : <strong>{balance === null ? "…" : usdc(balance)} USDC</strong>, 0 SOL needed. A fresh wallet in this browser,
            not linked to your identity.
          </p>
          {balance !== null && balance > 0n && (
            <button type="button" className="secondary small" onClick={buySlides} disabled={status?.kind === "busy"}>
              Buy the event slides: 0.01 USDC with x402
            </button>
          )}
        </div>
      )}
      <Status s={status} />
      {slides && (
        <div className="slides">
          <h3>{slides.title}</h3>
          {slides.slides.map((s) => (
            <section key={s.heading}>
              <h4>{s.heading}</h4>
              <p>{s.body}</p>
            </section>
          ))}
          {slides.tx && (
            <p className="muted">
              Paid with x402.{" "}
              <a href={explorerTx(slides.tx)} target="_blank" rel="noreferrer">
                Payment on Explorer
              </a>
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
