-- Manual verification for the RSVP lookup, PIN and wishes fixes
-- (0002_rsvp_seating.sql, 0005_roles_security.sql, 0008_open_rsvp.sql):
--   1. submit_rsvp_by_name is dropped (cannot bypass deadline lock).
--   2. find_guest_by_name escapes %, _, \ wildcards and returns no rows when
--      enable_open_rsvp is on.
--   3. register_open_rsvp still works and locks weddings FOR UPDATE.
--   4. get_wishes_guests excludes plus-one child rows (primary_guest_id is not null).
--
-- Run by hand in the Supabase SQL editor or `psql` against a local stack.
-- Runs inside a rolled-back transaction so no fixtures persist.

begin;

insert into public.weddings (bride_name, groom_name, wedding_date, slug, enable_open_rsvp, rsvp_pin)
values ('Sec Bride', 'Sec Groom', current_date + 100, 'sec-test', false, '4321')
on conflict ((true)) do update
  set enable_open_rsvp = false,
      rsvp_pin         = '4321';

-- ── 1. submit_rsvp_by_name is gone ───────────────────────────────────────────
do $$
begin
  assert not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'submit_rsvp_by_name'
  ), 'submit_rsvp_by_name should be dropped';
end $$;

-- ── 2. find_guest_by_name wildcard escaping & open-mode guard ────────────────
do $$
declare
  v_primary_id uuid;
  v_hits       int;
begin
  insert into public.guests (name, rsvp_status, rsvp_message)
  values ('Alice Wonderland', 'confirmed', 'Congrats!')
  returning id into v_primary_id;

  insert into public.guests (name, primary_guest_id, rsvp_status)
  values ('Bob PlusOne', v_primary_id, 'confirmed');

  -- Wildcards must be treated as literal characters, not match-all.
  select count(*) into v_hits from public.find_guest_by_name('%%');
  assert v_hits = 0, format('%% wildcard matched %s rows', v_hits);

  select count(*) into v_hits from public.find_guest_by_name('__');
  assert v_hits = 0, format('__ wildcard matched %s rows', v_hits);

  -- Normal partial match still works for primary guests.
  select count(*) into v_hits from public.find_guest_by_name('Alice');
  assert v_hits >= 1, 'normal partial match should find Alice Wonderland';

  -- When PIN-gated Open RSVP is on, find_guest_by_name returns 0 rows.
  update public.weddings set enable_open_rsvp = true;
  select count(*) into v_hits from public.find_guest_by_name('Alice');
  assert v_hits = 0, format('find_guest_by_name returned %s rows while open RSVP is enabled', v_hits);

  -- ── 3. get_wishes_guests excludes plus-one child rows ──────────────────────
  assert exists (select 1 from public.get_wishes_guests() where id = v_primary_id),
    'primary guest should appear in get_wishes_guests()';
  assert not exists (select 1 from public.get_wishes_guests() where name = 'Bob PlusOne'),
    'plus-one child row must be excluded from get_wishes_guests()';
end $$;

-- ── 4. register_open_rsvp locks weddings FOR UPDATE & works normally ─────────
do $$
declare
  v_res jsonb;
  v_src text;
begin
  select pg_get_functiondef('public.register_open_rsvp(text, text)'::regprocedure) into v_src;
  assert v_src ilike '%for update%', 'register_open_rsvp must lock weddings FOR UPDATE';

  update public.weddings set enable_open_rsvp = true, rsvp_pin = '4321', lock_rsvp_after_deadline = false;
  v_res := public.register_open_rsvp('Open Mode Tester', '4321');
  assert v_res ? 'token', format('expected token, got %s', v_res);
end $$;

rollback;
