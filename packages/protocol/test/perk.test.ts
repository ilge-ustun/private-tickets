// Perk builders and decoders must match what Anchor's coders produce from the IDL.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BN, BorshAccountsCoder, BorshInstructionCoder } from "@anchor-lang/core";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  associatedTokenAddress,
  claimPerkInstruction,
  createAtaIdempotentInstruction,
  createPerkInstruction,
  KIND_CHECKIN,
  markerPda,
  parsePerk,
  parsePerkClaim,
  PERK_CLAIM_ACCOUNT_SIZE,
  perkClaimPda,
  perkAddresses,
  perkIdFor,
  perkPda,
  splTransferInstruction,
  TOKEN_PROGRAM_ID,
  tokenAccountAmount,
  USDC_DEVNET_MINT,
} from "../src/index.ts";

const IDL = JSON.parse(readFileSync(new URL("../idl/private_tickets.json", import.meta.url), "utf8"));
const ixCoder = new BorshInstructionCoder(IDL);
const accCoder = new BorshAccountsCoder(IDL);
const pk = () => Keypair.generate().publicKey;
const bytes = (n: number, v: number) => new Uint8Array(n).fill(v);
const arr = (b: Uint8Array) => Array.from(b);

function sameAccounts(ixName: string, keys: { isSigner: boolean; isWritable: boolean }[]) {
  const ix = IDL.instructions.find((i: { name: string }) => i.name === ixName);
  assert.equal(keys.length, ix.accounts.length, `${ixName} account count`);
  ix.accounts.forEach((a: { name: string; signer?: boolean; writable?: boolean }, i: number) => {
    assert.equal(keys[i].isSigner, !!a.signer, `${ixName}.${a.name} signer`);
    assert.equal(keys[i].isWritable, !!a.writable, `${ixName}.${a.name} writable`);
  });
}

test("create_perk matches Anchor's encoding; the ID commits to every setting", () => {
  const settings = {
    event: pk(), sponsor: pk(), mint: USDC_DEVNET_MINT, amount: 100_000n, maxClaims: 50,
    expiresAt: 1_800_086_400, title: "0.10 USDC to spend on x402 ✨",
  };
  const payer = pk();
  const ix = createPerkInstruction({ ...settings, payer });
  const { perkId, perk, vault } = perkAddresses(settings);
  const expected = ixCoder.encode("create_perk", {
    perk_id: arr(perkId),
    title: settings.title,
    amount: new BN(100_000),
    max_claims: 50,
    expires_at: new BN(settings.expiresAt),
    sponsor: settings.sponsor,
  });
  assert.deepEqual(ix.data, expected);
  sameAccounts("create_perk", ix.keys);
  assert.ok(ix.keys[0].pubkey.equals(payer), "payer, not the sponsor, signs");
  assert.ok(ix.keys[2].pubkey.equals(perk) && perk.equals(perkPda(perkId)));
  assert.ok(ix.keys[4].pubkey.equals(vault) && vault.equals(associatedTokenAddress(perk, USDC_DEVNET_MINT)));
  // Change any setting and the ID (so the address and vault) changes.
  for (const change of [{ maxClaims: 51 }, { amount: 100_001n }, { expiresAt: 1_800_086_401 }, { title: "other" }, { sponsor: pk() }, { event: pk() }]) {
    assert.notDeepEqual(arr(perkIdFor({ ...settings, ...change })), arr(perkId), JSON.stringify(Object.keys(change)));
  }
});

test("claim_perk matches Anchor's encoding and derives every account", () => {
  const event = pk(), perk = pk(), recipient = pk();
  const nullifier = bytes(32, 7);
  const ix = claimPerkInstruction({
    payer: pk(), group: pk(), event, perk, mint: USDC_DEVNET_MINT,
    proof: bytes(256, 1), root: bytes(32, 2), nullifier, recipient,
  });
  const expected = ixCoder.encode("claim_perk", {
    proof: arr(bytes(256, 1)), root: arr(bytes(32, 2)), nullifier: arr(nullifier), recipient,
  });
  assert.deepEqual(ix.data, expected);
  sameAccounts("claim_perk", ix.keys);
  assert.ok(ix.keys[4].pubkey.equals(markerPda(event, KIND_CHECKIN, nullifier)));
  assert.ok(ix.keys[5].pubkey.equals(perkClaimPda(perk, nullifier)));
  assert.ok(ix.keys[6].pubkey.equals(associatedTokenAddress(perk, USDC_DEVNET_MINT)));
  assert.ok(ix.keys[7].pubkey.equals(associatedTokenAddress(recipient, USDC_DEVNET_MINT)));
  assert.ok(ix.keys[8].pubkey.equals(TOKEN_PROGRAM_ID));
});

test("parsePerk and parsePerkClaim read Anchor-encoded accounts", async () => {
  const p = { sponsor: pk(), event: pk(), perk_id: arr(bytes(16, 3)), title: "Ünïcode perk", mint: pk(), vault: pk(),
    amount: new BN("18446744073709551615"), max_claims: 7, claims: 2, expires_at: new BN(1_800_000_123), bump: 254 };
  const perk = parsePerk(await accCoder.encode("Perk", p));
  assert.equal(perk.title, p.title);
  assert.equal(perk.amount, 18446744073709551615n);
  assert.deepEqual([perk.maxClaims, perk.claims, perk.expiresAt], [7, 2, 1_800_000_123]);
  assert.ok(perk.sponsor.equals(p.sponsor) && perk.event.equals(p.event) && perk.mint.equals(p.mint) && perk.vault.equals(p.vault));

  const c = { perk: pk(), nullifier: arr(bytes(32, 9)), recipient: pk(), created_at: new BN(1_800_000_456) };
  const data = await accCoder.encode("PerkClaim", c);
  assert.equal(data.length, PERK_CLAIM_ACCOUNT_SIZE);
  const claim = parsePerkClaim(data);
  assert.ok(claim.perk.equals(c.perk) && claim.recipient.equals(c.recipient));
  assert.deepEqual(Array.from(claim.nullifier), c.nullifier);
  assert.equal(claim.createdAt, 1_800_000_456);
});

test("token helpers: ATA derivation, CreateIdempotent and Transfer layouts", () => {
  // A known devnet pair: the x402 test seller's USDC account created by scripts/x402-setup.ts.
  const seller = new PublicKey("FjVsjiCzamWeFTBUpqPqEi7cG5tVzco2aDcDAYVJY6ST");
  const ata = associatedTokenAddress(seller, USDC_DEVNET_MINT);
  const ix = createAtaIdempotentInstruction(pk(), seller, USDC_DEVNET_MINT);
  assert.deepEqual(Array.from(ix.data), [1]);
  assert.ok(ix.keys[1].pubkey.equals(ata));
  const t = splTransferInstruction(pk(), pk(), pk(), 2_500_000n);
  assert.deepEqual(Array.from(t.data), [3, 0xa0, 0x25, 0x26, 0, 0, 0, 0, 0]);
  const acct = new Uint8Array(165);
  new DataView(acct.buffer).setBigUint64(64, 42n, true);
  assert.equal(tokenAccountAmount(acct), 42n);
  assert.equal(tokenAccountAmount(null), 0n);
});
