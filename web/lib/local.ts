// Everything this app remembers lives in the browser's localStorage. Nothing here is sent anywhere.
//   ptix:identity          the member's Semaphore private key (base64) — the secret behind every proof
//   ptix:key:issuer|host   devnet keypairs for the issuer and host pages
//   ptix:groups:*          group addresses this browser created or asked to join (for convenience)
//   ptix:rsvp:<event>      the transaction of this browser's RSVP, to show "you're going"
//   ptix:checkin:<event>   the transaction of this browser's check-in
//   ptix:door:<event>      the door device's key for that event (on the door screen only)
//   ptix:key:sponsor       the sponsor's devnet key (funds perks)
//   ptix:key:wallet        a fresh wallet that only receives perks and spends them (x402); it is
//                          never linked to the identity on-chain, only to the anonymous ticket
//   ptix:removed:<group>   commitments the issuer removed, so they don't reappear as pending
import { Keypair } from "@solana/web3.js";
import { Identity } from "@semaphore-protocol/identity";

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
