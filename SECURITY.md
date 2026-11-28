# Security

Admit One is a hackathon project. It runs **on Solana devnet only**; no real funds are at risk.

## Reporting a vulnerability

Please report privately through GitHub:
[Report a vulnerability](https://github.com/ilge-ustun/private-tickets/security/advisories/new).
Don't open a public issue for security problems.

Helpful to include: what you found, how to reproduce it (transaction signatures on devnet are great), and
what an attacker could gain: a ticket without being a member, a second ticket for the same member,
getting past the door without a valid ticket, linking a ticket to a member, or moving a perk's USDC.

## Scope

- The Solana program `8NTpuydV31kcWpyJLej6GbGbSbvfekEyUtjb7ievEtw5` (devnet), in `programs/private_tickets`
- The Supabase Edge Functions `join` and `relay`, in `supabase/functions`
- The web app, in `web`

The known limits (devnet, an upgradeable program, metadata seen by the relayer and hosting, anonymity
equal to the group's size) are listed under "Honest limits" in the [README](README.md#honest-limits).

The program embeds this contact in its binary (security.txt), so Solana Explorer shows it.
