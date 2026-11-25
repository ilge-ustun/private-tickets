// Building a Semaphore proof in the browser. Nothing secret leaves this device: the relayer gets
// only the proof, the group root and the nullifier.
import type { Identity } from "@semaphore-protocol/identity";
import { bigIntToBytes32, proofToBytes, toHex, TREE_DEPTH, type GroupAccount } from "@ptix/protocol";
import { ARTIFACTS } from "./config";
import { leavesOf, rootMatches, semaphoreGroup } from "./chain";

async function fetchBytes(path: string): Promise<Uint8Array> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`could not download ${path} (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

let files: Promise<{ wasm: Uint8Array; zkey: Uint8Array }> | null = null;
/** The proving files (about 4 MB), downloaded once per page load. */
function loadArtifacts() {
  files ??= Promise.all([fetchBytes(ARTIFACTS.wasm), fetchBytes(ARTIFACTS.zkey)])
    .then(([wasm, zkey]) => ({ wasm, zkey }))
    .catch((e) => {
      files = null;
      throw e;
    });
  return files;
}

/** Start downloading the proving files early (e.g. when a page that will prove opens). */
export const preloadArtifacts = () => void loadArtifacts().catch(() => {});

export interface ProofFields {
  proof: string;
  root: string;
  nullifier: string;
  /** Seconds the proof took to build. */
  secs: string;
}

/** Prove "I'm one of this group's members" for (message, scope), against the group as given. */
export async function proveMembership(
  identity: Identity,
  group: GroupAccount,
  messageRaw: bigint,
  scopeRawValue: bigint,
  onStage?: (stage: "download" | "prove") => void,
): Promise<ProofFields> {
  onStage?.("download");
  const [{ generateProof }, artifacts] = await Promise.all([import("@semaphore-protocol/proof"), loadArtifacts()]);
  if (!rootMatches(group)) throw new Error("the group's posted root doesn't match its members — ask the issuer");
  onStage?.("prove");
  await new Promise((r) => setTimeout(r, 50)); // let the status paint before the CPU-heavy part
  const t0 = performance.now();
  // snarkjs accepts the files' bytes as well as URLs; Semaphore's type only says string.
  const bytes = artifacts as unknown as { wasm: string; zkey: string };
  const p = await generateProof(identity, semaphoreGroup(leavesOf(group)), messageRaw, scopeRawValue, TREE_DEPTH, bytes);
  return {
    proof: toHex(proofToBytes(p.points)),
    root: toHex(bigIntToBytes32(BigInt(p.merkleTreeRoot))),
    nullifier: toHex(bigIntToBytes32(BigInt(p.nullifier))),
    secs: ((performance.now() - t0) / 1000).toFixed(2),
  };
}
