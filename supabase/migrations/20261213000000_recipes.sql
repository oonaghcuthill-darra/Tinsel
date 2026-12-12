-- Recipes on gigs and swap ideas. Run after 20261212000000_settings.sql.
-- A recipe is read from a pasted link by /api/recipe, then stored here so the
-- card can show the ingredients and method without asking the recipe site again.

alter table public.gigs add column if not exists recipe jsonb
  check (recipe is null or octet_length(recipe::text) <= 60000);
alter table public.swap_ideas add column if not exists recipe jsonb
  check (recipe is null or octet_length(recipe::text) <= 60000);

-- Keep only the fields the app shows, trimmed to size. Null when there is no link.
create or replace function tinsel_private.clean_recipe(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v_url text;
declare v_ing jsonb;
declare v_steps jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return null; end if;
  v_url := tinsel_private.clean(p ->> 'url', 500);
  if v_url is null then return null; end if;
  if v_url !~ '^https?://[^\s<>"'']+$' then
    raise exception 'That recipe link doesn''t look right' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(x order by n), '[]'::jsonb) into v_ing
  from (
    select tinsel_private.clean(e, 200) as x, n
    from jsonb_array_elements_text(case when jsonb_typeof(p -> 'ingredients') = 'array' then p -> 'ingredients' else '[]'::jsonb end)
      with ordinality as t(e, n)
  ) s where x is not null and n <= 60;
  select coalesce(jsonb_agg(x order by n), '[]'::jsonb) into v_steps
  from (
    select tinsel_private.clean(e, 800) as x, n
    from jsonb_array_elements_text(case when jsonb_typeof(p -> 'steps') = 'array' then p -> 'steps' else '[]'::jsonb end)
      with ordinality as t(e, n)
  ) s where x is not null and n <= 40;
  return jsonb_build_object(
    'url', v_url,
    'title', coalesce(tinsel_private.clean(p ->> 'title', 120), ''),
    'site', coalesce(tinsel_private.clean(p ->> 'site', 80), ''),
    'serves', tinsel_private.clean(p ->> 'serves', 40),
    'ingredients', v_ing,
    'steps', v_steps
  );
end $$;
revoke all on function tinsel_private.clean_recipe(jsonb) from public;

-- Guests can attach a recipe to a swap idea. The old four-argument version goes,
-- so calls without a recipe land on this one.
drop function if exists public.add_idea(text, text, text, text);
create or replace function public.add_idea(p_gig text, p_text text, p_emoji text, p_by text, p_recipe jsonb default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_text text := tinsel_private.need(tinsel_private.clean(p_text, 40), 'Idea');
declare v_by text := tinsel_private.need(tinsel_private.clean(p_by, 20), 'Name');
declare v_emoji text := tinsel_private.clean(p_emoji, 16);
declare v_recipe jsonb := tinsel_private.clean_recipe(p_recipe);
declare v_id bigint;
begin
  if not exists (select 1 from public.gigs where id = p_gig) then
    raise exception 'No such gig' using errcode = '22023';
  end if;
  if (select count(*) from public.swap_ideas where gig_id = p_gig) >= 30 then
    raise exception 'That gig has plenty of ideas already' using errcode = '22023';
  end if;
  insert into public.swap_ideas (gig_id, text, emoji, by, recipe) values (p_gig, v_text, v_emoji, v_by, v_recipe) returning id into v_id;
  insert into public.swap_votes (idea_id, voter) values (v_id, v_by);
  return v_id;
end $$;
revoke all on function public.add_idea(text, text, text, text, jsonb) from public;
grant execute on function public.add_idea(text, text, text, text, jsonb) to anon, authenticated;

-- Swapping an idea in also swaps in its recipe. The old recipe was for the old
-- dish, so an idea without one clears it.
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
  delete from public.shopping_items where gig_id = i.gig_id;
  return true;
end $$;

-- Same as before, plus the recipe. A save without a "recipe" key leaves it alone,
-- so an older copy of the app open on someone's phone can't wipe it.
create or replace function public.host_save_gig(p_pin text, p_gig jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_id text := tinsel_private.clean(p_gig ->> 'id', 80);
declare v_block text := tinsel_private.need(tinsel_private.clean(p_gig ->> 'blockId', 80), 'Time block');
declare v_title text := tinsel_private.need(tinsel_private.clean(p_gig ->> 'title', 60), 'Title');
declare v_pos int := (p_gig ->> 'position')::int;
declare v_has_recipe boolean := p_gig ? 'recipe';
declare v_recipe jsonb := tinsel_private.clean_recipe(p_gig -> 'recipe');
declare v_suggested text[];
begin
  if not tinsel_private.host_ok(p_pin) then return false; end if;
  select coalesce(array_agg(n), '{}') into v_suggested
  from (
    select tinsel_private.clean(x, 20) as n
    from jsonb_array_elements_text(coalesce(p_gig -> 'suggested', '[]'::jsonb)) as x
  ) s where n is not null;
  if v_pos is null then
    select coalesce(max(position) + 1, 0) into v_pos from public.gigs where block_id = v_block;
  end if;
  if v_id is null then
    v_id := trim(both '-' from left(regexp_replace(lower(v_title), '[^a-z0-9]+', '-', 'g'), 50))
      || '-' || substr(md5(random()::text), 1, 5);
  end if;
  insert into public.gigs (id, block_id, group_label, emoji, title, detail, position, suggested, was_title, recipe)
  values (
    v_id, v_block,
    coalesce(tinsel_private.clean(p_gig ->> 'group', 40), ''),
    coalesce(tinsel_private.clean(p_gig ->> 'emoji', 16), '🎁'),
    v_title,
    coalesce(tinsel_private.clean(p_gig ->> 'detail', 200), ''),
    v_pos, v_suggested,
    tinsel_private.clean(p_gig ->> 'wasTitle', 60),
    v_recipe
  )
  on conflict (id) do update set
    block_id = excluded.block_id, group_label = excluded.group_label, emoji = excluded.emoji,
    title = excluded.title, detail = excluded.detail, position = excluded.position,
    suggested = excluded.suggested, was_title = excluded.was_title,
    recipe = case when v_has_recipe then excluded.recipe else public.gigs.recipe end;
  return true;
end $$;
