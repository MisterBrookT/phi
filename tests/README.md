# tests

The rules. Each test carries a comment quoting brook's request and date; behaviour is defined here.

## How it is built

- One folder per plugin (`tests/<plugin>/`), mirroring `plugins/`; repo-wide rules sit at the top (`flow-*.test.mjs`).
- Each file starts with `// @area <x> @speed commit|pr|nightly` (commit: pre-commit hook; pr: PR run; nightly: nightly run only) (measured: `node scripts/test-cost.mjs --check`); `scripts/test-run.mjs --area <x>` runs one area.
- `fixtures/` (fake model server, fake Pi child, UI baselines), `helpers/`.
- Budgets: `ratchet.json` (complexity: `eslint-suppressions.json` at the root); layout and ownership maps: `tests-layout.json`, `one-owner.json`.

## Running

`node --test tests/<file>.test.mjs` while working; `npm test` (commit tier); `npm run check` = the commit hook (lint, touched commit tests, base check); `npm run ratchet` nightly only.
