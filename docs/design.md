# Shared grocery list — design doc

The source of truth for the design. Requirements by release are in [requirements.md](requirements.md); where they disagree, the requirements win and this file gets fixed.

## Overview

We build dlists (dlists.dev), a shared grocery list where the server holds the only copy of the list. We both use a web app that sorts the list in EDEKA aisle order; from release 2.0 my wife can also add items by text (and from 3.0 by voice) in Telegram. It reuses the dtasks stack and runs on the same OCI VM.

**Why.** The shared Apple Reminders list failed to sync between our iPhones more than once. Each device keeps its own copy, and when iCloud fails to reconcile them, items silently go missing.

**Users and how they use it**

| Who | Main channel | Typical actions |
| --- | --- | --- |
| Wife | Web app on her phone; Telegram bot from 2.0 | Adds items; from 2.0 sends short texts (from 3.0 voice notes) and gets a confirmation of what was added |
| Me | Web app (browser, later home-screen PWA) | Adds with autocomplete, shops in aisle order, checks items off, enters prices, edits sections |

**Goals**

- **Nothing gets lost.** One list on the server; every add is confirmed back to whoever sent it.
- **Adding takes seconds.** Voice or free text in Russian, German or English; autocomplete from our own history.
- **The list follows the store.** Configurable sections, ordered per store.
- **Works without AI.** AI is optional. With no AI keys configured, the app is a complete, ordinary shared list; AI only makes input and sorting smarter, and a missing key or an outage never blocks anything.
- **Learns from history.** Purchase frequency, "due" items, price history, and receipt-confirmed purchases for spending analysis later.

**Non-goals for v1:** a native iOS app, offline-first editing, public signup or more than one household, barcode scanning, public price data, meal planning.

**Success:** no lost items over two months of daily use, and a five-item voice note lands on the list in under 10 seconds.

## Architecture and deployment

One Docker container on the existing OCI VM runs the API, the web app and the Telegram bot. Caddy from dinfra handles HTTPS. Speech-to-text and the AI model are outside API calls, and the app keeps working when they are down.

```mermaid
flowchart LR
  subgraph clients["Clients"]
    web["Web app<br/>(browser, home screen)"]
    tg["Telegram<br/>(from 2.0)"]
  end
  subgraph vm["OCI A1 VM"]
    caddy["dinfra Caddy<br/>dlists.dev, HTTPS"]
    subgraph app["dlists container"]
      api["Litestar API<br/>+ static web app"]
      bot["aiogram bot<br/>(from 2.0)"]
      db[("SQLite<br/>dlists-data volume")]
    end
  end
  stt["Speech-to-text API<br/>(optional, 3.0)"]
  llm["AI model API<br/>(optional, 3.0)"]
  web -->|HTTPS| caddy
  tg -->|webhook| caddy
  caddy --> api
  caddy --> bot
  bot --> api
  api --> db
  api -.-> stt
  api -.-> llm
```

Both clients reach the same container through Caddy; the two AI services sit outside it and can be left unconfigured.

**Components**

| Part | Choice | Notes |
| --- | --- | --- |
| Backend | Python 3.15, Litestar, SQLAlchemy 2 (async), SQLite in WAL mode, Alembic | Same as dtasks; start from a copy of its skeleton (auth, Makefile, CI/CD) |
| Web app | React 19, TypeScript, TanStack Router + Query, Tailwind 4, Vite | Served by the backend as static files; home-screen PWA later |
| Telegram bot | aiogram 3, inside the backend process | Prod: webhook at `/api/telegram/webhook`, checked with Telegram's secret-token header. Dev: long polling |
| Speech-to-text | Hosted API (Whisper-type model) | Behind a `Transcriber` interface so the provider can change |
| AI model | A small, fast model (for example Claude Haiku) with JSON output | Behind an `Assistant` interface; off when no API key is set |
| Background work | asyncio tasks in the same process | The webhook answers Telegram at once; transcription and parsing run after |

**Environments**

|  | Dev: home server (`ssh dev`) | Prod: OCI A1 VM |
| --- | --- | --- |
| How it runs | `make start`, as in dtasks | `docker compose` in `~/dlists`, image from GHCR |
| HTTPS | Not needed | dinfra Caddy, a site block for dlists.dev, container alias `dlists-app` |
| Telegram | Separate dev bot, long polling (no public URL needed) | Prod bot, webhook |
| Database | Local SQLite file | SQLite in the `dlists-data` volume, backed up like dtasks |
| Deploy | n/a | Merge to `main`, then CI and the same CD workflow as dtasks (ARM64 build, SSH deploy) |

**Live updates.** The web app re-fetches the open list every 5 seconds and whenever the tab regains focus. That is enough for two people; server push (SSE) can come later.

**App updates.** The app is used from the iPhone Home Screen, which has no reload button and resumes the page from memory. The backend sends `Cache-Control: no-cache` for `index.html` and every non-API path, and `immutable` for the content-hashed `/assets/*` (a missing asset is a 404, never the app shell). Each time the app returns to the foreground it fetches `/` and compares the bundle name with its own; after a deploy it reloads itself, unless the add box holds text or a link, an item editor is open, or a field has focus. No service worker.

**Product photos (R13b).** The phone draws the picked photo on a canvas at most 1600 px on the long side and uploads it as JPEG (~200–400 KB; this also turns HEIC into JPEG and applies the EXIF rotation). The server checks the first bytes (JPEG, PNG or WebP) and the size (5 MB), and writes the file to `/data/photos` in the `dlists-data` volume, named by its SHA-256. Photos are files, not rows in SQLite, so the nightly database snapshots stay small; the backup job mirrors the folder offsite on its own. Files are served only to a signed-in member of the household, with `Cache-Control: private, immutable`.

**Accounts.** Reuse dtasks auth (email and password, invite code, sessions). My wife links Telegram once: the web app shows a one-time link `t.me/<bot>?start=<code>`, and the bot then stores her Telegram user id. The bot ignores every chat it does not know.

**Secrets in `.env`:** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `STT_API_KEY`, `LLM_API_KEY`, plus the dtasks ones. **Running cost:** the VM already exists; API calls are roughly $1–3 per month for two people.

## Data model

The product catalog is the core: every way of naming a thing («молоко», "milk", "Milch", `H-MILCH 3,5% 1L`) points to one product, and that product carries its section, purchase history and prices. The list, autocomplete, sorting, predictions and price tracking all read from it.

| Entity | Key fields | Purpose |
| --- | --- | --- |
| `household` | id, name, trip_idle_hours (1–3, default 2), carry_limit_kg (nullable), ai_voice_on, ai_smart_on | The shared space; exactly one in v1 |
| `user` | dtasks auth fields, household_id, telegram_user_id (nullable), ui_language, item_language (ru/de/en each) | A member; the Telegram id lets the bot recognise my wife |
| `store` | id, name, is_default | EDEKA, Aldi, Lidl… |
| `section` | id, name_ru, name_de, name_en | Shared across stores: «Овощи и фрукты», «Орехи», «Молочка и яйца», «Хлеб», «Чай, кофе, какао», «Другое»… |
| `store_section` | store_id, section_id, position | The walking order of sections in one store |
| `product` | id, name_ru, name_de, name_en (at least one), first_language, section_id (nullable), default_unit, photo (nullable: the current photo file), piece_weight_g (nullable), weight_source (user/ai/receipt), weight_samples, deleted_at (nullable) | One real-world product, with a display name in each language. Deleted by hand = `deleted_at` set: hidden, never erased (R13a) |
| `product_photo` | product_id, file (SHA-256 name), content_type, size_bytes, uploaded_by, uploaded_at, removed_by, removed_at | Every photo ever set for a product (R13b); `product.photo` names the current one. Files live in `/data/photos` and are never deleted |
| `product_alias` | product_id, text, normalized, language (ru/de/en/receipt), source (user/ai/receipt) | Every other name for it; unique on `normalized` within the household |
| `section_rule` | pattern (for example `молок*`, `kefir`), section_id, priority | Hand-written rules used when a product has no section yet |
| `shopping_list` | id, name, position, store_id (nullable: the store it was last shopped in), archived_at (nullable) | A named list (groceries, online…). Archived, never deleted |
| `list_item` | list_id, product_id, quantity, unit, note, url (http/https only), status (open/checked/bought/removed), added_by, added_via, added_at, checked_at, checked_by, trip_id, input_id | An entry on the list; its timestamps are kept for history |
| `shopping_trip` | store_id, started_at, started_via (button/check-off), last_check_off_at, finished_at, closed_by (user/auto), receipt_id | One visit to one store; groups the check-offs a receipt is matched against |
| `purchase` | product_id, store_id, trip_id, list_item_id, receipt_line_id, purchased_at, quantity, unit, price_eur, unit_price_eur, planned, status (unconfirmed/confirmed) | One bought item: from a check-off, a receipt line, or by hand |
| `receipt` | store_id, trip_id, purchased_at, total_eur, image path, raw text, parse result (JSON), status (parsed/reviewed) | One scanned receipt |
| `receipt_line` | receipt_id, text, quantity, price_eur, product_id (nullable), kind (product/deposit/bag/discount) | One line of a receipt, as printed |
| `input` | user_id, kind (text/voice/receipt), raw text or transcript, Telegram file id, parse result (JSON), status, created_at | Every message the bot received, for debugging and Undo |

**Rules**

- **One open item per product per list.** Adding a product that is already on that list updates its quantity or note instead of adding a second line.
- **Names and languages.** Each user has two settings: the interface language and the item language (ru/de/en). Items are always shown by the product's name in the viewer's item language, so the list never mixes молоко and Milch, and the interface can be German while items stay Russian. Each user picks their own: my wife can see items in German to learn the words while I see the same list in English or Russian. Units follow the item language too: a quantity is stored as a number plus a unit code (pcs, kg, g, l) and shown as шт / Stk. / pcs, кг / kg, г / g, л / l. Input in any language still matches through all names and aliases. A missing name falls back to the language the product was first added in; with Smart features on, AI fills in the missing names once when a product is created. Every name can be edited by hand. The catalog has a "Missing names" filter to fill gaps by hand, and a "Translate with AI" button per product and for all missing ones at once (only when Smart features are on).
- **Normalization** for matching: lower case, ё → е, trimmed, extra spaces removed. Typos and word forms are handled by the matcher, not by stored aliases.
- **Lists.** Every item is on exactly one named list (`shopping_list`). Lists share the catalog, sections and stores; only the items differ. A trip belongs to a store, not to a list, so checking off items from two lists in one store joins one trip. Checking off on a list makes that store the list's remembered store. Until 2.0 decides otherwise, anything that adds without a list (the bot) uses the first list.
- **Nothing is hard-deleted.** Removed items keep status `removed`, so Undo and history keep working.
- **Every item keeps its timeline:** who added it and when, who checked it off and when, and the receipt line that confirms it. These timestamps are never overwritten.
- **Check-off creates a `purchase`;** un-checking within 10 minutes deletes it again. Predictions and analysis read only `purchase`.
- **A shopping trip** starts when someone taps Start shopping (optional) or, if nobody does, at the first check-off in a store; check-offs by either of us join the open trip. It closes when someone taps Finish shopping, or automatically once no item has been checked off for a set time (a household setting, 1 to 3 hours, default 2). A later check-off starts a new trip, so trip counts stay correct even if nobody taps the buttons. Idle time counts from the last check-off, or from Start shopping while nothing is checked; a trip that closes empty is discarded.
- **Purchase status:** *confirmed* when matched to a receipt line, *unconfirmed* when checked off with no matching line. A purchase is planned when it came from the list; a receipt line we never put on the list becomes a purchase with `planned = false`.
- **Prices are optional** and live on `purchase`; a receipt fills them in. `unit_price_eur` is per kg, per litre or per piece, so different pack sizes compare.
- **Bag weight** (from 1.1) is computed, never stored: kg and g count as written, a litre counts as 1 kg, pieces (or no quantity, meaning one piece) use `piece_weight_g`. Items without a known weight are counted separately, never dropped. Above the household's `carry_limit_kg` the total turns orange. `weight_source` says where the weight came from: typed by us, estimated by AI (3.0, shown as an estimate), or learned from receipts (3.1). A receipt line with a weight (`Äpfel 0,824 kg`) or a pack size in its name (`NUDELN 500G`), matched to a trip item counted in pieces, updates `piece_weight_g` as a running average over `weight_samples`; a value we typed by hand is never overwritten.

## Feature flows

Every input goes through one pipeline: match it to a product, pick a section, add it to the list, confirm. AI only steps in where our own data and rules find nothing, and its answers are saved, so the same input never needs AI twice.

```mermaid
flowchart LR
  A["Input<br/>web text, Telegram text or voice"] --> B{"Voice?"}
  B -->|yes| C["Speech-to-text<br/>(optional, needs a key)"]
  B -->|no| D
  C --> D["Split into items<br/>AI or rules"]
  D --> E["Match product<br/>names and aliases"]
  E --> F["Pick section<br/>product → rules → AI → «Другое»"]
  F --> G["Add to list<br/>merge with an open item"]
  G --> H["Confirm<br/>with Undo"]
```

Only speech-to-text needs a key to run at all; splitting, matching and sections fall back to rules when AI is off.

### Running without AI

AI is switched on per capability by its key in `.env`: `STT_API_KEY` enables voice, `LLM_API_KEY` enables smart parsing, AI sections, seasonal ideas and receipts. With neither key the app starts and works normally. `GET /api/config` reports what is on, and the web app and bot hide what is off. Every AI call has an 8-second timeout, after which the rule-based path runs instead.

**AI switches.** Two switches in the household settings turn AI off without a redeploy: **Voice** (speech-to-text) and **Smart features** (AI parsing, AI sections, receipts, seasonal ideas). Two rather than one, so voice can stay on while smart parsing is off; transcripts are then split by the rules. A feature is on only when its key is set and its switch is on; without a key the switch is greyed out as "not configured". `GET /api/config` returns the result, so the web app and the bot change at once. Switching off only stops new AI calls: sections, aliases and receipts that AI already produced stay.

| Feature | With AI | Without AI |
| --- | --- | --- |
| Autocomplete | Local search, no AI | Same |
| Free text («молоко, 2 кг яблок и хлеб») | AI splits it, reads quantities, matches products | Split on commas, new lines, «и» / und / and; quantities by pattern (`2 кг`, `500g`, `x3`); match by our catalog |
| New product | AI suggests a clean name and a section | Saved as typed; section from rules, else «Другое»; one tap to move it |
| Voice message | Speech-to-text, then parsing | Bot replies that voice is off and suggests the keyboard's dictation button (free, on the phone) |
| Usual items and due items | Statistics, no AI | Same |
| Seasonal ideas | AI, from region and month | Hidden |
| Receipt photo | AI reads lines and prices | Hidden; prices typed by hand, trips stay unconfirmed |

### 1. Adding in the web app, with autocomplete

- The web app loads the whole catalog once (a few hundred products with aliases and counts) and searches it on the phone, so suggestions appear instantly.
- Matching, in order: start of a name or alias; fuzzy match for typos (up to 2 letters off); wrong keyboard layout (`vjkjrj` → «молоко», also from the German layout).
- Ranking: match quality, then how often we bought it in the last 90 days, then how recently. Items already on the list show as "already on the list".
- Enter with no match creates a new product, and the server picks its section (below).

### 2. Picking a section

1. The product's own section, if it has one (set by us earlier, or by AI earlier).
2. Our rules, highest priority first (`молок*`, `kefir` → «Молочка и яйца»).
3. AI, given our section list (only if configured). The answer is saved on the product.
4. Otherwise «Другое».

Moving an item to another section in the web app overwrites the product's section for good. Rules and sections are edited on a settings page.

### 3. Voice and text from Telegram

1. My wife sends a voice note or a text to the bot. The bot saves it as an `input` and shows "typing…".
2. Voice: the bot downloads the file and sends it to speech-to-text with a Russian, German or English hint.
3. Parsing: AI gets the text, our product names and our sections, and returns a JSON list of items (product or new name, quantity, unit, note). Without AI, the rule-based parser does this.
4. The items go through the same add logic as the web app, including "one open item per product".
5. The bot replies with what it added, for example «Добавлено 3: молоко 2 л → Молочка · хлеб → Хлеб · яблоки 2 кг → Овощи и фрукты», with an **Undo** button.
6. If anything fails, the bot sends back the transcript and adds nothing, so there is never a half-added list.

### 4. Shopping

- Choose the store (EDEKA by default). Items are grouped by section in that store's order; empty sections are hidden, «Другое» comes last.
- **Start shopping** (optional): tap it on arrival, so the trip's start and time in the store are exact. If nobody taps it, the trip starts at the first check-off.
- Tap an item to check it off. It moves to an "In the cart" group and a `purchase` is recorded; tapping again undoes it.
- Optional price: a price field on the checked item, pre-filled with the last price paid, plus pack size for the per-kg price.
- **Finish shopping** closes the trip. Every checked item leaves the list and becomes a planned purchase in that trip; unchecked items stay on the list for next time. An automatic close after the set time does exactly the same, so nothing checked is left behind on the list. A Trips page shows each past trip with its items, total, time in the store and receipt status, and items bought without a plan can be added to a trip by hand. A background task checks for idle trips every 5 minutes.

### 5. Predictions

- **Usually bought:** products bought in the chosen window (1, 2 or 6 months), most frequent first, minus what is already on the list. One tap adds.
- **Due now:** for products bought at least 3 times, the median gap between purchases. A product is due when the days since its last purchase reach 90% of that gap.
- **Seasonal ideas (AI only):** region (Bavaria), month and our history go to the AI, which suggests up to 10 items. Nothing is saved unless we add it.

### 6. Receipts: confirming a trip

After shopping, a receipt photo confirms what was actually bought and at what price. That turns each trip into clean data for analysis.

1. At home, send the EDEKA receipt photo to the bot, or upload it in the web app. It is attached to the trip whose time matches the receipt (by default the latest one in that store), and you can pick another. If no trip matches, the receipt creates one, so trips without check-offs are counted too.
2. AI reads the store, date, each line (text, quantity, price) and the total. The lines must add up to the total, or the receipt is flagged for a look.
3. Each line is matched to a product through its aliases (`H-MILCH 3,5% 1L` → «молоко»), then to a purchase in that trip or, failing that, to an item still on the list.
4. The result, shown as one summary:
   - **In the trip:** the purchase becomes *confirmed* and gets its price.
   - **Still on the list:** bought but not ticked off. The item leaves the list and joins the trip as a planned, confirmed purchase.
   - **Nowhere else:** bought without a plan; added to the trip as a purchase with `planned = false`.
   - **Checked off, not on the receipt:** stays *unconfirmed* and is listed for a look (bought elsewhere, or ticked by mistake).
   - **Deposit, bags, discounts:** kept as receipt lines, not purchases.
5. Lines that matched nothing are shown once to link by hand. The link is saved as a new alias, so the next EDEKA receipt matches it on its own.

Without AI, receipts are hidden: prices are typed by hand, trips stay unconfirmed, and items bought without a plan are added to a trip by hand. A price-history chart per product, by store, reads from `purchase` either way.

### 7. Analysis (later)

Nothing here is built before the last release, but every timestamp, trip and purchase is stored from release 1.0, so these work on real history when we get to them.

- Trips per week, month and year, with spend, item count and time in the store per trip. Spending by month, by section and by store.
- Planned versus unplanned spending, and which products are bought on impulse most often.
- Time from adding an item to buying it; items added but never bought.
- Price changes per product and per kg or litre, and which store is cheaper for what.
- Savings ideas: where to buy what, staples worth buying in bulk, unplanned items that add up.

## API and bot commands

The web app and the bot use the same add, check and parse logic on the server; the bot never writes to the database by itself. Auth endpoints (`/api/auth/*`) come from dtasks unchanged.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/config` | Which optional features are on (key set and switch on): voice, AI parsing, seasonal ideas, receipts |
| PATCH | `/api/household` | Household settings: trip idle time and the Voice and Smart features switches |
| PATCH | `/api/me` | My settings: interface language and item language |
| GET | `/api/catalog` | All products with aliases, section and purchase counts, for autocomplete (with ETag) |
| POST | `/api/products` | Create a product; the server picks its section |
| PATCH | `/api/products/{id}` | Rename, change section, add or remove aliases |
| DELETE | `/api/products/{id}` | Hide a product (R13a): sets `deleted_at`, marks its open items removed, drops its aliases |
| PUT, DELETE | `/api/products/{id}/photo` | Set the product's photo (the body is the image: JPEG, PNG or WebP, at most 5 MB) or take it off (R13b) |
| GET | `/api/photos/{sha256}.{ext}` | A photo of this household; its name is its hash, so it is cached for good |
| GET | `/api/products/{id}/prices` | Price history, by store |
| GET, POST, PATCH | `/api/lists` | Named lists, in order: create, rename, archive (409 while it has items or is the last one) |
| GET | `/api/list?list_id=&store_id=` | One list's open and checked items (the first list by default), grouped in the section order of the given store, else the store the list was last shopped in, else the default store, with the bag weight (known total, count without weight, carry limit) |
| POST | `/api/list/items` | Add an item to a list (`list_id`, the first list by default) by product id or by text; merges with an open item of the same product on that list |
| POST | `/api/list/parse` | Free text to a preview of items, nothing saved (for pasting a list in the web app) |
| PATCH | `/api/list/items/{id}` | Quantity, note, link, or move to another list (`list_id`; merges into an existing open item on that list and marks the old row removed), check or uncheck, price |
| POST | `/api/trips/{id}/finish` | Close the trip by hand; its checked items become bought and move into it |
| POST | `/api/trips/start` | Start a trip in the chosen store now (optional); without it, the first check-off starts one |
| GET, POST, PATCH | `/api/stores` | Stores |
| PUT | `/api/stores/{id}/sections` | Set a store's section order |
| GET, POST, PATCH, DELETE | `/api/sections`, `/api/section-rules` | Sections and keyword rules |
| GET | `/api/suggestions?days=30\|60\|180` | Usually bought and due now |
| GET | `/api/suggestions/seasonal` | Seasonal ideas; 404 when AI is off |
| POST | `/api/receipts` | Upload a receipt photo for a trip; returns the match summary; 404 when AI is off |
| PATCH | `/api/receipts/{id}/lines/{line_id}` | Link an unmatched line to a product (saved as an alias), or mark it as deposit, bag or discount |
| GET | `/api/trips` | Shopping trips with their purchases, totals and confirmation status |
| POST | `/api/telegram/link` | Create a one-time link code for the bot |
| POST | `/api/telegram/webhook` | Telegram updates (prod only, secret header checked) |

**Bot**

| Message or command | What happens |
| --- | --- |
| `/start <code>` | Links this Telegram account to a user |
| Any text | Parsed and added; reply lists what was added, with Undo |
| Voice note | Transcribed, then as text (when voice is on) |
| Photo | Read as a receipt (when AI is on) |
| `/list` | The current list, grouped by section |
| `/undo` | Undo the last message's additions |
| `/usual` | Usually bought items, each with an Add button |
| `/lang` | Pick the interface language and the item language, with buttons |
| `/help` | Short help, and which features are on |

## Releases, risks and open questions

Releases ship in order, and each one is used for real shopping before the next starts. Release 1.0 is a plain web app with no AI and no Telegram, so we can drop Reminders as early as possible. Every timestamp and trip is recorded from 1.0, so the analysis that comes last works on real history.

- **1.0 — Web app, no AI.** Repo from the dtasks skeleton, CI/CD, dlists.dev behind Caddy with HTTPS, backups. Login with invite, interface and item languages, catalog with names per language, sections and store order, keyword rules, shared named lists with autocomplete, shopping view, check-off, trips (Start shopping, Finish shopping, auto-close), Trips page, add to home screen, product photos. No Telegram, no voice, no AI code. Done when we both shop at EDEKA from the web app for a week.
- **1.1 — History and prices.** Prices at check-off, price chart, bag weight with a carry limit (weights per piece typed by hand), usually bought, due now, unplanned items added to a trip by hand, pasting a list split by rules.
- **2.0 — Telegram, text only.** Account linking, the rule-based parser, confirmation with Undo, `/list`, `/undo`, `/usual`, `/lang`. Done when my wife adds items by text.
- **3.0 — AI.** The two AI switches, voice, AI parsing, AI sections, AI translation, AI weight estimates. Done when a five-item voice note lands in under 10 seconds, and tests still pass with no keys set.
- **3.1 — Receipts and seasonal ideas.** Receipt photos that confirm trips, record unplanned purchases and teach product weights; seasonal ideas.
- **Later.** Spending analysis, Telegram Mini App, an offline read-only copy in the PWA.

**Risks**

| Risk | Mitigation |
| --- | --- |
| AI adds the wrong item or quantity | Every add is confirmed with Undo; all inputs are logged |
| Two different products merged («молоко» vs «овсяное молоко») | Create a new product when the match is unsure; splitting a product is one action |
| Telegram blocked or its rules change | The web app works on its own; the bot is only one input |
| The SQLite file is lost | Same backups as dtasks; check they cover the new volume |
| AI provider down or too slow | 8-second timeout, then the rule-based path |

**Open questions**

- [ ] Point the dlists.dev DNS records (A/AAAA) at the OCI VM before the first deploy, so Caddy can get a certificate.
- [ ] Speech-to-text provider and AI model.
- [x] Public or private repo? **Public** (decided 2026-12-01), so CD builds on the free `ubuntu-24.04-arm` runner as in dtasks.
- [ ] Should the bot tell me when she adds items, or stay quiet?
- [ ] Seed the catalog from our current Reminders list, and write down the EDEKA section order.
