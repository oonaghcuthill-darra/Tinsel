# Tinsel

Pick a Chrissy gig, slide to lock it in. A mobile-first Christmas Day gig board for Oonst and the crew, shared by link.

- **Vite + React + TypeScript**, one page, routes `/gigs`, `/plan`, `/person` and `/host`.
- **Supabase** for data (Postgres) and live updates (Realtime).
- **Vercel** for hosting.

See `BRIEF.md` for the full brief and `reference/` for the prototype and seed data.

## Run it locally

```bash
npm install
npm run dev
```

With no Supabase keys it runs in **demo mode** on `reference/seed.json`. Changes stay in your browser (other tabs stay in sync), and the host PIN is `tinsel`.

To run against Supabase, copy `.env.example` to `.env.local` and fill in the two values.

## Set up Supabase (once)

1. Create a project at supabase.com. Pick the Sydney region.
2. Open **SQL Editor** and run each file in `supabase/migrations/` in date order: `20261211000000_tinsel.sql`, then `20261212000000_settings.sql`, then `20261213000000_recipes.sql`, then `20261214000000_recipe_search.sql`, then `20261215000000_instant_swap.sql`, then `20261216000000_remove_idea.sql`, then `20261217000000_swap_shopping.sql`, then `20261218000000_events.sql`, then `20261219000000_event_settings.sql`, then `20261220000000_setup.sql`, then `20261221000000_kit.sql`.
3. Paste in `supabase/seed.sql` and run it. This loads the gigs, time blocks and the crew.
4. Set your host PIN (8 characters or more), in the SQL Editor:
   ```sql
   select tinsel_private.set_host_pin('pick-a-long-pin');
   ```
   Run it again any time to change the PIN. This is the PIN for the home event (see below).
5. From **Project Settings > API** (or the **Connect** button), copy the project URL and the anon (or publishable) key. These are safe in the browser: every write is checked in the database.

To change the seed data later, edit `reference/seed.json`, run `npm run seed:sql`, then run the new `supabase/seed.sql`. It only adds what is missing and never overwrites edits made in the app.

That means seed changes never reach a live database on their own. When the live plan needs a bulk change, there's a one-off script for it in `supabase/updates/`, run once in the SQL Editor.

## Events

Every Christmas is its own event with its own gigs, crew, plan, playlist and host PIN. An event's link is `https://your-link/e/<code>`, and the code is the only key to it: there's no list of events, and one code never reaches another event's data.

- The first one, made by the events migration, is the **home event**. It holds everything that was there before. Find its code in the SQL Editor:
  ```sql
  select code from tinsel_private.events where is_home;
  ```
- To make a new, empty event (five time blocks, times TBC), and get its code:
  ```sql
  select tinsel_private.create_event('Jill’s Christmas', 'Jill', 'a-long-host-pin');
  ```
- To change an event's host PIN:
  ```sql
  select tinsel_private.set_event_pin('<code>', 'a-new-long-pin');
  ```

The repo is public, so an event's code never goes in it or in the app. The family's old address, `tinsel-chrissy.vercel.app`, is sent to the home event by `api/home.ts`, which reads the code from the `HOME_EVENT` setting in Vercel.

Each host sets their own event up in **Host tools**: their name (guests see it where it says who picks swaps and adds the playlist), the town for the Christmas Day forecast (no town, no forecast card), and whether there's a Secret Santa reminder, with its budget. The home event starts with Avoca Beach and the reminder on, budget TBC.

### Setup links

A setup link lets someone make their own Christmas without you doing it for them. Each link makes one event, once. Make one in the SQL Editor (the note is just for you):

```sql
select 'https://tinsel-chrissy.vercel.app/new?t=' || tinsel_private.new_setup_link('For Jill');
```

Send it to them. At `/new` they name their Christmas, add their name and a host PIN, and pick **Starter plan** (25 gigs across six courses, nobody suggested, all times TBC) or **Just the courses** (five courses, no gigs). They get two links back: one for guests and one, just for them, that opens Host tools unlocked. Opening a used link asks for the host PIN and gives the same two links again, so a lost link is never lost for good.

To see who's used theirs:

```sql
select l.note, l.created_at, l.used_at, e.name from tinsel_private.setup_links l left join tinsel_private.events e on e.id = l.event_id order by l.created_at desc;
```

Opened without a code, the live app asks for the host's link. Without a database it runs the demo, as before.

## Selling Tinsel through Kit

Someone buys Tinsel on Kit, and Kit emails them their own setup link. Tinsel never sends email itself.

1. Jill buys the Tinsel product in Kit. Kit's Product URL sends her to `/bought`, which thanks her and asks the server to check Kit.
2. `api/kit.ts` asks Kit for its paid Tinsel sales. It trusts nothing in the request, so a fake visit can't make anything. Each new sale gets one setup link (`tinsel_private.kit_sales`), however often it checks.
3. It saves the link on Jill's Kit subscriber record in the `tinsel_setup_link` custom field (made in Kit if it isn't there), then tags her **Tinsel link ready**. If she already had the tag from an earlier Christmas, it comes off first so the email goes again.
4. A Kit automation on that tag emails her the link.
5. Vercel also runs the check once a day, for anyone who never opened `/bought`. A sale that fails to send is tried again next time.

### Set it up (once)

1. Run `supabase/migrations/20261221000000_kit.sql` in the Supabase SQL Editor.
2. In Supabase, open **Project Settings > API Keys** and copy the secret key (or the older service_role key). In Vercel, add it as `SUPABASE_SERVICE_ROLE_KEY` for Production. Never put it in the repo or the app.
3. In Kit, make an API key (v4) under **Settings > Developer**. In Vercel, add it as `KIT_API_KEY` for Production.
4. In Kit, make the tag **Tinsel link ready**.
5. In Kit, make a visual automation: when the tag **Tinsel link ready** is added, send an email with the link, using `{{ subscriber.tinsel_setup_link }}`. Let people go through it more than once, for anyone who buys again.
6. In Kit, make the product: name **Tinsel**, price in AUD, Product URL `https://tinsel-chrissy.vercel.app/bought`.
7. Redeploy in Vercel so it picks up the new settings, then buy it once yourself (a 100% discount code is easiest) and check the email arrives.

Optional settings in Vercel: `KIT_PRODUCT` if the product isn't called Tinsel (its name or id), `KIT_TAG` for another tag name, and `SITE_URL` if setup links should point somewhere other than `https://tinsel-chrissy.vercel.app`.

If an email doesn't come, Vercel's logs for `api/kit` say why (they never include email addresses). A sale whose status Kit spells in a way Tinsel doesn't know is logged and skipped. To see the sales:

```sql
select purchase_id, created_at, delivered_at from tinsel_private.kit_sales order by created_at desc;
```

## Deploy to Vercel (once)

1. Push this repo to GitHub.
2. In Vercel, **Add New > Project**, import the repo. It detects Vite.
3. Under **Environment Variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, and `HOME_EVENT` (the home event's code, Production only, no `VITE_` in front so it never reaches the browser).
4. Deploy. Every push to `main` redeploys.

`vercel.json` sends every route to the app and adds `noindex` headers, so the link stays out of search engines.

## The Chrissy playlist

The Playlist tab uses a collaborative Spotify playlist, so there's no Spotify app or API key to set up.

1. In Spotify, make the playlist, tap the add-person icon (**Invite collaborators**) and copy the link.
2. In Tinsel host tools, paste it under **Spotify playlist** and save.

Guests get an **Add songs in Spotify** button and a player. Free and Premium accounts can both add songs. Paste the full `open.spotify.com` link to get the player; a `spotify.link` short link only gives the button. If the invite stops working, make a fresh one and save it again.

## Recipes

Food and drink gigs can carry a recipe. Paste a link from a recipe site when editing a gig (host) or suggesting a swap (anyone), and Tinsel reads the ingredients and method. Guests tap **📖 Recipe** on the card and it flips over to show them, with a link back to the site. Swapping an idea in brings its recipe with it.

`api/recipe.ts` does the reading. Vercel runs it as a serverless function, and `npm run dev` and `npm run preview` serve the same code locally. It reads the schema.org recipe data most recipe sites publish for search engines, and only ever fetches public web pages. If a site can't be read, you can still save just the link.

### Find a recipe from the name

Type a dish (say Chimichurri) and pause. Tinsel finds the recipe by itself and opens it, so you can read the ingredients before you send or swap. (The **Find a recipe** button does the same.) Claude searches the web for recipe pages, then the same reader parses them, so the ingredients and method always come from a real page, with a link back to it. If none of the pages can be read, Tinsel keeps the best link.

To switch it on:

1. Create an API key at console.anthropic.com. Set a monthly spend limit on its workspace while you're there.
2. In Vercel, add it under **Settings → Environment Variables** as `ANTHROPIC_API_KEY` (Production). No `VITE_` prefix: it must never reach the browser.
3. Run `supabase/migrations/20261214000000_recipe_search.sql` in the Supabase SQL Editor. Then also run `20261219000000_event_settings.sql`. Each event gets 20 searches a day, and all events together 300. The app sends its event code in a header, so only someone with an event's link can search.
4. Redeploy.

Each dish is only searched once: the answer is cached by Vercel for a month. Tinsel waits until typing pauses and needs four letters, so half-typed names are rarely searched. Opening an existing gig never searches its title. Without the key, the button explains that search isn't switched on and pasting a link still works.

## Swaps

Anyone can suggest a swap for a gig, and friends back ideas with a thumbs up. Whoever suggested an idea can delete it (tap ✕, then Delete?), and the host can delete any. In Host tools, **Swaps** sets who can also swap a gig straight away, recipe and all:

- **Only me:** the host swaps ideas in. This is the default.
- **Me and the gig's owner:** whoever has taken a gig can swap it.
- **Everyone:** anyone with the link can swap any gig.

A swap replaces the gig's title, emoji and recipe, and clears its ideas, the same as when the host swaps an idea in. Its shopping list is replaced with the recipe's ingredients, so whoever has the gig sees them on By person (no recipe leaves the list empty). Names aren't checked with logins, so "owner" means whoever picked that name.

## Analytics

Vercel Web Analytics counts visitors and page views (no cookies). Switch it on in Vercel under the project's **Analytics** tab, then the numbers show there. Addresses are sent without their query string, so the secret host link is never recorded, and with the event's code hidden (`/e/event/...`).

## Sharing

- **Guests:** send the event's link. They tap their name and they're in.
- **Host:** open the event's link with `/host` on the end and enter the PIN, or use the secret link `https://your-link/e/<code>?host=YOUR-PIN`. The PIN is checked, remembered on that phone, and removed from the address bar. Don't forward the secret link.

## How the rules are enforced

Guests can't be trusted with the tables, so they don't get them. The anon key can't read or write any table. One function, `event_snapshot(code)`, returns a single event's plan, and every change goes through a database function that takes the event's code and checks its inputs:

| Who | Can |
|---|---|
| Anyone with the link | Take an open gig (first come, first served, atomically), give back their own gig, tick shopping items, add and remove extras, post swap ideas, vote |
| Host (PIN) | Edit gigs, times, owners and crew, add or delete gigs, set or clear who has a gig, edit starter shopping lists, swap ideas in |

Each event's PIN is stored as a bcrypt hash in a schema the API can't see. After 20 wrong tries in 10 minutes, host unlocking pauses for that event only.

Live updates are a ping on the event's own Realtime channel (`tinsel:<code>`). The ping carries no data, just "something changed", and the phone then reloads its event.

There are no accounts, so names are on trust: anyone with the link could type someone else's name. That's fine for a family Christmas, and it's why the link should stay unlisted.

## Tests

```bash
npm run build            # type-check and build
./scripts/test-db.sh     # schema, security rules and host functions, against a local Postgres
npm run test:recipe      # the recipe reader
npm run test:kit         # selling through Kit, against a pretend Kit
```

`npm run test:recipe` checks the recipe reader: real-world recipe data shapes, and that it refuses private addresses. Run it as root to include the fetch checks, which use port 80 and `/etc/hosts`.

`test-db.sh` needs a local Postgres you can create databases in. It stubs the Supabase roles and runs every migration and the seed twice to prove they're re-runnable.
