-- Many Christmases, one Tinsel.
--
-- Every plan now belongs to an event. An event's link carries its code: 22 random characters,
-- far too many to guess. The browser can no longer read any table directly. It asks
-- event_snapshot(code) for one event, and every change function takes the code too and only
-- ever touches that event. Live updates are a "something changed" ping on a channel named
-- after the code, carrying no data; phones then reload their own event.
--
-- The plan that was here before becomes the home event (Oonst's). Its host PIN carries over.
-- Find its code after running this:  select code from tinsel_private.events where is_home;
-- Safe to run more than once.

-- Events -------------------------------------------------------------------------------------

create table if not exists tinsel_private.events (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9_-]{16,64}$'),
  name text not null default 'Christmas' check (char_length(name) between 1 and 60),
  host_name text check (host_name is null or char_length(host_name) between 1 and 20),
  pin_hash text,
  is_home boolean not null default false,
  purchase_ref text unique,
  email text check (email is null or char_length(email) <= 200),
  created_at timestamptz not null default now()
);
create unique index if not exists events_one_home on tinsel_private.events (is_home) where is_home;

-- 16 random bytes as 22 URL-safe characters.
create or replace function tinsel_private.new_code() returns text
language sql volatile set search_path = '' as $$
  select translate(rtrim(encode(extensions.gen_random_bytes(16), 'base64'), '='), '+/', '-_')
$$;

do $$
begin
  if not exists (select 1 from tinsel_private.events where is_home) then
    insert into tinsel_private.events (code, name, host_name, pin_hash, is_home)
    values (tinsel_private.new_code(), 'Christmas', 'Oonst', (select pin_hash from tinsel_private.host_pin where id), true);
  end if;
end $$;

-- The home event's id. Rows added from the SQL editor (seed.sql, one-off updates) land there.
create or replace function tinsel_private.home_event_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from tinsel_private.events where is_home
$$;

-- An event's id from its code. Unknown codes stop the call.
create or replace function tinsel_private.event_id(p_code text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select id into v from tinsel_private.events where code = p_code;
  if v is null then
    raise exception 'We couldn’t find that Christmas. Check the link with your host.' using errcode = 'P0002';
  end if;
  return v;
end $$;

-- Every table gets its event ------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['blocks', 'gigs', 'shopping_items', 'extras', 'swap_ideas', 'swap_votes', 'people', 'settings'] loop
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t and column_name = 'event_id'
    ) then
      execute format('alter table public.%I add column event_id uuid references tinsel_private.events (id) on delete cascade', t);
      execute format('update public.%I set event_id = tinsel_private.home_event_id()', t);
      execute format('alter table public.%I alter column event_id set not null', t);
    end if;
    execute format('alter table public.%I alter column event_id set default tinsel_private.home_event_id()', t);
  end loop;
end $$;

-- Ids only need to be unique within an event, so two Christmases can both have a "salad-one".
do $$
begin
  if (select array_length(conkey, 1) from pg_constraint where conname = 'gigs_pkey' and conrelid = 'public.gigs'::regclass) = 1 then
    alter table public.gigs drop constraint gigs_block_id_fkey;
    alter table public.shopping_items drop constraint shopping_items_gig_id_fkey;
    alter table public.swap_ideas drop constraint swap_ideas_gig_id_fkey;
    alter table public.blocks drop constraint blocks_pkey, add primary key (event_id, id);
    alter table public.gigs drop constraint gigs_pkey, add primary key (event_id, id);
    alter table public.people drop constraint people_pkey, add primary key (event_id, name);
    alter table public.settings drop constraint settings_pkey, add primary key (event_id, key);
    alter table public.gigs add constraint gigs_block_fkey
      foreign key (event_id, block_id) references public.blocks (event_id, id) on update cascade;
    alter table public.shopping_items add constraint shopping_items_gig_fkey
      foreign key (event_id, gig_id) references public.gigs (event_id, id) on update cascade on delete cascade;
    alter table public.swap_ideas add constraint swap_ideas_gig_fkey
      foreign key (event_id, gig_id) references public.gigs (event_id, id) on update cascade on delete cascade;
  end if;
end $$;

drop index if exists public.gigs_block_idx;
create index if not exists gigs_event_block_idx on public.gigs (event_id, block_id, position);
drop index if exists public.shopping_items_gig_idx;
create index if not exists shopping_items_event_gig_idx on public.shopping_items (event_id, gig_id, position);
drop index if exists public.extras_person_idx;
create index if not exists extras_event_person_idx on public.extras (event_id, lower(person));
drop index if exists public.swap_ideas_gig_idx;
create index if not exists swap_ideas_event_gig_idx on public.swap_ideas (event_id, gig_id);
create index if not exists swap_votes_event_idx on public.swap_votes (event_id);

-- The host PIN and its lockout move onto each event.
alter table tinsel_private.host_failures add column if not exists event_id uuid references tinsel_private.events (id) on delete cascade;
create index if not exists host_failures_event_idx on tinsel_private.host_failures (event_id, at);

-- No more reading tables straight from the browser --------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['blocks', 'gigs', 'shopping_items', 'extras', 'swap_ideas', 'swap_votes', 'people', 'settings'] loop
    execute format('drop policy if exists "read for everyone" on public.%I', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    if exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
end $$;

-- Live updates: one ping per event per change, on a channel named after the event's code -------

create or replace function tinsel_private.ping() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_event uuid;
declare v_code text;
begin
  if tg_op = 'DELETE' then v_event := old.event_id; else v_event := new.event_id; end if;
  -- Once per event per transaction is plenty: a recipe swap writes dozens of rows.
  if position(v_event::text in coalesce(current_setting('tinsel.pinged', true), '')) > 0 then return null; end if;
  perform set_config('tinsel.pinged', coalesce(current_setting('tinsel.pinged', true), '') || v_event::text || ',', true);
  select code into v_code from tinsel_private.events where id = v_event;
  if v_code is null then return null; end if;
  begin
    perform realtime.send(jsonb_build_object('t', tg_table_name), 'changed', 'tinsel:' || v_code, false);
  exception when undefined_function or invalid_schema_name then
    null; -- plain Postgres (the test database) has no Realtime
  end;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['blocks', 'gigs', 'shopping_items', 'extras', 'swap_ideas', 'swap_votes', 'people', 'settings'] loop
    execute format('drop trigger if exists tinsel_ping on public.%I', t);
    execute format('create trigger tinsel_ping after insert or update or delete on public.%I for each row execute function tinsel_private.ping()', t);
  end loop;
end $$;

-- Host PIN, per event -------------------------------------------------------------------------

drop function if exists tinsel_private.host_ok(text);

-- True when the PIN matches this event's. Never raises, so failed tries are recorded and
-- throttled: after 20 wrong tries in 10 minutes, every try for that event fails for a while.
create or replace function tinsel_private.host_ok(p_event uuid, p_pin text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare ok boolean;
begin
  if (select count(*) from tinsel_private.host_failures where event_id = p_event and at > now() - interval '10 minutes') >= 20 then
    return false;
  end if;
  select exists (
    select 1 from tinsel_private.events e
    where e.id = p_event and e.pin_hash is not null and e.pin_hash = extensions.crypt(coalesce(p_pin, ''), e.pin_hash)
  ) into ok;
  if not ok then
    insert into tinsel_private.host_failures (event_id) values (p_event);
    delete from tinsel_private.host_failures where at < now() - interval '1 day';
  end if;
  return ok;
end $$;

-- Set an event's host PIN from the SQL editor:  select tinsel_private.set_event_pin('CODE', 'a long pin');
create or replace function tinsel_private.set_event_pin(p_code text, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if char_length(coalesce(p_pin, '')) < 8 then
    raise exception 'Use a host PIN of at least 8 characters';
  end if;
  update tinsel_private.events set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)) where code = p_code;
  if not found then raise exception 'No event with that code'; end if;
  delete from tinsel_private.host_failures where event_id = tinsel_private.event_id(p_code);
end $$;

-- The old one-argument version still works, for the home event.
create or replace function tinsel_private.set_host_pin(p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform tinsel_private.set_event_pin((select code from tinsel_private.events where is_home), p_pin);
end $$;

-- A new, empty Christmas with the usual time blocks (times TBC). Returns its code.
--   select tinsel_private.create_event('The Smiths'' Christmas', 'Jill', 'a long pin');
create or replace function tinsel_private.create_event(p_name text, p_host_name text, p_pin text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
declare v_code text;
begin
  if char_length(coalesce(p_pin, '')) < 8 then
    raise exception 'Use a host PIN of at least 8 characters';
  end if;
  insert into tinsel_private.events (code, name, host_name, pin_hash)
  values (
    tinsel_private.new_code(),
    coalesce(tinsel_private.clean(p_name, 60), 'Christmas'),
    tinsel_private.clean(p_host_name, 20),
    extensions.crypt(p_pin, extensions.gen_salt('bf', 10))
  )
  returning id, code into v_id, v_code;
  insert into public.blocks (event_id, id, name, starts_at, position) values
    (v_id, 'nibbles', 'Nibbles', null, 0),
    (v_id, 'starters', 'Starters', null, 1),
    (v_id, 'mains', 'Mains', null, 2),
    (v_id, 'dessert', 'Dessert', null, 3),
    (v_id, 'kids', 'Kids’ table', null, 4);
  return v_code;
end $$;

-- Reading one event ----------------------------------------------------------------------------

create or replace function public.event_snapshot(p_event text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e tinsel_private.events;
begin
  select * into e from tinsel_private.events where code = p_event;
  if not found then return null; end if;
  return jsonb_build_object(
    'event', jsonb_build_object('name', e.name, 'hostName', e.host_name),
    'blocks', coalesce((select jsonb_agg(to_jsonb(x) - 'event_id' order by x.position, x.id) from public.blocks x where x.event_id = e.id), '[]'),
    'gigs', coalesce((select jsonb_agg(to_jsonb(x) - 'event_id' order by x.position, x.id) from public.gigs x where x.event_id = e.id), '[]'),
    'items', coalesce((select jsonb_agg(to_jsonb(x) - 'event_id' order by x.position, x.id) from public.shopping_items x where x.event_id = e.id), '[]'),
    'extras', coalesce((select jsonb_agg(to_jsonb(x) - 'event_id' order by x.created_at, x.id) from public.extras x where x.event_id = e.id), '[]'),
    'ideas', coalesce((select jsonb_agg(to_jsonb(x) - 'event_id' order by x.created_at, x.id) from public.swap_ideas x where x.event_id = e.id), '[]'),
    'votes', coalesce((select jsonb_agg(to_jsonb(x) - 'event_id' order by x.idea_id, x.voter) from public.swap_votes x where x.event_id = e.id), '[]'),
    'people', coalesce((select jsonb_agg(to_jsonb(x) - 'event_id' order by x.position, x.name) from public.people x where x.event_id = e.id), '[]'),
    'settings', coalesce((select jsonb_agg(to_jsonb(x) - 'event_id' order by x.key) from public.settings x where x.event_id = e.id), '[]')
  );
end $$;

-- Every change function takes the event's code first -----------------------------------------

drop function if exists public.add_extra(text, text);
drop function if exists public.add_idea(text, text, text, text);
drop function if exists public.add_idea(text, text, text, text, jsonb);
drop function if exists public.claim_gig(text, text);
drop function if exists public.host_add_item(text, text, text);
drop function if exists public.host_check(text);
drop function if exists public.host_delete_gig(text, text);
drop function if exists public.host_remove_item(text, bigint);
drop function if exists public.host_save_block(text, text, text, text, integer);
drop function if exists public.host_save_gig(text, jsonb);
drop function if exists public.host_set_crew(text, text[]);
drop function if exists public.host_set_setting(text, text, text);
drop function if exists public.host_set_taker(text, text, text);
drop function if exists public.host_swap_in(text, bigint);
drop function if exists public.remove_extra(bigint, text);
drop function if exists public.remove_idea(bigint, text, text);
drop function if exists public.set_extra_done(bigint, boolean);
drop function if exists public.set_item_done(bigint, boolean);
drop function if exists public.swap_now(text, text, text, text, jsonb, text);
drop function if exists public.toggle_vote(bigint, text);
drop function if exists public.unclaim_gig(text, text);
drop function if exists tinsel_private.list_from_recipe(text, jsonb);

-- Guests --

create or replace function public.claim_gig(p_event text, p_gig text, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare v_name text := tinsel_private.need(tinsel_private.clean(p_name, 20), 'Name');
declare v_taker text;
begin
  update public.gigs set taken_by = v_name, taken_at = now()
  where event_id = v_e and id = p_gig and taken_by is null;
  select taken_by into v_taker from public.gigs where event_id = v_e and id = p_gig;
  return v_taker;
end $$;

create or replace function public.unclaim_gig(p_event text, p_gig text, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
begin
  update public.gigs set taken_by = null, taken_at = null
  where event_id = v_e and id = p_gig and lower(taken_by) = lower(tinsel_private.clean(p_name, 20));
  return found;
end $$;

create or replace function public.set_item_done(p_event text, p_id bigint, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
begin
  update public.shopping_items set done = coalesce(p_done, false) where event_id = v_e and id = p_id;
end $$;

create or replace function public.add_extra(p_event text, p_person text, p_text text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare v_person text := tinsel_private.need(tinsel_private.clean(p_person, 20), 'Name');
declare v_text text := tinsel_private.need(tinsel_private.clean(p_text, 40), 'Item');
declare v_id bigint;
begin
  if (select count(*) from public.extras where event_id = v_e and lower(person) = lower(v_person)) >= 60 then
    raise exception 'That list is full' using errcode = '22023';
  end if;
  insert into public.extras (event_id, person, text) values (v_e, v_person, v_text) returning id into v_id;
  return v_id;
end $$;

create or replace function public.set_extra_done(p_event text, p_id bigint, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
begin
  update public.extras set done = coalesce(p_done, false) where event_id = v_e and id = p_id;
end $$;

create or replace function public.remove_extra(p_event text, p_id bigint, p_person text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
begin
  delete from public.extras
  where event_id = v_e and id = p_id and lower(person) = lower(tinsel_private.clean(p_person, 20));
end $$;

create or replace function public.add_idea(p_event text, p_gig text, p_text text, p_emoji text, p_by text, p_recipe jsonb default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare v_text text := tinsel_private.need(tinsel_private.clean(p_text, 40), 'Idea');
declare v_by text := tinsel_private.need(tinsel_private.clean(p_by, 20), 'Name');
declare v_emoji text := tinsel_private.clean(p_emoji, 16);
declare v_recipe jsonb := tinsel_private.clean_recipe(p_recipe);
declare v_id bigint;
begin
  if not exists (select 1 from public.gigs where event_id = v_e and id = p_gig) then
    raise exception 'No such gig' using errcode = '22023';
  end if;
  if (select count(*) from public.swap_ideas where event_id = v_e and gig_id = p_gig) >= 30 then
    raise exception 'That gig has plenty of ideas already' using errcode = '22023';
  end if;
  insert into public.swap_ideas (event_id, gig_id, text, emoji, by, recipe)
  values (v_e, p_gig, v_text, v_emoji, v_by, v_recipe) returning id into v_id;
  insert into public.swap_votes (event_id, idea_id, voter) values (v_e, v_id, v_by);
  return v_id;
end $$;

create or replace function public.toggle_vote(p_event text, p_idea bigint, p_voter text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare v_voter text := tinsel_private.need(tinsel_private.clean(p_voter, 20), 'Name');
begin
  if not exists (select 1 from public.swap_ideas where event_id = v_e and id = p_idea) then
    raise exception 'That idea is gone' using errcode = '22023';
  end if;
  delete from public.swap_votes where event_id = v_e and idea_id = p_idea and lower(voter) = lower(v_voter);
  if found then return false; end if;
  insert into public.swap_votes (event_id, idea_id, voter) values (v_e, p_idea, v_voter) on conflict do nothing;
  return true;
end $$;

create or replace function public.remove_idea(p_event text, p_idea bigint, p_by text, p_pin text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare i public.swap_ideas;
begin
  select * into i from public.swap_ideas where event_id = v_e and id = p_idea;
  if not found then return true; end if; -- already gone
  if not (
    lower(i."by") = lower(coalesce(tinsel_private.clean(p_by, 20), ''))
    or (p_pin is not null and tinsel_private.host_ok(v_e, p_pin))
  ) then
    return false;
  end if;
  delete from public.swap_ideas where event_id = v_e and id = p_idea;
  return true;
end $$;

-- Replaces a gig's shopping list with its recipe's ingredients (no recipe empties it).
create or replace function tinsel_private.list_from_recipe(p_event uuid, p_gig text, p_recipe jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.shopping_items where event_id = p_event and gig_id = p_gig;
  insert into public.shopping_items (event_id, gig_id, text, position)
  select p_event, p_gig, x, n - 1
  from (
    select tinsel_private.clean(e, 200) as x, n
    from jsonb_array_elements_text(case when jsonb_typeof(p_recipe -> 'ingredients') = 'array' then p_recipe -> 'ingredients' else '[]'::jsonb end)
      with ordinality as t(e, n)
  ) s
  where x is not null and n <= 60;
end $$;

create or replace function public.swap_now(p_event text, p_gig text, p_text text, p_emoji text, p_by text, p_recipe jsonb default null, p_pin text default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare v_text text := tinsel_private.need(tinsel_private.clean(p_text, 40), 'Idea');
declare v_by text := tinsel_private.need(tinsel_private.clean(p_by, 20), 'Name');
declare v_emoji text := tinsel_private.clean(p_emoji, 16);
declare v_recipe jsonb := tinsel_private.clean_recipe(p_recipe);
declare v_mode text := coalesce((select value from public.settings where event_id = v_e and key = 'swap_mode'), 'host');
declare g public.gigs;
begin
  select * into g from public.gigs where event_id = v_e and id = p_gig;
  if not found then raise exception 'No such gig' using errcode = '22023'; end if;
  if not (
    v_mode = 'everyone'
    or (v_mode = 'owners' and lower(g.taken_by) = lower(v_by))
    or (p_pin is not null and tinsel_private.host_ok(v_e, p_pin))
  ) then
    return false;
  end if;
  update public.gigs
  set was_title = coalesce(was_title, title), title = v_text, emoji = coalesce(v_emoji, emoji), recipe = v_recipe
  where event_id = v_e and id = p_gig;
  delete from public.swap_ideas where event_id = v_e and gig_id = p_gig;
  perform tinsel_private.list_from_recipe(v_e, p_gig, v_recipe);
  return true;
end $$;

-- Host --

create or replace function public.host_check(p_event text, p_pin text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  return tinsel_private.host_ok(tinsel_private.event_id(p_event), p_pin);
end $$;

create or replace function public.host_set_taker(p_event text, p_pin text, p_gig text, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare v_name text := tinsel_private.clean(p_name, 20);
begin
  if not tinsel_private.host_ok(v_e, p_pin) then return false; end if;
  update public.gigs
  set taken_by = v_name, taken_at = case when v_name is null then null else now() end
  where event_id = v_e and id = p_gig;
  return true;
end $$;

create or replace function public.host_save_gig(p_event text, p_pin text, p_gig jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare v_id text := tinsel_private.clean(p_gig ->> 'id', 80);
declare v_block text := tinsel_private.need(tinsel_private.clean(p_gig ->> 'blockId', 80), 'Time block');
declare v_title text := tinsel_private.need(tinsel_private.clean(p_gig ->> 'title', 60), 'Title');
declare v_pos int := (p_gig ->> 'position')::int;
declare v_has_recipe boolean := p_gig ? 'recipe';
declare v_recipe jsonb := tinsel_private.clean_recipe(p_gig -> 'recipe');
declare v_suggested text[];
begin
  if not tinsel_private.host_ok(v_e, p_pin) then return false; end if;
  if not exists (select 1 from public.blocks where event_id = v_e and id = v_block) then
    raise exception 'No such time block' using errcode = '22023';
  end if;
  select coalesce(array_agg(n), '{}') into v_suggested
  from (
    select tinsel_private.clean(x, 20) as n
    from jsonb_array_elements_text(coalesce(p_gig -> 'suggested', '[]'::jsonb)) as x
  ) s where n is not null;
  if v_pos is null then
    select coalesce(max(position) + 1, 0) into v_pos from public.gigs where event_id = v_e and block_id = v_block;
  end if;
  if v_id is null then
    v_id := trim(both '-' from left(regexp_replace(lower(v_title), '[^a-z0-9]+', '-', 'g'), 50))
      || '-' || substr(md5(random()::text), 1, 5);
  end if;
  insert into public.gigs (event_id, id, block_id, group_label, emoji, title, detail, position, suggested, was_title, recipe)
  values (
    v_e, v_id, v_block,
    coalesce(tinsel_private.clean(p_gig ->> 'group', 40), ''),
    coalesce(tinsel_private.clean(p_gig ->> 'emoji', 16), '🎁'),
    v_title,
    coalesce(tinsel_private.clean(p_gig ->> 'detail', 200), ''),
    v_pos, v_suggested,
    tinsel_private.clean(p_gig ->> 'wasTitle', 60),
    v_recipe
  )
  on conflict (event_id, id) do update set
    block_id = excluded.block_id, group_label = excluded.group_label, emoji = excluded.emoji,
    title = excluded.title, detail = excluded.detail, position = excluded.position,
    suggested = excluded.suggested, was_title = excluded.was_title,
    recipe = case when v_has_recipe then excluded.recipe else public.gigs.recipe end;
  return true;
end $$;

create or replace function public.host_delete_gig(p_event text, p_pin text, p_gig text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
begin
  if not tinsel_private.host_ok(v_e, p_pin) then return false; end if;
  delete from public.gigs where event_id = v_e and id = p_gig;
  return true;
end $$;

create or replace function public.host_save_block(p_event text, p_pin text, p_id text, p_name text, p_starts_at text, p_position int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
begin
  if not tinsel_private.host_ok(v_e, p_pin) then return false; end if;
  update public.blocks set
    name = tinsel_private.need(tinsel_private.clean(p_name, 40), 'Name'),
    starts_at = tinsel_private.clean(p_starts_at, 20),
    position = coalesce(p_position, position)
  where event_id = v_e and id = p_id;
  return true;
end $$;

create or replace function public.host_add_item(p_event text, p_pin text, p_gig text, p_text text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare v_text text := tinsel_private.need(tinsel_private.clean(p_text, 60), 'Item');
begin
  if not tinsel_private.host_ok(v_e, p_pin) then return false; end if;
  if not exists (select 1 from public.gigs where event_id = v_e and id = p_gig) then
    raise exception 'No such gig' using errcode = '22023';
  end if;
  insert into public.shopping_items (event_id, gig_id, text, position)
  select v_e, p_gig, v_text, coalesce(max(position) + 1, 0) from public.shopping_items where event_id = v_e and gig_id = p_gig;
  return true;
end $$;

create or replace function public.host_remove_item(p_event text, p_pin text, p_id bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
begin
  if not tinsel_private.host_ok(v_e, p_pin) then return false; end if;
  delete from public.shopping_items where event_id = v_e and id = p_id;
  return true;
end $$;

create or replace function public.host_set_crew(p_event text, p_pin text, p_names text[]) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
begin
  if not tinsel_private.host_ok(v_e, p_pin) then return false; end if;
  delete from public.people where event_id = v_e and kind = 'crew';
  insert into public.people (event_id, name, kind, position)
  select v_e, n, 'crew', min(o) from (
    select tinsel_private.clean(x, 20) as n, o
    from unnest(coalesce(p_names, '{}')) with ordinality as u (x, o)
  ) s where n is not null
  group by n
  on conflict (event_id, name) do update set kind = 'crew', position = excluded.position;
  return true;
end $$;

create or replace function public.host_swap_in(p_event text, p_pin text, p_idea bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare i public.swap_ideas;
begin
  if not tinsel_private.host_ok(v_e, p_pin) then return false; end if;
  select * into i from public.swap_ideas where event_id = v_e and id = p_idea;
  if not found then raise exception 'That idea is gone' using errcode = '22023'; end if;
  update public.gigs
  set was_title = coalesce(was_title, title), title = left(i.text, 60), emoji = coalesce(i.emoji, emoji), recipe = i.recipe
  where event_id = v_e and id = i.gig_id;
  delete from public.swap_ideas where event_id = v_e and gig_id = i.gig_id;
  perform tinsel_private.list_from_recipe(v_e, i.gig_id, i.recipe);
  return true;
end $$;

create or replace function public.host_set_setting(p_event text, p_pin text, p_key text, p_value text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_e uuid := tinsel_private.event_id(p_event);
declare v text := tinsel_private.clean(p_value, 300);
begin
  if not tinsel_private.host_ok(v_e, p_pin) then return false; end if;
  if p_key not in ('spotify_playlist', 'swap_mode') then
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
  insert into public.settings (event_id, key, value) values (v_e, p_key, v)
  on conflict (event_id, key) do update set value = excluded.value;
  return true;
end $$;

-- Who may call what ------------------------------------------------------------------------------

revoke all on all functions in schema tinsel_private from public, anon, authenticated;
revoke all on all tables in schema tinsel_private from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'event_snapshot(text)',
    'claim_gig(text, text, text)', 'unclaim_gig(text, text, text)', 'set_item_done(text, bigint, boolean)',
    'add_extra(text, text, text)', 'set_extra_done(text, bigint, boolean)', 'remove_extra(text, bigint, text)',
    'add_idea(text, text, text, text, text, jsonb)', 'toggle_vote(text, bigint, text)', 'remove_idea(text, bigint, text, text)',
    'swap_now(text, text, text, text, text, jsonb, text)',
    'host_check(text, text)', 'host_set_taker(text, text, text, text)', 'host_save_gig(text, text, jsonb)',
    'host_delete_gig(text, text, text)', 'host_save_block(text, text, text, text, text, integer)',
    'host_add_item(text, text, text, text)', 'host_remove_item(text, text, bigint)', 'host_set_crew(text, text, text[])',
    'host_swap_in(text, text, bigint)', 'host_set_setting(text, text, text, text)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
