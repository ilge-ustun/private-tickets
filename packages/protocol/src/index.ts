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
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";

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
  checkin: "ptix:checkin:v1",
  perk: "ptix:perk:v1",
  perkScope: "ptix:perk-scope:v1",
  door: "ptix:door:v1",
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

/** Check-in message: keccak("ptix:checkin:v1" ‖ door signature (64 bytes)). */
export function msgCheckinRaw(doorSig: Uint8Array): bigint {
  need(doorSig, 64, "door signature");
  return keccakBig(utf8ToBytes(DOMAIN.checkin), doorSig);
}

/** Perk claim message: keccak("ptix:perk:v1" ‖ perk ‖ recipient). Binds the recipient. */
export function msgPerkRaw(perk: Uint8Array, recipient: Uint8Array): bigint {
  need(perk, 32, "perk");
  need(recipient, 32, "recipient");
  return keccakBig(utf8ToBytes(DOMAIN.perk), perk, recipient);
}

/** Scope of a member perk: keccak("ptix:perk-scope:v1" ‖ perk). */
export function perkScopeRaw(perk: Uint8Array): bigint {
  need(perk, 32, "perk");
  return keccakBig(utf8ToBytes(DOMAIN.perkScope), perk);
}

/** Bytes the door device signs: "ptix:door:v1" ‖ event (32) ‖ unix time (i64 little-endian) = 52 bytes. */
export function doorMessage(event: Uint8Array, unixTime: bigint): Uint8Array {
  need(event, 32, "event");
  const ts = new Uint8Array(8);
  new DataView(ts.buffer).setBigInt64(0, unixTime, true);
  return concatBytes(utf8ToBytes(DOMAIN.door), event, ts);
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
  },
  account: {
    Event: [125, 192, 125, 158, 9, 115, 152, 233],
    Group: [209, 249, 208, 63, 182, 89, 186, 254],
    Marker: [190, 81, 208, 182, 158, 86, 51, 154],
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
