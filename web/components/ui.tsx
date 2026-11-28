"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { LAMPORTS_PER_SOL, PublicKey, type Keypair } from "@solana/web3.js";
import { connection, groupName } from "@/lib/chain";
import { explorerAddress } from "@/lib/config";

export type StatusT = { kind: "busy" | "ok" | "error" | "info"; text: string; href?: string; hrefLabel?: string } | null;

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const short = (s: string, n = 4) => (s.length > 2 * n + 1 ? `${s.slice(0, n)}…${s.slice(-n)}` : s);

/** A group's name from the chain, or its short address while loading or if it has none. */
export function GroupName({ group, link = true }: { group: PublicKey | string; link?: boolean }) {
  const addr = typeof group === "string" ? group : group.toBase58();
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setName(null);
    groupName(new PublicKey(addr))
      .then((n) => live && setName(n))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [addr]);
  const label = name ? <strong>{name}</strong> : <code>{short(addr, 6)}</code>;
  return link ? (
    <a href={explorerAddress(addr)} target="_blank" rel="noreferrer" title={addr} className="group-name">
      {label}
    </a>
  ) : (
    <span title={addr} className="group-name">
      {label}
    </span>
  );
}

export function Status({ s }: { s: StatusT }) {
  if (!s) return null;
  return (
    <p className={`status ${s.kind}`} role={s.kind === "error" ? "alert" : "status"}>
      {s.kind === "busy" && <span className="spinner" aria-hidden />}
      <span>
        {s.text}
        {s.href && (
          <>
            {" "}
            <a href={s.href} target="_blank" rel="noreferrer">
              {s.hrefLabel ?? "View on Explorer"}
            </a>
          </>
        )}
      </span>
    </p>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="secondary small"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

/** One step of a numbered flow: done (✓), the current one, or still to come. */
export function Step({ n, title, state, children }: { n: number; title: string; state: "done" | "current" | "todo"; children?: ReactNode }) {
  return (
    <section className={`card step step-${state}`} aria-current={state === "current" ? "step" : undefined}>
      <div className="card-head">
        <h2>
          <span className="step-n" aria-hidden>
            {state === "done" ? "✓" : n}
          </span>{" "}
          {title}
        </h2>
        {state === "done" && <span className="pill ok">done</span>}
      </div>
      {children}
    </section>
  );
}

export function Card({ title, children, aside, className }: { title: string; children: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <section className={className ? `card ${className}` : "card"}>
      <div className="card-head">
        <h2>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A devnet keypair kept in this browser, with its balance and how to fund it. */
export function KeyCard({ title, keypair, purpose, minSol }: { title: string; keypair: Keypair | null; purpose: string; minSol: number }) {
  const [lamports, setLamports] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState(false);
  // Shows "Checking…" while it asks devnet, and says so if devnet didn't answer (e.g. rate limits).
  const refresh = useCallback(async () => {
    if (!keypair) return;
    setChecking(true);
    setFailed(false);
    try {
      setLamports(await connection().getBalance(keypair.publicKey));
    } catch {
      setFailed(true);
    } finally {
      setChecking(false);
    }
  }, [keypair]);
  useEffect(() => {
    refresh();
  }, [refresh]);

  if (!keypair) return <Card title={title}>Loading…</Card>;
  const addr = keypair.publicKey.toBase58();
  const sol = lamports === null ? null : lamports / LAMPORTS_PER_SOL;
  return (
    <Card
      title={title}
      aside={
        <button type="button" className="secondary small" onClick={refresh} disabled={checking}>
          {checking ? "Checking…" : "Refresh"}
        </button>
      }
    >
      <p className="muted">A devnet key kept in this browser. {purpose}</p>
      <div className="row">
        <a className="mono" href={explorerAddress(addr)} target="_blank" rel="noreferrer">
          {addr}
        </a>
        <CopyButton text={addr} />
      </div>
      <p>
        Balance: <strong>{sol === null ? "…" : `${sol.toFixed(4)} SOL`}</strong>
        {failed && <span className="muted"> · couldn&apos;t reach devnet, try again in a moment</span>}
      </p>
      {sol !== null && sol < minSol && (
        <p className="hint">
          Needs about {minSol} SOL. From the repo: <code>npx tsx scripts/fund.ts {addr} {minSol}</code>
        </p>
      )}
    </Card>
  );
}
