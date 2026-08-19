# Agent-Native Change-Set Source Control POC

A prototype exploring how parallel coding agents could coordinate through
source control: intent, active ownership, overlapping work, automatic
checkpoints, dependencies, validation evidence, and readiness for review —
on top of a Git repository colocated with Jujutsu.

## Status

Early-stage POC. Implemented so far:

- `cscs init [path]` — initializes the POC against an existing local Git
  repository. `path` defaults to the current directory when omitted. Runs a
  preflight check for Node.js, Git, and Jujutsu and reports direct setup
  guidance for anything missing. Never modifies the target repository's
  tracked history.
- `npm run reset -- [path]` — removes all disposable prototype-owned state
  (`path` defaults to the current directory when omitted), leaving the
  source repository untouched. See "Reset to a clean state" below for the
  exact deletion boundary.
- `cscs begin-change <path> --actor <actor> --intent <intent> [--base-revision <revision>]` —
  begins a new change set with a concise intent, stored under `.cscs/`.
  Rejects a missing or empty actor/intent with a clear error. Assigns each
  change set a unique, stable id that is returned in the response and never
  reused. Also creates an isolated Jujutsu workspace under
  `.cscs/workspaces/<id>` from the given `--base-revision` (or the
  repository's default base revision if omitted), so concurrent change sets
  never share working-copy state. Workspace creation failures (e.g. an
  invalid `--base-revision`) are cleaned up automatically and reported as a
  recoverable error, without persisting the change set.
- `cscs show-change <path> <id> [--json]` — looks up a change set by the
  stable id returned from `begin-change`, so later operations can reference
  it unambiguously. Reports a clear error (including known ids) when the id
  is not found. Prints a human-readable view by default — including the
  change set's chronological checkpoint timeline (each checkpoint's
  timestamp and summary, in capture order) — pass `--json` for the same
  information as structured data.
- `cscs workspace <path> <id>` — returns structured JSON workspace details
  for a change set: name, path, base revision, and the *current* Jujutsu
  change/commit ids (queried live from that workspace, not just what was
  recorded at creation). All workspace information is available this way
  as structured data — none of it is only available via free-text terminal
  output.
- `cscs claim-paths <path> <id> <claimPaths...>` — claims one or more
  repository-relative paths for a change set, so other participants can see
  its intended editing scope. Claimed paths are persisted and visible in
  the change set's state. Rejects any path that would escape the
  repository root — via `..` traversal, an absolute path, or a symlink
  that resolves outside the repository. Each claim is scoped as a `file` or
  a `directory` (a directory claim covers all of its descendants) — a path
  is scoped as a directory if it's written with a trailing slash or already
  exists as a directory on disk, and as a file otherwise. Paths are
  normalized (separators, redundant/leading/trailing slashes) before being
  stored or compared. If a claimed path intersects a claim already held by
  another active change set (exact match, ancestor, or descendant), the
  result includes an `overlaps` list naming the other change set and the
  intersecting paths — this is advisory only: the claim still succeeds.
- `cscs inspect [path] [--json]` — inspects all active change sets and their
  claims across the repository, so concurrent work can be understood at a
  glance. Prints a human-readable view by default (actor, intent, workspace,
  claims, and checkpoint timeline per change set); pass `--json` for the
  same information as structured data. The result also includes an
  `overlaps` list of every claim collision across all active change sets —
  each record names both change-set ids/actors and the exact overlapping
  path and scope, and is queryable independent of which change set (if any)
  is currently selected. Its structured `summaries` collection provides one
  reviewer-oriented record per change set containing intent, claims, ordered
  `checkpointHistory`, evidence with derived freshness, dependency change-set
  ids, and the conflicts involving that change. The human-readable view
  renders those same sections together for each change set.
- `cscs checkpoint <path> <id> --summary <summary>` — captures the change
  set's current workspace state as a checkpoint. Jujutsu has no staging area,
  so this requires no manual `git add`/`jj commit` step: querying the
  workspace's current change automatically snapshots any file edits first.
  The resulting checkpoint records the exact Jujutsu change id and commit id
  at capture time, plus the required human-readable `--summary` describing
  the work accomplished, and is appended to the change set's checkpoint
  history.
- `cscs locate-checkpoint <path> <id> <checkpointId>` — re-locates the exact
  snapshot a checkpoint captured, using its recorded Jujutsu *change* id
  rather than its recorded *commit* id. Jujutsu change ids stay stable
  across rewrites (`describe`, amend, rebase, ...) while commit ids do not,
  so this keeps working even after the underlying commit has been rewritten.
  Returns the checkpoint's current commit id and a `rewritten` flag
  indicating whether it differs from the commit id recorded at capture time.
- `cscs attach-evidence <path> <id> <checkpointId> --type <type> --label <label> --outcome <outcome> --method <method> [--output <output>]` —
  attaches validation evidence to a specific checkpoint (not just the change
  set as a whole), so readiness is machine-readable. `--type` must be one of
  `test`, `lint`, `build`, `security`, `screenshot`, or `manual`. `--label`,
  `--outcome`, and `--method` are required; `--outcome` must be `passed` or
  `failed` and, once recorded, an evidence record is never mutated in place.
  `--output` is optional concise output from the method/command and defaults
  to an empty string. Reports a clear error (including known checkpoint ids)
  if the checkpoint does not belong to the change set. Evidence is attached
  to the checkpoint it was recorded against; capturing a *new* checkpoint on
  the change set makes that evidence stale for submission purposes (it no
  longer counts as current — see `isEvidenceStale`/`getLatestCheckpoint` in
  `src/store.ts`), even though the outcome value itself never changes.
- Evidence freshness is classified three ways for review — `passing-current`
  (passed, attached to the latest checkpoint), `failed` (failed, attached to
  the latest checkpoint), or `stale` (attached to a superseded checkpoint,
  regardless of outcome) — via `classifyEvidenceFreshness` in `src/store.ts`.
  Both `cscs inspect` and `cscs show-change` render each evidence record with
  its freshness label in an `Evidence:` section. `getPassingCurrentEvidence`
  returns only the evidence a submission gate should count: passing and
  attached to the latest checkpoint.
- `cscs submit-change <path> <id> [--json]` — submits a change set for
  review. Two gates run in order, both performing no Git-compatible export on
  rejection: it rejects when the change set has zero checkpoints (nothing
  recoverable to review yet), then rejects when no passing evidence is
  attached to the latest checkpoint (via `getPassingCurrentEvidence` in
  `src/store.ts`) — the error names how many attached records are failed vs.
  stale so the agent knows what to fix. The result also includes an
  `overlaps` list (via `findAllClaimOverlaps` in `src/claims.ts`) of every
  active claim collision involving this change set — reported on every
  submission response, including gate rejections, since it is advisory-only
  coordination debt that never blocks submission on its own. Every gate
  failure and every overlap is also represented in a structured `conditions`
  list, each entry explicitly tagged `severity: "blocking"` or
  `severity: "advisory"` (see "Submission policy" below); the default
  human-readable terminal output labels each one `[BLOCKING]`/`[ADVISORY]`
  accordingly, and `--json` returns the same data as structured JSON.
  Every response for a known change set also includes the same rich
  reviewer-oriented `summary` used by `inspect` (intent, claims, checkpoint
  history, evidence freshness, dependencies, and conflicts); terminal output
  renders it under `Review summary:`. New changes start with an empty
  dependency list; see `add-dependency`/`remove-dependency` below to declare
  or undo one. On approval, the latest checkpoint is exported as the
  Git branch `refs/heads/cscs/changes/<change-set-id>`, which can be inspected
  with ordinary commands such as `git log cscs/changes/<change-set-id>` and
  `git show cscs/changes/<change-set-id>`. The adapter checks `jj --version`
  and uses `jj bookmark set` on Jujutsu 0.22+ or the former `jj branch set`
  syntax on older installations, then runs `jj git export`.
- `cscs add-dependency <path> <id> <dependsOn>` — declares that change set
  `<id>` depends on change set `<dependsOn>` (e.g. an expert's fix depends on
  the noob-agent change set it's unblocking). Rejects a change set depending
  on itself, an unknown `<id>` or `<dependsOn>` (with known ids listed), and
  declaring the same dependency twice. Persisted dependencies show up in the
  `dependencies` field of `inspect`/`show-change`/`submit-change`'s reviewer
  summary.
- `cscs remove-dependency <path> <id> <dependsOn>` — undoes a dependency
  declared in error. Rejects an unknown `<id>`, and rejects removing a
  dependency that was never declared (reporting the change set's current
  dependencies, if any).
- `cscs track-repo <path>` — registers a repository already initialized with
  `cscs init` in a global registry (`~/.cscs/registry.json`, independent of
  any single repo's `.cscs/` directory) so it appears in `cscs triage`.
  Rejects a path that doesn't exist or hasn't been `cscs init`-ed yet.
  Idempotent — tracking an already-tracked repo is a no-op.
- `cscs untrack-repo <path>` — removes a repository from the registry.
  Always succeeds, even for a path that was never tracked or no longer
  exists on disk (untracking a deleted repo is a valid, common case).
- `cscs triage [--json]` — for an expert triaging escalations across many
  independently `cscs init`-ed repos, aggregates every active change set
  from every tracked repository into one queue, each entry tagged with its
  `repoPath` and sorted with blocking-submission change sets first, then
  advisory-only ones, then fully clean ones — reusing the same
  `evaluateSubmissionEligibility` gate `submit-change` uses, so triage
  priority never drifts from actual submission behavior. A repo that is
  tracked but currently unreachable (e.g. deleted, or never `cscs init`-ed)
  is reported in `unreachableRepos` without failing the rest of the queue.

### Submission policy

Submission conditions are split into two severities, and this split is a
deliberate, revisitable POC policy choice rather than an inherent property
of the conditions themselves:

- **Blocking** (`ok: false`, submission rejected): zero checkpoints
  (`no-checkpoints`), and no current, passing evidence attached to the
  latest checkpoint (`no-passing-evidence`). Both represent "nothing
  reviewable/validated yet" and were chosen as hard gates so a change set
  can't reach review without at least one recoverable snapshot and at least
  one fresh passing evidence record backing it.
- **Advisory** (never affects `ok`): unresolved claim overlaps with another
  active change set (`unresolved-overlap`). Overlaps are reported for
  awareness — coordinating agents may legitimately touch the same files
  (e.g. a shared refactor) — rather than blocked outright, since blocking on
  overlap would make the POC too rigid to evaluate real concurrent workflows.

Revisit this split (e.g. promoting overlaps to blocking, or adding new gates)
by adding a `SubmissionCondition` in `src/commands/submit-change.ts` with the
desired `severity` — the terminal/JSON rendering already handles any
condition generically.

## Usage

```sh
npm install
npm run cli -- init /path/to/existing/git/repo
npm run prototype -- /path/to/existing/git/repo
npm run demo
```

`npm run prototype -- /path/to/existing/git/repo` launches the interactive
terminal against a repository initialized with the preceding command. This is
the single package-script entry point for evaluating the live prototype.

`npm run demo` runs the deterministic two-agent scenario from start to finish
against a disposable repository. Agent A claims and checkpoints the
authentication directory; Agent B works independently in the UI directory
while also claiming an authentication file. The script displays the advisory
overlap, permits both agents to checkpoint, then shows Agent B's submission
being rejected because the latest checkpoint lacks passing evidence. It
attaches passing test evidence, resubmits successfully, and exits non-zero
immediately if any expected gate outcome is absent. No manual setup or data
editing is required, and the disposable repository is removed when the
scenario ends.

The interactive terminal clears and re-renders its complete coordination view
after navigation, refresh, and submission actions. It shows the selected
change, every active actor/intent and claim, repository overlaps, each change's
latest checkpoint, evidence freshness, submission eligibility, and the
available keyboard actions. Use arrow keys or `j`/`k` to select, `s` to submit,
`r` to refresh, and `q` to quit. The terminal is a thin adapter over
`CoordinationService`; it does not load stored state or evaluate domain policy
itself.

For coding agents, start the local stdio MCP server with `npm run mcp`. It
exposes exactly eight lifecycle tools: `inspect_change_state`,
`begin_change`, `claim_paths`, `checkpoint_change`, `attach_evidence`,
`add_dependency`, `remove_dependency`, and `submit_change`. Each tool
validates its own focused input before calling the same
`CoordinationService` used by the interactive terminal. (The cross-repo
`track-repo`/`untrack-repo`/`triage` commands below are CLI-only — an
expert's own tooling, not something a single-repo coding agent needs.)

Mutation results are JSON text and always include `changeSetId` (or `null` if
`begin_change` failed before creating one) plus a fresh `stateSummary` from the
coordination service. Failed MCP operations also include a structured
`recovery` object with an `inspect_change_state` retry hint and any currently
valid change-set/checkpoint IDs, so an agent can correct its inputs and
continue without parsing error prose.

## Reset to a clean state

All disposable runtime state the POC owns lives under the single `.cscs/`
directory created inside the target repository by `cscs init`. This includes:

- `.cscs/changes.json`, the current prototype state store (and any SQLite
  database used by a future store implementation);
- `.cscs/workspaces/`, including every isolated change-set workspace; and
- any other files or directories created under `.cscs/` by the prototype.

To repeat the experiment from a clean state, run this exact command:

```sh
npm run reset -- /path/to/existing/git/repo
```

The command recursively deletes exactly
`/path/to/existing/git/repo/.cscs/`. It does not delete or modify source files
(tracked or untracked), `.git/`, `.jj/`, commits, or Git-compatible references
created by a successful submission. Running it when `.cscs/` is already absent
is safe and succeeds without error. Run `npm run cli -- init <path>` afterward
to initialize a fresh experiment.

`.cscs/` is the complete *per-repo* deletion boundary, with one deliberate
exception: `track-repo`/`untrack-repo`/`triage` (see "Cross-repo triage"
below) store a small registry file outside any single repo, at
`~/.cscs/registry.json`. Deleting a repo's `.cscs/` does not untrack it from
that registry — run `cscs untrack-repo <path>` first, or delete
`~/.cscs/registry.json` to clear every tracked repo at once.

## Cross-repo triage

An expert overseeing many independently `cscs init`-ed repositories (e.g.
several noob-agent projects) doesn't want to run `cscs inspect` on each one
from cold. `track-repo`/`untrack-repo`/`triage` add a small global registry,
separate from any single repo's `.cscs/`, for that purpose:

```sh
npm run cli -- track-repo /path/to/repo-a
npm run cli -- track-repo /path/to/repo-b
npm run cli -- triage
```

`cscs triage` aggregates the active change sets across every tracked repo
into one priority-sorted queue (blocking first, then advisory, then clean),
tagging each entry with the `repoPath` it came from, and reports any tracked
repo it couldn't reach without failing the rest of the queue. Untrack a repo
with `cscs untrack-repo /path/to/repo-a` at any time; it's safe to call even
if the repo was already removed from disk.

## Return to plain Git or Jujutsu

Adopting the POC does not replace or wrap Git history. Successful submissions
are ordinary Git branches named `cscs/changes/<change-set-id>`, and the
prototype's coordination records and isolated workspaces live only in
`.cscs/`. Before removing the POC, inspect the repository with standard Git:

```sh
cd /path/to/existing/git/repo
git status
git log --all --decorate --graph --oneline
git branch --list 'cscs/changes/*'
git show cscs/changes/<change-set-id>
```

Remove the disposable prototype directory with `npm run reset -- <path>` while
this package is available. If the POC package has already been removed, deleting
`/path/to/existing/git/repo/.cscs/` directly is equivalent: `.cscs/` is the
complete deletion boundary. Do not delete `.git/`.

```sh
rm -rf -- /path/to/existing/git/repo/.cscs
```

To continue with Git only, `.jj/` may also be removed if Jujutsu is no longer
wanted. It is colocated metadata, not the Git object database. Then use the
repository normally, including any exported change-set branch:

```sh
cd /path/to/existing/git/repo
git switch cscs/changes/<change-set-id> # or switch to any other branch
git status
git add <files>
git commit -m "Continue with plain Git"
```

To continue with Jujutsu instead, keep `.jj/`. Because removing `.cscs/` also
removes its workspace directories, discard their now-stale workspace records,
then inspect and work with the colocated repository normally:

```sh
cd /path/to/existing/git/repo
jj workspace list
jj workspace forget <removed-workspace-name>...
jj status
jj log --all
```

In either route, deleting `.cscs/` removes only POC state. Source files, Git
commits, branches (including `cscs/changes/*`), tags, and the `.git/` object
database remain intact and usable.

## Development

```sh
npm run typecheck
npm run lint
npm test
```
