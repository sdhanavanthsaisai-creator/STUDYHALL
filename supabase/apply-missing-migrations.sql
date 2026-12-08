-- Apply the two migrations this project has not run yet.
--
-- 1. Open your Supabase project → SQL Editor → New query.
-- 2. Paste this entire file and press Run.
-- 3. Check the result at https://nexusos-sigma.vercel.app/api/health — it should
--    report "ok": true, with policy_acceptances and support_youpi_contributions
--    no longer listed as missing.
--
-- Every statement is idempotent (create ... if not exists), so running it twice
-- is harmless. Pasting the whole thing a second time is a safe way to recover
-- from a half-applied run.

-- >>> 20260101120300_support_youpi_contributions.sql
-- 20260101120300 — YOUPI PG contribution ledger.
--
-- A second, optional checkout next to Razorpay. YOUPI PG is a self-hosted UPI
-- gateway that settles straight into the operator's bank account, so it has no
-- per-transaction platform fee. Its public payment id is the session identifier
-- and is known the moment a session is created, which makes it the natural
-- primary key here.
--
-- Written only by the /api/support/youpi/* route handlers, which authenticate
-- with the service-role key. RLS is enabled with no policies and the anon and
-- authenticated grants are revoked, exactly like support_contributions: no
-- browser session can read, forge or enumerate a payment record.

create table if not exists public.support_youpi_contributions (
  youpi_payment_id text primary key,
  order_id text not null,
  amount_paise bigint check (amount_paise is null or amount_paise > 0),
  currency text not null default 'INR',
  -- Mirrors the gateway's own lifecycle so the stored row never has to be
  -- interpreted. SUCCESS is the only value that means money arrived.
  status text not null default 'INITIATED' check (status in (
    'INITIATED', 'ACTIVE', 'QUEUED', 'PROCESSING',
    'SUCCESS', 'FAILED', 'EXPIRED', 'CANCELLED'
  )),
  -- 12-digit bank reference the gateway's observers extract from the credit alert.
  utr text,
  failure_reason text,
  payer_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The return page only knows the merchant order id, so this lookup has to be cheap.
create index if not exists support_youpi_contributions_order_idx
  on public.support_youpi_contributions (order_id);

alter table public.support_youpi_contributions enable row level security;
revoke all on table public.support_youpi_contributions from anon, authenticated;

drop trigger if exists support_youpi_contributions_set_updated_at on public.support_youpi_contributions;
create trigger support_youpi_contributions_set_updated_at before update on public.support_youpi_contributions
for each row execute function public.set_updated_at();


-- >>> 20260101120400_policy_acceptances.sql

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
