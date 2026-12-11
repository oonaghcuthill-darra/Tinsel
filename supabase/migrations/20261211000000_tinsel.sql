-- Tinsel schema.
--
-- Security model: no logins. Everyone with the link uses the anon key.
-- Tables are read-only to anon (row level security, select only).
-- Every write goes through a function below, which checks its inputs.
-- Guests can claim and unclaim gigs, tick items, add extras, post swap ideas and vote.
-- Only the host, holding the host PIN, can change gigs, blocks, owners and swap titles.
-- The PIN is stored as a bcrypt hash in a schema the API does not expose.

create extension if not exists pgcrypto with schema extensions;

-- Tables -------------------------------------------------------------------

create table if not exists public.blocks (
  id text primary key,
  name text not null check (char_length(name) between 1 and 40),
  starts_at text check (starts_at is null or char_length(starts_at) <= 20),
  position int not null default 0
);

create table if not exists public.gigs (
  id text primary key,
  block_id text not null references public.blocks (id) on update cascade,
  group_label text not null default '' check (char_length(group_label) <= 40),
  emoji text not null default '🎁' check (char_length(emoji) <= 16),
  title text not null check (char_length(title) between 1 and 60),
  detail text not null default '' check (char_length(detail) <= 200),
  position int not null default 0,
  suggested text[] not null default '{}',
  taken_by text check (taken_by is null or char_length(taken_by) between 1 and 20),
  taken_at timestamptz,
  was_title text
);
create index if not exists gigs_block_idx on public.gigs (block_id, position);

create table if not exists public.shopping_items (
  id bigint generated always as identity primary key,
  gig_id text not null references public.gigs (id) on delete cascade on update cascade,
  text text not null check (char_length(text) between 1 and 60),
  position int not null default 0,
  done boolean not null default false
);
create index if not exists shopping_items_gig_idx on public.shopping_items (gig_id, position);

create table if not exists public.extras (
  id bigint generated always as identity primary key,
  person text not null check (char_length(person) between 1 and 20),
  text text not null check (char_length(text) between 1 and 40),
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists extras_person_idx on public.extras (lower(person));

create table if not exists public.swap_ideas (
  id bigint generated always as identity primary key,
  gig_id text not null references public.gigs (id) on delete cascade on update cascade,
  text text not null check (char_length(text) between 1 and 40),
  emoji text check (emoji is null or char_length(emoji) <= 16),
  by text not null check (char_length(by) between 1 and 20),
  created_at timestamptz not null default now()
);
create index if not exists swap_ideas_gig_idx on public.swap_ideas (gig_id);

create table if not exists public.swap_votes (
  idea_id bigint not null references public.swap_ideas (id) on delete cascade,
  voter text not null check (char_length(voter) between 1 and 20),
  primary key (idea_id, voter)
);

create table if not exists public.people (
  name text primary key check (char_length(name) between 1 and 20),
  kind text not null default 'crew' check (kind in ('crew', 'kid')),
  position int not null default 0
);

-- Host secret, outside the API's reach ---------------------------------------

create schema if not exists tinsel_private;
revoke all on schema tinsel_private from public;

create table if not exists tinsel_private.host_pin (
  id boolean primary key default true check (id),
  pin_hash text not null
);
create table if not exists tinsel_private.host_failures (at timestamptz not null default now());

-- Set or change the host PIN from the SQL editor:  select tinsel_private.set_host_pin('your long pin');
create or replace function tinsel_private.set_host_pin(p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if char_length(coalesce(p_pin, '')) < 8 then
    raise exception 'Use a host PIN of at least 8 characters';
  end if;
  insert into tinsel_private.host_pin (id, pin_hash)
  values (true, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)))
  on conflict (id) do update set pin_hash = excluded.pin_hash;
  delete from tinsel_private.host_failures;
end $$;

-- True when the PIN matches. Never raises, so failed tries are recorded and
-- throttled: after 20 wrong tries in 10 minutes, every try fails for a while.
create or replace function tinsel_private.host_ok(p_pin text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare ok boolean;
begin
  if (select count(*) from tinsel_private.host_failures where at > now() - interval '10 minutes') >= 20 then
    return false;
  end if;
  select exists (
    select 1 from tinsel_private.host_pin h
    where h.pin_hash = extensions.crypt(coalesce(p_pin, ''), h.pin_hash)
  ) into ok;
  if not ok then
    insert into tinsel_private.host_failures default values;
    delete from tinsel_private.host_failures where at < now() - interval '1 day';
  end if;
  return ok;
end $$;

revoke all on all functions in schema tinsel_private from public;
revoke all on all tables in schema tinsel_private from public;

-- Read access ----------------------------------------------------------------

alter table public.blocks enable row level security;
alter table public.gigs enable row level security;
alter table public.shopping_items enable row level security;
alter table public.extras enable row level security;
alter table public.swap_ideas enable row level security;
alter table public.swap_votes enable row level security;
alter table public.people enable row level security;

do $$
declare t text;
begin
  foreach t in array array['blocks', 'gigs', 'shopping_items', 'extras', 'swap_ideas', 'swap_votes', 'people'] loop
    execute format('drop policy if exists "read for everyone" on public.%I', t);
    execute format('create policy "read for everyone" on public.%I for select to anon, authenticated using (true)', t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
  end loop;
end $$;

-- Live updates over Supabase Realtime
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['blocks', 'gigs', 'shopping_items', 'extras', 'swap_ideas', 'swap_votes', 'people'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Helpers --------------------------------------------------------------------

create or replace function tinsel_private.clean(p text, max_len int) returns text
language sql immutable set search_path = '' as $$
  select nullif(left(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g'), max_len), '')
$$;

create or replace function tinsel_private.need(p text, what text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p is null then raise exception '% is required', what using errcode = '22023'; end if;
  return p;
end $$;

-- Guest functions ------------------------------------------------------------

-- First come, first served. Returns whoever holds the gig afterwards:
-- the caller if they won, otherwise the person who beat them to it.
create or replace function public.claim_gig(p_gig text, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_name text := tinsel_private.need(tinsel_private.clean(p_name, 20), 'Name');
declare v_taker text;
begin
  update public.gigs set taken_by = v_name, taken_at = now()
  where id = p_gig and taken_by is null;
  select taken_by into v_taker from public.gigs where id = p_gig;
  return v_taker;
end $$;

-- Only the taker can give a gig back. The host uses host_set_taker.
create or replace function public.unclaim_gig(p_gig text, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.gigs set taken_by = null, taken_at = null
  where id = p_gig and lower(taken_by) = lower(tinsel_private.clean(p_name, 20));
  return found;
end $$;

create or replace function public.set_item_done(p_id bigint, p_done boolean) returns void
language sql security definer set search_path = '' as $$
  update public.shopping_items set done = coalesce(p_done, false) where id = p_id;
$$;

create or replace function public.add_extra(p_person text, p_text text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_person text := tinsel_private.need(tinsel_private.clean(p_person, 20), 'Name');
declare v_text text := tinsel_private.need(tinsel_private.clean(p_text, 40), 'Item');
declare v_id bigint;
begin
  if (select count(*) from public.extras where lower(person) = lower(v_person)) >= 60 then
    raise exception 'That list is full' using errcode = '22023';
  end if;
  insert into public.extras (person, text) values (v_person, v_text) returning id into v_id;
  return v_id;
end $$;

create or replace function public.set_extra_done(p_id bigint, p_done boolean) returns void
language sql security definer set search_path = '' as $$
  update public.extras set done = coalesce(p_done, false) where id = p_id;
$$;

create or replace function public.remove_extra(p_id bigint, p_person text) returns void
language sql security definer set search_path = '' as $$
  delete from public.extras where id = p_id and lower(person) = lower(tinsel_private.clean(p_person, 20));
$$;

-- A new swap idea. The author backs it with their own thumbs up.
create or replace function public.add_idea(p_gig text, p_text text, p_emoji text, p_by text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_text text := tinsel_private.need(tinsel_private.clean(p_text, 40), 'Idea');
declare v_by text := tinsel_private.need(tinsel_private.clean(p_by, 20), 'Name');
declare v_emoji text := tinsel_private.clean(p_emoji, 16);
declare v_id bigint;
begin
  if not exists (select 1 from public.gigs where id = p_gig) then
    raise exception 'No such gig' using errcode = '22023';
  end if;
  if (select count(*) from public.swap_ideas where gig_id = p_gig) >= 30 then
    raise exception 'That gig has plenty of ideas already' using errcode = '22023';
  end if;
  insert into public.swap_ideas (gig_id, text, emoji, by) values (p_gig, v_text, v_emoji, v_by) returning id into v_id;
  insert into public.swap_votes (idea_id, voter) values (v_id, v_by);
  return v_id;
end $$;

-- Thumbs up on, or off again. Returns true when the voter now backs the idea.
create or replace function public.toggle_vote(p_idea bigint, p_voter text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_voter text := tinsel_private.need(tinsel_private.clean(p_voter, 20), 'Name');
begin
  delete from public.swap_votes where idea_id = p_idea and lower(voter) = lower(v_voter);
  if found then return false; end if;
  insert into public.swap_votes (idea_id, voter) values (p_idea, v_voter) on conflict do nothing;
  return true;
end $$;

-- Host functions -------------------------------------------------------------
-- Each returns false, changing nothing, when the PIN is wrong.

create or replace function public.host_check(p_pin text) returns boolean
language sql security definer set search_path = '' as $$
  select tinsel_private.host_ok(p_pin);
$$;

-- Put an idea in place of the gig's title. Keeps the first title as "was",
-- clears the gig's ideas, and empties its starter shopping list.
create or replace function public.host_swap_in(p_pin text, p_idea bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare i public.swap_ideas;
begin
  if not tinsel_private.host_ok(p_pin) then return false; end if;
  select * into i from public.swap_ideas where id = p_idea;
  if not found then raise exception 'That idea is gone' using errcode = '22023'; end if;
  update public.gigs
  set was_title = coalesce(was_title, title), title = left(i.text, 60), emoji = coalesce(i.emoji, emoji)
  where id = i.gig_id;
  delete from public.swap_ideas where gig_id = i.gig_id;
  delete from public.shopping_items where gig_id = i.gig_id;
  return true;
end $$;

create or replace function public.host_set_taker(p_pin text, p_gig text, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_name text := tinsel_private.clean(p_name, 20);
begin
  if not tinsel_private.host_ok(p_pin) then return false; end if;
  update public.gigs
  set taken_by = v_name, taken_at = case when v_name is null then null else now() end
  where id = p_gig;
  return true;
end $$;

-- Create (id null) or update a gig. Leaves the taker alone.
create or replace function public.host_save_gig(p_pin text, p_gig jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_id text := tinsel_private.clean(p_gig ->> 'id', 80);
declare v_block text := tinsel_private.need(tinsel_private.clean(p_gig ->> 'blockId', 80), 'Time block');
declare v_title text := tinsel_private.need(tinsel_private.clean(p_gig ->> 'title', 60), 'Title');
declare v_pos int := (p_gig ->> 'position')::int;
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
  insert into public.gigs (id, block_id, group_label, emoji, title, detail, position, suggested, was_title)
  values (
    v_id, v_block,
    coalesce(tinsel_private.clean(p_gig ->> 'group', 40), ''),
    coalesce(tinsel_private.clean(p_gig ->> 'emoji', 16), '🎁'),
    v_title,
    coalesce(tinsel_private.clean(p_gig ->> 'detail', 200), ''),
    v_pos, v_suggested,
    tinsel_private.clean(p_gig ->> 'wasTitle', 60)
  )
  on conflict (id) do update set
    block_id = excluded.block_id, group_label = excluded.group_label, emoji = excluded.emoji,
    title = excluded.title, detail = excluded.detail, position = excluded.position,
    suggested = excluded.suggested, was_title = excluded.was_title;
  return true;
end $$;

create or replace function public.host_delete_gig(p_pin text, p_gig text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not tinsel_private.host_ok(p_pin) then return false; end if;
  delete from public.gigs where id = p_gig;
  return true;
end $$;

create or replace function public.host_save_block(p_pin text, p_id text, p_name text, p_starts_at text, p_position int) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not tinsel_private.host_ok(p_pin) then return false; end if;
  update public.blocks set
    name = tinsel_private.need(tinsel_private.clean(p_name, 40), 'Name'),
    starts_at = tinsel_private.clean(p_starts_at, 20),
    position = coalesce(p_position, position)
  where id = p_id;
  return true;
end $$;

create or replace function public.host_add_item(p_pin text, p_gig text, p_text text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_text text := tinsel_private.need(tinsel_private.clean(p_text, 60), 'Item');
begin
  if not tinsel_private.host_ok(p_pin) then return false; end if;
  insert into public.shopping_items (gig_id, text, position)
  select p_gig, v_text, coalesce(max(position) + 1, 0) from public.shopping_items where gig_id = p_gig;
  return true;
end $$;

create or replace function public.host_remove_item(p_pin text, p_id bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not tinsel_private.host_ok(p_pin) then return false; end if;
  delete from public.shopping_items where id = p_id;
  return true;
end $$;

-- Replace the crew list, in the order given.
create or replace function public.host_set_crew(p_pin text, p_names text[]) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not tinsel_private.host_ok(p_pin) then return false; end if;
  delete from public.people where kind = 'crew';
  insert into public.people (name, kind, position)
  select n, 'crew', min(o) from (
    select tinsel_private.clean(x, 20) as n, o
    from unnest(coalesce(p_names, '{}')) with ordinality as u (x, o)
  ) s where n is not null
  group by n
  on conflict (name) do update set kind = 'crew', position = excluded.position;
  return true;
end $$;

-- Only anon and signed-in callers get the public functions.
do $$
declare f text;
begin
  foreach f in array array[
    'claim_gig(text, text)', 'unclaim_gig(text, text)', 'set_item_done(bigint, boolean)',
    'add_extra(text, text)', 'set_extra_done(bigint, boolean)', 'remove_extra(bigint, text)',
    'add_idea(text, text, text, text)', 'toggle_vote(bigint, text)',
    'host_check(text)', 'host_swap_in(text, bigint)', 'host_set_taker(text, text, text)',
    'host_save_gig(text, jsonb)', 'host_delete_gig(text, text)',
    'host_save_block(text, text, text, text, int)', 'host_add_item(text, text, text)',
    'host_remove_item(text, bigint)', 'host_set_crew(text, text[])'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
