# Mr. President

Mr. President is a browser strategy game with one shared world. The administrator picks a year from 1800 through the current year. Players claim unoccupied countries, and AI runs the rest. The calendar runs at 12× real time, giving a four-year term about 122 real days.

## Run locally

Use Node 24 or newer. Run `npm ci` and `npm run dev`, then follow the local URL printed by Wrangler. Sign in as `Admin` to open a disposable local world. Use a second browser profile and a different local name to test multiplayer. The local login route accepts only loopback requests with the development environment flag enabled.

Run `npm test` for world, domestic, and diplomacy tests. Run `npm run build` to regenerate the browser bundle and the server's compact map index.

## Open in Antigravity

In Google Antigravity, choose **New Project → Add Folder**, select the existing `Mr President` folder, choose **Create**, and use **Local** mode. The project guide in [AGENTS.md](AGENTS.md) describes local testing, source files, and the existing Cloudflare deployment. [Google Antigravity setup guide](https://antigravity.google/docs/getting-started)

## Cloudflare

The production Worker uses a single SQLite Durable Object for the world. A one-minute Cloudflare Cron Trigger settles offline progress, country leases, and ongoing wars. Copy `wrangler.jsonc.example` to `wrangler.jsonc`, set your `GAME_ORIGIN` and `GOOGLE_CLIENT_ID`, and deploy with `npm run deploy`. Configure these values on the production Worker:

| Setting | Purpose |
| --- | --- |
| `ADMIN_EMAIL` | Worker secret for the administrator's Google account email (`wrangler secret put ADMIN_EMAIL`). |
| `SESSION_SECRET` | Random private signing key. Keep it stable across deployments. |
| `GOOGLE_CLIENT_ID` | Google web client ID with the exact production origin registered under Authorized JavaScript origins. Google issues ID tokens without a client secret in this flow. |
| `GMAIL_WAR_RELAY_URL` | Optional Apps Script web app URL for sending in-game declarations from the owner's Gmail account. |
| `RESEND_API_KEY` | Optional private key if using Resend for game email. |
| `WAR_EMAIL_FROM` | Verified Resend sender, required only when using Resend. |

The configured administrator signs in and chooses the start year under **Admin** when setting up an empty world. Resetting a live world replaces the country claims, progress, wars, and announcements. `/api/health` reports whether sign-in and email have the required configuration. Local development simulates war email without sending it externally. In production, declarations against human players require a configured email provider. Fighting waits for the provider to accept the alert. Failed alerts retry, and declarations are cancelled if the email cannot be sent.

For Gmail delivery, deploy `scripts/mr-president-war-mail.gs` as an Apps Script web app that runs as the chosen sender. Allow unauthenticated requests at the web-app layer. The relay accepts a notice only when the game's Worker verifies its short-lived signature, and sends a fixed war notice to the recipient in that signed payload. The script limits itself to 20 messages per day and respects Gmail's remaining quota. Set the resulting `/exec` URL as `GMAIL_WAR_RELAY_URL` on Mr. President's Worker. The game sends through the relay when configured and uses Resend otherwise.

## History and simulation

The atlas has 20 dated references for starts before 2020. Years between references use the latest preceding map. New starts from 2020 onward use the 205-region modern atlas. Saved worlds keep their chosen map. The briefing shows sourced starting institutions, governing affiliations, population, religion and technology observations when available. Run `npm run history:audit` to measure coverage for every selectable start year. See [historical map sources](docs/history-sources.md) and [country profile sources](docs/institutions-sources.md).

## License

MIT. See [LICENSE](LICENSE). Historical map and dataset attributions remain under their respective upstream licenses in `public/data/`.
