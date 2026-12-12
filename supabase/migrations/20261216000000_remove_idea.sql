-- Deleting swap ideas. Run after 20261215000000_instant_swap.sql.
-- Whoever suggested an idea can delete it, and the host can delete any idea.
-- Its votes go with it. There are no logins, so "whoever suggested it" means
-- whoever is using that name.

create or replace function public.remove_idea(p_idea bigint, p_by text, p_pin text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare i public.swap_ideas;
begin
  select * into i from public.swap_ideas where id = p_idea;
  if not found then return true; end if; -- already gone
  if not (
    lower(i."by") = lower(coalesce(tinsel_private.clean(p_by, 20), ''))
    or (p_pin is not null and tinsel_private.host_ok(p_pin))
  ) then
    return false;
  end if;
  delete from public.swap_ideas where id = p_idea;
  return true;
end $$;

revoke all on function public.remove_idea(bigint, text, text) from public;
grant execute on function public.remove_idea(bigint, text, text) to anon, authenticated;
