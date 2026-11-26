/**
 * Send devnet USDC from the x402 test buyer (keys/x402-buyer.json) to an address, e.g. the
 * in-browser sponsor key. The deployer pays the fee and creates the token account if needed.
 *   npx tsx scripts/fund-usdc.ts <address> [usdc=1]
 * Capped at 5 USDC per call.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, Transaction } from "@solana/web3.js";
import {
  associatedTokenAddress,
  createAtaIdempotentInstruction,
  splTransferInstruction,
  tokenAccountAmount,
  USDC_DEVNET_MINT,
} from "@ptix/protocol";

const [to, amountArg = "1"] = process.argv.slice(2);
if (!to) {
  console.error("usage: npx tsx scripts/fund-usdc.ts <address> [usdc=1]");
  process.exit(2);
}
const amount = Number(amountArg);
if (!(amount > 0 && amount <= 5)) throw new Error("amount must be between 0 and 5 USDC");

const conn = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
const deployer = load("keys/deployer.json");
const buyer = load("keys/x402-buyer.json");
const dest = new PublicKey(to);
const tx = new Transaction().add(
  createAtaIdempotentInstruction(deployer.publicKey, dest, USDC_DEVNET_MINT),
  splTransferInstruction(
    associatedTokenAddress(buyer.publicKey, USDC_DEVNET_MINT),
    associatedTokenAddress(dest, USDC_DEVNET_MINT),
    buyer.publicKey,
    BigInt(Math.round(amount * 1e6)),
  ),
);
tx.feePayer = deployer.publicKey;
const sig = await sendAndConfirmTransaction(conn, tx, [deployer, buyer], { commitment: "confirmed" });
const bal = tokenAccountAmount((await conn.getAccountInfo(associatedTokenAddress(dest, USDC_DEVNET_MINT)))?.data);
console.log(`sent ${amount} USDC to ${dest.toBase58()} (now ${Number(bal) / 1e6} USDC)  https://explorer.solana.com/tx/${sig}?cluster=devnet`);
