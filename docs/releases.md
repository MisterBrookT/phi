# Releases

The Mac never runs the code you edit. It runs a checked copy.

| Place | What it is |
|---|---|
| `~/workspace/tools/phi` | The workshop. Any branch, any mess. Nothing runs from here (tests only). |
| `~/.phi/releases/<sha>` | One release: a clean copy of a main commit (`git archive` + a clone of `node_modules`). The last 3 are kept. |
| `~/.phi/live` | A link to the release that runs. Pi loads Phi from here (`~/.pi/agent/settings.json` packages). |
| `~/.phi/live.previous` | A link to the rollback target: the last release whose 10-min watch passed (the one before while none has; never one that was itself rolled back, and no link when nothing is left): `node scripts/release.mjs --rollback` (the sha it leaves is held; `--follow` waits for a new commit). |

## Is a change live?

`node scripts/release.mjs --status` and `/prompt-recap` read the same local state. `--status` also prints the median time from merge until every Pi runs the release over the last 20 releases (red over 180 s, the 3-min goal). The candidate is the last commit the follower evaluated, not the running terminal. A gate time is the next opportunity while active, not a promised deployment. A flip starts the stability watch. Only a successful watch of that exact flip counts as stable. If evidence is missing, the result is unknown.

Run `node scripts/wait.mjs live <PR> --repo owner/repo` as a background job. It compares each merge commit to the corresponding live `RELEASE` commit. A newer release counts only if it includes the merge. It does not know pi-x, which has its own releases. Without PRs, the command tracks the newest main. Both forms wait for stability and do not change the release.

## A locked version

`release.follow` says what the Mac takes: `main` (the default) = every merge, as below; `live` = only what was published. With `live`, merging changes nothing that runs.

| To | Do |
|---|---|
| publish | `node scripts/publish.mjs <version> [commit]`, a commit of main whose `package.json` says that version. It checks that CI passed, moves the branch `live`, makes the tag and the GitHub release. The Mac then does one release as below |
| fix something urgent | branch from `live`, open a PR so CI runs (do not merge it into `live`), then `node scripts/publish.mjs <version> <commit> --fix` |
| after a fix | merge it into main too. The next publish refuses while main lacks it. Changed on the way: say `(cherry picked from commit <full sha>)` in the text |
| see what would happen | add `--dry-run` |
| test a commit with the live add-on | `node scripts/pair-check.mjs <commit>`. `publish` does it by itself. The command is config `release.pairCheck` |

To switch it on: first `npm run release:install` from a checkout that knows `release.follow` (an older managed clone always takes main; the new code refuses that and releases nothing), then publish the first version, then set `release.follow` to `live`.

The pair check and a publish:

| It says | A normal publish | `--fix` |
|---|---|---|
| good | goes out | pushed first, checked after, only said |
| bad, and bad again when asked once more | stops and names the tests | the same |
| busy: other heavy tests keep the Mac | tries again every 10 minutes; after 30 the owner is told once | pushed first; says it was not tested |
| broken, or no answer in 45 minutes | stops: the check is broken, not the commit. The owner is told once | pushed first, only said |
| off (`release.pairCheck` empty, or the check's own off) | goes out, and says it was not tested | the same |

A rollback never asks it.

Only the sessions in `release.publishers` may publish. GitHub refuses a forced push to `live` and its deletion.

## One release

Every 15 s, launchd (`dev.brook.phi-release`) runs `scripts/release.mjs --follow`. The managed job starts from a clean, detached clone under `~/.phi/release-bootstrap/` with its own Git history and lockfile-installed dependencies. It asks origin for main's SHA, fetches that commit if missing without updating tracking refs, then runs its committed release code from `~/.phi/release-runner/<sha>`. The developer checkout is not used. The nightly still runs from `~/.phi/live`.

`npm run release:install` stages a fresh managed clone and prints the path to its validated plist. It does not touch the installed plist or the running service. Keep the prior plist and checkout for rollback. Cutover requires a confirmed drain: stop new interval starts without interrupting an active run, wait for the old service to become idle, then unload the old job before loading the staged plist under the same label. Restore the old plist and enabled state if loading fails. `launchctl disable` is documented to prevent loading a disabled job, not to drain an already-loaded timer; do not assume an idle `launchctl print` alone makes replacement safe. After an approved cutover, check `launchctl print` for the managed path and confirm a successful scheduled poll. This is separate from rolling back `~/.phi/live`.

The follower builds and checks only when needed:

```mermaid
sequenceDiagram
  participant GH as GitHub main
  participant R as release.mjs
  participant D as ~/.phi/releases/sha
  participant L as ~/.phi/live
  participant S as running sessions
  GH->>R: a new commit on origin/main
  R->>D: build: git archive + node_modules
  R->>D: check: hub -> session -> prompt answered -> phone page
  R->>D: upgrade check: a pi on the live release, job running, reloads in place onto it
  alt a check fails
    R-->>L: no change (that sha is not tried again; a timeout is)
  else check passes
    R->>L: live.previous = last one that passed its watch, live = new
    R->>R: deploy the relay if the phone page changed
    L-->>S: each session sees the flip, reloads when idle
    R->>R: watch 10 min; a break rolls live back
  end
```

## Services

`services.yaml` lists the services phi needs on the Mac (a process-compose file, no private path or host). mackit runs them from `~/.phi/live/services.yaml`. A flip that changes the file, forward or back, runs `mackit apply`; unchanged services keep running, and a failed apply is only logged.

## When live may move

Merge on green: a merge never waits for another release's 10 min watch, which runs in the background and rolls back alone. Order matters only when one change needs the other.

Every merge goes live at once: the next tick builds the newest main; merges during a build go together into the next release. A merge that changes only what the live release never reads makes no release: `.mjs` files in `tests/` (not `helpers/` or `fixtures/`), `.md` files in `docs/`, and the lists CI reads (`tests/quarantine.json`, `tests/file-size-baseline.json`, `tests/tiers.json`). The next other merge takes it along. Two things hold it until a later tick: load over `release.loadPerCpu` x CPUs, and a changed hub supervisor, which waits for a quiet window (`scripts/release-gate.mjs`).

| A check | What happens |
|---|---|
| passes | the release goes live, and the 10 min watch starts |
| fails a step | refused at once, live stays; not tried again until main moves |
| only runs out of time | no verdict: the same build is checked again later, on a quiet machine; the third time phi is told |
| breaks by itself (the upgrade check never got its session going) | not a verdict: the release goes live on the whole-chain check, and the health check alerts |

Before the checks, `scripts/jiti-warm.mjs` compiles the candidate's extensions once, so no session pays for it on its reload.

## Two safeguards for running sessions

- **Before the flip**, `scripts/upgrade-check.mjs`: a real Pi on the live release, with a job running, reloads in place onto the candidate. It must keep every tool and report to a test hub.
- **For 10 min after it**, `scripts/release-watch.mjs`: the hub answers, the page loads, and every session from before the flip comes back. A failure that holds two checks in a row flips `live` back, holds the bad release until a newer commit, and alerts. While the machine is overloaded nothing is judged and the watch gets longer.

With `release.alerts.on`, phi's server says once when something here goes wrong, and once when it is over: a release refused or rolled back, five failed fetches, no finished check for 30 min, the phone page not deployed, a broken upgrade check, a red or missing nightly, a newer Pi that did not go in (`plugins/remote/hub/release-alerts.ts`). The session in `release.alerts.session` is told, or the phones when it does not run.

The watch also logs when every Pi runs the release (`merge to all <n> sessions on it in <s> s`).

## When running sessions pick it up

- A session keeps the code it loaded until it reloads. A flip does not touch it mid-turn.
- `/reload` (or `/rc reload`) picks it up now.
- Auto-reload (`plugins/remote/session/remote-autoreload.ts`) reloads an idle session about 15 s after the flip: no turn, open question, draft, background job or helper. `knobs.reload.afterDeploy` in `~/.phi/config.json`: `idle` (default), `now` (stop the turn and reload), `off` (by hand only).

Log: `~/.phi/logs/release.log`. Status: `node scripts/release.mjs --status`.

## GitHub's package of a release

Every PR from this repo's own branches builds and checks `phi-<git tree>.tar.gz` on a macOS runner (`pr.yml`, job `release-package`, kept 3 days); `.github/workflows/package.yml` does it for a merge whose tree no PR packaged. Nothing is released from it. After a flip, `scripts/release-compare.mjs` downloads it and compares it file by file with the live release, beside the release and unable to delay or fail it. Result: one line in the release log and kv `release-package`. Off: config `release.comparePackage: false`.

## PRs and nights

- **PRs:** open every PR with `pr` (hub/bin/pr: it merges by itself when green; `pr --draft` does not until `gh pr ready` and `pr` again). Ruleset `main`: PR required, squash only (the PR's title and text become the commit message; `scripts/pr-text.mjs` checks them in `test (locked)`, and a merge by hand is `node scripts/pr-text.mjs <pr> --merge <sha>`), required check `test (locked)`, no bypass, no direct push.
- **Full suite:** only on GitHub, every night on main (`.github/workflows/nightly.yml`) and on a Pi update's PR. Only a new break turns the night red; a file in `tests/quarantine.json` that passes alone does not.
- **04:00 on the Mac** (launchd `dev.brook.phi-nightly`, `scripts/nightly.mjs`, log `~/.phi/logs/nightly.log`): the Pi update, perf, and removing finished worktrees. It runs from the live release; install it with `npm run nightly:install`.
- **A newer Pi:** that job opens the PR `nightly/pi-<version>`. phi's full suite and pi-x's tests, both with their nightly and macOS files, run on it; it merges only when green, and only then the Mac installs it. Red, or no result in 90 min: the PR is closed and the health check alerts with the reason.

## The phone page

The relay Worker serves it, not the Mac ([method/remote.md](method/remote.md)). The follower deploys the relay from the live release through the gate (`mls gate --checks phi`) when the built page differs from the live one (`bundleId` in `scripts/deploy-relay.mjs`), at most three tries per release. An add-on's page pieces are in that page, so it compares again when an add-on goes live or back too, within 15 s and without a phi release. After a rollback the page goes back with the Mac. By hand: `npm run deploy:relay`, only from a clean checkout whose HEAD is in origin/main.

To test the page that is served right now: `npm run test:relay`. It opens it as an iPhone, with a session and a key made only for the test, and sends one message to the Mac.

## Personal plugins

They live in the private repo `MisterBrookT/phi-personal` (pi-x), which has its own live folder and its own follower. Its CI tests against phi's main, and phi's CI runs the pi-x tests a PR's files reach (`scripts/package-tests.mjs`), plus on every PR that makes a release those marked `@both`; a red one of these is fixed, or the change reverted, the same day. A test of 4u behaviour belongs there, not here.

`release.packages` (phi and a package released together as one pair) and `scripts/release-pair.mjs` are off and wait to be deleted.
