-- Daily limit on recipe searches. Run after 20261213000000_recipes.sql.
-- Finding a recipe from a dish name asks Claude to search the web, which costs a
-- little each time. /api/recipe asks this function before every search it pays
-- for (repeat searches are answered from Vercel's cache and don't count).
-- Anyone can call it, so the worst a stranger can do is use up today's searches.

create table if not exists tinsel_private.recipe_search_days (
  day date primary key,
  used int not null default 0
);

-- True when there's room today (Sydney time), and counts the search.
-- To allow more or fewer searches a day, change 30 and run this again.
create or replace function public.claim_recipe_search() returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_used int;
begin
  insert into tinsel_private.recipe_search_days as d (day, used)
  values ((now() at time zone 'Australia/Sydney')::date, 1)
  on conflict (day) do update set used = d.used + 1
  returning used into v_used;
  delete from tinsel_private.recipe_search_days where day < current_date - 60;
  return v_used <= 30;
end $$;

revoke all on function public.claim_recipe_search() from public;
grant execute on function public.claim_recipe_search() to anon, authenticated;
