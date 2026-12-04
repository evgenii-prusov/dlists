# dlists — mobile UI spec (release 1.0)

The agreed look and behaviour of the web app, for coding sessions. It comes from the clickable prototype:

- **Canvas (view and click through):** https://claude.ai/artifact/1yCZX9FRVNDmjxcYejMVUU
- **Prototype source:** [`ui/prototype/`](ui/prototype/), one `.dc.html` file per screen. They are reference markup and logic for a design tool, not production code: read them for exact spacing, colours, copy and behaviour, then build the real screens in React + Tailwind.

Requirements are in [requirements.md](requirements.md); `R…` numbers below point there. Where this file and the requirements disagree, the requirements win.

## Principles

- **Mobile first.** Release 1.0 is designed for a phone (360–430 px wide). On a wider screen, show the same layout centred, `max-width: 480px`. The desktop grid in `prototype/ListDesktop.dc.html` is a later idea, not part of 1.0.
- **One hand, in a store.** Touch targets at least 44×44 px; shopping rows 56 px tall; the main action sits at the bottom, above the menu.
- **Calm and plain.** One accent colour for actions, no gradients, no emoji, no decorative shadows except the autocomplete dropdown.
- **Two languages per person.** Interface text follows the interface language; item names, section names and units follow the item language (R10, R11). The prototype shows English interface with Russian items.
- **Accessible as built.** Real `<button>`, `<a>`, `<input>` with `<label>`; `aria-label` on icon-only buttons; `aria-pressed` on toggles; `aria-current="page"` in the menu; all text at least 4.5:1 contrast (the colours below pass).

## Design tokens

### Colours

| Token | Hex | Use |
| --- | --- | --- |
| `bg` | `#F6F5F0` | Page background |
| `surface` | `#FFFFFF` | Cards, inputs, menu bar |
| `ink` | `#1B1E1A` | Main text; Finish shopping button |
| `muted` | `#5E645C` | Secondary text, section labels, inactive menu |
| `muted-2` | `#767B72` | Placeholders, remove icons |
| `line` | `#E3E1D9` | Card and input borders, dividers between areas |
| `line-soft` | `#F0EEE8` | Dividers between rows inside a card; neutral chip background |
| `track` | `#EEECE5` | Progress bar track |
| `accent` | `#2E6B45` | Primary buttons, active menu item, links, progress fill |
| `accent-dark` | `#1F4D31` | Text on `accent-soft`, link hover |
| `accent-soft` | `#E4EFE6` | Success toast, positive tags |
| `checked-text` | `#6B7068` | Struck-through items in the cart |
| `circle` | `#9AA096` | Empty check circle, dashed "add" outlines |
| `warn-text` | `#7A4F00` | "Missing" and language-fallback tags |
| `warn-soft` | `#FBF0D9` | Background of those tags |
| `over-text` | `#9A4A00` | Bag weight over the limit (1.1) |
| `over-bar` | `#D9822B` | Bag weight bar over the limit (1.1) |

### Type

Both fonts cover Latin, German and Cyrillic. Load from Google Fonts or self-host.

| Role | Font | Size / weight |
| --- | --- | --- |
| Screen title | Manrope | 28 px / 800, letter-spacing −0.02em |
| Big number (Trips stats) | Manrope | 22 px / 800 |
| Body | Inter | 15 px / 400–500 |
| Input text | Inter | 16 px (16 px stops iOS zooming on focus) |
| Shopping item name | Inter | 17 px / 500 |
| Section label | Inter | 12 px / 600, uppercase, letter-spacing 0.06em, `muted` |
| Meta and hints | Inter | 12–13 px, `muted` |
| Menu labels | Inter | 11 px / 500 (600 when active) |

### Shape and spacing

- Radii: cards and big buttons 14 px; small inputs 10 px; segmented control 12 px outer, 9 px inner; pills and tags fully round.
- Page padding 20 px left and right. Gaps: 18 px between sections, 8 px between a section label and its card, 6–8 px between chips.
- Button heights: primary 52 px; secondary 44–48 px; chips 36 px; menu bar 64 px.
- Dropdown shadow: `0 14px 34px rgba(27, 30, 26, 0.16)`. Selected segment: `0 1px 3px rgba(27, 30, 26, 0.18)`.
- Icons: 1.8 px stroke line icons, 20–22 px (Lucide is a good match). No filled or emoji icons.

## Shared components

- **Bottom menu:** List · Shop · Trips · Settings, icon above label, active item in `accent`.
- **Section card:** uppercase label row ("1. ОВОЩИ И ФРУКТЫ" with the count on the right), then a white card with rows split by `line-soft`. In the shopping view the label carries the walking-order number.
- **Item row (list):** name, an optional language-fallback tag (`DE`), the note and quantity in `muted` ("black, size M · 2 pcs"), a link icon when the item has a link (R19a), and a 44 px remove button with a trash icon. Tapping the name opens an inline editor: name (in the viewer's item language), quantity and unit, note, link, list selector (when there is more than one list, to move an item to another list), a link to the product page (photo and names), Save / Cancel. Remove is never a ×: next to an open editor a × reads as "close".
- **Check row (shopping):** the whole row is one button: a 24 px empty circle, the name at 17 px and the quantity. A product with a photo gets a 44 px camera icon (Lucide "camera", `accent`) at the right edge, outside the check button; tapping it opens the photo viewer and checks nothing off (R13b).
- **Photo viewer:** the photo over the whole screen on `ink`, the product name at the top left and a × close button at the top right; tapping anywhere or Escape closes it. Checked: a filled `accent` circle with a white tick, the name struck through in `checked-text`; the row moves to the "In the cart" group, newest first.
- **Suggestion row (autocomplete):** name, its section underneath, and a tag on the right: "On the list" (neutral), "Bought 12×" or "In catalog" (positive). The last row is always "Add “…” as a new product".
- **Tag:** small round label. Positive: `accent-dark` on `accent-soft`. Warning: `warn-text` on `warn-soft`. Neutral: `muted` on `line-soft`.
- **Segmented control:** 3–4 equal options on a `line-soft` track; the selected one is white with a light shadow. Used for languages, trip auto-close and (1.1) carry limit.
- **Chips:** list and store pickers. Selected: `accent` fill with white text; others white with a `line` border; "+ Store" has a dashed outline.
- **Toast:** an `accent-soft` bar with a tick under the add box, for example "Added Молоко → Молочка и яйца" or "Removed Мыло (kept in history)". `role="status"`. Hide it after about 4 s or on the next action.
- **Progress bar:** 6 px, `track` with an `accent` fill.

## Screens

### List (`prototype/Main.dc.html`): R17–R22

Top to bottom:
1. Title "List"; list chips (Продукты, Онлайн…, "+ List"), the one this phone showed last preselected; "N items · sorted for EDEKA" (the store this list was last shopped in).
2. *(1.1, R34–R35)* Bag weight row with a bar. **Do not build in 1.0.**
3. The add box: plus icon, input with placeholder "What do you need?", × to clear while typing. The border turns `accent` while there is text.
4. The autocomplete dropdown, overlaying the list while typing (R18):
   - matches the start of any word of any name or alias in any language; `ё` = `е`;
   - if nothing matches and the text has Latin letters, it retries with the keyboard layout swapped (`vjkjrj` → `молоко`) and shows "Wrong keyboard layout? Showing results for “…”";
   - sorted by purchase count, items already on the list last; at most 5 rows plus "Add as a new product";
   - picking an item already on the list doesn't add a second line (R19); it shows a toast.
   - A link icon (accent) inside the box at its right edge pastes a link, like a search field's microphone; the dropdown opens below the box, so it never covers it. It shows until a link is attached. It reads the clipboard; a link found there is attached (a "Link · amazon.de ×" row under the box). The name is never filled in: a name already typed stays, and an empty box shows the placeholder "Name for this link". Pasting a link into the box does the same (R19a).
5. The toast.
6. Section cards in the default store's walking order, «Другое» last. Each row: name (item language), fallback tag when the name in that language is missing, quantity with units in the item language (R11), a trash icon to remove (R20).
7. "Go shopping" primary button, then the menu.

Empty state: "The list is empty. Type what you need, or paste a link." While the list is empty, the item count and "Go shopping" are hidden.

### Shopping (`prototype/Shopping.dc.html`): R23–R27

1. Title "Shopping"; list chips as on the List screen; store chips (EDEKA, Aldi, Lidl, dm), preselecting the store this list was last shopped in, else the default store.
2. A status card:
   - before a trip: "No trip yet · Sections are in EDEKA walking order";
   - during a trip: "Trip started 18:05", how it started ("with the button" or "at the first check-off") and "both of you check off into the same trip";
   - "N of M in the cart" and the progress bar;
   - *(1.1)* "In the bag ≈ X kg of ≈ Y kg". **Do not build in 1.0.**
3. Numbered section cards of check rows, then the "In the cart" group.
4. Bottom action:
   - no trip: "Start shopping" (primary) and the hint "Optional: checking off the first item starts the trip too" (R25);
   - trip open: "Finish shopping" (dark `ink` button) and the hint "Or it closes by itself after 2 h without a check-off", using the household setting (R26).
5. After Finish: a "Trip saved" card ("EDEKA · started 10:42 · 7 items bought", "4 unchecked items stay on the list for next time") and a "See it in Trips" button (R27). A trip with nothing checked is discarded instead.

### Trips (`prototype/Trips.dc.html`): R28

1. Title "Trips"; three stat tiles: trips this week, trips this month, average minutes in the store.
2. A month label, then one card per trip: a date block (day of week + day), "EDEKA · 9 items", and "Both of you · 10:42 · 26 min" (who: You, Partner or Both of you, from the check-offs).
3. Tapping a card expands it: each item with its quantity on the right (tabular figures), and last "Finished by hand" or "Closed automatically". One card open at a time.

Who checked off each item is stored (R29) but not shown per item.

### Product (`prototype/Product.dc.html`): R12–R16, R13b

Opened from the catalog or from "Missing names" in Settings.
1. Back link; the name in the viewer's item language (or its fallback) as the title; a line saying who added it, in which language, and why it shows the way it does.
2. **Photo** (R13b): the current photo (tap to open it full screen) with "Replace photo" and "Remove photo", or a hint and "Take or choose a photo". The file picker offers the camera and the photo library; the photo is shrunk on the phone before upload.
3. **Names:** one input per language (Русский, Deutsch, English), each tagged "Added in", "Set" or "Missing"; an empty field shows the placeholder "Missing · shown as “Leberkäse”".
4. **Section:** a select. A change applies to the product for good (R16).
5. **Other names (aliases):** chips plus "Add alias".
6. *(1.1)* **Weight per piece**, in grams. **Do not build in 1.0.**
7. **History:** when it was added and bought.
8. **Merge duplicate:** pick another product, then confirm in the page.
9. **Delete product** (R13a): a secondary Delete button, then "Delete «…»?" with Yes / Cancel in the page (not `window.confirm`). Afterwards the catalog is shown.
10. "Save names" primary button.

### Settings (`prototype/Settings.dc.html`): R10, R11, R26, R9

1. **Your languages:** segmented "Interface" (English, Deutsch, Русский) and "Item names" (Русский, Deutsch, English), with a live hint ("You see “молоко”…").
2. **Household:**
   - "Close a trip automatically after" (1 h, 2 h, 3 h);
   - *(1.1)* "Most I want to carry" (6, 8, 10, 12 kg). **Do not build in 1.0.**
   - Members (You, Partner) and "Copy invite link".
3. **Lists:** one row per list with its name (editable) and an Archive button; archiving a list with items shows "Empty the list first", and the last list can't be archived.
4. **Stores and catalog:** links to "Stores and section order", "Sections and keyword rules", and "Catalog" with an "N missing names" tag.
5. "Sign out".

### Store section order (`prototype/StoreOrder.dc.html`): R14, R15

1. Back link; title "Section order"; "The order you walk through the store. The shopping view follows it."
2. Store chips (the default is marked) and "+ Store".
3. A numbered list of sections, each with its name in the item language, the other two names in small text, and ↑ / ↓ buttons (44 px; disabled at the ends). Drag-to-reorder can come later; the buttons must stay for accessibility.
4. "«Другое» always comes last in the shopping view."
5. **Keyword rules:** pattern → section rows (`молок*, kefir, milch*` → Молочка и яйца) and "+ Add rule".

## Interface text

Interface strings are written in English in the prototype. Put every string in a translation file from the start (`en`, `de`, `ru`); item, section and unit names come from the data, not from translation files.

Units are stored as codes and shown in the item language:

| Code | ru | de | en |
| --- | --- | --- | --- |
| `pcs` | шт | Stk. | pcs |
| `kg` | кг | kg | kg |
| `g` | г | g | g |
| `l` | л | l | l |

## What the prototype fakes

- **Data:** sample items, trips and counts. The real app reads everything from the API; the "Bought 12×" counts are purchases in the last 90 days.
- **Sync:** each prototype screen keeps its own state. The real app has one server copy and refreshes every 5 s and on focus (R21).
- **Trip timing:** auto-close isn't simulated; the server closes idle trips (R26).
- **Store choice:** only EDEKA works; the other chips are visual.
- **Some buttons do nothing:** Add alias, Add rule, + Store, Copy invite link, Sign out.
- **"Back to shopping (demo reset)"** on the Trip saved card exists only in the prototype.
