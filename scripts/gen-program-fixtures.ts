/**
 * Writes fixtures/program-cases.json: real Semaphore proofs for the program's LiteSVM tests.
 * Scopes depend on the event PDA (program ID + event ID), so proofs are made per test event.
 *   npx tsx scripts/gen-program-fixtures.ts
 */
import { writeFileSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Identity } from "@semaphore-protocol/identity";
import { Group } from "@semaphore-protocol/group";
import { generateProof } from "@semaphore-protocol/proof";
import {
  bigIntToBytes32,
  doorMessage,
  eventPda,
  fromHex,
  msgCheckinRaw,
  msgPerkRaw,
  msgRsvpRaw,
  perkAddresses,
  proofToBytes,
  scopeRaw,
  toHex,
  TREE_DEPTH,
} from "@ptix/protocol";

const ARTIFACTS = {
  wasm: "fixtures/artifacts/semaphore-10.wasm",
  zkey: "fixtures/artifacts/semaphore-10.zkey",
};
const hex32 = (x: bigint) => toHex(bigIntToBytes32(x));

const people = { alice: new Identity("ptix-test-alice"), bob: new Identity("ptix-test-bob"), carol: new Identity("ptix-test-carol") };
const commitments = [people.alice, people.bob, people.carol].map((p) => p.commitment);
const group1 = new Group(commitments);
const group2 = new Group(commitments);
group2.removeMember(1); // bob removed

const eventIds = { A: new Uint8Array(16).fill(0xa1), B: new Uint8Array(16).fill(0xb2) };
const events = Object.fromEntries(
  Object.entries(eventIds).map(([k, id]) => [k, { id, pda: eventPda(id) }]),
) as Record<"A" | "B", { id: Uint8Array; pda: ReturnType<typeof eventPda> }>;

async function rsvpProof(who: Identity, ev: "A" | "B", message = msgRsvpRaw()) {
  const p = await generateProof(who, group1, message, scopeRaw(events[ev].pda.toBytes()), TREE_DEPTH, ARTIFACTS);
  return { bytes: toHex(proofToBytes(p.points)), root: hex32(BigInt(p.merkleTreeRoot)), nullifier: hex32(BigInt(p.nullifier)) };
}

// Check-in (the door scans the guest). T0 matches the LiteSVM tests' clock; the door key is fixed.
// The guest's proof: event A's scope (same nullifier as the RSVP), message = the time it was made.
// The door's scan: an Ed25519 signature over (event, nullifier, time).
const T0 = 1_800_000_000n;
const doorSeed = new Uint8Array(32).fill(0xd0);
const otherDoorSeed = new Uint8Array(32).fill(0xd1);

const proofs: Record<string, Awaited<ReturnType<typeof rsvpProof>>> = {
  alice_A: await rsvpProof(people.alice, "A"),
  bob_A: await rsvpProof(people.bob, "A"),
  carol_A: await rsvpProof(people.carol, "A"),
  alice_B: await rsvpProof(people.alice, "B"),
  // A proof for event A whose message is a check-in message: must not count as an RSVP.
  alice_A_wrong_message: await rsvpProof(people.alice, "A", msgCheckinRaw(T0)),
};
const nullifierOf = (name: string) => fromHex(proofs[name].nullifier);
const checkinProof = (who: Identity, guestTime: bigint) => rsvpProof(who, "A", msgCheckinRaw(guestTime));
proofs.alice_A_checkin = await checkinProof(people.alice, T0);
proofs.alice_A_checkin_t15 = await checkinProof(people.alice, T0 + 15n);
proofs.alice_A_checkin_old = await checkinProof(people.alice, T0 - 200n);
proofs.carol_A_checkin = await checkinProof(people.carol, T0);

const scan = (seed: Uint8Array, ev: "A" | "B", who: string, ts: bigint) =>
  ed25519.sign(doorMessage(events[ev].pda.toBytes(), nullifierOf(who), ts), seed);
const door = {
  pubkey: ed25519.getPublicKey(doorSeed),
  t0: T0,
  scan_alice_A_t0: scan(doorSeed, "A", "alice_A", T0),
  scan_alice_A_t15: scan(doorSeed, "A", "alice_A", T0 + 15n),
  scan_alice_A_old: scan(doorSeed, "A", "alice_A", T0 - 200n),
  // For the edge of the guest code's window: the door scans at T0 + 90 (guest proof from T0).
  scan_alice_A_t90: scan(doorSeed, "A", "alice_A", T0 + 90n),
  scan_alice_A_t91: scan(doorSeed, "A", "alice_A", T0 + 91n),
  scan_carol_A_t0: scan(doorSeed, "A", "carol_A", T0),
  // The door signed event B (with alice's event-A ticket): wrong event.
  scan_alice_B_t0: scan(doorSeed, "B", "alice_A", T0),
  // Same message as scan_alice_A_t0, signed by a key that isn't the event's door.
  other_pubkey: ed25519.getPublicKey(otherDoorSeed),
  other_scan_alice_A_t0: scan(otherDoorSeed, "A", "alice_A", T0),
  // Not a signature at all: for the "offsets point at other data" attack.
  fake_sig: new Uint8Array(64).fill(0x42),
};

// Perks on event A. A perk's ID is a hash of its settings (see perkIdFor), so the settings are
// fixed here and the tests rebuild them; claims use the event's scope and name perk + recipient.
const perkBase = {
  event: events.A.pda,
  sponsor: new PublicKey(new Uint8Array(32).fill(0xe6)),
  mint: new PublicKey(new Uint8Array(32).fill(0xe5)),
  amount: 100_000n,
  expiresAt: Number(T0) + 86_400,
  title: "0.10 USDC to spend on x402",
};
const perkDefs = { P3: perkAddresses({ ...perkBase, maxClaims: 3 }), P1: perkAddresses({ ...perkBase, maxClaims: 1 }) };
const recipientSeeds = { R: 0xe2, R2: 0xe3, X: 0xe4 };
const recipients = Object.fromEntries(
  Object.entries(recipientSeeds).map(([k, b]) => [k, ed25519.getPublicKey(new Uint8Array(32).fill(b))]),
) as Record<keyof typeof recipientSeeds, Uint8Array>;
const perkProof = (perk: PublicKey, who: Identity, to: Uint8Array) => rsvpProof(who, "A", msgPerkRaw(perk.toBytes(), to));
proofs.alice_perk_R = await perkProof(perkDefs.P3.perk, people.alice, recipients.R);
proofs.alice_perk_R2 = await perkProof(perkDefs.P3.perk, people.alice, recipients.R2);
proofs.carol_perk_R = await perkProof(perkDefs.P3.perk, people.carol, recipients.R);
proofs.alice_perk1_R = await perkProof(perkDefs.P1.perk, people.alice, recipients.R);
proofs.carol_perk1_R = await perkProof(perkDefs.P1.perk, people.carol, recipients.R);

const out = {
  note: "Generated by scripts/gen-program-fixtures.ts for programs/private_tickets/tests. Hex is big-endian.",
  commitments: commitments.map(hex32),
  root1: hex32(group1.root),
  root2_bob_removed: hex32(group2.root),
  bob_index: 1,
  events: Object.fromEntries(
    Object.entries(events).map(([k, e]) => [k, { id: toHex(e.id), pda: e.pda.toBase58(), pdaHex: toHex(e.pda.toBytes()) }]),
  ),
  door: Object.fromEntries(Object.entries(door).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : toHex(v)])),
  perk: {
    sponsor: toHex(perkBase.sponsor.toBytes()),
    mint: toHex(perkBase.mint.toBytes()),
    amount: Number(perkBase.amount),
    expires_at: perkBase.expiresAt,
    title: perkBase.title,
    perks: Object.fromEntries(
      Object.entries(perkDefs).map(([k, d]) => [k, { id: toHex(d.perkId), pda: d.perk.toBase58(), max_claims: k === "P3" ? 3 : 1 }]),
    ),
    recipients: Object.fromEntries(Object.entries(recipients).map(([k, v]) => [k, toHex(v)])),
  },
  proofs,
};
writeFileSync("fixtures/program-cases.json", JSON.stringify(out, null, 2) + "\n");
console.log(`wrote fixtures/program-cases.json: ${Object.keys(proofs).length} proofs, root1 ${out.root1.slice(0, 12)}…`);
process.exit(0);
