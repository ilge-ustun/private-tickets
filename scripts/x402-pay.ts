/**
 * Pay for an x402 route with the test buyer (keys/x402-buyer.json) and print what happened.
 *   npx tsx scripts/x402-pay.ts [url=http://127.0.0.1:3100/api/paid/slides]
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair } from "@solana/web3.js";
import { createKeyPairSignerFromBytes } from "@solana/kit";
import { decodePaymentResponseHeader, wrapFetchWithPaymentFromConfig } from "@x402/fetch";
import { SOLANA_DEVNET_CAIP2 } from "@x402/svm";
import { ExactSvmScheme } from "@x402/svm/exact/client";
import { usdc } from "./x402-setup.ts";

const url = process.argv[2] ?? "http://127.0.0.1:3100/api/paid/slides";
const secret = Uint8Array.from(JSON.parse(readFileSync("keys/x402-buyer.json", "utf8")));
const buyer = Keypair.fromSecretKey(secret);
const conn = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");

// 1. Without payment: expect 402 and the price.
const first = await fetch(url);
const required = first.headers.get("payment-required");
console.log(`without payment: HTTP ${first.status}`);
if (required) {
  const req = JSON.parse(Buffer.from(required, "base64").toString("utf8"));
  for (const a of req.accepts ?? []) console.log(`  accepts: ${a.scheme} ${a.network} amount=${a.amount} asset=${a.asset} payTo=${a.payTo} feePayer=${a.extra?.feePayer}`);
}
console.log(`buyer ${buyer.publicKey.toBase58()} USDC before: ${await usdc(conn, buyer.publicKey)}`);
if (process.argv.includes("--dry")) process.exit(0);

// 2. With payment.
const signer = await createKeyPairSignerFromBytes(secret);
const pay = wrapFetchWithPaymentFromConfig(fetch, { schemes: [{ network: SOLANA_DEVNET_CAIP2, client: new ExactSvmScheme(signer) }] });
const t0 = Date.now();
const res = await pay(url);
const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`with payment: HTTP ${res.status} in ${secs} s  body: ${(await res.text()).slice(0, 200)}`);
const pr = res.headers.get("payment-response");
if (pr) {
  const settled = decodePaymentResponseHeader(pr);
  console.log(`  settled: ${JSON.stringify(settled)}`);
  if (settled.transaction) console.log(`  https://explorer.solana.com/tx/${settled.transaction}?cluster=devnet`);
}
console.log(`buyer USDC after: ${await usdc(conn, buyer.publicKey)}`);
