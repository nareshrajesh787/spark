# Spark

AI speaking coach. `web/` is Next.js on Vercel; `acoustic/` is a private Python service (GPL-3.0; `web/` only calls it over HTTP).

## How we work

The author sets product direction. Everything else is yours to decide: design, plan shape, when to use subagents, how much review a change needs. Skip process that doesn't earn its cost, including skills that require brainstorming, plan documents or per-task reviews for every change. These instructions take precedence over such skills.

Ask only about spending money, irreversible actions, public or legal wording, or things only the author can do (accounts, real recordings, talking to users).

Never push to `main` or merge pull requests. Work on a branch, open a PR, and leave the merge to the author. No AI attribution in commits or PRs.

## Things the code won't tell you

- Merging to `main` deploys to production, and the build migrates the live database while the old code is still running, so migrations only add.
- Previews share the production database and don't migrate it. Analysis stays off there.
- Analysis, chat and question calls cost money under one monthly cap; every paid call is reserved before it is made.
- Tests never call a real provider. Don't read `.env.local` files.
- This is the author's everyday laptop. Run at most two agents at once, pass `--maxWorkers=2` or `3` to Vitest, and put a timeout on long runs.
- Screens need a phone layout and a distinct desktop one, both themes. Look at them in a browser before calling UI done.

## Check

`pnpm --dir web typecheck && pnpm --dir web lint && pnpm --dir web test`; end to end `pnpm --dir web e2e`; Python `uv run --directory acoustic pytest`.

Specs, plans and research are in `docs/`; the roadmap is `docs/superpowers/plans/2026-12-02-spark-roadmap.md`.
