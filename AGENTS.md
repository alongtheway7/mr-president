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

- `src/worker.mjs` owns routing, sessions, persistence, and the cloud tick.
- `src/world.mjs`, `src/domestic.mjs`, and `src/diplomacy.mjs` own game state and actions.
- `src/client.mjs`, `public/index.html`, and `public/style.css` own the browser interface.
- `src/profiles.mjs` and the historical data modules provide dated starting conditions. Keep measured records distinct from game estimates.
