# dlists

A shared grocery list for a household of two (dlists.dev), replacing Apple Reminders.

## Read first

- `docs/requirements.md`: what to build, split by release (1.0, 1.1, 2.0, 3.0, 3.1). The current target is **release 1.0**.
- `docs/design.md`: architecture, data model, flows, API. Where it disagrees with the requirements, the requirements win; fix the design doc.
- `docs/ui.md`: the mobile UI for release 1.0 (tokens, components, every screen). Read it before any frontend work. `docs/ui/prototype/*.dc.html` hold the prototype's exact markup and behaviour; they are reference only, not code to import.

## Rules

- **Build only the current release.** Do not add code for later releases (no Telegram, AI, voice or receipts in 1.0). Leave room for them in the data model only where the design doc already defines it.
- **The server holds the only copy of the list.** No client-side state that can drift; no offline-first sync.
- **AI is never a hard dependency.** From 3.0 on, every AI feature has a rule-based fallback or is hidden, and tests pass with no AI keys set.
- **Nothing is hard-deleted.** Items, trips and purchases keep their timestamps for later analysis.
- **Follow dtasks** (`../dtasks`) for project layout, Makefile, CI/CD, Docker and deployment. Shared infra (Caddy) lives in `../dinfra`.

## Git

- Do not add "Co-Authored-By: Claude" to commit messages.
