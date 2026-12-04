# dlists — requirements for a grill session

A shared grocery list for a household of two, replacing Apple Reminders after its shared list repeatedly failed to sync between our iPhones. Please challenge every requirement, assumption and open question below: look for gaps, contradictions, edge cases, things that are over-built for two users, and anything in a release that really belongs in a later one.

Full design doc: [design.md](design.md)

## Context

- **Users:** me and my wife, one household. Both of us use the web app from release 1.0; from release 2.0 she can also add items through a Telegram bot.
- **Main pain:** items silently lost between devices. Reliability matters more than anything else.
- **Store:** mostly EDEKA in Bavaria, Germany; sometimes Aldi, Lidl, dm.
- **Languages:** items are entered in Russian, German or English, often mixed.

## Fixed decisions (challenge them, but they are the current plan)

- D1. The server holds the only copy of the list. Clients keep no state of their own; no offline-first sync.
- D2. Clients: a web app (React) first, usable on a phone. A Telegram bot from release 2.0. A Telegram Mini App later, maybe.
- D3. Stack copied from my existing app dtasks: Python 3.15, Litestar, SQLAlchemy 2 async, SQLite (WAL), Alembic; React 19, TypeScript, TanStack Router + Query, Tailwind 4, Vite.
- D4. One Docker container (API + web app, later the bot) on an Oracle Cloud ARM VM, behind a shared Caddy proxy (dinfra). CI/CD through GitHub Actions, as in dtasks. Domain: dlists.dev.
- D5. Dev runs on a home server (`ssh dev`); prod on the OCI VM.
- D6. AI is optional and comes last (release 3.0). With no AI keys configured, the app must work as a complete ordinary shared list. Every AI feature has a rule-based fallback or is hidden.
- D7. AI can be switched off without a redeploy: two switches in the household settings, Voice (speech-to-text) and Smart features (AI parsing, AI sections, AI translation, receipts, seasonal ideas). A feature is on only when its key is configured and its switch is on; without a key the switch is greyed out as "not configured". Switching off only stops new AI calls; what AI already produced is kept.
- D8. Releases ship in order. Each one goes to prod on dlists.dev and is used for real shopping before the next one starts.

## Release 1.0 — web app, no AI

Simple and easy: shared lists in the browser, all infrastructure in place. No Telegram, no voice, no AI code at all; the only pictures are product photos we take ourselves (R13b). Mobile first: the screens are specified in [ui.md](ui.md).

### Infrastructure
- R1. Git repo `dlists` on GitHub, started from the dtasks skeleton (public, see Q1).
- R2. Local and dev setup as in dtasks: `make install / start / test / db-upgrade`; dev runs on the home server with its own database and an invite code for testing.
- R3. CI on every push and pull request: backend lint and tests, frontend lint, type check and tests, Alembic single-head check, end-to-end tests.
- R4. CD on push to `main`: build the ARM64 image, push it to GHCR, deploy to the OCI VM over SSH with `docker compose pull && up`. Alembic migrations run when the container starts.
- R5. Domain: dlists.dev points to the OCI VM; a site block in the dinfra Caddyfile serves it over HTTPS (required for `.dev`) with automatic certificates. The container joins the external `web` network under the alias `dlists-app` and publishes no ports.
- R6. Data: SQLite on the `dlists-data` volume; nightly backup of the file, as in dtasks.
- R7. Secrets in `.env` on the server and in GitHub secrets; nothing secret in the repo.
- R8. A health endpoint for deploy checks; container logs are enough for monitoring.

### Accounts and languages
- R9. Email/password login with an invite code, reused from dtasks. Two users in one household.
- R10. Interface language: each user picks Russian, German or English for the web app.
- R11. Item language: separately, each user picks the language item names are shown in (молоко / Milch / milk) everywhere in the app. It does not depend on the interface language. Example: my wife sees items in German to learn the words; I see the same list in English or Russian. The list never mixes languages. Units follow the item language too: quantities are stored as a number plus a unit code (pcs, kg, g, l) and shown as шт / Stk. / pcs, кг / kg, г / g, л / l.
- R12. A product has one display name per language; sections too. Typing in any language finds the product, because matching goes through all names and aliases. A missing name falls back to the language the product was first added in (she adds «Milch», I see "Milch" until there is an English name). Names are edited by hand; the catalog has a "Missing names" filter.

### Catalog, sections and store order
- R13. Every name for a product maps to one product (aliases).
- R13a. A product added by mistake (a typo, a test entry) can be deleted from its page in Settings → Product catalog. It leaves the catalog, the suggestions and the open lists; it is hidden, not erased, so past trips keep it. Its names become free: typing one later creates a new product.
- R13b. A product can have one photo, for when the name is not enough (which soap, which butter). It is taken or picked on the product page, shrunk on the phone before upload, and can be replaced or removed. On the Shopping screen, a row whose product has a photo shows a small camera icon; tapping it opens the photo full screen. Replaced and removed photos are kept, not erased. Photos are backed up nightly with the database.
- R14. I define sections (vegetables and fruit, nuts, dairy and eggs, bread, tea/coffee/cocoa, other…) and their walking order per store.
- R15. Section for a new product: its own saved section → my keyword rules → "Other". The answer is saved.
- R16. Moving an item to another section overwrites the product's section for good.

### The list
The flow in one line: add items to the list over the days → check them off in the store → the checked items become a trip.

- R17. Shared lists that we create and name ourselves, for example «Продукты» for EDEKA, Lidl and dm, and «Онлайн» for Amazon and other online shops. The first list exists from the start. The List and Shopping views show one list at a time, picked with chips at the top; each phone remembers the last one it showed. Each list remembers the store it was last shopped in. A list can be renamed and archived, never deleted; only an empty list can be archived, and the last list cannot. Within a list, all items are equal: no priorities, no "later" group, no dates, no reminders. Things we need eventually (soap, olive oil) stay on the list until someone buys them.
- R18. Adding: autocomplete over our own catalog, instant (searched on the device). Handles typos, Russian word forms and the wrong keyboard layout (`vjkjrj` → «молоко»). Ranked by how often and how recently we bought it. Unknown text creates a new product.
- R19. One open item per product per list: adding a product already on that list updates its quantity or note.
- R19a. An item can carry a short note ("black, size M") and a web link (an Amazon offer). The row shows the note under the name and a link icon that opens the page; the long URL is never shown. Links always arrive by paste: a link icon inside the add box (or pasting into the box) attaches the link; the name is never filled in, she types it before or after pasting. Tapping a row edits its name (in the viewer's item language), quantity, note, link and (when there is more than one list) which list it belongs to.
- R20. An item can be removed by hand; it is kept in history, not deleted.
- R21. Changes by one of us show up for the other within about 5 seconds (polling, plus refresh on focus).
- R22. Works well on a phone and can be added to the home screen (web manifest only, no offline mode).

### Shopping and trips
- R23. Shopping view: pick a store (preselected: the one this list was last shopped in, else the default store); items grouped by section in that store's order.
- R24. Tap to check an item off; tap again to undo. Checked items stay visible (struck through) until the trip closes.
- R25. An optional Start shopping button opens a trip, and its time is the trip's start. Without it, the trip starts at its first check-off. Check-offs by both of us join the same open trip.
- R26. A trip closes when someone taps Finish shopping, or automatically when nothing has been checked off for a set time (household setting, 1–3 hours, default 2). Idle time counts from the last check-off, or from Start shopping while nothing is checked; a trip that closes empty is discarded.
- R27. When a trip closes, every checked item leaves the list and becomes a planned purchase in that trip. Unchecked items stay on the list.
- R28. A Trips page lists past trips with their items, date and time in the store.
- R29. Every item keeps its timeline: who added it and when, who checked it off and when, which trip it belongs to. Never overwritten; nothing hard-deleted. This is recorded from day one so later analysis has real history.

## Release 1.1 — history and prices, still web only, no AI

- R30. Optional price entry at check-off, prefilled with the last price, plus pack size for price per kg/litre/piece. Price history chart per product, by store.
- R31. "Usually bought" over the last 1, 2 or 6 months, one tap to add.
- R32. "Due now": products whose usual gap between purchases has passed.
- R33. Items bought without a plan can be added to a trip by hand (unplanned purchases); trips show a total when prices are known.
- R34. Bag weight: I walk to the store, so the list and the shopping view show the estimated total weight ("Bag ≈ 7.2 kg"). Items in kg or g count as written; litres count as about 1 kg per litre; items in pieces (or with no quantity) use the product's weight per piece, typed once on the product page. Items with no known weight are counted separately ("+ 2 without weight"), never silently left out.
- R35. A household carry limit (for example 10 kg). Above it the total turns orange, so I know to bring a second bag or split the trip.
- R36. Paste a free-form list into the web app («молоко, 2 кг яблок и хлеб»); rules split it into items with quantities (commas, new lines, «и»/und/and, quantity patterns), shown as a preview before adding.

## Release 2.0 — Telegram bot, text only, no AI

- R37. A Telegram account is linked once via a one-time link from the web app. The bot ignores unknown chats.
- R38. Any text message is parsed with the same rules as R36 and added to the list. Every add is confirmed with a reply listing what was added and where, with an Undo button. If parsing fails, nothing is added and the bot sends the text back.
- R39. Commands: `/list` (the list by section), `/undo`, `/usual` (usually bought, with Add buttons), `/lang` (interface and item language), `/help`.
- R40. Bot replies use the user's interface language; item names use their item language.
- R41. Prod uses a webhook; dev uses a separate dev bot with long polling.

## Release 3.0 — AI

- R42. The two switches from D7 in the household settings; `GET /api/config` tells the web app and bot what is on.
- R43. Voice notes in Telegram: speech-to-text, then parsing. Only when Voice is on; otherwise the bot says voice is off.
- R44. AI parsing of text and transcripts in any of the three languages, falling back to the rules.
- R45. AI picks a section when the keyword rules find none; the answer is saved, so the same product never needs AI twice.
- R46. AI suggests a typical weight per piece for a new product (an apple ≈ 180 g), marked as an estimate until I or a receipt confirm it.
- R47. AI translation: missing product names are filled in when a product is created, plus a "Translate with AI" button per product and for all missing ones at once.

## Release 3.1 — receipts and seasonal ideas (AI)

- R48. At home, a receipt photo (via bot or web) is attached to the trip whose time matches the receipt (by default the latest one); we can pick another trip. If no trip matches, the receipt creates one.
- R49. AI reads each line and the total; lines are matched to products via aliases, then to the trip's purchases.
- R50. Outcomes:
  - on the receipt and in the trip → planned purchase, confirmed, with its price;
  - on the receipt, not in the trip, but still on the list (bought but forgot to check off) → removed from the list, added to the trip as a planned purchase;
  - on the receipt and nowhere else → added to the trip as an unplanned purchase;
  - in the trip but not on the receipt → stays unconfirmed and is flagged;
  - deposit, bags, discounts → kept as receipt lines, not purchases.
- R51. Unmatched lines are linked by hand once; the link is saved as an alias for next time.
- R52. Receipts teach weights: weighed lines give the exact weight ("Äpfel 0,824 kg"), and pack sizes in names give it for packaged goods (`NUDELN 500G`, `H-MILCH 1L`). When the trip had "Яблоки 4 шт" and the receipt says 0.824 kg, the weight per piece is updated (≈ 206 g), as a running average over trips.
- R53. Seasonal ideas for our region and month.

## Later

- R54. Analysis: trips per week, month and year; spending by month, section and store; planned versus unplanned; time from adding to buying; items never bought; price changes and which store is cheaper.
- R55. Telegram Mini App; offline read-only copy of the list in the PWA.

## Non-functional requirements

- N1. No item is ever lost: one server-side copy, every add confirmed. (1.0)
- N2. The other person sees a change within about 5 seconds. (1.0)
- N3. Backups of the SQLite file; a restore has been tried once. (1.0)
- N4. Tests pass with no AI keys set. (all releases)
- N5. Every AI call times out after 8 seconds and falls back to rules. (3.0)
- N6. A five-item voice note lands on the list in under 10 seconds. (3.0)
- N7. Running cost: the existing VM; from 3.0 roughly $1–3 per month of API calls.

## Non-goals

Native iOS app, offline editing, public signup or more than one household, barcode scanning, public price data, meal planning.

## Open questions

- Q1. ~~Public or private repo?~~ **Decided: public** (2026-12-01). CD uses the free `ubuntu-24.04-arm` runner, as in dtasks. (1.0)
- Q2. How do we seed the catalog (from the current Reminders list?) and the EDEKA section order? (1.0)
- Q3. What happens if we shop in two stores in one outing: one trip or two? (1.0)
- Q4. Is SQLite enough once the bot and background jobs write too? (1.0, revisit in 2.0)
- Q5. Should the bot tell me when she adds items, or stay quiet? (2.0)
- Q6. Which speech-to-text provider and which AI model? (3.0)
- Q7. Can EDEKA digital receipts be parsed without AI? (3.1)
