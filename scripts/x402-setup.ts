/**
 * x402 test setup on devnet:
 *   - keys/x402-buyer.json  a test buyer (fund it with devnet USDC from faucet.circle.com)
 *   - keys/x402-seller.json the seller that paid routes pay to
 * Makes sure the seller has a USDC token account (x402's "exact" transfer needs one; the deployer
 * pays its rent), then prints both addresses and their USDC balances.
 *   npx tsx scripts/x402-setup.ts
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  Connection,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";

export const USDC_DEVNET = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

export const ata = (owner: PublicKey, mint = USDC_DEVNET) =>
  PublicKey.findProgramAddressSync([owner.toBytes(), TOKEN_PROGRAM.toBytes(), mint.toBytes()], ATA_PROGRAM)[0];

/** Associated Token Account program, CreateIdempotent (instruction 1): no-op if it already exists. */
const createAtaIdempotent = (payer: PublicKey, owner: PublicKey, mint = USDC_DEVNET) =>
  new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata(owner, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });

export function loadOrCreate(path: string): Keypair {
  if (!existsSync(path)) writeFileSync(path, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
}

export async function usdc(conn: Connection, owner: PublicKey): Promise<string> {
  try {
    return (await conn.getTokenAccountBalance(ata(owner))).value.uiAmountString ?? "0";
  } catch {
    return "no USDC account yet";
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const conn = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
  const deployer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync("keys/deployer.json", "utf8"))));
  const buyer = loadOrCreate("keys/x402-buyer.json");
  const seller = loadOrCreate("keys/x402-seller.json");
  if (!(await conn.getAccountInfo(ata(seller.publicKey)))) {
    const sig = await sendAndConfirmTransaction(conn, new Transaction().add(createAtaIdempotent(deployer.publicKey, seller.publicKey)), [deployer], {
      commitment: "confirmed",
    });
    console.log(`created the seller's USDC account  https://explorer.solana.com/tx/${sig}?cluster=devnet`);
  }
  console.log(`buyer  ${buyer.publicKey.toBase58()}  USDC: ${await usdc(conn, buyer.publicKey)}`);
  console.log(`seller ${seller.publicKey.toBase58()}  USDC: ${await usdc(conn, seller.publicKey)}`);
}
