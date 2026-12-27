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
