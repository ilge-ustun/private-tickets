import type { NextConfig } from "next";

// Content Security Policy for production builds (`next dev` needs eval, so it gets none).
// - scripts only from this site; 'unsafe-inline' because Next.js inlines its bootstrap scripts,
//   and 'wasm-unsafe-eval' so the browser can compile the Semaphore circuit (WebAssembly)
// - workers from blob: URLs (snarkjs starts its proving threads that way)
// - network only to this site, the Solana RPC and the Supabase functions
const rpc = process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const origin = (u: string) => {
  try {
    return new URL(u).origin;
  } catch {
    return "";
  }
};
// Pollar (sponsor payments test): its API and Turnkey's auth proxy.
const pollar = ["https://sdk.api.pollar.xyz", "https://authproxy.turnkey.com"];
const connect = [origin(rpc), origin(rpc).replace(/^http/, "ws"), origin(supabase), ...pollar].filter(Boolean);
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  `connect-src 'self' ${connect.join(" ")}`,
  "img-src 'self' data: blob: https://pollar.xyz https://www.pollar.xyz",
  // Pollar's ramp widget shows the provider's identity check (KYC) in a frame.
  "frame-src https:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  // @ptix/protocol ships TypeScript source from packages/protocol.
  transpilePackages: ["@ptix/protocol"],
  poweredByHeader: false,
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          // Links to Explorer don't tell it which event page you came from.
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // The door screen scans tickets with the camera (this site only).
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default config;
