// Our hand-written account decoders must read what Anchor's own coder writes from the IDL.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BN, BorshAccountsCoder } from "@anchor-lang/core";
import { Keypair } from "@solana/web3.js";
import { KIND_CHECKIN, MARKER_ACCOUNT_SIZE, markerPda, parseMarker } from "../src/index.ts";

const IDL = JSON.parse(readFileSync(new URL("../idl/private_tickets.json", import.meta.url), "utf8"));
const coder = new BorshAccountsCoder(IDL);

test("parseMarker reads an Anchor-encoded Marker", async () => {
  const event = Keypair.generate().publicKey;
  const nullifier = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
  const createdAt = 1_800_000_123;
  const data = await coder.encode("Marker", {
    event,
    kind: KIND_CHECKIN,
    nullifier: Array.from(nullifier),
    created_at: new BN(createdAt),
  });
  assert.equal(data.length, MARKER_ACCOUNT_SIZE);
  const m = parseMarker(data);
  assert.ok(m.event.equals(event));
  assert.equal(m.kind, KIND_CHECKIN);
  assert.deepEqual(Array.from(m.nullifier), Array.from(nullifier));
  assert.equal(m.createdAt, createdAt);
  // The address a sponsor sees is the PDA the program derived from these fields.
  assert.ok(markerPda(event, m.kind, m.nullifier));
});

test("parseMarker rejects other accounts", () => {
  assert.throws(() => parseMarker(new Uint8Array(MARKER_ACCOUNT_SIZE)), /not a Marker/);
  assert.throws(() => parseMarker(new Uint8Array(10)), /not a Marker/);
});
