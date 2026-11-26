// Our hand-written instruction builders must produce exactly the bytes and account lists
// Anchor's own coder produces from the IDL (the browser doesn't bundle Anchor).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BorshInstructionCoder } from "@anchor-lang/core";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair, PublicKey, SystemProgram, SYSVAR_INSTRUCTIONS_PUBKEY } from "@solana/web3.js";
import {
  addMembersInstruction,
  checkInInstruction,
  decodeDoorCode,
  doorMessage,
  doorSignatureInstruction,
  encodeDoorCode,
  decodeTicketCode,
  encodeTicketCode,
  isDoorScanFresh,
  isGuestCodeFresh,
  TICKET_CODE_LEN,
  ticketCodeFromText,
  ticketCodeToText,
  KIND_CHECKIN,
  KIND_RSVP,
  markerPda,
  createEventInstruction,
  createGroupInstructions,
  decodeInvite,
  encodeInvite,
  eventPda,
  GROUP_ACCOUNT_SIZE,
  PROGRAM_ID,
  removeMemberInstruction,
  setDoorKeyInstruction,
} from "../src/index.ts";

const IDL = JSON.parse(readFileSync(new URL("../idl/private_tickets.json", import.meta.url), "utf8"));
const coder = new BorshInstructionCoder(IDL);
const pk = () => Keypair.generate().publicKey;
const bytes = (n: number, v: number) => new Uint8Array(n).fill(v);
const arr = (b: Uint8Array) => Array.from(b);

/** Account metas in IDL order must match (name order, signer, writable). */
function sameAccounts(ixName: string, keys: { isSigner: boolean; isWritable: boolean }[]) {
  const ix = IDL.instructions.find((i: { name: string }) => i.name === ixName);
  assert.equal(keys.length, ix.accounts.length, `${ixName} account count`);
  ix.accounts.forEach((a: { name: string; signer?: boolean; writable?: boolean }, i: number) => {
    assert.equal(keys[i].isSigner, !!a.signer, `${ixName}.${a.name} signer`);
    assert.equal(keys[i].isWritable, !!a.writable, `${ixName}.${a.name} writable`);
  });
}

test("create_group: createAccount at full size, then create_group", () => {
  const issuer = pk(), group = pk();
  const [alloc, init] = createGroupInstructions({ issuer, group, lamports: 123 });
  assert.ok(alloc.programId.equals(SystemProgram.programId));
  assert.equal(alloc.data.readBigUInt64LE(12), BigInt(GROUP_ACCOUNT_SIZE)); // [u32 tag][u64 lamports][u64 space]
  assert.ok(new PublicKey(alloc.data.subarray(20, 52)).equals(PROGRAM_ID));
  assert.deepEqual(init.data, coder.encode("create_group", {}));
  sameAccounts("create_group", init.keys);
});

test("add_members matches Anchor's encoding", () => {
  const commitments = [bytes(32, 1), bytes(32, 2), bytes(32, 3)];
  const newRoot = bytes(32, 9);
  const ix = addMembersInstruction({ issuer: pk(), group: pk(), commitments, newRoot });
  assert.deepEqual(ix.data, coder.encode("add_members", { commitments: commitments.map(arr), new_root: arr(newRoot) }));
  sameAccounts("add_members", ix.keys);
});

test("remove_member matches Anchor's encoding", () => {
  const ix = removeMemberInstruction({ issuer: pk(), group: pk(), index: 517, newRoot: bytes(32, 4) });
  assert.deepEqual(ix.data, coder.encode("remove_member", { index: 517, new_root: arr(bytes(32, 4)) }));
  sameAccounts("remove_member", ix.keys);
});

test("create_event matches Anchor's encoding (UTF-8 title, negative-safe i64)", async () => {
  const { BN } = await import("@anchor-lang/core");
  const eventId = bytes(16, 0xa1);
  const a = { eventId, title: "Ünïcode meetup 🎟", lumaId: "evt-123", capacity: 50, rsvpOpen: 1_790_000_000, rsvpClose: 1_790_086_400, windowSecs: 30 };
  const ix = createEventInstruction({ host: pk(), group: pk(), ...a });
  const expected = coder.encode("create_event", {
    event_id: arr(eventId), title: a.title, luma_id: a.lumaId, capacity: a.capacity,
    rsvp_open: new BN(a.rsvpOpen), rsvp_close: new BN(a.rsvpClose), window_secs: a.windowSecs,
  });
  assert.deepEqual(ix.data, expected);
  assert.ok(ix.keys[2].pubkey.equals(eventPda(eventId)));
  sameAccounts("create_event", ix.keys);
});

test("set_door_key matches Anchor's encoding", () => {
  const doorKey = pk();
  const ix = setDoorKeyInstruction({ host: pk(), event: pk(), doorKey });
  assert.deepEqual(ix.data, coder.encode("set_door_key", { door_key: doorKey }));
  sameAccounts("set_door_key", ix.keys);
});

test("invite links round-trip and reject the wrong length", () => {
  const inv = { group: pk(), nonce: bytes(16, 0xfe), sig: bytes(64, 0xff) };
  const s = encodeInvite(inv);
  assert.match(s, /^[A-Za-z0-9_-]+$/);
  const back = decodeInvite(s);
  assert.ok(back.group.equals(inv.group));
  assert.deepEqual(back.nonce, inv.nonce);
  assert.deepEqual(back.sig, inv.sig);
  assert.throws(() => decodeInvite(s.slice(0, -4)));
});

test("check_in matches Anchor's encoding and the IDL's fixed accounts", async () => {
  const { BN } = await import("@anchor-lang/core");
  const payer = pk(), group = pk(), event = pk();
  const proof = bytes(256, 3), root = bytes(32, 4), nullifier = bytes(32, 5);
  const guestTime = 1_800_000_123n;
  const ix = checkInInstruction({ payer, group, event, proof, root, nullifier, guestTime });
  const expected = coder.encode("check_in", { proof: arr(proof), root: arr(root), nullifier: arr(nullifier), guest_time: new BN(1_800_000_123) });
  assert.deepEqual(arr(ix.data), arr(expected));
  sameAccounts("check_in", ix.keys);
  assert.ok(ix.keys[3].pubkey.equals(markerPda(event, KIND_RSVP, nullifier)), "rsvp_marker");
  assert.ok(ix.keys[4].pubkey.equals(markerPda(event, KIND_CHECKIN, nullifier)), "checkin_marker");
  const idlIx = IDL.instructions.find((i: { name: string }) => i.name === "check_in");
  assert.equal(ix.keys[5].pubkey.toBase58(), idlIx.accounts[5].address, "instructions sysvar address");
  assert.ok(ix.keys[5].pubkey.equals(SYSVAR_INSTRUCTIONS_PUBKEY));
});

test("the door's Ed25519 instruction has the one layout check_in accepts", () => {
  const seed = bytes(32, 0xd0);
  const doorKey = new PublicKey(ed25519.getPublicKey(seed));
  const event = pk();
  const nullifier = bytes(32, 0x77);
  const unixTime = 1_800_000_000n;
  const msg = doorMessage(event.toBytes(), nullifier, unixTime);
  assert.equal(msg.length, 84);
  const sig = ed25519.sign(msg, seed);
  const ix = doorSignatureInstruction({ doorKey, event, nullifier, code: { unixTime, sig } });
  // Same 16-byte header as door.rs EXPECTED_HEADER: 1 signature, offsets 48/16/112, 84-byte message.
  assert.deepEqual(arr(ix.data.subarray(0, 16)), [1, 0, 48, 0, 255, 255, 16, 0, 255, 255, 112, 0, 84, 0, 255, 255]);
  assert.equal(ix.data.length, 196);
  assert.deepEqual(arr(ix.data.subarray(16, 48)), arr(doorKey.toBytes()));
  assert.deepEqual(arr(ix.data.subarray(48, 112)), arr(sig));
  assert.deepEqual(arr(ix.data.subarray(112)), arr(msg));
  assert.equal(ix.keys.length, 0);
});

test("door scans and ticket codes round-trip; freshness rules match the program", () => {
  const code = { unixTime: 1_800_000_000n, sig: bytes(64, 9) };
  const s = encodeDoorCode(code);
  assert.equal(s.length, 96);
  assert.match(s, /^[A-Za-z0-9_-]+$/);
  const back = decodeDoorCode(s);
  assert.equal(back.unixTime, code.unixTime);
  assert.deepEqual(arr(back.sig), arr(code.sig));
  assert.throws(() => decodeDoorCode(s.slice(0, 40)));

  const t = { event: bytes(32, 1), guestTime: 1_800_000_000n, root: bytes(32, 2), nullifier: bytes(32, 3), proof: bytes(256, 4) };
  const bin = encodeTicketCode(t);
  assert.equal(bin.length, TICKET_CODE_LEN);
  assert.equal(TICKET_CODE_LEN, 362);
  const text = ticketCodeToText(bin);
  const back2 = decodeTicketCode(ticketCodeFromText(text));
  assert.equal(back2.guestTime, t.guestTime);
  for (const k of ["event", "root", "nullifier", "proof"] as const) assert.deepEqual(arr(back2[k]), arr(t[k]), k);
  assert.throws(() => decodeTicketCode(bin.slice(1)), /not a Private Tickets ticket code/);
  const wrongMagic = bin.slice();
  wrongMagic[0] = 0x51;
  assert.throws(() => decodeTicketCode(wrongMagic));

  const now = 1_800_000_000;
  assert.ok(isGuestCodeFresh(BigInt(now), now + 30 + 60, 30), "last second of the guest window");
  assert.ok(!isGuestCodeFresh(BigInt(now), now + 30 + 61, 30), "guest code too old");
  assert.ok(isGuestCodeFresh(BigInt(now), now - 60, 30), "guest clock 60 s ahead");
  assert.ok(!isGuestCodeFresh(BigInt(now), now - 61, 30), "guest code from the future");
  assert.ok(isDoorScanFresh(BigInt(now), now + 60) && isDoorScanFresh(BigInt(now), now - 60), "door skew");
  assert.ok(!isDoorScanFresh(BigInt(now), now + 61) && !isDoorScanFresh(BigInt(now), now - 61), "door too far off");
});
