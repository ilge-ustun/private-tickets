// POST /relay — submits an attendee's proof to Solana and pays the fee and rent, so attendees
// need no wallet and no SOL. The relayer builds the transaction itself from the fields below and
// can't change the proof's meaning: the program checks the proof. Decision #8, in order:
//   1. cheap checks (event open, capacity, root accepted, nullifier unused)
//   2. one request in flight per (event, action, nullifier) — a DB lock row
//   3. simulate the transaction (runs the real on-chain verifier)
//   4. spending caps (per event, per day), then send
// Body: { action: "rsvp", event: base58, proof: hex256, root: hex32, nullifier: hex32 }
// Nothing here logs IP addresses or nullifiers.
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { createClient } from "@supabase/supabase-js";
import {
  isRootAccepted,
  KIND_RSVP,
  markerPda,
  parseEvent,
  parseGroup,
  PROGRAM_ID,
  rsvpInstruction,
  toHex,
} from "../_shared/protocol.ts";
import { cors, env, hexBytes, json, serviceKey } from "../_shared/http.ts";

const MARKER_SPACE = 8 + 32 + 1 + 32 + 8;
const SIG_FEE = 5000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "POST only" });

  let body: Record<string, unknown>;
  let event: PublicKey, proof: Uint8Array, root: Uint8Array, nullifier: Uint8Array;
  try {
    body = await req.json();
    if (body.action !== "rsvp") return json(400, { error: "unsupported action" });
    event = new PublicKey(String(body.event));
    proof = hexBytes(body.proof, 256, "proof");
    root = hexBytes(body.root, 32, "root");
    nullifier = hexBytes(body.nullifier, 32, "nullifier");
  } catch (e) {
    return json(400, { error: e instanceof Error ? e.message : "bad request" });
  }

  const conn = new Connection(env("RPC_URL"), "confirmed");
  const relayer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env("RELAYER_SECRET_KEY"))));
  const db = createClient(env("SUPABASE_URL"), serviceKey(), { auth: { persistSession: false } });
  const action = "rsvp";
  const now = Math.floor(Date.now() / 1000);

  // 1. Cheap checks, before any lock or simulation.
  const eventAcc = await conn.getAccountInfo(event);
  if (!eventAcc || !eventAcc.owner.equals(PROGRAM_ID)) return json(404, { error: "unknown event" });
  const ev = parseEvent(eventAcc.data);
  if (now < ev.rsvpOpen || now > ev.rsvpClose) return json(409, { error: "registration is not open" });
  if (ev.rsvpCount >= ev.capacity) return json(409, { error: "the event is full" });
  const groupAcc = await conn.getAccountInfo(ev.group);
  if (!groupAcc) return json(404, { error: "unknown group" });
  if (!isRootAccepted(parseGroup(groupAcc.data), root, now)) {
    return json(409, { error: "group root is not current (rebuild the proof)" });
  }
  const marker = markerPda(event, KIND_RSVP, nullifier);
  if (await conn.getAccountInfo(marker)) return json(409, { error: "this member already RSVP'd" });

  // 4a. Spending caps (checked before locking, so a capped request leaves no row behind).
  const { count: eventCount } = await db
    .from("relay_requests")
    .select("*", { count: "exact", head: true })
    .eq("event_pk", event.toBase58())
    .eq("action", action)
    .neq("status", "failed");
  if ((eventCount ?? 0) >= ev.capacity) return json(429, { error: "relayer limit for this event reached" });
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  const { data: spentRows } = await db
    .from("relay_requests")
    .select("lamports")
    .eq("status", "sent")
    .gte("created_at", midnight.toISOString());
  const spent = (spentRows ?? []).reduce((s: number, r: { lamports: number }) => s + Number(r.lamports), 0);
  const cost = SIG_FEE + (await conn.getMinimumBalanceForRentExemption(MARKER_SPACE));
  if (spent + cost > Number(Deno.env.get("DAILY_LAMPORT_BUDGET") ?? 1_000_000_000)) {
    return json(429, { error: "relayer daily budget reached" });
  }

  // 2. Lock: one request in flight per (event, action, nullifier).
  const key = { event_pk: event.toBase58(), action, nullifier: toHex(nullifier) };
  const { error: lockErr } = await db.from("relay_requests").insert({ ...key, status: "pending" });
  if (lockErr) {
    if (lockErr.code === "23505") return json(409, { error: "already submitted" });
    return json(500, { error: "relayer database error" });
  }
  const release = () => db.from("relay_requests").delete().match(key);

  try {
    // 3. Build and simulate: the simulation runs the real on-chain proof check.
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: relayer.publicKey, blockhash, lastValidBlockHeight }).add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
      rsvpInstruction({ payer: relayer.publicKey, group: ev.group, event, proof, root, nullifier }),
    );
    tx.sign(relayer);
    const sim = await conn.simulateTransaction(tx);
    if (sim.value.err) {
      await release();
      const reason = (sim.value.logs ?? []).find((l) => l.includes("Error Message:")) ?? JSON.stringify(sim.value.err);
      return json(400, { error: "rejected by the program", reason });
    }

    // 4b. Send.
    const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
    const conf = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
    if (conf.value.err) {
      await release();
      return json(502, { error: "transaction failed on-chain", sig });
    }
    await db.from("relay_requests").update({ status: "sent", sig, lamports: cost, updated_at: new Date().toISOString() }).match(key);
    return json(200, { sig, marker: marker.toBase58() });
  } catch (e) {
    await release();
    // The message names what failed (e.g. an RPC error); it never contains keys or request data.
    return json(502, { error: "could not reach Solana, try again", detail: e instanceof Error ? e.message.slice(0, 200) : undefined });
  }
});
