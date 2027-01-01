-- Manual verification for dropping answers to hidden events
-- (submit_rsvp_events step 8, 0004_smart_rsvp.sql).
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
  v_n       int;
  v_status  text;
begin
  select id into v_wedding from public.weddings limit 1;
  if v_wedding is null then
    insert into public.weddings default values returning id into v_wedding;
  end if;
  update public.wedding_events set is_active = false;
  insert into public.wedding_events (wedding_id, name, is_active, audience_groups)
    values (v_wedding, 'ROM', true, array['family']) returning id into v_rom;
  insert into public.wedding_events (wedding_id, name, is_active)
    values (v_wedding, 'Lunch', true) returning id into v_lunch;
  insert into public.wedding_events (wedding_id, name, is_active)
    values (v_wedding, 'Off', false) returning id into v_off;
  update public.weddings
    set enable_smart_rsvp = true, primary_meal_event_id = null, lock_rsvp_after_deadline = false;

  -- ── 1. Family says yes to both, with an additional guest ───────────────────
  insert into public.guests (name) values ('Zz Switch') returning id, rsvp_token into v_guest, v_token;
  perform public.submit_rsvp_events(
    p_token => v_token, p_relationship_group => 'family', p_plus_one_names => array['Zz Plus'],
    p_event_responses => jsonb_build_array(
      jsonb_build_object('is_primary', true, 'event_id', v_rom, 'status', 'confirmed'),
      jsonb_build_object('is_primary', true, 'event_id', v_lunch, 'status', 'confirmed'),
      jsonb_build_object('body_name', 'Zz Plus', 'event_id', v_rom, 'status', 'confirmed')));
  select count(*) into v_n from public.guest_event_rsvps where event_id = v_rom and status = 'confirmed';
  assert v_n = 2, 'both are counted for ROM';
  insert into public.guest_event_rsvps (guest_id, event_id, invited, status) values (v_guest, v_off, true, 'declined');

  -- ── 2. As a friend, ROM is no longer theirs to answer ──────────────────────
  perform public.submit_rsvp_events(
    p_token => v_token, p_relationship_group => 'friends', p_plus_one_names => array['Zz Plus'],
    p_event_responses => jsonb_build_array(
      jsonb_build_object('is_primary', true, 'event_id', v_lunch, 'status', 'confirmed')));
  select count(*) into v_n from public.guest_event_rsvps where event_id = v_rom;
  assert v_n = 0, 'nobody in the party is counted for ROM any more';
  select rsvp_status into v_status from public.guests where id = v_guest;
  assert v_status = 'confirmed', 'still coming to lunch';
  select count(*) into v_n from public.guest_event_rsvps where guest_id = v_guest and event_id = v_off;
  assert v_n = 1, 'an inactive event keeps its history';

  -- ── 3. Declining what is left declines overall ─────────────────────────────
  perform public.submit_rsvp_events(
    p_token => v_token, p_relationship_group => 'family',
    p_event_responses => jsonb_build_array(
      jsonb_build_object('is_primary', true, 'event_id', v_rom, 'status', 'confirmed'),
      jsonb_build_object('is_primary', true, 'event_id', v_lunch, 'status', 'confirmed')));
  perform public.submit_rsvp_events(
    p_token => v_token, p_relationship_group => 'colleagues',
    p_event_responses => jsonb_build_array(
      jsonb_build_object('is_primary', true, 'event_id', v_lunch, 'status', 'declined')));
  select rsvp_status into v_status from public.guests where id = v_guest;
  assert v_status = 'declined', 'an old "yes" to a hidden event does not keep them confirmed';

  raise notice 'drop hidden event answers: ok';
end $$;

rollback;
