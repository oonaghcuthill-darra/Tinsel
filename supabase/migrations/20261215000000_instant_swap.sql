-- Instant swaps. Run after 20261214000000_recipe_search.sql.
-- The host chooses who can swap a gig straight away, without votes:
--   host      only the host (the default, and how Tinsel has always worked)
--   owners    the host, and whoever has taken that gig
--   everyone  anyone with the link
-- Everyone else can still suggest a swap and vote.

alter table public.settings drop constraint if exists settings_key_check;
alter table public.settings add constraint settings_key_check check (key in ('spotify_playlist', 'swap_mode')) not valid; -- not valid: later migrations add keys, and this must still re-run

-- Same as before, plus swap_mode.
create or replace function public.host_set_setting(p_pin text, p_key text, p_value text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v text := tinsel_private.clean(p_value, 300);
begin
  if not tinsel_private.host_ok(p_pin) then return false; end if;
  if p_key not in ('spotify_playlist', 'swap_mode') then
    raise exception 'Unknown setting' using errcode = '22023';
  end if;
  if v is null then
    delete from public.settings where key = p_key;
    return true;
  end if;
  if p_key = 'spotify_playlist' and v !~ '^https://(open\.spotify\.com|spotify\.link)/[^\s<>"'']*$' then
    raise exception 'That doesn’t look like a Spotify link' using errcode = '22023';
  end if;
  if p_key = 'swap_mode' and v not in ('host', 'owners', 'everyone') then
    raise exception 'Unknown swap setting' using errcode = '22023';
  end if;
  insert into public.settings (key, value) values (p_key, v)
  on conflict (key) do update set value = excluded.value;
  return true;
end $$;

-- Swap a gig straight away, with its recipe. False when this person isn't allowed.
-- Like swapping in an idea: the old ideas and shopping list were for the old dish, so they go.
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
  delete from public.shopping_items where gig_id = p_gig;
  return true;
end $$;

revoke all on function public.swap_now(text, text, text, text, jsonb, text) from public;
grant execute on function public.swap_now(text, text, text, text, jsonb, text) to anon, authenticated;
