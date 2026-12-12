-- Run by scripts/test-db.sh. Every check raises if it fails.
select tinsel_private.set_host_pin('candy-cane-42');
alter default privileges in schema public grant all on tables to anon; -- mimic Supabase defaults
set role anon;

do $$
declare n int; t text; ok boolean;
begin
  -- Seed is all there
  select count(*) into n from public.gigs; assert n = 27, 'expected 27 gigs, got ' || n;
  select count(*) into n from public.blocks; assert n = 6, 'expected 6 blocks';
  select count(*) into n from public.shopping_items where gig_id = 'smoked-salmon-and-nibble-plate'; assert n = 5, 'salmon list';

  -- Guests cannot write tables directly
  begin update public.gigs set title = 'Hacked' where id = 'oysters'; raise exception 'direct update allowed';
  exception when insufficient_privilege then null; end;
  begin insert into public.blocks values ('x', 'x', null, 9); raise exception 'direct insert allowed';
  exception when insufficient_privilege then null; end;
  begin delete from public.gigs; raise exception 'direct delete allowed';
  exception when insufficient_privilege then null; end;
  begin perform * from tinsel_private.host_pin; raise exception 'pin table readable';
  exception when insufficient_privilege then null; end;
  begin perform tinsel_private.set_host_pin('aaaaaaaaaa'); raise exception 'set_host_pin callable';
  exception when insufficient_privilege then null; end;

  -- Claim: first wins, second is told who has it
  t := public.claim_gig('oysters', '  Dee '); assert t = 'Dee', 'claim ' || coalesce(t, 'null');
  t := public.claim_gig('oysters', 'Paul'); assert t = 'Dee', 'second claim should lose';
  -- Only the taker can undo, case-insensitively
  assert not public.unclaim_gig('oysters', 'Paul'), 'Paul undid Dee';
  assert public.unclaim_gig('oysters', 'dee'), 'Dee could not undo';
  select taken_by into t from public.gigs where id = 'oysters'; assert t is null, 'still taken';

  -- Empty names are refused
  begin perform public.claim_gig('oysters', '   '); raise exception 'blank name allowed';
  exception when invalid_parameter_value then null; end;

  -- Ideas and votes
  perform public.add_idea('margs-and-negronis', 'Bloody Marys', '🍅', 'Hayley');
  select count(*) into n from public.swap_votes; assert n = 1, 'author vote';
  assert public.toggle_vote((select id from public.swap_ideas limit 1), 'Paul'), 'vote on';
  assert not public.toggle_vote((select id from public.swap_ideas limit 1), 'paul'), 'vote off';
  begin perform public.add_idea('margs-and-negronis', repeat('x', 41), null, 'Hayley');
  exception when others then raise exception 'long idea should be trimmed, not fail: %', sqlerrm; end;

  -- Ticks and extras
  perform public.set_item_done((select id from public.shopping_items order by id limit 1), true);
  select count(*) into n from public.shopping_items where done; assert n = 1, 'tick';
  perform public.add_extra('Dee', 'Napkins');
  perform public.remove_extra((select id from public.extras limit 1), 'Paul');
  select count(*) into n from public.extras; assert n = 1, 'Paul removed Dee''s extra';
  perform public.remove_extra((select id from public.extras limit 1), 'DEE');
  select count(*) into n from public.extras; assert n = 0, 'Dee could not remove own extra';

  -- Host: wrong PIN changes nothing
  assert not public.host_check('nope'), 'bad pin accepted';
  assert not public.host_save_block('nope', 'dessert', 'Dessert', '6:00 PM', null), 'bad pin saved';
  select starts_at into t from public.blocks where id = 'dessert'; assert t is null, 'block changed';
  -- Right PIN works
  assert public.host_check('candy-cane-42'), 'good pin refused';
  assert public.host_save_block('candy-cane-42', 'dessert', 'Dessert', '6:00 PM', null), 'save block';
  select starts_at into t from public.blocks where id = 'dessert'; assert t = '6:00 PM', 'block not saved';
  assert public.host_set_taker('candy-cane-42', 'oysters', 'Jo'), 'set taker';
  assert public.host_swap_in('candy-cane-42', (select id from public.swap_ideas limit 1)), 'swap in';
  select title || '|' || was_title || '|' || emoji into t from public.gigs where id = 'margs-and-negronis';
  assert t = 'Bloody Marys|Margs and negronis|🍅', 'swap result ' || t;
  select count(*) into n from public.shopping_items where gig_id = 'margs-and-negronis'; assert n = 0, 'swap list kept';
  assert public.host_save_gig('candy-cane-42', '{"id":null,"blockId":"dessert","title":"Trifle","emoji":"🍮","suggested":["Dee"," "]}'), 'new gig';
  select count(*) into n from public.gigs where title = 'Trifle' and suggested = array['Dee'] and position = 24; assert n = 1, 'new gig saved';
  assert public.host_add_item('candy-cane-42', 'oysters', 'Shucking knife'), 'add item';
  assert public.host_set_crew('candy-cane-42', array['Paul', 'Dee', 'Dee', ' ']), 'crew';
  select count(*) into n from public.people where kind = 'crew'; assert n = 2, 'crew count ' || n;
  assert public.host_delete_gig('candy-cane-42', (select id from public.gigs where title = 'Trifle')), 'delete';

  -- Throttle: after 20 wrong tries, even the right PIN fails for a while
  for i in 1..20 loop perform public.host_check('wrong'); end loop;
  assert not public.host_check('candy-cane-42'), 'not throttled';
end $$;
reset role;

-- Settings (second migration)
set role anon;
do $$
declare t text;
begin
  assert not public.host_set_setting('wrong', 'spotify_playlist', 'https://open.spotify.com/playlist/abc'), 'bad pin saved setting';
  begin update public.settings set value = 'x'; raise exception 'direct settings write allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select tinsel_private.set_host_pin('candy-cane-42');
delete from tinsel_private.host_failures;
set role anon;
do $$
declare t text;
begin
  assert public.host_set_setting('candy-cane-42', 'spotify_playlist', ' https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc&pt=def '), 'save playlist';
  select value into t from public.settings where key = 'spotify_playlist';
  assert t = 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc&pt=def', 'saved value ' || t;
  assert public.host_set_setting('candy-cane-42', 'spotify_playlist', 'https://spotify.link/AbC123'), 'short link';
  begin perform public.host_set_setting('candy-cane-42', 'spotify_playlist', 'https://evil.example/playlist'); raise exception 'non-Spotify link allowed';
  exception when invalid_parameter_value then null; end;
  begin perform public.host_set_setting('candy-cane-42', 'spotify_playlist', 'javascript:alert(1)'); raise exception 'script link allowed';
  exception when invalid_parameter_value then null; end;
  begin perform public.host_set_setting('candy-cane-42', 'other', 'x'); raise exception 'unknown key allowed';
  exception when invalid_parameter_value then null; end;
  assert public.host_set_setting('candy-cane-42', 'spotify_playlist', ''), 'clear';
  assert not exists (select 1 from public.settings), 'not cleared';
end $$;
reset role;

-- Recipes (third migration)
set role anon;
do $$
declare t text; n int; g text; r jsonb; i bigint;
begin
  select id into g from public.gigs where title = 'Fish';
  -- A guest's swap idea with a recipe keeps only the known fields, trimmed
  i := public.add_idea(g, 'Chimichurri', '🌿', 'Dee', jsonb_build_object(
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
  i := public.add_idea(g, 'Salsa verde', null, 'Paul', jsonb_build_object('url', 'https://example.com/sv',
    'ingredients', (select jsonb_agg('item ' || x) from generate_series(1, 80) x),
    'steps', (select jsonb_agg('step ' || x) from generate_series(1, 80) x)));
  select jsonb_array_length(recipe -> 'ingredients') || '/' || jsonb_array_length(recipe -> 'steps') into t from public.swap_ideas where id = i;
  assert t = '60/40', 'caps ' || t;
  -- Bad links are refused, no link means no recipe, old four-argument calls still work
  begin perform public.add_idea(g, 'Bad', null, 'Paul', '{"url":"javascript:alert(1)"}'); raise exception 'script link allowed';
  exception when invalid_parameter_value then null; end;
  i := public.add_idea(g, 'No link', null, 'Paul', '{"title":"x"}');
  assert (select recipe from public.swap_ideas where id = i) is null, 'recipe without link kept';
  perform public.add_idea(g, 'Plain idea', null, 'Paul');
  -- Nobody writes recipes directly
  begin update public.gigs set recipe = '{}' where id = g; raise exception 'direct recipe write allowed';
  exception when insufficient_privilege then null; end;
  -- Swapping in brings the recipe with it
  assert public.host_swap_in('candy-cane-42', (select id from public.swap_ideas where text = 'Chimichurri')), 'swap in';
  select title || '|' || (recipe ->> 'title') into t from public.gigs where id = g;
  assert t = 'Chimichurri|Chimichurri', 'swap recipe ' || coalesce(t, 'null');
  -- A save without a recipe key keeps it, null clears it, an object sets it
  assert public.host_save_gig('candy-cane-42', jsonb_build_object('id', g, 'blockId', 'mains', 'title', 'Chimichurri', 'position', 1)), 'save';
  assert (select recipe from public.gigs where id = g) is not null, 'recipe wiped by an older app';
  assert public.host_save_gig('candy-cane-42', jsonb_build_object('id', g, 'blockId', 'mains', 'title', 'Chimichurri', 'position', 1, 'recipe', null)), 'clear';
  assert (select recipe from public.gigs where id = g) is null, 'recipe not cleared';
  assert public.host_save_gig('candy-cane-42', jsonb_build_object('id', g, 'blockId', 'mains', 'title', 'Chimichurri', 'position', 1,
    'recipe', jsonb_build_object('url', 'https://example.com/c', 'ingredients', jsonb_build_array('Garlic')))), 'set';
  select recipe -> 'ingredients' ->> 0 into t from public.gigs where id = g; assert t = 'Garlic', 'recipe not set';
  assert not public.host_save_gig('wrong', jsonb_build_object('id', g, 'blockId', 'mains', 'title', 'X', 'recipe', null)), 'bad pin saved recipe';
end $$;
reset role;

-- Recipe searches: 30 a day, then no more
set role anon;
do $$
declare n int := 0;
begin
  for i in 1..35 loop
    if public.claim_recipe_search() then n := n + 1; end if;
  end loop;
  assert n = 30, 'daily search limit ' || n;
  begin perform count(*) from tinsel_private.recipe_search_days; raise exception 'search counts readable';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Instant swaps: off by default, then for owners, then for everyone
set role anon;
do $$
declare g text := 'oysters';
declare t text;
declare was text := (select coalesce(was_title, title) from public.gigs where id = 'oysters');
begin
  assert not public.swap_now(g, 'Prawns', '🦐', 'Paul'), 'swap allowed by default';
  assert public.swap_now(g, 'Prawns', '🦐', 'Paul', null, 'candy-cane-42'), 'host swap refused';
  select title || '|' || emoji into t from public.gigs where id = g; assert t = 'Prawns|🦐', 'host swap ' || t;
  assert not public.host_set_setting('wrong', 'swap_mode', 'everyone'), 'bad pin changed swap mode';
  begin perform public.host_set_setting('candy-cane-42', 'swap_mode', 'anyone'); raise exception 'odd swap mode allowed';
  exception when invalid_parameter_value then null; end;
  -- Owners: only whoever has the gig
  assert public.host_set_setting('candy-cane-42', 'swap_mode', 'owners'), 'set owners';
  assert public.host_set_taker('candy-cane-42', g, 'Lou'), 'set taker';
  assert not public.swap_now(g, 'Crab', null, 'Paul'), 'non-owner swapped';
  assert public.swap_now(g, 'Crab', null, 'lou'), 'owner refused';
  -- Everyone: anyone, and the recipe comes with it
  assert public.host_set_setting('candy-cane-42', 'swap_mode', 'everyone'), 'set everyone';
  perform public.add_idea(g, 'Old idea', null, 'Paul');
  assert public.swap_now(g, 'Roasted pumpkin', '🎃', 'Paul', jsonb_build_object('url', 'https://example.com/p', 'title', 'Roast pumpkin', 'ingredients', jsonb_build_array('1 pumpkin'))), 'everyone refused';
  select title || '|' || (recipe -> 'ingredients' ->> 0) || '|' || was_title into t from public.gigs where id = g;
  assert t = 'Roasted pumpkin|1 pumpkin|' || was, 'everyone swap ' || coalesce(t, 'null');
  assert not exists (select 1 from public.swap_ideas where gig_id = g), 'old ideas kept';
  begin perform public.swap_now(g, 'Bad', null, 'Paul', '{"url":"javascript:x"}'); raise exception 'bad recipe link allowed';
  exception when invalid_parameter_value then null; end;
  begin perform public.swap_now('nope', 'X', null, 'Paul'); raise exception 'missing gig allowed';
  exception when invalid_parameter_value then null; end;
  assert public.host_set_setting('candy-cane-42', 'swap_mode', ''), 'clear';
  assert not public.swap_now(g, 'Again', null, 'Paul'), 'cleared mode still open';
end $$;
reset role;

-- Deleting ideas: your own, or any as host
set role anon;
do $$
declare i bigint;
declare j bigint;
begin
  i := public.add_idea('oysters', 'Delete me', null, 'Dee');
  perform public.toggle_vote(i, 'Paul');
  assert not public.remove_idea(i, 'Paul'), 'someone else deleted it';
  assert not public.remove_idea(i, 'Paul', 'wrong'), 'wrong pin deleted it';
  assert public.remove_idea(i, ' dee '), 'suggester could not delete';
  assert not exists (select 1 from public.swap_ideas where id = i), 'idea still there';
  assert not exists (select 1 from public.swap_votes where idea_id = i), 'votes still there';
  assert public.remove_idea(i, 'Dee'), 'deleting twice should be fine';
  j := public.add_idea('oysters', 'Host deletes', null, 'Dee');
  assert public.remove_idea(j, 'Oonst', 'candy-cane-42'), 'host could not delete';
  assert not exists (select 1 from public.swap_ideas where id = j), 'host delete failed';
end $$;
reset role;

-- A swap fills the shopping list from the recipe's ingredients, in order
set role anon;
do $$
declare g text := 'oysters';
declare t text;
declare i bigint;
begin
  assert public.host_set_setting('candy-cane-42', 'swap_mode', 'everyone'), 'set everyone';
  assert public.swap_now(g, 'Roasted pumpkin', null, 'Paul', jsonb_build_object('url', 'https://example.com/p',
    'ingredients', jsonb_build_array('1 kg pumpkin', '  2 tbsp olive oil ', '', repeat('x', 250)))), 'swap';
  select string_agg(left(text, 20) || '@' || position, '|' order by position) into t from public.shopping_items where gig_id = g;
  assert t = '1 kg pumpkin@0|2 tbsp olive oil@1|xxxxxxxxxxxxxxxxxxxx@2', 'list from recipe ' || coalesce(t, 'null');
  assert (select max(char_length(text)) from public.shopping_items where gig_id = g) = 200, 'long ingredient trimmed to 200';
  -- No recipe: an empty list, as before
  assert public.swap_now(g, 'Prawns', null, 'Paul'), 'swap without recipe';
  assert not exists (select 1 from public.shopping_items where gig_id = g), 'old list kept';
  -- Host swap-in of an idea brings its ingredients too
  i := public.add_idea(g, 'Pavlova', null, 'Dee', jsonb_build_object('url', 'https://example.com/pav', 'ingredients', jsonb_build_array('4 egg whites', '1 cup sugar')));
  assert public.host_swap_in('candy-cane-42', i), 'swap in';
  select string_agg(text, '|' order by position) into t from public.shopping_items where gig_id = g;
  assert t = '4 egg whites|1 cup sugar', 'swap-in list ' || coalesce(t, 'null');
  assert public.host_set_setting('candy-cane-42', 'swap_mode', ''), 'clear';
end $$;
reset role;
