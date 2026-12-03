## What and why

<!-- One or two sentences. Link the Linear issue if there is one. -->

## Checklist

- [ ] `npx turbo run typecheck lint test` passes (`--concurrency=1` on a small machine)
- [ ] Routing, auth, proxy or build-config change: `NODE_ENV=production npx turbo run build` passes
- [ ] Schema change: a dated file in `migrations/` is included and was the exact SQL applied
- [ ] New `app/api/**/route.ts`: starts with `// @route-kind:` and calls that kind's gate
- [ ] New env var: added to `docs/environment.md`, the app's `ENV.md`, and `turbo.json` if read at build time
- [ ] Docs updated in this change (`docs/CLEANUP.md` ticked if it fixes listed debt)

> Release note: the commit/PR title sets the version on merge to `main`. `feat` is minor,
> `fix`/`perf` is patch, `type!:` is major; `chore`/`docs`/`refactor` release nothing.
> Use `type(scope): summary`.
