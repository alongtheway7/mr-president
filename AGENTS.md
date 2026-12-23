# Mr. President project guide

This folder is ready to open in Google Antigravity in Local mode. The Watcher (formerly Mr. President) is a solo game in which the player is an unseen god over a living historical world. Cloudflare Workers hosts the site and a SQLite Durable Object named `shared-world-v1` stores the live campaign.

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
- `src/features/living.mjs` runs the living world: AI leaders with traits, rising and falling fortunes, and the director that chooses events from `src/living-events.mjs`. The Worker switches it on with `enableLivingWorld`; `makeWorld` alone keeps the earlier rules, which most tests use. AI elections, laws and falls from power run in `governAlone` in `src/domestic.mjs`, and AI diplomacy by region in `advanceRegions` in `src/diplomacy.mjs`.
- `src/people.mjs` seats real people. `src/leaders-record.json` (built by `scripts/build-leaders.mjs`, with gaps filled in `scripts/leaders-by-hand.mjs`) says who led each country and when, who stood against them, and when they lived; `src/figures.mjs` lists famous people. Run the build with `--fetch` to bring in new leaders. The record is large, so only the server may import `people.mjs`; browser code reaches it through `REAL` in `src/leaders.mjs`. **Anyone alive today is `spared`**: no event may give them an invented crime, illness, death, or a trait such as corrupt. Use `c.who` in event texts that lay blame.
- `src/events.mjs` records events with a level (murmur, story, headline, epoch), countries and cause. `world.events` keeps the latest 200; the Worker copies every event to the `chronicle` table, read through `/api/chronicle` (`before`, `level`, `nation`, `limit`). Use the seeded helpers in `src/seeded.mjs` for chance in the living world, never `Math.random`.
- `node scripts/soak.mjs` runs worlds without players and reports how lively and stable they are. Run it after changing events, pacing or AI diplomacy.
- **The Watcher.** Each signed-in player is a god with a private world, in the Durable Object `watcher-v1:<user id>`. Visitors watch `shared-world-v1`, which nobody can act in. **Raising `PUBLIC_EDITION` in `wrangler.jsonc` erases that world and begins a new one**, once per value; leave it alone otherwise. Private worlds run on a clock of their own (`WorldRoom.now()`), move by alarms, and stop after three days alone. The god's level, domains, name and sign live in the `room` table and outlive the world.
- `src/watcher/` holds the rules: `levels.mjs`, `powers.mjs` (`quote()` sets every price and chance, for the player and the rival gods alike), `acts.mjs` (casting and what follows), `rivals.mjs`, `pushes.mjs` (weight on wars and elections) and `hand.mjs` (tracing consequences). `src/features/watcher.mjs` runs them each tick and lists the only actions a player has. Never send a rival's identity behind an act to the browser.
- `src/currents/` holds what spreads: `faith.mjs`, `health.mjs` (plagues), `pride.mjs` and `systems.mjs` (movements that change a government). `src/features/currents.mjs` runs them on game days. Starting faiths come from sourced records where they exist and are marked `estimated` otherwise. Keep three promises when changing them: every plague ends, the world keeps several faiths, and nothing ruins it for good. Pride is written as a joy, never as an affliction or a joke at anyone's expense. `node scripts/reach.mjs` measures how far each spreading power goes.
- `src/watcher/rituals.mjs` lets a player pay for a dear power in parts.
- `node scripts/odds.mjs` checks that the chances shown are honest, and `node scripts/gods.mjs` plays simulated gods to check pace and fairness. Run them after changing powers, wars or elections.
- The office of the old game (`src/ui/desk-*.mjs`, its features and `public/office.css`) is switched off and waits to be deleted. `src/battle-lights.mjs` draws armies as lights.
- `src/programs.mjs` defines the research branches, repeatable national programs and national doctrines. Their rules run in `src/domestic.mjs`.
- `src/client.mjs` and `public/index.html` own the browser interface. Its screens are `src/ui/world-view.mjs`, `country-view.mjs` and `chronicle-view.mjs`; `sky.mjs` draws city lights and event ripples on one canvas.
- `src/ui/tokens.mjs` holds every colour, size and timing. The build writes it to `public/tokens.css`. New styles go in `public/watcher.css`, with no raw colours (a test checks). `public/office.css` holds the leader's office and battle view until they are replaced. All icons are in `src/ui/icons.mjs`.
- `src/pulse.mjs` decides each country's condition and the world's vitals; `src/stories.mjs` joins linked events into running stories. Both travel in the state payload. `/api/country?id=` gives the trends and prospects of one country.
- `src/profiles.mjs` and the historical data modules provide dated starting conditions. Keep measured records distinct from game estimates.


<!-- BEGIN privacy-rules (shared across all projects; keep identical everywhere) -->
## Privacy and secrets: keep personal info out of GitHub

These rules apply to every AI agent working in this repo (Claude, Antigravity, Grok, or any other), in every repo, public or private. They override convenience. If a task seems to require breaking one, stop and ask.

**Never put any of the following in a file that could be committed, in a commit message, branch or tag name, PR/issue text, code comment, test fixture, log, screenshot, or generated doc (README, plan.md, notes):**

- The owner's real name, email address, phone number, or home/mailing address, or any other personally identifying detail. Use the GitHub handle or "the maintainer" instead.
- Passwords, API keys, tokens, OAuth client secrets, private keys, session cookies, `.env` / `.dev.vars` / `local.properties` contents, or any login or account credentials.
- Account-identifying infrastructure details: Cloudflare/AWS/Supabase account IDs, database or project IDs, `*.workers.dev` / personal-subdomain deploy URLs, and similar. Use `<placeholders>`.
- Local machine details: absolute paths containing the OS username (e.g. `C:\Users\<name>\...`), hostnames, IP addresses.

**How to work instead**

1. Real values live only in git-ignored files or platform secret stores (Worker secrets, GitHub Actions Secrets). Commit a `*.example` file with placeholders, and make sure the real file is in `.gitignore` *before* it is created.
2. Every repo must ignore at least: `.env*`, `.dev.vars*`, `local.properties`, `*.pem`, `*.key`, `*.keystore`, `.wrangler/`, `node_modules/`, and any real config copied from a `*.example`.
3. Git identity must be the GitHub noreply address and handle. Never run `git config` with a real name or email, never commit with `--author` set to one, and never use a real name in `LICENSE`, `package.json` `author`, or similar metadata. Use the handle.
4. Before every commit and push, review `git diff --staged` (and `git status` for untracked files that would be added) for the items above. Do not use `git add -A` blindly; add the files you mean to.
5. Never paste secrets into chat or ask the user to. Ask the user to put them in an ignored file or secret store, or use the harness's secret-request tool.
6. Do not send the owner's personal details to external services (URLs, headers, payloads, search queries).
7. If something sensitive was already committed, tell the user immediately. Removing it from the latest commit is not enough because it stays in history. The secret must be rotated, and history rewriting or a fresh repo should be discussed with the user. Never force-push without explicit approval.
8. Making a repo public, or pushing to a new remote, needs explicit user confirmation, and a full scan of the working tree and history first.
<!-- END privacy-rules -->
