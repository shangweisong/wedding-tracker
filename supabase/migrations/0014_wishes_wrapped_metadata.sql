-- ─────────────────────────────────────────────────────────────────────────────
-- 0014_wishes_wrapped_metadata.sql — expose rsvp_at & friend_subgroup in
-- get_wishes_guests() for Speed Awards and Chattiest Crew (#121)
--
-- Extends the helper-safe read-only wishes projection (0005 §8c, 0013 §4) with
-- two non-sensitive metadata fields already shown in the RSVP taxonomy:
--   * friend_subgroup — powers the "Chattiest Crew" slide (army / university / …)
--   * rsvp_at         — powers the Speed Awards ("First to Send Love" / "Better
--                       Late Than Never")
-- Still excludes plus-one child rows (primary_guest_id is null) and keeps all
-- contact details, private notes, tokens, and financial columns OUT.
--
-- Idempotent: drops and recreates the function cleanly.
-- ─────────────────────────────────────────────────────────────────────────────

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
