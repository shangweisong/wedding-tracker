-- Manual verification for get_wishes_guests (0005_roles_security.sql):
-- Verifies get_wishes_guests() exposes friend_subgroup & rsvp_at, excludes
-- plus-one child rows, omits sensitive columns, and remains authenticated-only.

begin;

do $$
declare
  v_primary uuid;
  v_row     record;
begin
  insert into public.guests (name, relationship_group, friend_subgroup, rsvp_status, rsvp_at, rsvp_message, email, angbao_amount)
  values ('Wrapped Primary', 'friends', 'university', 'confirmed', now() - interval '10 days', 'Best wishes!', 'secret@example.com', 500)
  returning id into v_primary;

  insert into public.guests (name, primary_guest_id, rsvp_status)
  values ('Wrapped PlusOne', v_primary, 'confirmed');

  select * into v_row from public.get_wishes_guests() where id = v_primary;
  assert v_row.friend_subgroup = 'university', 'friend_subgroup missing';
  assert v_row.rsvp_at is not null, 'rsvp_at missing';
  assert not (to_jsonb(v_row) ? 'email'), 'email must stay excluded';
  assert not (to_jsonb(v_row) ? 'angbao_amount'), 'angbao_amount must stay excluded';

  assert not exists (select 1 from public.get_wishes_guests() where name = 'Wrapped PlusOne'),
    'plus-one child rows must remain excluded';

  assert not has_function_privilege('anon', 'public.get_wishes_guests()', 'execute'),
    'get_wishes_guests must not be executable by anon';
  assert has_function_privilege('authenticated', 'public.get_wishes_guests()', 'execute'),
    'get_wishes_guests must be executable by authenticated';
end $$;

rollback;
