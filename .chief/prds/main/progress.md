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
