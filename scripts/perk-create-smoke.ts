/**
 * The sponsor path without Pollar's UI: pay a perk's vault for its settings (as a Pollar wallet
 * does), then ask the deployed relay to write the perk record (perk_create). Also checks that the
 * same perk can't be created twice and that an unfunded one is refused.
 *   npx tsx scripts/perk-create-smoke.ts <event address>
 * The test buyer (keys/x402-buyer.json) plays the sponsor; the deployer pays fees.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, Transaction } from "@solana/web3.js";
import {
  associatedTokenAddress,
  createAtaIdempotentInstruction,
  parsePerk,
  perkAddresses,
  splTransferInstruction,
  USDC_DEVNET_MINT,
} from "@ptix/protocol";

const event = new PublicKey(process.argv[2] ?? "");
const env = Object.fromEntries(
  readFileSync("web/.env.local", "utf8")
    .split("\n")
    .filter((l) => l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
const relayUrl = `${env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/relay`;
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
const deployer = load("keys/deployer.json");
const sponsor = load("keys/x402-buyer.json");

const settings = {
  event,
  sponsor: sponsor.publicKey,
  mint: USDC_DEVNET_MINT,
  amount: 10_000n, // 0.01 USDC per attendee
  maxClaims: 2,
  expiresAt: Math.floor(Date.now() / 1000) + 86_400,
  title: `Smoke perk ${new Date().toISOString().slice(11, 19)}`,
};
const body = (s: typeof settings) => ({
  action: "perk_create",
  event: s.event.toBase58(),
  sponsor: s.sponsor.toBase58(),
  title: s.title,
  amount: s.amount.toString(),
  maxClaims: s.maxClaims,
  expiresAt: s.expiresAt,
});
const relay = async (b: unknown) => {
  const r = await fetch(relayUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  return { status: r.status, ...(await r.json()) };
};

// 1. Not funded yet: refused.
let r = await relay(body(settings));
console.log(`unfunded     ${r.status} ${r.error}`);

// 2. Fund the vault (what Pollar's sendPayment does: create the perk's USDC account, transfer).
const { perk, vault } = perkAddresses(settings);
const total = settings.amount * BigInt(settings.maxClaims);
const tx = new Transaction().add(
  createAtaIdempotentInstruction(deployer.publicKey, perk, USDC_DEVNET_MINT),
  splTransferInstruction(associatedTokenAddress(sponsor.publicKey, USDC_DEVNET_MINT), vault, sponsor.publicKey, total),
);
tx.feePayer = deployer.publicKey;
await sendAndConfirmTransaction(conn, tx, [deployer, sponsor], { commitment: "confirmed" });
console.log(`funded       vault ${vault.toBase58().slice(0, 8)}… with ${Number(total) / 1e6} USDC`);

// 3. The relayer writes the record.
r = await relay(body(settings));
console.log(`perk_create  ${r.status} ${r.error ?? ""} ${r.sig ? `https://explorer.solana.com/tx/${r.sig}?cluster=devnet` : ""}`);
const acc = await conn.getAccountInfo(perk);
if (acc) {
  const p = parsePerk(acc.data);
  console.log(`perk         ${perk.toBase58()} sponsor=${p.sponsor.equals(sponsor.publicKey) ? "the sponsor (not the relayer)" : p.sponsor.toBase58()} max=${p.maxClaims} amount=${p.amount}`);
}

// 4. Twice: refused. Other settings on the same vault (more claims): refused as unfunded.
r = await relay(body(settings));
console.log(`again        ${r.status} ${r.error}`);
r = await relay(body({ ...settings, maxClaims: 5 }));
console.log(`other set.   ${r.status} ${r.error}`);
process.exitCode = acc ? 0 : 1;
