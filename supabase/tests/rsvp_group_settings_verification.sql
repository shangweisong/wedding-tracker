-- Manual verification for the RSVP settings by group (columns in
-- 0003_weddings_page.sql, get_wedding_config in 0004_smart_rsvp.sql).
--
-- Run by hand after applying migrations (Supabase SQL editor or psql). Everything
-- is ROLLED BACK. Expected output: a NOTICE line and no ERROR.
begin;

do $$
declare
  v_limits jsonb;
  v_groups text[];
  v_token  uuid;
  v_speech text;
begin
  if not exists (select 1 from public.weddings) then
    insert into public.weddings default values;
  end if;

  update public.weddings
    set plus_one_limits = '{"colleagues": 2}', speech_groups = '{family}', lock_rsvp_after_deadline = false;
  select plus_one_limits, speech_groups into v_limits, v_groups from public.get_wedding_config();
  assert v_limits = '{"colleagues": 2}', 'the RSVP form can read the limits';
  assert v_groups = '{family}', 'and the speech groups';

  -- The form sends no speech answer for a guest who isn't asked.
  insert into public.guests (name, wants_to_speak) values ('Zz Speech', 'yes') returning rsvp_token into v_token;
  perform public.submit_rsvp(p_token => v_token, p_status => 'confirmed', p_wants_to_speak => null);
  select wants_to_speak into v_speech from public.guests where rsvp_token = v_token;
  assert v_speech = 'yes', 'a saved speech answer is kept';

  begin
    update public.weddings set plus_one_limits = '[]';
    raise exception 'a non-object must be refused';
  exception when check_violation then null;
  end;

  assert has_function_privilege('anon', 'public.get_wedding_config()', 'execute'), 'still public';
  raise notice 'rsvp group settings: ok';
end $$;

rollback;
