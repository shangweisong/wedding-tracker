-- Manual verification for asking every guest about every event
-- (0004_smart_rsvp.sql) and guests.invitation_sent_at (0002_rsvp_seating.sql).
--
-- Run by hand after applying migrations (Supabase SQL editor or psql). Everything
-- is ROLLED BACK. Expected output: NOTICE lines and no ERROR.
begin;

do $$
declare
  v_wedding uuid;
  v_rom     uuid;
  v_lunch   uuid;
  v_off     uuid;
  v_guest   uuid;
  v_token   uuid;
  v_events  jsonb;
  v_g       public.guests%rowtype;
  v_n       int;
begin
  -- ── Fixtures ───────────────────────────────────────────────────────────────
  select id into v_wedding from public.weddings limit 1;
  if v_wedding is null then
    insert into public.weddings default values returning id into v_wedding;
  end if;
  update public.wedding_events set is_active = false;
  insert into public.wedding_events (wedding_id, name, is_active, audience_groups)
    values (v_wedding, 'ROM', true, array['family']) returning id into v_rom;
  insert into public.wedding_events (wedding_id, name, is_active, requires_meal)
    values (v_wedding, 'Lunch', true, true) returning id into v_lunch;
  insert into public.wedding_events (wedding_id, name, is_active)
    values (v_wedding, 'Off', false) returning id into v_off;
  update public.weddings
    set enable_smart_rsvp = true, primary_meal_event_id = v_lunch, lock_rsvp_after_deadline = false;

  -- ── 1. A guest nobody ticked is offered every active event ─────────────────
  insert into public.guests (name, rsvp_status, dietary_notes)
    values ('Zz Family', 'pending', 'No nuts') returning id, rsvp_token into v_guest, v_token;
  select invited_events into v_events from public.get_guest_by_rsvp_token(v_token);
  assert jsonb_array_length(v_events) = 2, 'every active event is offered: ' || v_events::text;

  -- ── 2. Their answers are accepted, and the overall status follows ──────────
  perform public.submit_rsvp_events(
    p_token => v_token, p_relationship_group => 'family', p_plus_one_names => array['Zz Plus'],
    p_event_responses => jsonb_build_array(
      jsonb_build_object('is_primary', true, 'event_id', v_rom, 'status', 'declined'),
      jsonb_build_object('is_primary', true, 'event_id', v_lunch, 'status', 'confirmed',
                         'meal_choice', 'Halal', 'dietary_notes', 'No nuts'),
      jsonb_build_object('body_name', 'Zz Plus', 'event_id', v_lunch, 'status', 'confirmed', 'meal_choice', 'Normal'),
      jsonb_build_object('is_primary', true, 'event_id', v_off, 'status', 'confirmed')));
  select * into v_g from public.guests where id = v_guest;
  assert v_g.rsvp_status = 'confirmed' and v_g.meal_choice = 'Halal' and v_g.dietary_notes = 'No nuts',
    'overall RSVP follows the event answers';
  select count(*) into v_n from public.guest_event_rsvps where guest_id = v_guest;
  assert v_n = 2, 'an inactive event cannot be answered';
  select count(*) into v_n from public.guest_event_rsvps r join public.guests g on g.id = r.guest_id
    where g.primary_guest_id = v_guest and r.status = 'confirmed';
  assert v_n = 1, 'the additional guest''s answer is saved';

  -- ── 3. "Show to" keeps a colleague out of a family-only event ──────────────
  insert into public.guests (name) values ('Zz Colleague') returning id, rsvp_token into v_guest, v_token;
  perform public.submit_rsvp_events(
    p_token => v_token, p_relationship_group => 'colleagues',
    p_event_responses => jsonb_build_array(
      jsonb_build_object('is_primary', true, 'event_id', v_rom, 'status', 'declined'),
      jsonb_build_object('is_primary', true, 'event_id', v_lunch, 'status', 'declined')));
  select count(*) into v_n from public.guest_event_rsvps where guest_id = v_guest;
  assert v_n = 1, 'only the event shown to them is saved';
  select * into v_g from public.guests where id = v_guest;
  assert v_g.rsvp_status = 'declined', 'declining all shown events declines overall, got ' || v_g.rsvp_status;

  -- ── 4. An earlier overall reply is kept until each event is answered ───────
  insert into public.guests (name, rsvp_status, meal_choice, dietary_notes, relationship_group)
    values ('Zz Earlier', 'confirmed', 'Normal', 'Halal', 'family') returning id, rsvp_token into v_guest, v_token;
  perform public.submit_rsvp_events(
    p_token => v_token, p_relationship_group => 'family',
    p_event_responses => jsonb_build_array(
      jsonb_build_object('is_primary', true, 'event_id', v_rom, 'status', 'declined')));
  select * into v_g from public.guests where id = v_guest;
  assert v_g.rsvp_status = 'confirmed' and v_g.meal_choice = 'Normal' and v_g.dietary_notes = 'Halal',
    'one "no" does not decline or wipe the rest';

  -- ── 5. An old un-invite no longer blocks an answer ─────────────────────────
  insert into public.guests (name) values ('Zz Uninvited') returning id, rsvp_token into v_guest, v_token;
  insert into public.guest_event_rsvps (guest_id, event_id, invited) values (v_guest, v_lunch, false);
  perform public.submit_rsvp_events(
    p_token => v_token,
    p_event_responses => jsonb_build_array(
      jsonb_build_object('is_primary', true, 'event_id', v_lunch, 'status', 'confirmed')));
  select * into v_g from public.guests where id = v_guest;
  assert v_g.rsvp_status = 'confirmed', 'the answer is accepted';

  -- ── 6. The sent log starts empty and leaves the RSVP alone ─────────────────
  assert v_g.invitation_sent_at is null, 'not sent by default';
  update public.guests set invitation_sent_at = now() where id = v_guest;
  select * into v_g from public.guests where id = v_guest;
  assert v_g.rsvp_status = 'confirmed' and v_g.invitation_sent_at is not null, 'marking sent changes nothing else';

  raise notice 'events for all guests: ok';
end $$;

rollback;
