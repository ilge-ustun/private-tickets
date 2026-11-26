// POST /relay — submits an attendee's proof to Solana and pays the fee and rent, so attendees
// need no wallet and no SOL. The relayer builds the transaction itself from the fields below and
// can't change the proof's meaning: the program checks the proof. Decision #8, in order:
//   1. cheap checks (event state, root accepted, markers, and for check-in the door code)
//   2. spending caps (per event, per day)
//   3. one request in flight per (event, action, nullifier) — a DB lock row
//   4. simulate the transaction (runs the real on-chain verifier), then send
// Body: { action: "rsvp",    event: base58, proof: hex256, root: hex32, nullifier: hex32 }
//       { action: "checkin", event, proof, root, nullifier, time: when the guest made the proof (unix s),
//         door: the door's signature on this ticket (base64url of time ‖ sig), sent by the door device }
//       { action: "perk",    event, perk: base58, proof, root, nullifier, recipient: base58 }
//       { action: "perk_create", event, sponsor: base58, title, amount: base units, maxClaims, expiresAt }
//         after the sponsor funded the perk's vault (e.g. via Pollar): writes the perk record.
// Nothing here logs IP addresses or nullifiers.
import { ed25519 } from "@noble/curves/ed25519.js";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { createClient } from "@supabase/supabase-js";
import {
  associatedTokenAddress,
  checkInInstruction,
  claimPerkInstruction,
  createAtaIdempotentInstruction,
  createPerkInstruction,
  perkAddresses,
  USDC_DEVNET_MINT,
  decodeDoorCode,
  doorMessage,
  doorSignatureInstruction,
  type DoorCode,
  isDoorScanFresh,
  isGuestCodeFresh,
  isRootAccepted,
  KIND_CHECKIN,
  KIND_RSVP,
  markerPda,
  parseEvent,
  parseGroup,
  parsePerk,
  PERK_CLAIM_ACCOUNT_SIZE,
  perkClaimPda,
  PROGRAM_ID,
  rsvpInstruction,
  toHex,
  tokenAccountAmount,
} from "../_shared/protocol.ts";
import { cors, env, hexBytes, json, serviceKey } from "../_shared/http.ts";

const MARKER_SPACE = 8 + 32 + 1 + 32 + 8;
const TOKEN_ACCOUNT_SPACE = 165;
const SIG_FEE = 5000;

/** Poll the signature status (the public devnet RPC rate-limits websocket subscriptions). */
async function confirmByPolling(conn: Connection, sig: string, lastValidBlockHeight: number): Promise<"ok" | "failed"> {
  for (let i = 0; ; i++) {
    await new Promise((r) => setTimeout(r, i === 0 ? 500 : 1000));
    const s = (await conn.getSignatureStatuses([sig])).value[0];
    if (s?.err) return "failed";
    if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return "ok";
    if (i % 5 === 4 && (await conn.getBlockHeight("confirmed")) > lastValidBlockHeight) throw new Error("transaction expired");
  }
}

const PERK_SPACE = 8 + 32 + 32 + 16 + (4 + 64) + 32 + 32 + 8 + 4 + 4 + 8 + 1;
const MAX_PERKS_PER_EVENT = 5;

/** Send `ixs` paid by the relayer: simulate (readable errors, no fee on failure), send, confirm. */
async function relaySend(conn: Connection, relayer: Keypair, ixs: TransactionInstruction[]) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: relayer.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  tx.sign(relayer);
  const sim = await conn.simulateTransaction(tx);
  if (sim.value.err) {
    const reason = (sim.value.logs ?? []).find((l) => l.includes("Error Message:")) ?? JSON.stringify(sim.value.err);
    return { ok: false as const, reason };
  }
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  if ((await confirmByPolling(conn, sig, lastValidBlockHeight)) === "failed") return { ok: false as const, reason: "failed on-chain", sig };
  return { ok: true as const, sig };
}

/**
 * perk_create: the sponsor already paid amount × maxClaims into the vault of the perk with these
 * settings (the perk's ID is a hash of them, so nobody can attach other settings to that vault).
 * The relayer writes the record and pays its rent.
 */
async function perkCreate(body: Record<string, unknown>): Promise<Response> {
  let settings;
  try {
    const amount = BigInt(String(body.amount));
    const maxClaims = Number(body.maxClaims);
    const expiresAt = Number(body.expiresAt);
    const title = String(body.title ?? "").trim();
    settings = {
      event: new PublicKey(String(body.event)),
      sponsor: new PublicKey(String(body.sponsor)),
      mint: USDC_DEVNET_MINT,
      amount,
      maxClaims,
      expiresAt,
      title,
    };
    const now = Math.floor(Date.now() / 1000);
    if (!(amount > 0n && amount <= 100_000_000n)) throw new Error("amount must be between 0 and 100 USDC");
    if (!(Number.isInteger(maxClaims) && maxClaims >= 1 && maxClaims <= 1000)) throw new Error("maxClaims must be 1–1000");
    if (!(Number.isInteger(expiresAt) && expiresAt > now && expiresAt <= now + 90 * 86_400)) throw new Error("expiresAt must be within 90 days");
    if (new TextEncoder().encode(title).length > 64) throw new Error("title too long");
  } catch (e) {
    return json(400, { error: e instanceof Error ? e.message : "bad request" });
  }

  const conn = new Connection(env("RPC_URL"), "confirmed");
  const relayer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env("RELAYER_SECRET_KEY"))));
  const db = createClient(env("SUPABASE_URL"), serviceKey(), { auth: { persistSession: false } });

  const eventAcc = await conn.getAccountInfo(settings.event);
  if (!eventAcc || !eventAcc.owner.equals(PROGRAM_ID)) return json(404, { error: "unknown event" });
  const { perk, vault } = perkAddresses(settings);
  if (await conn.getAccountInfo(perk)) return json(409, { error: "this perk already exists", perk: perk.toBase58() });
  const total = settings.amount * BigInt(settings.maxClaims);
  const funded = tokenAccountAmount((await conn.getAccountInfo(vault))?.data);
  if (funded < total) return json(409, { error: "the perk's vault isn't fully funded yet", funded: funded.toString(), needed: total.toString() });

  const { count } = await db
    .from("relay_requests")
    .select("*", { count: "exact", head: true })
    .eq("event_pk", settings.event.toBase58())
    .eq("action", "perk_create")
    .neq("status", "failed");
  if ((count ?? 0) >= MAX_PERKS_PER_EVENT) return json(429, { error: "relayer limit of perks for this event reached" });
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  const { data: spentRows } = await db.from("relay_requests").select("lamports").eq("status", "sent").gte("created_at", midnight.toISOString());
  const spent = (spentRows ?? []).reduce((s: number, r: { lamports: number }) => s + Number(r.lamports), 0);
  const cost = SIG_FEE + (await conn.getMinimumBalanceForRentExemption(PERK_SPACE));
  if (spent + cost > Number(Deno.env.get("DAILY_LAMPORT_BUDGET") ?? 1_000_000_000)) return json(429, { error: "relayer daily budget reached" });

  const key = { event_pk: settings.event.toBase58(), action: "perk_create", nullifier: toHex(perk.toBytes()) };
  const { error: lockErr } = await db.from("relay_requests").insert({ ...key, status: "pending" });
  if (lockErr) return json(lockErr.code === "23505" ? 409 : 500, { error: lockErr.code === "23505" ? "already submitted" : "relayer database error" });
  const release = () => db.from("relay_requests").delete().match(key);
  try {
    const r = await relaySend(conn, relayer, [createPerkInstruction({ ...settings, payer: relayer.publicKey })]);
    if (!r.ok) {
      await release();
      return json(400, { error: "rejected by the program", reason: r.reason });
    }
    await db.from("relay_requests").update({ status: "sent", sig: r.sig, lamports: cost, updated_at: new Date().toISOString() }).match(key);
    return json(200, { sig: r.sig, perk: perk.toBase58() });
  } catch (e) {
    await release();
    return json(502, { error: "could not reach Solana, try again", detail: e instanceof Error ? e.message.slice(0, 200) : undefined });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  // Perk records have their own body; everything else carries a proof.
  const raw = await req.clone().json().catch(() => null);
  if (raw && raw.action === "perk_create") return perkCreate(raw);

  let action: "rsvp" | "checkin" | "perk";
  let event: PublicKey, proof: Uint8Array, root: Uint8Array, nullifier: Uint8Array;
  let code: DoorCode | null = null;
  let guestTime = 0n;
  let perk: PublicKey | null = null, recipient: PublicKey | null = null;
  try {
    const body = await req.json();
    if (!["rsvp", "checkin", "perk"].includes(body.action)) return json(400, { error: "unsupported action" });
    action = body.action;
    event = new PublicKey(String(body.event));
    proof = hexBytes(body.proof, 256, "proof");
    root = hexBytes(body.root, 32, "root");
    nullifier = hexBytes(body.nullifier, 32, "nullifier");
    if (action === "checkin") {
      code = decodeDoorCode(String(body.door ?? ""));
      if (!/^\d{1,12}$/.test(String(body.time))) throw new Error("time must be unix seconds");
      guestTime = BigInt(String(body.time));
    }
    if (action === "perk") {
      perk = new PublicKey(String(body.perk));
      recipient = new PublicKey(String(body.recipient));
    }
  } catch (e) {
    return json(400, { error: e instanceof Error ? e.message : "bad request" });
  }

  const conn = new Connection(env("RPC_URL"), "confirmed");
  const relayer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env("RELAYER_SECRET_KEY"))));
  const db = createClient(env("SUPABASE_URL"), serviceKey(), { auth: { persistSession: false } });
  const now = Math.floor(Date.now() / 1000);

  // 1. Cheap checks, before any lock or simulation.
  const eventAcc = await conn.getAccountInfo(event);
  if (!eventAcc || !eventAcc.owner.equals(PROGRAM_ID)) return json(404, { error: "unknown event" });
  const ev = parseEvent(eventAcc.data);
  const groupAcc = await conn.getAccountInfo(ev.group);
  if (!groupAcc) return json(404, { error: "unknown group" });
  if (!isRootAccepted(parseGroup(groupAcc.data), root, now)) {
    return json(409, { error: "group root is not current (rebuild the proof)" });
  }
  const rsvpMarker = markerPda(event, KIND_RSVP, nullifier);
  const checkinMarker = markerPda(event, KIND_CHECKIN, nullifier);

  let ixs: TransactionInstruction[];
  let signatures = 1;
  let accountSpace = MARKER_SPACE; // rent the relayer pays for the new account(s)
  // The lock row and the caps count per (event_pk, action): for perks, per perk.
  let capKey = event.toBase58();
  let capLimit = ev.capacity;
  let created = action === "rsvp" ? rsvpMarker : checkinMarker;
  if (action === "perk") {
    const p = perk!, to = recipient!;
    const perkAcc = await conn.getAccountInfo(p);
    if (!perkAcc || !perkAcc.owner.equals(PROGRAM_ID)) return json(404, { error: "unknown perk" });
    const pk = parsePerk(perkAcc.data);
    if (!pk.event.equals(event)) return json(400, { error: "this perk is for another event" });
    if (now > pk.expiresAt) return json(409, { error: "this perk has expired" });
    if (pk.claims >= pk.maxClaims) return json(409, { error: "all of this perk has been claimed" });
    if (tokenAccountAmount((await conn.getAccountInfo(pk.vault))?.data) < pk.amount) return json(409, { error: "the perk's vault is empty" });
    if (!(await conn.getAccountInfo(checkinMarker))) return json(409, { error: "only people who checked in can claim this" });
    const claim = perkClaimPda(p, nullifier);
    if (await conn.getAccountInfo(claim)) return json(409, { error: "this ticket already claimed this perk" });
    const recipientToken = associatedTokenAddress(to, pk.mint);
    if (!(await conn.getAccountInfo(recipientToken))) accountSpace += TOKEN_ACCOUNT_SPACE;
    accountSpace += PERK_CLAIM_ACCOUNT_SIZE - MARKER_SPACE;
    ixs = [
      createAtaIdempotentInstruction(relayer.publicKey, to, pk.mint),
      claimPerkInstruction({ payer: relayer.publicKey, group: ev.group, event, perk: p, mint: pk.mint, proof, root, nullifier, recipient: to }),
    ];
    capKey = p.toBase58();
    capLimit = pk.maxClaims;
    created = claim;
  } else if (action === "rsvp") {
    if (now < ev.rsvpOpen || now > ev.rsvpClose) return json(409, { error: "registration is not open" });
    if (ev.rsvpCount >= ev.capacity) return json(409, { error: "the event is full" });
    if (await conn.getAccountInfo(rsvpMarker)) return json(409, { error: "this member already RSVP'd" });
    ixs = [rsvpInstruction({ payer: relayer.publicKey, group: ev.group, event, proof, root, nullifier })];
  } else {
    const c = code!;
    if (ev.doorKey.equals(PublicKey.default)) return json(409, { error: "the host hasn't set up the door yet" });
    if (!ed25519.verify(c.sig, doorMessage(event.toBytes(), nullifier, c.unixTime), ev.doorKey.toBytes())) {
      return json(403, { error: "this scan isn't signed by this event's door" });
    }
    if (!isDoorScanFresh(c.unixTime, now)) return json(409, { error: "the door's clock is off; reload the door screen" });
    if (!isGuestCodeFresh(guestTime, now, ev.windowSecs)) return json(409, { error: "this ticket code has expired; ask the guest to refresh it" });
    if (!(await conn.getAccountInfo(rsvpMarker))) return json(409, { error: "no RSVP for this ticket" });
    if (await conn.getAccountInfo(checkinMarker)) return json(409, { error: "already checked in" });
    ixs = [
      doorSignatureInstruction({ doorKey: ev.doorKey, event, nullifier, code: c }),
      checkInInstruction({ payer: relayer.publicKey, group: ev.group, event, proof, root, nullifier, guestTime }),
    ];
    signatures = 2; // the Ed25519 instruction's signature is charged like a transaction signature
  }

  // 2. Spending caps (checked before locking, so a capped request leaves no row behind).
  const { count: eventCount } = await db
    .from("relay_requests")
    .select("*", { count: "exact", head: true })
    .eq("event_pk", capKey)
    .eq("action", action)
    .neq("status", "failed");
  if ((eventCount ?? 0) >= capLimit) return json(429, { error: "relayer limit for this event reached" });
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  const { data: spentRows } = await db
    .from("relay_requests")
    .select("lamports")
    .eq("status", "sent")
    .gte("created_at", midnight.toISOString());
  const spent = (spentRows ?? []).reduce((s: number, r: { lamports: number }) => s + Number(r.lamports), 0);
  const cost = SIG_FEE * signatures + (await conn.getMinimumBalanceForRentExemption(accountSpace));
  if (spent + cost > Number(Deno.env.get("DAILY_LAMPORT_BUDGET") ?? 1_000_000_000)) {
    return json(429, { error: "relayer daily budget reached" });
  }

  // 3. Lock: one request in flight per (event, action, nullifier).
  const key = { event_pk: capKey, action, nullifier: toHex(nullifier) };
  const { error: lockErr } = await db.from("relay_requests").insert({ ...key, status: "pending" });
  if (lockErr) {
    if (lockErr.code === "23505") return json(409, { error: "already submitted" });
    return json(500, { error: "relayer database error" });
  }
  const release = () => db.from("relay_requests").delete().match(key);

  try {
    // 4. Build and simulate: the simulation runs the real on-chain proof check.
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: relayer.publicKey, blockhash, lastValidBlockHeight }).add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
      ...ixs,
    );
    tx.sign(relayer);
    const sim = await conn.simulateTransaction(tx);
    if (sim.value.err) {
      await release();
      const reason = (sim.value.logs ?? []).find((l) => l.includes("Error Message:")) ?? JSON.stringify(sim.value.err);
      return json(400, { error: "rejected by the program", reason });
    }

    const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
    if ((await confirmByPolling(conn, sig, lastValidBlockHeight)) === "failed") {
      await release();
      return json(502, { error: "transaction failed on-chain", sig });
    }
    await db.from("relay_requests").update({ status: "sent", sig, lamports: cost, updated_at: new Date().toISOString() }).match(key);
    return json(200, { sig, marker: created.toBase58() });
  } catch (e) {
    await release();
    // The message names what failed (e.g. an RPC error); it never contains keys or request data.
    return json(502, { error: "could not reach Solana, try again", detail: e instanceof Error ? e.message.slice(0, 200) : undefined });
  }
});
