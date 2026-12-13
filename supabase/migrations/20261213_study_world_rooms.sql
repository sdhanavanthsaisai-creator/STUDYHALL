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
