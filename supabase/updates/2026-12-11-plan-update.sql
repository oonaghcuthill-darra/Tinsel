-- Plan update, 11 Dec 2026. Paste into the Supabase SQL Editor and run once.
-- Matches reference/seed.json after the same change. Only touches the gigs listed below.
begin;

-- Salads: keep both, up for grabs (Hayley no longer suggested)
update public.gigs set suggested = '{}' where id in ('salad-one', 'salad-two');

-- Brussels sprouts: gone (its shopping list and swap ideas go with it)
delete from public.gigs where id = 'brussels-sprouts';

-- Starters: Oysters, then Prawns, then an open starter. Melon and parma goes.
update public.gigs set position = 5 where id = 'oysters';
update public.gigs set title = 'Prawns', position = 6 where id = 'prawn-cocktail';
delete from public.gigs where id = 'melon-and-parma';
insert into public.gigs (id, block_id, group_label, emoji, title, detail, position, suggested)
values ('starter-idea', 'starters', 'Starters', '🍽️', 'Starter idea wanted',
        'Someone suggest what else we should have for starters.', 7, '{}')
on conflict (event_id, id) do nothing;

-- Dessert: Pav becomes an open dessert card. Any swap ideas already posted on it stay.
update public.gigs
set id = 'dessert-idea', emoji = '🥄', title = 'Dessert idea wanted',
    detail = 'Someone suggest what we should have for dessert.', suggested = '{}',
    taken_by = null, taken_at = null, was_title = null
where id = 'pav';
delete from public.shopping_items where gig_id = 'dessert-idea';
update public.gigs set detail = 'For the pie, or just a spoon.' where id = 'ice-cream';

-- Games: a new time block, last on the run sheet, with one gig suggested for Oonst
insert into public.blocks (id, name, starts_at, position)
select 'games', 'Games', null, coalesce(max(position) + 1, 0) from public.blocks
on conflict (event_id, id) do nothing;
insert into public.gigs (id, block_id, group_label, emoji, title, detail, position, suggested)
values ('games', 'games', 'Games', '🎲', 'Games', 'Pick the games and get everyone playing.', 27, array['Oonst'])
on conflict (event_id, id) do nothing;

commit;

-- Check: should list Oysters, Prawns, Starter idea wanted, then the starter drinks.
select b.name as block, g.title, g.suggested
from public.gigs g join public.blocks b on b.id = g.block_id
where g.block_id in ('starters', 'dessert', 'games')
order by b.position, g.position;
