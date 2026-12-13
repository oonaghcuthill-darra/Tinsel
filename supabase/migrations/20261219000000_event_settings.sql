-- Stage 2: the bits that were written for one family become each event's own settings.
-- Run after 20261218000000_events.sql. Safe to run again.
--
--   host name      who guests are told picks swaps and adds the playlist
--   weather_place  the town for the Christmas Day forecast: "Name|latitude|longitude|Time/Zone"
--   secret_santa   the Secret Santa reminder and its budget (no setting means no reminder)
--   recipe search  each event gets 20 searches a day, and all events together 300

-- Live update pings, callable from functions as well as the table trigger ----------------------

create or replace function tinsel_private.notify(p_event uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  -- Once per event per transaction is plenty: a recipe swap writes dozens of rows.
  if position(p_event::text in coalesce(current_setting('tinsel.pinged', true), '')) > 0 then return; end if;
  perform set_config('tinsel.pinged', coalesce(current_setting('tinsel.pinged', true), '') || p_event::text || ',', true);
  select code into v_code from tinsel_private.events where id = p_event;
  if v_code is null then return; end if;
  begin
    perform realtime.send('{}'::jsonb, 'changed', 'tinsel:' || v_code, false);
  exception when undefined_function or invalid_schema_name then
    null; -- plain Postgres (the test database) has no Realtime
  end;
end $$;

create or replace function tinsel_private.ping() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform tinsel_private.notify(case when tg_op = 'DELETE' then old.event_id else new.event_id end);
  return null;
end $$;

-- The host's name ------------------------------------------------------------------------------

-- Blank clears it, and guests see "the host" instead.
create or replace function public.host_set_host_name(p_event text, p_pin text, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
begin
  if not tinsel_private.host_ok(v_e, p_pin) then return false; end if;
  update tinsel_private.events set host_name = tinsel_private.clean(p_name, 20) where id = v_e;
  perform tinsel_private.notify(v_e);
  return true;
end $$;

-- Settings: two new keys -----------------------------------------------------------------------

alter table public.settings drop constraint if exists settings_key_check;
alter table public.settings add constraint settings_key_check check (key in ('spotify_playlist', 'swap_mode', 'weather_place', 'secret_santa'));

create or replace function public.host_set_setting(p_event text, p_pin text, p_key text, p_value text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare v text := tinsel_private.clean(p_value, 300);
declare parts text[];
begin
  if not tinsel_private.host_ok(v_e, p_pin) then return false; end if;
  if p_key not in ('spotify_playlist', 'swap_mode', 'weather_place', 'secret_santa') then
    raise exception 'Unknown setting' using errcode = '22023';
  end if;
  if v is null then
    delete from public.settings where event_id = v_e and key = p_key;
    return true;
  end if;
  if p_key = 'spotify_playlist' and v !~ '^https://(open\.spotify\.com|spotify\.link)/[^\s<>"'']*$' then
    raise exception 'That doesn’t look like a Spotify link' using errcode = '22023';
  end if;
  if p_key = 'swap_mode' and v not in ('host', 'owners', 'everyone') then
    raise exception 'Unknown swap setting' using errcode = '22023';
  end if;
  if p_key = 'weather_place' then
    parts := string_to_array(v, '|');
    if coalesce(array_length(parts, 1), 0) <> 4
      or char_length(btrim(parts[1])) not between 1 and 60
      or parts[2] !~ '^-?\d{1,2}(\.\d{1,6})?$'
      or parts[3] !~ '^-?\d{1,3}(\.\d{1,6})?$' then
      raise exception 'That place doesn’t look right' using errcode = '22023';
    end if;
    if abs(parts[2]::numeric) > 90 or abs(parts[3]::numeric) > 180
      or not exists (select 1 from pg_catalog.pg_timezone_names where name = parts[4]) then
      raise exception 'That place doesn’t look right' using errcode = '22023';
    end if;
  end if;
  if p_key = 'secret_santa' then
    v := tinsel_private.clean(v, 30);
  end if;
  insert into public.settings (event_id, key, value) values (v_e, p_key, v)
  on conflict (event_id, key) do update set value = excluded.value;
  return true;
end $$;

-- The home event keeps what it had: the forecast for Avoca Beach and the Secret Santa reminder.
insert into public.settings (event_id, key, value) values
  (tinsel_private.home_event_id(), 'weather_place', 'Avoca Beach|-33.4667|151.4333|Australia/Sydney'),
  (tinsel_private.home_event_id(), 'secret_santa', 'TBC')
on conflict (event_id, key) do nothing;

-- Recipe searches, per event -------------------------------------------------------------------

create table if not exists tinsel_private.recipe_search_event_days (
  event_id uuid not null references tinsel_private.events (id) on delete cascade,
  day date not null,
  used int not null default 0,
  primary key (event_id, day)
);

drop function if exists public.claim_recipe_search();

-- True when there's room today (Sydney time) for this event and overall, and counts the search.
-- /api/recipe asks before every search it pays for. To change the limits, edit 20 and 300 and
-- run this again.
create or replace function public.claim_recipe_search(p_event text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare v_day date := (now() at time zone 'Australia/Sydney')::date;
declare v_used int;
begin
  insert into tinsel_private.recipe_search_event_days as d (event_id, day, used) values (v_e, v_day, 1)
  on conflict (event_id, day) do update set used = d.used + 1
  returning used into v_used;
  if v_used > 20 then return false; end if;
  insert into tinsel_private.recipe_search_days as d (day, used) values (v_day, 1)
  on conflict (day) do update set used = d.used + 1
  returning used into v_used;
  delete from tinsel_private.recipe_search_event_days where day < v_day - 60;
  delete from tinsel_private.recipe_search_days where day < v_day - 60;
  return v_used <= 300;
end $$;

-- Who can call what ----------------------------------------------------------------------------

revoke all on all tables in schema tinsel_private from public, anon, authenticated;
revoke all on function tinsel_private.notify(uuid) from public, anon, authenticated;
revoke all on function tinsel_private.ping() from public, anon, authenticated;
revoke all on function public.host_set_host_name(text, text, text) from public;
revoke all on function public.host_set_setting(text, text, text, text) from public;
revoke all on function public.claim_recipe_search(text) from public;
grant execute on function public.host_set_host_name(text, text, text) to anon, authenticated;
grant execute on function public.host_set_setting(text, text, text, text) to anon, authenticated;
grant execute on function public.claim_recipe_search(text) to anon, authenticated;
