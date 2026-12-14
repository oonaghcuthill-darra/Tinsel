-- Run by scripts/test-db.sh. Every check raises if it fails.
-- Functional checks run as the owner (the functions are security definer, so they act the same);
-- the guest (anon) checks are at the end.
update tinsel_private.events set code = 'home-test-code-000' where is_home;
select tinsel_private.set_host_pin('candy-cane-42');

do $$
declare n int; t text; ok boolean;
begin
  -- Seed is all there, in the home event
  select count(*) into n from public.gigs where event_id = tinsel_private.home_event_id(); assert n = 27, 'expected 27 gigs, got ' || n;
  select count(*) into n from public.blocks; assert n = 6, 'expected 6 blocks';
  select count(*) into n from public.shopping_items where gig_id = 'smoked-salmon-and-nibble-plate'; assert n = 5, 'salmon list';

  -- Claim: first wins, second is told who has it
  t := public.claim_gig('home-test-code-000', 'oysters', '  Dee '); assert t = 'Dee', 'claim ' || coalesce(t, 'null');
  t := public.claim_gig('home-test-code-000', 'oysters', 'Paul'); assert t = 'Dee', 'second claim should lose';
  -- Only the taker can undo, case-insensitively
  assert not public.unclaim_gig('home-test-code-000', 'oysters', 'Paul'), 'Paul undid Dee';
  assert public.unclaim_gig('home-test-code-000', 'oysters', 'dee'), 'Dee could not undo';
  select taken_by into t from public.gigs where id = 'oysters'; assert t is null, 'still taken';

  -- Empty names are refused
  begin perform public.claim_gig('home-test-code-000', 'oysters', '   '); raise exception 'blank name allowed';
  exception when invalid_parameter_value then null; end;

  -- Ideas and votes
  perform public.add_idea('home-test-code-000', 'margs-and-negronis', 'Bloody Marys', '🍅', 'Hayley');
  select count(*) into n from public.swap_votes; assert n = 1, 'author vote';
  assert public.toggle_vote('home-test-code-000', (select id from public.swap_ideas limit 1), 'Paul'), 'vote on';
  assert not public.toggle_vote('home-test-code-000', (select id from public.swap_ideas limit 1), 'paul'), 'vote off';
  begin perform public.add_idea('home-test-code-000', 'margs-and-negronis', repeat('x', 41), null, 'Hayley');
  exception when others then raise exception 'long idea should be trimmed, not fail: %', sqlerrm; end;

  -- Ticks and extras
  perform public.set_item_done('home-test-code-000', (select id from public.shopping_items order by id limit 1), true);
  select count(*) into n from public.shopping_items where done; assert n = 1, 'tick';
  perform public.add_extra('home-test-code-000', 'Dee', 'Napkins');
  perform public.remove_extra('home-test-code-000', (select id from public.extras limit 1), 'Paul');
  select count(*) into n from public.extras; assert n = 1, 'Paul removed Dee''s extra';
  perform public.remove_extra('home-test-code-000', (select id from public.extras limit 1), 'DEE');
  select count(*) into n from public.extras; assert n = 0, 'Dee could not remove own extra';

  -- Host: wrong PIN changes nothing
  assert not public.host_check('home-test-code-000', 'nope'), 'bad pin accepted';
  assert not public.host_save_block('home-test-code-000', 'nope', 'dessert', 'Dessert', '6:00 PM', null), 'bad pin saved';
  select starts_at into t from public.blocks where id = 'dessert'; assert t is null, 'block changed';
  -- Right PIN works
  assert public.host_check('home-test-code-000', 'candy-cane-42'), 'good pin refused';
  assert public.host_save_block('home-test-code-000', 'candy-cane-42', 'dessert', 'Dessert', '6:00 PM', null), 'save block';
  select starts_at into t from public.blocks where id = 'dessert'; assert t = '6:00 PM', 'block not saved';
  assert public.host_set_taker('home-test-code-000', 'candy-cane-42', 'oysters', 'Jo'), 'set taker';
  assert public.host_swap_in('home-test-code-000', 'candy-cane-42', (select id from public.swap_ideas limit 1)), 'swap in';
  select title || '|' || was_title || '|' || emoji into t from public.gigs where id = 'margs-and-negronis';
  assert t = 'Bloody Marys|Margs and negronis|🍅', 'swap result ' || t;
  select count(*) into n from public.shopping_items where gig_id = 'margs-and-negronis'; assert n = 0, 'swap list kept';
  assert public.host_save_gig('home-test-code-000', 'candy-cane-42', '{"id":null,"blockId":"dessert","title":"Trifle","emoji":"🍮","suggested":["Dee"," "]}'), 'new gig';
  select count(*) into n from public.gigs where title = 'Trifle' and suggested = array['Dee'] and position = 24; assert n = 1, 'new gig saved';
  assert public.host_add_item('home-test-code-000', 'candy-cane-42', 'oysters', 'Shucking knife'), 'add item';
  assert public.host_set_crew('home-test-code-000', 'candy-cane-42', array['Paul', 'Dee', 'Dee', ' ']), 'crew';
  select count(*) into n from public.people where kind = 'crew'; assert n = 2, 'crew count ' || n;
  assert public.host_delete_gig('home-test-code-000', 'candy-cane-42', (select id from public.gigs where title = 'Trifle')), 'delete';

  -- Throttle: after 20 wrong tries, even the right PIN fails for a while
  for i in 1..20 loop perform public.host_check('home-test-code-000', 'wrong'); end loop;
  assert not public.host_check('home-test-code-000', 'candy-cane-42'), 'not throttled';
end $$;

-- Settings (second migration)
do $$
declare t text;
begin
  assert not public.host_set_setting('home-test-code-000', 'wrong', 'spotify_playlist', 'https://open.spotify.com/playlist/abc'), 'bad pin saved setting';
end $$;
select tinsel_private.set_host_pin('candy-cane-42');
delete from tinsel_private.host_failures;
do $$
declare t text;
begin
  assert public.host_set_setting('home-test-code-000', 'candy-cane-42', 'spotify_playlist', ' https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc&pt=def '), 'save playlist';
  select value into t from public.settings where key = 'spotify_playlist';
  assert t = 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc&pt=def', 'saved value ' || t;
  assert public.host_set_setting('home-test-code-000', 'candy-cane-42', 'spotify_playlist', 'https://spotify.link/AbC123'), 'short link';
  begin perform public.host_set_setting('home-test-code-000', 'candy-cane-42', 'spotify_playlist', 'https://evil.example/playlist'); raise exception 'non-Spotify link allowed';
  exception when invalid_parameter_value then null; end;
  begin perform public.host_set_setting('home-test-code-000', 'candy-cane-42', 'spotify_playlist', 'javascript:alert(1)'); raise exception 'script link allowed';
  exception when invalid_parameter_value then null; end;
  begin perform public.host_set_setting('home-test-code-000', 'candy-cane-42', 'other', 'x'); raise exception 'unknown key allowed';
  exception when invalid_parameter_value then null; end;
  assert public.host_set_setting('home-test-code-000', 'candy-cane-42', 'spotify_playlist', ''), 'clear';
  assert not exists (select 1 from public.settings where key = 'spotify_playlist'), 'not cleared';
end $$;

-- Recipes (third migration)
do $$
declare t text; n int; g text; r jsonb; i bigint;
begin
  select id into g from public.gigs where title = 'Fish';
  -- A guest's swap idea with a recipe keeps only the known fields, trimmed
  i := public.add_idea('home-test-code-000', g, 'Chimichurri', '🌿', 'Dee', jsonb_build_object(
    'url', ' https://www.example.com/chimichurri ', 'title', 'Chimichurri', 'site', 'example.com', 'serves', '6',
    'ingredients', jsonb_build_array('1 cup parsley', '  ', repeat('a', 250)), 'steps', jsonb_build_array('Chop.', 'Mix.'),
    'evil', '<script>'));
  select recipe into r from public.swap_ideas where id = i;
  assert r ->> 'url' = 'https://www.example.com/chimichurri', 'url ' || (r ->> 'url');
  assert not r ? 'evil', 'unknown key kept';
  assert jsonb_array_length(r -> 'ingredients') = 2, 'blank ingredient kept';
  assert char_length(r -> 'ingredients' ->> 1) = 200, 'long ingredient not trimmed';
  assert r ->> 'serves' = '6', 'serves';
  -- Long lists are capped
  i := public.add_idea('home-test-code-000', g, 'Salsa verde', null, 'Paul', jsonb_build_object('url', 'https://example.com/sv',
    'ingredients', (select jsonb_agg('item ' || x) from generate_series(1, 80) x),
    'steps', (select jsonb_agg('step ' || x) from generate_series(1, 80) x)));
  select jsonb_array_length(recipe -> 'ingredients') || '/' || jsonb_array_length(recipe -> 'steps') into t from public.swap_ideas where id = i;
  assert t = '60/40', 'caps ' || t;
  -- Bad links are refused, no link means no recipe, old four-argument calls still work
  begin perform public.add_idea('home-test-code-000', g, 'Bad', null, 'Paul', '{"url":"javascript:alert(1)"}'); raise exception 'script link allowed';
  exception when invalid_parameter_value then null; end;
  i := public.add_idea('home-test-code-000', g, 'No link', null, 'Paul', '{"title":"x"}');
  assert (select recipe from public.swap_ideas where id = i) is null, 'recipe without link kept';
  perform public.add_idea('home-test-code-000', g, 'Plain idea', null, 'Paul');
  -- Swapping in brings the recipe with it
  assert public.host_swap_in('home-test-code-000', 'candy-cane-42', (select id from public.swap_ideas where text = 'Chimichurri')), 'swap in';
  select title || '|' || (recipe ->> 'title') into t from public.gigs where id = g;
  assert t = 'Chimichurri|Chimichurri', 'swap recipe ' || coalesce(t, 'null');
  -- A save without a recipe key keeps it, null clears it, an object sets it
  assert public.host_save_gig('home-test-code-000', 'candy-cane-42', jsonb_build_object('id', g, 'blockId', 'mains', 'title', 'Chimichurri', 'position', 1)), 'save';
  assert (select recipe from public.gigs where id = g) is not null, 'recipe wiped by an older app';
  assert public.host_save_gig('home-test-code-000', 'candy-cane-42', jsonb_build_object('id', g, 'blockId', 'mains', 'title', 'Chimichurri', 'position', 1, 'recipe', null)), 'clear';
  assert (select recipe from public.gigs where id = g) is null, 'recipe not cleared';
  assert public.host_save_gig('home-test-code-000', 'candy-cane-42', jsonb_build_object('id', g, 'blockId', 'mains', 'title', 'Chimichurri', 'position', 1,
    'recipe', jsonb_build_object('url', 'https://example.com/c', 'ingredients', jsonb_build_array('Garlic')))), 'set';
  select recipe -> 'ingredients' ->> 0 into t from public.gigs where id = g; assert t = 'Garlic', 'recipe not set';
  assert not public.host_save_gig('home-test-code-000', 'wrong', jsonb_build_object('id', g, 'blockId', 'mains', 'title', 'X', 'recipe', null)), 'bad pin saved recipe';
end $$;

-- Recipe searches: 20 a day for each event, then no more
do $$
declare n int := 0;
begin
  for i in 1..25 loop
    if public.claim_recipe_search('home-test-code-000') then n := n + 1; end if;
  end loop;
  assert n = 20, 'daily search limit per event ' || n;
  begin perform public.claim_recipe_search('no-such-code-00000'); raise exception 'unknown event searched';
  exception when no_data_found then null; end;
end $$;

-- Instant swaps: off by default, then for owners, then for everyone
do $$
declare g text := 'oysters';
declare t text;
declare was text := (select coalesce(was_title, title) from public.gigs where id = 'oysters');
begin
  assert not public.swap_now('home-test-code-000', g, 'Prawns', '🦐', 'Paul'), 'swap allowed by default';
  assert public.swap_now('home-test-code-000', g, 'Prawns', '🦐', 'Paul', null, 'candy-cane-42'), 'host swap refused';
  select title || '|' || emoji into t from public.gigs where id = g; assert t = 'Prawns|🦐', 'host swap ' || t;
  assert not public.host_set_setting('home-test-code-000', 'wrong', 'swap_mode', 'everyone'), 'bad pin changed swap mode';
  begin perform public.host_set_setting('home-test-code-000', 'candy-cane-42', 'swap_mode', 'anyone'); raise exception 'odd swap mode allowed';
  exception when invalid_parameter_value then null; end;
  -- Owners: only whoever has the gig
  assert public.host_set_setting('home-test-code-000', 'candy-cane-42', 'swap_mode', 'owners'), 'set owners';
  assert public.host_set_taker('home-test-code-000', 'candy-cane-42', g, 'Lou'), 'set taker';
  assert not public.swap_now('home-test-code-000', g, 'Crab', null, 'Paul'), 'non-owner swapped';
  assert public.swap_now('home-test-code-000', g, 'Crab', null, 'lou'), 'owner refused';
  -- Everyone: anyone, and the recipe comes with it
  assert public.host_set_setting('home-test-code-000', 'candy-cane-42', 'swap_mode', 'everyone'), 'set everyone';
  perform public.add_idea('home-test-code-000', g, 'Old idea', null, 'Paul');
  assert public.swap_now('home-test-code-000', g, 'Roasted pumpkin', '🎃', 'Paul', jsonb_build_object('url', 'https://example.com/p', 'title', 'Roast pumpkin', 'ingredients', jsonb_build_array('1 pumpkin'))), 'everyone refused';
  select title || '|' || (recipe -> 'ingredients' ->> 0) || '|' || was_title into t from public.gigs where id = g;
  assert t = 'Roasted pumpkin|1 pumpkin|' || was, 'everyone swap ' || coalesce(t, 'null');
  assert not exists (select 1 from public.swap_ideas where gig_id = g), 'old ideas kept';
  begin perform public.swap_now('home-test-code-000', g, 'Bad', null, 'Paul', '{"url":"javascript:x"}'); raise exception 'bad recipe link allowed';
  exception when invalid_parameter_value then null; end;
  begin perform public.swap_now('home-test-code-000', 'nope', 'X', null, 'Paul'); raise exception 'missing gig allowed';
  exception when invalid_parameter_value then null; end;
  assert public.host_set_setting('home-test-code-000', 'candy-cane-42', 'swap_mode', ''), 'clear';
  assert not public.swap_now('home-test-code-000', g, 'Again', null, 'Paul'), 'cleared mode still open';
end $$;

-- Deleting ideas: your own, or any as host
do $$
declare i bigint;
declare j bigint;
begin
  i := public.add_idea('home-test-code-000', 'oysters', 'Delete me', null, 'Dee');
  perform public.toggle_vote('home-test-code-000', i, 'Paul');
  assert not public.remove_idea('home-test-code-000', i, 'Paul'), 'someone else deleted it';
  assert not public.remove_idea('home-test-code-000', i, 'Paul', 'wrong'), 'wrong pin deleted it';
  assert public.remove_idea('home-test-code-000', i, ' dee '), 'suggester could not delete';
  assert not exists (select 1 from public.swap_ideas where id = i), 'idea still there';
  assert not exists (select 1 from public.swap_votes where idea_id = i), 'votes still there';
  assert public.remove_idea('home-test-code-000', i, 'Dee'), 'deleting twice should be fine';
  j := public.add_idea('home-test-code-000', 'oysters', 'Host deletes', null, 'Dee');
  assert public.remove_idea('home-test-code-000', j, 'Oonst', 'candy-cane-42'), 'host could not delete';
  assert not exists (select 1 from public.swap_ideas where id = j), 'host delete failed';
end $$;

-- A swap fills the shopping list from the recipe's ingredients, in order
do $$
declare g text := 'oysters';
declare t text;
declare i bigint;
begin
  assert public.host_set_setting('home-test-code-000', 'candy-cane-42', 'swap_mode', 'everyone'), 'set everyone';
  assert public.swap_now('home-test-code-000', g, 'Roasted pumpkin', null, 'Paul', jsonb_build_object('url', 'https://example.com/p',
    'ingredients', jsonb_build_array('1 kg pumpkin', '  2 tbsp olive oil ', '', repeat('x', 250)))), 'swap';
  select string_agg(left(text, 20) || '@' || position, '|' order by position) into t from public.shopping_items where gig_id = g;
  assert t = '1 kg pumpkin@0|2 tbsp olive oil@1|xxxxxxxxxxxxxxxxxxxx@2', 'list from recipe ' || coalesce(t, 'null');
  assert (select max(char_length(text)) from public.shopping_items where gig_id = g) = 200, 'long ingredient trimmed to 200';
  -- No recipe: an empty list, as before
  assert public.swap_now('home-test-code-000', g, 'Prawns', null, 'Paul'), 'swap without recipe';
  assert not exists (select 1 from public.shopping_items where gig_id = g), 'old list kept';
  -- Host swap-in of an idea brings its ingredients too
  i := public.add_idea('home-test-code-000', g, 'Pavlova', null, 'Dee', jsonb_build_object('url', 'https://example.com/pav', 'ingredients', jsonb_build_array('4 egg whites', '1 cup sugar')));
  assert public.host_swap_in('home-test-code-000', 'candy-cane-42', i), 'swap in';
  select string_agg(text, '|' order by position) into t from public.shopping_items where gig_id = g;
  assert t = '4 egg whites|1 cup sugar', 'swap-in list ' || coalesce(t, 'null');
  assert public.host_set_setting('home-test-code-000', 'candy-cane-42', 'swap_mode', ''), 'clear';
end $$;

-- Two more Christmases: Jill's and Joe's. Each code only ever reaches its own event.
create temp table codes as
  select tinsel_private.create_event('Jill’s Christmas', ' Jill ', 'jill-pin-1234') as jill,
         tinsel_private.create_event('Joe’s Christmas', 'Joe', 'joe-pin-12345') as joe;
grant select on codes to anon;
do $$
declare jill text := (select jill from codes);
declare joe text := (select joe from codes);
declare s jsonb; t text; n int; i bigint; g text;
begin
  assert jill ~ '^[A-Za-z0-9_-]{22}$', 'code shape ' || jill;
  assert jill <> joe, 'same code twice';
  -- A new event starts with the five blocks, times TBC, and nothing else
  s := public.event_snapshot(jill);
  assert s -> 'event' ->> 'name' = 'Jill’s Christmas' and s -> 'event' ->> 'hostName' = 'Jill', 'event ' || (s ->> 'event');
  assert jsonb_array_length(s -> 'blocks') = 5, 'blocks ' || jsonb_array_length(s -> 'blocks');
  assert not exists (select 1 from jsonb_array_elements(s -> 'blocks') b where b ->> 'starts_at' is not null), 'times not TBC';
  assert jsonb_array_length(s -> 'gigs') = 0 and jsonb_array_length(s -> 'people') = 0, 'new event not empty';
  assert not (s -> 'blocks' -> 0) ? 'event_id', 'event id leaked';
  assert public.event_snapshot('no-such-code-00000') is null, 'unknown code read something';
  assert public.event_snapshot(null) is null, 'null code read something';

  -- Each host's PIN works only for their own event
  assert public.host_check(jill, 'jill-pin-1234'), 'Jill pin';
  assert not public.host_check(joe, 'jill-pin-1234'), 'Jill pin opened Joe';
  assert not public.host_check('home-test-code-000', 'jill-pin-1234'), 'Jill pin opened home';
  assert not public.host_check(jill, 'candy-cane-42'), 'home pin opened Jill';

  -- Jill and Joe both add a gig with the same id; neither touches the other's
  assert public.host_save_gig(jill, 'jill-pin-1234', '{"id":"pav","blockId":"dessert","title":"Pavlova"}'), 'Jill gig';
  assert public.host_save_gig(joe, 'joe-pin-12345', '{"id":"pav","blockId":"dessert","title":"Mango pav"}'), 'Joe gig';
  assert not public.host_save_gig(joe, 'jill-pin-1234', '{"id":"pav","blockId":"dessert","title":"Hacked"}'), 'Jill pin saved Joe gig';
  begin perform public.host_save_gig(jill, 'jill-pin-1234', '{"id":"x","blockId":"no-block","title":"X"}'); raise exception 'gig in missing block';
  exception when others then if sqlerrm like 'gig in missing block' then raise; end if; end;
  assert public.claim_gig(jill, 'pav', 'Dee') = 'Dee', 'Jill claim';
  assert public.event_snapshot(joe) -> 'gigs' -> 0 ->> 'taken_by' is null, 'Jill claim showed in Joe';
  assert public.event_snapshot(joe) -> 'gigs' -> 0 ->> 'title' = 'Mango pav', 'Joe title';
  -- The home gig ids mean nothing in Jill's event
  assert public.claim_gig(jill, 'oysters', 'Dee') is null, 'claimed a home gig through Jill';
  select taken_by into t from public.gigs where event_id = tinsel_private.home_event_id() and id = 'oysters';
  assert t is distinct from 'Dee', 'home gig changed through Jill';

  -- Row ids from one event are refused in another
  assert public.host_add_item(joe, 'joe-pin-12345', 'pav', 'Mangoes'), 'Joe item';
  select id into i from public.shopping_items where event_id = tinsel_private.event_id(joe);
  begin perform public.set_item_done(jill, i, true); exception when others then null; end;
  assert not (select done from public.shopping_items where id = i), 'Jill ticked Joe item';
  begin perform public.host_remove_item(jill, 'jill-pin-1234', i); exception when others then null; end;
  assert exists (select 1 from public.shopping_items where id = i), 'Joe item gone';
  i := public.add_idea(joe, 'pav', 'Trifle', null, 'Joe');
  begin perform public.toggle_vote(jill, i, 'Dee'); exception when others then null; end;
  assert (select count(*) from public.swap_votes where idea_id = i) = 1, 'Jill voted on Joe idea';
  perform public.remove_idea(jill, i, 'Joe');
  assert exists (select 1 from public.swap_ideas where id = i), 'Jill removed Joe idea';
  begin perform public.host_swap_in(jill, 'jill-pin-1234', i); exception when others then null; end;
  assert (select title from public.gigs where event_id = tinsel_private.event_id(joe) and id = 'pav') = 'Mango pav', 'Joe gig swapped';
  i := public.add_extra(joe, 'Joe', 'Ice');
  begin perform public.remove_extra(jill, i, 'Joe'); exception when others then null; end;
  begin perform public.set_extra_done(jill, i, true); exception when others then null; end;
  assert exists (select 1 from public.extras where id = i), 'Jill removed Joe extra';
  assert (select not done from public.extras where id = i), 'Jill changed Joe extra';

  -- Crew, settings and blocks are per event too
  assert public.host_set_crew(jill, 'jill-pin-1234', array['Dee', 'Paul']), 'Jill crew';
  assert jsonb_array_length(public.event_snapshot(joe) -> 'people') = 0, 'Jill crew in Joe';
  assert public.host_set_setting(jill, 'jill-pin-1234', 'spotify_playlist', 'https://spotify.link/Jill1'), 'Jill playlist';
  assert jsonb_array_length(public.event_snapshot(joe) -> 'settings') = 0, 'Jill playlist in Joe';
  assert public.host_save_block(joe, 'joe-pin-12345', 'mains', 'Mains', '1:00 PM', 2), 'Joe block';
  assert (select starts_at from public.blocks where event_id = tinsel_private.event_id(jill) and id = 'mains') is null, 'Joe time in Jill';

  -- The PIN lockout is per event: Joe locked out, Jill still fine
  for k in 1..20 loop perform public.host_check(joe, 'wrong'); end loop;
  assert not public.host_check(joe, 'joe-pin-12345'), 'Joe not locked out';
  assert public.host_check(jill, 'jill-pin-1234'), 'Jill locked out by Joe';
  -- The snapshot has exactly what the app reads
  select string_agg(k, ',' order by k) into t from jsonb_object_keys(public.event_snapshot(jill)) k;
  assert t = 'blocks,event,extras,gigs,ideas,items,people,settings,votes', 'snapshot keys ' || t;
end $$;

-- Guests (anon): no table, no private function, only the public functions with an event code
set role anon;
do $$
declare jill text := (select jill from codes);
declare n int;
begin
  begin perform count(*) from public.gigs; raise exception 'gigs readable';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from public.people; raise exception 'people readable';
  exception when insufficient_privilege then null; end;
  begin update public.gigs set title = 'Hacked' where id = 'oysters'; raise exception 'direct update allowed';
  exception when insufficient_privilege then null; end;
  begin insert into public.blocks (id, name, position) values ('x', 'x', 9); raise exception 'direct insert allowed';
  exception when insufficient_privilege then null; end;
  begin delete from public.settings; raise exception 'direct delete allowed';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from tinsel_private.events; raise exception 'events readable';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from tinsel_private.recipe_search_days; raise exception 'search counts readable';
  exception when insufficient_privilege then null; end;
  begin perform tinsel_private.create_event('x', 'x', 'aaaaaaaaaa'); raise exception 'create_event callable';
  exception when insufficient_privilege then null; end;
  begin perform tinsel_private.set_event_pin(jill, 'aaaaaaaaaa'); raise exception 'set_event_pin callable';
  exception when insufficient_privilege then null; end;
  begin perform tinsel_private.home_event_id(); raise exception 'home_event_id callable';
  exception when insufficient_privilege then null; end;
  -- The public functions work for a guest with the code
  assert public.event_snapshot(jill) -> 'event' ->> 'hostName' = 'Jill', 'guest snapshot';
  assert public.claim_gig(jill, 'pav', 'Dee') = 'Dee', 'guest claim';
  assert public.host_check(jill, 'jill-pin-1234'), 'guest host check';
end $$;
reset role;

-- Every public function a guest can call takes the event code first
do $$
declare t text;
begin
  select string_agg(p.proname, ', ') into t from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
    and p.proname not in ('setup_status', 'setup_event', 'kit_sync_due', 'kit_take_sale', 'kit_sale_delivered') -- setup links and Kit sales, not events
    and (p.proargnames is null or p.proargnames[1] <> 'p_event');
  assert t is null, 'public functions without an event code: ' || t;
end $$;

-- Stage 2: host name, weather place, Secret Santa, and the overall recipe limit
do $$
declare jill text := (select jill from codes);
declare joe text := (select joe from codes);
declare s jsonb; n int := 0; c text;
begin
  -- The home event keeps its town and its Secret Santa reminder; new events have neither
  s := public.event_snapshot('home-test-code-000');
  assert s -> 'event' ->> 'hostName' = 'Oonst', 'home host ' || (s -> 'event' ->> 'hostName');
  assert exists (select 1 from jsonb_array_elements(s -> 'settings') x where x ->> 'key' = 'weather_place' and x ->> 'value' like 'Avoca Beach|%|Australia/Sydney'), 'home weather';
  assert exists (select 1 from jsonb_array_elements(s -> 'settings') x where x ->> 'key' = 'secret_santa' and x ->> 'value' = 'TBC'), 'home Secret Santa';
  assert not exists (select 1 from jsonb_array_elements(public.event_snapshot(joe) -> 'settings') x where x ->> 'key' in ('weather_place', 'secret_santa')), 'Joe has home settings';

  -- Host name: only with the PIN, blank clears it, and only for that event
  assert not public.host_set_host_name(jill, 'wrong-pin-0000', 'Hacker'), 'bad pin renamed host';
  assert public.host_set_host_name(jill, 'jill-pin-1234', '  Jill   Smith  '), 'rename';
  assert public.event_snapshot(jill) -> 'event' ->> 'hostName' = 'Jill Smith', 'host name ' || (public.event_snapshot(jill) -> 'event' ->> 'hostName');
  assert public.event_snapshot(joe) -> 'event' ->> 'hostName' = 'Joe', 'Jill renamed Joe';
  assert public.host_set_host_name(jill, 'jill-pin-1234', '  '), 'clear';
  assert public.event_snapshot(jill) -> 'event' ->> 'hostName' is null, 'host name not cleared';

  -- Weather place: name, latitude, longitude, time zone, all checked (Joe was locked out above)
  delete from tinsel_private.host_failures;
  assert public.host_set_setting(joe, 'joe-pin-12345', 'weather_place', 'Darwin|-12.46113|130.84185|Australia/Darwin'), 'Darwin';
  foreach c in array array['Darwin', 'Darwin|-12.4|130.8', 'Darwin|-95|130.8|Australia/Darwin', 'Darwin|-12.4|190|Australia/Darwin',
    'Darwin|-12.4|130.8|Mars/Olympus', 'Darwin|x|130.8|Australia/Darwin', '|-12.4|130.8|Australia/Darwin', 'A|B|C|D|E'] loop
    begin perform public.host_set_setting(joe, 'joe-pin-12345', 'weather_place', c); raise exception 'bad place allowed: %', c;
    exception when invalid_parameter_value then null; end;
  end loop;
  assert (select value from public.settings where event_id = tinsel_private.event_id(joe) and key = 'weather_place') like 'Darwin|%', 'bad place replaced good';
  -- Secret Santa: the budget, trimmed to 30; blank turns it off
  assert public.host_set_setting(joe, 'joe-pin-12345', 'secret_santa', repeat('$', 40)), 'santa';
  assert char_length((select value from public.settings where event_id = tinsel_private.event_id(joe) and key = 'secret_santa')) = 30, 'budget not trimmed';
  assert public.host_set_setting(joe, 'joe-pin-12345', 'secret_santa', ''), 'santa off';
  assert not exists (select 1 from public.settings where event_id = tinsel_private.event_id(joe) and key = 'secret_santa'), 'santa still on';

  -- All events together: 300 searches a day
  delete from tinsel_private.recipe_search_days;
  delete from tinsel_private.recipe_search_event_days;
  for e in 1..16 loop
    c := tinsel_private.create_event('Search test ' || e, 'Host', 'search-pin-' || e);
    for i in 1..20 loop
      if public.claim_recipe_search(c) then n := n + 1; end if;
    end loop;
  end loop;
  assert n = 300, 'overall search limit ' || n;
end $$;

-- Stage 3: setup links
create temp table links as select tinsel_private.new_setup_link('For a test') as a, tinsel_private.new_setup_link(null) as b;
grant select on links to anon;
set role anon;
do $$
declare la text := (select a from links);
declare lb text := (select b from links);
declare c text; c2 text; s jsonb; n int;
begin
  begin perform tinsel_private.new_setup_link('x'); raise exception 'guests can make setup links';
  exception when insufficient_privilege then null; end;
  assert public.setup_status(la) = 'ready' and public.setup_status('nope-nope-nope-nope') = 'unknown', 'status';
  begin perform public.setup_event('nope-nope-nope-nope', 'X', 'Jo', 'long-enough-pin', true); raise exception 'unknown link worked';
  exception when no_data_found then null; end;
  begin perform public.setup_event(la, 'X', 'Jo', 'short', true); raise exception 'short PIN allowed';
  exception when raise_exception then null; end;
  begin perform public.setup_event(la, 'X', '  ', 'long-enough-pin', true); raise exception 'no name allowed';
  exception when invalid_parameter_value then null; end;
  assert public.setup_status(la) = 'ready', 'failed tries used the link';

  -- With the starter plan
  c := public.setup_event(la, ' The Smiths’ Christmas ', ' Jo ', 'jo-pin-123456', true);
  assert c ~ '^[A-Za-z0-9_-]{22}$', 'code ' || c;
  s := public.event_snapshot(c);
  assert s -> 'event' ->> 'name' = 'The Smiths’ Christmas' and s -> 'event' ->> 'hostName' = 'Jo', 'event ' || (s ->> 'event');
  assert jsonb_array_length(s -> 'blocks') = 6, 'starter blocks ' || jsonb_array_length(s -> 'blocks');
  assert jsonb_array_length(s -> 'gigs') = 25, 'starter gigs ' || jsonb_array_length(s -> 'gigs');
  assert not exists (select 1 from jsonb_array_elements(s -> 'gigs') g where jsonb_array_length(g -> 'suggested') > 0 or g ->> 'taken_by' is not null), 'starter has names';
  assert not exists (select 1 from jsonb_array_elements(s -> 'blocks') b where b ->> 'starts_at' is not null), 'starter has times';
  assert not exists (select 1 from jsonb_array_elements(s -> 'gigs') g left join jsonb_array_elements(s -> 'blocks') b on b ->> 'id' = g ->> 'block_id' where b is null), 'gig in a missing block';
  select count(*) into n from jsonb_array_elements(s -> 'items'); assert n = 61, 'starter items ' || n;
  assert s::text !~* 'riesling|Max, Ruby|Oonst|Darra|Hayley', 'family details in the starter';
  assert public.host_check(c, 'jo-pin-123456'), 'host PIN works';
  assert public.setup_status(la) = 'used', 'link not used up';
  -- Used: the same PIN gets the same code back, anything else is refused
  assert public.setup_event(la, 'Other', 'Someone', 'jo-pin-123456', false) = c, 'lost reply not recoverable';
  assert (select count(*) from jsonb_array_elements(public.event_snapshot(c) -> 'gigs')) = 25, 'second call changed the event';
  begin perform public.setup_event(la, 'Other', 'Someone', 'another-pin-99', true); raise exception 'used link made another';
  exception when invalid_parameter_value then null; end;

  -- Empty
  c2 := public.setup_event(lb, '', 'Sam', 'sam-pin-123456', false);
  s := public.event_snapshot(c2);
  assert s -> 'event' ->> 'name' = 'Christmas', 'default name';
  assert jsonb_array_length(s -> 'blocks') = 5 and jsonb_array_length(s -> 'gigs') = 0, 'empty event not empty';
  assert c2 <> c, 'same code twice';
end $$;
reset role;

-- Stage 4: Kit sales -------------------------------------------------------------------------
-- Guests can't touch them
set role anon;
do $$ begin
  begin perform public.kit_take_sale('1', 'jill@example.com'); raise exception 'anon took a sale';
  exception when insufficient_privilege then null; end;
  begin perform public.kit_sync_due(); raise exception 'anon ran a sync';
  exception when insufficient_privilege then null; end;
  begin perform public.kit_sale_delivered('1'); raise exception 'anon marked a sale';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
do $$ begin
  begin perform public.kit_take_sale('1', 'jill@example.com'); raise exception 'authenticated took a sale';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

update tinsel_private.kit_sync set last_at = 'epoch';
set role service_role;
do $$
declare a record; b record; c record; n int;
begin
  -- Throttle: once, then not again straight away
  assert public.kit_sync_due(), 'first sync not due';
  assert not public.kit_sync_due(), 'second sync due straight away';

  -- One sale, one link, however often
  select * into a from public.kit_take_sale('kit-1', ' Jill@Example.com ');
  assert a.token ~ '^[A-Za-z0-9_-]{16,64}$' and not a.delivered, 'new sale';
  select * into b from public.kit_take_sale('kit-1', 'jill@example.com');
  assert b.token = a.token and not b.delivered, 'same sale, new link';
  perform public.kit_sale_delivered('kit-1');
  perform public.kit_sale_delivered('kit-1');
  select * into b from public.kit_take_sale('kit-1', 'jill@example.com');
  assert b.delivered and b.token = a.token, 'not marked delivered';

  -- Another sale (even by the same buyer) is another link
  select * into c from public.kit_take_sale('kit-2', 'jill@example.com');
  assert c.token <> a.token and not c.delivered, 'second sale shares a link';

  -- Bad input
  begin perform public.kit_take_sale('', 'jill@example.com'); raise exception 'blank sale id';
  exception when invalid_parameter_value then null; end;
  begin perform public.kit_take_sale('kit-3', 'not an email'); raise exception 'bad email';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
-- A Kit link sets up a Christmas like any other, from a guest's phone
do $$
declare t text := (select token from tinsel_private.kit_sales where purchase_id = 'kit-1');
begin
  execute 'set local role anon';
  assert public.setup_status(t) = 'ready', 'kit link not ready';
  assert public.setup_event(t, 'Jill’s', 'Jill', 'jill-pin-1234', true) ~ '^[A-Za-z0-9_-]{22}$', 'kit link setup';
  assert public.setup_status(t) = 'used', 'kit link not used';
  begin perform count(*) from tinsel_private.kit_sales; raise exception 'anon read kit sales';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert (select email from tinsel_private.kit_sales where purchase_id = 'kit-1') = 'jill@example.com', 'email not tidied';
  assert (select count(*) from tinsel_private.kit_sales) = 2, 'sale count';
end $$;
