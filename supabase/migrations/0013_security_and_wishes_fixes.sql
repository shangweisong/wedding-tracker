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
