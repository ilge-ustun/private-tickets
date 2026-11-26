// A paid item for the demo: the event's slides, 0.01 devnet USDC via x402. Attendees pay from the
// perk wallet a sponsor funded, so neither the seller nor the facilitator learns who they are.
import { withPayment, X402_NETWORK } from "@/lib/x402";

export const dynamic = "force-dynamic";

/** Receives the payments: the demo seller (public address; override with X402_PAY_TO). */
const PAY_TO = process.env.X402_PAY_TO || "FjVsjiCzamWeFTBUpqPqEi7cG5tVzco2aDcDAYVJY6ST";

const SLIDES = {
  title: "Private Tickets on Solana",
  slides: [
    { heading: "The problem", body: "Event platforms show hosts and sponsors who came. Members of a community shouldn't have to give up their names to show up." },
    { heading: "One group, anonymous tickets", body: "An issuer admits members once. Each member then proves they belong, with a zero-knowledge proof, and gets one ticket per event that can't be traced back to them." },
    { heading: "The door", body: "A door device signs a fresh code every few seconds, even offline. Scanning it proves you're here now; the program checks the signature and the proof." },
    { heading: "What sponsors see", body: "Counts read straight from Solana, which anyone can recount: how many came, not who." },
    { heading: "Perks and x402", body: "Sponsors fund a perk for people who checked in. It lands in a fresh wallet, and you just spent part of it on these slides with x402: no SOL, no account, no name." },
  ],
};

export const GET = withPayment(async () => Response.json(SLIDES), {
  accepts: { scheme: "exact", network: X402_NETWORK, payTo: PAY_TO, price: "$0.01" },
  description: "Slides from the event",
  mimeType: "application/json",
});
