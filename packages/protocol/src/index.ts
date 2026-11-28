/**
 * @ptix/protocol — the byte-level rules shared by the browser, the relayer, scripts and the
 * Solana program (programs/private_tickets/src/zk.rs). fixtures/vectors.json checks both sides.
 *
 * Semaphore V4 public inputs, in order: [merkleRoot, nullifier, hash(message), hash(scope)],
 * where Semaphore's hash(x) = keccak256(x as 32-byte big-endian) >> 8.
 * We pass Semaphore raw 256-bit values (always bigints, never strings — strings get re-encoded).
 */
import { keccak_256 } from "@noble/hashes/sha3.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { Buffer } from "buffer";
import {
  Ed25519Program,
  PublicKey,
  SystemProgram,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  TransactionInstruction,
} from "@solana/web3.js";

/** The deployed program (declare_id! in programs/private_tickets/src/lib.rs). */
export const PROGRAM_ID = new PublicKey("8NTpuydV31kcWpyJLej6GbGbSbvfekEyUtjb7ievEtw5");

/** Marker kinds (the `kind` seed of a nullifier marker). */
export const KIND_RSVP = 1;
export const KIND_CHECKIN = 2;

/** Event PDA: ["event", event_id (16 bytes)]. Its address goes into the proof scope. */
export function eventPda(eventId: Uint8Array, programId: PublicKey = PROGRAM_ID): PublicKey {
  if (eventId.length !== 16) throw new Error("eventId must be 16 bytes");
  return PublicKey.findProgramAddressSync([utf8ToBytes("event"), eventId], programId)[0];
}

/** Nullifier marker PDA: ["nullifier", event, kind, nullifier (32 bytes)]. */
export function markerPda(
  event: PublicKey,
  kind: number,
  nullifier: Uint8Array,
  programId: PublicKey = PROGRAM_ID,
): PublicKey {
  if (nullifier.length !== 32) throw new Error("nullifier must be 32 bytes");
  return PublicKey.findProgramAddressSync(
    [utf8ToBytes("nullifier"), event.toBytes(), Uint8Array.of(kind), nullifier],
    programId,
  )[0];
}

/** Perk PDA: ["perk", perk_id (16 bytes)]. */
export function perkPda(perkId: Uint8Array, programId: PublicKey = PROGRAM_ID): PublicKey {
  if (perkId.length !== 16) throw new Error("perkId must be 16 bytes");
  return PublicKey.findProgramAddressSync([utf8ToBytes("perk"), perkId], programId)[0];
}

/** A group's name account: ["group_info", group]. Only the group's issuer can write it. */
export function groupInfoPda(group: PublicKey, programId: PublicKey = PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([utf8ToBytes("group_info"), group.toBytes()], programId)[0];
}

/** Perk claim PDA: ["perk_claim", perk, nullifier (32 bytes)]. Existing means claimed. */
export function perkClaimPda(perk: PublicKey, nullifier: Uint8Array, programId: PublicKey = PROGRAM_ID): PublicKey {
  if (nullifier.length !== 32) throw new Error("nullifier must be 32 bytes");
  return PublicKey.findProgramAddressSync([utf8ToBytes("perk_claim"), perk.toBytes(), nullifier], programId)[0];
}

/** Size of the Group account: 8 discriminator + 32 + 32 + 4 + 4 + 16 × 48 + 1024 × 32. */
export const GROUP_ACCOUNT_SIZE = 8 + 32 + 32 + 4 + 4 + 16 * 48 + 1024 * 32;

/** BN254 scalar field modulus (r). Every public input must be below it. */
export const BN254_R =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

/** Tree depth used everywhere (proofs, verifying key, Group account). */
export const TREE_DEPTH = 10;

export const DOMAIN = {
  scope: "ptix:scope:v1",
  rsvp: "ptix:rsvp:v1",
  checkin: "ptix:checkin:v2",
  perk: "ptix:perk:v1",
  groupIdentity: "ptix:identity:group:v1",
  door: "ptix:door:v2",
} as const;

// ---------- bytes <-> bigint ----------

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function bytesToBigInt(b: Uint8Array): bigint {
  let x = 0n;
  for (const byte of b) x = (x << 8n) | BigInt(byte);
  return x;
}

/** 32-byte big-endian encoding; throws if x is negative or needs more than 256 bits. */
export function bigIntToBytes32(x: bigint): Uint8Array {
  if (x < 0n || x >= 1n << 256n) throw new RangeError("value does not fit in 32 bytes");
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
}

export function toHex(b: Uint8Array): string {
  return Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
}

export function fromHex(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (h.length % 2 !== 0 || /[^0-9a-f]/i.test(h)) throw new Error("bad hex");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16);
  return out;
}

// ---------- Semaphore's hash ----------

/** Semaphore V4 hash: keccak256 of the 32-byte big-endian value, shifted right by 8 bits. */
export function semaphoreHash(x: bigint): bigint {
  return bytesToBigInt(keccak_256(bigIntToBytes32(x))) >> 8n;
}

// ---------- raw scope / message values (what we pass to Semaphore) ----------

const keccakBig = (...parts: Uint8Array[]) => bytesToBigInt(keccak_256(concatBytes(...parts)));

function need(b: Uint8Array, len: number, what: string) {
  if (b.length !== len) throw new Error(`${what} must be ${len} bytes`);
}

/** Scope of an event: keccak("ptix:scope:v1" ‖ event address). Same for RSVP, check-in, attendee perks. */
export function scopeRaw(event: Uint8Array): bigint {
  need(event, 32, "event");
  return keccakBig(utf8ToBytes(DOMAIN.scope), event);
}

/** RSVP message: keccak("ptix:rsvp:v1"), a constant. */
export function msgRsvpRaw(): bigint {
  return keccakBig(utf8ToBytes(DOMAIN.rsvp));
}

/** Check-in message: keccak("ptix:checkin:v2" ‖ the time the guest made the proof, i64 LE). */
export function msgCheckinRaw(guestTime: bigint): bigint {
  const t = new Uint8Array(8);
  new DataView(t.buffer).setBigInt64(0, guestTime, true);
  return keccakBig(utf8ToBytes(DOMAIN.checkin), t);
}

/** Perk claim message: keccak("ptix:perk:v1" ‖ perk ‖ recipient). Binds the recipient. */
export function msgPerkRaw(perk: Uint8Array, recipient: Uint8Array): bigint {
  need(perk, 32, "perk");
  need(recipient, 32, "recipient");
  return keccakBig(utf8ToBytes(DOMAIN.perk), perk, recipient);
}

/**
 * The private key of a member's identity in one group: keccak("ptix:identity:group:v1" ‖ master ‖ group).
 * `master` is the 32-byte secret the member backs up. Every group gets an unrelated commitment, so two
 * groups' member lists (public on-chain) can't be matched to find the same person in both.
 */
export function groupIdentityKey(master: Uint8Array, group: Uint8Array): Uint8Array {
  if (master.length < 16) throw new Error("master secret is too short");
  need(group, 32, "group");
  return keccak_256(concatBytes(utf8ToBytes(DOMAIN.groupIdentity), master, group));
}

/** What the door signs when it scans a ticket: "ptix:door:v2" ‖ event ‖ nullifier ‖ unix time (i64 LE) = 84 bytes. */
export function doorMessage(event: Uint8Array, nullifier: Uint8Array, unixTime: bigint): Uint8Array {
  need(event, 32, "event");
  need(nullifier, 32, "nullifier");
  const ts = new Uint8Array(8);
  new DataView(ts.buffer).setBigInt64(0, unixTime, true);
  return concatBytes(utf8ToBytes(DOMAIN.door), event, nullifier, ts);
}

// ---------- proof / public inputs encoding ----------

/**
 * Semaphore's packed proof `points` ([a.x, a.y, b.x.c1, b.x.c0, b.y.c1, b.y.c0, c.x, c.y])
 * as 256 big-endian bytes: A ‖ B ‖ C. A is NOT negated here; the program negates it.
 */
export function proofToBytes(points: readonly (string | bigint)[]): Uint8Array {
  if (points.length !== 8) throw new Error("expected 8 proof points");
  return concatBytes(...points.map((p) => bigIntToBytes32(BigInt(p))));
}

/** The 4 public inputs the program reconstructs: [root, nullifier, hash(message), hash(scope)]. */
export function publicInputs(
  root: bigint,
  nullifier: bigint,
  messageRaw: bigint,
  scopeRawValue: bigint,
): Uint8Array[] {
  return [root, nullifier, semaphoreHash(messageRaw), semaphoreHash(scopeRawValue)].map(
    bigIntToBytes32,
  );
}

// ---------- on-chain accounts and instructions (layouts from target/idl/private_tickets.json) ----------

export const ROOT_EXPIRY_SECS = 15 * 60;

/** Anchor discriminators (first 8 bytes of instruction data / account data). */
export const DISC = {
  ix: {
    createGroup: [79, 60, 158, 134, 61, 199, 56, 248],
    addMembers: [189, 219, 131, 189, 36, 100, 85, 59],
    removeMember: [171, 57, 231, 150, 167, 128, 18, 55],
    createEvent: [49, 219, 29, 203, 22, 98, 100, 87],
    setDoorKey: [254, 101, 122, 194, 223, 117, 60, 111],
    rsvp: [134, 164, 221, 33, 183, 12, 73, 32],
    checkIn: [209, 253, 4, 217, 250, 241, 207, 50],
    createPerk: [48, 204, 67, 28, 230, 199, 6, 245],
    claimPerk: [177, 211, 55, 37, 254, 158, 206, 245],
    setGroupName: [163, 159, 232, 212, 30, 135, 202, 175],
  },
  account: {
    Event: [125, 192, 125, 158, 9, 115, 152, 233],
    Group: [209, 249, 208, 63, 182, 89, 186, 254],
    GroupInfo: [255, 247, 161, 251, 238, 54, 181, 136],
    Marker: [190, 81, 208, 182, 158, 86, 51, 154],
    Perk: [2, 34, 178, 63, 67, 155, 249, 194],
    PerkClaim: [40, 107, 239, 217, 42, 130, 15, 121],
  },
} as const;

/** Domain for issuer-signed invites: "ptix:invite:v1" ‖ group (32) ‖ nonce (16). */
export const INVITE_DOMAIN = "ptix:invite:v1";
export function inviteMessage(group: Uint8Array, nonce: Uint8Array): Uint8Array {
  need(group, 32, "group");
  need(nonce, 16, "nonce");
  return concatBytes(utf8ToBytes(INVITE_DOMAIN), group, nonce);
}

function hasDisc(data: Uint8Array, disc: readonly number[]) {
  return data.length >= 8 && disc.every((b, i) => data[i] === b);
}

export interface RootEntry {
  root: Uint8Array;
  postedAt: number;
  supersededAt: number;
}
export interface GroupAccount {
  issuer: PublicKey;
  currentRoot: Uint8Array;
  memberCount: number;
  roots: RootEntry[];
  /** Leaves in order; removed members are 32 zero bytes. Length = memberCount. */
  commitments: Uint8Array[];
}

/** Decode the zero-copy Group account (repr(C), little-endian). */
export function parseGroup(data: Uint8Array): GroupAccount {
  if (!hasDisc(data, DISC.account.Group) || data.length !== GROUP_ACCOUNT_SIZE) throw new Error("not a Group account");
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const memberCount = dv.getUint32(72, true);
  const roots: RootEntry[] = [];
  for (let i = 0; i < 16; i++) {
    const o = 80 + i * 48;
    roots.push({
      root: data.slice(o, o + 32),
      postedAt: Number(dv.getBigInt64(o + 32, true)),
      supersededAt: Number(dv.getBigInt64(o + 40, true)),
    });
  }
  const commitments: Uint8Array[] = [];
  for (let i = 0; i < memberCount; i++) commitments.push(data.slice(848 + i * 32, 880 + i * 32));
  return { issuer: new PublicKey(data.slice(8, 40)), currentRoot: data.slice(40, 72), memberCount, roots, commitments };
}

const eqBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Same rule as Group::check_root on-chain: current root, or an old one until 15 min after it was replaced. */
export function isRootAccepted(g: GroupAccount, root: Uint8Array, nowSec: number): boolean {
  if (root.every((b) => b === 0)) return false;
  if (eqBytes(g.currentRoot, root)) return true;
  const e = g.roots.find((r) => r.supersededAt !== 0 && eqBytes(r.root, root));
  return !!e && nowSec <= e.supersededAt + ROOT_EXPIRY_SECS;
}

/** Size of a Marker account: 8 discriminator + event 32 + kind 1 + nullifier 32 + created_at 8. */
export const MARKER_ACCOUNT_SIZE = 8 + 32 + 1 + 32 + 8;

export interface MarkerAccount {
  event: PublicKey;
  kind: number;
  nullifier: Uint8Array;
  createdAt: number;
}

/** Decode a nullifier Marker (one per RSVP or check-in). The event is at byte 8, the kind at 40. */
export function parseMarker(data: Uint8Array): MarkerAccount {
  if (!hasDisc(data, DISC.account.Marker) || data.length !== MARKER_ACCOUNT_SIZE) throw new Error("not a Marker account");
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    event: new PublicKey(data.slice(8, 40)),
    kind: data[40],
    nullifier: data.slice(41, 73),
    createdAt: Number(dv.getBigInt64(73, true)),
  };
}

export interface EventAccount {
  host: PublicKey;
  group: PublicKey;
  eventId: Uint8Array;
  title: string;
  lumaId: string;
  capacity: number;
  rsvpCount: number;
  checkinCount: number;
  rsvpOpen: number;
  rsvpClose: number;
  doorKey: PublicKey;
  windowSecs: number;
}

/** Decode the (borsh) Event account. */
export function parseEvent(data: Uint8Array): EventAccount {
  if (!hasDisc(data, DISC.account.Event)) throw new Error("not an Event account");
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 8;
  const pk = () => new PublicKey(data.slice(o, (o += 32)));
  const str = () => {
    const n = dv.getUint32(o, true);
    o += 4;
    return new TextDecoder().decode(data.slice(o, (o += n)));
  };
  const u32 = () => ((o += 4), dv.getUint32(o - 4, true));
  const i64 = () => ((o += 8), Number(dv.getBigInt64(o - 8, true)));
  const host = pk();
  const group = pk();
  const eventId = data.slice(o, (o += 16));
  const title = str();
  const lumaId = str();
  const capacity = u32();
  const rsvpCount = u32();
  const checkinCount = u32();
  const rsvpOpen = i64();
  const rsvpClose = i64();
  const doorKey = pk();
  const windowSecs = u32();
  return { host, group, eventId, title, lumaId, capacity, rsvpCount, checkinCount, rsvpOpen, rsvpClose, doorKey, windowSecs };
}

// ---------- borsh helpers for instruction data ----------

const u32le = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
};
const i64le = (n: number | bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigInt64(0, BigInt(n), true);
  return b;
};
const borshString = (s: string) => {
  const b = utf8ToBytes(s);
  return concatBytes(u32le(b.length), b);
};
const ixData = (disc: readonly number[], ...parts: Uint8Array[]) =>
  Buffer.from(concatBytes(Uint8Array.from(disc), ...parts));

/**
 * Create a group: allocate the keypair account at full size (owner = this program), then
 * `create_group`. Both the issuer and the new group keypair sign.
 */
export function createGroupInstructions(a: {
  issuer: PublicKey;
  group: PublicKey;
  lamports: number;
  programId?: PublicKey;
}): TransactionInstruction[] {
  const programId = a.programId ?? PROGRAM_ID;
  return [
    SystemProgram.createAccount({
      fromPubkey: a.issuer,
      newAccountPubkey: a.group,
      lamports: a.lamports,
      space: GROUP_ACCOUNT_SIZE,
      programId,
    }),
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: a.issuer, isSigner: true, isWritable: false },
        { pubkey: a.group, isSigner: false, isWritable: true },
      ],
      data: ixData(DISC.ix.createGroup),
    }),
  ];
}

/** `add_members`: append commitments and post the root of the group that includes them. */
export function addMembersInstruction(a: {
  issuer: PublicKey;
  group: PublicKey;
  commitments: Uint8Array[];
  newRoot: Uint8Array;
  programId?: PublicKey;
}): TransactionInstruction {
  a.commitments.forEach((c) => need(c, 32, "commitment"));
  need(a.newRoot, 32, "newRoot");
  return new TransactionInstruction({
    programId: a.programId ?? PROGRAM_ID,
    keys: [
      { pubkey: a.issuer, isSigner: true, isWritable: false },
      { pubkey: a.group, isSigner: false, isWritable: true },
    ],
    data: ixData(DISC.ix.addMembers, u32le(a.commitments.length), ...a.commitments, a.newRoot),
  });
}

/** Longest group name in bytes (UTF-8), as the program enforces. */
export const MAX_GROUP_NAME_LEN = 48;

/** Why the program would refuse this group name, or null if it's fine (same rules as on-chain). */
export function groupNameProblem(name: string): string | null {
  if (utf8ToBytes(name).length > MAX_GROUP_NAME_LEN) return `at most ${MAX_GROUP_NAME_LEN} bytes`;
  // eslint-disable-next-line no-control-regex
  if (!name.trim() || name.trim() !== name || /[\u0000-\u001f\u007f-\u009f]/.test(name)) {
    return "not empty, no spaces at the start or end, one line";
  }
  return null;
}

/** `set_group_name`: the issuer sets or changes the group's public name (creates its account the first time). */
export function setGroupNameInstruction(a: {
  issuer: PublicKey;
  group: PublicKey;
  name: string;
  programId?: PublicKey;
}): TransactionInstruction {
  const problem = groupNameProblem(a.name);
  if (problem) throw new Error(`Group name: ${problem}`);
  const programId = a.programId ?? PROGRAM_ID;
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: a.issuer, isSigner: true, isWritable: true },
      { pubkey: a.group, isSigner: false, isWritable: false },
      { pubkey: groupInfoPda(a.group, programId), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: ixData(DISC.ix.setGroupName, borshString(a.name)),
  });
}

export interface GroupInfoAccount {
  group: PublicKey;
  name: string;
}

/** Decode the (borsh) GroupInfo account: group, name, bump. */
export function parseGroupInfo(data: Uint8Array): GroupInfoAccount {
  if (!hasDisc(data, DISC.account.GroupInfo)) throw new Error("not a GroupInfo account");
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const group = new PublicKey(data.slice(8, 40));
  const n = dv.getUint32(40, true);
  if (n > MAX_GROUP_NAME_LEN || 44 + n > data.length) throw new Error("bad GroupInfo name");
  return { group, name: new TextDecoder().decode(data.slice(44, 44 + n)) };
}

/** `remove_member`: zero the leaf at `index` and post the new root. */
export function removeMemberInstruction(a: {
  issuer: PublicKey;
  group: PublicKey;
  index: number;
  newRoot: Uint8Array;
  programId?: PublicKey;
}): TransactionInstruction {
  need(a.newRoot, 32, "newRoot");
  return new TransactionInstruction({
    programId: a.programId ?? PROGRAM_ID,
    keys: [
      { pubkey: a.issuer, isSigner: true, isWritable: false },
      { pubkey: a.group, isSigner: false, isWritable: true },
    ],
    data: ixData(DISC.ix.removeMember, u32le(a.index), a.newRoot),
  });
}

/** `create_event`: the host pays for the Event PDA ["event", eventId]. */
export function createEventInstruction(a: {
  host: PublicKey;
  group: PublicKey;
  eventId: Uint8Array;
  title: string;
  lumaId: string;
  capacity: number;
  rsvpOpen: number;
  rsvpClose: number;
  windowSecs: number;
  programId?: PublicKey;
}): TransactionInstruction {
  need(a.eventId, 16, "eventId");
  const programId = a.programId ?? PROGRAM_ID;
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: a.host, isSigner: true, isWritable: true },
      { pubkey: a.group, isSigner: false, isWritable: false },
      { pubkey: eventPda(a.eventId, programId), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: ixData(
      DISC.ix.createEvent,
      a.eventId,
      borshString(a.title),
      borshString(a.lumaId),
      u32le(a.capacity),
      i64le(a.rsvpOpen),
      i64le(a.rsvpClose),
      u32le(a.windowSecs),
    ),
  });
}

/** `set_door_key`: the host registers the door device's public key. */
export function setDoorKeyInstruction(a: {
  host: PublicKey;
  event: PublicKey;
  doorKey: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  return new TransactionInstruction({
    programId: a.programId ?? PROGRAM_ID,
    keys: [
      { pubkey: a.host, isSigner: true, isWritable: false },
      { pubkey: a.event, isSigner: false, isWritable: true },
    ],
    data: ixData(DISC.ix.setDoorKey, a.doorKey.toBytes()),
  });
}

// ---------- invite links: /join#inv=<base64url(group ‖ nonce ‖ sig)> ----------

export interface Invite {
  group: PublicKey;
  nonce: Uint8Array;
  sig: Uint8Array;
}

const toB64url = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

export function encodeInvite(inv: Invite): string {
  need(inv.nonce, 16, "nonce");
  need(inv.sig, 64, "sig");
  return toB64url(concatBytes(inv.group.toBytes(), inv.nonce, inv.sig));
}

export function decodeInvite(s: string): Invite {
  const b = fromB64url(s);
  if (b.length !== 112) throw new Error("invite must be 112 bytes");
  return { group: new PublicKey(b.slice(0, 32)), nonce: b.slice(32, 48), sig: b.slice(48, 112) };
}

/** The `rsvp` instruction: data = disc ‖ proof (256) ‖ root (32) ‖ nullifier (32). */
export function rsvpInstruction(a: {
  payer: PublicKey;
  group: PublicKey;
  event: PublicKey;
  proof: Uint8Array;
  root: Uint8Array;
  nullifier: Uint8Array;
  programId?: PublicKey;
}): TransactionInstruction {
  need(a.proof, 256, "proof");
  need(a.root, 32, "root");
  need(a.nullifier, 32, "nullifier");
  const programId = a.programId ?? PROGRAM_ID;
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: a.payer, isSigner: true, isWritable: true },
      { pubkey: a.group, isSigner: false, isWritable: false },
      { pubkey: a.event, isSigner: false, isWritable: true },
      { pubkey: markerPda(a.event, KIND_RSVP, a.nullifier, programId), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(concatBytes(Uint8Array.from(DISC.ix.rsvp), a.proof, a.root, a.nullifier)),
  });
}

// ---------- check-in: door codes ----------

/** How far the door's clock may differ from the chain's (DOOR_CLOCK_SKEW_SECS in the program). */
export const DOOR_CLOCK_SKEW_SECS = 60;

/** The door's signature on a scanned ticket: the time it signed and its Ed25519 signature over doorMessage(event, nullifier, time). */
export interface DoorCode {
  unixTime: bigint;
  sig: Uint8Array;
}

/** Door scan for the relay body: base64url(unix time (i64 LE) ‖ signature (64)) = 96 characters. */
export function encodeDoorCode(c: DoorCode): string {
  need(c.sig, 64, "door signature");
  return toB64url(concatBytes(i64le(c.unixTime), c.sig));
}

export function decodeDoorCode(s: string): DoorCode {
  const b = fromB64url(s);
  if (b.length !== 72) throw new Error("door code must be 72 bytes");
  return { unixTime: new DataView(b.buffer, b.byteOffset).getBigInt64(0, true), sig: b.slice(8) };
}

/** The program's rule for the door's signing time: within the clock skew of now, either way. */
export function isDoorScanFresh(unixTime: bigint, nowSec: number): boolean {
  const age = nowSec - Number(unixTime);
  return Math.abs(age) <= DOOR_CLOCK_SKEW_SECS;
}

/** The program's rule for a guest's ticket code: at most window + skew old, at most skew in the future. */
export function isGuestCodeFresh(guestTime: bigint, nowSec: number, windowSecs: number): boolean {
  const age = nowSec - Number(guestTime);
  return age <= windowSecs + DOOR_CLOCK_SKEW_SECS && -age <= DOOR_CLOCK_SKEW_SECS;
}

/**
 * Solana's Ed25519 verification instruction for the door's signature on a ticket, in the one
 * layout `check_in` accepts (programs/private_tickets/src/door.rs): one signature, public key at
 * 16, signature at 48, the 84-byte door message at 112, everything inside this instruction.
 */
export function doorSignatureInstruction(a: { doorKey: PublicKey; event: PublicKey; nullifier: Uint8Array; code: DoorCode }): TransactionInstruction {
  need(a.code.sig, 64, "door signature");
  return Ed25519Program.createInstructionWithPublicKey({
    publicKey: a.doorKey.toBytes(),
    message: doorMessage(a.event.toBytes(), a.nullifier, a.code.unixTime),
    signature: a.code.sig,
  });
}

// ---------- the guest's ticket QR ----------
// The guest's phone shows: magic "P" (0x50) ‖ version 1 ‖ event (32) ‖ guest time (i64 LE) ‖
// root (32) ‖ nullifier (32) ‖ proof (256) = 362 bytes, as a binary QR (and as base64url text
// for "paste the code"). It names no person and no wallet.

export const TICKET_CODE_LEN = 2 + 32 + 8 + 32 + 32 + 256;

export interface TicketCode {
  event: Uint8Array;
  guestTime: bigint;
  root: Uint8Array;
  nullifier: Uint8Array;
  proof: Uint8Array;
}

export function encodeTicketCode(t: TicketCode): Uint8Array {
  need(t.event, 32, "event");
  need(t.root, 32, "root");
  need(t.nullifier, 32, "nullifier");
  need(t.proof, 256, "proof");
  return concatBytes(Uint8Array.of(0x50, 1), t.event, i64le(t.guestTime), t.root, t.nullifier, t.proof);
}

export function decodeTicketCode(b: Uint8Array): TicketCode {
  if (b.length !== TICKET_CODE_LEN || b[0] !== 0x50 || b[1] !== 1) throw new Error("not a Private Tickets ticket code");
  return {
    event: b.slice(2, 34),
    guestTime: new DataView(b.buffer, b.byteOffset + 34, 8).getBigInt64(0, true),
    root: b.slice(42, 74),
    nullifier: b.slice(74, 106),
    proof: b.slice(106, 362),
  };
}

export const ticketCodeToText = (b: Uint8Array) => toB64url(b);
export const ticketCodeFromText = (s: string) => fromB64url(s.trim());

/** The `check_in` instruction: data = disc ‖ proof (256) ‖ root (32) ‖ nullifier (32) ‖ guest time (i64 LE). */
export function checkInInstruction(a: {
  payer: PublicKey;
  group: PublicKey;
  event: PublicKey;
  proof: Uint8Array;
  root: Uint8Array;
  nullifier: Uint8Array;
  guestTime: bigint;
  programId?: PublicKey;
}): TransactionInstruction {
  need(a.proof, 256, "proof");
  need(a.root, 32, "root");
  need(a.nullifier, 32, "nullifier");
  const programId = a.programId ?? PROGRAM_ID;
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: a.payer, isSigner: true, isWritable: true },
      { pubkey: a.group, isSigner: false, isWritable: false },
      { pubkey: a.event, isSigner: false, isWritable: true },
      { pubkey: markerPda(a.event, KIND_RSVP, a.nullifier, programId), isSigner: false, isWritable: false },
      { pubkey: markerPda(a.event, KIND_CHECKIN, a.nullifier, programId), isSigner: false, isWritable: true },
      { pubkey: SYSVAR_INSTRUCTIONS_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: ixData(DISC.ix.checkIn, a.proof, a.root, a.nullifier, i64le(a.guestTime)),
  });
}

// ---------- perks (an anonymous token payout to people who checked in) ----------

/** Classic SPL Token, Associated Token Account program, and Circle's devnet USDC mint. */
export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const USDC_DEVNET_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
export const USDC_DECIMALS = 6;

/** The associated token account of `owner` for `mint` (works for PDA owners too). */
export function associatedTokenAddress(owner: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([owner.toBytes(), TOKEN_PROGRAM_ID.toBytes(), mint.toBytes()], ATA_PROGRAM_ID)[0];
}

/** ATA program CreateIdempotent: creates `owner`'s token account for `mint` if missing; `payer` pays rent. */
export function createAtaIdempotentInstruction(payer: PublicKey, owner: PublicKey, mint: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: ATA_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: associatedTokenAddress(owner, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

/** SPL Token Transfer (instruction 3): `amount` base units from `source` to `dest`, signed by `owner`. */
export function splTransferInstruction(source: PublicKey, dest: PublicKey, owner: PublicKey, amount: bigint): TransactionInstruction {
  const data = new Uint8Array(9);
  data[0] = 3;
  new DataView(data.buffer).setBigUint64(1, amount, true);
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: dest, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: Buffer.from(data),
  });
}

/** Amount (base units) of a classic SPL token account, or 0n if the account doesn't exist. */
export function tokenAccountAmount(data: Uint8Array | null | undefined): bigint {
  if (!data || data.length !== 165) return 0n;
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(64, true);
}

/** A perk's settings. Its ID (and so its address and its vault) is a hash of all of them. */
export interface PerkSettings {
  event: PublicKey;
  sponsor: PublicKey;
  mint: PublicKey;
  amount: bigint;
  maxClaims: number;
  expiresAt: number;
  title: string;
}

/**
 * keccak("ptix:perk-id:v1" ‖ event ‖ sponsor ‖ mint ‖ amount (u64 LE) ‖ max_claims (u32 LE) ‖
 * expires_at (i64 LE) ‖ title)[..16]. A sponsor can fund the vault first (e.g. from a Pollar
 * wallet) and let the relayer write the record: the vault belongs to exactly these settings.
 */
export function perkIdFor(p: PerkSettings): Uint8Array {
  const amount = new Uint8Array(8);
  new DataView(amount.buffer).setBigUint64(0, p.amount, true);
  return keccak_256(
    concatBytes(
      utf8ToBytes("ptix:perk-id:v1"),
      p.event.toBytes(),
      p.sponsor.toBytes(),
      p.mint.toBytes(),
      amount,
      u32le(p.maxClaims),
      i64le(p.expiresAt),
      utf8ToBytes(p.title),
    ),
  ).slice(0, 16);
}

/** The perk's address and its vault (the perk's associated token account) for these settings. */
export function perkAddresses(p: PerkSettings, programId: PublicKey = PROGRAM_ID) {
  const perkId = perkIdFor(p);
  const perk = perkPda(perkId, programId);
  return { perkId, perk, vault: associatedTokenAddress(perk, p.mint) };
}

/** `create_perk`: the vault must already hold amount × maxClaims. Anyone may pay (`payer`). */
export function createPerkInstruction(a: PerkSettings & { payer: PublicKey; programId?: PublicKey }): TransactionInstruction {
  const programId = a.programId ?? PROGRAM_ID;
  const { perkId, perk, vault } = perkAddresses(a, programId);
  const amount = new Uint8Array(8);
  new DataView(amount.buffer).setBigUint64(0, a.amount, true);
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: a.payer, isSigner: true, isWritable: true },
      { pubkey: a.event, isSigner: false, isWritable: false },
      { pubkey: perk, isSigner: false, isWritable: true },
      { pubkey: a.mint, isSigner: false, isWritable: false },
      { pubkey: vault, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: ixData(DISC.ix.createPerk, perkId, borshString(a.title), amount, u32le(a.maxClaims), i64le(a.expiresAt), a.sponsor.toBytes()),
  });
}

/** `claim_perk`: pays the perk's amount to `recipient`'s token account (create it first). */
export function claimPerkInstruction(a: {
  payer: PublicKey;
  group: PublicKey;
  event: PublicKey;
  perk: PublicKey;
  mint: PublicKey;
  proof: Uint8Array;
  root: Uint8Array;
  nullifier: Uint8Array;
  recipient: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  need(a.proof, 256, "proof");
  need(a.root, 32, "root");
  need(a.nullifier, 32, "nullifier");
  const programId = a.programId ?? PROGRAM_ID;
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: a.payer, isSigner: true, isWritable: true },
      { pubkey: a.group, isSigner: false, isWritable: false },
      { pubkey: a.event, isSigner: false, isWritable: false },
      { pubkey: a.perk, isSigner: false, isWritable: true },
      { pubkey: markerPda(a.event, KIND_CHECKIN, a.nullifier, programId), isSigner: false, isWritable: false },
      { pubkey: perkClaimPda(a.perk, a.nullifier, programId), isSigner: false, isWritable: true },
      { pubkey: associatedTokenAddress(a.perk, a.mint), isSigner: false, isWritable: true },
      { pubkey: associatedTokenAddress(a.recipient, a.mint), isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: ixData(DISC.ix.claimPerk, a.proof, a.root, a.nullifier, a.recipient.toBytes()),
  });
}

export interface PerkAccount {
  sponsor: PublicKey;
  event: PublicKey;
  perkId: Uint8Array;
  title: string;
  mint: PublicKey;
  vault: PublicKey;
  amount: bigint;
  maxClaims: number;
  claims: number;
  expiresAt: number;
}

/** Decode a Perk account (borsh). The event is at byte 40 (after the sponsor). */
export function parsePerk(data: Uint8Array): PerkAccount {
  if (!hasDisc(data, DISC.account.Perk)) throw new Error("not a Perk account");
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 8;
  const pk = () => new PublicKey(data.slice(o, (o += 32)));
  const sponsor = pk();
  const event = pk();
  const perkId = data.slice(o, (o += 16));
  const n = dv.getUint32(o, true);
  o += 4;
  const title = new TextDecoder().decode(data.slice(o, (o += n)));
  const mint = pk();
  const vault = pk();
  const amount = dv.getBigUint64(o, true);
  o += 8;
  const maxClaims = dv.getUint32(o, true);
  const claims = dv.getUint32(o + 4, true);
  const expiresAt = Number(dv.getBigInt64(o + 8, true));
  return { sponsor, event, perkId, title, mint, vault, amount, maxClaims, claims, expiresAt };
}

/** Size of a PerkClaim account: 8 + perk 32 + nullifier 32 + recipient 32 + created_at 8. */
export const PERK_CLAIM_ACCOUNT_SIZE = 8 + 32 + 32 + 32 + 8;

export interface PerkClaimAccount {
  perk: PublicKey;
  nullifier: Uint8Array;
  recipient: PublicKey;
  createdAt: number;
}

/** Decode a PerkClaim. The perk is at byte 8. */
export function parsePerkClaim(data: Uint8Array): PerkClaimAccount {
  if (!hasDisc(data, DISC.account.PerkClaim) || data.length !== PERK_CLAIM_ACCOUNT_SIZE) throw new Error("not a PerkClaim account");
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    perk: new PublicKey(data.slice(8, 40)),
    nullifier: data.slice(40, 72),
    recipient: new PublicKey(data.slice(72, 104)),
    createdAt: Number(dv.getBigInt64(104, true)),
  };
}
