# Agent-Native Change-Set Source Control POC

A prototype exploring how parallel coding agents could coordinate through
source control: intent, active ownership, overlapping work, automatic
checkpoints, dependencies, validation evidence, and readiness for review —
on top of a Git repository colocated with Jujutsu.

## Status

Early-stage POC. Implemented so far:

- `cscs init <path>` — initializes the POC against an existing local Git
  repository. Runs a preflight check for Node.js, Git, and Jujutsu and
  reports direct setup guidance for anything missing. Never modifies the
  target repository's tracked history.
- `cscs reset <path>` — removes all prototype-owned state, leaving the
  source repository untouched.
- `cscs begin-change <path> --actor <actor> --intent <intent>` — begins a
  new change set with a concise intent, stored under `.cscs/`. Rejects a
  missing or empty actor/intent with a clear error.

## Usage

```sh
npm install
npm run cli -- init /path/to/existing/git/repo
```

## Prototype data

All state the POC owns — the SQLite database, Jujutsu workspaces, and any
other prototype metadata — lives under a single `.cscs/` directory created
inside the target repository by `cscs init`. This directory is entirely
disposable: nothing outside it is ever written to, and deleting it never
touches the source repository's Git or Jujutsu history.

To remove it, run:

```sh
npm run cli -- reset /path/to/existing/git/repo
```

This deletes only `.cscs/` inside the target repository. It never modifies
tracked files, Git history, or the Jujutsu repository.

## Development

```sh
npm run typecheck
npm run lint
npm test
```
