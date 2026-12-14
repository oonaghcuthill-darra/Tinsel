-- Stage 4: someone buys Tinsel on Kit and Kit emails them a setup link.
-- Run after 20261220000000_setup.sql. Safe to run again.
--
-- How it works: api/kit.ts asks Kit for its Tinsel sales. Each new sale gets one setup link,
-- kept here. The server saves the link on the buyer's Kit subscriber record and tags them,
-- and a Kit automation emails it. Only the server (the service role key in Vercel) can call
-- these functions; guests and the app can't.

create table if not exists tinsel_private.kit_sales (
  purchase_id text primary key check (length(purchase_id) between 1 and 100),
  email text not null check (length(email) between 3 and 320),
  token text not null references tinsel_private.setup_links (token),
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

-- Kit is asked at most once every 15 seconds, however often /bought is opened.
create table if not exists tinsel_private.kit_sync (
  id boolean primary key default true check (id),
  last_at timestamptz not null default 'epoch'
);
insert into tinsel_private.kit_sync (id) values (true) on conflict do nothing;

create or replace function public.kit_sync_due() returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update tinsel_private.kit_sync set last_at = now() where id and last_at < now() - interval '15 seconds';
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- One sale, one setup link, however many times it's asked. Returns the link's token and
-- whether it has already been sent to Kit.
create or replace function public.kit_take_sale(p_purchase text, p_email text)
returns table (token text, delivered boolean)
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if coalesce(btrim(p_purchase), '') = '' or v_email !~ '^[^@\s]+@[^@\s]+$' then
    raise exception 'A Kit sale needs an id and an email.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('tinsel.kit.' || p_purchase));
  if not exists (select 1 from tinsel_private.kit_sales s where s.purchase_id = p_purchase) then
    insert into tinsel_private.kit_sales (purchase_id, email, token)
    values (p_purchase, v_email, tinsel_private.new_setup_link('Kit sale ' || p_purchase));
  end if;
  return query select s.token, s.delivered_at is not null from tinsel_private.kit_sales s where s.purchase_id = p_purchase;
end $$;

create or replace function public.kit_sale_delivered(p_purchase text) returns void
language sql security definer set search_path = '' as $$
  update tinsel_private.kit_sales set delivered_at = coalesce(delivered_at, now()) where purchase_id = p_purchase;
$$;

revoke all on all tables in schema tinsel_private from public, anon, authenticated;
revoke all on function public.kit_sync_due() from public, anon, authenticated;
revoke all on function public.kit_take_sale(text, text) from public, anon, authenticated;
revoke all on function public.kit_sale_delivered(text) from public, anon, authenticated;
grant execute on function public.kit_sync_due() to service_role;
grant execute on function public.kit_take_sale(text, text) to service_role;
grant execute on function public.kit_sale_delivered(text) to service_role;
