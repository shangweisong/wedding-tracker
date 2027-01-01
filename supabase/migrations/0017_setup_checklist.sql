-- ─────────────────────────────────────────────────────────────────────────────
-- 0017_setup_checklist.sql — lets the dashboard tell the couple when the bridal
-- team account still has to be created
--
-- The browser can't read auth.users, so this answers one yes/no question about
-- one email. Couple-only: a helper gets null, and anon can't call it.
-- Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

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
