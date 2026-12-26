# Code quality

How Phi stays simple and how we know it works.

## Rules

Adapted from hub [skills/code/testing.md](https://github.com/MisterBrookT/my-agent-config/blob/main/skills/code/testing.md). A rule exists because a bug happened; `manual (review)` means no incident on record.

| Rule | Why (incident) | Check |
|---|---|---|
| Every rule here names its incident and its check; every check file named here exists | manual (review) | `tests/flow-code-quality.test.mjs` |
| A plugin imports only itself and `core/` (a lazy `import()` is allowed; rule `plugin-imports-plugin`); core holds only what 2+ plugins use | 9 single-user files had piled up in core (8cab3f2c); cross-plugin imports kept plugins from loading alone (158ec69a) | dependency-cruiser (`.dependency-cruiser.cjs`), `tests/flow-depcruise.test.mjs` |
| A folder of `plugins/remote` imports only the folders its row allows (rule `remote-direction`), and no files import each other in a cycle (`no-circular`); today's findings only shrink | nothing inside `plugins/remote` was checked, so `session/` and `transports/` came to import `hub/`, and 6 cycles grew (2026-12-21 count: 5 and 6) | `.dependency-cruiser.cjs`, `tests/flow-depcruise.test.mjs` + `tests/boundary-baseline.json` (`scripts/checks.mjs boundaries`) |
| One writer per data file | the 4u inbox had two writers; migrateFlat rewrote it (384da714) | `tests/flow-one-owner.test.mjs` + `tests/one-owner.json` |
| Every plugin loads alone | a plugin switched off in `pi config` broke another (158ec69a) | `tests/flow-plugins-standalone.test.mjs` |
| No patches on node_modules | patched upstream packages broke on upgrade; now owned in the plugin that uses it (209abd02) | `tests/core/flow-no-patches.test.mjs` |
| Launch live checks with `node ~/.phi/live/tests/helpers/check-home.mjs pi` (fresh HOME, PHI_HOME and Pi agent dir); checks cannot claim roles, reparent or write real kv | a scratch desk demoted the live desk | `tests/flow-check-home.test.mjs` |
| Tests are hermetic: no network but loopback, no real Keychain | a test read the real Claude keychain (#60) | `tests/scripts/flow-hermetic.test.mjs` (`tests/helpers/hermetic.mjs`) |
| No test or scratch script can reach a live tmux server. Each uses `testTmux()` (`tests/helpers/tmux-socket.mjs`): its own server, by full path. A scratch script outside the repo that needs tmux imports that helper and runs as `node --import <repo>/tests/helpers/hermetic.mjs <script>`; lint does not see it, the preload does. In a test process product code without `PHI_TMUX_SOCKET` refuses. Limit: a shell that resets PATH skips the `tmux` wrapper, so there only `PHI_TMUX_SOCKET` protects | a scratch script's cleanup by name stopped the live server, 14 sessions (2026-12-24) | `tests/helpers/flow-tmux-guard.test.mjs`, eslint `no-restricted-syntax` |
| No test or script lists the shared temp folder (`$TMPDIR`) | a script hung on its 378,000 entries for over 10 minutes (2026-12-25) | ESLint `no-restricted-syntax` in `eslint.config.mjs` (also used by phi-personal), `tests/flow-eslint.test.mjs` |
| A test process never outlives its caller: it dies when its runner or the runner's caller is gone, or past `PHI_TEST_MAX_MS` (30 min), even with a starved event loop; test-run kills its test process groups when it ends | 4 orphaned runs of a spinning test lived 14 h at ~50% CPU (12-14) | `tests/scripts/flow-test-orphans.test.mjs` (`tests/helpers/hermetic.mjs`, `scripts/test-run.mjs`) |
| Tests run without the caller's `PI_SUBAGENT_*` env | a subagent parent id made routing count every test request as that seat (a830a14f, 3b9c7156) | `tests/scripts/test-run.test.mjs` |
| Wait for the real condition, never a fixed sleep; the count only goes down | 224 fixed waits, flaky browser files (5eb3087b) | `tests/core/flow-no-fixed-waits.test.mjs` |
| Every file at most 500 code lines (blank and comment lines not counted; packages/ and tests/ too); files already over it may only shrink | agents could not read and diagnose 8k-line files (the pi-subagents backend executor, now in `phi-personal:plugins/subagents/backend`, at 7.8k code lines, brook 12-05) | ESLint `max-lines` in `eslint.config.mjs` (new files), baseline `eslint-suppressions.json` + `tests/file-size-baseline.json` (`scripts/file-size.mjs`: a listed file may not grow; the nightly lowers the numbers), `tests/scripts/file-size.test.mjs` |
| Pi intervals, file watchers and process listeners belong to core/single-timer.ts | A reload left old intervals running | ESLint `no-restricted-syntax` in `eslint.config.mjs` (also used by phi-personal), `tests/core/flow-reload-resources.test.mjs` |
| Complexity only goes down: no new function over complexity 15; old ones stay in the baseline until fixed | manual (review) | ESLint `complexity` in `eslint.config.mjs`, baseline `eslint-suppressions.json`, `tests/flow-eslint.test.mjs` |
| No middle dot '·' in user-visible strings | brook 10-28, 11-09 sweep (4u 6c61e940) | ESLint `no-restricted-syntax` in `eslint.config.mjs`, `tests/flow-eslint.test.mjs` |
| No floating promise, no async callback where a void one is expected, no non-exhaustive switch over a union (a `default:` counts) | code audit 2026-12-15 item 5: 12 async handlers whose rejection nobody saw | type-aware ESLint `eslint.typed.config.mjs` (`no-floating-promises`, `no-misused-promises`, `switch-exhaustiveness-check`), `tests/flow-eslint-typed.test.mjs` (`@speed pr`: the PR gate only, about 2x plain lint, so not in pre-commit `npm run check`); a package runs `scripts/checks.mjs eslint-typed` |
| Coverage and test count only go up; skips and known failures listed with reasons | manual (review) | `npm run ratchet`, `tests/ratchet.json` |
| A new or changed test fails on the merge base | PRs bounced on CI 12+ times; workers kept base copies (phi-bare, phi-stable) to pre-check | `tests/scripts/flow-dev-loop.test.mjs` (the PR job, `--base-check`), `tests/scripts/test-run.test.mjs` (`failsOnBase`) |
| The full suite runs only in the nightly job; the commit hook (= `npm run check`) runs no tests | workers spent 34% of 20 h running full suites locally and queued 25-30 min on a run lock (12-02) | `tests/scripts/nightly.test.mjs` (guard), `tests/scripts/flow-dev-loop.test.mjs` |
| Red means red, flaky is quarantined at once: in the gate a test file the PR changed must pass (no rerun, never quarantined by its own PR); any other failing file gets one rerun alone, a pass = flaky: the gate passes and a small auto-merge PR adds it to `tests/quarantine.json` (date, PR, failure line); quarantined files still run in the gate (reported, non-blocking) and the nightly, and leave after 3 green nightlies in a row or with the fix PR. Two fails = red | flaky files passed on rerun and hid real breaks (ec7c0f8e); a 10-line PR (#4) waited 2 h behind three flaky tests in a row (brook 12-14) | `tests/scripts/test-run.test.mjs` (gatePolicy), `tests/scripts/quarantine.test.mjs`, `tests/scripts/flow-ratchet-props.test.mjs` (Q1), `scripts/quarantine.mjs` |
| The pr gate runs only the test files the diff can affect: changed tests, tests that import a changed file (any chain, `#` imports, or a test naming its path), tests in its mirrored folder, plus a smoke set of repo-wide checks; the whole tier only when a shared foundation changed (the hermetic preload `tests/helpers/hermetic.mjs`, the runner, `package.json`/lockfile, `pr.yml`). A file red twice that is red on the base too is main's break: named, not blocking | the whole pr tier ran on every PR, so any flaky file anywhere blocked a 10-line PR (brook 12-14) | `tests/scripts/test-select.test.mjs` (`scripts/test-select.mjs`: SMOKE, FOUNDATIONS; a repo-wide test outside SMOKE fails it) |
| Tests mirror the code: `plugins/<p>/<module>.ts` is tested in `tests/<p>/<module>.test.mjs`; cross-module tests are `tests/<p>/flow-<name>.test.mjs`; shared data in `tests/fixtures/`. No dates or feature names in test file names | tests named by date and feature could not be found from the code (b30becc6) | `tests/flow-tests-layout.test.mjs` (unmapped files in `tests/tests-layout.json`; the list only shrinks) |
| A package (phi-personal) runs the same four checks from its pinned base: `node node_modules/@brooktang/pi-x/scripts/checks.mjs` (eslint, file-size, knip, types on its own files and baselines) | brook 12-10 repo split | `scripts/checks.mjs` |
| No dead code: no new unused file, export, type or dependency | 170 un-exported helpers and dead exports removed by hand (brook 11-20) | knip (`knip.json`), `tests/flow-knip.test.mjs` + baseline `tests/knip-baseline.json` (only shrinks) |
| Every repo path, path glob, `npm run` script and relative link named in AGENTS.md, README.md, docs/ or a folder README exists | README.md and docs/architecture.md linked a removed docs/method/foryou.md; 4 plugin READMEs named test globs that matched nothing (audit 12-15) | `tests/flow-docs-paths.test.mjs` |
| The relay deploys only merged code: a release, or a clean checkout whose HEAD is in origin/main | a worker commit on a worktree branch went live (844b33b7) | `tests/scripts/flow-deploy-relay-merged.test.mjs` |
| A real Pi session still starts (chain smoke) | helpers crashed on Pi 1.5 while a tool-exists check passed (598448e) | `scripts/smoke-session.mjs`, `tests/scripts/flow-safety-hooks.test.mjs` |

## Tests

The rules, tiers, budgets and runs are hub skills/code/testing.md; numbers live in code (`BUDGET` in `scripts/test-run.mjs`, `tests/tiers.json`, `tests/quarantine.json`, `tests/ratchet.json`). Tags: `// @area <area> @speed <commit|pr|nightly>`, plus `@deploy`, `@mac` (CI skips), `@real` (nightly only), `@passes-on-base <reason>`. Hermetic preload: `tests/helpers/hermetic.mjs`. Docs can't rot: `tests/flow-docs-paths.test.mjs` fails on any repo path, path glob or `npm run` script named in AGENTS.md, README.md, docs/ or a folder README that does not exist, and on any relative markdown link that does not resolve.

| Command | When |
|---|---|
| `node --test tests/<file>.test.mjs` | While developing |
| `npm run check` | The pre-commit hook, no tests: ESLint and the file-size limit on the changed files, and the type check (3 to 5 s). knip, the test rules, `cargo fmt`, whole-repo and type-aware ESLint and dependency-cruiser: the PR job |
| `node scripts/test-run.mjs --area <x>` | One area's commit + pr files |
| `node scripts/test-run.mjs --tier commit` | Every commit-tier test |
| `npm test` | <= 10 s on the Mac: the tests that import or name a changed file (vs the merge base), minus those that start a browser, hub, Pi or tmux or ran > 2 s (`scripts/test-fast.mjs`, detected from the test and its helpers); prints what it left to CI. CI runs every file the branch can affect, smoke set and folder neighbours included |
| `npm run test:slow` | The affected files `npm test` left out, here, under the machine-wide heavy lock (`scripts/heavy-lock.mjs`, shared with phi-personal; also `npm run test:page`) |
| `node scripts/wait.mjs pr <n>...` / `wait.mjs live [<pr>...]` | As a background job (never `sleep` in a turn): ends when the PRs merge or the live watch confirms a release containing the requested merges, at once with the reason on a closed PR, a red check or a refused release; `--then <cmd>` after |
| `npm run ratchet` | Full suite with coverage; only in the GitHub workflow `nightly` and on a Pi update's PR |

## Runs

| Run | Where | Budget | Runs |
|---|---|---|---|
| commit | `scripts/git-hooks/pre-commit` = `npm run check` = `checks.mjs --changed eslint file-size types` | 10 s | No tests: ESLint and file size on the changed files, the type check (skip once `PHI_SKIP_PRECOMMIT=1`) |
| pr | `.github/workflows/pr.yml`, GitHub-hosted (DGX on dispatch), the one required check `test (locked)` (ruleset `main`) | 3 min | `test-run.mjs --tier pr --no-browser --ci --affected` in 3 shards (the files the diff can affect, `node scripts/test-select.mjs` prints them and why; budget, tiers drift, report; flaky files to `scripts/quarantine.mjs` in the last job), page browser tests (every chromium test of `@area ui-phone`, `relay/pins`) when a page input changed, `--base-check` (every new or changed test), the `@mac` files the diff can affect on a macOS runner, chain smoke `scripts/smoke-session.mjs`, what phi costs against its limits (`npm run bench`, `scripts/bench/README.md`) |
| 04:00 on the Mac | `scripts/nightly.mjs` (launchd `dev.brook.phi-nightly`) | none | No tests. The Pi update (`docs/releases.md`); perf (`npm run perf`, `scripts/perf.mjs`: pi with every installed plugin, phi-mac `--run` proxy, the phone page, terminal echo; one row a night in `~/.phi/perf.jsonl`, 60 days; a metric +20% over its 7-day median is a red `perf:` line, `scripts/perf-rule.mjs`); worktree cleanup |
| nightly | `.github/workflows/nightly.yml` (19:43 UTC, or started by hand) | 120 min | Every tier with coverage on main, incl. `@mac` and quarantined files, on a macOS runner; `scripts/nightly-github.mjs` saves the artifact `nightly` (`nightly.json`: sha, at, ok, files, breaks, flaky, known, problem) and fails the run on a new break. A job of its own runs the full bench (`scripts/bench.mjs --full`). The last job (`scripts/nightly-after.mjs`) opens one auto-merge PR: tonight's flaky files into quarantine, a green night for the others (scheduled runs only; 3 in a row = out), lower limits in `tests/file-size-baseline.json` |

Deploy checks (no tiers): release = `scripts/release.mjs --follow` (launchd `dev.brook.phi-release`, every 15 s; relay through `mls gate --checks phi`); live = none yet (gap: the chain smoke against live is not scheduled). Other hook: `post-merge` runs `scripts/smoke-session.mjs`.

## Resource use

- **Priority:** each runner yields itself (`scripts/test-run.mjs` yieldToHub: nice 15; no `taskpolicy -b`, it pins work to efficiency cores even on an idle Mac); the hub raises itself (`hub-service.ts` hubPriorityArgs). No phi-wide hook on agent commands.

## Seeing the health

- `npm run doctor`: one line per part (hub, relay, daemon, Pi version, last ratchet, top hotspots), under 3 s.
- `npm run lint`: ESLint (complexity, middot) against the baseline. Doctor's hotspots = baselined findings × churn per file, not a gate.
- `npm run agents -- <name>`: where a session's time went, from the event log.
