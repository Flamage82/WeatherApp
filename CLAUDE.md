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
- The dev server reads frames from a remote R2 bucket (`remote: true` in `wrangler.jsonc`), which needs
  Cloudflare credentials, so the app can't be run against real data from a cloud session.

## Docs

- Specs and plans live in `docs/superpowers/`. The main spec is
  `docs/superpowers/specs/2026-10-27-rain-radar-design.md`; keep it in step with behaviour changes.
