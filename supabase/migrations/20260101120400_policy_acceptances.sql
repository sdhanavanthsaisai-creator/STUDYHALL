-- 20260101120400 — Tamper-proof policy acceptance ledger.
--
-- The revision of the legal notices an account accepted used to live only in
-- auth.users.user_metadata, which the account holder can rewrite from the
-- browser (`supabase.auth.updateUser({ data })`). That made it a cache, not a
-- record: setting the version to today's date skipped the re-acceptance prompt.
--
-- This table is written only by /api/account/policy-acceptance, which
-- authenticates the caller's session with the anon key and writes the row with
-- the service-role key. RLS is enabled with no policies and the anon and
-- authenticated grants are revoked, exactly like support_contributions: no
-- browser session can insert, alter or delete an acceptance. The app reads the
-- latest row through /api/account/bootstrap, which is also service-role.
--
-- One row per account per revision. The unique key makes a repeated acceptance
-- (double click, retry, second tab) a no-op instead of a duplicate.

create table if not exists public.policy_acceptances (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  -- The `LEGAL_UPDATED` string the account accepted, e.g. '2 December 2026'.
  policy_version text not null check (char_length(policy_version) between 1 and 60),
  -- Server clock, never the client's: the API does not accept a timestamp.
  accepted_at timestamptz not null default now(),
  unique (user_id, policy_version)
);

-- The bootstrap call asks for this account's newest acceptance on every sign-in.
create index if not exists policy_acceptances_user_idx
  on public.policy_acceptances (user_id, accepted_at desc);

alter table public.policy_acceptances enable row level security;
revoke all on table public.policy_acceptances from anon, authenticated;
