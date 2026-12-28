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
