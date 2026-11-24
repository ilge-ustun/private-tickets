/**
 * Send devnet SOL from keys/deployer.json to an address (the in-browser issuer or host key).
 *   npx tsx scripts/fund.ts <address> [sol=0.2]
 * Capped at 1 SOL per call so a typo can't drain the deployer.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, sendAndConfirmTransaction, SystemProgram, Transaction } from "@solana/web3.js";

const [to, solArg = "0.2"] = process.argv.slice(2);
if (!to) {
  console.error("usage: npx tsx scripts/fund.ts <address> [sol=0.2]");
  process.exit(2);
}
const sol = Number(solArg);
if (!(sol > 0 && sol <= 1)) throw new Error("amount must be between 0 and 1 SOL");

const conn = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
const deployer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync("keys/deployer.json", "utf8"))));
const dest = new PublicKey(to);
const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: dest, lamports: Math.round(sol * LAMPORTS_PER_SOL) }));
const sig = await sendAndConfirmTransaction(conn, tx, [deployer], { commitment: "confirmed" });
const bal = (await conn.getBalance(dest)) / LAMPORTS_PER_SOL;
console.log(`sent ${sol} SOL to ${dest.toBase58()} (now ${bal} SOL)  https://explorer.solana.com/tx/${sig}?cluster=devnet`);
console.log(`deployer has ${(await conn.getBalance(deployer.publicKey)) / LAMPORTS_PER_SOL} SOL left`);
