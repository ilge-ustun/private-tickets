// Browser side of x402: fetch a paid URL, and if it answers 402, pay in USDC from the perk wallet
// and retry. The facilitator pays the SOL fee, so the wallet only needs USDC. The x402 libraries
// load only when someone pays.
import type { Keypair } from "@solana/web3.js";
import { RPC_URL, X402_DEVNET } from "./config";

export async function payAndFetch(url: string, wallet: Keypair): Promise<{ status: number; body: unknown; tx?: string; error?: string }> {
  const [{ wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader }, { ExactSvmScheme }, { createKeyPairSignerFromBytes }] =
    await Promise.all([import("@x402/fetch"), import("@x402/svm/exact/client"), import("@solana/kit")]);
  const signer = await createKeyPairSignerFromBytes(wallet.secretKey);
  const pay = wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network: X402_DEVNET, client: new ExactSvmScheme(signer, { rpcUrl: RPC_URL }) }],
  });
  const res = await pay(url);
  const header = res.headers.get("payment-response");
  const tx = header ? decodePaymentResponseHeader(header).transaction : undefined;
  const body = await res.json().catch(() => null);
  const error = res.ok ? undefined : ((body as { error?: string } | null)?.error ?? `payment failed (HTTP ${res.status})`);
  return { status: res.status, body, tx, error };
}
