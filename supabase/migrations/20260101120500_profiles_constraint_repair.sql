-- 20260101120500 — Restore the profiles invariants that 20260101120000 skipped.
--
-- 20260101120000 opens with `create table if not exists public.profiles (…)`,
-- which declares the full_name default and five CHECK constraints inline. On a
-- database where public.profiles already existed, that single statement was a
-- no-op, so those pieces of the definition were never created — while every
-- separate statement around it (functions, triggers, RLS, grants, policies) did
-- land. Re-running 20260101120000 cannot fix that: it is the same no-op.
--
-- This migration adds only what production is missing, per the read-only audit:
--   * profiles.full_name default ''      (nullability is already NOT NULL; untouched)
--   * five CHECK constraints             (added NOT VALID, then validated below)
--
-- The other five profiles defaults already match production and are deliberately
-- left alone. No row is read, written or deleted, and nothing outside
-- public.profiles is referenced, so unrelated tables such as the hand-made
-- registrations and workshops are unaffected. Re-running this file is a no-op.
--
-- Statement shape follows 20260101120000 exactly, so a fresh project that runs
-- every migration ends with the same schema either way.

-- Fail fast instead of queueing behind a long transaction on public.profiles.
-- SET LOCAL is scoped to the transaction; `supabase db push` wraps each migration
-- file in one, so this applies for the whole file. In an editor that runs
-- statements individually it is skipped with a warning instead of erroring.
set local lock_timeout = '5s';

-- The only default production is missing. SET DEFAULT rewrites the catalog for
-- future inserts only; it does not touch existing rows or the NOT NULL flag.
alter table public.profiles alter column full_name set default '';

-- Add each missing CHECK by name, guarded so the file is idempotent. The guard
-- also matches an equivalent rule already present under a generated name
-- (profiles_semester_check etc.), so a future replay never stacks duplicates.
-- NOT VALID makes the addition metadata-only — new and updated rows are checked
-- immediately, existing rows are checked by the validation pass below.
do $$
declare
  spec record;
begin
  for spec in
    select * from (values
      ('profiles_semester_range', 'semester',
        'semester between 1 and 8',
        'semester'),

      ('profiles_daily_target_hours_range', 'daily_target_hours',
        'daily_target_hours between 0 and 24',
        'daily_target_hours'),

      ('profiles_weekly_coding_target_hours_range', 'weekly_coding_target_hours',
        'weekly_coding_target_hours between 0 and 168',
        'weekly_coding_target_hours'),

      ('profiles_theme_preference_allowed', 'theme_preference',
        $expr$theme_preference in ('dark', 'light', 'oled', 'cyberpunk')$expr$,
        'theme_preference'),

      ('profiles_onboarding_is_object', 'onboarding',
        $expr$jsonb_typeof(onboarding) = 'object'$expr$,
        'onboarding')
    ) as t(conname, column_name, expression, token)
  loop
    if not exists (
      select 1
        from pg_constraint c
       where c.conrelid = 'public.profiles'::regclass
         and c.contype = 'c'
         and (
           c.conname = spec.conname
           or pg_get_constraintdef(c.oid) ilike '%' || spec.token || '%'
         )
    ) then
      execute format(
        'alter table public.profiles add constraint %I check (%s) not valid',
        spec.conname,
        spec.expression
      );
    end if;
  end loop;
end
$$;

-- Validate what is present. All six audited violation counts are zero, so these
-- succeed outright and every constraint finishes validated. If a legacy row ever
-- does violate one, the constraint stays NOT VALID and the run reports a warning
-- instead of failing the deploy.
do $$
declare
  constraint_name text;
begin
  foreach constraint_name in array array[
    'profiles_semester_range',
    'profiles_daily_target_hours_range',
    'profiles_weekly_coding_target_hours_range',
    'profiles_theme_preference_allowed',
    'profiles_onboarding_is_object'
  ] loop
    begin
      execute format(
        'alter table public.profiles validate constraint %I',
        constraint_name
      );
    exception
      when undefined_object then
        raise notice 'constraint % is absent; nothing to validate', constraint_name;
      when check_violation then
        raise warning 'constraint % stays NOT VALID: existing rows violate it',
          constraint_name;
    end;
  end loop;
end
$$;
