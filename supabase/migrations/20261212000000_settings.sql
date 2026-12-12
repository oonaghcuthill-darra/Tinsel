-- Plan-wide settings the host can change, starting with the Spotify playlist link.
-- Readable by everyone with the link. Only the host can change them, and only known keys.

create table if not exists public.settings (
  key text primary key check (key in ('spotify_playlist')),
  value text not null check (char_length(value) <= 300)
);

alter table public.settings enable row level security;
drop policy if exists "read for everyone" on public.settings;
create policy "read for everyone" on public.settings for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.settings from anon, authenticated;
grant select on public.settings to anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'settings'
  ) then
    alter publication supabase_realtime add table public.settings;
  end if;
end $$;

-- Set a setting, or clear it with an empty value. Spotify links must be real
-- Spotify links, so guests are never sent somewhere unexpected.
create or replace function public.host_set_setting(p_pin text, p_key text, p_value text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v text := tinsel_private.clean(p_value, 300);
begin
  if not tinsel_private.host_ok(p_pin) then return false; end if;
  if p_key not in ('spotify_playlist') then
    raise exception 'Unknown setting' using errcode = '22023';
  end if;
  if v is null then
    delete from public.settings where key = p_key;
    return true;
  end if;
  if p_key = 'spotify_playlist' and v !~ '^https://(open\.spotify\.com|spotify\.link)/[^\s<>"'']*$' then
    raise exception 'That doesn’t look like a Spotify link' using errcode = '22023';
  end if;
  insert into public.settings (key, value) values (p_key, v)
  on conflict (key) do update set value = excluded.value;
  return true;
end $$;

revoke all on function public.host_set_setting(text, text, text) from public;
grant execute on function public.host_set_setting(text, text, text) to anon, authenticated;
