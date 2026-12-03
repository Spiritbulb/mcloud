# Contributing

Everything a contributor (human or AI agent) needs is in [AGENTS.md](AGENTS.md) (working rules,
security rules, known traps) and [docs/README.md](docs/README.md) (what to read before touching an area).

- **Setup:** [README.md](README.md#quick-start) and [docs/environment.md](docs/environment.md).
  Per-app variable names: `apps/*/ENV.md`.
- **Before a PR:** `npx turbo run typecheck lint test`. On a machine with under 8 GB of RAM add
  `--concurrency=1` and stop any dev server first.
- **Commits:** `type(scope): summary`. The type sets the released version (see AGENTS.md, "Working here").
- **Schema changes:** write the file in `migrations/` first, then apply that exact SQL.
- **Secrets:** never commit or paste values; names only.
