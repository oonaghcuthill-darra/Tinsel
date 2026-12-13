-- Stage 3: a host sets up their own Christmas from a one-time setup link.
-- Run after 20261219000000_event_settings.sql. Safe to run again.
--
-- Make a setup link from the SQL Editor (the note is just for you, e.g. who it's for):
--   select 'https://tinsel-chrissy.vercel.app/new?t=' || tinsel_private.new_setup_link('For Jill');
-- Each link makes one Christmas. Stage 4 will make these when someone buys Tinsel.

create table if not exists tinsel_private.setup_links (
  token text primary key check (token ~ '^[A-Za-z0-9_-]{16,64}$'),
  note text,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  event_id uuid references tinsel_private.events (id) on delete set null
);

create or replace function tinsel_private.new_setup_link(p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v text := tinsel_private.new_code();
begin
  insert into tinsel_private.setup_links (token, note) values (v, tinsel_private.clean(p_note, 200));
  return v;
end $$;

-- The starter plan: the usual courses and a generic Aussie Christmas, all times TBC and nobody
-- suggested. The host changes or deletes any of it in Host tools.
create or replace function tinsel_private.add_starter_plan(p_event uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.blocks (event_id, id, name, starts_at, position) values (p_event, 'games', 'Games', null, 5)
  on conflict (event_id, id) do nothing;

  insert into public.gigs (event_id, id, block_id, group_label, emoji, title, detail, position, suggested)
  select p_event, g.id, g.block, g.grp, g.emoji, g.title, g.detail, g.pos, '{}'
  from (values
    ('smoked-salmon-and-nibble-plate', 'nibbles', 'Nibbles', '🐟', 'Smoked salmon and nibble plate', 'Salmon and friends to kick things off.', 0),
    ('nuts-and-nibbles', 'nibbles', 'Nibbles', '🥜', 'Nuts and nibbles', 'Bowls of salty bits for the first hour.', 1),
    ('bubbles', 'nibbles', 'Nibble drinks', '🥂', 'Bubbles', 'Something cold and fizzy for the first toast.', 2),
    ('cocktails', 'nibbles', 'Nibble drinks', '🍹', 'Cocktails', 'Pick a cocktail and shake it up.', 3),
    ('oysters', 'starters', 'Starters', '🦪', 'Oysters', 'Freshly shucked, lemon on the side.', 4),
    ('prawn-cocktail', 'starters', 'Starters', '🍤', 'Prawns', 'Cold prawns, tangy sauce, retro glory.', 5),
    ('starter-idea', 'starters', 'Starters', '🍽️', 'Starter idea wanted', 'Someone suggest what else we should have for starters.', 6),
    ('sparkling-water', 'starters', 'Starter drinks', '💧', 'Sparkling water', 'Plenty of it, with ice and lemon.', 7),
    ('white-wine', 'starters', 'Starter drinks', '🍷', 'White wine', 'A few bottles, nicely chilled.', 8),
    ('beer', 'starters', 'Starter drinks', '🍺', 'Beer', 'Cold ones for the non-wine crowd.', 9),
    ('tomahawk', 'mains', 'Main meat and fish', '🥩', 'Tomahawk', 'The big bone-in showstopper.', 10),
    ('fish', 'mains', 'Main meat and fish', '🐟', 'Fish', 'The other main event.', 11),
    ('prawns', 'mains', 'Main meat and fish', '🦐', 'Prawns', 'Surf with your turf. Big prawns on the grill.', 12),
    ('salad-one', 'mains', 'Salads and sides', '🥗', 'Salad one', 'Something green and fresh.', 13),
    ('salad-two', 'mains', 'Salads and sides', '🥗', 'Salad two', 'A second salad, because two is better.', 14),
    ('carrots', 'mains', 'Salads and sides', '🥕', 'Carrots', 'Sweet, simple and on the table.', 15),
    ('roasty-pots', 'mains', 'Salads and sides', '🥔', 'Roasty pots', 'Crispy edges or it didn’t happen.', 16),
    ('red-wine', 'mains', 'Main drinks', '🍷', 'Red wine', 'A few bottles for the mains.', 17),
    ('christmas-cake', 'dessert', 'Dessert', '🎂', 'Christmas cake', 'The classic.', 18),
    ('dessert-idea', 'dessert', 'Dessert', '🥄', 'Dessert idea wanted', 'Someone suggest what we should have for dessert.', 19),
    ('choccies', 'dessert', 'Dessert', '🍫', 'Choccies', 'A bowl of chocolate to pick at.', 20),
    ('ice-cream', 'dessert', 'Dessert', '🍨', 'Ice cream', 'For the pud, or just a spoon.', 21),
    ('sausages', 'kids', 'Kids’ food', '🌭', 'Sausages', 'Snags with sauce and bread for the kids.', 22),
    ('kids-nibbles', 'kids', 'Kids’ food', '🍓', 'Kids’ nibbles and fruit', 'Easy things to graze on between games.', 23),
    ('games', 'games', 'Games', '🎲', 'Games', 'Pick the games and get everyone playing.', 24)
  ) as g (id, block, grp, emoji, title, detail, pos)
  on conflict (event_id, id) do nothing;

  insert into public.shopping_items (event_id, gig_id, text, position)
  select p_event, s.gig, s.item, s.pos
  from (values
    ('smoked-salmon-and-nibble-plate', 'smoked salmon', 0), ('smoked-salmon-and-nibble-plate', 'crackers', 1),
    ('smoked-salmon-and-nibble-plate', 'cream cheese', 2), ('smoked-salmon-and-nibble-plate', 'capers', 3),
    ('smoked-salmon-and-nibble-plate', 'lemon', 4),
    ('nuts-and-nibbles', 'mixed nuts', 0), ('nuts-and-nibbles', 'olives', 1), ('nuts-and-nibbles', 'cheese', 2),
    ('bubbles', 'sparkling wine', 0), ('bubbles', 'ice', 1),
    ('oysters', 'oysters', 0), ('oysters', 'lemons', 1), ('oysters', 'Tabasco', 2),
    ('prawn-cocktail', 'cooked prawns', 0), ('prawn-cocktail', 'lettuce', 1), ('prawn-cocktail', 'cocktail sauce', 2), ('prawn-cocktail', 'lemons', 3),
    ('sparkling-water', 'sparkling water', 0), ('sparkling-water', 'lemons', 1), ('sparkling-water', 'ice', 2),
    ('white-wine', 'white wine', 0),
    ('beer', 'beer', 0), ('beer', 'ice', 1),
    ('tomahawk', 'tomahawk steaks', 0), ('tomahawk', 'butter', 1), ('tomahawk', 'garlic', 2), ('tomahawk', 'rosemary', 3), ('tomahawk', 'salt', 4),
    ('fish', 'fish', 0), ('fish', 'lemons', 1), ('fish', 'butter', 2), ('fish', 'fresh herbs', 3),
    ('prawns', 'large prawns', 0), ('prawns', 'garlic', 1), ('prawns', 'butter', 2), ('prawns', 'lemons', 3),
    ('salad-one', 'lettuce', 0), ('salad-one', 'tomatoes', 1), ('salad-one', 'cucumber', 2), ('salad-one', 'dressing', 3),
    ('salad-two', 'rocket', 0), ('salad-two', 'parmesan', 1), ('salad-two', 'balsamic', 2),
    ('carrots', 'carrots', 0), ('carrots', 'honey', 1), ('carrots', 'butter', 2),
    ('roasty-pots', 'potatoes', 0), ('roasty-pots', 'oil', 1), ('roasty-pots', 'rosemary', 2), ('roasty-pots', 'salt', 3),
    ('red-wine', 'red wine', 0),
    ('christmas-cake', 'Christmas cake', 0),
    ('choccies', 'chocolates', 0),
    ('ice-cream', 'ice cream', 0),
    ('sausages', 'sausages', 0), ('sausages', 'bread rolls', 1), ('sausages', 'tomato sauce', 2), ('sausages', 'onions', 3),
    ('kids-nibbles', 'watermelon', 0), ('kids-nibbles', 'grapes', 1), ('kids-nibbles', 'crackers', 2)
  ) as s (gig, item, pos)
  where not exists (select 1 from public.shopping_items x where x.event_id = p_event and x.gig_id = s.gig);
end $$;

-- What the setup page asks first: 'ready', 'used' or 'unknown'.
create or replace function public.setup_status(p_token text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select case when used_at is null then 'ready' else 'used' end from tinsel_private.setup_links where token = p_token), 'unknown')
$$;

-- Makes the Christmas and returns its code. A link works once. If the reply got lost, the same
-- link with the same PIN gives the same code back (wrong PINs are throttled like the host PIN).
create or replace function public.setup_event(p_token text, p_name text, p_host_name text, p_pin text, p_starter boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare l tinsel_private.setup_links;
declare v_code text;
declare v_id uuid;
begin
  select * into l from tinsel_private.setup_links where token = p_token for update;
  if not found then
    raise exception 'That setup link doesn’t work. Check you copied all of it.' using errcode = 'P0002';
  end if;
  if l.used_at is not null then
    if l.event_id is not null and tinsel_private.host_ok(l.event_id, p_pin) then
      return (select code from tinsel_private.events where id = l.event_id);
    end if;
    raise exception 'That setup link has already been used.' using errcode = '22023';
  end if;
  if tinsel_private.clean(p_host_name, 20) is null then
    raise exception 'Add your name.' using errcode = '22023';
  end if;
  v_code := tinsel_private.create_event(p_name, p_host_name, p_pin);
  v_id := tinsel_private.event_id(v_code);
  if coalesce(p_starter, true) then perform tinsel_private.add_starter_plan(v_id); end if;
  update tinsel_private.setup_links set used_at = now(), event_id = v_id where token = p_token;
  return v_code;
end $$;

-- Who can call what ----------------------------------------------------------------------------

revoke all on all tables in schema tinsel_private from public, anon, authenticated;
revoke all on function tinsel_private.new_setup_link(text) from public, anon, authenticated;
revoke all on function tinsel_private.add_starter_plan(uuid) from public, anon, authenticated;
revoke all on function public.setup_status(text) from public;
revoke all on function public.setup_event(text, text, text, text, boolean) from public;
grant execute on function public.setup_status(text) to anon, authenticated;
grant execute on function public.setup_event(text, text, text, text, boolean) to anon, authenticated;
