# Rain radar

## Workflow

- Solo project: work directly on `main`. Commit and push to `main` without a feature branch or pull request.
  This overrides any default to develop on a separate branch.

## Deploying

- Pushing to `main` deploys automatically: Cloudflare's Git integration builds and deploys the Worker
  (`wrangler.jsonc`, name `rain-radar`). There is no GitHub Actions workflow; the build status is only
  visible in the Cloudflare dashboard.
- So a merge to `main` is a production release. Don't tell the user to run `npm run deploy` after one.

## Checks

- `npm test` (vitest), `npx tsc --noEmit -p .`, `npx vite build`.

## Running the app with real data

- Plain `npm run dev` runs the Worker locally with a remote R2 binding (`remote: true` in `wrangler.jsonc`).
  That needs Cloudflare credentials, which cloud sessions don't have, so it fails to start there.
- Instead, point the dev server at the deployed Worker's read-only `/api` (see `vite.config.ts`):
  `NODE_USE_ENV_PROXY=1 npx vite` with `RADAR_API_ORIGIN` set. In cloud sessions the `weatherapp` environment
  sets `RADAR_API_ORIGIN` and allows that host plus `tiles.openfreemap.org` (the base map).
  `NODE_USE_ENV_PROXY=1` makes Node's fetch use the session's HTTPS proxy; without it nothing resolves.
- Replay a past storm as if live: dev-only `?now=YYYYMMDDHHMM` (UTC) pins the app's clock and hides later
  frames (`src/radar/pinnedNow.ts`). Useful when the current weather is dry.
- Playwright: launch Chromium with `proxy: { server: process.env.HTTPS_PROXY, bypass: "localhost" }` so the
  map tiles load.
- Worker ingest can't be tested from a cloud session: FTP to BOM can't get through the HTTPS proxy. Use the
  Worker's unit tests (recorded fixtures) and test real ingest by deploying.

## Public repo

- This repo is public. Keep the production URL, Cloudflare account details, tokens and personal details out
  of commits; they belong in the cloud environment's settings or local env vars.

## Docs

- Specs and plans live in `docs/superpowers/`. The main spec is
  `docs/superpowers/specs/2026-10-27-rain-radar-design.md`; keep it in step with behaviour changes.
