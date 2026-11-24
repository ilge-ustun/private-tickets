import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DISC, GROUP_ACCOUNT_SIZE, PROGRAM_ID } from "../src/index.ts";

const IDL = JSON.parse(readFileSync(new URL("../idl/private_tickets.json", import.meta.url), "utf8"));
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

test("program ID matches the IDL", () => assert.equal(PROGRAM_ID.toBase58(), IDL.address));

test("instruction and account discriminators match the IDL", () => {
  for (const ix of IDL.instructions) {
    assert.deepEqual([...(DISC.ix as Record<string, readonly number[]>)[camel(ix.name)]], ix.discriminator, ix.name);
  }
  for (const acc of IDL.accounts) {
    assert.deepEqual([...(DISC.account as Record<string, readonly number[]>)[acc.name]], acc.discriminator, acc.name);
  }
});

test("Group account size is 33,616 bytes", () => assert.equal(GROUP_ACCOUNT_SIZE, 33_616));
