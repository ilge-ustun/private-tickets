// Everything this app remembers lives in the browser's localStorage. Nothing here is sent anywhere.
//   ptix:identity          the member's master secret (a Semaphore private key, base64): the one backup
//                          behind every proof. Each group gets its own identity derived from it.
//   ptix:key:issuer|host   devnet keypairs for the issuer and host pages
//   ptix:groups:*          group addresses this browser created or asked to join (for convenience)
//   ptix:rsvp:<event>      the transaction of this browser's RSVP, to show "you're going"
//   ptix:checkin:<event>   the transaction of this browser's check-in
//   ptix:door:<event>      the door device's key for that event (on the door screen only)
//   ptix:key:sponsor       the sponsor's devnet key (funds perks)
//   ptix:key:wallet        a fresh wallet that only receives perks and spends them (x402); it is
//                          never linked to the identity on-chain, only to the anonymous ticket
//   ptix:removed:<group>   commitments the issuer removed, so they don't reappear as pending
import { Keypair, PublicKey } from "@solana/web3.js";
import { Identity } from "@semaphore-protocol/identity";
import { Buffer } from "buffer";
import { bigIntToBytes32, groupIdentityKey, toHex } from "@ptix/protocol";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private windows can refuse storage; the page still works for this visit.
  }
}

export type Role = "issuer" | "host" | "sponsor" | "wallet";

export function loadOrCreateKeypair(role: Role): Keypair {
  const key = `ptix:key:${role}`;
  const saved = read(key);
  if (saved) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(saved)));
  const kp = Keypair.generate();
  write(key, JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}

/** This browser's key for a role, if it has one (without creating it). */
export function readKeypair(role: Role): Keypair | null {
  const saved = read(`ptix:key:${role}`);
  return saved ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(saved))) : null;
}

/** The door key for one event: made on the door screen, never leaves that browser. */
export function loadOrCreateDoorKeypair(event: string): Keypair {
  const key = `ptix:door:${event}`;
  const saved = read(key);
  if (saved) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(saved)));
  const kp = Keypair.generate();
  write(key, JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}

export function loadIdentity(): Identity | null {
  const saved = read("ptix:identity");
  if (!saved) return null;
  try {
    return Identity.import(saved);
  } catch {
    return null;
  }
}
export const saveIdentity = (id: Identity) => write("ptix:identity", id.export());
export const forgetIdentity = () => write("ptix:identity", null);

export const commitmentHexOf = (id: Identity) => toHex(bigIntToBytes32(id.commitment));

/**
 * This browser's identity in one group. Each group gets its own identity, derived from the master
 * secret, so the same person has unrelated commitments in different groups and nobody can match
 * two groups' member lists. `known` lists commitments already tied to this group (its members, or
 * pending join requests): if the master identity itself is among them, the member joined before
 * per-group identities existed, and keeps using it there so their tickets still work.
 */
export function identityForGroup(master: Identity, group: PublicKey | string, known: (Uint8Array | string)[] = []): Identity {
  const legacy = commitmentHexOf(master);
  if (known.some((c) => (typeof c === "string" ? c : toHex(c)) === legacy)) return master;
  const g = typeof group === "string" ? new PublicKey(group) : group;
  return new Identity(groupIdentityKey(Buffer.from(master.export(), "base64"), g.toBytes()));
}

export function readList(key: string): string[] {
  try {
    const v = JSON.parse(read(key) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
export function addToList(key: string, value: string) {
  const list = readList(key);
  if (!list.includes(value)) write(key, JSON.stringify([...list, value]));
}

export const readValue = read;
export const writeValue = write;
