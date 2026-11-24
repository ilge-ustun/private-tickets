/**
 * M1 spike: Semaphore V4 end to end in Node, with our protocol constants and the local
 * depth-10 artifacts (scripts/fetch-artifacts.sh). Prints one summary line.
 *   npx tsx scripts/zk-spike.ts
 */
import { Identity } from "@semaphore-protocol/identity";
import { Group } from "@semaphore-protocol/group";
import { generateProof, verifyProof } from "@semaphore-protocol/proof";
import { msgRsvpRaw, scopeRaw, TREE_DEPTH } from "@ptix/protocol";

const ARTIFACTS = {
  wasm: "fixtures/artifacts/semaphore-10.wasm",
  zkey: "fixtures/artifacts/semaphore-10.zkey",
};
const EVENT = new Uint8Array(32).fill(7); // a fixed stand-in for an event address

const ids = ["vec-1", "vec-2", "vec-3"].map((s) => new Identity(s));
const group = new Group(ids.map((i) => i.commitment));

// 1. A member's proof verifies.
const t0 = performance.now();
const proof = await generateProof(ids[0], group, msgRsvpRaw(), scopeRaw(EVENT), TREE_DEPTH, ARTIFACTS);
const provingMs = Math.round(performance.now() - t0);
const member = await verifyProof(proof);

// 2. A non-member can't make one (their commitment isn't a leaf).
let nonmember = "no-throw";
try {
  await generateProof(new Identity("outsider"), group, msgRsvpRaw(), scopeRaw(EVENT), TREE_DEPTH, ARTIFACTS);
} catch {
  nonmember = "threw";
}

// 3. Export/import keeps the same identity (second device).
const exportImport = Identity.import(ids[0].export()).commitment === ids[0].commitment;

// 4. Removing a member == rebuilding the group with a zero leaf (what the on-chain Group stores).
const removed = new Group(ids.map((i) => i.commitment));
removed.removeMember(1);
const rebuilt = new Group([ids[0].commitment, 0n, ids[2].commitment]);
const removeRootMatch = removed.root === rebuilt.root;

console.log(
  `member:${member} nonmember:${nonmember} export-import:${exportImport} ` +
    `remove-root-match:${removeRootMatch} depth:${proof.merkleTreeDepth} proving:${provingMs}ms`,
);
process.exit(member && nonmember === "threw" && exportImport && removeRootMatch ? 0 : 1);
