-- A swap fills the gig's shopping list from its recipe. Run after 20261216000000_remove_idea.sql.
-- Swapping used to empty the list, since it was for the old dish. Now the new
-- recipe's ingredients go in instead, so whoever has the gig sees them on By person.

-- Ingredients can run longer than a typed item ("1 cup flat-leaf parsley, finely chopped").
alter table public.shopping_items drop constraint if exists shopping_items_text_check;
alter table public.shopping_items add constraint shopping_items_text_check check (char_length(text) between 1 and 200);

-- Replace a gig's shopping list with a (cleaned) recipe's ingredients. No recipe leaves it empty.
create or replace function tinsel_private.list_from_recipe(p_gig text, p_recipe jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.shopping_items where gig_id = p_gig;
  insert into public.shopping_items (gig_id, text, position)
  select p_gig, x, n - 1
  from (
    select tinsel_private.clean(e, 200) as x, n
    from jsonb_array_elements_text(case when jsonb_typeof(p_recipe -> 'ingredients') = 'array' then p_recipe -> 'ingredients' else '[]'::jsonb end)
      with ordinality as t(e, n)
  ) s
  where x is not null and n <= 60;
end $$;
revoke all on function tinsel_private.list_from_recipe(text, jsonb) from public;

-- Same as before, but the list comes from the idea's recipe.
create or replace function public.host_swap_in(p_pin text, p_idea bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare i public.swap_ideas;
begin
  if not tinsel_private.host_ok(p_pin) then return false; end if;
  select * into i from public.swap_ideas where id = p_idea;
  if not found then raise exception 'That idea is gone' using errcode = '22023'; end if;
  update public.gigs
  set was_title = coalesce(was_title, title), title = left(i.text, 60), emoji = coalesce(i.emoji, emoji), recipe = i.recipe
  where id = i.gig_id;
  delete from public.swap_ideas where gig_id = i.gig_id;
  perform tinsel_private.list_from_recipe(i.gig_id, i.recipe);
  return true;
end $$;

-- Same as before, but the list comes from the recipe.
create or replace function public.swap_now(p_gig text, p_text text, p_emoji text, p_by text, p_recipe jsonb default null, p_pin text default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_text text := tinsel_private.need(tinsel_private.clean(p_text, 40), 'Idea');
declare v_by text := tinsel_private.need(tinsel_private.clean(p_by, 20), 'Name');
declare v_emoji text := tinsel_private.clean(p_emoji, 16);
declare v_recipe jsonb := tinsel_private.clean_recipe(p_recipe);
declare v_mode text := coalesce((select value from public.settings where key = 'swap_mode'), 'host');
declare g public.gigs;
begin
  select * into g from public.gigs where id = p_gig;
  if not found then raise exception 'No such gig' using errcode = '22023'; end if;
  if not (
    v_mode = 'everyone'
    or (v_mode = 'owners' and lower(g.taken_by) = lower(v_by))
    or (p_pin is not null and tinsel_private.host_ok(p_pin))
  ) then
    return false;
  end if;
  update public.gigs
  set was_title = coalesce(was_title, title), title = v_text, emoji = coalesce(v_emoji, emoji), recipe = v_recipe
  where id = p_gig;
  delete from public.swap_ideas where gig_id = p_gig;
  perform tinsel_private.list_from_recipe(p_gig, v_recipe);
  return true;
end $$;
