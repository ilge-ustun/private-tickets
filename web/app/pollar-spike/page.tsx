"use client";
// Pollar test (branch pollar-spike only): can a sponsor who signs in with Google pay devnet USDC,
// with fees sponsored by Pollar, straight into a perk's vault (the token account of a program
// address)? This page answers: which chains the app has, the Solana wallet, and two transfers.
import { useCallback, useEffect, useState } from "react";
import { PollarProvider, usePollar, addressForChain } from "@pollar/react";
import "@pollar/react/styles.css";
import { PublicKey } from "@solana/web3.js";
import { associatedTokenAddress, perkPda, USDC_DEVNET_MINT } from "@ptix/protocol";
import { explorerAddress, explorerTx } from "@/lib/config";
import { errMsg } from "@/components/ui";
import { tokenBalance, usdc } from "@/lib/chain";

// A perk-style vault: the USDC account of a program address (no perk record needed for the test).
const TEST_PERK = perkPda(new TextEncoder().encode("pollar-spike-01!"));
const TEST_VAULT = associatedTokenAddress(TEST_PERK, USDC_DEVNET_MINT);

function Spike() {
  const p = usePollar();
  const [log, setLog] = useState<string[]>([]);
  const [bal, setBal] = useState<{ wallet: bigint; vault: bigint } | null>(null);
  const add = (line: string) => setLog((l) => [`${new Date().toLocaleTimeString()}  ${line}`, ...l]);
  const app = (p.appConfig as unknown as { application?: { name?: string; chains?: unknown } } | null)?.application;
  const solana = addressForChain(p.wallets, "SOLANA");

  const refresh = useCallback(async () => {
    const wallet = solana ? await tokenBalance(new PublicKey(solana)).catch(() => 0n) : 0n;
    const vault = await tokenBalance(TEST_PERK).catch(() => 0n);
    setBal({ wallet, vault });
  }, [solana]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const send = async (destination: string, label: string) => {
    add(`sending 0.01 USDC to ${label} (${destination.slice(0, 6)}…)`);
    try {
      const out = await p.sendPayment({ chain: "SOLANA", destination, amount: "10000", mint: USDC_DEVNET_MINT.toBase58() });
      add(`result: ${JSON.stringify(out).slice(0, 300)}`);
      if ("hash" in out && out.hash) add(`tx: ${explorerTx(out.hash)}`);
    } catch (e) {
      add(`error: ${errMsg(e)}`);
    }
    setTimeout(refresh, 3000);
  };

  return (
    <>
      <h1>Pollar test</h1>
      <section className="card">
        <h2>1. The app</h2>
        <p>
          Config: <b>{p.configStatus}</b> · name: {app?.name ?? "?"} · chains: <code>{JSON.stringify(app?.chains ?? null)}</code>
        </p>
      </section>
      <section className="card">
        <h2>2. Sign in</h2>
        {p.isAuthenticated ? (
          <>
            <p>
              Signed in ({p.verified ? "verified" : "verifying…"}) · has wallet: {String(p.hasWallet)}
            </p>
            <ul>
              {p.wallets.map((w) => (
                <li key={`${w.chain}-${w.address}`}>
                  {w.chain ?? "?"} · {w.custody} · <code>{w.address}</code>
                </li>
              ))}
            </ul>
            {!p.hasWallet && (
              <button type="button" className="secondary small" onClick={() => p.createWallet().then(() => add("wallet created"), (e) => add(`createWallet: ${errMsg(e)}`))}>
                Create wallet
              </button>
            )}{" "}
            <button type="button" className="secondary small" onClick={p.logout}>
              Sign out
            </button>
          </>
        ) : (
          <div className="row">
            <button type="button" onClick={() => p.login({ provider: "google" })}>
              Sign in with Google
            </button>
            <button type="button" className="secondary" onClick={p.openLoginModal}>
              Other ways
            </button>
          </div>
        )}
      </section>
      <section className="card">
        <h2>3. Pay a perk vault</h2>
        <p>
          Solana wallet:{" "}
          {solana ? (
            <a className="mono" href={explorerAddress(solana)} target="_blank" rel="noreferrer">
              {solana}
            </a>
          ) : (
            "none yet"
          )}{" "}
          · USDC: <b>{bal ? usdc(bal.wallet) : "…"}</b>
        </p>
        <p>
          Test vault owner (a program address):{" "}
          <a className="mono" href={explorerAddress(TEST_PERK.toBase58())} target="_blank" rel="noreferrer">
            {TEST_PERK.toBase58()}
          </a>
          <br />
          Its USDC account:{" "}
          <a className="mono" href={explorerAddress(TEST_VAULT.toBase58())} target="_blank" rel="noreferrer">
            {TEST_VAULT.toBase58()}
          </a>{" "}
          · USDC: <b>{bal ? usdc(bal.vault) : "…"}</b>
        </p>
        <div className="row">
          <button type="button" disabled={!solana} onClick={() => send(TEST_PERK.toBase58(), "the vault's owner (program address)")}>
            Send 0.01 to the owner
          </button>
          <button type="button" className="secondary" disabled={!solana} onClick={() => send(TEST_VAULT.toBase58(), "the vault account itself")}>
            Send 0.01 to the account
          </button>
          <button type="button" className="secondary small" onClick={refresh}>
            Refresh balances
          </button>
        </div>
      </section>
      <section className="card">
        <h2>Log</h2>
        <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>{log.join("\n") || "—"}</pre>
      </section>
    </>
  );
}

export default function PollarSpikePage() {
  const apiKey = process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY;
  if (!apiKey) return <p className="status error">NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY is not set in this build.</p>;
  return (
    <PollarProvider client={{ apiKey }}>
      <Spike />
    </PollarProvider>
  );
}
