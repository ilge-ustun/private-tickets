"use client";
// Fund a perk with Pollar: the sponsor signs in with Google, gets a Solana wallet (custodied via
// Pollar, fees sponsored by the app), and pays amount × attendees in USDC straight into the vault
// of the perk with these settings. Pollar wallets pay but can't sign program instructions, so our
// relayer then writes the perk record (perk_create): the perk's ID is a hash of its settings, so
// the vault can only ever belong to what the sponsor paid for. Loaded only when a sponsor opens it.
import { useCallback, useEffect, useState } from "react";
import { PollarProvider, usePollar, addressForChain } from "@pollar/react";
import "@pollar/react/styles.css";
import { PublicKey } from "@solana/web3.js";
import { perkAddresses, USDC_DEVNET_MINT, type EventAccount } from "@ptix/protocol";
import { CopyButton, errMsg, short, Status, type StatusT } from "@/components/ui";
import { explorerAddress, explorerTx } from "@/lib/config";
import { tokenBalance, usdc } from "@/lib/chain";
import { callFunction } from "@/lib/supabase";

type Form = { title: string; amount: string; count: string; days: string };
const toBase = (s: string) => BigInt(Math.round(Number(s) * 1e6));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function Funding({ eventPk, ev, onDone }: { eventPk: PublicKey; ev: EventAccount; onDone: () => void }) {
  const p = usePollar();
  const wallet = addressForChain(p.wallets, "SOLANA");
  const [balance, setBalance] = useState<bigint | null>(null);
  const [form, setForm] = useState<Form>({ title: "Spend it on x402", amount: "0.10", count: String(Math.min(ev.capacity, 20)), days: "7" });
  const [status, setStatus] = useState<StatusT>(null);
  // Settings already paid for (if writing the record failed, it can be retried without paying again).
  const [paid, setPaid] = useState<{ settings: Parameters<typeof perkAddresses>[0]; payment?: string } | null>(null);

  const refresh = useCallback(async () => {
    if (wallet) setBalance(await tokenBalance(new PublicKey(wallet)).catch(() => null));
  }, [wallet]);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const [watchUntil, setWatchUntil] = useState(0);
  const topUp = () => {
    p.openRampModal();
    setWatchUntil(Date.now() + 15 * 60_000);
  };
  useEffect(() => {
    if (!watchUntil) return;
    const t = setInterval(() => (Date.now() > watchUntil ? setWatchUntil(0) : refresh()), 10_000);
    return () => clearInterval(t);
  }, [watchUntil, refresh]);

  let total = 0n;
  try {
    total = toBase(form.amount) * BigInt(Number(form.count) || 0);
  } catch {
    total = 0n;
  }

  const writeRecord = async (settings: Parameters<typeof perkAddresses>[0], payment?: string) => {
    setStatus({ kind: "busy", text: "Paid. Our relayer is writing the perk on Solana…" });
    const res = (await callFunction("relay", {
      action: "perk_create",
      event: settings.event.toBase58(),
      sponsor: settings.sponsor.toBase58(),
      title: settings.title,
      amount: settings.amount.toString(),
      maxClaims: settings.maxClaims,
      expiresAt: settings.expiresAt,
    })) as { status: number; sig?: string; error?: string; reason?: string };
    if (res.status === 200 || /already exists/.test(res.error ?? "")) {
      setPaid(null);
      setStatus({
        kind: "ok",
        text: `Perk funded with ${usdc(settings.amount * BigInt(settings.maxClaims))} USDC via Pollar.`,
        href: explorerTx(payment ?? res.sig ?? ""),
        hrefLabel: payment ? "Payment on Explorer" : "Perk on Explorer",
      });
      onDone();
      refresh();
    } else {
      setPaid({ settings, payment });
      setStatus({ kind: "error", text: `Paid, but the perk record wasn't written: ${[res.error, res.reason].filter(Boolean).join(": ")}` });
    }
  };

  const fund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wallet) return;
    try {
      const amount = toBase(form.amount);
      const maxClaims = Number(form.count);
      if (!(amount > 0n) || !(maxClaims > 0)) throw new Error("Amount and number of attendees must be above zero.");
      if (balance !== null && balance < total) throw new Error(`This needs ${usdc(total)} USDC; your Pollar wallet holds ${usdc(balance)}.`);
      const settings = {
        event: eventPk,
        sponsor: new PublicKey(wallet),
        mint: USDC_DEVNET_MINT,
        amount,
        maxClaims,
        expiresAt: Math.floor(Date.now() / 1000) + Number(form.days) * 86_400,
        title: form.title.trim(),
      };
      const { perk } = perkAddresses(settings);
      setStatus({ kind: "busy", text: `Paying ${usdc(total)} USDC from your Pollar wallet into the perk's vault…` });
      const out = await p.sendPayment({ chain: "SOLANA", destination: perk.toBase58(), amount: total.toString(), mint: USDC_DEVNET_MINT.toBase58() });
      if (out.status !== "success" && out.status !== "pending") throw new Error(`Pollar payment failed: ${JSON.stringify(out).slice(0, 200)}`);
      const payment = "hash" in out ? out.hash : undefined;
      // Wait until the vault shows the payment (Pollar returns as soon as it's sent).
      for (let i = 0; i < 30 && (await tokenBalance(perk).catch(() => 0n)) < total; i++) await sleep(2000);
      await writeRecord(settings, payment);
    } catch (err) {
      setStatus({ kind: "error", text: errMsg(err) });
    }
  };

  if (!p.isAuthenticated) {
    return (
      <div className="pollar-box">
        <p className="muted">
          No crypto needed: sign in with Google and Pollar gives you a USDC wallet on Solana. Pollar pays the network
          fees.
        </p>
        <div className="row">
          <button type="button" onClick={() => p.login({ provider: "google" })} disabled={p.configStatus !== "ready"}>
            Sign in with Google
          </button>
          <button type="button" className="secondary" onClick={p.openLoginModal} disabled={p.configStatus !== "ready"}>
            Other ways
          </button>
        </div>
        {p.configStatus === "error" && <p className="status error">Couldn&apos;t reach Pollar. Reload and try again.</p>}
      </div>
    );
  }
  if (!wallet) {
    return (
      <div className="pollar-box">
        <p className="muted">Signed in. Your Solana wallet isn&apos;t ready yet.</p>
        <div className="row">
          <button type="button" onClick={() => p.createWallet().catch((e) => setStatus({ kind: "error", text: errMsg(e) }))}>
            Create my wallet
          </button>
          <button type="button" className="secondary small" onClick={p.logout}>
            Sign out
          </button>
        </div>
        <Status s={status} />
      </div>
    );
  }
  return (
    <div className="pollar-box">
      <p className="hint">
        Pollar wallet{" "}
        <a className="mono" href={explorerAddress(wallet)} target="_blank" rel="noreferrer">
          {short(wallet, 4)}
        </a>{" "}
        <CopyButton text={wallet} />: <strong>{balance === null ? "…" : usdc(balance)} USDC</strong>, no SOL needed.{" "}
        <button type="button" className="secondary small" onClick={refresh}>
          Refresh
        </button>{" "}
        <button type="button" className="secondary small" onClick={p.logout}>
          Sign out
        </button>
      </p>
      <form onSubmit={fund} className="grid2">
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
        <div className="row" style={{ gridColumn: "1 / -1", alignItems: "center" }}>
          <button type="submit" disabled={status?.kind === "busy" || total <= 0n}>
            Pay {usdc(total)} USDC with Pollar
          </button>
          {/* Pollar's own ramp: local money (bank transfer, PIX) in, USDC on Solana out, through its providers. */}
          <button type="button" className="secondary" onClick={topUp}>
            Top up with local money
          </button>
        </div>
        <p className="muted" style={{ gridColumn: "1 / -1", margin: 0 }}>
          Top up by bank transfer or PIX through Pollar&apos;s partners (in test mode: a sandbox bank). Test USDC also
          comes from{" "}
          <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">
            faucet.circle.com
          </a>
          .
        </p>
      </form>
      {paid && (
        <p>
          <button type="button" className="secondary" onClick={() => writeRecord(paid.settings, paid.payment)} disabled={status?.kind === "busy"}>
            Try writing the perk again (no new payment)
          </button>
        </p>
      )}
      <Status s={status} />
    </div>
  );
}

export default function PollarFunding(props: { eventPk: PublicKey; ev: EventAccount; onDone: () => void }) {
  const apiKey = process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY;
  if (!apiKey) return <p className="status error">Pollar isn&apos;t configured for this site (NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY).</p>;
  return (
    <PollarProvider client={{ apiKey }}>
      <Funding {...props} />
    </PollarProvider>
  );
}
