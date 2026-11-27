# 2026-11-27: org Overview redesign

**What was tested.**
- Fixture preview of the Overview in five states (busy, clear, empty, member, error) at 390 px and 1440 px, light and dark. Fixture amounts, orders and balances are invented; the store names are real merchants already named in the repo.
- The real `/org` page, signed in, at phone and desktop width, light and dark. Those shots are not committed: they show a real person's email and business data. The real page was checked and looked as the fixtures do.

| Command | Result |
|---|---|
| `npx turbo run typecheck lint test --concurrency=1` | pass, 18/18 tasks; lint 0 errors (web 83 warnings, storefront 125, baseline) |
| `NODE_ENV=production npx turbo run build --filter=@mcloud/web --filter=@mcloud/storefront --concurrency=1` | pass, 2/2 tasks (web and storefront) |

**Key checks.**
- Needs-you comes first on a phone (`task6-busy-390-light.png`).
- Error state shows the warning notice and never "All clear" (`task6-error-390-light.png`).
- A member sees no wallet (`task6-member-390-light.png`).
- Renewal top-up rounds up: KES 2,793 for Pro with a KES 2 balance.
- Order links carry `?filter=`.
- Wallet pill and avatar fallback verified after hydration, on the real signed-in page (not visible in the committed fixture shots).

| Shot | State |
|---|---|
| `task6-busy-390-light.png` | busy, phone, light |
| `task6-busy-1440-dark.png` | busy, desktop, dark |
| `task6-clear-390-light.png` | all clear, phone |
| `task6-empty-1440-light.png` | no stores yet, desktop |
| `task6-member-390-light.png` | member role, no wallet |
| `task6-error-390-light.png` | data error, warning notice |
