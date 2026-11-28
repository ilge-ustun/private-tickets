<p align="center">
  <img src="docs/banner.jpg" alt="Admit One: show up, stay unlisted. Anonymous event tickets on Solana." width="100%">
</p>

<h1 align="center">Admit One</h1>

<p align="center">
  <b>Show up. Stay unlisted.</b><br>
  One anonymous ticket per member per event: a zero-knowledge proof instead of a guest list, checked on Solana.
</p>

<p align="center">
  <a href="https://private-tickets.vercel.app"><b>Live app (devnet)</b></a> ·
  <a href="https://youtu.be/Us0zqrdj4yg"><b>Demo video (2 min)</b></a> ·
  <a href="https://private-tickets.vercel.app/sponsor/CWgXdTAXiVGCcYy6DdC8PW3M1t543KTXHBHr3MQF9r4M">Demo event</a> ·
  <a href="https://explorer.solana.com/address/8NTpuydV31kcWpyJLej6GbGbSbvfekEyUtjb7ievEtw5?cluster=devnet">Program on Explorer</a>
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
  <img src="docs/door.gif" width="720" alt="The door, a volunteer's phone, scans a guest's ticket: admitted. Then a friend shows a copy of the same ticket: already used.">
  <br>
  <sub>The door (a volunteer's phone) scans a member's ticket: <b>admitted</b>. A friend's copy of the same ticket: <b>already used</b>. Nobody learns who came.</sub>
</p>

Built for the [Dev3pack Global Hackathon](https://hack.dev3pack.xyz) (27–29 Nov 2026). Tracks: **Best App
Overall on Solana**, **Best Solana app powered by Pollar**, **Best Solana app using Supabase**.

<details open>
<summary><b>Contents</b></summary>

- [The problem](#the-problem)
- [The idea: a zero-knowledge proof](#the-idea-a-zero-knowledge-proof)
- [Demo video](#demo-video)
- [Who does what](#who-does-what)
  - [Member](#member) · [Issuer](#issuer) · [Host and door](#host-and-door) · [Sponsor](#sponsor)
- [How the data moves](#how-the-data-moves)
  - [The big picture](#the-big-picture) · [Join and RSVP](#join-and-rsvp) · [At the door](#at-the-door) · [Sponsors fund a perk with Pollar](#sponsors-fund-a-perk-with-pollar) · [Claim and spend with x402](#claim-and-spend-with-x402)
- [Privacy: what each party sees](#privacy)
- [Under the hood](#under-the-hood)
  - [The zero-knowledge proof, exactly](#the-zero-knowledge-proof-exactly) · [On-chain accounts](#on-chain-accounts) · [What the program refuses](#what-the-program-refuses)
- [Sponsor technology](#sponsor-technology): [Pollar](#pollar-sponsors-fund-perks-without-a-crypto-wallet-built-during-the-hackathon) · [Supabase](#supabase-relayer-and-join-list) · [x402](#x402-micropayments)
- [Try it](#try-it) · [Why Solana](#why-solana) · [Honest limits](#honest-limits) · [Costs and the path to mainnet](#costs-and-the-path-to-mainnet)
- [Built before and during the hackathon](#built-before-and-during-the-hackathon) · [Numbers](#numbers) · [Run it yourself](#run-it-yourself)

</details>

<a name="the-problem"></a>
<details open>
<summary><h2>The problem</h2></summary>

<img src="docs/problem.jpg" alt="An event app's guest list for a support group meetup: every name visible to the host, sponsors and other guests." width="100%">

Event apps show the host, and often everyone else, who signed up and who came. For a support group, an
LGBTQ+ meetup, a political or religious circle, or a student society in a country where joining is risky,
**that list is the danger**. Yet these communities still need what every event needs:

- **one ticket per member**, so nobody brings ten friends on one invite;
- **a door that can't be fooled**, so a screenshot or a forwarded code gets nobody in;
- **numbers sponsors can trust**, because sponsors pay for the room, the pizza and the perks.

Today you pick two: privacy, or tickets and numbers you can trust. **Admit One gives you all three.**

</details>

<a name="the-idea-a-zero-knowledge-proof"></a>
<details open>
<summary><h2>The idea: a zero-knowledge proof</h2></summary>

<img src="docs/zk.jpg" alt="The group's 36 members, the phone proving 'I'm a member' and 'this is my only ticket' without saying which member, and Solana verifying the proof." width="100%">

A member's phone proves two things at once, in about a second: **"I'm one of this group's members"** and
**"this is my only ticket for this event"**, without ever saying *which* member. Solana verifies the proof
on-chain and records the ticket. Nobody, not even the organizer, can tell which member it belongs to,
and nobody has to trust us: anyone can recount the tickets from the chain.

**No attendee ever needs a wallet, SOL or a crypto app.** A relayer submits every proof and pays every fee.
It can refuse to send, but it can't forge or change a proof: the program checks it.

</details>

<a name="demo-video"></a>
<details open>
<summary><h2>Demo video</h2></summary>

<p align="center">
  <a href="https://youtu.be/Us0zqrdj4yg"><img src="docs/video-thumb.jpg" width="720" alt="Watch the 2-minute demo on YouTube"></a>
  <br><sub>2 minutes, recorded on the live devnet app. <a href="https://youtu.be/Us0zqrdj4yg">Watch on YouTube</a>.</sub>
</p>

</details>

<a name="who-does-what"></a>
<details open>
<summary><h2>Who does what</h2></summary>

<img src="docs/overview.jpg" alt="How Admit One works: the issuer admits members; the member RSVPs with a zero-knowledge proof and shows a ticket QR; the door checks it in once; Solana counts tickets without names; the sponsor sees the numbers and funds a USDC perk that members claim anonymously." width="100%">

Each role has a color, in the picture above, in the app's screenshots and in the video:

| | Role | What they do | What stays private |
|---|---|---|---|
| 🟠 | **[Member](#member)** | Joins with an invite, RSVPs with one tap, shows a ticket code at the door, claims perks | Their name, their wallet, which member they are |
| 🔵 | **[Issuer](#issuer)** | Runs the named group: sends one-time invites, admits members | Sees who asked to join, never what members do afterwards |
| ⚪ | **[Host and door](#host-and-door)** | Creates events; a volunteer's phone scans tickets at the door | Sees a valid ticket, never whose |
| 🟢 | **[Sponsor](#sponsor)** | Recounts attendance from Solana, funds a USDC perk with a Google login (Pollar) or their own key | Sees numbers, never names |

### Member

<table>
<tr>
<td width="50%"><img src="docs/role-rsvp.jpg" alt="The member's phone after RSVP: an anonymous ticket and a callout: zero-knowledge proof made on this phone, holder anonymous, verified by Solana."></td>
<td width="50%"><img src="docs/role-claim.jpg" alt="The member's phone after the event: the perk claimed and the event slides bought with x402."></td>
</tr>
<tr>
<td><sub><b>RSVP:</b> a zero-knowledge proof made on the phone, an anonymous ticket.</sub></td>
<td><sub><b>After the door:</b> the sponsor's perk, claimed anonymously and spent with x402.</sub></td>
</tr>
</table>

1. **Opens a one-time invite** from the group's issuer and taps *Create identity*: a secret that never leaves
   the phone. Only a public fingerprint (a *commitment*) goes to the issuer, and it's different for every group.
2. **RSVPs with one tap.** The phone proves *"I'm a member, and this is my only ticket"* in about a second.
   No wallet, no SOL, no app to install.
3. **Shows the ticket code at the door.** It changes every 15 seconds, so a screenshot expires.
4. **Claims a sponsor's perk** to a fresh wallet in the browser and spends it right away with x402
   micropayments.

Two events can't be linked: each event gets a different ticket number (nullifier) for the same member.
Two groups can't be linked either: one backed-up secret gives the member an unrelated commitment in each
group, so nobody can match two groups' member lists (which are public on-chain) to find the same person.

### Issuer

<img src="docs/role-join.jpg" alt="The issuer's laptop with the named group Dev3pack Demo Community and a one-time invite QR, and a new member's phone joining." width="100%">

<sub>🔵 The issuer's laptop sends a one-time invite; 🟠 a new member's phone joins the named group.</sub>

1. **Creates a named group.** The name lives on Solana, and only the issuer can change it.
2. **Sends one-time invite links** (a link or a QR), signed with the issuer's key.
3. **Admits members**: their commitments go on-chain and the group gets a new Merkle root.
4. **Removes a member** if needed; their old proofs stop working 15 minutes later.

### Host and door

<table>
<tr>
<td width="40%"><img src="docs/role-host.jpg" alt="The host page: a new event for the group Dev3pack Demo Community and the host's events."></td>
<td width="60%"><img src="docs/role-door-admitted.jpg" alt="The door phone shows ADMITTED; the guest's phone shows YOU'RE IN."><br><img src="docs/role-door-copy.jpg" alt="The door phone shows ALREADY USED for a friend's copy of the same ticket."></td>
</tr>
</table>

1. **The host creates an event** for a group: title, capacity, RSVP window.
2. **Any phone becomes the door.** It makes a door key and registers it for the event.
3. **A volunteer scans each guest's ticket** with the phone's camera. One Solana transaction checks the
   guest's proof and the door's signature: **ADMITTED**, and the guest's phone switches to *You're in*.
4. **The same ticket again**, a friend's copy or an old screenshot: **ALREADY USED** or **EXPIRED**.

### Sponsor

<img src="docs/role-sponsor.jpg" alt="The sponsor view: going, checked in and showed-up counts, a recount from the chain with all checks passing." width="100%">

<table>
<tr>
<td width="50%"><img src="docs/pollar-topup.jpg" alt="Pollar's Buy crypto window: Argentina, USDC on Solana."></td>
<td width="50%"><img src="docs/pollar-funded.jpg" alt="Perk funded with 0.50 USDC via Pollar."></td>
</tr>
<tr>
<td><sub><b>Top up with local money</b> through Pollar's ramp (here a sandbox bank transfer in pesos).</sub></td>
<td><sub><b>Perk funded:</b> USDC straight into the perk's vault, fees covered by Pollar.</sub></td>
</tr>
</table>

1. **Opens the sponsor view.** Every number is read from Solana in the sponsor's own browser: the counters,
   a recount of every ticket (4 checks), and the group root rebuilt from its members.
2. **Signs in with Google** through Pollar and gets a Solana wallet: no crypto wallet needed. Crypto-native
   sponsors can pay from their own Solana key instead.
3. **Tops up with local money**, a bank transfer or PIX through Pollar's partners, which arrives as USDC on
   Solana.
4. **Funds a USDC perk** for everyone who came. The relayer writes it on-chain; only people who checked in
   can claim it, once each, anonymously.

</details>

<a name="how-the-data-moves"></a>
<details open>
<summary><h2>How the data moves</h2></summary>

### The big picture

The numbers follow one member through one event.

```mermaid
flowchart LR
  subgraph PHONE["🟠 Member's phone"]
    ID["Secret identity<br/>(never leaves)"]
    PR["Zero-knowledge prover"]
  end
  subgraph ORG["🔵 Issuer · ⚪ Door"]
    IS["Issuer's laptop"]
    DO["Door phone<br/>(camera + door key)"]
  end
  subgraph SB["Supabase"]
    J["join function"]
    R["relay function<br/>(pays the fees)"]
  end
  subgraph SOL["Solana program"]
    G["Group<br/>members · root · name"]
    M["Tickets<br/>RSVP and check-in markers"]
    K["Perk vaults<br/>(USDC)"]
  end
  SP["🟢 Sponsor<br/>(browser + Pollar)"]
  X["x402 seller<br/>(event slides)"]
  ID -- "1 · commitment" --> J
  J -- "join request" --> IS
  IS -- "2 · admit: new root" --> G
  PR -- "3 · RSVP proof" --> R
  PR -. "4 · ticket QR" .-> DO
  DO -- "5 · guest proof + door signature" --> R
  R -- "transactions" --> M
  SP -- "6 · reads and recounts" --> M
  SP -- "7 · USDC via Pollar" --> K
  R -- "8 · claim with a proof" --> K
  K -. "9 · USDC to a fresh wallet, spent" .-> X
```

### Join and RSVP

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

### At the door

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

### Sponsors fund a perk with Pollar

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

### Claim and spend with x402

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

</details>

<a name="privacy"></a>
<details open>
<summary><h2>Privacy: what each party sees</h2></summary>

| Party | Sees | Never learns |
|---|---|---|
| **Issuer** | who asked to join (their commitment and invite) | which member RSVPs, comes or claims |
| **Relayer** (Supabase) | proofs, plus the IP address and timing of requests | which member sent them |
| **Door** | a ticket code: a proof and the ticket's nullifier | which member of the group it is |
| **Sponsor and anyone reading Solana** | counts, nullifiers, claims, the wallets perks went to, each group's commitments | which member is behind a ticket, that two tickets for two events are the same person, or that two groups share a member |

</details>

<a name="under-the-hood"></a>
<details open>
<summary><h2>Under the hood</h2></summary>

### The zero-knowledge proof, exactly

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

</details>

<a name="sponsor-technology"></a>
<details open>
<summary><h2>Sponsor technology</h2></summary>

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

</details>

<a name="try-it"></a>
<details open>
<summary><h2>Try it</h2></summary>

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

</details>

<a name="why-solana"></a>
<details open>
<summary><h2>Why Solana</h2></summary>

- **Verifying a zero-knowledge proof on-chain takes about 100k compute units** (the alt_bn128 syscalls),
  so a whole check-in fits in one ordinary transaction and confirms in seconds, fast enough for a queue at a door.
- **PDAs are a free, public nullifier set**: "one ticket per member per event" is just "this account
  already exists".
- **Ed25519 verification plus the Instructions sysvar** let the program trust the door's signature in the
  same transaction.
- **USDC, Pollar and x402** turn attendance into money moving to people, without asking anyone who they are.

</details>

<a name="honest-limits"></a>
<details open>
<summary><h2>Honest limits</h2></summary>

- **Devnet only.** The program is upgradeable by the deployer key; the sponsor view says so.
- **Not a verified build.** The program carries a security.txt (how to report a problem: [SECURITY.md](SECURITY.md)),
  but nobody has checked that the deployed binary matches this repo; that needs a reproducible Docker build.
- **Anonymity = the group.** In a small group, or right after one person joins, timing can narrow down who
  did what.
- **Numbers are only as honest as the issuer.** The proofs stop *members* from cheating, not the
  organizer. The issuer decides who is a member (one commitment per real person is their job) and posts the
  group's root itself: the program stores it but doesn't recompute it from the commitments. So an issuer who
  also runs the door could add made-up members, or post a root that doesn't match the list, check those
  tickets in, and then restore the honest list. The sponsor view's *rebuild the root* check covers only the
  current root, so it would still pass. Every change is in the group's public transaction history, but the
  app doesn't replay it yet. Fixes for mainnet are [below](#costs-and-the-path-to-mainnet).
- **Anyone can create an event for any group.** The program doesn't ask the issuer, so a stranger could
  post a fake event that names a real group. Members should only trust event links from their organizer.
- **The relayer's daily budget is shared.** Its caps are per event and per day, and an event's cap is the
  capacity its host chose. Someone with their own large group could spend a whole day's budget and pause
  every event until midnight UTC.
- **Infrastructure sees metadata.** The relayer and the hosting platforms see IP addresses and the timing
  of requests, though not who you are.
- **One secret per browser.** It lives in `localStorage`; back it up or lose your tickets. Members who
  joined a group before per-group identities (28 Nov) keep their first commitment in that group, so their
  tickets still work; every group they join from now on gets its own.
- **A live ticket code is a bearer credential.** It changes every 15 s and expires after about 90 s, and a
  ticket gets in once, but a member could relay a live code to a friend in real time. The door needs internet.
- **Perk claims are public.** A claim links the anonymous ticket (not the person) to the recipient wallet;
  the app makes a fresh one for every claim. Unclaimed USDC stays in the vault (no refund instruction yet).
- **Demo keys.** Issuer and host keys live in the browser and need devnet SOL; production would use real
  wallets or Pollar.
- **Top-ups are test money.** In test mode the ramp pays into Pollar's sandbox bank; real corridors also
  ask the sponsor to pass the provider's identity check.
- **Limits:** 1,024 members per group (tree depth 10); relayer caps per event and per day.

</details>

<a name="costs-and-the-path-to-mainnet"></a>
<details open>
<summary><h2>Costs and the path to mainnet</h2></summary>

On devnet the relayer pays every attendee's costs. Most of it is rent for accounts that stay on-chain,
because a used ticket number has to stay recorded for good:

| Per attendee, paid by the relayer | Account | SOL |
|---|---|---|
| RSVP | ticket marker (81 bytes) | 0.00145 |
| Check-in | check-in marker (81 bytes) | 0.00145 |
| Perk claim | claim record (112 bytes) + the recipient's USDC account | 0.00167 + 0.00204 |
| Fees | 3 transactions | ~0.00002 |
| **Total** | | **~0.0066** |

The organizers pay once: about 0.235 SOL for a group of up to 1,024 members (the issuer), about 0.003 SOL
per event (the host), and the perk's accounts (the sponsor). For a small perk, the recipient's token account
can cost more than the perk itself.

What changes for mainnet:

- **Cheaper tickets:** keep ticket markers and claim records as compressed accounts (ZK Compression),
  which keep the same "each ticket number only once" rule at a fraction of the rent.
- **Who pays:** each host or sponsor prepays a fee pool for their event, and the relayer spends only from
  that pool, with a budget per group instead of one shared daily budget.
- **Numbers sponsors don't have to take on trust:** compute the group's root on-chain (Solana's Poseidon
  syscall), store each ticket's root in its marker, let only hosts the issuer approved create events, and
  keep the issuer and the door in different hands.
- **Money:** return unclaimed perk funds to the sponsor after the perk expires.
- **Trust in the binary:** a verified, reproducible build, and an upgrade authority held by a multisig.

</details>

<a name="built-before-and-during-the-hackathon"></a>
<details open>
<summary><h2>Built before and during the hackathon</h2></summary>

Pre-building was allowed for Solana projects, with at least one feature added during the event.

- **Before kickoff (24–26 Nov), in the last days of the Solana Rust Bootcamp** that led up to the
  hackathon: the program (groups, events, RSVP, check-in, perks), the ZK pipeline,
  the Supabase relayer, the web app and its design, the door that scans guests, the sponsor view, x402
  perks, and groundwork for Pollar (`create_perk` with settings-derived IDs, the relay's `perk_create`).
- **During the hackathon (27–29 Nov):** **Pollar sponsor funding**: Google sign-in, an embedded Solana
  wallet, a top-up with local money through Pollar's ramp, a sponsored USDC payment straight into the
  perk's vault, and the relayer writing the perk record; deployed to devnet together with the groundwork
  above.
- **Also during the hackathon:** **group names** on-chain (`set_group_name` and a `GroupInfo` account
  that only the issuer can write), shown on invites, events and the sponsor view; the **Admit One** name
  and design; this README and the demo video.
- **After an outside review (28 Nov):** **per-group identities**, so the same member has unrelated
  commitments in different groups; the new honest limits and the costs section above.

The git history shows the timeline.

</details>

<a name="numbers"></a>
<details open>
<summary><h2>Numbers</h2></summary>

| | |
|---|---|
| RSVP | ~101k compute units |
| Check-in (Ed25519 + proof) | ~104k CU, 937-byte transaction (limit 1,232) |
| Perk claim (proof + SPL transfer) | ~107k CU |
| Proof in the browser | ~0.5 s on a laptop; 0.99 s (RSVP) and 1.13 s (check-in) on an iPhone SE 2nd gen |
| Tests | 41 program tests on LiteSVM + 12 unit tests (Rust), 31 protocol tests (TypeScript), browser end-to-end runs |

</details>

<a name="run-it-yourself"></a>
<details open>
<summary><h2>Run it yourself</h2></summary>

<details>
<summary>Toolchain, commands and the repository map</summary>

Pinned toolchain: Rust 1.99.1 (`rust-toolchain.toml`), Agave 4.4.1, Anchor 1.2.2, Node 24 with npm 11 (older npm rejects the lockfile).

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

</details>

</details>

<a name="how-it-was-built"></a>
<details open>
<summary><h2>How it was built</h2></summary>

Designed by me (the design document records each decision: the root rule, the ticket model, the door, the
relayer's abuse limits, perks). Most of the code was written with an AI coding assistant (Claude Code) under
my direction; I tested the flows on my own phone and laptop.

</details>

<a name="license"></a>
<details open>
<summary><h2>License</h2></summary>

[MIT](LICENSE)

</details>
