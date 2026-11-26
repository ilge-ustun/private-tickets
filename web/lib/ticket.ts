// This browser's ticket for an event = the nullifier of its RSVP proof. It is saved when the
// browser RSVPs; for an older RSVP it is read back from the RSVP transaction's marker account.
import { PublicKey } from "@solana/web3.js";
import { fromHex, parseMarker, PROGRAM_ID, toHex } from "@ptix/protocol";
import { connection } from "./chain";
import { readValue, writeValue } from "./local";

const key = (event: PublicKey) => `ptix:ticket:${event.toBase58()}`;

export const saveTicketId = (event: PublicKey, nullifierHex: string) => writeValue(key(event), nullifierHex);

export async function loadTicketId(event: PublicKey, rsvpSig: string | null): Promise<Uint8Array | null> {
  const saved = readValue(key(event));
  if (saved) return fromHex(saved);
  if (!rsvpSig || rsvpSig === "already") return null;
  const tx = await connection().getTransaction(rsvpSig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  if (!tx) return null;
  const keys = tx.transaction.message.staticAccountKeys;
  const ix = tx.transaction.message.compiledInstructions.find((i) => keys[i.programIdIndex]?.equals(PROGRAM_ID));
  const markerKey = ix ? keys[ix.accountKeyIndexes[3]] : undefined; // rsvp accounts: payer, group, event, marker, system
  if (!markerKey) return null;
  const acc = await connection().getAccountInfo(markerKey);
  if (!acc) return null;
  const nullifier = parseMarker(acc.data).nullifier;
  saveTicketId(event, toHex(nullifier));
  return nullifier;
}

/** A barcode drawn from the ticket's own bytes, so every ticket looks different. */
export function barcodeBars(id: Uint8Array): { w: number; h: number }[] {
  const bars: { w: number; h: number }[] = [];
  id.forEach((b, i) => {
    bars.push({ w: 1 + (b % 3), h: 30 + ((b * 7 + i) % 15) });
    bars.push({ w: 1 + ((b >> 4) % 2), h: 30 + ((b + i * 3) % 15) });
  });
  return bars;
}
