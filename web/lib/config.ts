// Public settings, baked into the browser bundle at build time (see web/.env.example).
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

/** Semaphore depth-10 proving files, served from web/public/artifacts (scripts/fetch-artifacts.sh). */
export const ARTIFACTS = { wasm: "/artifacts/semaphore-10.wasm", zkey: "/artifacts/semaphore-10.zkey" };

export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddress = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;

/** x402 payments: Solana devnet (CAIP-2 id), settled by a public facilitator. */
export const X402_DEVNET = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
