// Our hand-written instruction builders must produce exactly the bytes and account lists
// Anchor's own coder produces from the IDL (the browser doesn't bundle Anchor).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BorshInstructionCoder } from "@anchor-lang/core";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import {
  addMembersInstruction,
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
