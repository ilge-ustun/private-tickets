// Server side of x402 for Next.js route handlers: a route answers 402 with a USDC price until the
// request carries a payment that the facilitator verifies; the handler then runs and the payment is
// settled on Solana (the facilitator pays the SOL fee, so the buyer's wallet needs only USDC).
// Adapted from @x402/next 2.32.0 (Apache-2.0), without its paywall UI and extensions.
import {
  FacilitatorResponseError,
  getFacilitatorResponseError,
  HTTPFacilitatorClient,
  prepareHttpServer,
  SETTLEMENT_OVERRIDES_HEADER,
  withPrivateCacheControl,
  x402HTTPResourceServer,
  x402ResourceServer,
  type HTTPAdapter,
  type HTTPRequestContext,
  type HTTPResponseInstructions,
  type RouteConfig,
} from "@x402/core/server";
import { SOLANA_DEVNET_CAIP2 } from "@x402/svm";
import { ExactSvmScheme } from "@x402/svm/exact/server";

/** Public facilitator; it lists Solana devnet ("exact") at /supported. Override with X402_FACILITATOR_URL. */
export const FACILITATOR_URL = process.env.X402_FACILITATOR_URL || "https://x402.org/facilitator";
export const X402_NETWORK = SOLANA_DEVNET_CAIP2;

class RequestAdapter implements HTTPAdapter {
  private url: URL;
  constructor(private req: Request) {
    this.url = new URL(req.url);
  }
  getHeader(name: string) {
    return this.req.headers.get(name) ?? undefined;
  }
  getMethod() {
    return this.req.method;
  }
  getPath() {
    return this.url.pathname;
  }
  getUrl() {
    return this.req.url;
  }
  getAcceptHeader() {
    return this.req.headers.get("accept") ?? "";
  }
  getUserAgent() {
    return this.req.headers.get("user-agent") ?? "";
  }
  getQueryParams() {
    const out: Record<string, string | string[]> = {};
    for (const key of new Set(this.url.searchParams.keys())) {
      const all = this.url.searchParams.getAll(key);
      out[key] = all.length === 1 ? all[0] : all;
    }
    return out;
  }
  getQueryParam(name: string) {
    const all = this.url.searchParams.getAll(name);
    return all.length === 0 ? undefined : all.length === 1 ? all[0] : all;
  }
}

const json = (status: number, body: unknown, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

function paymentErrorResponse(r: HTTPResponseInstructions): Response {
  const headers = new Headers(r.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const body = typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? {});
  return new Response(body, { status: r.status, headers });
}

/**
 * Wrap a route handler so it needs an x402 payment. `route.accepts` sets the price, e.g.
 * `{ scheme: "exact", network: X402_NETWORK, payTo, price: "$0.001" }`.
 */
export function withPayment(handler: (req: Request) => Promise<Response>, route: RouteConfig) {
  const resourceServer = new x402ResourceServer(new HTTPFacilitatorClient({ url: FACILITATOR_URL })).register(
    X402_NETWORK,
    new ExactSvmScheme(),
  );
  const httpServer = new x402HTTPResourceServer(resourceServer, route);
  const { init } = prepareHttpServer(httpServer);

  return async (request: Request): Promise<Response> => {
    try {
      await init();
    } catch (e) {
      const f = getFacilitatorResponseError(e);
      return f ? json(502, { error: f.message }) : json(500, { error: "payment setup failed" });
    }
    const adapter = new RequestAdapter(request);
    const path = new URL(request.url).pathname;
    const context: HTTPRequestContext = {
      adapter,
      path,
      method: request.method,
      paymentHeader: adapter.getHeader("payment-signature") || adapter.getHeader("x-payment"),
    };
    let result;
    try {
      result = await httpServer.processHTTPRequest(context);
    } catch (e) {
      return e instanceof FacilitatorResponseError ? json(502, { error: e.message }) : json(500, { error: "payment check failed" });
    }
    if (result.type === "no-payment-required") return handler(request);
    if (result.type === "payment-error") return paymentErrorResponse(result.response);

    // Payment verified: run the handler, then settle. A failed handler cancels the payment.
    let response: Response;
    try {
      response = await handler(request);
    } catch (e) {
      await result.cancellationDispatcher.cancel({ reason: "handler_threw", error: e });
      return json(500, { error: "handler failed; the payment was not taken" });
    }
    if (response.status >= 400) {
      await result.cancellationDispatcher.cancel({ reason: "handler_failed", responseStatus: response.status });
      return response;
    }
    try {
      const responseBody = Buffer.from(await response.arrayBuffer());
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((v, k) => (responseHeaders[k] = v));
      const settled = await httpServer.processSettlement(
        result.paymentPayload,
        result.paymentRequirements,
        result.declaredExtensions,
        { request: context, responseBody, responseHeaders },
        undefined,
        result.beforeHandlerSettlement,
      );
      if (!settled.success) return paymentErrorResponse(settled.response);
      const out = new Response(responseBody, { status: response.status, headers: response.headers });
      out.headers.delete("transfer-encoding");
      out.headers.delete(SETTLEMENT_OVERRIDES_HEADER);
      for (const [k, v] of Object.entries(settled.headers)) out.headers.set(k, v);
      out.headers.set("Cache-Control", withPrivateCacheControl(out.headers.get("Cache-Control")));
      return out;
    } catch (e) {
      if (e instanceof FacilitatorResponseError) return json(502, { error: e.message });
      return json(402, { error: "settlement failed" });
    }
  };
}
