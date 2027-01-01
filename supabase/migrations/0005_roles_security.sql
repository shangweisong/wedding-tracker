-- 0005_roles_security.sql — role enforcement at the database layer (#92, #99)
--
-- Consolidated from: 0001_init (§RLS guests), 0002_draw_and_submissions
--                    (submissions/receipts policies), 0003_rsvp_seating
--                    (tables policies), 0009_smart_rsvp (event-table policies),
--                    0010_role_enforcement, 0015_guard_config_rpcs (§4 comments),
--                    0016_helper_guest_projection,
--                    0012_dday_helper_features (§2-4: set_guest_angbao_received,
--                    final get_checkin_guests, get_wishes_guests),
--                    0013_security_and_wishes_fixes (§4) and
--                    0014_wishes_wrapped_metadata (final get_wishes_guests),
--                    0017_setup_checklist (auth_account_exists)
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
-- the anonymous public RSVP surface. Plus-ones are left out: the RSVP form never
-- gives them a message box, so they would only drag down the participation rate.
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

-- ── 8e. auth_account_exists — has the bridal team account been created? ───────
-- The browser can't read auth.users, so this answers one yes/no question about
-- one email for the dashboard's setup steps. Couple-only: a helper gets null, and
-- anon can't call it.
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
