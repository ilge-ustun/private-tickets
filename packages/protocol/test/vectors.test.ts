import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BN254_R,
  bigIntToBytes32,
  bytesToBigInt,
  doorMessage,
  fromHex,
  msgRsvpRaw,
  proofToBytes,
  publicInputs,
  scopeRaw,
  semaphoreHash,
  toHex,
} from "../src/index.ts";

const V = JSON.parse(readFileSync(new URL("../../../fixtures/vectors.json", import.meta.url), "utf8"));
const big = (h: string) => bytesToBigInt(fromHex(h));

test("semaphoreHash matches the vectors", () => {
  for (const c of V.semaphoreHash) {
    assert.equal(toHex(bigIntToBytes32(semaphoreHash(big(c.in)))), c.out);
    assert.ok(big(c.out) < BN254_R, "hash output must be a field element");
  }
});

test("scope and RSVP constants match", () => {
  assert.equal(toHex(bigIntToBytes32(scopeRaw(fromHex(V.event)))), V.constants.scopeRaw);
  assert.equal(toHex(bigIntToBytes32(msgRsvpRaw())), V.constants.msgRsvpRaw);
});

test("proof bytes and public inputs match", () => {
  assert.equal(toHex(proofToBytes(V.proof.points)), V.proof.bytes);
  const inputs = publicInputs(
    big(V.proof.merkleTreeRoot),
    big(V.proof.nullifier),
    big(V.proof.messageRaw),
    big(V.proof.scopeRaw),
  );
  assert.deepEqual(inputs.map(toHex), V.proof.publicInputs);
});

test("door message is 84 bytes: domain ‖ event ‖ nullifier ‖ i64 LE time", () => {
  const m = doorMessage(new Uint8Array(32).fill(7), new Uint8Array(32).fill(8), 1_764_000_000n);
  assert.equal(m.length, 84);
  assert.equal(new TextDecoder().decode(m.slice(0, 12)), "ptix:door:v2");
  assert.deepEqual(Array.from(m.slice(44, 76)), new Array(32).fill(8));
  assert.equal(new DataView(m.buffer).getBigInt64(76, true), 1_764_000_000n);
});

test("encoders reject wrong lengths and out-of-range values", () => {
  assert.throws(() => scopeRaw(new Uint8Array(31)));
  assert.throws(() => bigIntToBytes32(1n << 256n));
  assert.throws(() => bigIntToBytes32(-1n));
});
