// Shared HTTP helpers for the Edge Functions. Nothing here logs request bodies or IP addresses.
export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing secret ${name}`);
  return v;
}

/** Strict lowercase hex of an exact byte length. */
export function hexBytes(v: unknown, len: number, what: string): Uint8Array {
  if (typeof v !== "string" || v.length !== 2 * len || !/^[0-9a-f]+$/.test(v)) throw new Error(`${what}: expected ${len} bytes of lowercase hex`);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = parseInt(v.slice(2 * i, 2 * i + 2), 16);
  return out;
}

/** Server-side Supabase key: the legacy service-role key, or the first of the newer secret keys. */
export function serviceKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keys) {
    const parsed = JSON.parse(keys);
    const first = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
    if (typeof first === "string") return first;
  }
  throw new Error("missing server-side Supabase key");
}
