# Tinsel

Mobile-first web app where friends take Christmas Day "gigs" with a slide to accept. Host: Oonst.

Read `BRIEF.md` first. Open `reference/prototype.html` on a phone-sized viewport before writing code. Import `reference/seed.json` for data, do not retype it.

## Working rules

- This is a standalone repo. Do not put it inside the mitti-insurance repo.
- Always work on a branch and keep PRs small. Follow the build plan in `BRIEF.md` section 8, one step per PR.
- Never force push, reset or discard changes without asking.
- If something in the brief is unclear or the stack choice is a surprise, ask before scaffolding.

## Copy and content

- Australian English. No em dashes anywhere, in code comments, UI text or docs.
- Say "gig", never "job". Subtitle says "Chrissy".
- The host is **Oonst**. Do not change it to Oonagh.
- Never invent data or numbers. Unknown values stay open or TBC.

## Quality bar

- Mobile first, tested at 390x664 and 360x640. Respect iOS safe areas, light and dark mode, and reduced motion.
- Slider, nav and swap sheet must work by touch, mouse and keyboard.
- Guests cannot edit gigs, owners or timings. Only the host can.
