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

Direct commits and pushes to `main` are blocked by a repo-tracked git hook (`.beads/hooks/`, `core.hooksPath=.beads/hooks`) and by GitHub branch protection on `main` (required checks: `backend`, `migrations`, `frontend`, `e2e`). This applies to every tool and agent that runs `git commit`/`git push`.

- **Before your first commit for any change**, create/switch to a feature branch: `git checkout -b <descriptive-name>`.
- Land changes via `git push -u origin <branch>` + `gh pr create`.
- If the pre-commit/pre-push hook fires, branch instead of bypassing it. Rare, deliberate exceptions: `ALLOW_MAIN_COMMIT=1 git commit ...` / `ALLOW_MAIN_PUSH=1 git push ...` (GitHub still rejects the push).

- Do not add "Co-Authored-By: Claude" to commit messages.


<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:1105d646 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->
