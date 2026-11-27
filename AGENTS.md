# Mr. President project guide

This folder is ready to open in Google Antigravity in Local mode. Mr. President is a shared multiplayer historical strategy game. Cloudflare Workers hosts the site and a SQLite Durable Object named `shared-world-v1` stores the live campaign.

## Local development

- Use Node.js 24 and run `npm ci` from this folder.
- Run `npm test` for the automated suite and `npm run build` for the production bundle.
- Run `npm run dev` to use Wrangler's localhost environment. The local Admin sign-in lets you create a disposable test campaign.
- Work from `src/`, `public/`, `scripts/`, and `tests/`. The build generates `public/app.js` and `src/map-catalog.generated.mjs`.
- Keep `public/data/` and its source attributions with the project. Historical data loaders and source limitations are documented in `docs/`.

## Production

- The existing site is [Mr. President](https://mr-president.example.com/). Release approved changes to that Worker with the existing `wrangler.jsonc`.
- Preserve the active campaign and its Durable Object identity. A production reset replaces player claims, progress, alliances, wars, and announcements. Use local campaigns for reset testing.
- The one-minute Cloudflare schedule advances the game. The Gmail war-notice relay delivers player war declarations. Both operate without the owner's PC.
- Keep Google sign-in, session signing, and email credentials in Cloudflare or the relevant provider. Leave `.wrangler/`, dependency files in `node_modules/`, and local secret files out of transfers.
- After a release, verify `/api/health` and `/api/state` on the live Worker and check that the campaign ID remains the same.

## Code map

- `src/worker.mjs` owns routing, sessions, persistence, live connections, and the cloud tick.
- `src/storage.mjs` splits the saved campaign into `world_parts` rows so a save rewrites only what changed. A new top-level collection lands in the `core` row; a new country field that never changes during play belongs in `STATIC_NATION_FIELDS`. The single-row `world` table is a snapshot, refreshed after player decisions and at least every ten minutes, so an earlier release can be rolled back to. A snapshot newer than the rows takes precedence.
- `src/live-protocol.mjs` and `src/ui/live.mjs` deliver state changes over the `/api/live` WebSocket as hashed parts. `/api/state` polling remains the fallback.
- `src/features.mjs` registers the idle-loop, legacy, season, espionage, protection, and World Council systems in `src/features/`; their screens are in `src/ui/features/`.
- `src/world.mjs`, `src/domestic.mjs`, and `src/diplomacy.mjs` own game state and actions.
- `src/features/reputation.mjs` holds aggressor reputation, AI coalitions and the rare AI wars against players. AI governments declare on a player only through the `queueMail` callback passed to `advanceWorld`, so the 24-hour email warning is always sent.
- `scripts/geometry.mjs` computes each country's home territory, four sectors, label point and map colour at build time into `public/data/geometry/` and the server catalog. `src/sectors.mjs` orders a front's sectors by distance from the advancing side; saved holdings refer to sector numbers, so keep their west-to-east numbering stable.
- `src/features/war-advisor.mjs` queues each war's recommendations on `war.advice`; accepting one runs the matching action through `diplomacyAction`, so it costs and checks the same as a manual order. With the player's idle setting on, steps unanswered for 30 minutes are accepted, never peace or joining a war. `src/war-presence.mjs` keeps the small baseline behind the War Room's "since your last visit" line.
- `src/programs.mjs` defines the research branches, repeatable national programs and national doctrines. Their rules run in `src/domestic.mjs`.
- `src/client.mjs`, `public/index.html`, and `public/style.css` own the browser interface.
- `src/profiles.mjs` and the historical data modules provide dated starting conditions. Keep measured records distinct from game estimates.
