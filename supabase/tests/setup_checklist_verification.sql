-- Manual verification for auth_account_exists (0005_roles_security.sql).
--
-- Run by hand after applying migrations (Supabase SQL editor or psql). Everything
-- is ROLLED BACK. Expected output: a NOTICE line and no ERROR.
begin;

do $$
declare
  v_helper text;
begin
  select value into v_helper from public.app_config where key = 'helper_email';

  perform set_config('request.jwt.claims', '{"email": "zz-couple@example.com"}', true);
  assert public.auth_account_exists('zz-nobody@example.com') = false, 'no such account';
  insert into auth.users (id, email) values (gen_random_uuid(), 'zz-team@example.com');
  assert public.auth_account_exists(' ZZ-Team@example.com ') = true, 'found, whatever the case';

  perform set_config('request.jwt.claims', json_build_object('email', v_helper)::text, true);
  assert public.auth_account_exists('zz-team@example.com') is null, 'a helper learns nothing';

  assert not has_function_privilege('anon', 'public.auth_account_exists(text)', 'execute'), 'not public';
  raise notice 'setup checklist: ok';
end $$;

rollback;
