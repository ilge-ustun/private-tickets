/**
 * Smoke test for the deployed Edge Functions against devnet, using the group and event created
 * by scripts/devnet-smoke.ts (members ptix-smoke-alice/bob/carol; deployer = issuer).
 *   GROUP=<pubkey> EVENT=<pubkey> npx tsx --env-file=.env scripts/relay-smoke.ts
 */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { Identity } from "@semaphore-protocol/identity";
import { Group } from "@semaphore-protocol/group";
import { generateProof } from "@semaphore-protocol/proof";
import { bigIntToBytes32, inviteMessage, msgRsvpRaw, parseGroup, proofToBytes, scopeRaw, toHex, TREE_DEPTH } from "@ptix/protocol";

const FN = `${process.env.SUPABASE_URL}/functions/v1`;
const GROUP = new PublicKey(process.env.GROUP!);
const EVENT = new PublicKey(process.env.EVENT!);
const ARTIFACTS = { wasm: "fixtures/artifacts/semaphore-10.wasm", zkey: "fixtures/artifacts/semaphore-10.zkey" };
const conn = new Connection("https://api.devnet.solana.com", "confirmed");

async function post(path: string, body: unknown) {
  const r = await fetch(`${FN}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
let failures = 0;
function check(label: string, ok: boolean, detail: unknown) {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}  ${JSON.stringify(detail)}`);
  if (!ok) failures++;
}

// CORS preflight
const pre = await fetch(`${FN}/relay`, { method: "OPTIONS" });
check("cors preflight", pre.status === 200 && pre.headers.get("access-control-allow-origin") === "*", pre.status);

// The on-chain group must be the smoke group (same 3 members).
const people = ["alice", "bob", "carol"].map((n) => new Identity(`ptix-smoke-${n}`));
const group = new Group(people.map((p) => p.commitment));
const onchain = parseGroup((await conn.getAccountInfo(GROUP))!.data);
if (toHex(onchain.currentRoot) !== toHex(bigIntToBytes32(group.root))) throw new Error("GROUP is not the smoke group");

const proofFor = async (who: Identity) => {
  const p = await generateProof(who, group, msgRsvpRaw(), scopeRaw(EVENT.toBytes()), TREE_DEPTH, ARTIFACTS);
  return { action: "rsvp", event: EVENT.toBase58(), proof: toHex(proofToBytes(p.points)), root: toHex(bigIntToBytes32(BigInt(p.merkleTreeRoot))), nullifier: toHex(bigIntToBytes32(BigInt(p.nullifier))) };
};

// Relay: carol RSVPs (no wallet), then repeats; bob's proof with a flipped byte is rejected by simulation.
const carol = await proofFor(people[2]);
const r1 = await post("relay", carol);
check("relay rsvp (carol)", r1.status === 200 && !!r1.body.sig, r1.status === 200 ? `https://explorer.solana.com/tx/${r1.body.sig}?cluster=devnet` : r1.body);
const r2 = await post("relay", carol);
check("relay repeat rejected", r2.status === 409, r2.body);
const bob = await proofFor(people[1]);
const tampered = { ...bob, proof: (bob.proof.slice(0, 200) === "0".repeat(200) ? "1" : "0") + bob.proof.slice(1) };
const r3 = await post("relay", tampered);
check("relay tampered proof rejected (simulation)", r3.status === 400, r3.body);
const r4 = await post("relay", { ...bob, proof: "zz" });
check("relay malformed input rejected", r4.status === 400, r4.body);

// Join: an invite signed by the issuer (the deployer for the smoke group).
const issuer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync("keys/deployer.json", "utf8"))));
const nonce = new Uint8Array(randomBytes(16));
const sig = ed25519.sign(inviteMessage(GROUP.toBytes(), nonce), issuer.secretKey.slice(0, 32));
const newcomer = new Identity();
const invite = { group: GROUP.toBase58(), nonce: toHex(nonce), sig: toHex(sig), commitment: toHex(bigIntToBytes32(newcomer.commitment)) };
const j1 = await post("join", invite);
check("join with valid invite", j1.status === 200, j1.body);
const j2 = await post("join", { ...invite, commitment: toHex(bigIntToBytes32(new Identity().commitment)) });
check("join reusing the invite rejected", j2.status === 409, j2.body);
const forged = ed25519.sign(inviteMessage(GROUP.toBytes(), nonce), ed25519.utils.randomSecretKey());
const j3 = await post("join", { ...invite, nonce: toHex(new Uint8Array(randomBytes(16))), sig: toHex(forged) });
check("join with forged invite rejected", j3.status === 403, j3.body);

process.exit(failures ? 1 : 0);
