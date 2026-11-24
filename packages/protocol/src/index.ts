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
