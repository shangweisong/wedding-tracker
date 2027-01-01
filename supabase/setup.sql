-- setup.sql: the whole database for a new project, in one script.
--
-- Paste all of it into the Supabase SQL Editor and run it once.
-- Email automation is separate and optional: migrations/0007_email_automation.sql.
--
-- Generated from supabase/migrations by `npm run setup-sql`. Don't edit it here.

-- ═══ migrations/0001_core.sql ═══

-- 0001_core.sql — guests, submissions, receipts bucket, role config
--
-- Consolidated from: 0001_init, 0002_draw_and_submissions,
--                    0010_role_enforcement (§1 app_config + §2 is_helper only),
--                    0012_dday_helper_features (§1 reusable lucky-draw pool)
--
-- The headline security property: data access is granted ONLY to the
-- `authenticated` role. The anonymous role (`anon`) has no policy, so the
-- public anon key alone cannot read, insert, update, or delete any guest data.
-- Helpers must sign in (see README) before the app can touch the database.
--
-- Role-aware RLS policies for the tables created here live in
-- 0005_roles_security.sql — this file only creates the tables and enables RLS.
-- `app_config` + `is_helper()` are defined up front (rather than with the role
-- policies) because later migrations (wedding-photos storage policies in 0003,
-- vendor/budget policies in 0006) reference `is_helper()` in their own files.

-- ── 1. `guests` TABLE ─────────────────────────────────────────────────────────

create table if not exists public.guests (
  id            uuid primary key default gen_random_uuid(),
  name          text    not null check (char_length(name) between 1 and 120),
  table_number  text    not null default '1' check (char_length(table_number) <= 20),
  checked_in    boolean not null default false,
  checked_in_at timestamptz,
  angbao_given  boolean not null default false,
  angbao_amount numeric not null default 0 check (angbao_amount >= 0 and angbao_amount <= 10000000),
  notes         text    default '' check (char_length(coalesce(notes, '')) <= 500),
  is_vip        boolean not null default false,
  party         text    not null default '' check (party in ('', 'bride', 'groom')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Keep updated_at fresh on every change (audit trail).
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists guests_set_updated_at on public.guests;
create trigger guests_set_updated_at
  before update on public.guests
  for each row execute function public.set_updated_at();

alter table public.guests enable row level security;
-- Policies: 0005_roles_security.sql.

-- ── 2. Lucky-draw number on guests ────────────────────────────────────────────
-- A unique, stable raffle number minted when a guest's ang-bao is confirmed.
alter table public.guests
  add column if not exists draw_number int unique;

-- Reusable pool allocation (#150, from 0012): draw numbers used to be
-- assign-once off a sequence — unmarking an angbao kept the number forever, so
-- an accidental "Received" permanently consumed a raffle ticket. Now:
--   * assign_draw_number hands out the LOWEST free positive integer (numbers
--     stay dense 1..N, matching physical ticket stubs) — still only while the
--     guest's draw_number is null;
--   * release_draw_number returns a guest's number to the pool (called when the
--     angbao is unmarked); a re-mark simply mints again and may legitimately
--     receive the same number back.
--
-- The advisory lock serialises concurrent mints so two helpers confirming at
-- the same instant can't compute the same "lowest free" value; the unique
-- constraint on guests.draw_number above remains as a backstop.
-- SECURITY DEFINER so the update works regardless of the caller's grants
-- (helpers have no direct UPDATE on guests since #92).
drop function if exists public.assign_draw_number(uuid);
create function public.assign_draw_number(p_guest_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtext('assign_draw_number'));
  update public.guests
    set draw_number = (
      select min(s.n)
      from generate_series(
        1,
        (select count(*) from public.guests where draw_number is not null) + 1
      ) as s(n)
      where not exists (
        select 1 from public.guests g where g.draw_number = s.n
      )
    )
    where id = p_guest_id and draw_number is null;
  select draw_number into n from public.guests where id = p_guest_id;
  return n;
end;
$$;

revoke all on function public.assign_draw_number(uuid) from public;
grant execute on function public.assign_draw_number(uuid) to authenticated;

comment on function public.assign_draw_number(uuid) is
  'Intentionally helper-callable: mints the lowest free lucky-draw number during D-Day check-in (0012). Writes no financial data. Do not add an is_helper() gate.';

-- Narrow security-definer write in the set_guest_checkin mould (0005): touches
-- only draw_number, parameterised id, granted to both signed-in roles.
drop function if exists public.release_draw_number(uuid);
create function public.release_draw_number(p_guest_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.guests set draw_number = null where id = p_guest_id;
$$;

revoke all on function public.release_draw_number(uuid) from public;
grant execute on function public.release_draw_number(uuid) to authenticated;

comment on function public.release_draw_number(uuid) is
  'Returns a guest''s lucky-draw number to the reusable pool when their angbao is unmarked (#150). Writes no financial data.';

-- One-time backfill: clear the stale numbers the assign-once era left behind
-- (guests unmarked while keeping their number). Idempotent: re-running matches
-- nothing new.
update public.guests
  set draw_number = null
  where angbao_given = false and draw_number is not null;

-- Retired by the pool rewrite (#150) — allocation no longer uses a sequence.
-- Kept as a drop (not just removed) because already-deployed DBs still carry it.
drop sequence if exists public.draw_number_seq;

-- ── 3. Guest-upload queue ─────────────────────────────────────────────────────
-- A guest drops a *pending* ang-bao submission (name + claimed amount + uploaded
-- receipt) for a helper to review — guests can never read, list, or approve
-- submissions or receipts.
create table if not exists public.submissions (
  id               uuid primary key default gen_random_uuid(),
  guest_name       text    not null check (char_length(guest_name) between 1 and 120),
  claimed_amount   numeric not null default 0 check (claimed_amount >= 0 and claimed_amount <= 10000000),
  receipt_path     text    not null check (char_length(receipt_path) between 1 and 400),
  status           text    not null default 'pending' check (status in ('pending','approved','rejected')),
  matched_guest_id uuid    references public.guests(id) on delete set null,
  created_at       timestamptz not null default now()
);

alter table public.submissions enable row level security;
-- Policies: 0005_roles_security.sql.

-- ── 4. Private receipts bucket ────────────────────────────────────────────────
-- Receipts contain bank details, so the bucket is PRIVATE: guests can upload but
-- never browse, and helpers view each receipt through a short-lived signed URL.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipts', 'receipts', false, 5242880,
  array['image/png','image/jpeg','image/webp','image/heic','image/heif','application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
-- Policies: 0005_roles_security.sql.

-- ── 5. Locked-down role config table ──────────────────────────────────────────
-- RLS on with NO policy → anon and authenticated are denied entirely. Only the
-- table owner (SQL editor) and `service_role` (which bypass RLS) can write. This
-- is deliberately NOT the anon-writable `weddings` table, so a helper cannot
-- re-designate who the helper is and escalate.
create table if not exists public.app_config (
  key   text primary key,
  value text not null default ''
);

alter table public.app_config enable row level security;
-- (No `create policy` → default-deny for every non-owner role.)

-- Seed defaults idempotently. Deployments override with a service-role UPDATE to
-- their real addresses (keep in sync with VITE_HELPER_EMAIL / VITE_COUPLE_EMAIL):
--   update public.app_config set value = lower('team@example.com')  where key = 'helper_email';
--   update public.app_config set value = lower('bride@example.com') where key = 'couple_email';
insert into public.app_config (key, value) values
  ('helper_email', lower('helper@wedding.local')),
  ('couple_email', lower('couple@wedding.local'))
on conflict (key) do nothing;

-- ── 6. is_helper() ────────────────────────────────────────────────────────────
-- TRUE only when the caller's JWT email equals the configured helper email AND is
-- not the couple. FALSE for the couple, unknown emails, an unconfigured helper, or
-- on ANY internal error (fail-open — never lock the couple out of their own data).
create or replace function public.is_helper()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_email  text := lower(auth.email());
  v_helper text;
  v_couple text;
begin
  if v_email is null or v_email = '' then
    return false;
  end if;

  select lower(value) into v_helper from public.app_config where key = 'helper_email';
  select lower(value) into v_couple from public.app_config where key = 'couple_email';

  -- Unconfigured helper → nobody is restricted (fail-open, full access for all).
  if v_helper is null or v_helper = '' then
    return false;
  end if;

  -- The couple can NEVER be treated as a helper, even under a bad config row.
  if v_couple is not null and v_couple <> '' and v_email = v_couple then
    return false;
  end if;

  return v_email = v_helper;
exception
  when others then
    -- Fail OPEN (never block the couple), but surface it: a permission/ownership
    -- regression that silently degraded the whole split to "everyone is couple"
    -- should at least show up in the Postgres logs.
    raise warning 'is_helper() failed open: %', sqlerrm;
    return false;
end;
$$;

revoke all on function public.is_helper() from public;
-- RLS policy expressions are evaluated as the querying role, so it needs EXECUTE.
grant execute on function public.is_helper() to authenticated;

-- ═══ migrations/0002_rsvp_seating.sql ═══

-- 0002_rsvp_seating.sql — RSVP collection + table assignment planning
--
-- Consolidated from: 0003_rsvp_seating, 0012_perf_indexes
--
-- Security model:
--   - `tables` table: authenticated helpers only (policies in 0005_roles_security.sql).
--   - New `guests` columns: inherit existing guests RLS automatically.
--   - Public RSVP access is via security-definer RPCs granted to anon —
--     they expose only the minimum fields needed for a guest to complete their RSVP.
--
-- `get_guest_by_rsvp_token` lives in 0004_smart_rsvp.sql: its final body reads
-- the smart-RSVP tables created there.

-- ── 1. TRIGRAM EXTENSION (fuzzy name search) ──────────────────────────────────

create extension if not exists pg_trgm;

-- ── 2. `tables` TABLE ─────────────────────────────────────────────────────────

create table if not exists public.tables (
  id           uuid        primary key default gen_random_uuid(),
  table_number text        not null check (char_length(table_number) between 1 and 20),
  label        text        not null default '' check (char_length(label) <= 80),
  capacity     int         not null default 10 check (capacity between 1 and 50),
  is_locked    boolean     not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

drop trigger if exists tables_set_updated_at on public.tables;
create trigger tables_set_updated_at
  before update on public.tables
  for each row execute function public.set_updated_at();

alter table public.tables enable row level security;
-- Policies: 0005_roles_security.sql.

-- ── 3. NEW COLUMNS ON `guests` ────────────────────────────────────────────────

alter table public.guests
  add column if not exists rsvp_status text not null default 'pending'
    check (rsvp_status in ('pending', 'confirmed', 'declined'));

alter table public.guests
  add column if not exists rsvp_at timestamptz;

alter table public.guests
  add column if not exists meal_choice text not null default ''
    check (char_length(meal_choice) <= 60);

alter table public.guests
  add column if not exists plus_one_name text not null default ''
    check (char_length(plus_one_name) <= 120);

alter table public.guests
  add column if not exists dietary_notes text not null default ''
    check (char_length(dietary_notes) <= 500);

alter table public.guests
  add column if not exists phone text not null default ''
    check (char_length(phone) <= 30);

-- Final two-tier taxonomy: broad category + friend subtype.
-- (Replaces the earlier flat enum that included uni_friends, secondary_school, etc.)
alter table public.guests
  add column if not exists relationship_group text not null default ''
    check (relationship_group in ('', 'family', 'colleagues', 'friends', 'other', 'complicated'));

alter table public.guests
  add column if not exists friend_subgroup text not null default ''
    check (friend_subgroup in (
      '', 'army', 'primary_school', 'secondary_school', 'tertiary', 'university', 'other', 'secret'
    ));

-- Re-assert the taxonomy CHECKs so existing DBs (where the columns already
-- exist, making `add column if not exists` a no-op) pick up newly-allowed
-- values — e.g. the opt-in "fun" RSVP options 'complicated' / 'secret' (#42).
alter table public.guests drop constraint if exists guests_relationship_group_check;
alter table public.guests
  add constraint guests_relationship_group_check
    check (relationship_group in ('', 'family', 'colleagues', 'friends', 'other', 'complicated'));

alter table public.guests drop constraint if exists guests_friend_subgroup_check;
alter table public.guests
  add constraint guests_friend_subgroup_check
    check (friend_subgroup in (
      '', 'army', 'primary_school', 'secondary_school', 'tertiary', 'university', 'other', 'secret'
    ));

-- "Do you want to give a speech?" — three-state answer collected on the RSVP
-- form: '' (unanswered), 'yes', or 'no' (#40).
alter table public.guests
  add column if not exists wants_to_speak text not null default ''
    check (wants_to_speak in ('', 'yes', 'no'));

-- Plus-x: additional guests a primary RSVPs for become their own guest rows,
-- linked back to the primary. NULL for primary guests. Cascade so removing a
-- primary removes the party they registered (#38).
alter table public.guests
  add column if not exists primary_guest_id uuid
    references public.guests(id) on delete cascade;

create index if not exists guests_primary_guest_id_idx
  on public.guests(primary_guest_id);

-- Backfill the legacy single plus_one_name into a child guest row, then clear
-- it so children are the single source of truth. Idempotent: both steps skip
-- primaries that already have a matching child (#38).
insert into public.guests (name, primary_guest_id, party, rsvp_status)
select left(trim(g.plus_one_name), 120), g.id, g.party, g.rsvp_status
from public.guests g
where g.primary_guest_id is null
  and coalesce(trim(g.plus_one_name), '') <> ''
  and not exists (
    select 1 from public.guests c
    where c.primary_guest_id = g.id
      and lower(trim(c.name)) = lower(trim(g.plus_one_name))
  );

update public.guests g set plus_one_name = ''
where g.primary_guest_id is null
  and coalesce(trim(g.plus_one_name), '') <> ''
  and exists (
    select 1 from public.guests c
    where c.primary_guest_id = g.id
      and lower(trim(c.name)) = lower(trim(g.plus_one_name))
  );

alter table public.guests
  add column if not exists rsvp_message text not null default ''
    check (char_length(rsvp_message) <= 500);

-- Unique token for personalised RSVP links (/rsvp?token=<rsvp_token>)
alter table public.guests
  add column if not exists rsvp_token uuid not null default gen_random_uuid();

create unique index if not exists guests_rsvp_token_idx
  on public.guests(rsvp_token);

alter table public.guests
  add column if not exists table_id uuid
    references public.tables(id) on delete set null;

-- Email — collected at RSVP time, used for calendar invite + reminder emails.
alter table public.guests
  add column if not exists email text not null default ''
    check (char_length(email) <= 254);

-- Tracks last reminder send to prevent duplicate 90/30-day nudges.
alter table public.guests
  add column if not exists last_reminder_sent_at timestamptz;

-- Constrain party to valid values (column already exists from 0001_core.sql).
alter table public.guests drop constraint if exists guests_party_check;
alter table public.guests
  add constraint guests_party_check check (party in ('', 'bride', 'groom'));

-- Performance indexes for the daily cron query in send-reminders.js.
-- Both columns are used in WHERE filters on every cron run; without indexes
-- Postgres falls back to a sequential scan of the full guests table.
create index if not exists guests_rsvp_status_idx on guests (rsvp_status);
create index if not exists guests_email_idx on guests (email);

-- ── 4. RSVP RPC FUNCTIONS ─────────────────────────────────────────────────────

-- 4a. Submit an RSVP via personalised token.
drop function if exists public.submit_rsvp(uuid, text, text, text, text, text, text);
drop function if exists public.submit_rsvp(uuid, text, text, text, text, text, text, text, text);
drop function if exists public.submit_rsvp(uuid, text, text, text, text, text, text, text, text, text);
drop function if exists public.submit_rsvp(uuid, text, text, text, text, text, text, text, text, text, text);

create or replace function public.submit_rsvp(
  p_token              uuid,
  p_status             text,
  p_meal_choice        text default '',
  p_plus_one_name      text default '',
  p_dietary_notes      text default '',
  p_relationship_group text default '',
  p_friend_subgroup    text default '',
  p_party              text default '',
  p_message            text default '',
  p_email              text default '',
  p_wants_to_speak     text default '',
  p_plus_one_names     text[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_valid_groups  text[] := array['family', 'colleagues', 'friends', 'other', 'complicated', ''];
  v_valid_friends text[] := array['army', 'primary_school', 'secondary_school', 'tertiary', 'university', 'other', 'secret', ''];
  v_valid_parties text[] := array['bride', 'groom', ''];
  v_primary_id    uuid;
  v_party         text;
  v_clean         text[];
begin
  if p_status not in ('confirmed', 'declined') then
    raise exception 'invalid rsvp status: %', p_status;
  end if;

  update public.guests set
    rsvp_status        = p_status,
    rsvp_at            = now(),
    meal_choice        = left(coalesce(p_meal_choice, ''), 60),
    plus_one_name      = left(coalesce(p_plus_one_name, ''), 120),
    dietary_notes      = left(coalesce(p_dietary_notes, ''), 500),
    relationship_group = case
      when p_relationship_group = any(v_valid_groups) then p_relationship_group
      else relationship_group
    end,
    friend_subgroup    = case
      when p_relationship_group = 'friends' and p_friend_subgroup = any(v_valid_friends)
        then p_friend_subgroup
      when p_relationship_group = any(v_valid_groups) and p_relationship_group != 'friends'
        then ''
      else friend_subgroup
    end,
    party              = case
      when p_party = any(v_valid_parties) and p_party != '' then p_party
      else party
    end,
    rsvp_message       = left(coalesce(p_message, ''), 500),
    email              = case
      when p_email != '' then left(coalesce(p_email, ''), 254)
      else email
    end,
    wants_to_speak     = case
      when p_wants_to_speak in ('', 'yes', 'no') then p_wants_to_speak
      else wants_to_speak
    end
  where rsvp_token = p_token;

  if not found then
    raise exception 'invalid rsvp token';
  end if;

  -- ── Plus-x reconciliation (#38) ──────────────────────────────────────────
  -- Resolve the primary and the party it should be filed under.
  select id,
         case when p_party = any(v_valid_parties) and p_party != '' then p_party else party end
    into v_primary_id, v_party
  from public.guests where rsvp_token = p_token;

  -- Clean requested names: trim, drop blanks, cap length, dedupe, cap at 6.
  select coalesce(array_agg(nm), '{}')
    into v_clean
  from (
    select distinct left(trim(n), 120) as nm
    from unnest(coalesce(p_plus_one_names, '{}')) as t(n)
    where trim(coalesce(n, '')) <> ''
  ) d;
  if array_length(v_clean, 1) > 6 then
    v_clean := v_clean[1:6];
  end if;

  -- Remove children no longer listed (preserves table/check-in for kept names).
  delete from public.guests
  where primary_guest_id = v_primary_id
    and lower(trim(name)) <> all (select lower(x) from unnest(v_clean) as x);

  -- Keep kept children's party in sync with the primary's current side.
  update public.guests
  set party = v_party
  where primary_guest_id = v_primary_id;

  -- Add newly-listed names not already present as a child of this primary.
  insert into public.guests (name, primary_guest_id, party, rsvp_status)
  select nm, v_primary_id, v_party, p_status
  from unnest(v_clean) as nm
  where lower(trim(nm)) not in (
    select lower(trim(name)) from public.guests where primary_guest_id = v_primary_id
  );
end;
$$;

grant execute on function public.submit_rsvp(uuid, text, text, text, text, text, text, text, text, text, text, text[]) to anon, authenticated;

-- 4b. Fuzzy name-based RSVP submission (fallback when no token link).
--     Raises: 'not_found' | 'ambiguous' | 'invalid_status'
--     Known issue: substring fallback can report 'ambiguous' when a guest's
--     full name is a prefix of another guest's name. See GitHub issue #18.
drop function if exists public.submit_rsvp_by_name(text, text, text, text, text);
drop function if exists public.submit_rsvp_by_name(text, text, text, text, text, text, text, text);
drop function if exists public.submit_rsvp_by_name(text, text, text, text, text, text, text, text, text);

create or replace function public.submit_rsvp_by_name(
  p_name               text,
  p_status             text,
  p_meal_choice        text default '',
  p_dietary_notes      text default '',
  p_message            text default '',
  p_relationship_group text default '',
  p_friend_subgroup    text default '',
  p_party              text default '',
  p_email              text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids           uuid[];
  v_match_id      uuid;
  v_valid_groups  text[] := array['family', 'colleagues', 'friends', 'other', 'complicated', ''];
  v_valid_friends text[] := array['army', 'primary_school', 'secondary_school', 'tertiary', 'university', 'other', 'secret', ''];
  v_valid_parties text[] := array['bride', 'groom', ''];
begin
  if p_status not in ('confirmed', 'declined') then
    raise exception 'invalid_status';
  end if;

  select array_agg(id)
  into v_ids
  from public.guests
  where similarity(lower(trim(name)), lower(trim(p_name))) >= 0.4
     or lower(name) like '%' || lower(trim(p_name)) || '%';

  if v_ids is null or array_length(v_ids, 1) = 0 then
    raise exception 'not_found';
  end if;

  if array_length(v_ids, 1) > 1 then
    raise exception 'ambiguous';
  end if;

  v_match_id := v_ids[1];

  update public.guests set
    rsvp_status        = p_status,
    rsvp_at            = now(),
    meal_choice        = left(coalesce(p_meal_choice,   ''), 60),
    dietary_notes      = left(coalesce(p_dietary_notes, ''), 500),
    rsvp_message       = left(coalesce(p_message,       ''), 500),
    relationship_group = case
      when p_relationship_group = any(v_valid_groups) then p_relationship_group
      else relationship_group
    end,
    friend_subgroup    = case
      when p_relationship_group = 'friends' and p_friend_subgroup = any(v_valid_friends)
        then p_friend_subgroup
      when p_relationship_group = any(v_valid_groups) and p_relationship_group != 'friends'
        then ''
      else friend_subgroup
    end,
    party              = case
      when p_party = any(v_valid_parties) and p_party != '' then p_party
      else party
    end,
    email              = case
      when p_email != '' then left(coalesce(p_email, ''), 254)
      else email
    end
  where id = v_match_id;
end;
$$;

grant execute on function public.submit_rsvp_by_name(text, text, text, text, text, text, text, text, text)
  to anon, authenticated;

-- 4c. Partial name lookup for the no-token RSVP flow.
--     Returns name + token only (no other guest data), max 5 results.
create or replace function public.find_guest_by_name(p_name text)
returns table (
  id         uuid,
  name       text,
  rsvp_token uuid
)
language sql
security definer
set search_path = public
as $$
  select id, name, rsvp_token
  from public.guests
  where char_length(trim(p_name)) >= 2
    and primary_guest_id is null  -- plus-ones don't self-RSVP (#38)
    and lower(name) like '%' || lower(trim(p_name)) || '%'
  order by
    case when lower(trim(name)) = lower(trim(p_name)) then 0 else 1 end,
    name
  limit 5;
$$;

grant execute on function public.find_guest_by_name(text) to anon, authenticated;

-- ═══ migrations/0003_weddings_page.sql ═══

-- 0003_weddings_page.sql — Wedding Setup + public wedding page
--
-- Consolidated from: 0004_weddings, 0006_ai_theme, 0007_section_photos,
--                    0008_hero_focal_point, 0011_vendors_budget (§1 weddings
--                    columns + §8 weddings policies), 0013_runsheet (§1 columns),
--                    0014_planning_checklist (§1 column),
--                    0015_guard_config_rpcs (§2 upsert_wedding_page),
--                    0019_wedding_photos_policies,
--                    0008_extra_notice (column + final upsert_wedding_page),
--                    0009_open_rsvp (§1 weddings columns),
--                    0011_photowall (§1 weddings columns + final get_public_wedding),
--                    0013_floorplans (§1 column + size guard)
--
-- Creates the `weddings` singleton table with all columns in their final form,
-- the wedding-photos storage bucket, and the page RPCs at their final
-- signatures. The config RPCs that expose smart-RSVP fields
-- (get_wedding_config / upsert_wedding_config) live in 0004_smart_rsvp.sql,
-- after the tables/columns they read are created. Budget / runsheet /
-- checklist RPCs live in 0006_planning_features.sql.

-- ── 1. `weddings` TABLE ───────────────────────────────────────────────────────
-- `primary_meal_event_id` is intentionally absent here: it references
-- wedding_events (created in 0004_smart_rsvp.sql), which itself references this
-- table — the column is added there to break the circular dependency.

create table if not exists public.weddings (
  id                uuid        primary key default gen_random_uuid(),
  -- Core event details
  bride_name        text        not null default '' check (char_length(bride_name) <= 120),
  groom_name        text        not null default '' check (char_length(groom_name) <= 120),
  wedding_date      date,
  venue_name        text        not null default '' check (char_length(venue_name) <= 200),
  venue_address     text        not null default '' check (char_length(venue_address) <= 500),
  ceremony_time     time,
  dinner_time       time,
  tea_ceremony_time time,
  -- Public wedding page
  slug              text        unique,
  love_story        text        default '',
  dress_code        text        default '',
  hero_image_url    text        default '',
  fun_qa            jsonb       default '[]',
  rsvp_deadline     date,
  is_published      boolean     default false,
  meal_options      text        default '',
  getting_there     text        default '',
  theme             text        default 'minimal',
  -- Opt-in playful RSVP dropdown options ("It's complicated" / "It's a secret") — #42
  enable_fun_rsvp_options boolean default false,
  -- Display-only notices shown to guests on the RSVP form (#40)
  smoking_notice    text        default '' check (char_length(smoking_notice) <= 500),
  parking_notice    text        default '' check (char_length(parking_notice) <= 500),
  -- Per-locale translations of the couple's own content (#53 Phase 2):
  -- { "<locale>": { love_story, dress_code, venue_name, venue_address,
  --   getting_there, smoking_notice, parking_notice, fun_qa: [{id,q,answer}] } }
  content_translations jsonb    default '{}',
  -- AI-generated custom theme palette, applied when theme = 'custom' (#60)
  theme_tokens      jsonb       not null default '{}'::jsonb,
  -- Optional photo galleries between page sections (#71)
  section_photos    jsonb       not null default '{}'::jsonb,
  -- Hero image crop anchor — one of a 9-point background-position grid (#75)
  hero_focal_point  text        not null default 'center',
  -- Smart RSVP master switch (#78); the designated meal event column is added
  -- in 0004_smart_rsvp.sql
  enable_smart_rsvp boolean     not null default false,
  -- Budget planning (couple-only; served via get_budget_config, 0006)
  overall_budget_cap numeric    not null default 0
    check (overall_budget_cap >= 0 and overall_budget_cap <= 100000000),
  budget_categories jsonb       not null default '[]'::jsonb,
  -- Wedding-day runsheet (timeline items) + publish toggle
  runsheet          jsonb       default '[]'::jsonb,
  is_runsheet_published boolean default false,
  -- Planning checklist (couple-only; served via get_checklist_config, 0006)
  checklist         jsonb       not null default '[]'::jsonb,
  -- General extra notice shown to guests on the RSVP form (#125)
  extra_notice      text        default '' check (char_length(extra_notice) <= 500),
  -- Open RSVP self-registration (#126): master switch + mandatory PIN. The pin
  -- is a shared low-entropy secret (like a wifi password on the invitation
  -- card), not an account credential — stored plainly, but only ever read back
  -- through the couple-only get_open_rsvp_admin_config (0008_open_rsvp.sql).
  enable_open_rsvp  boolean     not null default false,
  rsvp_pin          text        not null default '' check (char_length(rsvp_pin) <= 20),
  -- Guest photowall (#138): master switch + dedicated pin (NOT rsvp_pin, so the
  -- photowall can run while open RSVP is off and vice versa; same nature as
  -- rsvp_pin, read back only through get_photowall_admin_config, 0009_photowall.sql)
  enable_photowall  boolean     not null default false,
  photowall_pin     text        not null default '' check (char_length(photowall_pin) <= 20),
  -- Venue floorplan/layout snapshots (#162): [{ id, path, url, label, created_at }],
  -- capped client-side at 6 entries / 80-char labels (src/lib/floorplan.js) and
  -- bounded by weddings_floorplans_size below as the authoritative guard.
  -- Deliberately NOT exposed via get_wedding_config (anon-callable — would leak
  -- the floorplans to the public RSVP page); the admin app selects it directly.
  floorplans        jsonb       not null default '[]'::jsonb,
  -- Which of bride_name / groom_name reads FIRST wherever the pair is displayed.
  -- Default 'bride_first' is the historical hardcoded rendering, so existing
  -- deployments look unchanged. Mirrored in JS by src/lib/coupleName.js.
  name_order        text        not null default 'bride_first',
  updated_at        timestamptz not null default now()
);

-- Singleton enforcement: only one row can ever exist.
create unique index if not exists weddings_singleton_idx on public.weddings ((true));

-- Idempotent column accretion for DBs whose `weddings` table predates any of
-- the columns above (`create table if not exists` no-ops there).
alter table public.weddings add column if not exists theme text default 'minimal';
alter table public.weddings add column if not exists enable_fun_rsvp_options boolean default false;
alter table public.weddings add column if not exists smoking_notice text default '';
alter table public.weddings add column if not exists parking_notice text default '';
alter table public.weddings add column if not exists content_translations jsonb default '{}';
alter table public.weddings add column if not exists theme_tokens jsonb not null default '{}'::jsonb;
alter table public.weddings add column if not exists section_photos jsonb not null default '{}'::jsonb;
alter table public.weddings add column if not exists hero_focal_point text not null default 'center';
alter table public.weddings add column if not exists enable_smart_rsvp boolean not null default false;
alter table public.weddings
  add column if not exists overall_budget_cap numeric not null default 0
    check (overall_budget_cap >= 0 and overall_budget_cap <= 100000000);
alter table public.weddings add column if not exists budget_categories jsonb not null default '[]'::jsonb;
alter table public.weddings
  add column if not exists runsheet              jsonb   default '[]'::jsonb,
  add column if not exists is_runsheet_published boolean default false;
alter table public.weddings add column if not exists checklist jsonb not null default '[]'::jsonb;
alter table public.weddings
  add column if not exists extra_notice text default '' check (char_length(extra_notice) <= 500);
alter table public.weddings add column if not exists enable_open_rsvp boolean not null default false;
alter table public.weddings
  add column if not exists rsvp_pin text not null default ''
    check (char_length(rsvp_pin) <= 20);
alter table public.weddings add column if not exists enable_photowall boolean not null default false;
alter table public.weddings
  add column if not exists photowall_pin text not null default ''
    check (char_length(photowall_pin) <= 20);
alter table public.weddings
  add column if not exists floorplans jsonb not null default '[]'::jsonb;
alter table public.weddings
  add column if not exists name_order text not null default 'bride_first';

comment on column public.weddings.name_order is
  'Which of bride_name / groom_name reads FIRST wherever the pair is displayed. ''bride_first'' (default, the pre-name-order hardcoded behaviour) or ''groom_first''. Mirrored in JS by src/lib/coupleName.js — do not join the two names by hand.';

-- Server-side size/whitelist guards: upsert_wedding_page used to be granted to
-- anon, so a caller could bypass the client-side normalizers. Bound the stored
-- payloads so a malformed/oversized blob can't be persisted and then served on
-- every public page load. (Postgres has no `add constraint if not exists`, so
-- guard on pg_constraint for idempotency.)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'weddings_section_photos_size'
  ) then
    alter table public.weddings
      add constraint weddings_section_photos_size
      check (pg_column_size(section_photos) < 200000);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'weddings_hero_focal_point_valid'
  ) then
    alter table public.weddings
      add constraint weddings_hero_focal_point_valid
      check (hero_focal_point in (
        'left top',    'center top',    'right top',
        'left center', 'center',        'right center',
        'left bottom', 'center bottom', 'right bottom'
      ));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'weddings_budget_categories_size'
  ) then
    alter table public.weddings
      add constraint weddings_budget_categories_size
      check (pg_column_size(budget_categories) < 50000);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'weddings_checklist_size'
  ) then
    alter table public.weddings
      add constraint weddings_checklist_size
      check (pg_column_size(checklist) < 100000);
  end if;
end $$;

-- Floorplans size guard (#162): 6 entries × ~350 bytes ≈ 2 KB; 10 KB is headroom.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'weddings_floorplans_size'
  ) then
    alter table public.weddings
      add constraint weddings_floorplans_size
      check (pg_column_size(floorplans) < 10000);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'weddings_name_order_check'
  ) then
    alter table public.weddings
      add constraint weddings_name_order_check
      check (name_order in ('bride_first', 'groom_first'));
  end if;
end $$;

-- ── 2. RLS ────────────────────────────────────────────────────────────────────
-- SELECT → the COUPLE only. The public pages never read this table directly
-- (RsvpPage/WeddingPage go through the anon-granted security-definer RPCs
-- get_wedding_config / get_public_wedding, which bypass RLS), so there is no
-- anon read — that would leak the budget/checklist columns.
-- Writes → couple only (not is_helper()). The security-definer upsert_* RPCs
-- bypass RLS, so admin saves are unaffected.

alter table public.weddings enable row level security;

drop policy if exists "public" on public.weddings;

-- Couple-only SELECT. This was `using (true)` originally, which leaked
-- couple-only columns to the shared helper account: RLS filters ROWS, not
-- COLUMNS, so any signed-in account could `select *` on the singleton weddings
-- row and read overall_budget_cap, budget_categories, checklist, rsvp_pin and
-- photowall_pin — the very fields the couple-only reader RPCs
-- (get_budget_config, get_checklist_config, get_open_rsvp_admin_config,
-- get_photowall_admin_config) exist to hide. A helper who read rsvp_pin /
-- photowall_pin could then drive the anon open-RSVP / photowall flows.
-- The one thing the helper legitimately needs off this row — the floorplan
-- snapshots (#162) — comes through get_wedding_floorplans (0005), a
-- security-definer projection exposing ONLY that column.
drop policy if exists "weddings_select" on public.weddings;
create policy "weddings_select" on public.weddings
  for select to authenticated using (not (select public.is_helper()));

drop policy if exists "weddings_write" on public.weddings;
create policy "weddings_write" on public.weddings
  for all to authenticated
  using (not (select public.is_helper())) with check (not (select public.is_helper()));

-- ── 3. STORAGE BUCKET (hero/section photos) ───────────────────────────────────
-- Public bucket (serves images on the public wedding page); writes are
-- couple-only — photos are couple content uploaded from the signed-in admin
-- console, so writes follow the same couple-only pattern as vendors/weddings.

insert into storage.buckets (id, name, public)
  values ('wedding-photos', 'wedding-photos', true)
  on conflict do nothing;

-- Legacy unrestricted policies from the original 0004 (any anon-key holder
-- could upload/overwrite/delete objects in the public bucket).
drop policy if exists "anon upload wedding photos" on storage.objects;
drop policy if exists "anon update wedding photos" on storage.objects;
drop policy if exists "anon delete wedding photos" on storage.objects;

drop policy if exists "couple upload wedding photos" on storage.objects;
create policy "couple upload wedding photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'wedding-photos' and not (select public.is_helper()));

drop policy if exists "couple update wedding photos" on storage.objects;
create policy "couple update wedding photos" on storage.objects
  for update to authenticated
  using (bucket_id = 'wedding-photos' and not (select public.is_helper()))
  with check (bucket_id = 'wedding-photos' and not (select public.is_helper()));

drop policy if exists "couple delete wedding photos" on storage.objects;
create policy "couple delete wedding photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'wedding-photos' and not (select public.is_helper()));

-- Public read stays — the bucket serves hero/section images on the public page.
drop policy if exists "public view wedding photos" on storage.objects;
create policy "public view wedding photos" on storage.objects
  for select using (bucket_id = 'wedding-photos');

-- ── 4. upsert_wedding_page — admin write (Wedding Page tab), couple-only ──────
-- Security definer bypasses the weddings_write RLS policy, so the role gate
-- lives inside the function: raise `42501 insufficient_privilege` when the
-- caller is the helper (#101). is_helper() FAILS OPEN, so this guard can never
-- block the couple.

-- Superseded historical signatures (each feature appended a parameter).
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb, jsonb);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb, jsonb, jsonb);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb, jsonb, jsonb, text);

create or replace function public.upsert_wedding_page(
  p_slug            text,
  p_love_story      text,
  p_dress_code      text,
  p_hero_image_url  text,
  p_fun_qa          jsonb,
  p_rsvp_deadline   date,
  p_is_published    boolean,
  p_meal_options    text,
  p_getting_there   text default '',
  p_theme           text default 'minimal',
  p_enable_fun_rsvp_options boolean default false,
  p_smoking_notice  text default '',
  p_parking_notice  text default '',
  p_content_translations jsonb default '{}',
  p_theme_tokens    jsonb default '{}',
  p_section_photos  jsonb default '{}',
  p_hero_focal_point text default 'center',
  p_extra_notice    text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Couple-only: security definer bypasses the weddings_write RLS policy, so
  -- the role gate must live inside the function (same pattern as
  -- upsert_budget_config in 0006).
  if (select public.is_helper()) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  insert into public.weddings (
    bride_name, groom_name,
    slug, love_story, dress_code, hero_image_url, hero_focal_point,
    fun_qa, rsvp_deadline, is_published, meal_options,
    getting_there, theme, enable_fun_rsvp_options,
    smoking_notice, parking_notice, extra_notice, content_translations, theme_tokens,
    section_photos, updated_at
  ) values (
    '', '',
    p_slug,
    left(coalesce(p_love_story, ''), 5000),
    left(coalesce(p_dress_code, ''), 200),
    left(coalesce(p_hero_image_url, ''), 500),
    coalesce(p_hero_focal_point, 'center'),
    coalesce(p_fun_qa, '[]'::jsonb),
    p_rsvp_deadline,
    coalesce(p_is_published, false),
    left(coalesce(p_meal_options, ''), 200),
    left(coalesce(p_getting_there, ''), 2000),
    coalesce(p_theme, 'minimal'),
    coalesce(p_enable_fun_rsvp_options, false),
    left(coalesce(p_smoking_notice, ''), 500),
    left(coalesce(p_parking_notice, ''), 500),
    left(coalesce(p_extra_notice, ''), 500),
    coalesce(p_content_translations, '{}'::jsonb),
    coalesce(p_theme_tokens, '{}'::jsonb),
    coalesce(p_section_photos, '{}'::jsonb),
    now()
  )
  on conflict ((true)) do update set
    slug           = coalesce(p_slug, public.weddings.slug),
    love_story     = left(coalesce(p_love_story, ''), 5000),
    dress_code     = left(coalesce(p_dress_code, ''), 200),
    hero_image_url = left(coalesce(p_hero_image_url, ''), 500),
    hero_focal_point = coalesce(p_hero_focal_point, 'center'),
    fun_qa         = coalesce(p_fun_qa, '[]'::jsonb),
    rsvp_deadline  = p_rsvp_deadline,
    is_published   = coalesce(p_is_published, false),
    meal_options   = left(coalesce(p_meal_options, ''), 200),
    getting_there  = left(coalesce(p_getting_there, ''), 2000),
    theme          = coalesce(p_theme, 'minimal'),
    enable_fun_rsvp_options = coalesce(p_enable_fun_rsvp_options, false),
    smoking_notice = left(coalesce(p_smoking_notice, ''), 500),
    parking_notice = left(coalesce(p_parking_notice, ''), 500),
    extra_notice   = left(coalesce(p_extra_notice, ''), 500),
    content_translations = coalesce(p_content_translations, '{}'::jsonb),
    theme_tokens   = coalesce(p_theme_tokens, '{}'::jsonb),
    section_photos = coalesce(p_section_photos, '{}'::jsonb),
    updated_at     = now();
end;
$$;

revoke all on function public.upsert_wedding_page(
  text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb, jsonb, jsonb, text, text
) from public, anon;
grant execute on function public.upsert_wedding_page(
  text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb, jsonb, jsonb, text, text
) to authenticated;

-- ── 5. get_public_wedding — public page lookup by slug (/wedding/:slug) ───────
-- Column order in the returns table MUST match the select list — WeddingPage
-- reads it positionally; new fields are append-only.

drop function if exists public.get_public_wedding(text);

create or replace function public.get_public_wedding(p_slug text)
returns table (
  bride_name        text,
  groom_name        text,
  wedding_date      date,
  venue_name        text,
  venue_address     text,
  ceremony_time     text,
  dinner_time       text,
  tea_ceremony_time text,
  slug              text,
  love_story        text,
  dress_code        text,
  hero_image_url    text,
  hero_focal_point  text,
  fun_qa            jsonb,
  rsvp_deadline     date,
  is_published      boolean,
  meal_options      text,
  getting_there     text,
  theme             text,
  content_translations jsonb,
  theme_tokens      jsonb,
  section_photos    jsonb,
  enable_smart_rsvp boolean,
  enable_photowall  boolean,
  name_order        text
)
language sql
security definer
set search_path = public
as $$
  select
    bride_name, groom_name, wedding_date, venue_name, venue_address,
    to_char(ceremony_time,     'HH24:MI'),
    to_char(dinner_time,       'HH24:MI'),
    to_char(tea_ceremony_time, 'HH24:MI'),
    slug,
    coalesce(love_story, ''),
    coalesce(dress_code, ''),
    coalesce(hero_image_url, ''),
    coalesce(hero_focal_point, 'center'),
    coalesce(fun_qa, '[]'::jsonb),
    rsvp_deadline,
    coalesce(is_published, false),
    coalesce(meal_options, ''),
    coalesce(getting_there, ''),
    coalesce(theme, 'minimal'),
    coalesce(content_translations, '{}'::jsonb),
    coalesce(theme_tokens, '{}'::jsonb),
    coalesce(section_photos, '{}'::jsonb),
    coalesce(enable_smart_rsvp, false),
    coalesce(enable_photowall, false),
    coalesce(name_order, 'bride_first')
  from public.weddings
  where slug = p_slug
  limit 1;
$$;

grant execute on function public.get_public_wedding(text) to anon, authenticated;

-- ═══ migrations/0004_smart_rsvp.sql ═══

-- 0004_smart_rsvp.sql — Smart RSVP: per-event attendance tracking (#78)
--
-- Consolidated from: 0009_smart_rsvp,
--                    0015_guard_config_rpcs (§1 upsert_wedding_config),
--                    0017_guard_runsheet (§2 get_wedding_config),
--                    0010_event_audiences (audience_groups + final
--                    get_public_events / get_guest_by_rsvp_token),
--                    0008/0009/0011 config-RPC growth (final get_wedding_config /
--                    upsert_wedding_config bodies from 0011_photowall)
--
-- Adds a couple-defined event list (`wedding_events`) and a per-body × per-event
-- RSVP junction (`guest_event_rsvps`), so guests can RSVP to each event (tea
-- ceremony, solemnisation, banquet…) individually instead of a single wedding-wide
-- yes/no. Gated by `weddings.enable_smart_rsvp`; when OFF the app behaves exactly
-- as before (no events, no junction rows, legacy scalar columns untouched).
--
-- Design:
--   * Eligibility (`invited`) is primary-authoritative; plus-one child guest rows
--     inherit the primary's invited event set. Each body carries its own per-event
--     status + meal_choice, so per-event headcount = count of confirmed rows,
--     consistent with the legacy "headcount = confirmed guest rows".
--   * Legacy `guests.rsvp_status` / `meal_choice` / `rsvp_at` are kept as DERIVED
--     mirror columns, written by a trigger on `guest_event_rsvps`, so seating,
--     wishes-wrapped, emails, and existing RSVP stats keep working unchanged.
--
-- Security model: both new tables are `authenticated`-only (policies in
-- 0005_roles_security.sql). `anon` reaches events only through security-definer
-- RPCs — `get_public_events` (active events by slug, no guest data),
-- `get_guest_by_rsvp_token` (token-scoped), and `submit_rsvp_events` (validates
-- every event_id is in the party's invited set).
--
-- This file also holds the final get_wedding_config / upsert_wedding_config:
-- both expose the smart-RSVP fields, so they must be created after the tables
-- and columns defined here.

-- ── 1. `wedding_events` TABLE ─────────────────────────────────────────────────

create table if not exists public.wedding_events (
  id                   uuid        primary key default gen_random_uuid(),
  wedding_id           uuid        not null references public.weddings(id) on delete cascade,
  name                 text        not null default '' check (char_length(name) <= 120),
  event_date           date,                 -- null → inherit weddings.wedding_date
  start_time           time,
  location             text        not null default '' check (char_length(location) <= 300),
  requires_meal        boolean     not null default false,
  requires_headcount   boolean     not null default true,
  is_active            boolean     not null default true,  -- soft-delete / hide
  sort_order           int         not null default 0,
  content_translations jsonb       not null default '{}',  -- { "<locale>": { name, location } }
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- Covers both "all events for a wedding" and the active/ordered timeline read;
-- a standalone (wedding_id) index would be a redundant prefix of this one.
create index if not exists wedding_events_active_sort_idx
  on public.wedding_events(wedding_id, is_active, sort_order);

drop trigger if exists wedding_events_set_updated_at on public.wedding_events;
create trigger wedding_events_set_updated_at
  before update on public.wedding_events
  for each row execute function public.set_updated_at();

alter table public.wedding_events enable row level security;
-- Policies: 0005_roles_security.sql.

-- Relationship-targeted events (#131): restrict an event to relationship groups
-- (family/friends/colleagues/other); an empty array means "everyone". The
-- filter is applied client-side on the public RSVP form as a declutter — it is
-- NOT a security boundary (relationship_group is guest-selected on the form);
-- the real per-guest gate stays guest_event_rsvps.invited.
alter table public.wedding_events
  add column if not exists audience_groups text[] not null default '{}';

alter table public.wedding_events
  drop constraint if exists wedding_events_audience_groups_check;
alter table public.wedding_events
  add constraint wedding_events_audience_groups_check
  check (audience_groups <@ array['family','friends','colleagues','other']::text[]);

-- ── 2. `guest_event_rsvps` JUNCTION (per body × per event) ─────────────────────
--
-- Enrollment contract (for the Phase 4 targeting UI): when first materializing a
-- primary's invited rows for a guest who already answered under the legacy flow,
-- seed the new row's `status` (and `meal_choice`) from that guest's current
-- `guests.rsvp_status` / `meal_choice` rather than the `pending` default —
-- otherwise the mirror trigger will regress an already-confirmed guest to pending.

create table if not exists public.guest_event_rsvps (
  guest_id      uuid        not null references public.guests(id)         on delete cascade,
  event_id      uuid        not null references public.wedding_events(id) on delete cascade,
  invited       boolean     not null default false,       -- eligibility (primary-authoritative)
  status        text        not null default 'pending'
                  check (status in ('pending', 'confirmed', 'declined')),
  meal_choice   text        not null default '' check (char_length(meal_choice) <= 60),
  dietary_notes text        not null default '' check (char_length(dietary_notes) <= 500),
  responded_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (guest_id, event_id)
);

-- guest_id is already covered by the (guest_id, event_id) PK prefix; this index
-- serves lookups/filters by event (e.g. per-event stats).
create index if not exists ger_event_status_idx  on public.guest_event_rsvps(event_id, status);

drop trigger if exists guest_event_rsvps_set_updated_at on public.guest_event_rsvps;
create trigger guest_event_rsvps_set_updated_at
  before update on public.guest_event_rsvps
  for each row execute function public.set_updated_at();

alter table public.guest_event_rsvps enable row level security;
-- Policies: 0005_roles_security.sql.

-- ── 3. DESIGNATED MEAL EVENT ON `weddings` ────────────────────────────────────
-- (enable_smart_rsvp itself is created with the table in 0003_weddings_page.sql;
-- this FK column must wait until wedding_events exists.)

-- Which event feeds the legacy `guests.meal_choice` mirror (e.g. the banquet).
alter table public.weddings
  add column if not exists primary_meal_event_id uuid
    references public.wedding_events(id) on delete set null;

-- ── 4. BACK-COMPAT MIRROR (guest_event_rsvps → legacy guests columns) ──────────

-- Recompute one guest's legacy scalar RSVP fields from its per-event rows.
-- No invited rows → leave the legacy columns untouched (covers flag-OFF and
-- untargeted guests, whose legacy values remain the source of truth).
create or replace function public.recompute_guest_rsvp_mirror(p_guest_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_meal_event uuid;
  v_count      int;
  v_status     text;
  v_meal       text := '';
  v_dietary    text := '';
  v_at         timestamptz;
begin
  if p_guest_id is null then
    return;
  end if;

  select count(*) into v_count
  from public.guest_event_rsvps
  where guest_id = p_guest_id and invited;

  if v_count = 0 then
    return;
  end if;

  -- confirmed if any invited event is confirmed; declined if every invited event
  -- is declined; otherwise pending.
  select case
           when count(*) filter (where status = 'confirmed') > 0 then 'confirmed'
           when count(*) filter (where status = 'declined') = v_count then 'declined'
           else 'pending'
         end,
         max(responded_at)
    into v_status, v_at
  from public.guest_event_rsvps
  where guest_id = p_guest_id and invited;

  -- Legacy meal_choice / dietary_notes mirror the designated meal event's row.
  select primary_meal_event_id into v_meal_event from public.weddings limit 1;
  if v_meal_event is not null then
    select coalesce(meal_choice, ''), coalesce(dietary_notes, '')
      into v_meal, v_dietary
    from public.guest_event_rsvps
    where guest_id = p_guest_id and event_id = v_meal_event and invited;
    v_meal    := coalesce(v_meal, '');
    v_dietary := coalesce(v_dietary, '');
  end if;

  -- When no meal event is designated (misconfiguration), preserve the existing
  -- legacy meal/dietary values rather than wiping them.
  update public.guests set
    rsvp_status   = v_status,
    meal_choice   = case when v_meal_event is null then meal_choice   else left(v_meal, 60)     end,
    dietary_notes = case when v_meal_event is null then dietary_notes else left(v_dietary, 500) end,
    rsvp_at       = v_at
  where id = p_guest_id;
end;
$$;

-- Internal mirror helper — never called directly by clients (the trigger below
-- is the only caller). Revoke the implicit PUBLIC execute grant so anon cannot
-- invoke it on an arbitrary guest id (mirrors 0001_core's assign_draw_number revoke).
revoke execute on function public.recompute_guest_rsvp_mirror(uuid) from public;

create or replace function public.tg_guest_event_rsvps_mirror()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.recompute_guest_rsvp_mirror(old.guest_id);
    return old;
  end if;
  perform public.recompute_guest_rsvp_mirror(new.guest_id);
  if tg_op = 'UPDATE' and new.guest_id is distinct from old.guest_id then
    perform public.recompute_guest_rsvp_mirror(old.guest_id);
  end if;
  return new;
end;
$$;

drop trigger if exists guest_event_rsvps_mirror on public.guest_event_rsvps;
create trigger guest_event_rsvps_mirror
  after insert or update or delete on public.guest_event_rsvps
  for each row execute function public.tg_guest_event_rsvps_mirror();

-- ── 5. PUBLIC PAGE: active events by slug (anon) ──────────────────────────────

drop function if exists public.get_public_events(text);

create or replace function public.get_public_events(p_slug text)
returns table (
  id                 uuid,
  name               text,
  event_date         date,
  start_time         text,
  location           text,
  requires_meal      boolean,
  requires_headcount boolean,
  sort_order         int,
  content_translations jsonb,
  audience_groups    text[]
)
language sql
security definer
set search_path = public
as $$
  select
    e.id,
    e.name,
    e.event_date,
    to_char(e.start_time, 'HH24:MI'),
    e.location,
    e.requires_meal,
    e.requires_headcount,
    e.sort_order,
    coalesce(e.content_translations, '{}'::jsonb),
    coalesce(e.audience_groups, '{}')
  from public.wedding_events e
  join public.weddings w on w.id = e.wedding_id
  where w.slug = p_slug and e.is_active and coalesce(w.enable_smart_rsvp, false)
  order by e.sort_order, e.start_time;
$$;

grant execute on function public.get_public_events(text) to anon, authenticated;

-- ── 6. TOKEN LOOKUP: guest + invited_events + event_responses ──────────────────
-- Append-only (existing columns keep their positions — RsvpPage reads by name).

drop function if exists public.get_guest_by_rsvp_token(uuid);

create or replace function public.get_guest_by_rsvp_token(p_token uuid)
returns table (
  id                 uuid,
  name               text,
  rsvp_status        text,
  meal_choice        text,
  plus_one_name      text,
  dietary_notes      text,
  relationship_group text,
  friend_subgroup    text,
  party              text,
  rsvp_message       text,
  email              text,
  wants_to_speak     text,
  plus_one_names     text[],
  invited_events     jsonb,
  event_responses    jsonb
)
language sql
security definer
set search_path = public
as $$
  select
    g.id, g.name, g.rsvp_status, g.meal_choice,
    g.plus_one_name, g.dietary_notes, g.relationship_group, g.friend_subgroup,
    g.party, g.rsvp_message, g.email, g.wants_to_speak,
    coalesce(
      array(select c.name from public.guests c where c.primary_guest_id = g.id order by c.name),
      '{}'
    ),
    -- invited_events: the party's invited, active events (ordered).
    coalesce((
      select jsonb_agg(ev order by ord, st)
      from (
        select jsonb_build_object(
                 'id', e.id, 'name', e.name, 'event_date', e.event_date,
                 'start_time', to_char(e.start_time, 'HH24:MI'), 'location', e.location,
                 'requires_meal', e.requires_meal, 'requires_headcount', e.requires_headcount,
                 'sort_order', e.sort_order,
                 'content_translations', coalesce(e.content_translations, '{}'::jsonb),
                 'audience_groups', to_jsonb(coalesce(e.audience_groups, '{}'))
               ) as ev,
               e.sort_order as ord, e.start_time as st
        from public.guest_event_rsvps ger
        join public.wedding_events e on e.id = ger.event_id
        where ger.guest_id = g.id and ger.invited and e.is_active
          and coalesce((select enable_smart_rsvp from public.weddings limit 1), false)
      ) s
    ), '[]'::jsonb),
    -- event_responses: current per-body per-event answers (primary + children).
    coalesce((
      select jsonb_agg(jsonb_build_object(
               'body_name', b.name, 'is_primary', b.is_primary,
               'event_id', ger.event_id, 'status', ger.status,
               'meal_choice', ger.meal_choice, 'dietary_notes', ger.dietary_notes
             ))
      from (
        select g.id as id, g.name as name, true as is_primary
        union all
        select c.id, c.name, false from public.guests c where c.primary_guest_id = g.id
      ) b
      join public.guest_event_rsvps ger on ger.guest_id = b.id and ger.invited
      join public.wedding_events e on e.id = ger.event_id and e.is_active
      where coalesce((select enable_smart_rsvp from public.weddings limit 1), false)
    ), '[]'::jsonb)
  from public.guests g
  where g.rsvp_token = p_token;
$$;

grant execute on function public.get_guest_by_rsvp_token(uuid) to anon, authenticated;

-- ── 7. SUBMIT: per-event RSVP (smart mode) ────────────────────────────────────
-- Distinct name (not an overload of submit_rsvp) to avoid resolution ambiguity.
-- The legacy submit_rsvp remains for the flag-OFF single-attendance path.

drop function if exists public.submit_rsvp_events(uuid, text, text, text, text, text, text, text[], jsonb);

create or replace function public.submit_rsvp_events(
  p_token              uuid,
  p_email              text   default '',
  p_message            text   default '',
  p_wants_to_speak     text   default '',
  p_relationship_group text   default '',
  p_friend_subgroup    text   default '',
  p_party              text   default '',
  p_plus_one_names     text[] default '{}',
  p_event_responses    jsonb  default '[]'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_valid_groups  text[] := array['family', 'colleagues', 'friends', 'other', 'complicated', ''];
  v_valid_friends text[] := array['army', 'primary_school', 'secondary_school', 'tertiary', 'university', 'other', 'secret', ''];
  v_valid_parties text[] := array['bride', 'groom', ''];
  v_primary_id    uuid;
  v_party         text;
  v_clean         text[];
  v_invited       uuid[];
  v_invited_all   uuid[];
  v_resp          jsonb;
  v_body_name     text;
  v_event_id      uuid;
  v_status        text;
  v_meal          text;
  v_dietary       text;
  v_target_id     uuid;
  v_requires_meal boolean;
  v_enabled       boolean;
  v_meal_event    uuid;
begin
  -- 1. Resolve the primary + the party side it should be filed under.
  select id,
         case when p_party = any(v_valid_parties) and p_party <> '' then p_party else party end
    into v_primary_id, v_party
  from public.guests where rsvp_token = p_token;

  if v_primary_id is null then
    raise exception 'invalid rsvp token';
  end if;

  -- Reject a malformed payload before iterating (a non-array would otherwise
  -- error inside jsonb_array_elements), then bound its size (cheap DoS guard).
  if jsonb_typeof(coalesce(p_event_responses, '[]'::jsonb)) <> 'array' then
    raise exception 'event responses must be an array';
  end if;
  if jsonb_array_length(coalesce(p_event_responses, '[]'::jsonb)) > 100 then
    raise exception 'too many event responses';
  end if;

  -- Smart-RSVP submit is a no-op unless the feature is enabled (the public form
  -- uses the legacy submit_rsvp when OFF). Load the flag + designated meal event.
  select coalesce(enable_smart_rsvp, false), primary_meal_event_id
    into v_enabled, v_meal_event
  from public.weddings limit 1;
  if not coalesce(v_enabled, false) then
    return;
  end if;

  -- 2. Update the primary's non-event fields (attendance is mirrored from events).
  update public.guests set
    email = case when p_email <> '' then left(p_email, 254) else email end,
    rsvp_message = left(coalesce(p_message, ''), 500),
    wants_to_speak = case when p_wants_to_speak in ('', 'yes', 'no') then p_wants_to_speak else wants_to_speak end,
    relationship_group = case
      when p_relationship_group = any(v_valid_groups) then p_relationship_group
      else relationship_group end,
    friend_subgroup = case
      when p_relationship_group = 'friends' and p_friend_subgroup = any(v_valid_friends) then p_friend_subgroup
      when p_relationship_group = any(v_valid_groups) and p_relationship_group <> 'friends' then ''
      else friend_subgroup end,
    party = case
      when p_party = any(v_valid_parties) and p_party <> '' then p_party else party end
  where id = v_primary_id;

  -- 3. Plus-x reconciliation (same rules as submit_rsvp): trim, dedupe, cap 6.
  select coalesce(array_agg(nm), '{}') into v_clean
  from (
    select distinct left(trim(n), 120) as nm
    from unnest(coalesce(p_plus_one_names, '{}')) as t(n)
    where trim(coalesce(n, '')) <> ''
  ) d;
  if array_length(v_clean, 1) > 6 then
    v_clean := v_clean[1:6];
  end if;

  delete from public.guests
  where primary_guest_id = v_primary_id
    and lower(trim(name)) <> all (select lower(x) from unnest(v_clean) as x);

  update public.guests set party = v_party where primary_guest_id = v_primary_id;

  insert into public.guests (name, primary_guest_id, party, rsvp_status)
  select nm, v_primary_id, v_party, 'pending'
  from unnest(v_clean) as nm
  where lower(trim(nm)) not in (
    select lower(trim(name)) from public.guests where primary_guest_id = v_primary_id
  );

  -- 4. The primary's invited event set. Two views:
  --    v_invited      → ACTIVE invited events, used for materialization + the
  --                     self-elevation guard (matches get_guest_by_rsvp_token's
  --                     read path, so a stale/deactivated event can't be written).
  --    v_invited_all  → ALL invited events (active or not), used only for pruning,
  --                     so a merely deactivated (but still invited) event keeps its
  --                     child rows / response history.
  select coalesce(array_agg(ger.event_id) filter (where e.is_active), '{}'),
         coalesce(array_agg(ger.event_id), '{}')
    into v_invited, v_invited_all
  from public.guest_event_rsvps ger
  join public.wedding_events e on e.id = ger.event_id
  where ger.guest_id = v_primary_id and ger.invited;

  -- 5. Materialize a junction row per child × per active invited event. Seed the
  --    initial status/meal from the child's existing LEGACY RSVP so enrolling a
  --    guest who already answered under the old flow doesn't regress them to
  --    pending via the mirror trigger. `on conflict do nothing` leaves existing
  --    per-event rows untouched (re-submits never re-seed).
  insert into public.guest_event_rsvps (
    guest_id, event_id, invited, status, meal_choice, dietary_notes, responded_at
  )
  select
    c.id,
    e,
    true,
    case when c.rsvp_status in ('confirmed', 'declined') then c.rsvp_status else 'pending' end,
    case when c.rsvp_status = 'confirmed' and v_meal_event = e
         then left(coalesce(c.meal_choice, ''), 60) else '' end,
    case when c.rsvp_status = 'confirmed' and v_meal_event = e
         then left(coalesce(c.dietary_notes, ''), 500) else '' end,
    case when c.rsvp_status in ('confirmed', 'declined') then c.rsvp_at else null end
  from public.guests c
  cross join unnest(v_invited) as e
  where c.primary_guest_id = v_primary_id
  on conflict (guest_id, event_id) do nothing;

  -- 6. Prune child junctions for events the primary is no longer invited to at all
  --    (an un-invite, not a mere deactivation).
  delete from public.guest_event_rsvps
  where guest_id in (select id from public.guests where primary_guest_id = v_primary_id)
    and event_id <> all (v_invited_all);

  -- 7. Apply per-body, per-event responses.
  for v_resp in select value from jsonb_array_elements(coalesce(p_event_responses, '[]'::jsonb))
  loop
    v_body_name := coalesce(v_resp->>'body_name', '');
    begin
      v_event_id := (v_resp->>'event_id')::uuid;
    exception when others then
      continue;  -- malformed event id
    end;

    v_status := coalesce(v_resp->>'status', '');
    if v_status not in ('confirmed', 'declined') then
      continue;  -- ignore pending / invalid
    end if;

    -- Self-elevation guard: only events the party is invited to.
    if not (v_event_id = any(v_invited)) then
      continue;
    end if;

    -- Resolve the target body. The primary is identified by a blank body_name OR
    -- an explicit is_primary flag (get_guest_by_rsvp_token emits the primary with
    -- its own name + is_primary=true, so a round-tripped primary response matches).
    if trim(v_body_name) = '' or coalesce(v_resp->>'is_primary', 'false') = 'true' then
      v_target_id := v_primary_id;
    else
      select id into v_target_id
      from public.guests
      where primary_guest_id = v_primary_id and lower(trim(name)) = lower(trim(v_body_name))
      limit 1;
      if v_target_id is null then
        continue;  -- unknown / de-listed body
      end if;
    end if;

    -- Meal only for a confirmed response on a meal-bearing event.
    select requires_meal into v_requires_meal from public.wedding_events where id = v_event_id;
    v_meal := case
      when v_status = 'confirmed' and coalesce(v_requires_meal, false)
        then left(coalesce(v_resp->>'meal_choice', ''), 60)
      else '' end;
    v_dietary := left(coalesce(v_resp->>'dietary_notes', ''), 500);

    update public.guest_event_rsvps set
      status        = v_status,
      meal_choice   = v_meal,
      dietary_notes = v_dietary,
      responded_at  = now()
    where guest_id = v_target_id and event_id = v_event_id and invited;
  end loop;
end;
$$;

grant execute on function public.submit_rsvp_events(uuid, text, text, text, text, text, text, text[], jsonb)
  to anon, authenticated;

-- ── 8. get_wedding_config — admin + public display config read ────────────────
-- Column order in the returns table MUST match the select list exactly.
--
-- Granted to `anon` (the public RSVP form calls it), so it must expose ONLY
-- public display config. It DELIBERATELY omits the budget/checklist fields:
-- those are internal data served instead by the authenticated, couple-only
-- get_budget_config / get_checklist_config (0006_planning_features.sql). The
-- runsheet column is masked from anon until published (see below).

drop function if exists public.get_wedding_config();

create or replace function public.get_wedding_config()
returns table (
  id                      uuid,
  bride_name              text,
  groom_name              text,
  wedding_date            date,
  venue_name              text,
  venue_address           text,
  ceremony_time           text,
  dinner_time             text,
  tea_ceremony_time       text,
  slug                    text,
  love_story              text,
  dress_code              text,
  hero_image_url          text,
  hero_focal_point        text,
  fun_qa                  jsonb,
  rsvp_deadline           date,
  is_published            boolean,
  meal_options            text,
  getting_there           text,
  theme                   text,
  enable_fun_rsvp_options boolean,
  smoking_notice          text,
  parking_notice          text,
  content_translations    jsonb,
  theme_tokens            jsonb,
  section_photos          jsonb,
  enable_smart_rsvp       boolean,
  primary_meal_event_id   uuid,
  runsheet                jsonb,
  is_runsheet_published   boolean,
  extra_notice            text,
  enable_open_rsvp        boolean,
  enable_photowall        boolean,
  name_order              text
)
language sql
security definer
set search_path = public
as $$
  select
    id,
    bride_name,
    groom_name,
    wedding_date,
    venue_name,
    venue_address,
    to_char(ceremony_time,     'HH24:MI'),
    to_char(dinner_time,       'HH24:MI'),
    to_char(tea_ceremony_time, 'HH24:MI'),
    coalesce(slug, ''),
    coalesce(love_story, ''),
    coalesce(dress_code, ''),
    coalesce(hero_image_url, ''),
    coalesce(hero_focal_point, 'center'),
    coalesce(fun_qa, '[]'::jsonb),
    rsvp_deadline,
    coalesce(is_published, false),
    coalesce(meal_options, ''),
    coalesce(getting_there, ''),
    coalesce(theme, 'minimal'),
    coalesce(enable_fun_rsvp_options, false),
    coalesce(smoking_notice, ''),
    coalesce(parking_notice, ''),
    coalesce(content_translations, '{}'::jsonb),
    coalesce(theme_tokens, '{}'::jsonb),
    coalesce(section_photos, '{}'::jsonb),
    coalesce(enable_smart_rsvp, false),
    primary_meal_event_id,
    -- Draft runsheets are couple-internal coordination data: anon callers get
    -- an empty list until the couple flips the publish toggle. auth.role() is
    -- 'authenticated' for any signed-in account (couple or helper) and
    -- 'anon' / null for the public key alone.
    case
      when coalesce(is_runsheet_published, false)
        or coalesce(auth.role(), '') = 'authenticated'
      then coalesce(runsheet, '[]'::jsonb)
      else '[]'::jsonb
    end,
    coalesce(is_runsheet_published, false),
    coalesce(extra_notice, ''),
    coalesce(enable_open_rsvp, false),
    coalesce(enable_photowall, false),
    coalesce(name_order, 'bride_first')
  from public.weddings
  limit 1;
$$;

-- Stays anon-callable: the PUBLIC RSVP form (RsvpPage.jsx) reads it to render the
-- couple's names/venue/theme and the enable_* flags. It is a read of non-secret
-- display config only (no guest data, and the rsvp/photowall pins are
-- deliberately NOT selected — they are read back only through the couple-only
-- get_open_rsvp_admin_config / get_photowall_admin_config RPCs), so anon read
-- is intentional, not a leak.
grant execute on function public.get_wedding_config() to anon, authenticated;

-- ── 9. upsert_wedding_config — admin write (Wedding Setup), couple-only ───────
-- Security definer bypasses the weddings_write RLS policy, so the role gate
-- lives inside the function (#101). is_helper() FAILS OPEN, so this guard can
-- never block the couple.

-- Superseded historical signatures (each feature appended parameters — a
-- lingering overload would make PostgREST RPC resolution ambiguous).
drop function if exists public.upsert_wedding_config(text, text, date, text, text, text, text);
drop function if exists public.upsert_wedding_config(text, text, date, text, text, text, text, text);
drop function if exists public.upsert_wedding_config(
  text, text, date, text, text, text, text, text, boolean, uuid
);
drop function if exists public.upsert_wedding_config(
  text, text, date, text, text, text, text, text, boolean, uuid, boolean, text
);
drop function if exists public.upsert_wedding_config(
  text, text, date, text, text, text, text, text, boolean, uuid, boolean, text, boolean, text
);

create or replace function public.upsert_wedding_config(
  p_bride_name        text,
  p_groom_name        text,
  p_wedding_date      date,
  p_venue_name        text,
  p_venue_address     text,
  p_ceremony_time     text,
  p_dinner_time       text,
  p_tea_ceremony_time text default null,
  p_enable_smart_rsvp boolean default false,
  p_primary_meal_event_id uuid default null,
  p_enable_open_rsvp  boolean default false,
  p_rsvp_pin          text default '',
  p_enable_photowall  boolean default false,
  p_photowall_pin     text default '',
  p_name_order        text default 'bride_first'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Couple-only: security definer bypasses the weddings_write RLS policy, so
  -- the role gate must live inside the function (same pattern as
  -- upsert_budget_config in 0006).
  if (select public.is_helper()) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  -- The PIN is mandatory whenever open mode is enabled (#126): a blank pin
  -- would leave the form open to anyone who finds the URL.
  if coalesce(p_enable_open_rsvp, false)
     and trim(coalesce(p_rsvp_pin, '')) = '' then
    raise exception 'rsvp pin required';
  end if;

  -- Same invariant for the photowall (#138): uploads must never be open to
  -- anyone who finds the URL.
  if coalesce(p_enable_photowall, false)
     and trim(coalesce(p_photowall_pin, '')) = '' then
    raise exception 'photowall pin required';
  end if;

  insert into public.weddings (
    bride_name, groom_name, wedding_date,
    venue_name, venue_address,
    ceremony_time, dinner_time, tea_ceremony_time,
    enable_smart_rsvp, primary_meal_event_id,
    enable_open_rsvp, rsvp_pin,
    enable_photowall, photowall_pin,
    name_order,
    updated_at
  ) values (
    left(coalesce(p_bride_name, ''), 120),
    left(coalesce(p_groom_name, ''), 120),
    p_wedding_date,
    left(coalesce(p_venue_name, ''), 200),
    left(coalesce(p_venue_address, ''), 500),
    p_ceremony_time::time,
    p_dinner_time::time,
    case when p_tea_ceremony_time = '' then null else p_tea_ceremony_time::time end,
    coalesce(p_enable_smart_rsvp, false),
    p_primary_meal_event_id,
    coalesce(p_enable_open_rsvp, false),
    left(trim(coalesce(p_rsvp_pin, '')), 20),
    coalesce(p_enable_photowall, false),
    left(trim(coalesce(p_photowall_pin, '')), 20),
    -- Clamp rather than trust: an unknown value degrades to the historical
    -- bride-first rendering instead of tripping weddings_name_order_check.
    case when p_name_order = 'groom_first' then 'groom_first' else 'bride_first' end,
    now()
  )
  on conflict ((true)) do update set
    bride_name        = excluded.bride_name,
    groom_name        = excluded.groom_name,
    wedding_date      = excluded.wedding_date,
    venue_name        = excluded.venue_name,
    venue_address     = excluded.venue_address,
    ceremony_time     = excluded.ceremony_time,
    dinner_time       = excluded.dinner_time,
    tea_ceremony_time = excluded.tea_ceremony_time,
    enable_smart_rsvp = excluded.enable_smart_rsvp,
    primary_meal_event_id = excluded.primary_meal_event_id,
    enable_open_rsvp  = excluded.enable_open_rsvp,
    rsvp_pin          = excluded.rsvp_pin,
    enable_photowall  = excluded.enable_photowall,
    photowall_pin     = excluded.photowall_pin,
    name_order        = excluded.name_order,
    updated_at        = now();
end;
$$;

revoke all on function public.upsert_wedding_config(
  text, text, date, text, text, text, text, text, boolean, uuid, boolean, text, boolean, text, text
) from public, anon;
grant execute on function public.upsert_wedding_config(
  text, text, date, text, text, text, text, text, boolean, uuid, boolean, text, boolean, text, text
) to authenticated;

-- ═══ migrations/0005_roles_security.sql ═══

-- 0005_roles_security.sql — role enforcement at the database layer (#92, #99)
--
-- Consolidated from: 0001_init (§RLS guests), 0002_draw_and_submissions
--                    (submissions/receipts policies), 0003_rsvp_seating
--                    (tables policies), 0009_smart_rsvp (event-table policies),
--                    0010_role_enforcement, 0015_guard_config_rpcs (§4 comments),
--                    0016_helper_guest_projection,
--                    0012_dday_helper_features (§2-4: set_guest_angbao_received,
--                    final get_checkin_guests, get_wishes_guests)
--
-- Splits the single `authenticated` Postgres role into two EFFECTIVE roles by
-- JWT email (`app_config` + `is_helper()`, defined in 0001_core.sql):
--   • COUPLE  — full access.
--   • HELPER  — the shared bridal-team account: D-Day check-in only. No insert /
--               update / delete on guests, tables, events, or RSVPs; no access to
--               the financial `submissions` table at all; guest reads go through
--               the `get_checkin_guests()` projection (RLS cannot hide columns).
--
-- FAIL-OPEN by design: if the helper email is not configured, EVERYONE keeps full
-- access — zero lockout risk to the couple. The couple can NEVER be classified as
-- a helper, even under a misconfigured or erroring config row.
--
-- This file is the single home of the RLS policies for guests / tables /
-- wedding_events / guest_event_rsvps / submissions and the receipts bucket —
-- the final state, not the 0001/0003/0009 `using (true)` originals.

-- ── 1. guests ─────────────────────────────────────────────────────────────────
-- SELECT couple-only (#99): the helper's D-Day reads route through the
-- get_checkin_guests() projection below, which omits couple-only columns
-- (notes, angbao_*, rsvp_token, contact details).

-- Remove the legacy wide-open policy if a previous deployment created it.
drop policy if exists "public"          on public.guests;
drop policy if exists "helpers_select"  on public.guests;
drop policy if exists "helpers_insert"  on public.guests;
drop policy if exists "helpers_update"  on public.guests;
drop policy if exists "helpers_delete"  on public.guests;
create policy "helpers_select" on public.guests
  for select to authenticated using (not (select public.is_helper()));
create policy "helpers_insert" on public.guests
  for insert to authenticated with check (not (select public.is_helper()));
create policy "helpers_update" on public.guests
  for update to authenticated using (not (select public.is_helper())) with check (not (select public.is_helper()));
create policy "helpers_delete" on public.guests
  for delete to authenticated using (not (select public.is_helper()));

-- ── 2. tables (seating) — helper is read-only ─────────────────────────────────
drop policy if exists "helpers_select" on public.tables;
drop policy if exists "helpers_insert" on public.tables;
drop policy if exists "helpers_update" on public.tables;
drop policy if exists "helpers_delete" on public.tables;
create policy "helpers_select" on public.tables
  for select to authenticated using (true);
create policy "helpers_insert" on public.tables
  for insert to authenticated with check (not (select public.is_helper()));
create policy "helpers_update" on public.tables
  for update to authenticated using (not (select public.is_helper())) with check (not (select public.is_helper()));
create policy "helpers_delete" on public.tables
  for delete to authenticated using (not (select public.is_helper()));

-- ── 3. wedding_events — helper is read-only (D-Day timeline must render) ──────
drop policy if exists "helpers_select" on public.wedding_events;
drop policy if exists "helpers_insert" on public.wedding_events;
drop policy if exists "helpers_update" on public.wedding_events;
drop policy if exists "helpers_delete" on public.wedding_events;
create policy "helpers_select" on public.wedding_events
  for select to authenticated using (true);
create policy "helpers_insert" on public.wedding_events
  for insert to authenticated with check (not (select public.is_helper()));
create policy "helpers_update" on public.wedding_events
  for update to authenticated using (not (select public.is_helper())) with check (not (select public.is_helper()));
create policy "helpers_delete" on public.wedding_events
  for delete to authenticated using (not (select public.is_helper()));

-- ── 4. guest_event_rsvps — couple-only (reads AND writes) ─────────────────────
-- SELECT couple-only (#99): hiding guests.meal_choice/dietary_notes would be
-- pointless while this table stays helper-readable — its rows carry per-(guest,
-- event) meal_choice/dietary_notes keyed by guest_id, which joins straight back
-- to the projection's `id`. No helper view reads it, and a denied select
-- returns an empty array, so a helper session degrades gracefully.
drop policy if exists "helpers_select" on public.guest_event_rsvps;
drop policy if exists "helpers_insert" on public.guest_event_rsvps;
drop policy if exists "helpers_update" on public.guest_event_rsvps;
drop policy if exists "helpers_delete" on public.guest_event_rsvps;
create policy "helpers_select" on public.guest_event_rsvps
  for select to authenticated using (not (select public.is_helper()));
create policy "helpers_insert" on public.guest_event_rsvps
  for insert to authenticated with check (not (select public.is_helper()));
create policy "helpers_update" on public.guest_event_rsvps
  for update to authenticated using (not (select public.is_helper())) with check (not (select public.is_helper()));
create policy "helpers_delete" on public.guest_event_rsvps
  for delete to authenticated using (not (select public.is_helper()));

-- ── 5. submissions (financial: ang-bao amounts + receipts) ────────────────────
-- Helper gets NO access. Anonymous guests may ONLY insert a fresh, unmatched,
-- pending row — they cannot read it back, edit it, approve it, or see anyone
-- else's. This is the only public table write in the whole app.
drop policy if exists "anon_insert_submission" on public.submissions;
drop policy if exists "helpers_all_submissions" on public.submissions;
create policy "anon_insert_submission" on public.submissions
  for insert to anon
  with check (status = 'pending' and matched_guest_id is null);
create policy "helpers_all_submissions" on public.submissions
  for all to authenticated
  using (not (select public.is_helper())) with check (not (select public.is_helper()));

-- ── 6. receipts storage bucket (private) ──────────────────────────────────────
-- Holds ang-bao receipt images — the same financial confidentiality tier as
-- `submissions`. anon: upload only (no select/list/update/delete). Reads are
-- couple-only (signed URLs), matching the submissions table denial.
drop policy if exists "receipts_anon_insert" on storage.objects;
create policy "receipts_anon_insert" on storage.objects
  for insert to anon
  with check (bucket_id = 'receipts');

drop policy if exists "receipts_auth_select" on storage.objects;
create policy "receipts_auth_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'receipts' and not (select public.is_helper()));

-- ── 7. set_guest_checkin RPC ──────────────────────────────────────────────────
-- The helper's main D-Day guest write. (The lucky-draw flow also writes one guest
-- column via the pre-existing `assign_draw_number` security-definer RPC.) This one
-- covers check-in. SECURITY DEFINER bypasses the helper's
-- now-denied UPDATE on `guests`, but the body can ONLY touch the two check-in
-- columns — no dynamic SQL, parameterised id, search_path pinned. Returns the
-- server `checked_in_at` so the optimistic client reconciles the exact timestamp.
-- Granted to `authenticated` (both roles) so check-in is a single client code path.
create or replace function public.set_guest_checkin(p_guest_id uuid, p_checked_in boolean)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_at timestamptz;
begin
  update public.guests
     set checked_in    = p_checked_in,
         checked_in_at = case when p_checked_in then now() else null end
   where id = p_guest_id
  returning checked_in_at into v_at;
  return v_at;  -- null when no such guest, or when un-checking
end;
$$;

revoke all on function public.set_guest_checkin(uuid, boolean) from public;
grant execute on function public.set_guest_checkin(uuid, boolean) to authenticated;

-- ── 8. get_checkin_guests — helper-safe D-Day projection (#99) ────────────────
-- Column set = what the helper UI consumes (guest cards, tables view, search):
--   • rsvp_status is REQUIRED — the D-Day list filters on `confirmed`.
--   • primary_guest_id is REQUIRED — the header stats count primaries via
--     `!g.primary_guest_id`; without it every plus-one would inflate the
--     helper's headcounts. It is only the parent-row FK, not sensitive.
--   • draw_number stays: the lucky draw is a helper-run D-Day activity
--     (assign_draw_number is helper-callable) and `#123` search needs it.
--   • Everything else (notes, angbao_*, rsvp_token, email, phone, dietary,
--     meal/plus-one/grouping fields, timestamps) is omitted.
-- All rows are returned (not just confirmed) so the "Arrived x/y" stat keeps
-- its meaning; filtering stays client-side. Ordered by name for parity with
-- the couple's `sb.select("guests")`.
-- The merged check-in + angbao dashboard (#151) shows the angbao-received
-- BOOLEAN to helpers. angbao_amount and every other couple-only column
-- (notes, rsvp_token, contact details, …) stay OUT of the projection.
drop function if exists public.get_checkin_guests();
create function public.get_checkin_guests()
returns table (
  id               uuid,
  name             text,
  table_number     text,
  rsvp_status      text,
  checked_in       boolean,
  checked_in_at    timestamptz,
  is_vip           boolean,
  party            text,
  draw_number      int,
  primary_guest_id uuid,
  angbao_given     boolean
)
language sql
stable
security definer
set search_path = public
as $$
  -- Columns are alias-qualified so they can never collide with the
  -- `returns table` output names.
  select g.id, g.name, g.table_number, g.rsvp_status, g.checked_in,
         g.checked_in_at, g.is_vip, g.party, g.draw_number, g.primary_guest_id,
         g.angbao_given
  from public.guests g
  order by g.name asc;
$$;

revoke all on function public.get_checkin_guests() from public, anon;
grant execute on function public.get_checkin_guests() to authenticated;

comment on function public.get_checkin_guests() is
  'Helper-safe guest projection for D-Day (check-in list, tables, lucky draw, angbao-received flag since #151). RLS cannot hide columns, so the helper''s guests reads route through this instead of a direct select (#99). Keep couple-only columns (notes, angbao_amount, rsvp_token, contact details) OUT of this projection.';

-- ── 8b. set_guest_angbao_received (#151) ──────────────────────────────────────
-- The D-Day Guest List and Angbao Tracker merge into one dashboard, and
-- helpers (reception desk) may mark whether a guest's angbao was received —
-- the boolean ONLY. One atomic call:
--   * received=true  → sets angbao_given, auto-checks the guest in (a guest
--     handing over an angbao is by definition present; checked_in_at is only
--     stamped if not already set), and mints the lowest free lucky-draw number
--     (assign_draw_number, 0001_core.sql).
--   * received=false → clears the flag, zeroes the amount (same semantic as the
--     couple's old toggle — an unmarked angbao has no countable amount), and
--     releases the draw number back to the pool (release_draw_number,
--     0001_core.sql). The guest STAYS checked in: un-receiving says nothing
--     about presence.
-- Returns the resulting draw_number + checked_in_at so the client can reconcile
-- its optimistic update with server truth.
drop function if exists public.set_guest_angbao_received(uuid, boolean);
create function public.set_guest_angbao_received(p_guest_id uuid, p_received boolean)
returns table (draw_number int, checked_in_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_received then
    update public.guests g
      set angbao_given  = true,
          checked_in    = true,
          checked_in_at = coalesce(g.checked_in_at, now())
      where g.id = p_guest_id;
    perform public.assign_draw_number(p_guest_id);
  else
    update public.guests g
      set angbao_given  = false,
          angbao_amount = 0
      where g.id = p_guest_id;
    perform public.release_draw_number(p_guest_id);
  end if;
  return query
    select g.draw_number, g.checked_in_at
    from public.guests g
    where g.id = p_guest_id;
end;
$$;

revoke all on function public.set_guest_angbao_received(uuid, boolean) from public, anon;
grant execute on function public.set_guest_angbao_received(uuid, boolean) to authenticated;

comment on function public.set_guest_angbao_received(uuid, boolean) is
  'Intentionally helper-callable (#151): toggles the angbao-received boolean, auto-checks-in and mints/releases the lucky-draw number. Touches no financial data beyond zeroing the amount of an UNMARKED angbao — it can never set or reveal an amount. Do not add an is_helper() gate.';

-- ── 8c. get_wishes_guests (#149) ──────────────────────────────────────────────
-- Wishes Wrapped (and its /wishes-wrapped presentation) is driven by guests'
-- RSVP well-wish messages — columns the helper deliberately cannot read via
-- get_checkin_guests. This dedicated read-only projection exposes EXACTLY the
-- fields the Wrapped charts consume and nothing else: no contact details,
-- notes, tokens, or financial columns. Granted to authenticated only — the
-- messages are shown on a projector at the event, but they are still not for
-- the anonymous public RSVP surface.
drop function if exists public.get_wishes_guests();
create function public.get_wishes_guests()
returns table (
  id                 uuid,
  name               text,
  party              text,
  relationship_group text,
  rsvp_status        text,
  rsvp_message       text
)
language sql
stable
security definer
set search_path = public
as $$
  -- Alias-qualified so columns can never collide with the output names.
  select g.id, g.name, g.party, g.relationship_group, g.rsvp_status, g.rsvp_message
  from public.guests g
  order by g.name asc;
$$;

revoke all on function public.get_wishes_guests() from public, anon;
grant execute on function public.get_wishes_guests() to authenticated;

comment on function public.get_wishes_guests() is
  'Intentionally helper-callable (#149): read-only wishes projection for the D-Day Wishes Wrapped presentation. Exposes name/side/relationship-group/RSVP status/well-wish message only — keep contact details, notes, tokens and financial columns OUT.';

-- ── 8d. get_wedding_floorplans — helper-safe floorplans projection ────────────
-- weddings_select is couple-only (0003 §2), so the helper cannot read the
-- weddings row at all. The D-Day floorplan/seating view still needs the
-- floorplan snapshots (#162), so expose ONLY that column through a
-- security-definer projection — RLS cannot hide columns, which is the same
-- rationale as get_checkin_guests above. Not granted to anon: floorplans are
-- deliberately kept out of the anon-granted get_wedding_config so they never
-- ship to the public page.
drop function if exists public.get_wedding_floorplans();
create function public.get_wedding_floorplans()
returns table (
  floorplans jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  -- Column is alias-qualified so it can never collide with the `returns table`
  -- output name. weddings is a singleton (one row), so limit 1 is exact.
  select w.floorplans
  from public.weddings w
  limit 1;
$$;

revoke all on function public.get_wedding_floorplans() from public, anon;
grant execute on function public.get_wedding_floorplans() to authenticated;

comment on function public.get_wedding_floorplans() is
  'Helper-safe projection of the singleton weddings row exposing ONLY floorplans (#162), so the D-Day helper seating/floorplan view keeps working after weddings_select was restricted to the couple. RLS cannot hide columns, so the helper reads floorplans through this instead of a direct select. Keep couple-only columns (overall_budget_cap, budget_categories, checklist, rsvp_pin, photowall_pin) OUT — and do NOT grant to anon (get_wedding_config stays floorplan-free).';

-- ── 9. Audit trail: security-definer write RPCs that stay open to the helper ──
-- Reviewed alongside #101. Every other client-callable security-definer write
-- is either gated (upsert_wedding_config / upsert_wedding_page / upsert_runsheet
-- / upsert_budget_config / upsert_checklist_config / upsert_floorplans) or part
-- of the anon RSVP surface by design (submit_rsvp*). The helper's sanctioned
-- D-Day writes intentionally carry NO is_helper() gate: set_guest_checkin
-- (below), set_guest_angbao_received (§8b), and the lucky-draw pair
-- assign_draw_number / release_draw_number (commented in 0001_core.sql).
comment on function public.set_guest_checkin(uuid, boolean) is
  'Intentionally helper-callable: the helper''s one sanctioned guest write (D-Day check-in). Do not add an is_helper() gate.';

-- ═══ migrations/0006_planning_features.sql ═══

-- 0006_planning_features.sql — vendors/budget, runsheet, planning checklist
--
-- Consolidated from: 0011_vendors_budget, 0013_runsheet, 0014_planning_checklist,
--                    0015_guard_config_rpcs (§3 budget grants),
--                    0017_guard_runsheet (§1 upsert_runsheet + §3 comment),
--                    0018_checklist_reminders,
--                    0013_floorplans (§2 upsert_floorplans; the weddings
--                    column lives in 0003_weddings_page.sql)
--
-- The weddings columns these features live on (overall_budget_cap,
-- budget_categories, runsheet, is_runsheet_published, checklist) are created
-- with the table in 0003_weddings_page.sql; this file holds the vendors table
-- and the feature RPCs at their final, couple-gated bodies.
--
-- One intentional hardening over the original 0014: the checklist RPCs now get
-- the same `revoke ... from public, anon` the budget RPCs received in 0015 —
-- 0014 only ran `grant ... to authenticated`, which left the default PUBLIC
-- execute grant in place, so the anon key alone could read AND overwrite the
-- checklist (is_helper() is false for an unauthenticated caller). Same hole
-- class as #101.

-- ── 1. vendors table ──────────────────────────────────────────────────────────
-- Statuses: 'enquiring' (exploring/quoted, not committed) | 'booked' (committed).
-- is_fully_paid overrides milestone totals when the vendor is fully settled.

create table if not exists public.vendors (
  id            uuid        primary key default gen_random_uuid(),
  category_key  text        not null default ''   check (char_length(category_key) <= 80),
  company_name  text        not null               check (char_length(company_name) between 1 and 200),
  contact_name  text        not null default ''   check (char_length(contact_name) <= 120),
  phone         text        not null default ''   check (char_length(phone) <= 30),
  email         text        not null default ''   check (char_length(email) <= 200),
  website       text        not null default ''   check (char_length(website) <= 500),
  notes         text        not null default ''   check (char_length(notes) <= 2000),
  status        text        not null default 'enquiring'
                            check (status in ('enquiring', 'booked')),
  quoted_price  numeric     not null default 0    check (quoted_price >= 0 and quoted_price <= 100000000),
  is_fully_paid boolean     not null default false,
  milestones    jsonb       not null default '[]'::jsonb,
  arrival_time  time,
  key_dates     jsonb       not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'vendors_milestones_size'
  ) then
    alter table public.vendors
      add constraint vendors_milestones_size
      check (pg_column_size(milestones) < 100000);
  end if;
end $$;

-- Idempotent column/constraint fixes (for DBs where the table already existed):

-- quoted_price (added after initial deploy)
alter table public.vendors
  add column if not exists quoted_price numeric not null default 0
    check (quoted_price >= 0 and quoted_price <= 100000000);

-- is_fully_paid (added when Paid In Full status was replaced by this checkbox)
alter table public.vendors
  add column if not exists is_fully_paid boolean not null default false;

-- Migrate old status values and replace the check constraint.
-- DROP first so the UPDATE can write 'enquiring' without violating the old constraint.
alter table public.vendors drop constraint if exists vendors_status_check;
update public.vendors set status = 'enquiring' where status in ('enquired', 'quoted', 'paid');
alter table public.vendors
  add constraint vendors_status_check check (status in ('enquiring', 'booked'));

-- Reuse the set_updated_at trigger function defined in 0001_core.sql.
drop trigger if exists vendors_set_updated_at on public.vendors;
create trigger vendors_set_updated_at
  before update on public.vendors
  for each row execute function public.set_updated_at();

-- ── 2. RLS for vendors ────────────────────────────────────────────────────────
-- Vendor/budget data is financial — the same confidentiality tier as `submissions`.
-- Reads stay open to any authenticated user (RLS filters rows, not columns, and the
-- Budget tab is UI-gated to the couple), but INSERT/UPDATE/DELETE are couple-only
-- via public.is_helper() (0001_core.sql). Anon has no policy at all.

alter table public.vendors enable row level security;

drop policy if exists "vendors_select" on public.vendors;
create policy "vendors_select" on public.vendors
  for select to authenticated using (true);

drop policy if exists "vendors_insert" on public.vendors;
create policy "vendors_insert" on public.vendors
  for insert to authenticated with check (not (select public.is_helper()));

drop policy if exists "vendors_update" on public.vendors;
create policy "vendors_update" on public.vendors
  for update to authenticated
  using (not (select public.is_helper())) with check (not (select public.is_helper()));

drop policy if exists "vendors_delete" on public.vendors;
create policy "vendors_delete" on public.vendors
  for delete to authenticated using (not (select public.is_helper()));

-- ── 3. get_budget_config — authenticated, couple-only budget read ─────────────
-- The admin Budget tab reads the couple's cap + category allocations here instead
-- of via get_wedding_config, so anon never receives budget data. Gated to the
-- couple (is_helper() → no rows) to match the couple-only vendor/weddings writes.
drop function if exists public.get_budget_config();

create or replace function public.get_budget_config()
returns table (
  overall_budget_cap numeric,
  budget_categories  jsonb
)
language sql
security definer
set search_path = public
as $$
  select
    coalesce(overall_budget_cap, 0),
    coalesce(budget_categories, '[]'::jsonb)
  from public.weddings
  where not (select public.is_helper())
  limit 1;
$$;

-- Strip the implicit PUBLIC execute grant (Postgres grants EXECUTE on new
-- functions to PUBLIC by default, and revoking from a specific role never
-- removes a PUBLIC grant) — otherwise the anon key alone could call this.
revoke all on function public.get_budget_config() from public, anon;
grant execute on function public.get_budget_config() to authenticated;

-- ── 4. upsert_budget_config — couple-only budget write ────────────────────────
-- Separate from upsert_wedding_config so saving budget caps never risks
-- blanking the core wedding event fields.

create or replace function public.upsert_budget_config(
  p_overall_budget_cap  numeric,
  p_budget_categories   jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- security definer bypasses RLS, so the couple-only gate must be enforced here
  -- too — otherwise a helper could call this RPC directly and mutate the budget,
  -- defeating the `not is_helper()` write policies on vendors/weddings.
  if (select public.is_helper()) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  insert into public.weddings (
    bride_name, groom_name,
    overall_budget_cap, budget_categories,
    updated_at
  ) values (
    '', '',
    coalesce(p_overall_budget_cap, 0),
    coalesce(p_budget_categories, '[]'::jsonb),
    now()
  )
  on conflict ((true)) do update set
    overall_budget_cap = coalesce(p_overall_budget_cap, public.weddings.overall_budget_cap),
    budget_categories  = coalesce(p_budget_categories,  public.weddings.budget_categories),
    updated_at         = now();
end;
$$;

revoke all on function public.upsert_budget_config(numeric, jsonb) from public, anon;
grant execute on function public.upsert_budget_config(numeric, jsonb) to authenticated;

-- ── 5. upsert_runsheet — couple-only runsheet write ───────────────────────────
-- Security definer bypasses the weddings_write RLS policy, so the role gate
-- lives inside the function; grants are authenticated-only (the anon key must
-- not be able to overwrite the couple's wedding-day runsheet).

drop function if exists public.upsert_runsheet(jsonb, boolean);

create or replace function public.upsert_runsheet(
  p_runsheet              jsonb,
  p_is_runsheet_published boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Couple-only: security definer bypasses the weddings_write RLS policy, so
  -- the role gate must live inside the function (same pattern as the other
  -- upsert_* config RPCs).
  if (select public.is_helper()) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  insert into public.weddings (bride_name, groom_name, runsheet, is_runsheet_published, updated_at)
  values ('', '', coalesce(p_runsheet, '[]'::jsonb), coalesce(p_is_runsheet_published, false), now())
  on conflict ((true)) do update set
    runsheet              = coalesce(excluded.runsheet, '[]'::jsonb),
    is_runsheet_published = coalesce(excluded.is_runsheet_published, false),
    updated_at            = now();
end;
$$;

revoke all on function public.upsert_runsheet(jsonb, boolean) from public, anon;
grant execute on function public.upsert_runsheet(jsonb, boolean) to authenticated;

-- ── 6. get_public_runsheet — public /runsheet/:slug page ──────────────────────
-- The runsheet header prints the couple names, so it needs the order too.

drop function if exists public.get_public_runsheet(text);

create or replace function public.get_public_runsheet(p_slug text)
returns table (
  bride_name            text,
  groom_name            text,
  wedding_date          date,
  venue_name            text,
  runsheet              jsonb,
  is_runsheet_published boolean,
  name_order            text
)
language sql
security definer
set search_path = public
as $$
  select
    bride_name,
    groom_name,
    wedding_date,
    coalesce(venue_name, ''),
    coalesce(runsheet, '[]'::jsonb),
    coalesce(is_runsheet_published, false),
    coalesce(name_order, 'bride_first')
  from public.weddings
  where slug = p_slug
    and coalesce(is_runsheet_published, false) = true
  limit 1;
$$;

grant execute on function public.get_public_runsheet(text) to anon, authenticated;

comment on function public.get_public_runsheet(text) is
  'Intentionally anon-callable: read-only, published-runsheets-only surface for the public /runsheet/:slug page. Do not add an is_helper() gate.';

-- ── 7. get_checklist_config — authenticated, couple-only read ─────────────────
-- Mirrors get_budget_config: served separately from get_wedding_config so anon
-- never receives checklist data.
--
-- Task shape: { id, text, category, dueOffsetDays, assignee, done,
--               reminders: [{ id, offsetDays }] }
--   dueOffsetDays is days relative to weddings.wedding_date (negative = before)
--   so deadlines recompute automatically when the wedding date changes.
--   assignee is 'both' | 'bride' | 'groom'.

drop function if exists public.get_checklist_config();

create or replace function public.get_checklist_config()
returns table (
  checklist jsonb
)
language sql
security definer
set search_path = public
as $$
  select coalesce(checklist, '[]'::jsonb)
  from public.weddings
  where not (select public.is_helper())
  limit 1;
$$;

revoke all on function public.get_checklist_config() from public, anon;
grant execute on function public.get_checklist_config() to authenticated;

-- ── 8. upsert_checklist_config — couple-only write ────────────────────────────

create or replace function public.upsert_checklist_config(
  p_checklist jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- security definer bypasses RLS, so the couple-only gate must be enforced here
  -- too — otherwise a helper could call this RPC directly and mutate the checklist.
  if (select public.is_helper()) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  insert into public.weddings (bride_name, groom_name, checklist, updated_at)
  values ('', '', coalesce(p_checklist, '[]'::jsonb), now())
  on conflict ((true)) do update set
    checklist  = coalesce(excluded.checklist, '[]'::jsonb),
    updated_at = now();
end;
$$;

revoke all on function public.upsert_checklist_config(jsonb) from public, anon;
grant execute on function public.upsert_checklist_config(jsonb) to authenticated;

-- ── 9. Checklist reminder log — dedup store for reminder emails (#113) ────────
-- Reminder *config* lives inside weddings.checklist: each task may carry
-- `reminders: [{ id, offsetDays }]`, offsetDays relative to the task's due date.
-- Sent *state* lives here, written only by the send-reminders cron via the
-- service-role client. Keeping the two stores' writers disjoint (client writes
-- the JSONB config, cron writes log rows) means a stale admin tab re-saving the
-- whole checklist array can never wipe sent-state and trigger duplicate emails.
--
-- No FK: task/reminder ids live inside the JSONB, so there is nothing to
-- reference. Rows for deleted tasks/reminders are harmless orphans at
-- singleton-wedding scale — deliberately not pruned; the cron could clean
-- them up later if it ever matters.

create table if not exists public.checklist_reminder_log (
  task_id     uuid not null,
  reminder_id uuid not null,
  sent_at     timestamptz not null default now(),
  -- Composite PK doubles as the dedup lookup index and makes the cron's
  -- bulk upsert (ignoreDuplicates) idempotent on retry.
  primary key (task_id, reminder_id)
);

-- Deny-by-default: RLS on with no policies. Only the cron's service-role
-- client (which bypasses RLS) reads or writes this table — anon and
-- authenticated get nothing. The UI shows reminder config, not send
-- history, so no client-facing RPC is needed.
alter table public.checklist_reminder_log enable row level security;

-- Explicit grant: service_role bypasses RLS but still needs table
-- privileges, and newer Supabase environments no longer give service_role
-- default DML on public tables (verified on supabase CLI 2.109: new tables
-- come up with only TRUNCATE/REFERENCES/TRIGGER for service_role). Without
-- this the cron's dedup reads/writes fail with 42501.
grant select, insert on public.checklist_reminder_log to service_role;

-- ── 10. upsert_floorplans — couple-only floorplans write (#162) ───────────────
-- The couple uploads floorplan/layout snapshot images (venue floorplan, stage
-- layout, …) for day-of verification; the helper views them read-only via the
-- weddings_select policy (0003). Images live in the PUBLIC wedding-photos
-- bucket under the floorplans/ prefix (couple-only writes per the 0003
-- policies); this RPC persists the metadata array (weddings.floorplans, 0003).
-- Security definer bypasses the weddings_write RLS policy, so the role gate
-- lives inside the function; grants are authenticated-only (the anon key must
-- not be able to overwrite the couple's floorplans). Same pattern as
-- upsert_runsheet (§5).

drop function if exists public.upsert_floorplans(jsonb);

create or replace function public.upsert_floorplans(p_floorplans jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select public.is_helper()) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  insert into public.weddings (bride_name, groom_name, floorplans, updated_at)
  values ('', '', coalesce(p_floorplans, '[]'::jsonb), now())
  on conflict ((true)) do update set
    floorplans = coalesce(excluded.floorplans, '[]'::jsonb),
    updated_at = now();
end;
$$;

revoke all on function public.upsert_floorplans(jsonb) from public, anon;
grant execute on function public.upsert_floorplans(jsonb) to authenticated;

-- ═══ migrations/0008_open_rsvp.sql ═══

-- ─────────────────────────────────────────────────────────────────────────────
-- 0008_open_rsvp.sql — open RSVP self-registration (#126)
--
-- Consolidated from: 0009_open_rsvp (round-3 consolidation; the weddings
-- columns it added — enable_open_rsvp, rsvp_pin — now live in
-- 0003_weddings_page.sql, and its get_wedding_config / upsert_wedding_config
-- recreations are subsumed by the final bodies in 0004_smart_rsvp.sql).
--
-- Adds an opt-in mode where guests are NOT cross-checked against the guest
-- list: they type their name free-text on the public RSVP form and a guest
-- row is created for them. The mode is gated by a mandatory PIN chosen by the
-- couple (shared on the invitation), verified server-side — the pin value is
-- never exposed to anon callers. Hosts cross-check self-registered guests
-- (flagged via guests.self_registered) after the deadline.
--
-- Idempotent: guarded column add; touched functions are dropped and recreated.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. guests.self_registered ─────────────────────────────────────────────────
alter table public.guests
  add column if not exists self_registered boolean not null default false;

-- ── 2. Failed-PIN attempt log (brute-force rate limit) ────────────────────────
-- Single-tenant, so a global sliding window is enough: after 20 wrong PINs in
-- 15 minutes the form locks for everyone until attempts age out. A determined
-- attacker can at most lock the open form (annoying), not brute-force a PIN
-- (10k 4-digit combinations would take weeks at 20 tries / 15 min).
-- RLS with no policies: only the security-definer RPC (owner) touches it.
create table if not exists public.open_rsvp_pin_attempts (
  id           bigint generated always as identity primary key,
  attempted_at timestamptz not null default now()
);
alter table public.open_rsvp_pin_attempts enable row level security;

-- ── 3. register_open_rsvp — anon, finds-or-creates a guest, returns its token ─
-- Called by the public form at submit time; the returned rsvp_token then feeds
-- the existing submit_rsvp / submit_rsvp_events flow unchanged. Idempotent:
-- the same cleaned name always resolves to the same guest row (re-submissions
-- update instead of duplicating, and retries after a failed submit are safe).
--
-- Returns jsonb — {'token': uuid} on success, {'error': code} for PIN failures.
-- PIN failures are RETURNED rather than RAISED on purpose: an exception would
-- roll back the attempt-log insert and the rate limit above would never
-- accumulate. Config errors (disabled / bad name / row cap) still raise.
--
-- Name-reuse note: matching an existing primary guest by name hands back that
-- guest's real token. That is the same surface the long-standing anon
-- find_guest_by_name RPC already exposes WITHOUT any PIN (type a name, get the
-- token), so open mode is strictly tighter — and reuse is what keeps
-- re-submissions from duplicating pre-invited guests who use the open form.

drop function if exists public.register_open_rsvp(text, text);

create function public.register_open_rsvp(p_name text, p_pin text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean;
  v_smart   boolean;
  v_pin     text;
  v_name    text;
  v_id      uuid;
  v_token   uuid;
begin
  select coalesce(w.enable_open_rsvp, false),
         coalesce(w.enable_smart_rsvp, false),
         trim(coalesce(w.rsvp_pin, ''))
    into v_enabled, v_smart, v_pin
    from public.weddings w
    limit 1;

  -- The PIN is mandatory for open mode; enabled-with-blank-pin (only reachable
  -- by editing the row outside upsert_wedding_config) fails closed.
  if not coalesce(v_enabled, false) or v_pin = '' then
    raise exception 'open rsvp disabled';
  end if;

  if (select count(*) from public.open_rsvp_pin_attempts
      where attempted_at > now() - interval '15 minutes') >= 20 then
    return jsonb_build_object('error', 'too_many_attempts');
  end if;

  if trim(coalesce(p_pin, '')) <> v_pin then
    delete from public.open_rsvp_pin_attempts
      where attempted_at < now() - interval '1 day';
    insert into public.open_rsvp_pin_attempts default values;
    return jsonb_build_object('error', 'invalid_pin');
  end if;

  v_name := left(trim(coalesce(p_name, '')), 120);
  if char_length(v_name) < 1 then
    raise exception 'invalid name';
  end if;

  -- Reuse an existing primary guest with the same cleaned name
  -- (case-insensitive) instead of inserting a duplicate.
  select g.id, g.rsvp_token
    into v_id, v_token
    from public.guests g
   where g.primary_guest_id is null
     and lower(trim(g.name)) = lower(v_name)
   order by g.created_at
   limit 1;

  if v_id is null then
    -- Cheap abuse guard on top of the PIN: cap total self-registered rows.
    if (select count(*) from public.guests where self_registered) >= 1000 then
      raise exception 'guest limit reached';
    end if;

    insert into public.guests (name, self_registered)
    values (v_name, true)
    returning id, rsvp_token into v_id, v_token;
  end if;

  -- Smart mode: a self-registered guest is invited to all active events so
  -- submit_rsvp_events accepts their answers. Only when the guest has no
  -- invitation rows at all — a matched pre-invited guest keeps the couple's
  -- curated set. Per the enrollment contract (0004 §2), seed status/meal from
  -- the guest's legacy answer so the mirror trigger can't regress a
  -- previously-confirmed guest to pending.
  if v_smart and not exists (
    select 1 from public.guest_event_rsvps ger where ger.guest_id = v_id
  ) then
    insert into public.guest_event_rsvps
      (guest_id, event_id, invited, status, meal_choice, responded_at)
    select v_id, e.id, true, g.rsvp_status, g.meal_choice, g.rsvp_at
      from public.wedding_events e
     cross join public.guests g
     where e.is_active and g.id = v_id
    on conflict (guest_id, event_id) do nothing;
  end if;

  return jsonb_build_object('token', v_token);
end;
$$;

-- Anon-callable by design: it exposes nothing beyond a token for the caller's
-- own typed name (strictly less than find_guest_by_name reveals, and only
-- behind the PIN), and every write it performs is bounded and sanitized.
revoke all on function public.register_open_rsvp(text, text) from public;
grant execute on function public.register_open_rsvp(text, text) to anon, authenticated;

-- ── 4. get_open_rsvp_admin_config — couple-only pin readback ──────────────────
-- Mirrors get_budget_config (0006): served separately from get_wedding_config
-- so anon (and the helper) can never see the pin; the couple needs it to
-- pre-fill the Wedding Setup form.
drop function if exists public.get_open_rsvp_admin_config();

create function public.get_open_rsvp_admin_config()
returns table (rsvp_pin text)
language sql
security definer
set search_path = public
as $$
  select coalesce(rsvp_pin, '')
  from public.weddings
  where not (select public.is_helper())
  limit 1;
$$;

revoke all on function public.get_open_rsvp_admin_config() from public, anon;
grant execute on function public.get_open_rsvp_admin_config() to authenticated;

-- ═══ migrations/0009_photowall.sql ═══

-- ─────────────────────────────────────────────────────────────────────────────
-- 0009_photowall.sql — guest photowall on the public wedding page (#138)
--
-- Consolidated from: 0011_photowall (round-3 consolidation; the weddings
-- columns it added — enable_photowall, photowall_pin — now live in
-- 0003_weddings_page.sql, its get_public_wedding recreation is subsumed by the
-- final body there, and its get_wedding_config / upsert_wedding_config
-- recreations by the final bodies in 0004_smart_rsvp.sql).
--
-- Guests upload photos from their phones on /wedding/:slug; the files live in
-- EXTERNAL object storage (Cloudflare R2 or Vercel Blob — see
-- api/_lib/photoStorage/), only the metadata rows live here. Uploads are gated
-- by a couple-chosen PIN (like the open-RSVP pin: a shared low-entropy secret
-- printed on the invitation, verified server-side, never exposed to anon).
--
-- Trust model: anon has NO policies and NO direct write path on
-- photowall_photos. Guest writes go browser → /api/photowall (Vercel fn) →
-- service-role-only RPCs below; anon reads go through get_photowall_photos,
-- which exposes only live rows. The couple moderates via plain RLS
-- (hide/unhide = table update; delete = the API so the storage object dies too).
--
-- Idempotent: guarded creates; touched functions are dropped and recreated.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. Photo metadata ─────────────────────────────────────────────────────────
-- status: 'pending' = grant issued, upload not yet confirmed (invisible;
-- pruned after a day); 'live' = visible on the public page; 'hidden' =
-- moderated away by the couple (object still exists — delete is the true
-- removal).
create table if not exists public.photowall_photos (
  id            uuid primary key default gen_random_uuid(),
  object_key    text not null unique
                  check (char_length(object_key) between 1 and 400),
  public_url    text not null default ''
                  check (char_length(public_url) <= 1000
                         and (public_url = '' or public_url like 'https://%')),
  uploader_name text not null default ''
                  check (char_length(uploader_name) <= 80),
  caption       text not null default ''
                  check (char_length(caption) <= 280),
  content_type  text not null default ''
                  check (content_type in ('', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes    bigint not null default 0
                  check (size_bytes >= 0 and size_bytes <= 4194304),
  status        text not null default 'pending'
                  check (status in ('pending', 'live', 'hidden')),
  created_at    timestamptz not null default now()
);

alter table public.photowall_photos enable row level security;

-- Couple-only full access (moderation: list all, hide/unhide, delete row).
-- No anon policies at all — anon reads via the RPC, anon writes via the
-- service-role API. This keeps `submissions` the only anon table write in the
-- app (0005 §"anon_insert_submission").
drop policy if exists photowall_couple_all on public.photowall_photos;
create policy photowall_couple_all on public.photowall_photos
  for all to authenticated
  using (not (select public.is_helper()))
  with check (not (select public.is_helper()));

create index if not exists photowall_photos_status_created_idx
  on public.photowall_photos (status, created_at desc);

-- Explicit grant: service_role bypasses RLS but still needs table privileges,
-- and newer Supabase environments no longer give service_role default DML on
-- public tables (same failure mode as checklist_reminder_log in 0006 §grant).
-- api/photowall.js reads rows directly for confirm/delete/prune; without this
-- those calls fail with 42501 and every upload stays stuck at 'pending'.
grant select, delete on public.photowall_photos to service_role;

-- ── 2. Failed-PIN attempt log (brute-force rate limit) ────────────────────────
-- Clone of open_rsvp_pin_attempts (0008_open_rsvp.sql §2): single-tenant global
-- sliding window — 20 wrong PINs in 15 minutes locks uploads for everyone until
-- attempts age out. An attacker can at most lock the wall, not crack the pin.
-- RLS with no policies: only the security-definer RPC (owner) touches it.
create table if not exists public.photowall_pin_attempts (
  id           bigint generated always as identity primary key,
  attempted_at timestamptz not null default now()
);
alter table public.photowall_pin_attempts enable row level security;

-- ── 3. begin_photowall_upload — service-role only, PIN gate + pending row ─────
-- Called by /api/photowall (action "grant") AFTER it has validated the payload
-- shape; this function is the authoritative gate (pin, rate limit, caps) and
-- creates the pending metadata row in the same transaction as the attempt log.
--
-- Returns jsonb — {'id': uuid} on success, {'error': code} for PIN/cap
-- failures. PIN failures are RETURNED rather than RAISED on purpose (same
-- rationale as register_open_rsvp): an exception would roll back the
-- attempt-log insert and the rate limit would never accumulate.
-- Config/validation errors (disabled / bad type / bad size) still raise — the
-- handler pre-validates those, so a raise means a bug or a bypass attempt.

drop function if exists public.begin_photowall_upload(text, text, text, text, bigint, text);

create function public.begin_photowall_upload(
  p_pin           text,
  p_uploader_name text,
  p_caption       text,
  p_content_type  text,
  p_size_bytes    bigint,
  p_object_key    text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean;
  v_pin     text;
  v_id      uuid;
begin
  -- Lock the singleton row for this transaction: serializes concurrent grant
  -- calls so the attempt-window and pending/total cap checks below can't all
  -- read stale counts and overshoot together.
  select coalesce(w.enable_photowall, false),
         trim(coalesce(w.photowall_pin, ''))
    into v_enabled, v_pin
    from public.weddings w
    limit 1
    for update;

  -- The PIN is mandatory; enabled-with-blank-pin (only reachable by editing
  -- the row outside upsert_wedding_config) fails closed.
  if not coalesce(v_enabled, false) or v_pin = '' then
    return jsonb_build_object('error', 'photowall_disabled');
  end if;

  if (select count(*) from public.photowall_pin_attempts
      where attempted_at > now() - interval '15 minutes') >= 20 then
    return jsonb_build_object('error', 'too_many_attempts');
  end if;

  if trim(coalesce(p_pin, '')) <> v_pin then
    delete from public.photowall_pin_attempts
      where attempted_at < now() - interval '1 day';
    insert into public.photowall_pin_attempts default values;
    return jsonb_build_object('error', 'invalid_pin');
  end if;

  if p_content_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'invalid content type';
  end if;
  if coalesce(p_size_bytes, 0) < 1 or p_size_bytes > 4194304 then
    raise exception 'invalid size';
  end if;
  if char_length(trim(coalesce(p_object_key, ''))) < 1 then
    raise exception 'invalid object key';
  end if;

  -- Grant-flood guard: a caller with the correct pin could otherwise mint
  -- unlimited pending rows without ever uploading and exhaust the total cap.
  -- Real uploads confirm within seconds, so a small pending pool is plenty;
  -- stale pendings are pruned by the API after an hour.
  if (select count(*) from public.photowall_photos where status = 'pending') >= 50 then
    return jsonb_build_object('error', 'too_many_attempts');
  end if;

  -- Cheap abuse guard on top of the PIN: cap total rows (any status).
  if (select count(*) from public.photowall_photos) >= 1500 then
    return jsonb_build_object('error', 'photowall_full');
  end if;

  insert into public.photowall_photos
    (object_key, uploader_name, caption, content_type, size_bytes, status)
  values (
    trim(p_object_key),
    left(trim(coalesce(p_uploader_name, '')), 80),
    left(trim(coalesce(p_caption, '')), 280),
    p_content_type,
    p_size_bytes,
    'pending'
  )
  returning id into v_id;

  return jsonb_build_object('id', v_id);
end;
$$;

-- Service-role only: the browser never calls this directly — the API function
-- is the sole caller (it holds the storage credentials the grant needs anyway).
revoke all on function public.begin_photowall_upload(text, text, text, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.begin_photowall_upload(text, text, text, text, bigint, text)
  to service_role;

-- ── 4. confirm_photowall_photo — service-role only, pending → live ────────────
-- Called by /api/photowall (action "confirm") AFTER it HEAD-verified the
-- object actually exists in storage with an allowed type/size. Stores the
-- server-computed public URL and the verified byte size.

drop function if exists public.confirm_photowall_photo(uuid, text, bigint);

create function public.confirm_photowall_photo(
  p_id         uuid,
  p_public_url text,
  p_size_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  update public.photowall_photos
     set status     = 'live',
         public_url = left(trim(coalesce(p_public_url, '')), 1000),
         -- Clamp into the check-constraint range so a bad caller value
         -- surfaces as a graceful update, never an unhandled constraint raise.
         size_bytes = least(greatest(coalesce(p_size_bytes, size_bytes), 0), 4194304)
   where id = p_id
     and status = 'pending';

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.confirm_photowall_photo(uuid, text, bigint)
  from public, anon, authenticated;
grant execute on function public.confirm_photowall_photo(uuid, text, bigint)
  to service_role;

-- ── 5. get_photowall_photos — anon read of live photos ───────────────────────
-- The public page polls this (~20s). Exposes only live rows and only display
-- fields; gated on the flag so disabling the feature immediately empties the
-- wall. Newest first, hard-capped.

drop function if exists public.get_photowall_photos(text);

create function public.get_photowall_photos(p_slug text)
returns table (
  id            uuid,
  public_url    text,
  uploader_name text,
  caption       text,
  created_at    timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.public_url, p.uploader_name, p.caption, p.created_at
    from public.photowall_photos p
   where p.status = 'live'
     and exists (
       select 1 from public.weddings w
        where w.slug = p_slug
          and coalesce(w.enable_photowall, false)
     )
   order by p.created_at desc
   limit 500;
$$;

revoke all on function public.get_photowall_photos(text) from public;
grant execute on function public.get_photowall_photos(text) to anon, authenticated;

-- ── 6. get_photowall_admin_config — couple-only pin readback ──────────────────
-- Mirrors get_open_rsvp_admin_config (0008_open_rsvp.sql §4): served separately
-- from get_wedding_config so anon (and the helper) can never see the pin; the
-- couple needs it to pre-fill the Wedding Setup form.

drop function if exists public.get_photowall_admin_config();

create function public.get_photowall_admin_config()
returns table (photowall_pin text)
language sql
security definer
set search_path = public
as $$
  select coalesce(photowall_pin, '')
  from public.weddings
  where not (select public.is_helper())
  limit 1;
$$;

revoke all on function public.get_photowall_admin_config() from public, anon;
grant execute on function public.get_photowall_admin_config() to authenticated;

-- ═══ migrations/0010_guest_dedupe.sql ═══

-- ─────────────────────────────────────────────────────────────────────────────
-- 0010_guest_dedupe.sql — near-duplicate guest detection + couple-only merge
--
-- Open RSVP (0008) matches a typed name against the guest list by EXACT
-- case-insensitive equality only, so "Wei-Ming Tan" typed by someone already
-- invited as "Wei Ming Tan" becomes a second guest row. 0008 deferred the
-- cleanup to the couple (guests.self_registered) but shipped no tooling for it.
-- This migration adds the tooling:
--
--   * normalize_guest_name()   — the shared matching rule
--   * guest_merges             — audit trail; a merge deletes a row, so the
--                                whole row is snapshotted first
--   * duplicate_dismissals     — "not a duplicate", so a pair stays dismissed
--   * get_duplicate_candidates — couple-only scan, self-registered vs everyone
--   * merge_guests             — couple-only, atomic
--
-- Depends on guests.self_registered (0008), so this file must stay numbered
-- after 0008 — it cannot fold into the guest-domain file 0002.
--
-- merge_guests is the first guest WRITE in the app to go through a
-- security-definer RPC (every other couple guest write goes direct to the table
-- under RLS). It has to be: the merge touches guests, guest_event_rsvps and
-- submissions together and must be all-or-nothing, and the client `sb` wrapper
-- has no transaction helper.
--
-- The RSVP-email suppression guard that merge_guests relies on lives in the
-- single definition of notify_rsvp_status_change in 0007_email_automation.sql
-- — NOT here. 0007 is optional and applied out of numeric order, so a second
-- copy in this file would be silently reverted whenever 0007 is applied last.
--
-- Idempotent: guarded creates, functions dropped and recreated, policies
-- dropped before create (matching 0005).
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. normalize_guest_name — the shared matching rule ────────────────────────
-- Lowercase, collapse every run of non-alphanumerics to one space, trim. So
-- "Wei-Ming  TAN", "wei ming tan" and "Tan, Wei Ming" all reduce to comparable
-- forms. IMMUTABLE so it can back an index.
--
-- [[:alnum:]] is Unicode-aware in a UTF-8 database, so CJK names survive. A
-- naive [^a-z0-9] would erase them entirely — do not "simplify" this.
-- Mirrored in JS by normalizeGuestName() in src/lib/guestDedupe.js.
create or replace function public.normalize_guest_name(p_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select btrim(regexp_replace(lower(coalesce(p_name, '')), '[^[:alnum:]]+', ' ', 'g'));
$$;

comment on function public.normalize_guest_name(text) is
  'Shared guest-name matching rule (case/punctuation/spacing insensitive). IMMUTABLE so it could back an index if one is ever added — deliberately none today; see the note above guests_name_trgm_idx. Mirrored by normalizeGuestName() in src/lib/guestDedupe.js — keep both in sync.';

revoke all on function public.normalize_guest_name(text) from public;
grant execute on function public.normalize_guest_name(text) to anon, authenticated;

-- Until now there was NO trigram index on guests.name — the similarity() call in
-- submit_rsvp_by_name (0002) has always been a sequential scan.
--
-- Deliberately NOT adding a functional index on normalize_guest_name(name): an
-- index expression pins the function definition, which would make the shared
-- matching rule painful to revise. The guest list is single-tenant and capped
-- (1000 self-registered rows, 0008), so the candidate scans below are a
-- sequential pass over a few hundred rows.
create index if not exists guests_name_trgm_idx
  on public.guests using gin (name gin_trgm_ops);

-- ── 2. guest_merges — audit trail ─────────────────────────────────────────────
-- A merge DELETES the duplicate row, and the app's existing delete/undo path
-- (AdminApp.undoDelete) only restores a 10-column whitelist — it would silently
-- lose self_registered, email, rsvp_status, rsvp_message. So the merge snapshots
-- the entire row plus its event answers and plus-ones as jsonb, making a wrong
-- merge recoverable by hand.
--
-- canonical_guest_id deliberately has NO foreign key: the audit must survive the
-- canonical being deleted later.
create table if not exists public.guest_merges (
  id                    uuid primary key default gen_random_uuid(),
  canonical_guest_id    uuid,
  canonical_name        text        not null default '',
  merged_guest_snapshot jsonb       not null,
  merged_event_rsvps    jsonb       not null default '[]'::jsonb,
  merged_children       jsonb       not null default '[]'::jsonb,
  dropped_children      jsonb       not null default '[]'::jsonb,
  merged_by             text        not null default '',
  created_at            timestamptz not null default now()
);

create index if not exists guest_merges_created_at_idx
  on public.guest_merges (created_at desc);

alter table public.guest_merges enable row level security;

-- Couple-only SELECT. No insert/update/delete policy for ANY role: only
-- merge_guests (security definer, runs as owner) writes here, so the audit
-- trail cannot be edited or erased from the client.
drop policy if exists "couple_select_guest_merges" on public.guest_merges;
create policy "couple_select_guest_merges" on public.guest_merges
  for select to authenticated using (not (select public.is_helper()));

-- ── 3. duplicate_dismissals — "not a duplicate" ───────────────────────────────
-- Pair ids are stored canonically (least, greatest) and enforced by the check
-- below, so a pair can never be recorded twice under swapped ids.
create table if not exists public.duplicate_dismissals (
  guest_a_id uuid        not null references public.guests(id) on delete cascade,
  guest_b_id uuid        not null references public.guests(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (guest_a_id, guest_b_id),
  constraint duplicate_dismissals_ordered check (guest_a_id < guest_b_id)
);

alter table public.duplicate_dismissals enable row level security;

drop policy if exists "couple_all_duplicate_dismissals" on public.duplicate_dismissals;
create policy "couple_all_duplicate_dismissals" on public.duplicate_dismissals
  for all to authenticated
  using (not (select public.is_helper()))
  with check (not (select public.is_helper()));

-- ── 4. get_duplicate_candidates — couple-only scan ────────────────────────────
-- Scope: each self-registered PRIMARY guest, compared against every other
-- primary. That targets the actual failure mode (an open-RSVP walk-in
-- duplicating someone already invited, or another walk-in) without flooding the
-- couple with false positives from their own curated list.
--
-- A pair matches when the normalized names are equal, or trigram similarity is
-- at least 0.55. 0.55 is deliberately stricter than the 0.4 used by the legacy
-- submit_rsvp_by_name — mirrored by DEDUPE_THRESHOLD in src/lib/guestDedupe.js.
--
-- Ranking prefers a pre-invited canonical (self_registered = false) over another
-- walk-in, then higher similarity: merging INTO the couple's own row is almost
-- always what they want.
drop function if exists public.get_duplicate_candidates();

create function public.get_duplicate_candidates()
returns table (
  duplicate_id         uuid,
  duplicate_name       text,
  duplicate_created_at timestamptz,
  canonical_id         uuid,
  canonical_name       text,
  similarity           real,
  match_kind           text
)
language sql
stable
security definer
set search_path = public
as $$
  with dupes as (
    select g.id, g.name, g.created_at
      from public.guests g
     where g.self_registered
       and g.primary_guest_id is null
       and not (select public.is_helper())
  ),
  pairs as (
    select d.id                                                as duplicate_id,
           d.name                                              as duplicate_name,
           d.created_at                                        as duplicate_created_at,
           c.id                                                as canonical_id,
           c.name                                              as canonical_name,
           similarity(public.normalize_guest_name(d.name),
                      public.normalize_guest_name(c.name))     as similarity,
           case
             when public.normalize_guest_name(d.name)
                = public.normalize_guest_name(c.name) then 'normalized'
             else 'fuzzy'
           end                                                 as match_kind,
           c.self_registered                                   as canonical_self_registered
      from dupes d
      join public.guests c
        on c.id <> d.id
       and c.primary_guest_id is null
     where public.normalize_guest_name(d.name) <> ''
       and public.normalize_guest_name(c.name) <> ''
       and (
             public.normalize_guest_name(d.name) = public.normalize_guest_name(c.name)
          or similarity(public.normalize_guest_name(d.name),
                        public.normalize_guest_name(c.name)) >= 0.55
           )
       -- Two self-registered walk-ins matching each other are BOTH in `dupes`,
       -- so the pair would be emitted twice (A→B and B→A). Keep one direction:
       -- the newer row merges into the older, which is the likelier original.
       -- A pre-invited canonical is always emitted — it can never mirror,
       -- because only self-registered guests appear in `dupes`.
       and (
             not c.self_registered
          or (d.created_at, d.id) > (c.created_at, c.id)
           )
       -- Never offer to merge a guest into another guest already dismissed
       -- against it, in either direction.
       and not exists (
             select 1 from public.duplicate_dismissals x
              where x.guest_a_id = least(d.id, c.id)
                and x.guest_b_id = greatest(d.id, c.id)
           )
  ),
  ranked as (
    select p.*,
           row_number() over (
             partition by p.duplicate_id
             order by p.canonical_self_registered asc,
                      p.similarity desc,
                      p.canonical_name asc
           ) as rn
      from pairs p
  )
  select duplicate_id, duplicate_name, duplicate_created_at,
         canonical_id, canonical_name, similarity, match_kind
    from ranked
   where rn <= 3
   order by duplicate_name asc, rn asc;
$$;

comment on function public.get_duplicate_candidates() is
  'Couple-only. Lists self-registered primaries that look like an existing guest (normalized-equal or trigram >= 0.55), best 3 canonicals each, excluding dismissed pairs. Helper-gated in the WHERE clause — returns zero rows rather than raising, matching get_budget_config (0006).';

revoke all on function public.get_duplicate_candidates() from public, anon;
grant execute on function public.get_duplicate_candidates() to authenticated;

-- ── 5. dismiss_duplicate_pair — couple-only ───────────────────────────────────
drop function if exists public.dismiss_duplicate_pair(uuid, uuid);

create function public.dismiss_duplicate_pair(p_guest_a uuid, p_guest_b uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- security definer bypasses RLS, so the couple-only gate must be enforced
  -- here too — otherwise a helper could call this RPC directly.
  if (select public.is_helper()) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_guest_a is null or p_guest_b is null or p_guest_a = p_guest_b then
    raise exception 'invalid guest pair';
  end if;

  insert into public.duplicate_dismissals (guest_a_id, guest_b_id)
  values (least(p_guest_a, p_guest_b), greatest(p_guest_a, p_guest_b))
  on conflict do nothing;
end;
$$;

comment on function public.dismiss_duplicate_pair(uuid, uuid) is
  'Couple-only. Records that two guests are NOT duplicates so get_duplicate_candidates stops offering the pair. Ids are stored canonically (least, greatest).';

revoke all on function public.dismiss_duplicate_pair(uuid, uuid) from public, anon;
grant execute on function public.dismiss_duplicate_pair(uuid, uuid) to authenticated;

-- ── 6. merge_guests — couple-only, atomic ─────────────────────────────────────
-- Folds p_duplicate_id into p_canonical_id and deletes the duplicate.
--
-- Semantics: the canonical wins every field it has a value for; the duplicate
-- fills blanks only. Per-event RSVP answers reconcile newest-first (the walk-in
-- row is usually the guest's own latest word). Nothing is lost silently — the
-- deleted row, its event answers, its plus-ones, and any plus-one dropped to the
-- 6-child cap are all snapshotted into guest_merges first.
--
-- Statement ORDER is load-bearing; see the numbered comments. In particular
-- children must be reparented BEFORE the delete, because guests.primary_guest_id
-- is ON DELETE CASCADE (0002) and would otherwise destroy them.
drop function if exists public.merge_guests(uuid, uuid);

create function public.merge_guests(p_canonical_id uuid, p_duplicate_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_canonical      public.guests%rowtype;
  v_duplicate      public.guests%rowtype;
  v_audit_id       uuid;
  v_children       jsonb := '[]'::jsonb;
  v_dropped        jsonb := '[]'::jsonb;
  v_event_rsvps    jsonb := '[]'::jsonb;
  v_capacity       int;
  v_dup_draw       int;
  v_move_ids       uuid[];
  v_party          text;
begin
  -- 1. Couple-only. security definer bypasses RLS, so the gate lives here.
  if (select public.is_helper()) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_canonical_id is null or p_duplicate_id is null then
    raise exception 'invalid guest pair';
  end if;
  if p_canonical_id = p_duplicate_id then
    raise exception 'cannot merge a guest into itself';
  end if;

  -- 2. Lock both rows in a deterministic order so two concurrent merges over the
  -- same pair cannot deadlock.
  perform 1 from public.guests
    where id in (p_canonical_id, p_duplicate_id)
    order by id
    for update;

  select * into v_canonical from public.guests where id = p_canonical_id;
  if not found then raise exception 'canonical guest not found'; end if;

  select * into v_duplicate from public.guests where id = p_duplicate_id;
  if not found then raise exception 'duplicate guest not found'; end if;

  -- Merging a plus-one would orphan it from its party; the UI only ever offers
  -- primaries, but the RPC is the real boundary.
  if v_canonical.primary_guest_id is not null or v_duplicate.primary_guest_id is not null then
    raise exception 'can only merge primary guests';
  end if;

  -- 3. Suppress the RSVP confirmation email for this transaction. An
  -- administrative merge must not look like the guest changing their own RSVP.
  perform set_config('app.suppress_rsvp_email', 'on', true);

  -- 4. Snapshot everything the delete will take with it, BEFORE touching it.
  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_event_rsvps
    from public.guest_event_rsvps r where r.guest_id = p_duplicate_id;

  select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) into v_children
    from public.guests c where c.primary_guest_id = p_duplicate_id;

  insert into public.guest_merges (
    canonical_guest_id, canonical_name, merged_guest_snapshot,
    merged_event_rsvps, merged_children, merged_by
  ) values (
    p_canonical_id, v_canonical.name, to_jsonb(v_duplicate),
    v_event_rsvps, v_children, coalesce(auth.email(), '')
  )
  returning id into v_audit_id;

  -- 5. Fill blanks on the canonical from the duplicate. The canonical wins every
  -- field it already has a value for. rsvp_status is special-cased: 'pending' is
  -- the default (i.e. "no answer yet"), so a real answer may fill it, but a
  -- duplicate that never answered can never regress a confirmed guest.
  -- Mirrored by mergePreview() in src/lib/guestDedupe.js.
  update public.guests c set
    rsvp_status        = case when c.rsvp_status = 'pending' and v_duplicate.rsvp_status <> 'pending'
                              then v_duplicate.rsvp_status else c.rsvp_status end,
    rsvp_at            = case when c.rsvp_status = 'pending' and v_duplicate.rsvp_status <> 'pending'
                              then v_duplicate.rsvp_at else c.rsvp_at end,
    meal_choice        = case when c.meal_choice        = '' then v_duplicate.meal_choice        else c.meal_choice        end,
    dietary_notes      = case when c.dietary_notes      = '' then v_duplicate.dietary_notes      else c.dietary_notes      end,
    phone              = case when c.phone              = '' then v_duplicate.phone              else c.phone              end,
    email              = case when c.email              = '' then v_duplicate.email              else c.email              end,
    plus_one_name      = case when c.plus_one_name      = '' then v_duplicate.plus_one_name      else c.plus_one_name      end,
    rsvp_message       = case when c.rsvp_message       = '' then v_duplicate.rsvp_message       else c.rsvp_message       end,
    notes              = case when coalesce(c.notes, '') = '' then v_duplicate.notes             else c.notes              end,
    relationship_group = case when c.relationship_group = '' then v_duplicate.relationship_group else c.relationship_group end,
    friend_subgroup    = case when c.friend_subgroup    = '' then v_duplicate.friend_subgroup    else c.friend_subgroup    end,
    wants_to_speak     = case when c.wants_to_speak     = '' then v_duplicate.wants_to_speak     else c.wants_to_speak     end,
    party              = case when c.party              = '' then v_duplicate.party              else c.party              end,
    -- Seating is denormalized across two columns kept in sync (AdminApp
    -- resetSeating) — copy them together, and only when the canonical is
    -- genuinely unseated and the duplicate genuinely is seated.
    table_id           = case when c.table_id is null and v_duplicate.table_id is not null
                              then v_duplicate.table_id else c.table_id end,
    table_number       = case when c.table_id is null and v_duplicate.table_id is not null
                              then v_duplicate.table_number else c.table_number end,
    -- D-Day state. Never cleared by the merge: a walk-in who was checked in and
    -- handed over an ang-bao must not be un-checked-in administratively.
    -- Mirrored by MERGE_CARRY_FIELDS in src/lib/guestDedupe.js.
    checked_in         = c.checked_in    or v_duplicate.checked_in,
    checked_in_at      = coalesce(c.checked_in_at, v_duplicate.checked_in_at),
    angbao_given       = c.angbao_given  or v_duplicate.angbao_given,
    angbao_amount      = case when c.angbao_amount = 0 then v_duplicate.angbao_amount else c.angbao_amount end,
    is_vip             = c.is_vip        or v_duplicate.is_vip
  where c.id = p_canonical_id;

  -- 6. Per-event answers, newest wins. guest_event_rsvps is keyed by
  -- (guest_id, event_id), so a blind reparent would raise a duplicate-key error
  -- on every event both guests answered. Update the overlap first, then move
  -- only the non-overlapping rows; whatever remains cascades away with the row.
  update public.guest_event_rsvps c set
    status        = d.status,
    meal_choice   = d.meal_choice,
    dietary_notes = d.dietary_notes,
    responded_at  = d.responded_at
    from public.guest_event_rsvps d
   where c.guest_id = p_canonical_id
     and d.guest_id = p_duplicate_id
     and c.event_id = d.event_id
     and coalesce(d.responded_at, '-infinity'::timestamptz)
       > coalesce(c.responded_at, '-infinity'::timestamptz);

  update public.guest_event_rsvps
     set guest_id = p_canonical_id
   where guest_id = p_duplicate_id
     and event_id not in (
           select event_id from public.guest_event_rsvps where guest_id = p_canonical_id
         );

  -- 7. Reparent plus-ones BEFORE the delete — primary_guest_id is ON DELETE
  -- CASCADE, so deleting first would destroy them. Drop any whose name the
  -- canonical already has, then apply the 6-child cap deliberately (the public
  -- RSVP path truncates to 6 silently) and record what was dropped.
  -- Mirrored by childMergePlan() in src/lib/guestDedupe.js.
  select greatest(0, 6 - count(*))::int into v_capacity
    from public.guests where primary_guest_id = p_canonical_id;

  -- Which children may move: named, not already present on the canonical under
  -- the same normalized name, oldest first, up to the remaining capacity.
  select coalesce(array_agg(s.id order by s.rn), '{}'::uuid[]) into v_move_ids
    from (
      select c.id, row_number() over (order by c.created_at, c.id) as rn
        from public.guests c
       where c.primary_guest_id = p_duplicate_id
         and public.normalize_guest_name(c.name) <> ''
         and not exists (
               select 1 from public.guests e
                where e.primary_guest_id = p_canonical_id
                  and public.normalize_guest_name(e.name) = public.normalize_guest_name(c.name)
             )
    ) s
   where s.rn <= v_capacity;

  -- Snapshot the ones that will NOT move before the delete cascades them away.
  select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) into v_dropped
    from public.guests d
   where d.primary_guest_id = p_duplicate_id
     and not (d.id = any(v_move_ids));

  update public.guest_merges set dropped_children = v_dropped where id = v_audit_id;

  -- Re-read the canonical's party: step 5 may have just filled it from the
  -- duplicate, and children's party is force-synced to their primary's
  -- (0002_rsvp_seating.sql:264).
  select party into v_party from public.guests where id = p_canonical_id;

  update public.guests
     set primary_guest_id = p_canonical_id,
         party            = v_party
   where id = any(v_move_ids);

  -- 8. submissions.matched_guest_id is ON DELETE SET NULL, so an approved ang-bao
  -- submission would silently unlink itself. Repoint it instead.
  update public.submissions
     set matched_guest_id = p_canonical_id
   where matched_guest_id = p_duplicate_id;

  -- 9. draw_number is UNIQUE, so the transfer has to free the duplicate's value
  -- before assigning it. Only when the canonical has none — never overwrite a
  -- number already drawn.
  v_dup_draw := v_duplicate.draw_number;
  if v_canonical.draw_number is null and v_dup_draw is not null then
    update public.guests set draw_number = null where id = p_duplicate_id;
    update public.guests set draw_number = v_dup_draw where id = p_canonical_id;
  end if;

  -- 10. Finally, the delete. Its cascades are now harmless: children have been
  -- reparented, and the only guest_event_rsvps rows left are ones the canonical
  -- already had a newer answer for.
  delete from public.guests where id = p_duplicate_id;

  -- 11. Dismissals referencing the duplicate cascade away with it (FK on delete
  -- cascade), so no explicit cleanup is needed.
  return v_audit_id;
end;
$$;

comment on function public.merge_guests(uuid, uuid) is
  'Couple-only, atomic. Folds the duplicate guest into the canonical (canonical wins every populated field; duplicate fills blanks; per-event answers reconcile newest-first) and deletes it, after snapshotting the full row + event answers + plus-ones into guest_merges. Suppresses the RSVP confirmation email for the transaction. Statement order is load-bearing — read the numbered comments before editing.';

revoke all on function public.merge_guests(uuid, uuid) from public, anon;
grant execute on function public.merge_guests(uuid, uuid) to authenticated;

-- ═══ migrations/0011_rsvp_deadline_lock.sql ═══

-- ─────────────────────────────────────────────────────────────────────────────
-- 0011_rsvp_deadline_lock.sql — close the RSVP form after the deadline (#179)
--
-- weddings.rsvp_deadline has been decorative since 0003: the public page prints
-- "RSVP by 31 Oct" and nothing enforces it, so a guest can still submit — or
-- silently CHANGE — an answer after the couple has arranged seating.
--
-- Adds an opt-in lock. When weddings.lock_rsvp_after_deadline is on and the
-- deadline day has ended, every anon-facing RSVP write RPC refuses with
-- 'rsvp closed' and the public form renders a notice instead (src/rsvp/RsvpPage.jsx).
-- Enforcement lives HERE, not only in the UI: the anon key can call these RPCs
-- directly. Couple/helper edits go straight to the guests table and are untouched.
--
-- "The deadline day has ended" is a CALENDAR question about a bare `date`, so it
-- is resolved in weddings.wedding_timezone rather than the server's UTC clock —
-- otherwise a UTC-hosted deployment locks a UTC-5 couple's guests out five hours
-- early. Mirrored in JS by src/lib/rsvpDeadline.js (isRsvpLocked).
--
-- Idempotent: guarded column adds, functions dropped and
-- recreated. submit_rsvp / submit_rsvp_events / register_open_rsvp are reproduced
-- in full from 0002 / 0004 / 0008 with only the guard added — Postgres has no way
-- to patch a function body. A later consolidation round folds them back.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. weddings columns ───────────────────────────────────────────────────────
alter table public.weddings
  add column if not exists lock_rsvp_after_deadline boolean not null default false;
alter table public.weddings
  add column if not exists wedding_timezone text not null default 'Asia/Singapore';

-- No CHECK constraint on wedding_timezone: a CHECK expression cannot contain a
-- subquery, so it cannot consult pg_timezone_names, and hardcoding a zone list
-- would rot. Validation is enforced on the way IN (upsert_wedding_page clamps an
-- unknown zone) and tolerated on the way OUT (is_rsvp_locked falls back rather
-- than raising), so a hand-edited row can never break the public form.

comment on column public.weddings.lock_rsvp_after_deadline is
  'Opt-in (#179): when true and rsvp_deadline has passed in wedding_timezone, the public RSVP write RPCs refuse with ''rsvp closed'' and the form renders a closed notice. Off reproduces the pre-#179 always-open behaviour. Admin-side guest edits are never affected.';
comment on column public.weddings.wedding_timezone is
  'IANA zone deciding WHEN rsvp_deadline (a bare date) is considered past — see public.is_rsvp_locked(). Defaults to Asia/Singapore; validated by upsert_wedding_page, not by a CHECK. Mirrored in JS by src/lib/rsvpDeadline.js.';

-- ── 2. is_rsvp_locked — the single source of truth for the cutoff ─────────────
-- security definer: the weddings_select RLS policy is couple-only (0010), so the
-- anon-facing RPCs below could not read the row themselves.
--
-- FAILS OPEN, like is_helper() (0001): no wedding row, no deadline, or the flag
-- off all yield false. A misconfigured deployment must never silently shut the
-- form — the failure mode of locking too eagerly is far worse than of not locking.
--
-- The deadline day is INCLUSIVE: `>` means locking begins at local midnight after it.
drop function if exists public.is_rsvp_locked();

create function public.is_rsvp_locked()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_lock     boolean;
  v_deadline date;
  v_tz       text;
  v_today    date;
begin
  select coalesce(lock_rsvp_after_deadline, false),
         rsvp_deadline,
         coalesce(nullif(trim(wedding_timezone), ''), 'Asia/Singapore')
    into v_lock, v_deadline, v_tz
  from public.weddings limit 1;

  -- No wedding row → v_lock is null → open. Flag off or no deadline → open.
  if not coalesce(v_lock, false) or v_deadline is null then
    return false;
  end if;

  -- A zone the server does not recognise raises rather than returning null, so
  -- catch it: a bad setting must not take the public form down. Mirrors the
  -- try/catch fallback in src/lib/rsvpDeadline.js zonedDateISO.
  begin
    v_today := (now() at time zone v_tz)::date;
  exception when others then
    v_today := (now() at time zone 'Asia/Singapore')::date;
  end;

  return v_today > v_deadline;
end;
$$;

comment on function public.is_rsvp_locked() is
  'True when the couple enabled lock_rsvp_after_deadline AND rsvp_deadline has passed in wedding_timezone (#179). Fails open. Guards submit_rsvp, submit_rsvp_events and register_open_rsvp, and is surfaced to clients as get_wedding_config().rsvp_locked.';

-- Not granted to anon: only the security-definer RPCs below and
-- get_wedding_config (itself definer) call it. Clients read rsvp_locked instead.
revoke all on function public.is_rsvp_locked() from public, anon;
grant execute on function public.is_rsvp_locked() to authenticated;

-- ── 3. submit_rsvp — reproduced from 0002 §4a with the deadline guard ────────
drop function if exists public.submit_rsvp(uuid, text, text, text, text, text, text);
drop function if exists public.submit_rsvp(uuid, text, text, text, text, text, text, text, text);
drop function if exists public.submit_rsvp(uuid, text, text, text, text, text, text, text, text, text);
drop function if exists public.submit_rsvp(uuid, text, text, text, text, text, text, text, text, text, text);

create or replace function public.submit_rsvp(
  p_token              uuid,
  p_status             text,
  p_meal_choice        text default '',
  p_plus_one_name      text default '',
  p_dietary_notes      text default '',
  p_relationship_group text default '',
  p_friend_subgroup    text default '',
  p_party              text default '',
  p_message            text default '',
  p_email              text default '',
  p_wants_to_speak     text default '',
  p_plus_one_names     text[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_valid_groups  text[] := array['family', 'colleagues', 'friends', 'other', 'complicated', ''];
  v_valid_friends text[] := array['army', 'primary_school', 'secondary_school', 'tertiary', 'university', 'other', 'secret', ''];
  v_valid_parties text[] := array['bride', 'groom', ''];
  v_primary_id    uuid;
  v_party         text;
  v_clean         text[];
begin
  -- #179: the couple locked the form once the RSVP deadline passed. Checked
  -- FIRST so no partial write happens, and here rather than only in the UI
  -- because anon can call this RPC directly with the public key.
  if public.is_rsvp_locked() then
    raise exception 'rsvp closed';
  end if;

  if p_status not in ('confirmed', 'declined') then
    raise exception 'invalid rsvp status: %', p_status;
  end if;

  update public.guests set
    rsvp_status        = p_status,
    rsvp_at            = now(),
    meal_choice        = left(coalesce(p_meal_choice, ''), 60),
    plus_one_name      = left(coalesce(p_plus_one_name, ''), 120),
    dietary_notes      = left(coalesce(p_dietary_notes, ''), 500),
    relationship_group = case
      when p_relationship_group = any(v_valid_groups) then p_relationship_group
      else relationship_group
    end,
    friend_subgroup    = case
      when p_relationship_group = 'friends' and p_friend_subgroup = any(v_valid_friends)
        then p_friend_subgroup
      when p_relationship_group = any(v_valid_groups) and p_relationship_group != 'friends'
        then ''
      else friend_subgroup
    end,
    party              = case
      when p_party = any(v_valid_parties) and p_party != '' then p_party
      else party
    end,
    rsvp_message       = left(coalesce(p_message, ''), 500),
    email              = case
      when p_email != '' then left(coalesce(p_email, ''), 254)
      else email
    end,
    wants_to_speak     = case
      when p_wants_to_speak in ('', 'yes', 'no') then p_wants_to_speak
      else wants_to_speak
    end
  where rsvp_token = p_token;

  if not found then
    raise exception 'invalid rsvp token';
  end if;

  -- ── Plus-x reconciliation (#38) ──────────────────────────────────────────
  -- Resolve the primary and the party it should be filed under.
  select id,
         case when p_party = any(v_valid_parties) and p_party != '' then p_party else party end
    into v_primary_id, v_party
  from public.guests where rsvp_token = p_token;

  -- Clean requested names: trim, drop blanks, cap length, dedupe, cap at 6.
  select coalesce(array_agg(nm), '{}')
    into v_clean
  from (
    select distinct left(trim(n), 120) as nm
    from unnest(coalesce(p_plus_one_names, '{}')) as t(n)
    where trim(coalesce(n, '')) <> ''
  ) d;
  if array_length(v_clean, 1) > 6 then
    v_clean := v_clean[1:6];
  end if;

  -- Remove children no longer listed (preserves table/check-in for kept names).
  delete from public.guests
  where primary_guest_id = v_primary_id
    and lower(trim(name)) <> all (select lower(x) from unnest(v_clean) as x);

  -- Keep kept children's party in sync with the primary's current side.
  update public.guests
  set party = v_party
  where primary_guest_id = v_primary_id;

  -- Add newly-listed names not already present as a child of this primary.
  insert into public.guests (name, primary_guest_id, party, rsvp_status)
  select nm, v_primary_id, v_party, p_status
  from unnest(v_clean) as nm
  where lower(trim(nm)) not in (
    select lower(trim(name)) from public.guests where primary_guest_id = v_primary_id
  );
end;
$$;

grant execute on function public.submit_rsvp(uuid, text, text, text, text, text, text, text, text, text, text, text[]) to anon, authenticated;

-- ── 4. submit_rsvp_events — reproduced from 0004 §7 with the deadline guard ──
drop function if exists public.submit_rsvp_events(uuid, text, text, text, text, text, text, text[], jsonb);

create or replace function public.submit_rsvp_events(
  p_token              uuid,
  p_email              text   default '',
  p_message            text   default '',
  p_wants_to_speak     text   default '',
  p_relationship_group text   default '',
  p_friend_subgroup    text   default '',
  p_party              text   default '',
  p_plus_one_names     text[] default '{}',
  p_event_responses    jsonb  default '[]'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_valid_groups  text[] := array['family', 'colleagues', 'friends', 'other', 'complicated', ''];
  v_valid_friends text[] := array['army', 'primary_school', 'secondary_school', 'tertiary', 'university', 'other', 'secret', ''];
  v_valid_parties text[] := array['bride', 'groom', ''];
  v_primary_id    uuid;
  v_party         text;
  v_clean         text[];
  v_invited       uuid[];
  v_invited_all   uuid[];
  v_resp          jsonb;
  v_body_name     text;
  v_event_id      uuid;
  v_status        text;
  v_meal          text;
  v_dietary       text;
  v_target_id     uuid;
  v_requires_meal boolean;
  v_enabled       boolean;
  v_meal_event    uuid;
begin
  -- #179: the couple locked the form once the RSVP deadline passed. Checked
  -- FIRST so no partial write happens, and here rather than only in the UI
  -- because anon can call this RPC directly with the public key.
  if public.is_rsvp_locked() then
    raise exception 'rsvp closed';
  end if;

  -- 1. Resolve the primary + the party side it should be filed under.
  select id,
         case when p_party = any(v_valid_parties) and p_party <> '' then p_party else party end
    into v_primary_id, v_party
  from public.guests where rsvp_token = p_token;

  if v_primary_id is null then
    raise exception 'invalid rsvp token';
  end if;

  -- Reject a malformed payload before iterating (a non-array would otherwise
  -- error inside jsonb_array_elements), then bound its size (cheap DoS guard).
  if jsonb_typeof(coalesce(p_event_responses, '[]'::jsonb)) <> 'array' then
    raise exception 'event responses must be an array';
  end if;
  if jsonb_array_length(coalesce(p_event_responses, '[]'::jsonb)) > 100 then
    raise exception 'too many event responses';
  end if;

  -- Smart-RSVP submit is a no-op unless the feature is enabled (the public form
  -- uses the legacy submit_rsvp when OFF). Load the flag + designated meal event.
  select coalesce(enable_smart_rsvp, false), primary_meal_event_id
    into v_enabled, v_meal_event
  from public.weddings limit 1;
  if not coalesce(v_enabled, false) then
    return;
  end if;

  -- 2. Update the primary's non-event fields (attendance is mirrored from events).
  update public.guests set
    email = case when p_email <> '' then left(p_email, 254) else email end,
    rsvp_message = left(coalesce(p_message, ''), 500),
    wants_to_speak = case when p_wants_to_speak in ('', 'yes', 'no') then p_wants_to_speak else wants_to_speak end,
    relationship_group = case
      when p_relationship_group = any(v_valid_groups) then p_relationship_group
      else relationship_group end,
    friend_subgroup = case
      when p_relationship_group = 'friends' and p_friend_subgroup = any(v_valid_friends) then p_friend_subgroup
      when p_relationship_group = any(v_valid_groups) and p_relationship_group <> 'friends' then ''
      else friend_subgroup end,
    party = case
      when p_party = any(v_valid_parties) and p_party <> '' then p_party else party end
  where id = v_primary_id;

  -- 3. Plus-x reconciliation (same rules as submit_rsvp): trim, dedupe, cap 6.
  select coalesce(array_agg(nm), '{}') into v_clean
  from (
    select distinct left(trim(n), 120) as nm
    from unnest(coalesce(p_plus_one_names, '{}')) as t(n)
    where trim(coalesce(n, '')) <> ''
  ) d;
  if array_length(v_clean, 1) > 6 then
    v_clean := v_clean[1:6];
  end if;

  delete from public.guests
  where primary_guest_id = v_primary_id
    and lower(trim(name)) <> all (select lower(x) from unnest(v_clean) as x);

  update public.guests set party = v_party where primary_guest_id = v_primary_id;

  insert into public.guests (name, primary_guest_id, party, rsvp_status)
  select nm, v_primary_id, v_party, 'pending'
  from unnest(v_clean) as nm
  where lower(trim(nm)) not in (
    select lower(trim(name)) from public.guests where primary_guest_id = v_primary_id
  );

  -- 4. The primary's invited event set. Two views:
  --    v_invited      → ACTIVE invited events, used for materialization + the
  --                     self-elevation guard (matches get_guest_by_rsvp_token's
  --                     read path, so a stale/deactivated event can't be written).
  --    v_invited_all  → ALL invited events (active or not), used only for pruning,
  --                     so a merely deactivated (but still invited) event keeps its
  --                     child rows / response history.
  select coalesce(array_agg(ger.event_id) filter (where e.is_active), '{}'),
         coalesce(array_agg(ger.event_id), '{}')
    into v_invited, v_invited_all
  from public.guest_event_rsvps ger
  join public.wedding_events e on e.id = ger.event_id
  where ger.guest_id = v_primary_id and ger.invited;

  -- 5. Materialize a junction row per child × per active invited event. Seed the
  --    initial status/meal from the child's existing LEGACY RSVP so enrolling a
  --    guest who already answered under the old flow doesn't regress them to
  --    pending via the mirror trigger. `on conflict do nothing` leaves existing
  --    per-event rows untouched (re-submits never re-seed).
  insert into public.guest_event_rsvps (
    guest_id, event_id, invited, status, meal_choice, dietary_notes, responded_at
  )
  select
    c.id,
    e,
    true,
    case when c.rsvp_status in ('confirmed', 'declined') then c.rsvp_status else 'pending' end,
    case when c.rsvp_status = 'confirmed' and v_meal_event = e
         then left(coalesce(c.meal_choice, ''), 60) else '' end,
    case when c.rsvp_status = 'confirmed' and v_meal_event = e
         then left(coalesce(c.dietary_notes, ''), 500) else '' end,
    case when c.rsvp_status in ('confirmed', 'declined') then c.rsvp_at else null end
  from public.guests c
  cross join unnest(v_invited) as e
  where c.primary_guest_id = v_primary_id
  on conflict (guest_id, event_id) do nothing;

  -- 6. Prune child junctions for events the primary is no longer invited to at all
  --    (an un-invite, not a mere deactivation).
  delete from public.guest_event_rsvps
  where guest_id in (select id from public.guests where primary_guest_id = v_primary_id)
    and event_id <> all (v_invited_all);

  -- 7. Apply per-body, per-event responses.
  for v_resp in select value from jsonb_array_elements(coalesce(p_event_responses, '[]'::jsonb))
  loop
    v_body_name := coalesce(v_resp->>'body_name', '');
    begin
      v_event_id := (v_resp->>'event_id')::uuid;
    exception when others then
      continue;  -- malformed event id
    end;

    v_status := coalesce(v_resp->>'status', '');
    if v_status not in ('confirmed', 'declined') then
      continue;  -- ignore pending / invalid
    end if;

    -- Self-elevation guard: only events the party is invited to.
    if not (v_event_id = any(v_invited)) then
      continue;
    end if;

    -- Resolve the target body. The primary is identified by a blank body_name OR
    -- an explicit is_primary flag (get_guest_by_rsvp_token emits the primary with
    -- its own name + is_primary=true, so a round-tripped primary response matches).
    if trim(v_body_name) = '' or coalesce(v_resp->>'is_primary', 'false') = 'true' then
      v_target_id := v_primary_id;
    else
      select id into v_target_id
      from public.guests
      where primary_guest_id = v_primary_id and lower(trim(name)) = lower(trim(v_body_name))
      limit 1;
      if v_target_id is null then
        continue;  -- unknown / de-listed body
      end if;
    end if;

    -- Meal only for a confirmed response on a meal-bearing event.
    select requires_meal into v_requires_meal from public.wedding_events where id = v_event_id;
    v_meal := case
      when v_status = 'confirmed' and coalesce(v_requires_meal, false)
        then left(coalesce(v_resp->>'meal_choice', ''), 60)
      else '' end;
    v_dietary := left(coalesce(v_resp->>'dietary_notes', ''), 500);

    update public.guest_event_rsvps set
      status        = v_status,
      meal_choice   = v_meal,
      dietary_notes = v_dietary,
      responded_at  = now()
    where guest_id = v_target_id and event_id = v_event_id and invited;
  end loop;
end;
$$;

grant execute on function public.submit_rsvp_events(uuid, text, text, text, text, text, text, text[], jsonb)
  to anon, authenticated;

-- ── 5. register_open_rsvp — reproduced from 0008 §3 with the deadline guard ──
-- Guarded too: open mode is a submit path, so an unguarded register would create
-- a guest row for someone the form is about to refuse.
drop function if exists public.register_open_rsvp(text, text);

create function public.register_open_rsvp(p_name text, p_pin text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean;
  v_smart   boolean;
  v_pin     text;
  v_name    text;
  v_id      uuid;
  v_token   uuid;
begin
  -- #179: the couple locked the form once the RSVP deadline passed. Checked
  -- FIRST so no partial write happens, and here rather than only in the UI
  -- because anon can call this RPC directly with the public key.
  if public.is_rsvp_locked() then
    raise exception 'rsvp closed';
  end if;

  select coalesce(w.enable_open_rsvp, false),
         coalesce(w.enable_smart_rsvp, false),
         trim(coalesce(w.rsvp_pin, ''))
    into v_enabled, v_smart, v_pin
    from public.weddings w
    limit 1;

  -- The PIN is mandatory for open mode; enabled-with-blank-pin (only reachable
  -- by editing the row outside upsert_wedding_config) fails closed.
  if not coalesce(v_enabled, false) or v_pin = '' then
    raise exception 'open rsvp disabled';
  end if;

  if (select count(*) from public.open_rsvp_pin_attempts
      where attempted_at > now() - interval '15 minutes') >= 20 then
    return jsonb_build_object('error', 'too_many_attempts');
  end if;

  if trim(coalesce(p_pin, '')) <> v_pin then
    delete from public.open_rsvp_pin_attempts
      where attempted_at < now() - interval '1 day';
    insert into public.open_rsvp_pin_attempts default values;
    return jsonb_build_object('error', 'invalid_pin');
  end if;

  v_name := left(trim(coalesce(p_name, '')), 120);
  if char_length(v_name) < 1 then
    raise exception 'invalid name';
  end if;

  -- Reuse an existing primary guest with the same cleaned name
  -- (case-insensitive) instead of inserting a duplicate.
  select g.id, g.rsvp_token
    into v_id, v_token
    from public.guests g
   where g.primary_guest_id is null
     and lower(trim(g.name)) = lower(v_name)
   order by g.created_at
   limit 1;

  if v_id is null then
    -- Cheap abuse guard on top of the PIN: cap total self-registered rows.
    if (select count(*) from public.guests where self_registered) >= 1000 then
      raise exception 'guest limit reached';
    end if;

    insert into public.guests (name, self_registered)
    values (v_name, true)
    returning id, rsvp_token into v_id, v_token;
  end if;

  -- Smart mode: a self-registered guest is invited to all active events so
  -- submit_rsvp_events accepts their answers. Only when the guest has no
  -- invitation rows at all — a matched pre-invited guest keeps the couple's
  -- curated set. Per the enrollment contract (0004 §2), seed status/meal from
  -- the guest's legacy answer so the mirror trigger can't regress a
  -- previously-confirmed guest to pending.
  if v_smart and not exists (
    select 1 from public.guest_event_rsvps ger where ger.guest_id = v_id
  ) then
    insert into public.guest_event_rsvps
      (guest_id, event_id, invited, status, meal_choice, responded_at)
    select v_id, e.id, true, g.rsvp_status, g.meal_choice, g.rsvp_at
      from public.wedding_events e
     cross join public.guests g
     where e.is_active and g.id = v_id
    on conflict (guest_id, event_id) do nothing;
  end if;

  return jsonb_build_object('token', v_token);
end;
$$;

-- Anon-callable by design: it exposes nothing beyond a token for the caller's
-- own typed name (strictly less than find_guest_by_name reveals, and only
-- behind the PIN), and every write it performs is bounded and sanitized.
revoke all on function public.register_open_rsvp(text, text) from public;
grant execute on function public.register_open_rsvp(text, text) to anon, authenticated;

-- ── 6. upsert_wedding_page — carries the two new settings ────────────────────
-- Reproduced from 0003 §4 with p_lock_rsvp_after_deadline / p_wedding_timezone
-- appended. Parameters are append-only; the superseded 18-arg overload is dropped
-- so PostgREST RPC resolution stays unambiguous.

drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb, jsonb);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb, jsonb, jsonb);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb, jsonb, jsonb, text);
drop function if exists public.upsert_wedding_page(text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb, jsonb, jsonb, text, text);

create or replace function public.upsert_wedding_page(
  p_slug            text,
  p_love_story      text,
  p_dress_code      text,
  p_hero_image_url  text,
  p_fun_qa          jsonb,
  p_rsvp_deadline   date,
  p_is_published    boolean,
  p_meal_options    text,
  p_getting_there   text default '',
  p_theme           text default 'minimal',
  p_enable_fun_rsvp_options boolean default false,
  p_smoking_notice  text default '',
  p_parking_notice  text default '',
  p_content_translations jsonb default '{}',
  p_theme_tokens    jsonb default '{}',
  p_section_photos  jsonb default '{}',
  p_hero_focal_point text default 'center',
  p_extra_notice    text default '',
  p_lock_rsvp_after_deadline boolean default false,
  p_wedding_timezone text default 'Asia/Singapore'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  -- An unknown zone is clamped rather than stored as-is: a stale client must not
  -- be able to poison the setting, nor to fail the couple's whole page save.
  v_tz text := case
    when exists (select 1 from pg_timezone_names z where z.name = p_wedding_timezone)
      then p_wedding_timezone
    else 'Asia/Singapore'
  end;
begin
  -- Couple-only: security definer bypasses the weddings_write RLS policy, so
  -- the role gate must live inside the function (same pattern as
  -- upsert_budget_config in 0006).
  if (select public.is_helper()) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  insert into public.weddings (
    bride_name, groom_name,
    slug, love_story, dress_code, hero_image_url, hero_focal_point,
    fun_qa, rsvp_deadline, is_published, meal_options,
    getting_there, theme, enable_fun_rsvp_options,
    smoking_notice, parking_notice, extra_notice, content_translations, theme_tokens,
    section_photos, lock_rsvp_after_deadline, wedding_timezone, updated_at
  ) values (
    '', '',
    p_slug,
    left(coalesce(p_love_story, ''), 5000),
    left(coalesce(p_dress_code, ''), 200),
    left(coalesce(p_hero_image_url, ''), 500),
    coalesce(p_hero_focal_point, 'center'),
    coalesce(p_fun_qa, '[]'::jsonb),
    p_rsvp_deadline,
    coalesce(p_is_published, false),
    left(coalesce(p_meal_options, ''), 200),
    left(coalesce(p_getting_there, ''), 2000),
    coalesce(p_theme, 'minimal'),
    coalesce(p_enable_fun_rsvp_options, false),
    left(coalesce(p_smoking_notice, ''), 500),
    left(coalesce(p_parking_notice, ''), 500),
    left(coalesce(p_extra_notice, ''), 500),
    coalesce(p_content_translations, '{}'::jsonb),
    coalesce(p_theme_tokens, '{}'::jsonb),
    coalesce(p_section_photos, '{}'::jsonb),
    coalesce(p_lock_rsvp_after_deadline, false),
    v_tz,
    now()
  )
  on conflict ((true)) do update set
    slug           = coalesce(p_slug, public.weddings.slug),
    love_story     = left(coalesce(p_love_story, ''), 5000),
    dress_code     = left(coalesce(p_dress_code, ''), 200),
    hero_image_url = left(coalesce(p_hero_image_url, ''), 500),
    hero_focal_point = coalesce(p_hero_focal_point, 'center'),
    fun_qa         = coalesce(p_fun_qa, '[]'::jsonb),
    rsvp_deadline  = p_rsvp_deadline,
    is_published   = coalesce(p_is_published, false),
    meal_options   = left(coalesce(p_meal_options, ''), 200),
    getting_there  = left(coalesce(p_getting_there, ''), 2000),
    theme          = coalesce(p_theme, 'minimal'),
    enable_fun_rsvp_options = coalesce(p_enable_fun_rsvp_options, false),
    smoking_notice = left(coalesce(p_smoking_notice, ''), 500),
    parking_notice = left(coalesce(p_parking_notice, ''), 500),
    extra_notice   = left(coalesce(p_extra_notice, ''), 500),
    content_translations = coalesce(p_content_translations, '{}'::jsonb),
    theme_tokens   = coalesce(p_theme_tokens, '{}'::jsonb),
    section_photos = coalesce(p_section_photos, '{}'::jsonb),
    lock_rsvp_after_deadline = coalesce(p_lock_rsvp_after_deadline, false),
    wedding_timezone = v_tz,
    updated_at     = now();
end;
$$;

revoke all on function public.upsert_wedding_page(
  text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb, jsonb, jsonb, text, text, boolean, text
) from public, anon;
grant execute on function public.upsert_wedding_page(
  text, text, text, text, jsonb, date, boolean, text, text, text, boolean, text, text, jsonb, jsonb, jsonb, text, text, boolean, text
) to authenticated;

-- ── 7. get_wedding_config — surfaces the lock to clients ─────────────────────
-- Reproduced from 0004 §8. Column order in the returns table MUST match the
-- select list exactly, and clients read it positionally, so the three new
-- columns are APPENDED. A return-type change cannot ride on `create or replace`,
-- hence the explicit drop.
--
-- Granted to `anon` (the public RSVP form calls it), so it must expose ONLY
-- public display config. It DELIBERATELY omits the budget/checklist fields:
-- those are internal data served instead by the authenticated, couple-only
-- get_budget_config / get_checklist_config (0006_planning_features.sql). The
-- runsheet column is masked from anon until published (see below).
--
-- rsvp_locked is the COMPUTED verdict, not the raw inputs: the RSVP form renders
-- from it, so the page and the RPC that will accept or refuse the submit can
-- never disagree about whether the form is open. The raw columns come along for
-- the couple's Wedding Page editor to read back.

drop function if exists public.get_wedding_config();

create or replace function public.get_wedding_config()
returns table (
  id                      uuid,
  bride_name              text,
  groom_name              text,
  wedding_date            date,
  venue_name              text,
  venue_address           text,
  ceremony_time           text,
  dinner_time             text,
  tea_ceremony_time       text,
  slug                    text,
  love_story              text,
  dress_code              text,
  hero_image_url          text,
  hero_focal_point        text,
  fun_qa                  jsonb,
  rsvp_deadline           date,
  is_published            boolean,
  meal_options            text,
  getting_there           text,
  theme                   text,
  enable_fun_rsvp_options boolean,
  smoking_notice          text,
  parking_notice          text,
  content_translations    jsonb,
  theme_tokens            jsonb,
  section_photos          jsonb,
  enable_smart_rsvp       boolean,
  primary_meal_event_id   uuid,
  runsheet                jsonb,
  is_runsheet_published   boolean,
  extra_notice            text,
  enable_open_rsvp        boolean,
  enable_photowall        boolean,
  name_order              text,
  lock_rsvp_after_deadline boolean,
  wedding_timezone        text,
  rsvp_locked             boolean
)
language sql
security definer
set search_path = public
as $$
  select
    id,
    bride_name,
    groom_name,
    wedding_date,
    venue_name,
    venue_address,
    to_char(ceremony_time,     'HH24:MI'),
    to_char(dinner_time,       'HH24:MI'),
    to_char(tea_ceremony_time, 'HH24:MI'),
    coalesce(slug, ''),
    coalesce(love_story, ''),
    coalesce(dress_code, ''),
    coalesce(hero_image_url, ''),
    coalesce(hero_focal_point, 'center'),
    coalesce(fun_qa, '[]'::jsonb),
    rsvp_deadline,
    coalesce(is_published, false),
    coalesce(meal_options, ''),
    coalesce(getting_there, ''),
    coalesce(theme, 'minimal'),
    coalesce(enable_fun_rsvp_options, false),
    coalesce(smoking_notice, ''),
    coalesce(parking_notice, ''),
    coalesce(content_translations, '{}'::jsonb),
    coalesce(theme_tokens, '{}'::jsonb),
    coalesce(section_photos, '{}'::jsonb),
    coalesce(enable_smart_rsvp, false),
    primary_meal_event_id,
    -- Draft runsheets are couple-internal coordination data: anon callers get
    -- an empty list until the couple flips the publish toggle. auth.role() is
    -- 'authenticated' for any signed-in account (couple or helper) and
    -- 'anon' / null for the public key alone.
    case
      when coalesce(is_runsheet_published, false)
        or coalesce(auth.role(), '') = 'authenticated'
      then coalesce(runsheet, '[]'::jsonb)
      else '[]'::jsonb
    end,
    coalesce(is_runsheet_published, false),
    coalesce(extra_notice, ''),
    coalesce(enable_open_rsvp, false),
    coalesce(enable_photowall, false),
    coalesce(name_order, 'bride_first'),
    coalesce(lock_rsvp_after_deadline, false),
    coalesce(nullif(trim(wedding_timezone), ''), 'Asia/Singapore'),
    public.is_rsvp_locked()
  from public.weddings
  limit 1;
$$;

-- Stays anon-callable: the PUBLIC RSVP form (RsvpPage.jsx) reads it to render the
-- couple's names/venue/theme and the enable_* flags. It is a read of non-secret
-- display config only (no guest data, and the rsvp/photowall pins are
-- deliberately NOT selected — they are read back only through the couple-only
-- get_open_rsvp_admin_config / get_photowall_admin_config RPCs), so anon read
-- is intentional, not a leak. rsvp_locked/wedding_timezone are display config too.
grant execute on function public.get_wedding_config() to anon, authenticated;

-- ═══ migrations/0012_events_for_all_guests.sql ═══

-- ─────────────────────────────────────────────────────────────────────────────
-- 0012_events_for_all_guests.sql — ask every guest about every event, and log
-- which invitations have been sent
--
-- Until now a guest was only asked about the events ticked for them in the admin
-- "Event invitations" grid, so anyone not ticked got the plain yes/no form and was
-- missing from the per-event counts. That grid is gone:
--   * get_guest_by_rsvp_token offers every active event.
--   * submit_rsvp_events enrolls the guest in the events shown to them.
--   * guests.invitation_sent_at records, for the couple only, that an invitation
--     was sent. It affects nothing else.
-- wedding_events.audience_groups ("Show to") still narrows the form. It declutters
-- and is not a secrecy mechanism (SECURITY.md).
--
-- No existing answer is rewritten: guests are enrolled as they submit.
--
-- Idempotent: guarded column add, functions replaced in place. Both functions are
-- reproduced in full (0004 §6, 0011 §4) because Postgres cannot patch a body.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. guests.invitation_sent_at ─────────────────────────────────────────────
-- Not added to get_checkin_guests, so the helper account never sees it.
alter table public.guests
  add column if not exists invitation_sent_at timestamptz;

comment on column public.guests.invitation_sent_at is
  'When the couple marked this guest''s invitation as sent (null = not sent). A record only: no RSVP form, event answer or count depends on it.';

-- ── 2. get_guest_by_rsvp_token — every active event ──────────────────────────
create or replace function public.get_guest_by_rsvp_token(p_token uuid)
returns table (
  id                 uuid,
  name               text,
  rsvp_status        text,
  meal_choice        text,
  plus_one_name      text,
  dietary_notes      text,
  relationship_group text,
  friend_subgroup    text,
  party              text,
  rsvp_message       text,
  email              text,
  wants_to_speak     text,
  plus_one_names     text[],
  invited_events     jsonb,
  event_responses    jsonb
)
language sql
security definer
set search_path = public
as $$
  select
    g.id, g.name, g.rsvp_status, g.meal_choice,
    g.plus_one_name, g.dietary_notes, g.relationship_group, g.friend_subgroup,
    g.party, g.rsvp_message, g.email, g.wants_to_speak,
    coalesce(
      array(select c.name from public.guests c where c.primary_guest_id = g.id order by c.name),
      '{}'
    ),
    -- invited_events: every active event (ordered). The form narrows it with
    -- each event's "Show to" setting; the name is kept for older clients.
    coalesce((
      select jsonb_agg(ev order by ord, st)
      from (
        select jsonb_build_object(
                 'id', e.id, 'name', e.name, 'event_date', e.event_date,
                 'start_time', to_char(e.start_time, 'HH24:MI'), 'location', e.location,
                 'requires_meal', e.requires_meal, 'requires_headcount', e.requires_headcount,
                 'sort_order', e.sort_order,
                 'content_translations', coalesce(e.content_translations, '{}'::jsonb),
                 'audience_groups', to_jsonb(coalesce(e.audience_groups, '{}'))
               ) as ev,
               e.sort_order as ord, e.start_time as st
        from public.wedding_events e
        where e.is_active
          and coalesce((select enable_smart_rsvp from public.weddings limit 1), false)
      ) s
    ), '[]'::jsonb),
    -- event_responses: current per-body per-event answers (primary + children).
    coalesce((
      select jsonb_agg(jsonb_build_object(
               'body_name', b.name, 'is_primary', b.is_primary,
               'event_id', ger.event_id, 'status', ger.status,
               'meal_choice', ger.meal_choice, 'dietary_notes', ger.dietary_notes
             ))
      from (
        select g.id as id, g.name as name, true as is_primary
        union all
        select c.id, c.name, false from public.guests c where c.primary_guest_id = g.id
      ) b
      join public.guest_event_rsvps ger on ger.guest_id = b.id and ger.invited
      join public.wedding_events e on e.id = ger.event_id and e.is_active
      where coalesce((select enable_smart_rsvp from public.weddings limit 1), false)
    ), '[]'::jsonb)
  from public.guests g
  where g.rsvp_token = p_token;
$$;

grant execute on function public.get_guest_by_rsvp_token(uuid) to anon, authenticated;

-- ── 3. submit_rsvp_events — enroll the guest, then apply their answers ───────
-- Unchanged from 0011 §4 apart from step 3b.
create or replace function public.submit_rsvp_events(
  p_token              uuid,
  p_email              text   default '',
  p_message            text   default '',
  p_wants_to_speak     text   default '',
  p_relationship_group text   default '',
  p_friend_subgroup    text   default '',
  p_party              text   default '',
  p_plus_one_names     text[] default '{}',
  p_event_responses    jsonb  default '[]'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_valid_groups  text[] := array['family', 'colleagues', 'friends', 'other', 'complicated', ''];
  v_valid_friends text[] := array['army', 'primary_school', 'secondary_school', 'tertiary', 'university', 'other', 'secret', ''];
  v_valid_parties text[] := array['bride', 'groom', ''];
  v_primary_id    uuid;
  v_party         text;
  v_clean         text[];
  v_invited       uuid[];
  v_invited_all   uuid[];
  v_resp          jsonb;
  v_body_name     text;
  v_event_id      uuid;
  v_status        text;
  v_meal          text;
  v_dietary       text;
  v_target_id     uuid;
  v_requires_meal boolean;
  v_enabled       boolean;
  v_meal_event    uuid;
  v_seed          boolean;
  v_shown         uuid[];
  v_active        uuid[];
begin
  -- #179: the couple locked the form once the RSVP deadline passed. Checked
  -- FIRST so no partial write happens, and here rather than only in the UI
  -- because anon can call this RPC directly with the public key.
  if public.is_rsvp_locked() then
    raise exception 'rsvp closed';
  end if;

  -- 1. Resolve the primary + the party side it should be filed under.
  select id,
         case when p_party = any(v_valid_parties) and p_party <> '' then p_party else party end
    into v_primary_id, v_party
  from public.guests where rsvp_token = p_token;

  if v_primary_id is null then
    raise exception 'invalid rsvp token';
  end if;

  -- Reject a malformed payload before iterating (a non-array would otherwise
  -- error inside jsonb_array_elements), then bound its size (cheap DoS guard).
  if jsonb_typeof(coalesce(p_event_responses, '[]'::jsonb)) <> 'array' then
    raise exception 'event responses must be an array';
  end if;
  if jsonb_array_length(coalesce(p_event_responses, '[]'::jsonb)) > 100 then
    raise exception 'too many event responses';
  end if;

  -- Smart-RSVP submit is a no-op unless the feature is enabled (the public form
  -- uses the legacy submit_rsvp when OFF). Load the flag + designated meal event.
  select coalesce(enable_smart_rsvp, false), primary_meal_event_id
    into v_enabled, v_meal_event
  from public.weddings limit 1;
  if not coalesce(v_enabled, false) then
    return;
  end if;

  -- 2. Update the primary's non-event fields (attendance is mirrored from events).
  update public.guests set
    email = case when p_email <> '' then left(p_email, 254) else email end,
    rsvp_message = left(coalesce(p_message, ''), 500),
    wants_to_speak = case when p_wants_to_speak in ('', 'yes', 'no') then p_wants_to_speak else wants_to_speak end,
    relationship_group = case
      when p_relationship_group = any(v_valid_groups) then p_relationship_group
      else relationship_group end,
    friend_subgroup = case
      when p_relationship_group = 'friends' and p_friend_subgroup = any(v_valid_friends) then p_friend_subgroup
      when p_relationship_group = any(v_valid_groups) and p_relationship_group <> 'friends' then ''
      else friend_subgroup end,
    party = case
      when p_party = any(v_valid_parties) and p_party <> '' then p_party else party end
  where id = v_primary_id;

  -- 3. Plus-x reconciliation (same rules as submit_rsvp): trim, dedupe, cap 6.
  select coalesce(array_agg(nm), '{}') into v_clean
  from (
    select distinct left(trim(n), 120) as nm
    from unnest(coalesce(p_plus_one_names, '{}')) as t(n)
    where trim(coalesce(n, '')) <> ''
  ) d;
  if array_length(v_clean, 1) > 6 then
    v_clean := v_clean[1:6];
  end if;

  delete from public.guests
  where primary_guest_id = v_primary_id
    and lower(trim(name)) <> all (select lower(x) from unnest(v_clean) as x);

  update public.guests set party = v_party where primary_guest_id = v_primary_id;

  insert into public.guests (name, primary_guest_id, party, rsvp_status)
  select nm, v_primary_id, v_party, 'pending'
  from unnest(v_clean) as nm
  where lower(trim(nm)) not in (
    select lower(trim(name)) from public.guests where primary_guest_id = v_primary_id
  );

  -- 3b. Every guest is asked about every active event shown to their relationship
  --     group, so enroll the primary here rather than relying on the couple to have
  --     done it. Same rule as visibleEventsFor (src/lib/eventVisibility.js): blank
  --     audience = everyone, and if that hides every event, all of them are shown.
  --     A guest with no saved answers starts from their overall RSVP so the mirror
  --     trigger can't regress it or drop their dietary notes; for anyone else a
  --     missing event was never asked, so it starts pending.
  v_seed := not exists (
    select 1 from public.guest_event_rsvps where guest_id = v_primary_id and invited
  );

  select coalesce(array_agg(e.id) filter (
           where coalesce(e.audience_groups, '{}') = '{}'
              or g.relationship_group = any(e.audience_groups)
         ), '{}'),
         coalesce(array_agg(e.id), '{}')
    into v_shown, v_active
  from public.wedding_events e
  cross join public.guests g
  where e.is_active and g.id = v_primary_id;

  if cardinality(v_shown) = 0 then
    v_shown := v_active;
  end if;

  insert into public.guest_event_rsvps (
    guest_id, event_id, invited, status, meal_choice, dietary_notes, responded_at
  )
  select
    g.id,
    e,
    true,
    case when v_seed and g.rsvp_status in ('confirmed', 'declined') then g.rsvp_status else 'pending' end,
    case when v_seed and g.rsvp_status = 'confirmed' and v_meal_event = e
         then left(coalesce(g.meal_choice, ''), 60) else '' end,
    case when v_seed and v_meal_event = e
         then left(coalesce(g.dietary_notes, ''), 500) else '' end,
    case when v_seed and g.rsvp_status in ('confirmed', 'declined') then g.rsvp_at else null end
  from public.guests g
  cross join unnest(v_shown) as e
  where g.id = v_primary_id
  on conflict (guest_id, event_id) do update set invited = true
    where not public.guest_event_rsvps.invited;

  -- 4. The primary's invited event set. Two views:
  --    v_invited      → ACTIVE invited events, used for materialization + the
  --                     self-elevation guard (matches get_guest_by_rsvp_token's
  --                     read path, so a stale/deactivated event can't be written).
  --    v_invited_all  → ALL invited events (active or not), used only for pruning,
  --                     so a merely deactivated (but still invited) event keeps its
  --                     child rows / response history.
  select coalesce(array_agg(ger.event_id) filter (where e.is_active), '{}'),
         coalesce(array_agg(ger.event_id), '{}')
    into v_invited, v_invited_all
  from public.guest_event_rsvps ger
  join public.wedding_events e on e.id = ger.event_id
  where ger.guest_id = v_primary_id and ger.invited;

  -- 5. Materialize a junction row per child × per active invited event. Seed the
  --    initial status/meal from the child's existing LEGACY RSVP so enrolling a
  --    guest who already answered under the old flow doesn't regress them to
  --    pending via the mirror trigger. `on conflict do nothing` leaves existing
  --    per-event rows untouched (re-submits never re-seed).
  insert into public.guest_event_rsvps (
    guest_id, event_id, invited, status, meal_choice, dietary_notes, responded_at
  )
  select
    c.id,
    e,
    true,
    case when c.rsvp_status in ('confirmed', 'declined') then c.rsvp_status else 'pending' end,
    case when c.rsvp_status = 'confirmed' and v_meal_event = e
         then left(coalesce(c.meal_choice, ''), 60) else '' end,
    case when c.rsvp_status = 'confirmed' and v_meal_event = e
         then left(coalesce(c.dietary_notes, ''), 500) else '' end,
    case when c.rsvp_status in ('confirmed', 'declined') then c.rsvp_at else null end
  from public.guests c
  cross join unnest(v_invited) as e
  where c.primary_guest_id = v_primary_id
  on conflict (guest_id, event_id) do nothing;

  -- 6. Prune child junctions for events the primary is no longer invited to at all
  --    (an un-invite, not a mere deactivation).
  delete from public.guest_event_rsvps
  where guest_id in (select id from public.guests where primary_guest_id = v_primary_id)
    and event_id <> all (v_invited_all);

  -- 7. Apply per-body, per-event responses.
  for v_resp in select value from jsonb_array_elements(coalesce(p_event_responses, '[]'::jsonb))
  loop
    v_body_name := coalesce(v_resp->>'body_name', '');
    begin
      v_event_id := (v_resp->>'event_id')::uuid;
    exception when others then
      continue;  -- malformed event id
    end;

    v_status := coalesce(v_resp->>'status', '');
    if v_status not in ('confirmed', 'declined') then
      continue;  -- ignore pending / invalid
    end if;

    -- Self-elevation guard: only events the party is invited to.
    if not (v_event_id = any(v_invited)) then
      continue;
    end if;

    -- Resolve the target body. The primary is identified by a blank body_name OR
    -- an explicit is_primary flag (get_guest_by_rsvp_token emits the primary with
    -- its own name + is_primary=true, so a round-tripped primary response matches).
    if trim(v_body_name) = '' or coalesce(v_resp->>'is_primary', 'false') = 'true' then
      v_target_id := v_primary_id;
    else
      select id into v_target_id
      from public.guests
      where primary_guest_id = v_primary_id and lower(trim(name)) = lower(trim(v_body_name))
      limit 1;
      if v_target_id is null then
        continue;  -- unknown / de-listed body
      end if;
    end if;

    -- Meal only for a confirmed response on a meal-bearing event.
    select requires_meal into v_requires_meal from public.wedding_events where id = v_event_id;
    v_meal := case
      when v_status = 'confirmed' and coalesce(v_requires_meal, false)
        then left(coalesce(v_resp->>'meal_choice', ''), 60)
      else '' end;
    v_dietary := left(coalesce(v_resp->>'dietary_notes', ''), 500);

    update public.guest_event_rsvps set
      status        = v_status,
      meal_choice   = v_meal,
      dietary_notes = v_dietary,
      responded_at  = now()
    where guest_id = v_target_id and event_id = v_event_id and invited;
  end loop;
end;
$$;

grant execute on function public.submit_rsvp_events(uuid, text, text, text, text, text, text, text[], jsonb)
  to anon, authenticated;

-- ═══ migrations/0013_security_and_wishes_fixes.sql ═══

-- ─────────────────────────────────────────────────────────────────────────────
-- 0013_security_and_wishes_fixes.sql — tighten anon RSVP RPCs & wishes projection
--
-- Addresses four high-priority database bugs:
--   1. Retires the legacy `submit_rsvp_by_name` RPC (unused by RsvpPage since
--      the search-and-select token flow shipped, and still callable by anon
--      without the RSVP deadline lock or Smart RSVP event reconciliation).
--   2. Escapes LIKE wildcards (`\`, `%`, `_`) in `find_guest_by_name` so
--      inputs like '%%' cannot blindly dump guest names and rsvp_tokens, and
--      disables by-name lookup while PIN-gated Open RSVP is active.
--   3. Adds `FOR UPDATE` on the singleton `weddings` row inside
--      `register_open_rsvp` (matching `begin_photowall_upload` in 0009) so
--      concurrent requests cannot race past the 20-attempt PIN lockout or
--      the 1,000-guest self-registration cap.
--   4. Excludes plus-one child rows (`primary_guest_id is not null`) from
--      `get_wishes_guests()` so plus-ones (who never receive a message box on
--      the RSVP form) do not slash participation rates or appear in Hall of
--      Silence for helper sessions.
--
-- Idempotent: drops/replaces functions cleanly in place.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. Retire legacy submit_rsvp_by_name ─────────────────────────────────────
-- RsvpPage switched to find_guest_by_name + submit_rsvp / submit_rsvp_events.
-- Leaving this RPC granted to anon allowed bypassing 0011's deadline lock and
-- 0004's per-event RSVP reconciliation.
drop function if exists public.submit_rsvp_by_name(text, text, text, text, text);
drop function if exists public.submit_rsvp_by_name(text, text, text, text, text, text, text, text);
drop function if exists public.submit_rsvp_by_name(text, text, text, text, text, text, text, text, text);

-- ── 2. Harden find_guest_by_name against LIKE wildcards & open-mode bypass ───
create or replace function public.find_guest_by_name(p_name text)
returns table (
  id         uuid,
  name       text,
  rsvp_token uuid
)
language sql
security definer
set search_path = public
as $$
  select g.id, g.name, g.rsvp_token
  from public.guests g
  where char_length(trim(coalesce(p_name, ''))) >= 2
    and g.primary_guest_id is null  -- plus-ones don't self-RSVP (#38)
    and not coalesce((select w.enable_open_rsvp from public.weddings w limit 1), false)
    and lower(g.name) like '%' ||
          replace(
            replace(
              replace(lower(trim(p_name)), '\', '\\'),
              '%', '\%'
            ),
            '_', '\_'
          ) || '%' escape '\'
  order by
    case when lower(trim(g.name)) = lower(trim(p_name)) then 0 else 1 end,
    g.name
  limit 5;
$$;

revoke all on function public.find_guest_by_name(text) from public;
grant execute on function public.find_guest_by_name(text) to anon, authenticated;

-- ── 3. Serialize register_open_rsvp with FOR UPDATE on weddings ──────────────
-- Reproduced from 0011 §5 with `for update` on the singleton weddings select
-- (same serialization pattern as begin_photowall_upload in 0009 §3).
drop function if exists public.register_open_rsvp(text, text);

create function public.register_open_rsvp(p_name text, p_pin text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean;
  v_smart   boolean;
  v_pin     text;
  v_name    text;
  v_id      uuid;
  v_token   uuid;
begin
  -- #179: the couple locked the form once the RSVP deadline passed. Checked
  -- FIRST so no partial write happens, and here rather than only in the UI
  -- because anon can call this RPC directly with the public key.
  if public.is_rsvp_locked() then
    raise exception 'rsvp closed';
  end if;

  -- Lock the singleton row for this transaction so concurrent attempts cannot
  -- read stale counts and overshoot the 20-try PIN window or 1,000-guest cap.
  select coalesce(w.enable_open_rsvp, false),
         coalesce(w.enable_smart_rsvp, false),
         trim(coalesce(w.rsvp_pin, ''))
    into v_enabled, v_smart, v_pin
    from public.weddings w
    limit 1
    for update;

  -- The PIN is mandatory for open mode; enabled-with-blank-pin (only reachable
  -- by editing the row outside upsert_wedding_config) fails closed.
  if not coalesce(v_enabled, false) or v_pin = '' then
    raise exception 'open rsvp disabled';
  end if;

  if (select count(*) from public.open_rsvp_pin_attempts
      where attempted_at > now() - interval '15 minutes') >= 20 then
    return jsonb_build_object('error', 'too_many_attempts');
  end if;

  if trim(coalesce(p_pin, '')) <> v_pin then
    delete from public.open_rsvp_pin_attempts
      where attempted_at < now() - interval '1 day';
    insert into public.open_rsvp_pin_attempts default values;
    return jsonb_build_object('error', 'invalid_pin');
  end if;

  v_name := left(trim(coalesce(p_name, '')), 120);
  if char_length(v_name) < 1 then
    raise exception 'invalid name';
  end if;

  -- Reuse an existing primary guest with the same cleaned name
  -- (case-insensitive) instead of inserting a duplicate.
  select g.id, g.rsvp_token
    into v_id, v_token
    from public.guests g
   where g.primary_guest_id is null
     and lower(trim(g.name)) = lower(v_name)
   order by g.created_at
   limit 1;

  if v_id is null then
    -- Cheap abuse guard on top of the PIN: cap total self-registered rows.
    if (select count(*) from public.guests where self_registered) >= 1000 then
      raise exception 'guest limit reached';
    end if;

    insert into public.guests (name, self_registered)
    values (v_name, true)
    returning id, rsvp_token into v_id, v_token;
  end if;

  -- Smart mode: a self-registered guest is invited to all active events so
  -- submit_rsvp_events accepts their answers. Only when the guest has no
  -- invitation rows at all — a matched pre-invited guest keeps the couple's
  -- curated set. Per the enrollment contract (0004 §2), seed status/meal from
  -- the guest's legacy answer so the mirror trigger can't regress a
  -- previously-confirmed guest to pending.
  if v_smart and not exists (
    select 1 from public.guest_event_rsvps ger where ger.guest_id = v_id
  ) then
    insert into public.guest_event_rsvps
      (guest_id, event_id, invited, status, meal_choice, responded_at)
    select v_id, e.id, true, g.rsvp_status, g.meal_choice, g.rsvp_at
      from public.wedding_events e
     cross join public.guests g
     where e.is_active and g.id = v_id
    on conflict (guest_id, event_id) do nothing;
  end if;

  return jsonb_build_object('token', v_token);
end;
$$;

revoke all on function public.register_open_rsvp(text, text) from public;
grant execute on function public.register_open_rsvp(text, text) to anon, authenticated;

-- ── 4. Exclude plus-one child rows from get_wishes_guests() ──────────────────
-- Plus-ones never receive a message input on the RSVP form; including them in
-- the wishes projection caused helper-run Wishes Wrapped to undercount
-- participation and call out plus-ones in Hall of Silence.
drop function if exists public.get_wishes_guests();
create function public.get_wishes_guests()
returns table (
  id                 uuid,
  name               text,
  party              text,
  relationship_group text,
  rsvp_status        text,
  rsvp_message       text
)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, g.name, g.party, g.relationship_group, g.rsvp_status, g.rsvp_message
  from public.guests g
  where g.primary_guest_id is null
  order by g.name asc;
$$;

revoke all on function public.get_wishes_guests() from public, anon;
grant execute on function public.get_wishes_guests() to authenticated;

comment on function public.get_wishes_guests() is
  'Intentionally helper-callable (#149): read-only primary-guest wishes projection for the D-Day Wishes Wrapped presentation. Excludes plus-one child rows and exposes name/side/relationship-group/RSVP status/well-wish message only — keep contact details, notes, tokens and financial columns OUT.';

-- ═══ migrations/0014_wishes_wrapped_metadata.sql ═══

-- ─────────────────────────────────────────────────────────────────────────────
-- 0014_wishes_wrapped_metadata.sql — expose rsvp_at & friend_subgroup in
-- get_wishes_guests() for Speed Awards and Chattiest Crew (#121)
--
-- Extends the helper-safe read-only wishes projection (0005 §8c, 0013 §4) with
-- two non-sensitive metadata fields already shown in the RSVP taxonomy:
--   * friend_subgroup — powers the "Chattiest Crew" slide (army / university / …)
--   * rsvp_at         — powers the Speed Awards ("First to Send Love" / "Better
--                       Late Than Never")
-- Still excludes plus-one child rows (primary_guest_id is null) and keeps all
-- contact details, private notes, tokens, and financial columns OUT.
--
-- Idempotent: drops and recreates the function cleanly.
-- ─────────────────────────────────────────────────────────────────────────────

drop function if exists public.get_wishes_guests();

create function public.get_wishes_guests()
returns table (
  id                 uuid,
  name               text,
  party              text,
  relationship_group text,
  friend_subgroup    text,
  rsvp_status        text,
  rsvp_at            timestamptz,
  rsvp_message       text
)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, g.name, g.party, g.relationship_group, g.friend_subgroup,
         g.rsvp_status, g.rsvp_at, g.rsvp_message
  from public.guests g
  where g.primary_guest_id is null
  order by g.name asc;
$$;

revoke all on function public.get_wishes_guests() from public, anon;
grant execute on function public.get_wishes_guests() to authenticated;

comment on function public.get_wishes_guests() is
  'Intentionally helper-callable (#149, #121): read-only primary-guest wishes projection for D-Day Wishes Wrapped. Exposes name/side/relationship-group/friend-subgroup/RSVP status/rsvp_at/well-wish message only — keep contact details, notes, tokens and financial columns OUT.';

-- ═══ migrations/0015_drop_hidden_event_answers.sql ═══

-- ─────────────────────────────────────────────────────────────────────────────
-- 0015_drop_hidden_event_answers.sql
--
-- When a guest resubmits after changing how they know the couple, their answers
-- to events they are no longer shown are removed (step 8). They used to stay,
-- counting the guest in that event and keeping their overall RSVP confirmed.
--
-- Guests already affected are corrected when they next submit.
--
-- Idempotent: the function is replaced in place. It is reproduced in full (0012 §3)
-- because Postgres cannot patch a body; only step 8 is new.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.submit_rsvp_events(
  p_token              uuid,
  p_email              text   default '',
  p_message            text   default '',
  p_wants_to_speak     text   default '',
  p_relationship_group text   default '',
  p_friend_subgroup    text   default '',
  p_party              text   default '',
  p_plus_one_names     text[] default '{}',
  p_event_responses    jsonb  default '[]'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_valid_groups  text[] := array['family', 'colleagues', 'friends', 'other', 'complicated', ''];
  v_valid_friends text[] := array['army', 'primary_school', 'secondary_school', 'tertiary', 'university', 'other', 'secret', ''];
  v_valid_parties text[] := array['bride', 'groom', ''];
  v_primary_id    uuid;
  v_party         text;
  v_clean         text[];
  v_invited       uuid[];
  v_invited_all   uuid[];
  v_resp          jsonb;
  v_body_name     text;
  v_event_id      uuid;
  v_status        text;
  v_meal          text;
  v_dietary       text;
  v_target_id     uuid;
  v_requires_meal boolean;
  v_enabled       boolean;
  v_meal_event    uuid;
  v_seed          boolean;
  v_shown         uuid[];
  v_active        uuid[];
begin
  -- #179: the couple locked the form once the RSVP deadline passed. Checked
  -- FIRST so no partial write happens, and here rather than only in the UI
  -- because anon can call this RPC directly with the public key.
  if public.is_rsvp_locked() then
    raise exception 'rsvp closed';
  end if;

  -- 1. Resolve the primary + the party side it should be filed under.
  select id,
         case when p_party = any(v_valid_parties) and p_party <> '' then p_party else party end
    into v_primary_id, v_party
  from public.guests where rsvp_token = p_token;

  if v_primary_id is null then
    raise exception 'invalid rsvp token';
  end if;

  -- Reject a malformed payload before iterating (a non-array would otherwise
  -- error inside jsonb_array_elements), then bound its size (cheap DoS guard).
  if jsonb_typeof(coalesce(p_event_responses, '[]'::jsonb)) <> 'array' then
    raise exception 'event responses must be an array';
  end if;
  if jsonb_array_length(coalesce(p_event_responses, '[]'::jsonb)) > 100 then
    raise exception 'too many event responses';
  end if;

  -- Smart-RSVP submit is a no-op unless the feature is enabled (the public form
  -- uses the legacy submit_rsvp when OFF). Load the flag + designated meal event.
  select coalesce(enable_smart_rsvp, false), primary_meal_event_id
    into v_enabled, v_meal_event
  from public.weddings limit 1;
  if not coalesce(v_enabled, false) then
    return;
  end if;

  -- 2. Update the primary's non-event fields (attendance is mirrored from events).
  update public.guests set
    email = case when p_email <> '' then left(p_email, 254) else email end,
    rsvp_message = left(coalesce(p_message, ''), 500),
    wants_to_speak = case when p_wants_to_speak in ('', 'yes', 'no') then p_wants_to_speak else wants_to_speak end,
    relationship_group = case
      when p_relationship_group = any(v_valid_groups) then p_relationship_group
      else relationship_group end,
    friend_subgroup = case
      when p_relationship_group = 'friends' and p_friend_subgroup = any(v_valid_friends) then p_friend_subgroup
      when p_relationship_group = any(v_valid_groups) and p_relationship_group <> 'friends' then ''
      else friend_subgroup end,
    party = case
      when p_party = any(v_valid_parties) and p_party <> '' then p_party else party end
  where id = v_primary_id;

  -- 3. Plus-x reconciliation (same rules as submit_rsvp): trim, dedupe, cap 6.
  select coalesce(array_agg(nm), '{}') into v_clean
  from (
    select distinct left(trim(n), 120) as nm
    from unnest(coalesce(p_plus_one_names, '{}')) as t(n)
    where trim(coalesce(n, '')) <> ''
  ) d;
  if array_length(v_clean, 1) > 6 then
    v_clean := v_clean[1:6];
  end if;

  delete from public.guests
  where primary_guest_id = v_primary_id
    and lower(trim(name)) <> all (select lower(x) from unnest(v_clean) as x);

  update public.guests set party = v_party where primary_guest_id = v_primary_id;

  insert into public.guests (name, primary_guest_id, party, rsvp_status)
  select nm, v_primary_id, v_party, 'pending'
  from unnest(v_clean) as nm
  where lower(trim(nm)) not in (
    select lower(trim(name)) from public.guests where primary_guest_id = v_primary_id
  );

  -- 3b. Every guest is asked about every active event shown to their relationship
  --     group, so enroll the primary here rather than relying on the couple to have
  --     done it. Same rule as visibleEventsFor (src/lib/eventVisibility.js): blank
  --     audience = everyone, and if that hides every event, all of them are shown.
  --     A guest with no saved answers starts from their overall RSVP so the mirror
  --     trigger can't regress it or drop their dietary notes; for anyone else a
  --     missing event was never asked, so it starts pending.
  v_seed := not exists (
    select 1 from public.guest_event_rsvps where guest_id = v_primary_id and invited
  );

  select coalesce(array_agg(e.id) filter (
           where coalesce(e.audience_groups, '{}') = '{}'
              or g.relationship_group = any(e.audience_groups)
         ), '{}'),
         coalesce(array_agg(e.id), '{}')
    into v_shown, v_active
  from public.wedding_events e
  cross join public.guests g
  where e.is_active and g.id = v_primary_id;

  if cardinality(v_shown) = 0 then
    v_shown := v_active;
  end if;

  insert into public.guest_event_rsvps (
    guest_id, event_id, invited, status, meal_choice, dietary_notes, responded_at
  )
  select
    g.id,
    e,
    true,
    case when v_seed and g.rsvp_status in ('confirmed', 'declined') then g.rsvp_status else 'pending' end,
    case when v_seed and g.rsvp_status = 'confirmed' and v_meal_event = e
         then left(coalesce(g.meal_choice, ''), 60) else '' end,
    case when v_seed and v_meal_event = e
         then left(coalesce(g.dietary_notes, ''), 500) else '' end,
    case when v_seed and g.rsvp_status in ('confirmed', 'declined') then g.rsvp_at else null end
  from public.guests g
  cross join unnest(v_shown) as e
  where g.id = v_primary_id
  on conflict (guest_id, event_id) do update set invited = true
    where not public.guest_event_rsvps.invited;

  -- 4. The primary's invited event set. Two views:
  --    v_invited      → ACTIVE invited events, used for materialization + the
  --                     self-elevation guard (matches get_guest_by_rsvp_token's
  --                     read path, so a stale/deactivated event can't be written).
  --    v_invited_all  → ALL invited events (active or not), used only for pruning,
  --                     so a merely deactivated (but still invited) event keeps its
  --                     child rows / response history.
  select coalesce(array_agg(ger.event_id) filter (where e.is_active), '{}'),
         coalesce(array_agg(ger.event_id), '{}')
    into v_invited, v_invited_all
  from public.guest_event_rsvps ger
  join public.wedding_events e on e.id = ger.event_id
  where ger.guest_id = v_primary_id and ger.invited;

  -- 5. Materialize a junction row per child × per active invited event. Seed the
  --    initial status/meal from the child's existing LEGACY RSVP so enrolling a
  --    guest who already answered under the old flow doesn't regress them to
  --    pending via the mirror trigger. `on conflict do nothing` leaves existing
  --    per-event rows untouched (re-submits never re-seed).
  insert into public.guest_event_rsvps (
    guest_id, event_id, invited, status, meal_choice, dietary_notes, responded_at
  )
  select
    c.id,
    e,
    true,
    case when c.rsvp_status in ('confirmed', 'declined') then c.rsvp_status else 'pending' end,
    case when c.rsvp_status = 'confirmed' and v_meal_event = e
         then left(coalesce(c.meal_choice, ''), 60) else '' end,
    case when c.rsvp_status = 'confirmed' and v_meal_event = e
         then left(coalesce(c.dietary_notes, ''), 500) else '' end,
    case when c.rsvp_status in ('confirmed', 'declined') then c.rsvp_at else null end
  from public.guests c
  cross join unnest(v_invited) as e
  where c.primary_guest_id = v_primary_id
  on conflict (guest_id, event_id) do nothing;

  -- 6. Prune child junctions for events the primary is no longer invited to at all
  --    (an un-invite, not a mere deactivation).
  delete from public.guest_event_rsvps
  where guest_id in (select id from public.guests where primary_guest_id = v_primary_id)
    and event_id <> all (v_invited_all);

  -- 7. Apply per-body, per-event responses.
  for v_resp in select value from jsonb_array_elements(coalesce(p_event_responses, '[]'::jsonb))
  loop
    v_body_name := coalesce(v_resp->>'body_name', '');
    begin
      v_event_id := (v_resp->>'event_id')::uuid;
    exception when others then
      continue;  -- malformed event id
    end;

    v_status := coalesce(v_resp->>'status', '');
    if v_status not in ('confirmed', 'declined') then
      continue;  -- ignore pending / invalid
    end if;

    -- Self-elevation guard: only events the party is invited to.
    if not (v_event_id = any(v_invited)) then
      continue;
    end if;

    -- Resolve the target body. The primary is identified by a blank body_name OR
    -- an explicit is_primary flag (get_guest_by_rsvp_token emits the primary with
    -- its own name + is_primary=true, so a round-tripped primary response matches).
    if trim(v_body_name) = '' or coalesce(v_resp->>'is_primary', 'false') = 'true' then
      v_target_id := v_primary_id;
    else
      select id into v_target_id
      from public.guests
      where primary_guest_id = v_primary_id and lower(trim(name)) = lower(trim(v_body_name))
      limit 1;
      if v_target_id is null then
        continue;  -- unknown / de-listed body
      end if;
    end if;

    -- Meal only for a confirmed response on a meal-bearing event.
    select requires_meal into v_requires_meal from public.wedding_events where id = v_event_id;
    v_meal := case
      when v_status = 'confirmed' and coalesce(v_requires_meal, false)
        then left(coalesce(v_resp->>'meal_choice', ''), 60)
      else '' end;
    v_dietary := left(coalesce(v_resp->>'dietary_notes', ''), 500);

    update public.guest_event_rsvps set
      status        = v_status,
      meal_choice   = v_meal,
      dietary_notes = v_dietary,
      responded_at  = now()
    where guest_id = v_target_id and event_id = v_event_id and invited;
  end loop;

  -- 8. Drop the party's answers to events they are no longer shown, for example
  --    after changing how they know the couple. Otherwise an old "yes" keeps them
  --    in that event's count and keeps their overall RSVP confirmed. This runs last
  --    so the overall status isn't recomputed from a half-applied reply. Inactive
  --    events keep their history.
  delete from public.guest_event_rsvps
  where event_id = any(v_active) and event_id <> all (v_shown)
    and guest_id in (
      select id from public.guests where id = v_primary_id or primary_guest_id = v_primary_id
    );
end;
$$;

grant execute on function public.submit_rsvp_events(uuid, text, text, text, text, text, text, text[], jsonb)
  to anon, authenticated;

-- ═══ migrations/0016_rsvp_group_settings.sql ═══

-- ─────────────────────────────────────────────────────────────────────────────
-- 0016_rsvp_group_settings.sql
--
-- RSVP form settings by relationship group, set in Wedding Setup:
--   * plus_one_limits: how many additional guests each group may add, e.g.
--     {"family": 6, "colleagues": 0}. A group that isn't listed uses the app's
--     default (src/lib/rsvpGroupSettings.js).
--   * speech_groups: the groups asked about giving a speech. Null asks everyone.
-- Nothing changes until the couple saves them, which the existing weddings_write
-- policy allows.
--
-- Idempotent. get_wedding_config is reproduced from 0011 because Postgres cannot
-- patch a body; only the two new columns are added.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.weddings
  add column if not exists plus_one_limits jsonb not null default '{}'::jsonb
    check (jsonb_typeof(plus_one_limits) = 'object'),
  add column if not exists speech_groups text[];

drop function if exists public.get_wedding_config();

create or replace function public.get_wedding_config()
returns table (
  id                      uuid,
  bride_name              text,
  groom_name              text,
  wedding_date            date,
  venue_name              text,
  venue_address           text,
  ceremony_time           text,
  dinner_time             text,
  tea_ceremony_time       text,
  slug                    text,
  love_story              text,
  dress_code              text,
  hero_image_url          text,
  hero_focal_point        text,
  fun_qa                  jsonb,
  rsvp_deadline           date,
  is_published            boolean,
  meal_options            text,
  getting_there           text,
  theme                   text,
  enable_fun_rsvp_options boolean,
  smoking_notice          text,
  parking_notice          text,
  content_translations    jsonb,
  theme_tokens            jsonb,
  section_photos          jsonb,
  enable_smart_rsvp       boolean,
  primary_meal_event_id   uuid,
  runsheet                jsonb,
  is_runsheet_published   boolean,
  extra_notice            text,
  enable_open_rsvp        boolean,
  enable_photowall        boolean,
  name_order              text,
  plus_one_limits         jsonb,
  speech_groups           text[],
  lock_rsvp_after_deadline boolean,
  wedding_timezone        text,
  rsvp_locked             boolean
)
language sql
security definer
set search_path = public
as $$
  select
    id,
    bride_name,
    groom_name,
    wedding_date,
    venue_name,
    venue_address,
    to_char(ceremony_time,     'HH24:MI'),
    to_char(dinner_time,       'HH24:MI'),
    to_char(tea_ceremony_time, 'HH24:MI'),
    coalesce(slug, ''),
    coalesce(love_story, ''),
    coalesce(dress_code, ''),
    coalesce(hero_image_url, ''),
    coalesce(hero_focal_point, 'center'),
    coalesce(fun_qa, '[]'::jsonb),
    rsvp_deadline,
    coalesce(is_published, false),
    coalesce(meal_options, ''),
    coalesce(getting_there, ''),
    coalesce(theme, 'minimal'),
    coalesce(enable_fun_rsvp_options, false),
    coalesce(smoking_notice, ''),
    coalesce(parking_notice, ''),
    coalesce(content_translations, '{}'::jsonb),
    coalesce(theme_tokens, '{}'::jsonb),
    coalesce(section_photos, '{}'::jsonb),
    coalesce(enable_smart_rsvp, false),
    primary_meal_event_id,
    -- Draft runsheets are couple-internal coordination data: anon callers get
    -- an empty list until the couple flips the publish toggle. auth.role() is
    -- 'authenticated' for any signed-in account (couple or helper) and
    -- 'anon' / null for the public key alone.
    case
      when coalesce(is_runsheet_published, false)
        or coalesce(auth.role(), '') = 'authenticated'
      then coalesce(runsheet, '[]'::jsonb)
      else '[]'::jsonb
    end,
    coalesce(is_runsheet_published, false),
    coalesce(extra_notice, ''),
    coalesce(enable_open_rsvp, false),
    coalesce(enable_photowall, false),
    coalesce(name_order, 'bride_first'),
    plus_one_limits,
    speech_groups,
    coalesce(lock_rsvp_after_deadline, false),
    coalesce(nullif(trim(wedding_timezone), ''), 'Asia/Singapore'),
    public.is_rsvp_locked()
  from public.weddings
  limit 1;
$$;

-- Stays anon-callable: the PUBLIC RSVP form (RsvpPage.jsx) reads it to render the
-- couple's names/venue/theme and the enable_* flags. It is a read of non-secret
-- display config only (no guest data, and the rsvp/photowall pins are
-- deliberately NOT selected — they are read back only through the couple-only
-- get_open_rsvp_admin_config / get_photowall_admin_config RPCs), so anon read
-- is intentional, not a leak. rsvp_locked/wedding_timezone are display config too.
grant execute on function public.get_wedding_config() to anon, authenticated;

-- ═══ migrations/0017_setup_checklist.sql ═══

-- ─────────────────────────────────────────────────────────────────────────────
-- 0017_setup_checklist.sql — lets the dashboard tell the couple when the bridal
-- team account still has to be created
--
-- The browser can't read auth.users, so this answers one yes/no question about
-- one email. Couple-only: a helper gets null, and anon can't call it.
-- Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.auth_account_exists(p_email text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.is_helper() then
    exists (select 1 from auth.users where lower(email) = lower(trim(p_email)))
  end;
$$;

revoke all on function public.auth_account_exists(text) from public, anon;
grant execute on function public.auth_account_exists(text) to authenticated;
