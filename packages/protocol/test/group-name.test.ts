import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { DISC, groupInfoPda, groupNameProblem, parseGroupInfo, PROGRAM_ID, setGroupNameInstruction } from "../src/index.ts";

const issuer = Keypair.generate().publicKey;
const group = Keypair.generate().publicKey;

test("group info PDA is ['group_info', group]", () => {
  const expected = PublicKey.findProgramAddressSync([Buffer.from("group_info"), group.toBuffer()], PROGRAM_ID)[0];
  assert.equal(groupInfoPda(group).toBase58(), expected.toBase58());
});

test("set_group_name: accounts and borsh data", () => {
  const ix = setGroupNameInstruction({ issuer, group, name: "Solana builders 🇵🇹" });
  assert.deepEqual(
    ix.keys.map((k) => [k.pubkey.toBase58(), k.isSigner, k.isWritable]),
    [
      [issuer.toBase58(), true, true],
      [group.toBase58(), false, false],
      [groupInfoPda(group).toBase58(), false, true],
      [SystemProgram.programId.toBase58(), false, false],
    ],
  );
  const name = Buffer.from("Solana builders 🇵🇹");
  assert.deepEqual([...ix.data.subarray(0, 8)], [...DISC.ix.setGroupName]);
  assert.equal(ix.data.readUInt32LE(8), name.length);
  assert.deepEqual(ix.data.subarray(12), name);
});

test("group names follow the program's rules", () => {
  assert.equal(groupNameProblem("Solana builders"), null);
  assert.equal(groupNameProblem("x".repeat(48)), null);
  for (const bad of ["", "  ", " lead", "trail ", "two\nlines", "x".repeat(49)]) assert.ok(groupNameProblem(bad), JSON.stringify(bad));
  assert.throws(() => setGroupNameInstruction({ issuer, group, name: " bad" }));
});

test("parseGroupInfo reads group and name", () => {
  const name = Buffer.from("Dev3pack demo community");
  const data = Buffer.alloc(8 + 32 + 4 + 48 + 1);
  Buffer.from(DISC.account.GroupInfo).copy(data, 0);
  group.toBuffer().copy(data, 8);
  data.writeUInt32LE(name.length, 40);
  name.copy(data, 44);
  assert.deepEqual(parseGroupInfo(data), { group, name: "Dev3pack demo community" });
  assert.throws(() => parseGroupInfo(Buffer.alloc(93)));
});
