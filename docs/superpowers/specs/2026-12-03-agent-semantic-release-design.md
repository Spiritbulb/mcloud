# Server agent on semantic-release: design

Date: 2026-12-03. Status: draft for review.

## Why

`main` cuts platform releases with semantic-release (`.releaserc.json`, the `release` job in `ci.yml`): versions
and tags come only from conventional commits. The server agent is still released by pushing a
`server-agent-v*` tag by hand (`.github/workflows/server-agent-release.yml`), which breaks that rule. Once
`staging` merges to `main`, agent commits would also bump the platform's `v*` version and fill its release notes.
This must be fixed before that merge (`docs/CLEANUP.md`, "Agent release joins semantic-release").

## Goals

- Agent versions and `server-agent-v*` tags come only from semantic-release, from commits that touch the agent.
- Platform versions (`v*`) ignore agent-only commits.
- **Pre-releases on `staging`** (Bentley's choice): a push to `staging` that changes the agent cuts
  `server-agent-vX.Y.Z-rc.N`; merging to `main` cuts `server-agent-vX.Y.Z`. Agent changes are tested on reverb
  before they reach `main`, as 0.4.0 was.
- The agent binary is built, hashed and attached to the release in the same workflow run that creates the tag
  (a tag pushed with `GITHUB_TOKEN` does not trigger another workflow).
- The platform keeps pinning the release hash (`AGENT_RELEASE` in `apps/web/lib/server-agent/agent-cloud-init.ts`);
  that pin is what refuses a tampered asset. The release opens a PR that bumps it, instead of a hand edit.

## Non-goals

- Changing how the platform's own `v*` releases work, beyond ignoring agent commits.
- Releasing the relay Worker (`tools/agent-relay`); it is deployed with wrangler and has no version tag.
- Platform pre-releases on `staging`.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Two semantic-release configs in the repo, sharing a small **local plugin** that filters the commit list by the paths each commit touches before handing it to the standard analyzer and notes generator. | No new dependency for path filtering; the rule is ~40 lines we own and test. |
| B | `semantic-release-monorepo` / `multi-semantic-release`. | Built for npm packages (needs a `package.json` per package, runs from its directory); the agent is Go. More dependency for less fit. |

Versions on `staging` pre-releases vs `main` only: Bentley chose pre-releases on `staging`.

## Design

### Commit filtering

`scripts/release/scoped-commits.cjs`, a semantic-release plugin with `analyzeCommits` and `generateNotes`
that wrap `@semantic-release/commit-analyzer` and `@semantic-release/release-notes-generator` (same
`conventionalcommits` preset). Options: `include: string[]` and/or `exclude: string[]` path prefixes. For each
commit it reads the files changed (`git diff-tree --no-commit-id --name-only -r <hash>`, root commits included)
and keeps the commit when:

- `include` is set: at least one file starts with an `include` prefix;
- `exclude` is set: at least one file starts with none of the `exclude` prefixes.

A commit that touches both the agent and the platform counts for both. Pure filtering logic in
`scripts/release/scoped-commits-logic.cjs` with a node:test sibling.

Agent paths: `tools/server-agent/`, `packages/agent-protocol/`.

### Configs

- **Platform** (`.releaserc.json`, unchanged otherwise): replace the analyzer and notes plugins with
  `scoped-commits` + `exclude: [agent paths]`. Branches stay `["main"]`.
- **Agent** (`tools/server-agent/release.config.cjs`, run with `npx semantic-release --extends
  ./tools/server-agent/release.config.cjs` from the repo root): `tagFormat: "server-agent-v${version}"`,
  `branches: ["main", { name: "staging", prerelease: "rc" }]`, `scoped-commits` + `include: [agent paths]`,
  `@semantic-release/exec` to build (`prepareCmd: tools/server-agent/build.sh ${nextRelease.version}`), and
  `@semantic-release/github` with the binary and its `.sha256` as assets (pre-releases are marked
  pre-release on GitHub automatically). The existing hand-made tags `server-agent-v0.2.0` … `v0.4.0` are the
  history semantic-release continues from.

### Workflow

`.github/workflows/server-agent-release.yml` changes from `on: push: tags` to `on: push: branches: [main,
staging]` with `paths:` limited to the agent paths and the release config/plugin. Steps: checkout with full
history, Go setup, `go vet` + `go test -race`, Node setup, `npm ci`, run the agent semantic-release, then — when
a release was made — open a PR against the same branch that sets `AGENT_RELEASE.version`, `url` and `sha256`
(computed from the asset just built). Concurrency group per branch, never cancelled mid-run.

The PR is opened with `GITHUB_TOKEN`, so CI does not run on it automatically; the PR body says so and the
change is three string literals guarded by `agent-cloud-init.test.ts`.

### Version comparison understands pre-releases

`isNewerVersion` (`packages/agent-protocol/src/update-offer.ts`) and `update.Newer` (Go,
`internal/update/update.go`) follow semver precedence for `X.Y.Z(-rc.N)`: `0.5.0-rc.1 > 0.4.0`,
`0.5.0-rc.2 > 0.5.0-rc.1`, `0.5.0 > 0.5.0-rc.9`, `0.5.0-rc.1 < 0.5.0`. Anything that isn't a version (`dev`) is
still never newer and older than any version. New rows in `VERSION_CASES` so both sides test the same table
through `vectors/update.json`. The version accepted in heartbeats (`VERSION` regex) already allows `-`.

### Removed

The manual tag path: the old workflow trigger, and the "Release process" steps in `docs/server-agent.md`
(rewritten for the new flow). `docs/CLEANUP.md` item ticked.

## Constraints

- Root `package.json` gains `@semantic-release/exec` (pinned like `semantic-release`); the agent build needs Go in
  the workflow, not in CI.
- `main` doesn't have `staging`'s 100 commits yet; this change lands on `staging` and reaches `main` with the
  merge. `.releaserc.json` and `ci.yml`'s `release` job exist only on `main` today, so this branch brings them
  over from `main` first (merge `origin/main` into `staging`).

## Left to the builder

- Exact PR-opening step (`gh pr create` vs `peter-evans/create-pull-request`), as long as it uses the run's
  token and a branch name per version.
- Whether `scoped-commits` caches `git diff-tree` results.
