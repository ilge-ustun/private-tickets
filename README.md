# 🎟 Private Tickets on Solana

**Show up. Stay anonymous.** Members of a community get one anonymous ticket per event. A zero-knowledge
proof, built in the browser, shows *"I'm one of this group's members"* without saying which one. The door
checks it, and sponsors still get real attendance numbers they can recount from the chain themselves.

- **Live app (devnet):** https://private-tickets.vercel.app
- **Program:** [`8NTpuydV31kcWpyJLej6GbGbSbvfekEyUtjb7ievEtw5`](https://explorer.solana.com/address/8NTpuydV31kcWpyJLej6GbGbSbvfekEyUtjb7ievEtw5?cluster=devnet) on Solana devnet
- **Demo video:** _(link added at submission)_

Built for the [Dev3pack Global Hackathon](https://hack.dev3pack.xyz) (27–29 Nov 2026). Tracks: **Best App
Overall on Solana**, **Best Solana app using Supabase**, **Best Solana app powered by Pollar**.

---

## The problem

Event platforms show the host, and often everyone else, who signed up and who came. For many communities
(a support group, a political meetup, a student society, people who simply value their privacy) that list is
the problem. But hosts still need one ticket per member, a door that can't be fooled, and sponsors still
want proof that people actually came.

## What it does

| Who | What they do | What they never reveal |
|---|---|---|
| **Member** | Creates an identity in the browser, redeems an invite, RSVPs with one tap, shows a ticket code at the door, claims sponsor perks | Their name, their wallet, which member they are |
| **Issuer** | Runs the group: sends one-time invite links, admits members | (Sees fingerprints, never what members do) |
| **Host** | Creates events, turns a phone or laptop into **the door** that scans tickets | — |
| **Sponsor** | Recounts attendance from the chain, funds a **USDC perk** for people who came | — |

**No attendee ever needs a wallet or SOL.** A relayer submits every proof and pays every fee; it can refuse
to send, but it can't forge or change a proof (the program checks it).

## How it works

```mermaid
flowchart LR
  subgraph Browser["Member's browser"]
    ID["Semaphore identity<br/>(secret stays here)"]
    P["Groth16 prover<br/>(~0.5 s desktop, ~1 s phone)"]
  end
  subgraph Supabase
    J["join function<br/>+ Postgres (RLS)"]
    R["relay function<br/>(pays fees, caps, locks)"]
  end
  D["Door device<br/>(camera + door key)"]
  S["Sponsor view<br/>(reads the chain directly)"]
  subgraph Solana["Solana program (Anchor)"]
    G["Group: commitments + roots"]
    E["Event: counters, door key"]
    M["Markers: one per ticket per action"]
    K["Perks: USDC vault + claims"]
  end
  ID -->|commitment| J -->|issuer admits| G
  P -->|proof| R -->|tx| M
  D -->|signed scan + guest proof| R
  S -->|getProgramAccounts| M
```

**Zero-knowledge part.** [Semaphore V4](https://semaphore.pse.dev) circuits (depth 10, 1,024 members,
PSE's 2024 trusted setup), proved in the browser with snarkjs, **verified on-chain** with
[groth16-solana](https://github.com/Lightprotocol/groth16-solana) (`verify()`, never `verify_unchecked()`).
The program computes the four public inputs itself: `[root, nullifier, hash(message), hash(scope)]`.

- **scope** = `keccak("ptix:scope:v1" ‖ event)`, so the **nullifier is the member's ticket for that event**:
  the same every time (a second RSVP is refused by a marker account at a PDA derived from it), different for
  every event (events can't be linked).
- **RSVP message** = `keccak("ptix:rsvp:v1")`. The program accepts the current group root, or a replaced one
  for 15 minutes.

**The door scans the guest** (a screenshot proves nothing):

```mermaid
sequenceDiagram
  participant G as Guest's phone
  participant D as Door device
  participant R as Relayer
  participant P as Program
  G->>G: proof "I hold a ticket for this event, now" (message = keccak("ptix:checkin:v2" ‖ time))
  G-->>D: ticket code as a QR (changes every 15 s)
  D->>D: signs "ptix:door:v2" ‖ event ‖ ticket ‖ time with its door key
  D->>R: guest proof + door signature
  R->>P: [Ed25519 verify, check_in]
  P->>P: door key = event's, signature names this ticket, both times fresh, proof valid, not used yet
  P-->>D: ADMITTED / ALREADY USED / NO TICKET / EXPIRED (shown on the door's screen)
```

The program reads the Ed25519 instruction through the Instructions sysvar (address pinned, exact layout
only), so it knows *what* the runtime verified. A guest's code older than the event window + 60 s is refused.

**Sponsor view.** Every number is read from Solana in the sponsor's browser: the counters, a recount of every
marker (4 checks), the group root rebuilt from the stored commitments, and who can still upgrade the program.

**Perks and x402.** A sponsor funds a USDC vault for people who checked in. Each attendee claims once,
anonymously, to a fresh wallet in their browser (the proof names the recipient, so the relayer can't redirect
it), then spends it on [x402](https://x402.org) items (here: the event's slides, 0.01 USDC). The x402
facilitator pays the SOL fee, so that wallet never needs SOL.

## Sponsor technology

### Supabase (relayer and join list)
- **Edge Functions:** `join` checks an issuer-signed invite and stores the member's commitment; `relay` builds
  each transaction itself from the submitted fields, runs cheap checks first (event state, root, markers, door
  signature, perk vault), then spending caps (per event, daily lamport budget), then a **lock row** (one
  request in flight per event, action and ticket), then **simulates** (the real on-chain verifier) and sends.
- **Postgres:** `join_requests` (unique per invite and per commitment) and `relay_requests` (locks and
  spending), with **row-level security on**; only the functions (service role) write.
- No IP addresses or identities are logged by our code.

### Pollar (sponsors fund perks without crypto) — _built during the hackathon_
_Section completed during the hackathon: Google login → Pollar wallet → USDC paid straight into the perk's
vault with sponsored fees → the relayer writes the perk record._

### x402 (micropayments)
`@x402/core`, `@x402/svm`, `@x402/fetch` 2.32.0 with the public `x402.org` facilitator on Solana devnet. The
seller side is a small Next.js adapter adapted from `@x402/next` (Apache-2.0) without its paywall UI.

## Honest limits

- **Devnet only.** The program is upgradeable by the deployer key; the sponsor view says so.
- **Anonymity = the group.** In a small group, or right after one person joins, timing can narrow down who did
  what. Tickets are only as honest as the issuer: one commitment per real person is the issuer's job (fake
  members would show up as extra commitments).
- **Infrastructure sees metadata.** The relayer and the hosting platforms see IP addresses and timing of
  requests, though not who you are.
- **One identity per browser.** It lives in `localStorage`; back it up (export) or lose your tickets.
- **A live ticket code is a bearer credential.** It changes every 15 s and expires after ~90 s, and a ticket
  gets in once, but a member could relay a live code to a friend in real time. The door needs internet.
- **Perk claims are public.** A claim links the anonymous ticket (not the person) to the recipient wallet;
  use a fresh one (the app makes one).
- **Demo keys.** Issuer, host and sponsor keys live in the browser and are funded by us on devnet; production
  needs real wallets or Pollar.
- **Limits:** 1,024 members per group (tree depth 10); relayer caps per event and per day.

## Built before / during the hackathon

Pre-building was allowed for Solana projects, with at least one feature added during the event.

- **Before kickoff (24–26 Nov):** the program (groups, events, RSVP, check-in, perks), the ZK pipeline, the
  Supabase relayer, the web app and its design, the door that scans guests, the sponsor view, x402 perks, and
  groundwork for Pollar (`create_perk` with settings-derived IDs, the relay's `perk_create`).
- **During the hackathon (27–29 Nov):** _Pollar sponsor funding (filled in at submission)._

The git history shows the timeline.

## Numbers

| | |
|---|---|
| RSVP | ~101k compute units |
| Check-in (Ed25519 + proof) | ~104k CU, 937-byte transaction (limit 1,232) |
| Perk claim (proof + SPL transfer) | ~107k CU |
| Proof in the browser | ~0.5 s desktop; 0.99 s (RSVP) and 1.13 s (check-in) on an iPhone SE 2nd gen |
| Tests | 37 program tests on LiteSVM + 12 unit tests (Rust), 23 protocol tests (TS), browser end-to-end runs |

## Run it yourself

Pinned toolchain: Rust 1.99.1 (`rust-toolchain.toml`), Agave 4.4.1, Anchor 1.2.2, Node 24.

```bash
source scripts/env.sh                 # puts solana/anchor on PATH for this shell
npm ci
bash scripts/fetch-artifacts.sh       # Semaphore depth-10 files, SHA-256 checked
anchor build && cargo test -p private_tickets   # program + LiteSVM tests
npm test                              # protocol package
npx tsx scripts/devnet-smoke.ts       # RSVP + check-in + rejections against devnet (needs keys/deployer.json)
cp web/.env.example web/.env.local    # fill in your Supabase URL and publishable key
npm run dev -w web
```

Repo: `programs/private_tickets` (Anchor program and LiteSVM tests) · `packages/protocol` (encodings, PDAs,
instruction builders shared by browser, relayer and scripts) · `supabase/` (functions and migrations) ·
`web/` (Next.js app) · `scripts/` · `fixtures/`.

## How it was built
<!-- Edit this in your own words before submitting. -->
Designed by me (the design document records each decision: the root rule, the ticket model, the door, the
relayer's abuse limits, perks). Most of the code was written with an AI coding assistant (Claude Code) under
my direction; I tested the flows on my own phone and laptop.

## License

[MIT](LICENSE)
