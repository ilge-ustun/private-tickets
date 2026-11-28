<p align="center">
  <img src="docs/banner.jpg" alt="Admit One: show up, stay unlisted. Anonymous event tickets on Solana." width="100%">
</p>

<h1 align="center">Admit One</h1>

<p align="center">
  <b>Show up. Stay unlisted.</b><br>
  Members of a community get one anonymous ticket per event.<br>
  The door can't be fooled, sponsors get attendance numbers they can recount from the chain,<br>
  and nobody, not even the organizer, learns which member came.
</p>

<p align="center">
  <a href="https://private-tickets.vercel.app"><b>Live app (devnet)</b></a> ·
  <a href="#demo-video">Demo video (2 min)</a> ·
  <a href="https://explorer.solana.com/address/8NTpuydV31kcWpyJLej6GbGbSbvfekEyUtjb7ievEtw5?cluster=devnet">Program on Explorer</a> ·
  <a href="#try-it">Try it</a>
</p>

<p align="center">
  <img alt="Solana devnet" src="https://img.shields.io/badge/Solana-devnet-9945FF">
  <img alt="Anchor 1.2.2" src="https://img.shields.io/badge/Anchor-1.2.2-blue">
  <img alt="Semaphore V4" src="https://img.shields.io/badge/ZK-Semaphore%20V4%20%2B%20Groth16-black">
  <img alt="Pollar" src="https://img.shields.io/badge/payments-Pollar-orange">
  <img alt="Supabase" src="https://img.shields.io/badge/relayer-Supabase-3ECF8E">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-lightgrey">
</p>

<p align="center">
  <img src="docs/screens.jpg" alt="The member's ticket, the ticket code shown at the door, the door screen saying ADMITTED, and the sponsor view" width="100%">
</p>

Built for the [Dev3pack Global Hackathon](https://hack.dev3pack.xyz) (27–29 Nov 2026). Tracks: **Best App
Overall on Solana**, **Best Solana app powered by Pollar**, **Best Solana app using Supabase**.

---

## The problem

Event platforms show the host, and often everyone else, who signed up and who came. For many communities
that list is the problem: a support group, an LGBTQ+ meetup, a political or religious circle, a student
society in a country where joining is risky, or simply people who value their privacy.

But those communities still need what every event needs:

- **one ticket per member** (no one brings ten friends on one invite),
- **a door that can't be fooled** (a screenshot of someone else's ticket must not get anyone in),
- **sponsors who see real numbers**, because sponsors pay for the room, the pizza and the perks.

Today you pick two: privacy, or tickets and numbers you can trust.

## What it does

**Admit One** gives you all three. A member proves *"I'm one of this group's members, and this is my
only ticket for this event"* with a zero-knowledge proof made in their browser. Solana checks the proof
and records the ticket, without ever learning which member it belongs to.

| Who | What they do | What they never reveal |
|---|---|---|
| **Member** | Creates an identity in the browser, redeems an invite, RSVPs with one tap, shows a ticket code at the door, claims sponsor perks | Their name, their wallet, which member they are |
| **Issuer** | Runs the group: sends one-time invite links, admits members | Sees who asked to join, never what members do afterwards |
| **Host** | Creates events, turns a phone or laptop into **the door** that scans tickets | — |
| **Sponsor** | Recounts attendance from the chain, funds a **USDC perk** for people who came: with a **Google login via Pollar** (no crypto wallet needed), or from their own Solana key | — |

**No attendee ever needs a wallet, SOL or a crypto app.** A relayer submits every proof and pays every
fee. It can refuse to send, but it can't forge or change a proof: the program checks it.

## User flow

```mermaid
flowchart TB
  A["<b>1 · Issuer</b><br/>creates a named group and sends a one-time invite link"]
  B["<b>2 · Member</b>, on a phone with no wallet<br/>opens it, creates an identity, asks to join"]
  C["<b>3 · Issuer</b><br/>admits them: a new group root on Solana"]
  D["<b>4 · Host</b><br/>creates an event and opens the door screen"]
  E["<b>5 · Member</b><br/>RSVPs with one tap: a zero-knowledge proof in about 1 s"]
  F["<b>6 · Door</b><br/>scans the member's ticket code: ADMITTED"]
  G["<b>7 · Sponsor</b><br/>recounts attendance from Solana; with a Google login via Pollar,<br/>tops up with local money and funds a USDC perk"]
  H["<b>8 · Member</b><br/>claims the perk anonymously and spends it with x402"]
  A --> B --> C --> D --> E --> F --> G --> H
  classDef issuer fill:#cfe0ff,stroke:#5b7fbf,color:#111
  classDef member fill:#ffe1c7,stroke:#c47f3e,color:#111
  classDef host fill:#e8e8e8,stroke:#888,color:#111
  classDef door fill:#d7ff3d,stroke:#7a8f1f,color:#111
  classDef sponsor fill:#ffd0c4,stroke:#d8664a,color:#111
  class A,C issuer
  class B,E,H member
  class D host
  class F door
  class G sponsor
```

## Demo video

_(link added at submission: 2 minutes, recorded on the live devnet app)_

## Try it

**Just look (1 minute, nothing to set up).** Open the
[sponsor view of the demo event](https://private-tickets.vercel.app/sponsor/CWgXdTAXiVGCcYy6DdC8PW3M1t543KTXHBHr3MQF9r4M) (real RSVPs and check-ins,
all on devnet). Every number there is read from Solana in your browser:
the counters, a recount of every ticket, the group root rebuilt from its members, the perks and their
claims.

**Run the whole thing (about 10 minutes, a laptop and a phone).** Everything runs on devnet.

1. **Laptop, [`/issuer`](https://private-tickets.vercel.app/issuer):** the page makes an issuer key in your
   browser. Send it about 0.2 devnet SOL from [faucet.solana.com](https://faucet.solana.com), create a
   group, and copy an invite link.
2. **Phone:** open the invite, tap *Create identity*, then *Request to join*. Back on the laptop: *Admit*.
3. **Laptop, [`/host`](https://private-tickets.vercel.app/host):** create an event for the group (the host
   key needs about 0.05 SOL), then open its **door** screen and allow the camera.
4. **Phone:** open the event, tap **RSVP** (no wallet, no fee), then **Show at the door**. Hold the phone up
   to the laptop: the door says **ADMITTED**. Show the same code again: **ALREADY USED**.
5. **Laptop, sponsor view:** the check-in is counted. Under *Fund a perk*, sign in with Google (Pollar) and
   pay devnet USDC from [faucet.circle.com](https://faucet.circle.com) (Solana Devnet).
6. **Phone:** *Claim anonymously*, then *Buy the event slides* for 0.01 USDC with x402.

## How it works

```mermaid
flowchart LR
  subgraph Browser["Member's browser"]
    ID["Semaphore identity<br/>(secret stays here)"]
    PR["Groth16 prover<br/>(~0.5 s laptop, ~1 s phone)"]
  end
  subgraph Supabase
    J["join function<br/>+ Postgres (RLS)"]
    R["relay function<br/>(pays fees, caps, locks)"]
  end
  D["Door device<br/>(camera + door key)"]
  subgraph SponsorB["Sponsor's browser"]
    S["Sponsor view<br/>(reads the chain)"]
    PL["Pollar wallet<br/>(Google login)"]
  end
  subgraph Solana["Solana program (Anchor)"]
    G["Group: members + roots"]
    E["Event: counters, door key"]
    M["Markers: one per ticket per action"]
    K["Perks: USDC vault + claims"]
  end
  X["x402 seller<br/>(event slides)"]
  ID -->|commitment| J -->|issuer admits| G
  PR -->|proof| R -->|transaction| M
  D -->|signed scan + guest proof| R
  S -->|getProgramAccounts| M
  PL -->|USDC, fee sponsored| K
  R -->|create_perk, claim_perk| K
  K -.->|USDC to a fresh wallet| X
```

### The zero-knowledge part

[Semaphore V4](https://semaphore.pse.dev) circuits (Merkle depth 10, so 1,024 members per group, from PSE's
2024 trusted setup) are proved in the browser with snarkjs and **verified on-chain** with
[groth16-solana](https://github.com/Lightprotocol/groth16-solana) (`verify()`, never `verify_unchecked()`).
The client sends only the 256-byte proof, the root and the nullifier; **the program computes the other
public inputs itself**, so a proof can't be reused for a different purpose:

| Public input | Value | What it gives us |
|---|---|---|
| `root` | must be the group's current root, or one replaced less than 15 minutes ago | "a member of this group" |
| `scope` | `keccak("ptix:scope:v1" ‖ event)` | the **nullifier is the member's ticket for this event**: the same every time, different for every event, so events can't be linked |
| `message` (RSVP) | `keccak("ptix:rsvp:v1")` | an RSVP proof can't be used for anything else |
| `message` (check-in) | `keccak("ptix:checkin:v2" ‖ guest time)` | a fresh proof for every ticket code; an old one expires |
| `message` (perk) | `keccak("ptix:perk:v1" ‖ perk ‖ recipient)` | the relayer can't redirect the payout |

Every ticket action creates a **marker account** at a PDA derived from `[event, kind, nullifier]`. A
second RSVP or a second check-in fails because the account already exists. Anyone can count the markers.

### 1. Join and RSVP

```mermaid
sequenceDiagram
  participant I as Issuer
  participant M as Member's phone
  participant J as join function
  participant R as relay function
  participant P as Solana program
  I->>M: one-time invite link (signed by the issuer)
  M->>M: create a Semaphore identity (the secret never leaves the phone)
  M->>J: invite + identity commitment
  J->>J: check the issuer's signature, one use per invite
  I->>P: add_members: commitments + new group root
  M->>M: proof "I'm a member", scope = this event (about 1 s)
  M->>R: proof, root, nullifier
  R->>P: rsvp (simulated first, relayer pays the fee)
  P->>P: verify the proof, root known, RSVPs open, capacity left
  P-->>M: marker [event, RSVP, nullifier] = your ticket
```

### 2. The door scans the guest

A screenshot proves nothing, so the **door** checks the guest, not the other way round.

```mermaid
sequenceDiagram
  participant G as Guest's phone
  participant D as Door device
  participant R as relay function
  participant P as Solana program
  G->>G: proof "I hold a ticket for this event, now" (message = keccak("ptix:checkin:v2" ‖ time))
  G-->>D: ticket code as a QR (a new one every 15 s)
  D->>D: sign "ptix:door:v2" ‖ event ‖ ticket ‖ time with the door key
  D->>R: guest proof + door signature
  R->>P: [Ed25519 verify, check_in] in one transaction
  P->>P: door key is the event's, signature names this ticket, both times fresh, RSVP exists, proof valid
  P-->>D: ADMITTED / ALREADY USED / NO TICKET / EXPIRED on the door's screen
```

The program reads the Ed25519 instruction through the Instructions sysvar (address pinned, exact layout
only), so it knows *what* the runtime verified. A guest code older than the event window + 60 s is refused.

### 3. The sponsor view: numbers anyone can recount

Every number is read from Solana in the sponsor's browser, nothing from our servers: the counters, a
recount of every marker (4 checks), the group root rebuilt from the stored commitments, and who can still
upgrade the program.

<p align="center"><img src="docs/sponsor.jpg" alt="Sponsor view of the demo event: going, checked in and showed-up numbers, and a recount from the chain with all checks passing" width="80%"></p>

### 4. Sponsors fund a perk with Pollar

```mermaid
sequenceDiagram
  participant S as Sponsor's browser
  participant PL as Pollar
  participant V as Perk vault (USDC)
  participant R as relay function
  participant P as Solana program
  S->>PL: Sign in with Google
  PL-->>S: Solana wallet (embedded, no seed phrase, no SOL)
  S->>PL: Top up with local money (bank transfer or PIX)
  PL-->>S: USDC on Solana (via Pollar's partners and a CCTP bridge)
  S->>S: perk ID = keccak(all settings), perk address = PDA(perk ID)
  S->>PL: sendPayment(USDC, amount × attendees, to the perk)
  PL->>V: USDC transfer, network fee paid by Pollar
  S->>R: perk_create(settings)
  R->>R: vault funded? caps, lock
  R->>P: create_perk (relayer pays the rent, sponsor = Pollar wallet)
  P->>P: ID matches settings, vault = the perk's token account, balance ≥ total
```

### 5. Claim anonymously, spend with x402

```mermaid
sequenceDiagram
  participant A as Attendee's phone
  participant R as relay function
  participant P as Solana program
  participant X as Seller (x402)
  participant F as x402 facilitator
  A->>A: make a fresh wallet W in the browser
  A->>A: proof, message = keccak("ptix:perk:v1" ‖ perk ‖ W), scope = event
  A->>R: proof + W
  R->>P: create W's USDC account, claim_perk
  P->>P: checked in? not claimed yet? proof names W?
  P-->>A: USDC from the vault to W
  A->>X: GET /api/paid/slides
  X-->>A: 402 Payment Required (0.01 USDC)
  A->>X: again, with a USDC transfer signed by W
  X->>F: verify and settle (the facilitator pays the SOL fee)
  X-->>A: the slides
```

### On-chain accounts

```mermaid
erDiagram
  GROUP ||--|| GROUP_INFO : "has a name"
  GROUP ||--o{ EVENT : "has events"
  EVENT ||--o{ MARKER : "one per ticket per action"
  EVENT ||--o{ PERK : "has perks"
  PERK ||--|| VAULT : "owns"
  PERK ||--o{ PERK_CLAIM : "one per ticket"
  GROUP {
    pubkey issuer
    bytes32 current_root
    entry roots "last 16, with replaced-at time"
    bytes32 commitments "up to 1024 members"
  }
  GROUP_INFO {
    seeds pda "group_info, group"
    string name "set by the issuer, 48 bytes max"
  }
  EVENT {
    seeds pda "event, event_id"
    pubkey host
    pubkey group
    u32 capacity
    u32 rsvp_count
    u32 checkin_count
    i64 rsvp_open_close
    pubkey door_key
  }
  MARKER {
    seeds pda "nullifier, event, kind, nullifier"
    u8 kind "RSVP or CHECK-IN"
    bytes32 nullifier
    i64 created_at
  }
  PERK {
    seeds pda "perk, perk_id"
    pubkey sponsor
    pubkey mint "devnet USDC"
    u64 amount
    u32 max_claims
    u32 claims
    i64 expires_at
  }
  VAULT {
    ata owner "the perk PDA"
    u64 balance
  }
  PERK_CLAIM {
    seeds pda "perk_claim, perk, nullifier"
    pubkey recipient
    i64 created_at
  }
```

### What the program refuses

| Attempt | Refused by |
|---|---|
| A second RSVP or check-in with the same ticket | the marker PDA already exists |
| A proof from someone outside the group, or for another event | Groth16 verification with the program's own scope |
| RSVP to a full event, or outside the RSVP window | `EventFull`, `RegistrationClosed` |
| Check-in without an RSVP | the RSVP marker must exist |
| A screenshot of an old ticket code | `GuestCodeExpired` (proof bound to its time) |
| A forged or replayed door scan | the door key, the ticket and the time are all in the signed message |
| A perk claim by someone who didn't check in, twice, or redirected | check-in marker, claim PDA, recipient in the proof |
| A perk record that doesn't match what the sponsor paid for | `InvalidPerkId`, `VaultUnderfunded` |
| Renaming someone else's group | `Unauthorized` (only the group's issuer) |

## Who sees what

| Party | Sees | Never learns |
|---|---|---|
| **Issuer** | who asked to join (their commitment and invite) | which member RSVPs, comes or claims |
| **Relayer** (Supabase) | proofs, plus the IP address and timing of requests | which member sent them |
| **Door** | a ticket code: a proof and the ticket's nullifier | which member of the group it is |
| **Sponsor and anyone reading Solana** | counts, nullifiers, claims, the wallets perks went to | which member is behind a ticket, or that two tickets for two events are the same person |

## Sponsor technology

### Pollar: sponsors fund perks without a crypto wallet (built during the hackathon)

Sponsors are local businesses and brands, not crypto users. With Pollar a sponsor **signs in with Google,
gets a Solana wallet, tops it up with local money and pays in USDC** (digital dollars), with no extension,
no seed phrase and no SOL for fees.

- **Packages:** `@pollar/react` and `@pollar/core` 0.12.0 (the Pollar SDK path).
- **Code:** [`web/components/pollar-funding.tsx`](web/components/pollar-funding.tsx), loaded only when a
  sponsor opens *Fund a perk* (`next/dynamic`).
  - `PollarProvider` with the app's publishable key; `usePollar()` for `login({ provider: "google" })`,
    `openLoginModal()` (other sign-in methods), `createWallet()` and `wallets`
    (`addressForChain(wallets, "SOLANA")`).
  - `sendPayment({ chain: "SOLANA", destination: perkAddress, amount, mint: USDC })` pays
    *amount × attendees* straight into the perk's vault. Pollar creates the vault's token account (the
    owner is a PDA, off the curve) and **pays the network fee from the app's credits**.
  - The page waits until the vault shows the payment, then asks the relayer to write the perk record. If
    that step fails, a retry button writes it again without a second payment.
  - **Top up with local money:** `openRampModal()` opens Pollar's ramp. The sponsor picks a country and
    pays by bank transfer or PIX through Pollar's partners; the USDC lands on Solana (Pollar adds a Circle
    CCTP bridge leg when a provider settles on another chain). After a top-up the page watches the balance.
    **Tested end to end in test mode:** a transfer in Argentine pesos to Pollar's sandbox bank arrived as
    USDC in the sponsor's wallet on Solana devnet.
- **Why the relayer writes the record:** a Pollar wallet sends payments; it doesn't sign arbitrary
  program instructions. That's safe here because the **perk's ID is a hash of all its settings** (event,
  sponsor, mint, amount, number of attendees, expiry, title), and the vault belongs to the perk's address.
  Whoever writes the record can only write exactly what the sponsor paid for, and the program checks the
  vault holds the full amount. Only `claim_perk`, with a valid check-in proof, can move the money out.
  ([`perk.rs`](programs/private_tickets/src/instructions/perk.rs),
  [`relay` → `perk_create`](supabase/functions/relay/index.ts))
- **Setup:** a Pollar app in Test mode (Solana devnet), Solana and embedded wallets enabled, the
  production and preview domains as allowed origins, and `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` in Vercel.
  For top-ups: *Cash in and out* turned on, *Buy* enabled for the routes that end in USDC on Solana
  (Argentina and Colombia bank transfer, Brazil PIX), and the site as the return URL after identity checks.
  The secret key is never used by the app. The content security policy allows only Pollar's API and
  Turnkey's auth proxy, which Pollar's wallets use, plus HTTPS frames for the ramp's identity check.
- **Two ways to pay.** The *With Pollar (Google)* tab needs no crypto wallet. The *With a key in this browser*
  tab is for crypto-native sponsors who pay from their own Solana key; it writes the perk record itself.

### Supabase: relayer and join list

- **Edge Functions:** `join` checks an issuer-signed invite and stores the member's commitment. `relay`
  builds every transaction itself from the submitted fields (`rsvp`, `checkin`, `perk`, `perk_create`) and
  runs cheap checks first (event state, root, markers, door signature, perk vault), then spending caps
  (per event, a daily lamport budget), then a **lock row** (one request in flight per event, action and
  ticket), then **simulates** the transaction (the real on-chain verifier) and only then sends it.
- **Postgres:** `join_requests` (unique per invite and per commitment) and `relay_requests` (locks and
  spending), with **row-level security on**; only the functions (service role) write.
- No IP addresses or identities are logged by our code.

### x402: micropayments

`@x402/core`, `@x402/svm` and `@x402/fetch` 2.32.0 with the public `x402.org` facilitator on Solana devnet.
The seller side ([`web/lib/x402.ts`](web/lib/x402.ts), [`/api/paid/slides`](web/app/api/paid/slides/route.ts))
is a small Next.js adapter adapted from `@x402/next` (Apache-2.0), without its paywall UI. The attendee's
fresh wallet pays 0.01 USDC and never needs SOL.

## Why Solana

- **Verifying a zero-knowledge proof on-chain takes about 100k compute units** (the alt_bn128 syscalls),
  so a whole check-in fits in one ordinary transaction and confirms in seconds, fast enough for a queue at a door.
- **PDAs are a free, public nullifier set**: "one ticket per member per event" is just "this account
  already exists".
- **Ed25519 verification plus the Instructions sysvar** let the program trust the door's signature in the
  same transaction.
- **USDC, Pollar and x402** turn attendance into money moving to people, without asking anyone who they are.

## Honest limits

- **Devnet only.** The program is upgradeable by the deployer key; the sponsor view says so.
- **Not a verified build.** The program carries a security.txt (how to report a problem: [SECURITY.md](SECURITY.md)),
  but nobody has checked that the deployed binary matches this repo; that needs a reproducible Docker build.
- **Anonymity = the group.** In a small group, or right after one person joins, timing can narrow down who
  did what. Tickets are only as honest as the issuer: one commitment per real person is the issuer's job
  (fake members would show up as extra commitments, which anyone can count).
- **The issuer posts the group root.** Anyone can rebuild it from the stored commitments; the sponsor view
  does this with one button.
- **Infrastructure sees metadata.** The relayer and the hosting platforms see IP addresses and the timing
  of requests, though not who you are.
- **One identity per browser.** It lives in `localStorage`; back it up (export) or lose your tickets.
- **A live ticket code is a bearer credential.** It changes every 15 s and expires after about 90 s, and a
  ticket gets in once, but a member could relay a live code to a friend in real time. The door needs internet.
- **Perk claims are public.** A claim links the anonymous ticket (not the person) to the recipient wallet;
  the app makes a fresh one for every claim. Unclaimed USDC stays in the vault (no refund instruction yet).
- **Demo keys.** Issuer and host keys live in the browser and need devnet SOL; production would use real
  wallets or Pollar.
- **Top-ups are test money.** In test mode the ramp pays into Pollar's sandbox bank; real corridors also
  ask the sponsor to pass the provider's identity check.
- **Limits:** 1,024 members per group (tree depth 10); relayer caps per event and per day.

## Built before and during the hackathon

Pre-building was allowed for Solana projects, with at least one feature added during the event.

- **Before kickoff (24–26 Nov):** the program (groups, events, RSVP, check-in, perks), the ZK pipeline,
  the Supabase relayer, the web app and its design, the door that scans guests, the sponsor view, x402
  perks, and groundwork for Pollar (`create_perk` with settings-derived IDs, the relay's `perk_create`).
- **During the hackathon (27–29 Nov):** **Pollar sponsor funding**: Google sign-in, an embedded Solana
  wallet, a top-up with local money through Pollar's ramp, a sponsored USDC payment straight into the
  perk's vault, and the relayer writing the perk record; deployed to devnet together with the groundwork
  above.
- **Also during the hackathon:** **group names** on-chain (`set_group_name` and a `GroupInfo` account
  that only the issuer can write), shown on invites, events and the sponsor view; the **Admit One** name
  and design; this README and the demo video.

The git history shows the timeline.

## Numbers

| | |
|---|---|
| RSVP | ~101k compute units |
| Check-in (Ed25519 + proof) | ~104k CU, 937-byte transaction (limit 1,232) |
| Perk claim (proof + SPL transfer) | ~107k CU |
| Proof in the browser | ~0.5 s on a laptop; 0.99 s (RSVP) and 1.13 s (check-in) on an iPhone SE 2nd gen |
| Tests | 41 program tests on LiteSVM + 12 unit tests (Rust), 27 protocol tests (TypeScript), browser end-to-end runs |

## Run it yourself

Pinned toolchain: Rust 1.99.1 (`rust-toolchain.toml`), Agave 4.4.1, Anchor 1.2.2, Node 24.

```bash
source scripts/env.sh                 # puts solana/anchor on PATH for this shell
npm ci
bash scripts/fetch-artifacts.sh       # Semaphore depth-10 files, SHA-256 checked
anchor build && cargo test -p private_tickets   # program + LiteSVM tests
npm test                              # protocol package
npx tsx scripts/devnet-smoke.ts       # RSVP + check-in + rejections against devnet (needs keys/deployer.json)
cp web/.env.example web/.env.local    # Supabase URL and publishable key, Pollar publishable key
npm run dev -w web
```

| Folder | What's in it |
|---|---|
| [`programs/private_tickets`](programs/private_tickets) | the Anchor program and its LiteSVM tests |
| [`packages/protocol`](packages/protocol) | encodings, PDAs and instruction builders shared by the browser, the relayer and the scripts |
| [`supabase`](supabase) | the `join` and `relay` Edge Functions and the migrations |
| [`web`](web) | the Next.js app (member, issuer, host, door and sponsor pages) |
| [`scripts`](scripts) | devnet smoke tests, fixtures, funding helpers |

The project started as "Private Tickets", so the repository, the program (`private_tickets`) and the first
URL (private-tickets.vercel.app) keep that name.

## How it was built
<!-- Edit this in your own words before submitting. -->
Designed by me (the design document records each decision: the root rule, the ticket model, the door, the
relayer's abuse limits, perks). Most of the code was written with an AI coding assistant (Claude Code) under
my direction; I tested the flows on my own phone and laptop.

## License

[MIT](LICENSE)
