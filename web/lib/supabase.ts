// Calls to the Supabase Edge Functions (join, relay) and the public join_requests table.
import type { PublicKey } from "@solana/web3.js";
import { SUPABASE_KEY, SUPABASE_URL } from "./config";

function base() {
  if (!SUPABASE_URL) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set (see web/.env.example)");
  return SUPABASE_URL;
}

export interface FnResult {
  status: number;
  error?: string;
  reason?: string;
  sig?: string;
  [k: string]: unknown;
}

export async function callFunction(name: "join" | "relay", body: unknown): Promise<FnResult> {
  const r = await fetch(`${base()}/functions/v1/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await r.json().catch(() => ({}));
  return { status: r.status, ...json };
}

export interface JoinRequest {
  commitment: string;
  created_at: string;
}

/** Commitments that redeemed an invite for this group (public: they go on-chain once admitted). */
export async function joinRequests(group: PublicKey): Promise<JoinRequest[]> {
  const q = new URLSearchParams({ group_pk: `eq.${group.toBase58()}`, select: "commitment,created_at", order: "created_at.asc" });
  const r = await fetch(`${base()}/rest/v1/join_requests?${q}`, { headers: { apikey: SUPABASE_KEY } });
  if (!r.ok) throw new Error(`could not load join requests (${r.status})`);
  return r.json();
}
