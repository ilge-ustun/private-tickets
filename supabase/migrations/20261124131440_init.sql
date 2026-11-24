-- Private Tickets: off-chain helper tables. No names, emails or IP addresses are stored.
-- The chain holds the rules and the counts; these tables only help the issuer and the relayer.

-- An attendee asks to join a group: their Semaphore identity commitment (a public value that
-- also goes on-chain) plus a one-time invite nonce signed by the issuer. Whether a request was
-- admitted is read from the on-chain Group, so there is no status column to keep in sync.
create table public.join_requests (
  id bigint generated always as identity primary key,
  group_pk text not null,
  commitment text not null check (commitment ~ '^[0-9a-f]{64}$'),
  invite_nonce text not null check (invite_nonce ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now(),
  unique (group_pk, invite_nonce),
  unique (group_pk, commitment)
);

-- Relayer bookkeeping (decision #8): one row per (event, action, nullifier) acts as the
-- in-flight lock and records the outcome. Nullifiers are already public on-chain.
create table public.relay_requests (
  event_pk text not null,
  action text not null check (action in ('rsvp', 'checkin', 'perk')),
  nullifier text not null check (nullifier ~ '^[0-9a-f]{64}$'),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  sig text,
  error text,
  lamports bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (event_pk, action, nullifier)
);
create index relay_requests_created_at on public.relay_requests (created_at);

alter table public.join_requests enable row level security;
alter table public.relay_requests enable row level security;

-- Anyone may read join requests (commitments are public anyway); the issuer page lists them.
-- Writes go only through Edge Functions, which use the server-side secret key.
create policy "join requests are public to read"
  on public.join_requests for select
  to anon, authenticated
  using (true);
-- relay_requests: no policies, so only the Edge Functions (secret key) can read or write.
