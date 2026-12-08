# @mcloud/verticals

What kind of site a store is. There is one vertical, `VERTICALS.shop`: the default pages and
sections for a new store, and the settings navigation (`sectionsFor()` in `nav.ts`).

`getVertical(type)` always returns the shop, whatever `stores.type` holds.

Tests: `npm test -w @mcloud/verticals`.
