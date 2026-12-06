# CLAUDE.md

Project instructions for Claude and other AI coding assistants working on **Mr. President**.
See `AGENTS.md` for the full codebase map, local development setup, and Cloudflare production guardrails.

## Deployment & GitHub Versioning (Required)

**Always deploy once you are done working.** Whenever you finish making changes to the app, automatically commit, push to GitHub, and deploy live to Cloudflare Workers (`https://mr-president.example.com/`) as the final step of your work—do not stop and ask whether to deploy unless the user explicitly asked to keep changes local or skip deployment.

**Every production deployment to Cloudflare Workers must be committed and pushed to GitHub so all deployed versions are tracked and recoverable.** Never run `npm run deploy` or `wrangler deploy` from uncommitted or unpushed code.

Follow this workflow for every change and release:

1. **Verify locally**
   - Run `npm test` and `npm run build` and confirm they pass.
2. **Check the working tree**
   - Run `git status` and `git diff` to review all changes.
   - Confirm no secrets or ignored files (`.dev.vars*`, `.env*`, `.wrangler/`, `node_modules/`, generated `public/app.js` / `src/map-catalog.generated.mjs`) are staged.
3. **Commit the release**
   - Stage and commit all intended changes with a clear commit message summarizing what is being deployed.
4. **Push to GitHub before deploying**
   - Repository: `https://github.com/alongtheway7/mr-president` (`origin`).
   - Verify the GitHub remote is configured (`git remote -v`).
   - Push the current branch to GitHub (`git push -u origin <branch>`).
   - Tag the deployed commit (e.g., `git tag -a deploy-YYYY-MM-DD-HHMM -m "Deploy: <summary>"` and `git push origin --tags`) so each live Cloudflare release maps to an exact Git commit.
   - If the GitHub push fails, resolve the push failure before deploying—do not skip uploading to GitHub.
5. **Deploy to Cloudflare**
   - Run `npm run deploy` from the clean, pushed commit.
   - Preserve the active campaign and Durable Object (`shared-world-v1`); never reset production state unless explicitly instructed.
6. **Post-deploy verification**
   - Check `/api/health` and `/api/state` on `https://mr-president.example.com/` and confirm the live campaign ID is unchanged.

## Plan files (Required)

- Plan files (`plan.md`, `*-plan.md`, `*.plan.md` and similar design or implementation plans) are working notes. Keep them in a local folder outside this repository.
- **Never commit or push a plan file to GitHub.** `.gitignore` excludes the usual names. If a plan file ever appears in `git status`, leave it unstaged.
- **Delete a plan file once everything in it is implemented and deployed.** If only some phases are done, keep the file until the last phase ships.


@AGENTS.md
