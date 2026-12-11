# Tinsel: build brief

A mobile-first web app where friends take Christmas Day "gigs" (food, drinks, kids' food) with a slide to accept. Built for one host (Oonst) and a small crew, shared by link.

`reference/prototype.html` is the visual and behavioural source of truth. Open it on a phone-sized viewport and use it before writing any code. `reference/seed.json` is the seed data (27 gigs, 5 time blocks, crew, kids). Do not retype the data, import it.

## 1. Goals

- Guests open a link on their phone, say who they are, and take or confirm a gig.
- Everyone sees the same live plan. No refresh needed.
- The host can maintain the plan (edit gigs, timings, owners) without touching code.
- Feels fun and polished: festive, slide-to-accept, confetti, floating nav.

Not goals: accounts, passwords, payments, push notifications, a cost split, a games schedule.

## 2. Users

- **Host:** Oonst. Edits the plan, approves swaps.
- **Crew (adults):** Paul, Dee, Hayley, Oonst, Keelan. Use the app on iPhone, mostly in Safari or an in-app browser.
- **Kids:** Max, Ruby, Jessie, Toby, Rowan, Darra, Ruby. Not users. Named only in the Sausages gig detail. See open question 3 before publishing their names.

## 3. Screens and behaviour

The prototype implements all of this in memory. The build makes it shared and persistent.

### 3.1 Welcome
- Full-screen dialog: "Who's helping out?", name field, "Let's go".
- Offer the crew as tappable names as well as free text, so people don't mistype.
- Remember the name on the device. Skip the dialog on return visits, with a way to change name.
- Name matching is case-insensitive. A suggested owner can be one or several names ("Dee / Paul").
- On entry, open the Gigs page on the first untaken gig suggested for that person.

### 3.2 Gigs (default page)
- Header: "Tinsel" with a twinkling sparkle (CSS only, off under reduced motion), subtitle "Pick a Chrissy gig, slide to lock it in.", and a "Crew n/27" pill that opens a sheet listing every gig grouped by time block.
- Time tabs strip (Nibbles 2:00 PM, Starters 3:00 PM, Mains 4:00 PM, Dessert, Kids' table). Horizontally scrollable, active tab filled green, auto-centres the active tab. Tapping jumps to the first gig of that block.
- Horizontal swipe carousel of gig cards with scroll snap. Counter "n of 27" under it.
- Card: gold time badge ("2:00 PM · Nibbles", or "Dessert · time TBC"), group label in caps, large emoji, title, one-line detail, chip ("Suggested: Dee", "Picked for you" when it matches the person, or "Up for grabs"), and a "Suggest a swap" link inside the card.
- Taken cards show a rotated stamp ("Locked in: Dee" or "You're on it") and a muted emoji.
- Bottom dock, one of three states:
  - Open gig: the slider. Thumb shows the gig's emoji. Drag to 88% to accept. Spring back otherwise. Enter or Space on the thumb also accepts (accessibility). Confetti burst (🎄 ✨ 🎁 ❄️ ⭐ 🍬) unless reduced motion.
  - Taken by you: "You're on it. Merry Christmas! 🎅" and an Undo link.
  - Taken by someone else: "Taken by Jo ✓".
- Slider must not fight the carousel's horizontal scroll (`touch-action: none` on the thumb only).

### 3.3 Plan
- Timed list grouped by block. Three columns: time (first row of each block only, "TBC" if none), the gig in the middle (type label Food / Drinks / Dessert / Kids above the emoji and title), and the name on the right.
- Name states: "✓ Name" locked in, italic grey for a suggestion, red "Open" for nobody.
- Under a gig: "was X" if swapped, and the top swap idea ("💡 🍹 Bloody Marys and 2 more").
- Tapping a row opens the swap sheet. Summary line at the top: "n of 27 locked in".

### 3.4 By person
- One line of name pills that scrolls sideways, selected pill filled green. The list is the crew plus any guest names that have taken a gig. Preserve scroll position when tapping a name.
- "Name is on:" lists their gigs with time and block, and "Confirmed" or "Suggested". If a gig is taken, it belongs to the taker only, not the suggested people.
- **Shopping list** below it, built from the gigs: a group per gig with ticked-off items (tick state is shared per gig), plus "Your extras" with an Add field. A swapped gig starts empty ("Swapped gig, so add your own items below."). Adding an item must not scroll the page to the top.

### 3.5 Swap sheet
- Bottom sheet. Existing ideas listed with the author, 👍 count (toggle per person) and "Swap it in".
- New idea: optional emoji (one grapheme, quick-pick row plus the keyboard emoji field) and a text of up to 40 characters.
- "Swap it in" replaces the gig title, takes the idea's emoji if given, keeps the original title as "was", and clears the ideas. **In the live app this is host-only.** Guests can suggest and vote only.

### 3.6 Shell and navigation
- Floating pill nav at the bottom: Gigs (gift), Plan (calendar), By person (person), line icons. Active tab gets a soft red tint with a red icon. Pill is inset 14px from the sides and sits about 14px above the screen edge on iPhone: `margin-bottom: max(6px, calc(env(safe-area-inset-bottom) - 20px))`.
- Routing by hash or real routes: `/gigs`, `/plan`, `/person`. (The prototype used `#jobs`; rename.)
- Cards must grow to fit their content and never clip the swap link. If a card is taller than the viewport, the card area scrolls vertically.
- Respect `prefers-reduced-motion`, `prefers-color-scheme` (light and dark tokens below), and iOS safe areas. Declare `viewport-fit=cover`.

## 4. Data model (Postgres)

```
blocks        id, name, starts_at (text, nullable), position
gigs          id (slug), block_id, group_label, emoji, title, detail, position,
              suggested text[], taken_by text null, taken_at timestamptz null,
              was_title text null
shopping_items id, gig_id, text, position, done bool default false
extras        id, person text, text, done bool default false
swap_ideas    id, gig_id, text, emoji text null, by text, created_at
swap_votes    idea_id, voter text, primary key (idea_id, voter)
people        name, kind ('crew' | 'kid')
```

Rules:
- **Claiming is first come, first served**, atomically: `update gigs set taken_by = $name, taken_at = now() where id = $id and taken_by is null`. If zero rows update, show "Just taken by X" and refresh.
- Only the taker (or host) can undo.
- Ticks and extras are plain updates. Everything syncs live (Realtime or SSE).

## 5. Backend and sharing (the key decision)

Prototype state lives in memory. The Claude artefact version can't take writes from people without Claude accounts, so this needs a real backend.

Recommended, unless Oonst prefers otherwise:
- **Vite + React + TypeScript**, single page, mobile first.
- **Supabase** (Postgres + Realtime) for data. The Supabase table editor doubles as the host's way to maintain the plan, which covers "so I can maintain the info" before an admin screen exists.
- **Vercel** or Cloudflare Pages for hosting.
- No logins. Guests pick a name. The host gets admin by a secret link or PIN held in an env var, which unlocks swap approval and gig editing.
- Row level security: guests can claim/unclaim, tick, add extras, post ideas and vote. Only the host role can edit gigs, blocks, owners and swap titles.
- Unlisted link, `noindex`, no analytics that identify people.

If the stack is a surprise to the host, confirm it with her before scaffolding.

## 6. Design tokens

| Token | Light | Dark |
|---|---|---|
| bg | #f7f0e1 | #0f2a1f |
| ink | #1d3a2c | #f6ead0 |
| card | #fffaf0 | #173b2b |
| accent (red) | #c2283a | #d63a4e |
| gold | #d9a441 | #e9c46a |
| green | #1f5c43 | #2f7d5c |
| muted | #5c6b61 | #a9bfae |
| line | #e3d6b8 | #2f5a45 |

- Font: Baloo 2 (500, 700, 800) with a system fallback stack. Self-host it in the real build.
- Shapes: cards 28px radius with an inset dashed gold border; pills fully rounded; slider track 64px high with a 56px thumb.
- Selected filter pill: filled green with light text. Active nav tab: red tint, red icon.
- Everything else (spacing, shadows, sizes) is in `reference/prototype.html`. Match it, then improve.

## 7. Copy rules

- Australian English. No em dashes anywhere.
- Say "gig", never "job". Say "Chrissy" in the subtitle.
- Host name in the product is **Oonst**, not Oonagh.
- Playful but short. One-liners per gig are in `seed.json`.
- Don't invent facts or numbers. The Riesling line (Rieslingfreak No.5 Off-Dry Riesling 2024, Clare Valley, 6 bottles, $143) comes from the host's sheet.

## 8. Build plan (small PRs, each on its own branch)

1. Scaffold the app, tokens, fonts, shell with floating nav and routing, loading `seed.json` statically.
2. Port the Gigs page: tabs, carousel, card, slider, confetti, name dialog.
3. Port Plan and By person (without shopping), reading seed data.
4. Supabase schema, seed script from `seed.json`, RLS, live reads.
5. Atomic claim and undo, with the "just taken" case.
6. Swap ideas, votes, emoji, and host-only "Swap it in".
7. Shopping list: shared ticks and per-person extras.
8. Host admin (PIN or secret link) for editing gigs, blocks and owners.
9. Polish: dark mode, reduced motion, safe areas on iPhone Safari and the Claude in-app browser, empty and error states, deploy.

## 9. Acceptance criteria

- Two phones on the same link: a gig taken on one shows as taken on the other within about a second.
- Two people sliding on the same gig at once: exactly one wins, the other is told.
- A gig with a long description never pushes "Suggest a swap" outside its card at 390x664 and 360x640 viewports.
- Nav pill clears the iPhone home indicator and does not float high above the edge.
- Slider works by touch, mouse and keyboard.
- Lighthouse accessibility 95 or higher. Tap targets 44px or larger. Text contrast passes in light and dark.
- A guest cannot change gig titles, owners or timings.

## 10. Open questions for Oonst

1. **Dessert and Kids' table times** are blank, so they show "TBC". What time does each start?
2. **Tomahawk owner:** the prototype keeps Dee / Paul from the old pork gig. Confirm.
3. **Kids' names:** they appear in the Sausages gig text. With a shareable link, do you want them public, or removed from the page?
4. **Ruby appears twice** in the kids list. Two kids, or a typo?
5. **Shopping lists:** the starter lists are placeholders. Your sheet has a Shopping lists tab that was not available when this was built. Replace the items in `seed.json` with the real ones.
6. **Hayley's load:** she has Oysters, Prawns, two salads, carrots, nuts and choccies. Rebalance?
7. **Games:** the sheet has none. Add gigs and times if wanted.
8. **Oonagh as an alias:** should typing "Oonagh" match Oonst?
