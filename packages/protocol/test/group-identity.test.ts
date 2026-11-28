import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { Identity } from "@semaphore-protocol/identity";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { DOMAIN, groupIdentityKey } from "../src/index.ts";

const master = Buffer.from(new Identity().export(), "base64");
const groupA = Keypair.generate().publicKey.toBytes();
const groupB = Keypair.generate().publicKey.toBytes();

test("group identity key is keccak(domain ‖ master ‖ group)", () => {
  const expected = keccak_256(Buffer.concat([Buffer.from(DOMAIN.groupIdentity), master, groupA]));
  assert.deepEqual(Buffer.from(groupIdentityKey(master, groupA)), Buffer.from(expected));
});

test("one master secret gives the same identity in a group every time", () => {
  const a1 = new Identity(groupIdentityKey(master, groupA));
  const a2 = new Identity(groupIdentityKey(Buffer.from(Buffer.from(master).toString("base64"), "base64"), groupA));
  assert.equal(a1.commitment, a2.commitment);
});

test("two groups see unrelated commitments, neither equal to the master's", () => {
  const a = new Identity(groupIdentityKey(master, groupA)).commitment;
  const b = new Identity(groupIdentityKey(master, groupB)).commitment;
  const m = Identity.import(master.toString("base64")).commitment;
  assert.notEqual(a, b);
  assert.notEqual(a, m);
  assert.notEqual(b, m);
});

test("group identity key rejects a bad group or an empty master", () => {
  assert.throws(() => groupIdentityKey(master, groupA.subarray(1)));
  assert.throws(() => groupIdentityKey(new Uint8Array(0), groupA));
});
