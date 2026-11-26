-- The relayer also writes perk records after a sponsor funded the perk's vault (e.g. from a
-- Pollar wallet, which pays but can't sign program instructions). Row: event_pk = the event,
-- nullifier = the perk's address (hex), so one row per perk.
alter table public.relay_requests drop constraint relay_requests_action_check;
alter table public.relay_requests add constraint relay_requests_action_check
  check (action in ('rsvp', 'checkin', 'perk', 'perk_create'));
