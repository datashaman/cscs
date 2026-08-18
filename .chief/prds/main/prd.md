# Agent-Native Change-Set Source Control POC

**Status:** Ready for agent
**Artifact type:** Throwaway proof of concept
**Implementation language:** TypeScript
**Primary question:** Does an intent-aware change-set model provide a meaningfully better coordination workflow for parallel coding agents than branches and pull requests alone?

## Overview

Git and Git-hosting platforms record file states and commit history effectively, but they do not directly represent the information parallel coding agents need to coordinate: intent, active ownership, overlapping work, automatic checkpoints, dependencies, validation evidence, and readiness for review. Agents currently interact with source control through human-oriented command-line workflows — branches, staging areas, terminal output — and conflicts are discovered late.

The product hypothesis is that the native unit of agent work should be a **change set**, not a branch or commit. A change set combines intent, workspace state, claimed paths, checkpoints, evidence, dependencies, conflicts, and publication status. Git remains an interoperability format; Jujutsu provides the initial snapshot and history engine.

This POC builds a local TypeScript application that coordinates change sets for humans and coding agents, exposing a shared domain model through both an interactive terminal interface and a local stdio MCP server. It explicitly does **not** attempt to build a new version-control storage engine or a complete GitHub replacement. The POC is successful if a developer can run a two-agent scenario and clearly see that intent, claims, checkpoints, overlap warnings, and evidence improve coordination before merge time.

### Product Principles

1. **The agent API is canonical.** The terminal interface is a projection of the same service, not a separate implementation.
2. **A change set is the unit of work.** Git commits and branches are compatibility artifacts.
3. **Capture first, organize later.** Work should be checkpointed without requiring agents to curate history continuously.
4. **Coordination is explicit.** Active intent and claimed scope should be visible before changes collide.
5. **Claims are advisory in the POC.** Overlap produces warnings and recorded conflicts, not hard locks.
6. **Evidence belongs to a checkpoint.** A test result must identify the exact source state it validated.
7. **Existing tools must keep working.** Jujutsu and Git provide the initial compatibility boundary.
8. **The prototype is disposable.** It should optimize for learning, not production completeness.

### Actors

- **Developer:** Starts, inspects, coordinates, and reviews work.
- **Coding agent:** Creates a workspace, claims scope, edits code, checkpoints work, records evidence, and submits a change.
- **Reviewer:** Evaluates intent, implementation state, overlaps, and evidence.
- **POC evaluator:** Runs the scripted scenario and decides which concepts deserve production investment.

## User Stories

### US-001: Initialize against a local Git repository
**Status:** done
**Priority:** 1
**Description:** As a developer, I want to initialize the POC against a local Git repository, so that I can evaluate it on familiar source code.

**Acceptance Criteria:**
- [x] Init command accepts a path to an existing local Git repository
- [x] A preflight check verifies Node.js, Git, and Jujutsu are installed, with direct setup guidance when any dependency is missing
- [x] Init succeeds without modifying the target repository's tracked history

### US-002: Colocated Jujutsu repository on init
**Status:** done
**Priority:** 2
**Description:** As a developer, I want initialization to create or recognize a colocated Jujutsu repository, so that Git interoperability is preserved.

**Acceptance Criteria:**
- [x] If no `.jj` directory exists, init creates a colocated Jujutsu repo backed by the existing Git repo
- [x] If a `.jj` directory already exists, init recognizes and reuses it without error
- [x] Git-compatible references remain readable by plain Git tooling after init

### US-003: Clearly disposable prototype data
**Status:** done
**Priority:** 3
**Description:** As a developer, I want all prototype data clearly identified as disposable, so that I can remove it safely after evaluation.

**Acceptance Criteria:**
- [x] All POC-owned metadata (SQLite DB, workspaces, state) lives under one clearly named prototype-owned directory
- [x] README documents the disposable nature and location of this directory
- [x] A reset command removes only prototype-owned paths, never source repository content

### US-004: Begin a change set with intent
**Status:** done
**Priority:** 4
**Description:** As a coding agent, I want to begin a change set with a concise intent, so that other participants understand what I am trying to accomplish.

**Acceptance Criteria:**
- [x] `begin_change` (MCP) and the equivalent terminal action accept an actor and an intent string
- [x] Intent is stored and displayed alongside the change set in all views
- [x] Empty or missing intent is rejected with a clear error

### US-005: Stable change-set ID
**Status:** done
**Priority:** 5
**Description:** As a coding agent, I want the system to assign a stable change-set ID, so that later operations can reference my work unambiguously.

**Acceptance Criteria:**
- [x] Every new change set receives a unique, stable ID at creation
- [x] The ID is returned in the creation response and usable in all subsequent operations
- [x] IDs are never reused after a change set is abandoned or submitted

### US-006: Isolated workspace from a base revision
**Status:** done
**Priority:** 6
**Description:** As a coding agent, I want an isolated workspace created from a named base revision, so that my edits do not disturb another participant's working copy.

**Acceptance Criteria:**
- [x] Beginning a change creates an isolated Jujutsu workspace from the specified (or default) base revision
- [x] Concurrent workspaces for different change sets do not share working-copy state
- [x] Workspace creation failures produce a recoverable domain-facing error

### US-007: Structured workspace details
**Status:** done
**Priority:** 7
**Description:** As a coding agent, I want workspace details returned as structured data, so that I do not need to scrape terminal output.

**Acceptance Criteria:**
- [x] Workspace name, path, base revision, and current change/commit IDs are returned as structured JSON from MCP tools
- [x] No workspace information is available only via free-text terminal output

### US-008: Claim repository paths
**Status:** done
**Priority:** 8
**Description:** As a coding agent, I want to claim one or more repository paths, so that other participants can see my intended editing scope.

**Acceptance Criteria:**
- [x] `claim_paths` accepts one or more repository-relative paths for a given change set
- [x] Claimed paths are persisted and visible in change-set state
- [x] Claims are repository-relative and rejected if they escape the repository root (via `..`, symlinks, or absolute paths)

### US-009: File and directory claim scopes
**Status:** done
**Priority:** 9
**Description:** As a coding agent, I want claims to support both individual files and directory scopes, so that ownership can match the task.

**Acceptance Criteria:**
- [x] A claim may target a single file or a directory
- [x] Directory claims are treated as covering all descendants
- [x] A file claim correctly overlaps an existing ancestor-directory claim
- [x] Paths are normalized consistently (separators, redundant leading/trailing slashes) before comparison

### US-010: Immediate overlap warning
**Status:** done
**Priority:** 10
**Description:** As a coding agent, I want to be warned immediately when my claim overlaps an active change, so that I can coordinate before making incompatible edits.

**Acceptance Criteria:**
- [x] Submitting a claim that intersects another active change's claim returns an overlap warning synchronously
- [x] The overlap identifies the other change set and the intersecting scope
- [x] The claim still succeeds (advisory, non-blocking) per the POC's claim policy
- [x] Overlap detection covers exact, ancestor, and descendant overlap, and ignores closed (submitted/accepted/abandoned) changes by default

### US-011: Inexpensive non-overlapping claims
**Status:** done
**Priority:** 11
**Description:** As a coding agent, I want non-overlapping claims to proceed without intervention, so that parallelism remains inexpensive.

**Acceptance Criteria:**
- [x] Claims with no active intersection succeed with no warning and no extra confirmation step
- [x] No workflow penalty is imposed on non-overlapping claims

### US-012: Inspect active changes and claims
**Status:** done
**Priority:** 12
**Description:** As a developer, I want to inspect all active changes and claims, so that I can understand concurrent work at a glance.

**Acceptance Criteria:**
- [x] `inspect_change_state` (repository-level) returns all active change sets and their claims
- [x] Terminal interface renders the same information in a human-readable view

### US-013: Actionable overlap records
**Status:** done
**Priority:** 13
**Description:** As a developer, I want overlap records to name both change sets and the intersecting scope, so that the warning is actionable.

**Acceptance Criteria:**
- [x] Each overlap record includes both change-set IDs and the exact overlapping path scope
- [x] Overlap records are queryable independent of which change set is currently selected

### US-014: Checkpoint captures workspace state
**Status:** done
**Priority:** 14
**Description:** As a coding agent, I want my workspace state captured when I checkpoint, so that my progress is recoverable without manually staging files.

**Acceptance Criteria:**
- [x] `checkpoint_change` snapshots the current workspace via Jujutsu without requiring manual staging
- [x] The resulting checkpoint records the Jujutsu change ID and commit ID

### US-015: Checkpoint summary reflects intent
**Status:** done
**Priority:** 15
**Description:** As a coding agent, I want to summarize a checkpoint in terms of accomplished work, so that history reflects intent rather than raw edits.

**Acceptance Criteria:**
- [x] Checkpoint creation accepts a human-readable summary string
- [x] Summary is required and displayed in the checkpoint timeline

### US-016: Checkpoint linked to Jujutsu identifiers
**Status:** done
**Priority:** 16
**Description:** As a coding agent, I want each checkpoint linked to its Jujutsu change or commit identifier, so that it can be reproduced and exported.

**Acceptance Criteria:**
- [x] Every checkpoint record stores the exact Jujutsu change ID and commit ID at capture time
- [x] These identifiers are sufficient to re-locate the exact snapshot later via the repository adapter, even if Jujutsu later rewrites the underlying commit

### US-017: Chronological checkpoint timeline
**Status:** done
**Priority:** 17
**Description:** As a developer, I want to see a chronological checkpoint timeline for each change, so that I can understand how the work evolved.

**Acceptance Criteria:**
- [x] Change-set state includes an ordered list of checkpoints with timestamps and summaries
- [x] Terminal view renders this timeline for the selected change

### US-018: Attach validation evidence
**Status:** done
**Priority:** 18
**Description:** As a coding agent, I want to attach test, lint, build, security, screenshot, or manual-review evidence, so that readiness is machine-readable.

**Acceptance Criteria:**
- [x] `attach_evidence` accepts type (`test`, `lint`, `build`, `security`, `screenshot`, `manual`), label, outcome, method/command, and concise output
- [x] Evidence is linked to a specific checkpoint ID, not just the change set

### US-019: Evidence tied to outcome and checkpoint
**Status:** done
**Priority:** 19
**Description:** As a coding agent, I want evidence to record its outcome and checkpoint, so that stale validation cannot silently approve newer code.

**Acceptance Criteria:**
- [x] Evidence outcome is one of `passed`/`failed` and stored immutably once recorded
- [x] Creating a new checkpoint marks prior evidence as stale for submission purposes

### US-020: Distinguish evidence freshness for review
**Status:** done
**Priority:** 20
**Description:** As a reviewer, I want failed and stale evidence clearly distinguished from passing current evidence, so that I can judge readiness correctly.

**Acceptance Criteria:**
- [x] Change-set summary and terminal view distinguish passing-current, failed, and stale evidence
- [x] Submission gate logic only counts passing evidence attached to the latest checkpoint

### US-021: Reject submission without a checkpoint
**Status:** done
**Priority:** 21
**Description:** As a coding agent, I want submission rejected when no checkpoint exists, so that empty or unrecorded work cannot be reviewed.

**Acceptance Criteria:**
- [x] `submit_change` on a change set with zero checkpoints fails with a clear, recoverable error
- [x] No Git-compatible export occurs on this rejection path

### US-022: Reject submission without passing evidence
**Status:** done
**Priority:** 22
**Description:** As a coding agent, I want submission rejected when no current passing evidence exists, so that unvalidated work is not presented as ready.

**Acceptance Criteria:**
- [x] `submit_change` fails when no passing evidence is attached to the latest checkpoint
- [x] The rejection message states what evidence is missing or stale

### US-023: Report unresolved overlaps at submission
**Status:** done
**Priority:** 23
**Description:** As a coding agent, I want unresolved overlaps reported during submission, so that coordination debt remains visible.

**Acceptance Criteria:**
- [x] Submission response includes any active overlaps involving the change set
- [x] Overlaps are reported prominently but do not block submission under the initial (advisory) policy

### US-024: Distinguish warnings from blocking conditions
**Status:** done
**Priority:** 24
**Description:** As a developer, I want the POC to distinguish warnings from blocking conditions, so that its policy can be evaluated explicitly.

**Acceptance Criteria:**
- [x] Submission responses and terminal output clearly label each condition as blocking or advisory
- [x] README documents which conditions block vs. warn, and that this is a deliberate, revisitable policy choice

### US-025: Rich submission summary for reviewers
**Status:** done
**Priority:** 25
**Description:** As a reviewer, I want a submitted change summarized by intent, claims, checkpoints, evidence, dependencies, and conflicts, so that review begins with useful context.

**Acceptance Criteria:**
- [x] Submitted change-set state includes intent, claims, checkpoint history, evidence, dependencies, and overlap/conflict records in one structured summary
- [x] This summary is available via both MCP (`inspect_change_state`) and the terminal interface

### US-026: Git-compatible export on submission
**Status:** done
**Priority:** 26
**Description:** As a developer, I want a submitted change exported through the Git compatibility layer, so that existing Git tools can inspect it.

**Acceptance Criteria:**
- [x] On successful submission, the repository adapter creates or updates a namespaced Git-compatible reference derived from the change-set ID
- [x] The exported reference is visible via plain `git log`/`git show` without any POC tooling
- [x] The exact Jujutsu command syntax used is selected against the installed version rather than hard-coded

### US-027: Interactive terminal renders full relevant state
**Status:** done
**Priority:** 27
**Description:** As a developer, I want an interactive terminal interface that renders the complete relevant state after every action, so that I can feel how the state model behaves.

**Acceptance Criteria:**
- [x] Terminal clears and re-renders after every action, showing: selected change, all active changes/intents, claims/overlaps, latest checkpoints, evidence freshness, submission eligibility, and available keyboard actions
- [x] Terminal calls only the coordination service — no business logic is duplicated in the terminal layer

### US-028: Dedicated MCP tool per lifecycle action
**Status:** done
**Priority:** 28
**Description:** As a coding agent, I want dedicated MCP tools for each lifecycle action, so that tool selection and validation remain predictable.

**Acceptance Criteria:**
- [x] Exactly six tools are exposed: `inspect_change_state`, `begin_change`, `claim_paths`, `checkpoint_change`, `attach_evidence`, `submit_change`
- [x] Each tool has a tight Zod input schema, description, and title

### US-029: Separated and annotated read/write MCP operations
**Status:** done
**Priority:** 29
**Description:** As a coding agent, I want read-only and mutating MCP operations separated and annotated, so that hosts can apply appropriate permissions.

**Acceptance Criteria:**
- [x] `inspect_change_state` is annotated read-only
- [x] Mutating tools carry correct destructive/idempotent/open-world annotations per MCP conventions

### US-030: Structured results with recovery guidance
**Status:** done
**Priority:** 30
**Description:** As a coding agent, I want structured JSON results containing IDs and recovery guidance, so that I can continue after successful or failed operations.

**Acceptance Criteria:**
- [x] Every MCP mutation returns the affected change-set ID and an updated state summary as JSON text
- [x] Every MCP error includes guidance on how to recover or discover valid IDs

### US-031: Deterministic two-agent demonstration
**Status:** done
**Priority:** 31
**Description:** As a POC evaluator, I want a deterministic two-agent demonstration, so that I can observe both successful parallelism and an overlap case quickly.

**Acceptance Criteria:**
- [x] A single command runs the full scripted scenario (Agents A and B) start to finish, deterministically
- [x] The scenario asserts overlap detection occurred and fails fast if it did not

### US-032: Demonstration shows blocked submission and remediation
**Status:** done
**Priority:** 32
**Description:** As a POC evaluator, I want the demonstration to show a blocked submission followed by successful remediation, so that the value of evidence gates is visible.

**Acceptance Criteria:**
- [x] Scenario includes at least one rejected submission (missing evidence) followed by a successful resubmission after evidence is attached
- [x] Scenario asserts both the rejection reason and the successful resubmission outcome

### US-033: One command each for prototype and demonstration
**Status:** done
**Priority:** 33
**Description:** As a POC evaluator, I want one command to launch the interactive prototype and one command to run the demonstration, so that setup friction does not obscure the product question.

**Acceptance Criteria:**
- [x] A documented package script launches the interactive terminal prototype
- [x] A separate documented package script runs the deterministic scenario end-to-end

### US-034: Documented reset operation
**Status:** done
**Priority:** 34
**Description:** As a developer, I want a documented reset operation, so that I can repeat the experiment from a clean state.

**Acceptance Criteria:**
- [x] A reset command/script removes all prototype-owned state (SQLite DB, workspaces) without touching the source repository
- [x] README documents the exact reset command and what it deletes

### US-035: Documented route back to plain Git
**Status:** done
**Priority:** 35
**Description:** As a developer, I want a documented route back to plain Git, so that adopting the POC never traps repository history.

**Acceptance Criteria:**
- [x] README documents how to inspect and continue working with the repository using only Git/Jujutsu after the POC is removed
- [x] Removing the POC's prototype directory leaves the source repository and its Git history fully intact and usable

## Core POC Scenario

The implementation must include a deterministic scenario with this sequence:

1. Initialize a small Git repository and colocated Jujutsu repository.
2. Agent A begins a change with the intent "Add passwordless authentication."
3. Agent A claims the authentication directory and creates a checkpoint.
4. Agent B begins a change with the intent "Refresh the session UI."
5. Agent B claims one authentication file and one UI directory.
6. The system records and displays the overlap with Agent A while permitting the claim.
7. Agent B checkpoints its work.
8. Agent B attempts submission without passing evidence and is rejected with a recoverable explanation.
9. Agent B records passing evidence against its current checkpoint and submits again successfully.
10. Agent A records passing evidence and submits successfully.
11. Both changes remain inspectable through Jujutsu, and the submitted result can be projected into Git-compatible references.
12. The final output displays the complete relevant state and a short list of observations for the evaluator.

## Global Acceptance Criteria

These apply across the project as a whole, in addition to the per-story criteria above:

1. The project installs and runs on a documented Node.js version with one package-manager workflow.
2. A preflight check verifies Node.js, Git, and Jujutsu and provides direct setup guidance when any dependency is missing.
3. The domain lifecycle can be driven through both the interactive terminal and MCP without duplicating business rules.
4. Beginning a change creates a stable ID, records intent and actor, identifies the base revision, and creates an isolated Jujutsu workspace.
5. Path claims are normalized consistently and detect exact, ancestor, and descendant overlap.
6. Overlap detection ignores closed changes and reports every active conflicting change.
7. A checkpoint captures the current Jujutsu revision plus a human-readable summary and timestamp.
8. Evidence references a specific checkpoint and records type, command or method, outcome, and concise output.
9. Evidence becomes stale when a newer checkpoint is created.
10. Submission fails without a checkpoint or current passing evidence.
11. Submission reports unresolved overlaps explicitly; the initial policy may treat them as warnings, but the behavior must be documented and visible.
12. Every MCP mutation returns the affected change-set ID and updated state summary.
13. Every MCP error explains how the caller can recover or discover valid IDs.
14. MCP tools have tight schemas, descriptions, titles, and read-only/destructive/idempotent/open-world annotations.
15. The scripted two-agent scenario completes without manual data editing and demonstrates the expected overlap and evidence gate.
16. The TypeScript project passes static typechecking.
17. Runtime state and generated workspaces can be reset without touching source repository content outside the prototype-owned area.
18. The README states the question being tested, the run commands, the limitations, and how to record the final verdict.

## Implementation Decisions

### Runtime and dependencies

- Use TypeScript on Node.js.
- Use the repository's existing package manager if one exists; otherwise use npm.
- Use SQLite for local disposable metadata. Prefer the Node built-in SQLite API when the selected Node version supports it reliably; otherwise use a minimal well-maintained SQLite package.
- Use the official Model Context Protocol TypeScript SDK.
- Use Zod schemas for MCP inputs.
- Run Jujutsu through a narrow process adapter. Do not embed or reimplement Jujutsu internals.
- Use Git only for initialization, interoperability verification, and exported references.
- Do not call an LLM or require an AI-provider API key.

### Deep modules

#### Change-set domain module

Encapsulate the lifecycle and invariants behind a small interface. It owns: change creation and stable IDs; status transitions; path normalization and overlap detection; checkpoint registration; evidence freshness; submission eligibility; domain events and recoverable errors. This module must not know about terminal rendering, MCP, SQLite, Git, Jujutsu processes, or filesystem layout.

#### Repository adapter

Encapsulate all Jujutsu and Git process calls. It owns: preflight/version detection; repository initialization or discovery; isolated workspace creation; workspace snapshot/checkpoint resolution; change and commit identifier lookup; Git-compatible publication/export; safe cleanup limited to prototype-owned workspaces. All commands must use argument arrays rather than interpolated shell strings. Command failures must be converted into concise domain-facing errors.

#### Persistence adapter

Encapsulate SQLite storage and migrations. It owns durable prototype records for: repositories; change sets; claims; checkpoints; evidence; overlaps or conflicts; lifecycle events. The database must live under a clearly named prototype-owned directory and be safe to delete during reset.

#### Coordination service

Provide the application-facing operations used by both terminal and MCP interfaces. It coordinates the domain, persistence, repository adapter, and filesystem ownership boundaries. No business rule should be implemented only in an interface layer.

#### Terminal prototype

Provide a lightweight interactive terminal interface. It must clear and re-render after every action, showing: selected change; all active changes and their intent; claims and overlaps; latest checkpoints; evidence freshness; submission eligibility; available keyboard actions. The terminal is intentionally disposable; the coordination service and domain module are the potentially reusable parts.

#### MCP server

Provide a local stdio server with one tool per action. Expose no more than the following initial tools:

- `inspect_change_state`: Read repository-level or individual change-set state.
- `begin_change`: Create a change set and isolated workspace.
- `claim_paths`: Add advisory path claims and return overlaps.
- `checkpoint_change`: Snapshot the workspace and register the resulting revision.
- `attach_evidence`: Attach validation evidence to a checkpoint.
- `submit_change`: Evaluate gates, export the submitted state, and transition status.

Read and write operations must remain separate. Every tool returns JSON text for compatibility; structured MCP output may be added when it does not complicate the prototype.

### State model

A change set must contain at least: stable ID; actor ID or name; intent; repository ID; base revision; workspace name and path; current Jujutsu change and commit IDs; lifecycle status; claimed path scopes; ordered checkpoints; evidence records; active overlap records; creation and update timestamps.

Initial lifecycle statuses are:

- `active`
- `submitted`
- `accepted` (representable but not required in the primary scenario)
- `abandoned` (representable for cleanup, but no polished workflow required)

### Claim and overlap semantics

- Normalize path separators and remove redundant leading or trailing separators.
- Treat a directory claim as overlapping its descendants.
- Treat an individual file claim as overlapping an existing ancestor-directory claim.
- Claims are repository-relative and must not escape the repository root.
- Claims from the same change set may be coalesced.
- Claims belonging to submitted, accepted, or abandoned changes do not create new active-work warnings unless explicitly configured.
- The POC records overlap but does not prevent editing.

### Checkpoint semantics

- A checkpoint represents the exact workspace state after Jujutsu has snapshotted it.
- Creating a checkpoint records the Jujutsu change ID, commit ID, summary, timestamp, and optionally touched paths.
- Creating a new checkpoint makes prior evidence stale for submission purposes.
- Checkpoints are append-only metadata even if Jujutsu later rewrites the underlying commit; the adapter must retain enough identity information to explain the relationship.

### Evidence semantics

Evidence types initially include: `test`, `lint`, `build`, `security`, `screenshot`, `manual`. Every evidence record contains a checkpoint ID, type, label, outcome, method or command, concise output, and timestamp. Initial outcomes are `passed` and `failed`. Only passing evidence attached to the latest checkpoint satisfies the submission gate.

### Submission policy

Submission requires: at least one checkpoint; at least one passing evidence record attached to the latest checkpoint; a valid current Jujutsu revision.

Active overlaps are reported prominently but remain non-blocking in the first POC. This policy is deliberate: the experiment should reveal whether users want advisory coordination or hard exclusion.

On submission, the repository adapter creates or updates a namespaced Git-compatible reference derived from the change-set ID. The exact Jujutsu command syntax should be selected against the installed version rather than hard-coded from this PRD.

### Persistence schema

Use normalized tables rather than storing the entire state as one opaque JSON blob. Foreign keys should express change-to-claim, change-to-checkpoint, checkpoint-to-evidence, and change-to-overlap relationships. Flexible diagnostic details may be stored as JSON where normalization adds no learning value.

Schema migrations may be a single prototype version. Production migration infrastructure is unnecessary.

### Safety boundaries

- Never delete or reset the user's repository.
- Cleanup may remove only paths created under the prototype's own state/workspace directory.
- Resolve and validate filesystem paths before creating or removing workspaces.
- Reject repository-relative paths that escape through `..`, symlinks, or absolute-path input.
- MCP tools operate only on repositories explicitly initialized with the POC.
- Runtime logging goes to stderr so it cannot corrupt the MCP stdio protocol.

### Run interface

Provide these top-level workflows through package scripts or equivalent task-runner commands:

- Launch the interactive terminal prototype.
- Run the deterministic two-agent demonstration.
- Start the local MCP stdio server.
- Run static typechecking.
- Reset disposable prototype state safely.

The README must show the exact commands chosen by the implementation.

## Testing Decisions

This is throwaway prototype code, so do not build a comprehensive automated test suite. Validate external behavior through:

- Strict TypeScript typechecking.
- A deterministic scripted two-agent scenario covering the complete core flow.
- MCP Inspector or an equivalent local MCP client exercising every tool once.
- Manual terminal interaction to verify that the full relevant state is visible after every action.
- A Git/Jujutsu interoperability check proving that submitted work remains visible through both systems.
- A cleanup check proving that reset removes only prototype-owned data.

The scripted scenario should fail fast when an expected observation is absent. It must check overlap detection, evidence staleness, submission rejection, successful resubmission, and Git-compatible export. It should assert observable outcomes rather than private implementation details.

If the POC is promoted into a production project, the first retained automated tests should target the change-set domain module and repository adapter because they contain the critical invariants and process-boundary behavior.

## Out of Scope

- A new object database or replacement for Git's storage format.
- Implementing Jujutsu semantics in TypeScript.
- A custom virtual filesystem, FUSE mount, or real copy-on-write filesystem.
- Remote or multi-machine synchronization.
- Decentralized hosting, federation, or peer-to-peer replication.
- A web forge, pull-request UI, issue tracker, or social graph.
- IDE extensions.
- Authentication, authorization, teams, or organization management.
- Per-file access control or mixed public/private repository contents.
- Secret storage or environment-variable distribution.
- Semantic or AST-aware merging.
- Automatic conflict resolution.
- Hard path locks.
- Production-grade migrations, backup, recovery, telemetry, or observability.
- CI-provider integration.
- Running validation commands automatically on behalf of the agent; the POC records supplied evidence.
- Rich MCP widgets, elicitation, remote HTTP transport, or MCP packaging for distribution.
- GitHub, GitLab, or Forgejo API integration.
- Production security review or sandboxing untrusted repository code.
- Performance optimization for monorepos or large binary files.

## Evaluation Questions

After using the POC, record answers to these questions before keeping any implementation:

1. Did intent plus claims expose useful coordination information earlier than Git would have?
2. Were advisory overlaps helpful, noisy, or insufficient?
3. Did the change-set abstraction feel clearer than branches for parallel agents?
4. Did checkpoint-linked evidence improve confidence or merely add ceremony?
5. Did Jujutsu remove enough staging and history-management friction to justify the adapter?
6. Could an agent complete the workflow entirely through structured MCP tools without parsing CLI output?
7. Which data belonged in source control, and which belonged in the coordination database?
8. Should overlaps block submission, require acknowledgment, or remain informational?
9. Which part of the prototype should become the first durable module?
10. Should the prototype be deleted, iterated once more, or absorbed into a production architecture?

## Further Notes

- The POC is designed for one developer or a small team on a single machine.
- Local stdio MCP is intentional for the prototype because the tools touch local repositories and workspaces. A distributable version would likely become an MCP bundle or a signed local application.
- Jujutsu is selected as the first backend because it already provides working-copy-as-commit behavior, operation history, automatic rebasing, and Git compatibility. The coordination model must remain behind an adapter so another backend can be evaluated later.
- The most important artifact is the evaluation verdict, not the prototype code. Store that verdict in a short notes document before deleting or promoting the POC.
- If implementation reveals that the Jujutsu adapter dominates the work, reduce scope rather than hiding backend behavior behind mocks. The POC must exercise a real workspace and real snapshot at least once.
