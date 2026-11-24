/**
 * Devnet smoke test for the deployed program (M2): creates a fresh group (3 test members) and an
 * event, RSVPs with a real proof, then checks that a replay and a wrong root are rejected.
 * The deployer key pays and acts as issuer and host (test only).
 *   npx tsx scripts/devnet-smoke.ts
 */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { AnchorProvider, BN, Program, Wallet } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { Identity } from "@semaphore-protocol/identity";
import { Group } from "@semaphore-protocol/group";
import { generateProof } from "@semaphore-protocol/proof";
import {
  bigIntToBytes32,
  eventPda,
  GROUP_ACCOUNT_SIZE,
  KIND_RSVP,
  markerPda,
  msgRsvpRaw,
  proofToBytes,
  scopeRaw,
  TREE_DEPTH,
} from "@ptix/protocol";

const RPC = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const ARTIFACTS = { wasm: "fixtures/artifacts/semaphore-10.wasm", zkey: "fixtures/artifacts/semaphore-10.zkey" };
const explorer = (kind: "tx" | "address", id: string) => `https://explorer.solana.com/${kind}/${id}?cluster=devnet`;
const arr = (b: Uint8Array) => Array.from(b);

const deployer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync("keys/deployer.json", "utf8"))));
const connection = new Connection(RPC, "confirmed");
const provider = new AnchorProvider(connection, new Wallet(deployer), { commitment: "confirmed" });
const idl = JSON.parse(readFileSync("target/idl/private_tickets.json", "utf8"));
const program = new Program(idl, provider);

// 1. Group (keypair account created at full size) with 3 smoke-test members.
const people = ["alice", "bob", "carol"].map((n) => new Identity(`ptix-smoke-${n}`));
const group = new Group(people.map((p) => p.commitment));
const groupKp = Keypair.generate();
const rent = await connection.getMinimumBalanceForRentExemption(GROUP_ACCOUNT_SIZE);
const createGroupSig = await program.methods
  .createGroup()
  .accounts({ issuer: deployer.publicKey, group: groupKp.publicKey })
  .preInstructions([
    SystemProgram.createAccount({
      fromPubkey: deployer.publicKey,
      newAccountPubkey: groupKp.publicKey,
      lamports: rent,
      space: GROUP_ACCOUNT_SIZE,
      programId: program.programId,
    }),
  ])
  .signers([groupKp])
  .rpc();
console.log(`group   ${groupKp.publicKey.toBase58()}  ${explorer("tx", createGroupSig)}`);

await program.methods
  .addMembers(people.map((p) => arr(bigIntToBytes32(p.commitment))), arr(bigIntToBytes32(group.root)))
  .accounts({ issuer: deployer.publicKey, group: groupKp.publicKey })
  .rpc();

// 2. Event, open now for a day.
const eventId = new Uint8Array(randomBytes(16));
const event = eventPda(eventId, program.programId);
const now = Math.floor(Date.now() / 1000);
await program.methods
  .createEvent(arr(eventId), "Smoke test", "", 10, new BN(now - 60), new BN(now + 86400), 30)
  .accounts({ host: deployer.publicKey, group: groupKp.publicKey })
  .rpc();
console.log(`event   ${event.toBase58()}  ${explorer("address", event.toBase58())}`);

// 3. Alice RSVPs with a real proof for this event's scope.
type SemProof = Awaited<ReturnType<typeof generateProof>>;
const prove = (who: Identity) => generateProof(who, group, msgRsvpRaw(), scopeRaw(event.toBytes()), TREE_DEPTH, ARTIFACTS);
const rsvpWith = (p: SemProof, root: Uint8Array) => {
  const nullifier = bigIntToBytes32(BigInt(p.nullifier));
  return program.methods
    .rsvp(arr(proofToBytes(p.points)), arr(root), arr(nullifier))
    .accounts({ payer: deployer.publicKey, group: groupKp.publicKey, event, marker: markerPda(event, KIND_RSVP, nullifier, program.programId) })
    .rpc();
};
const rootOf = (p: SemProof) => bigIntToBytes32(BigInt(p.merkleTreeRoot));

const t0 = performance.now();
const alice = await prove(people[0]);
const provingMs = Math.round(performance.now() - t0);
const rsvpSig = await rsvpWith(alice, rootOf(alice));
const tx = await connection.getTransaction(rsvpSig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
console.log(`rsvp    ok (${tx?.meta?.computeUnitsConsumed} CU, proving ${provingMs} ms)  ${explorer("tx", rsvpSig)}`);

// 4. Negative checks on devnet.
async function expectFail(label: string, needle: string, f: () => Promise<unknown>) {
  try {
    await f();
    console.log(`${label}  UNEXPECTED SUCCESS`);
    process.exitCode = 1;
  } catch (e) {
    const text = String((e as { logs?: string[] }).logs?.join("\n") ?? e);
    const ok = text.includes(needle);
    console.log(`${label}  ${ok ? "rejected as expected" : "rejected, but not with " + needle} (${needle})`);
    if (!ok) process.exitCode = 1;
  }
}
await expectFail("replay ", "already in use", () => rsvpWith(alice, rootOf(alice)));
// A fresh nullifier (bob hasn't RSVP'd), so the root check is what rejects it.
const bob = await prove(people[1]);
await expectFail("badroot", "UnknownRoot", () => rsvpWith(bob, bigIntToBytes32(BigInt(bob.merkleTreeRoot) ^ 1n)));

const ev = await (program.account as any).event.fetch(event);
console.log(`counts  rsvp=${ev.rsvpCount} checkin=${ev.checkinCount}`);
process.exit(process.exitCode ?? 0);
