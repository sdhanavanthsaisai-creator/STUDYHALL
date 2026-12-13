-- Bring a deployed database fully up to date in one paste.
--
-- 1. Open your Supabase project -> SQL Editor -> New query.
-- 2. Paste this entire file and press Run.
-- 3. Check the result at https://nexusos-sigma.vercel.app/api/health -- it should
--    report "ok": true, with support_youpi_contributions, study_rooms and
--    study_room_members no longer listed as missing.
--
-- Contains every migration that production has not run yet:
--   20260101120300 support_youpi_contributions (supporter-hub YouPI ledger)
--   20261213       study world rooms (Game Mode synchronized study worlds)
--
-- Everything is idempotent (create ... if not exists / drop policy if exists),
-- so running it twice is harmless. Pasting the whole thing a second time is a
-- safe way to recover from a half-applied run. policy_acceptances is kept here
-- on purpose so this file stays a complete catch-up even for fresh projects.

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


-- >>> 20261213_study_world_rooms.sql
-- 20261213 — Study-world rooms for the voxel campus (Game Mode).
--
-- Powers privacy-first synchronized study worlds: a host creates a room with a
-- speakable 6-char invite code, friends join by code, and a shared pomodoro
-- runs off one durable row so every client computes the same drift-free
-- countdown from `timer_started_at`. Presence and per-tick events (avatar
-- moves, break reactions) ride Supabase Realtime channels and never touch
-- these tables.
--
-- Privacy boundary: personal tasks, notes, analytics and BYOK provider keys
-- are NOT stored here and must never be added to these tables. The room row
-- carries only a name, invite code, timer coordinates and visibility; the
-- member rows carry only a display name and avatar preset.

-- ─── Rooms ────────────────────────────────────────────────────────────────────

create table if not exists public.study_rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique check (room_code ~ '^[A-Z]{3}-[0-9]{3}$'),
  host_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Study room' check (char_length(name) between 1 and 60),
  timer_phase text not null default 'idle' check (timer_phase in ('focus', 'break', 'idle')),
  timer_duration_sec integer not null default 1500 check (timer_duration_sec between 60 and 21600),
  break_duration_sec integer not null default 300 check (break_duration_sec between 60 and 3600),
  -- Null while idle/paused; when set, every client derives the remaining time
  -- from this timestamp so nothing drifts per-client.
  timer_started_at timestamptz,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists study_rooms_code_idx on public.study_rooms (room_code);
create index if not exists study_rooms_host_idx on public.study_rooms (host_user_id);
-- Public lobby listing: newest first.
create index if not exists study_rooms_public_idx on public.study_rooms (created_at desc) where is_public;

-- ─── Members ──────────────────────────────────────────────────────────────────

create table if not exists public.study_room_members (
  room_id uuid not null references public.study_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default 'Student' check (char_length(display_name) between 1 and 40),
  avatar_preset text not null default 'oak' check (avatar_preset in ('oak', 'stone', 'emerald', 'crystal')),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index if not exists study_room_members_user_idx on public.study_room_members (user_id);

-- ─── Row-level security ───────────────────────────────────────────────────────

alter table public.study_rooms enable row level security;
alter table public.study_room_members enable row level security;

-- Helper used by the policies below: is the caller a member of the room?
create or replace function public.is_study_room_member(room uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.study_room_members m
    where m.room_id = room and m.user_id = (select auth.uid())
  );
$$;

-- Rooms: create for yourself (host is pinned to the caller), read if you are a
-- member or the room is public, and only the host may mutate the shared timer.
drop policy if exists "study_rooms_insert_own" on public.study_rooms;
create policy "study_rooms_insert_own" on public.study_rooms
  for insert to authenticated
  with check ((select auth.uid()) = host_user_id);

drop policy if exists "study_rooms_select_member" on public.study_rooms;
create policy "study_rooms_select_member" on public.study_rooms
  for select to authenticated
  using ((select auth.uid()) = host_user_id or is_study_room_member(id) or is_public);

drop policy if exists "study_rooms_update_host" on public.study_rooms;
create policy "study_rooms_update_host" on public.study_rooms
  for update to authenticated
  using ((select auth.uid()) = host_user_id)
  with check ((select auth.uid()) = host_user_id);

drop policy if exists "study_rooms_delete_host" on public.study_rooms;
create policy "study_rooms_delete_host" on public.study_rooms
  for delete to authenticated
  using ((select auth.uid()) = host_user_id);

-- Members: join rooms yourself, read who is in a room you belong to, and leave
-- (update/delete) only your own membership row. Hosts may prune members of
-- their own rooms.
drop policy if exists "study_room_members_insert_own" on public.study_room_members;
create policy "study_room_members_insert_own" on public.study_room_members
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "study_room_members_select_member" on public.study_room_members;
create policy "study_room_members_select_member" on public.study_room_members
  for select to authenticated
  using ((select auth.uid()) = user_id or is_study_room_member(room_id));

drop policy if exists "study_room_members_update_self" on public.study_room_members;
create policy "study_room_members_update_self" on public.study_room_members
  for update to authenticated
  using ((select auth.uid()) = user_id or exists (
    select 1 from public.study_rooms r
    where r.id = room_id and r.host_user_id = (select auth.uid())
  ))
  with check ((select auth.uid()) = user_id);

drop policy if exists "study_room_members_delete_self" on public.study_room_members;
create policy "study_room_members_delete_self" on public.study_room_members
  for delete to authenticated
  using ((select auth.uid()) = user_id or exists (
    select 1 from public.study_rooms r
    where r.id = room_id and r.host_user_id = (select auth.uid())
  ));

-- ─── Realtime ─────────────────────────────────────────────────────────────────
-- Presence + broadcast channels need no table privileges, but late joiners
-- refetch the room row when they connect; realtime on the room table keeps
-- any open subscription honest without any DB-write spam.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.study_rooms;
    exception
      when duplicate_object then null; -- already a member of the publication
    end;
  end if;
end;
$$;
