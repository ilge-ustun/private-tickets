// POST /join — an attendee redeems an issuer-signed invite with their identity commitment.
// Body: { group: base58, nonce: hex16, sig: hex64, commitment: hex32 }
// The invite signature must verify against the group's issuer read from the chain, so no issuer
// login exists. Only the commitment (a public value that later goes on-chain) is stored.
import { ed25519 } from "@noble/curves/ed25519.js";
import { Connection, PublicKey } from "@solana/web3.js";
import { createClient } from "@supabase/supabase-js";
import { BN254_R, bytesToBigInt, inviteMessage, parseGroup, PROGRAM_ID, toHex } from "../_shared/protocol.ts";
import { cors, env, hexBytes, json, serviceKey } from "../_shared/http.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  try {
    const body = await req.json();
    const group = new PublicKey(String(body.group));
    const nonce = hexBytes(body.nonce, 16, "nonce");
    const sig = hexBytes(body.sig, 64, "sig");
    const commitment = hexBytes(body.commitment, 32, "commitment");
    const c = bytesToBigInt(commitment);
    if (c === 0n || c >= BN254_R) return json(400, { error: "commitment is not a field element" });

    const conn = new Connection(env("RPC_URL"), "confirmed");
    const acc = await conn.getAccountInfo(group);
    if (!acc || !acc.owner.equals(PROGRAM_ID)) return json(404, { error: "unknown group" });
    const issuer = parseGroup(acc.data).issuer;
    if (!ed25519.verify(sig, inviteMessage(group.toBytes(), nonce), issuer.toBytes())) {
      return json(403, { error: "invite signature does not match this group's issuer" });
    }

    const db = createClient(env("SUPABASE_URL"), serviceKey(), { auth: { persistSession: false } });
    const { error } = await db.from("join_requests").insert({
      group_pk: group.toBase58(),
      commitment: toHex(commitment),
      invite_nonce: toHex(nonce),
    });
    if (error) {
      if (error.code === "23505") {
        // Which unique constraint fired: (group, invite_nonce) or (group, commitment).
        const used = /invite_nonce/.test(`${error.message} ${error.details ?? ""}`);
        return json(409, { error: used ? "this invite was already used" : "this identity already asked to join this group" });
      }
      return json(500, { error: "could not store the request" });
    }
    return json(200, { ok: true });
  } catch (e) {
    return json(400, { error: e instanceof Error ? e.message : "bad request" });
  }
});
