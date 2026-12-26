# The Watcher

**The Watcher**, formerly Mr. President, is a solo browser game. You are an unseen god over a living world that runs itself. Spend Influence to bend it: whisper to leaders, turn wars, spread faiths, move borders. Begin in any year from 1800 to today, or play a historical timeline, and compare your world with what really happened. Visitors can watch a public world without signing in.

## Run locally

Use Node 24 or newer. Run `npm ci` and `npm run dev`, then follow the local URL printed by Wrangler. Sign in as `Admin` to open a disposable local world. Any other local name gives you a private world. The local login route accepts only loopback requests with the development environment flag enabled.

Run `npm test` for the automated tests. Run `npm run build` to regenerate the browser bundle and the server's compact map index.

## Open in Antigravity

In Google Antigravity, choose **New Project → Add Folder**, select the existing `Mr President` folder, choose **Create**, and use **Local** mode. The project guide in [AGENTS.md](AGENTS.md) describes local testing, source files, and the existing Cloudflare deployment. [Google Antigravity setup guide](https://antigravity.google/docs/getting-started)

## Cloudflare

The production Worker keeps each player's worlds in a SQLite Durable Object of their own, and the visitors' world in another. A five-minute Cloudflare Cron Trigger moves the visitors' world; private worlds move by alarms. Copy `wrangler.jsonc.example` to `wrangler.jsonc`, set your `GAME_ORIGIN` and `GOOGLE_CLIENT_ID`, and deploy with `npm run deploy`. Configure these values on the production Worker:

| Setting | Purpose |
| --- | --- |
| `ADMIN_EMAIL` | Worker secret for the administrator's Google account email (`wrangler secret put ADMIN_EMAIL`). |
| `SESSION_SECRET` | Random private signing key. Keep it stable across deployments. |
| `GOOGLE_CLIENT_ID` | Google web client ID with the exact production origin registered under Authorized JavaScript origins. Google issues ID tokens without a client secret in this flow. |

The administrator can announce news in the visitors' world, change its speed or replace it under **Admin**. `/api/health` reports whether sign-in is configured.

## History and simulation

The atlas has 20 dated references for starts before 2020. Years between references use the latest preceding map. New starts from 2020 onward use the 205-region modern atlas. Saved worlds keep their chosen map. The briefing shows sourced starting institutions, governing affiliations, population, religion and technology observations when available. Run `npm run history:audit` to measure coverage for every selectable start year. See [historical map sources](docs/history-sources.md) and [country profile sources](docs/institutions-sources.md).

Real leaders come from Wikidata. Run `node scripts/build-leaders.mjs --fetch` to bring them up to date.

## License

MIT. See [LICENSE](LICENSE). Historical map and dataset attributions remain under their respective upstream licenses in `public/data/`.
