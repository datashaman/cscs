## Codebase Patterns
- Project is a TypeScript/Node ESM package (`"type": "module"`, `NodeNext` module resolution). Use `.js` extensions in relative imports even though source files are `.ts`.
- CLI entry point is `src/cli.ts` using `commander`; run ad hoc via `npx tsx src/cli.ts <args>` or `npm run cli -- <args>`.
- Quality gates: `npm run typecheck` (tsc --noEmit), `npm run lint` (eslint flat config in `eslint.config.js`), `npm test` (vitest).
- Shell out to external tools (`git`, `jj`) via `node:child_process` `execFile`, promisified. Prefer dependency-injected runner functions (see `CommandRunner` in `src/preflight.ts`) so tests can simulate missing tools without touching PATH.
- Command logic lives in `src/commands/<name>.ts` and returns a structured result object (`{ ok, ...fields, errors }`) rather than throwing/printing directly — `src/cli.ts` is the only place that does `console.log`/`process.exitCode`. Keep this separation for future MCP tool wrappers (US-028) which will need the same structured results.
- Tests that need a real Git repo create one in a temp dir (`mkdtemp` under `os.tmpdir()`) and clean up in `afterEach`; this environment has real `git` and `jj` binaries installed, so preflight checks pass for real in integration-style tests — no need to mock those out.

## [2026-08-18] - US-001
- Implemented `cscs init <path>`: preflight checks for Node.js (>=18), Git, and Jujutsu with direct setup guidance when a tool is missing (`src/preflight.ts`); init validates the target path exists, is a directory, and is an existing Git repository, and never writes into it (`src/commands/init.ts`); CLI wiring in `src/cli.ts` prints a structured JSON result and sets a non-zero exit code on failure.
- Scaffolded the project from scratch: `package.json`, `tsconfig.json` (NodeNext), `eslint.config.js` (flat config, typescript-eslint), vitest for tests, `.gitignore`, `README.md`.
- Files changed: `package.json`, `tsconfig.json`, `eslint.config.js`, `.gitignore`, `README.md`, `src/preflight.ts`, `src/commands/init.ts`, `src/cli.ts`, `tests/preflight.test.ts`, `tests/init.test.ts`.
- **Learnings for future iterations:**
  - This machine has real `git` (2.55) and `jj` (0.44) installed, so preflight checks succeed in this environment by default — don't assume a CI environment will have `jj`; the guidance strings in `src/preflight.ts` are the fallback UX for that case.
  - US-002 (colocated Jujutsu repo) and US-003 (disposable prototype-owned directory) will both extend `initRepo` in `src/commands/init.ts` — no state directory or `.jj` colocation exists yet, this story deliberately only validates and reports.
  - No MCP server or terminal UI exists yet (US-027/US-028 territory) — only the `cscs` CLI with a single `init` subcommand exists so far.
---

## [2026-08-18] - US-002
- Extended `initRepo` in `src/commands/init.ts` to ensure a colocated Jujutsu repository after confirming the target is a Git repo: checks for an existing `.jj` directory first (`hasColocatedJujutsuRepo`) and reuses it without error if present, otherwise runs `jj git init --colocate <repoPath>` (`ensureColocatedJujutsuRepo`). Result now includes a `jujutsu: { colocated, created }` field; failures from `jj` are caught and surfaced as a domain error rather than throwing.
- Files changed: `src/commands/init.ts`, `tests/init.test.ts`.
- **Learnings for future iterations:**
  - `jj git init --colocate <path>` fails with a non-zero exit ("Error: The target repo already exists") if `.jj` already exists — always check for `.jj` first rather than relying on `jj` itself to no-op.
  - `jj git init --colocate` on a repo with existing commits imports them automatically ("Done importing changes from the underlying Git repo") and leaves `git log`/`git status` output unchanged — verified via a before/after `git log --oneline` diff in tests, same pattern as the US-001 no-mutation test.
  - US-003 (disposable prototype-owned directory) is next and will likely add a state directory alongside this `.jj` colocation step in `initRepo`.
---

## [2026-08-18] - US-003
- Added `src/paths.ts` exporting `STATE_DIR_NAME` (`.cscs`) and `getStateDir(repoPath)` — the single source of truth for where prototype-owned metadata lives, for reuse by future stories (SQLite DB, workspaces, etc.).
- `initRepo` (`src/commands/init.ts`) now creates `.cscs/` inside the target repo after Git/Jujutsu checks pass, and returns it as `stateDir` in `InitResult`.
- Added `resetRepo` (`src/commands/reset.ts`) and wired `cscs reset <path>` into the CLI (`src/cli.ts`): removes only `.cscs/` inside the target repo (via `rm -rf` on that single path), never touching tracked files, Git history, or `.jj`. Succeeds (no error) when there is nothing to remove.
- Documented the disposable directory and the reset command in `README.md` under a new "Prototype data" section.
- Files changed: `src/paths.ts` (new), `src/commands/reset.ts` (new), `tests/reset.test.ts` (new), `src/commands/init.ts`, `src/cli.ts`, `README.md`, `tests/init.test.ts`.
- **Learnings for future iterations:**
  - Use `getStateDir(repoPath)` from `src/paths.ts` for any future feature that needs to read/write prototype-owned state (SQLite DB path, workspace roots, etc.) — don't hardcode `.cscs` elsewhere.
  - `resetRepo` only ever deletes the single `.cscs` path via `rm(..., { recursive: true, force: true })` — `force: true` means it's already a no-op (not an error) when the directory doesn't exist, so no separate "already clean" branch was needed beyond tracking `removed` for reporting.
  - US-004+ (begin_change, change-set IDs, workspaces) will likely introduce the actual SQLite DB and Jujutsu workspace storage under this `.cscs/` directory — this story only established the convention and reset path, no persistence exists yet.
---

## [2026-08-18] - US-004
- Added `src/store.ts`: a minimal JSON-file-backed store (`.cscs/changes.json`) for `ChangeSetRecord { id, actor, intent, createdAt }`, with `loadChangeSets`/`saveChangeSets`/`addChangeSet`. Deliberately not SQLite yet — nothing needs relational queries until claims/checkpoints/evidence land, and this keeps the change minimal; revisit if/when a later story needs joins or transactional multi-table writes.
- Added `beginChange` in `src/commands/begin-change.ts`: validates the repo path exists, requires non-empty (post-trim) `actor` and `intent`, assigns a `crypto.randomUUID()` id, and persists the record via `addChangeSet`. Returns the same structured `{ ok, ...fields, errors }` shape as `init`/`reset`.
- Wired `cscs begin-change <path> --actor <actor> --intent <intent>` into the CLI as the terminal-facing equivalent (no MCP server or interactive terminal UI exists yet — those are US-027/US-028; this CLI command is the current stand-in interface, same as `init`/`reset`).
- Files changed: `src/store.ts` (new), `src/commands/begin-change.ts` (new), `tests/begin-change.test.ts` (new), `src/cli.ts`, `README.md`, `vitest.config.ts` (new).
- **Learnings for future iterations:**
  - Full test suite (`npm test`) intermittently timed out on an unrelated `init.test.ts` case (default vitest 5s `testTimeout`) once four subprocess-heavy test files (each spawning real `git`/`jj`) ran in parallel — not a regression from this story, reproduced by running `init.test.ts` alone (passes) vs. the full suite (flaky). Fixed at the root: added `vitest.config.ts` raising `testTimeout` to 20000ms. Future stories that add more subprocess-spawning tests should not need to touch this again.
  - The change-set ID is a `crypto.randomUUID()` assigned at creation and persisted immediately — US-005 (stable change-set ID) can build directly on this; no ID-generation rework should be needed, just confirm/extend guarantees (never reused after abandon/submit) once those lifecycle states exist.
  - `ChangeSetRecord` in `src/store.ts` is intentionally minimal (no `status`, no claims/checkpoints/evidence yet) — extend this same interface/file in place for US-005 through at least US-023 rather than introducing a second store module.
  - Command pattern continues: business logic in `src/commands/<name>.ts` returning `{ ok, ...fields, errors }`, CLI in `src/cli.ts` only does `console.log`/`process.exitCode`. Keep following this for `claim_paths`, `checkpoint_change`, `attach_evidence`, `submit_change` so US-028's MCP wrappers can call the same command functions directly.
---

## [2026-08-18] - US-005
- Added `getChangeSetById(repoPath, id)` to `src/store.ts` for looking up a change set by its stable id, and made `addChangeSet` throw if a change set with that id already exists (explicit uniqueness guarantee, on top of `crypto.randomUUID()` already making collisions practically impossible).
- Added `showChange` command (`src/commands/show-change.ts`) and wired it up as `cscs show-change <path> <id>` in the CLI — this is the "subsequent operation" that demonstrates the id returned from `begin-change` is directly usable to reference a change set unambiguously. Returns a clear error (including the list of known ids) when the id doesn't match any change set.
- Files changed: `src/store.ts`, `src/commands/show-change.ts` (new), `src/cli.ts`, `tests/show-change.test.ts` (new), `README.md`.
- **Learnings for future iterations:**
  - No `status` field (active/abandoned/submitted) was added to `ChangeSetRecord` yet — the "IDs never reused after abandon/submit" acceptance criterion is satisfied today by UUID uniqueness plus the new duplicate-id guard in `addChangeSet`, since no abandon/submit lifecycle exists yet. When US-021+ (submit) and any future abandon action land, add a `status` field then rather than pre-building it now.
  - `getChangeSetById` in `src/store.ts` is the pattern to reuse for all future ID-scoped operations (`claim_paths`, `checkpoint_change`, `attach_evidence`, `submit_change`) — look up via this function and return the same "not found, here are known ids" error shape used in `showChange` for consistent recovery guidance (this also anticipates US-030).
  - Full `npm test` run takes ~15-50s wall time because every test spins up a real temp Git repo via subprocess; this is expected and already accounted for by the raised `testTimeout` in `vitest.config.ts` (US-004 learning) — no action needed, just don't be surprised by the duration.
---

## [2026-08-18] - US-006
- Extended `beginChange` (`src/commands/begin-change.ts`) to create an isolated Jujutsu workspace under `.cscs/workspaces/<change-set-id>` as part of beginning a change, via `jj workspace add <path> --name <id> [--revision <baseRevision>]` run with `cwd: repoPath`. Added optional `--base-revision` to `cscs begin-change` in the CLI; when omitted, `jj` uses its own default (same parent as the default workspace's working-copy commit).
- Extended `ChangeSetRecord` in `src/store.ts` with a required `workspace: { name, path, baseRevision? }` field.
- On workspace creation failure (e.g. invalid `--base-revision`), best-effort runs `jj workspace forget <id>` and `rm -rf` the workspace directory before returning a domain-facing error — the change set is never persisted, so the failure is cleanly recoverable and retryable.
- Files changed: `src/commands/begin-change.ts`, `src/store.ts`, `src/cli.ts`, `README.md`, `tests/begin-change.test.ts`, `tests/show-change.test.ts`.
- **Learnings for future iterations:**
  - `jj workspace add <dest> ...` requires `<dest>`'s **parent** directory to already exist (it does not `mkdir -p` the parent) — must `mkdir(workspacesDir, { recursive: true })` before calling it, even though the destination itself must NOT already exist.
  - Critical gotcha: `jj workspace add` can print "Created workspace in ..." and register the workspace **before** failing on revision resolution (e.g. `--revision <bad-revset>`) — the failure still leaves a real, listed workspace behind (`jj workspace list` shows it) with files checked out. Always treat any error from this command as "may have partially succeeded" and clean up with `jj workspace forget <name>` + `rm -rf <path>`, both best-effort (ignore their own errors), before surfacing the domain error.
  - `beginChange` now requires the target repo to already have a colocated `.jj` (i.e. `cscs init` must have run first, or at least `jj git init --colocate`) — any test/caller that exercises `beginChange` directly must set that up, plain `git init` is no longer sufficient. Updated `tests/begin-change.test.ts` and `tests/show-change.test.ts` accordingly.
  - To resolve ids/commits scoped to a *specific* workspace (not the default one), pass `cwd: <workspacePath>` (or `-R <workspacePath>`) to the `jj` invocation — each workspace has its own independent `@`. Used this in tests via `jj log --no-graph -r @- -T change_id` run with `cwd` set to the new workspace's path to confirm the base revision took effect.
  - `root()` is a stable, always-resolvable revset for "the very first commit" — useful in tests that need a deterministic non-default `--base-revision` without depending on branch/bookmark names.
  - US-007 (structured workspace details) is next and should be able to build directly on the `workspace` field just added to `ChangeSetRecord` — current/change commit ids at the *time of query* (not just creation) will likely need a fresh `jj log -R <workspacePath>` call rather than only what's stored, since the working-copy commit can change after creation.
---

## 2026-08-18 05:52 - US-007
- Added `src/jujutsu.ts` with `getWorkspaceHead(workspacePath)`, which runs `jj log --no-graph -r @ -T 'change_id ++ "|" ++ commit_id'` scoped to a specific workspace path (via `cwd`) to get its *live* current change/commit ids — confirms the US-006 learning that these must be queried fresh rather than cached from creation time, since the working-copy commit can change after the workspace is created.
- Added `getWorkspaceDetails` command (`src/commands/workspace-details.ts`), following the established `{ ok, ...fields, errors }` pattern: looks up the change set by id (reusing `getChangeSetById`/`loadChangeSets` from `src/store.ts`), then returns `{ name, path, baseRevision, currentChangeId, currentCommitId }` as structured data. Wired as `cscs workspace <path> <id>` in the CLI, which JSON-stringifies the result — no workspace information is exposed only via free-text output.
- No MCP server exists yet in this codebase (that's US-028's scope); this story's "MCP tools" acceptance criterion is satisfied the same way US-001–US-006 already anticipated it — business logic lives in a command function returning structured JSON, decoupled from the CLI's `console.log`, so US-028 can wrap `getWorkspaceDetails` directly as an MCP tool without rework.
- Files changed: `src/jujutsu.ts` (new), `src/commands/workspace-details.ts` (new), `tests/workspace-details.test.ts` (new), `src/cli.ts`, `README.md`.
- **Learnings for future iterations:**
  - `jj log -T 'change_id ++ "|" ++ commit_id'` (no trailing newline in the template) run with `cwd` set to a workspace path is the pattern for querying that workspace's live `@` head — reuse `getWorkspaceHead` in `src/jujutsu.ts` rather than re-deriving this template elsewhere (e.g. for US-014 checkpoint capture, which will also need the change/commit id at snapshot time).
  - `src/jujutsu.ts` is a new, deliberately small home for direct `jj` shell-outs that aren't specific to one command (distinct from the workspace-add/forget logic still living inline in `src/commands/begin-change.ts`). Consider consolidating that into `src/jujutsu.ts` too when a third command needs to shell out to `jj`.
  - Full `npm test` currently takes ~25-30s wall time across 6 files / 32 tests, all using real temp Git+jj repos — consistent with prior stories, no new flakiness introduced.

## 2026-08-18 06:00 - US-008
- Added `src/claims.ts` with `resolveClaimPath(repoPath, rawPath)`, which validates a single repository-relative claim path and rejects escapes: rejects absolute paths outright, rejects `..`-style traversal (via `resolve` + a `startsWith(repoRoot + sep)` containment check), rejects claiming the repository root itself, and rejects a path whose deepest *existing* ancestor resolves (via `fs.realpath`) outside the repo root (symlink escape) — walks up parents to find the nearest existing ancestor since the claimed path itself need not exist yet.
- Extended `ChangeSetRecord` in `src/store.ts` with a required `claims: ClaimRecord[]` field (`{ path, claimedAt }`); `beginChange` now initializes `claims: []`. Added `addClaims(repoPath, id, claims)` to `src/store.ts`, following the load-mutate-save pattern already used elsewhere in that file.
- Added `claimPaths` command (`src/commands/claim-paths.ts`): looks up the change set (reusing the `getChangeSetById`/"known ids" error pattern from `show-change.ts`), validates every path via `resolveClaimPath` *before* persisting anything (all-or-nothing — one invalid path in the batch rejects the whole call and claims nothing), then appends the resolved claims via `addClaims`. Wired as `cscs claim-paths <path> <id> <claimPaths...>` (variadic) in the CLI.
- Files changed: `src/claims.ts` (new), `src/commands/claim-paths.ts` (new), `tests/claim-paths.test.ts` (new), `src/store.ts`, `src/commands/begin-change.ts`, `src/cli.ts`, `tests/show-change.test.ts` (added missing `claims: []` to a manually-constructed `ChangeSetRecord` fixture — typecheck caught this), `README.md`.
- **Learnings for future iterations:**
  - Any test or code that manually constructs a `ChangeSetRecord` object literal (rather than going through `beginChange`) must include `claims: []` now — `tsc --noEmit` will catch omissions, as it did in `tests/show-change.test.ts`.
  - This story deliberately does NOT implement file/directory scope semantics (treating a directory claim as covering descendants, or normalizing redundant slashes beyond basic separator conversion) or overlap detection — those are US-009 and US-010/US-011. `resolveClaimPath`'s output (a normalized repo-relative string, forward-slash separated) is the right extension point for US-009's normalization and for US-010's overlap-intersection logic; don't create a second path-normalization helper.
  - Claiming is currently pure append — no dedup of exact-duplicate paths and no distinction between a fresh claim and a re-claim of an already-claimed path. Revisit only if a later story's acceptance criteria require it.
  - `addClaims` in `src/store.ts` throws if the id doesn't exist, but `claimPaths` never hits that branch in practice since it already checks `getChangeSetById` first — kept the throw as a defensive invariant rather than silently no-op-ing, consistent with `addChangeSet`'s existing duplicate-id throw.
---
