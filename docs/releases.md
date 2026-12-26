# Releases

The Mac never runs the code you edit. It runs a checked copy.

| Place | What it is |
|---|---|
| `~/workspace/tools/phi` | The workshop. Any branch, any mess. Nothing runs from here (tests only). |
| `~/.phi/releases/<sha>` | One release: a clean copy of a main commit (`git archive` + a clone of `node_modules`). The last 3 are kept. |
| `~/.phi/live` | A link to the release that runs. Pi loads Phi from here (`~/.pi/agent/settings.json` packages). |
| `~/.phi/live.previous` | A link to the rollback target: the last release whose 10-min watch passed (the one before while none has; never one that was itself rolled back, and no link when nothing is left): `node scripts/release.mjs --rollback` (the sha it leaves is held; `--follow` waits for a new commit). |

## Is a change live?

`node scripts/release.mjs --status` and `/prompt-recap` read the same local state. `--status` also prints the median time from merge until every Pi runs the release over the last 20 releases (red over 180 s, the 3-min goal). The candidate is the last pair the follower evaluated, not the running terminal. A gate time is the next opportunity while active, not a promised deployment. A flip starts the stability watch. Only a successful watch of that exact flip counts as stable. If evidence is missing, the result is unknown.

Run `node scripts/wait.mjs live <PR> --repo owner/repo` as a background job. It compares each merge commit to the corresponding live `RELEASE` commit. A newer release counts only if it includes the merge. It knows phi and the repos in `release.packages`, so not a pi-x PR. Without PRs, the command tracks the newest main. Both forms wait for stability and do not change the release.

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

## When live may move

Every merge goes live at once: the next `--follow` tick (15 s) builds the newest main of phi and the packages. Merges during a build go together into the next release. Two things hold a release: a 1-min load average over `release.loadPerCpu` (2) x CPUs, and, when the hub supervisor changed, waiting for a quiet window (`scripts/release-gate.mjs`). Both are retried on the next tick.

A check that only runs out of time (the release check's 60 s, or a wait inside it or the upgrade check) is no verdict on the candidate: the same pair is checked again after 5, then 10 min, then every hour, once the load is under 0.4 x `loadPerCpu` x CPUs (0.8 x CPUs by default). The finished build is kept, so a retry costs a check, not a build; a newer commit replaces the pair. After the third timeout phi is told once, with the slowest step; `--status` says `waiting, next try at ...`. A step that fails for any other reason refuses at once. Both checks log each step's time.

Each check that ends normally (released, waiting, refused, timed out, nothing new) writes its time and the checkout the job starts from to kv `release-checked`; a crash or a failed fetch does not. A build also writes it at the first start of a candidate. pi-x's health plugin reads it to tell phi when checks have stopped.

A waiting sha is logged once (`waiting with <sha>: ...`), not every tick.

## The pair (off)

`release.packages` is empty: phi releases alone, and pi-x has its own live folder and its own follower. The code below stays until it is deleted. With a package listed, a release is the newest main of phi and the newest main of each package in config `release.packages` (pi-x), checked together. Its id is `<phi sha>+<package>-<sha>`. A package does not choose the phi commit.

| The check says | What happens |
|---|---|
| passes | the pair goes live; the 10 min watch and the rollback apply |
| a step failed | refused at once; the last good pair stays live; not tried again until either main moves. The refusal names the side that moved (`moved: personal 1a2b3c4d -> 5e6f7a8b`) |
| it ran out of time, no step failed | no verdict: checked again later, from the third time every hour (see "When live may move" above) |

A break should show before the merge: pi-x's CI tests against phi's main, and phi's CI runs the pi-x tests a PR's files reach (`scripts/package-tests.mjs`, jobs `pi-x n/3`).

## Warm before the flip

Pi loads every extension through jiti, whose transpile cache (`$TMPDIR/jiti`) is keyed by each file's full path, and every release is a new folder: the first load of a release compiled about 234 of its 584 modules, and a session reloading onto it paid that (a reload took 84 s at load 30). `scripts/jiti-warm.mjs` loads the candidate's extensions once before the checks, so the checks and every session after the flip read the cache; it then drops cache files unused for a day (the warm touches the ones its release uses).

Pi's own packages come from memory: Pi hands them to files its loader runs, and `plugins/core/pi-modules.ts`, the first extension, hands the same copy to native modules (plugin parts loaded with `require`, pi-subagents).

## Two safeguards for running sessions

| When | What | Fail means |
|---|---|---|
| Before the flip | `scripts/upgrade-check.mjs` (it first kills the tmux server of any earlier check whose process is gone, and its own on SIGTERM): a real pi in tmux on the live release (scratch HOME and PHI_HOME, a test hub on a spare port, never 8787) starts a background job, the scratch live link flips to the candidate and `/rc reload` reloads it in place. Every tool it had must still be there and it must PUT to the test hub after the reload. | The candidate is not released (held like a failed check); the log says why. When the check itself cannot run (pi offered the model no job tool, or never reached it) it stops at once, the candidate goes live on the whole-chain check, and kv `release-upgrade-broken` {sha, why} stays set until a check passes; the health runner's `release` check alerts the phi session from it. |
| 10 min after the flip | `scripts/release-watch.mjs` (detached, logs to the release log): every 30 s the hub answers, the page loads, and every session registered before the flip is back within 2 min: its id or its pid reports again (a reload drops it for seconds; a session with no session file gets a new id on each reload in the same pid; a session whose pid is gone exited on its own and does not count). A failure names each session in full with its name. A failure must hold 2 checks in a row. While the load is over the gate's limit a check is not judged (a hub timeout then is a hold, not a bad release) and the window grows by the skipped time, up to 30 min. | `live` flips back to the release before, the bad one is held until a newer commit, the log says why, and kv `release-rolled-back` ({release, to, why, at}) holds it until a later release has held up, for a health check to alert on. |
| during the watch | `release-watch.mjs --merged <ms> --live <ms>` (merge = the main commit's committer time; live = the flip): every check it reads the run files (`~/.phi/run/<pid>.json`); once every alive Pi's `root` is the release, it logs `merge to all <n> sessions on it in <s> s` with the time from the newest `loadedAt`. If the watch ends first it names each Pi still elsewhere. | kv `release-merge-to-sessions` gets {sha, merged, live, allOn, n} (last 20; allOn null = not all on it). Rollback rules are unchanged. |

Why the pid counts too: a session with no session file (in memory) gets a new id on every reload in the same process.
Matched by id alone it never came back, which rolled back a healthy release on 12-14 (CHANGELOG). The 2 min timer was not the cause.

## When running sessions pick it up

- A session keeps the code it loaded until it reloads. A flip does not touch it mid-turn.
- `/reload` (or `/rc reload`) picks it up now.
- Auto-reload (`plugins/remote/session/remote-autoreload.ts`) checks every 8 s. It reloads once the flip is 15 s
  old (a dev checkout: once its files are quiet for 2 min) **and** the session is idle: no turn running, no open question, no draft in the input box, no background
  job or helper running. `knobs.reload.afterDeploy` in `~/.phi/config.json`: `idle` (default), `now` (stop the turn and
  reload), `off` (by hand only).

Log: `~/.phi/logs/release.log`. Status: `node scripts/release.mjs --status`.

## Nightly, PRs, relay deploy, personal plugins

- A newer pi: the Mac's 04:00 job opens the PR `nightly/pi-<version>`; the full suite runs on that PR on GitHub (`pr.yml`, job `pi-update`), and so do pi-x's tests on the new Pi (job `package`: red files run once more on the current Pi, so the alert says whether the update broke them); it merges only when green, and only then the Mac installs it. Red, or no result in 90 min: the PR is closed, kv `nightly` `bump` says why and the health check alerts.
- The full suite and coverage ratchet run only on GitHub: every night on main (`.github/workflows/nightly.yml`) and on that PR; anywhere else a full run is refused, no bypass. Only a new break turns the night red: a file in `tests/quarantine.json` that passes a rerun alone is known flaky (`scripts/nightly-breaks.mjs`). pi-x's health runner reads the result and hands out the breaks.
- The Mac's 04:00 job (launchd `dev.brook.phi-nightly`, log `~/.phi/logs/nightly.log`) does what needs the Mac: the Pi update above, perf, and removing finished worktrees of phi and phi-personal (`scripts/worktree-cleanup.mjs`: branch merged or PR merged/closed or detached >24 h, untouched 2 h; dirty ones saved to `~/.phi/old-worktree-patches/`). launchd runs it from the live release (`~/.phi/live/scripts/nightly.mjs --repo <checkout>`; install `npm run nightly:install`), in a fresh worktree at origin/main, never in the checkout.

- Release package: every PR from this repo's own branches builds `phi-<git tree>.tar.gz` (the committed files and the Rust binaries) on a macOS runner and runs the release check on it, then starts both binaries (`scripts/package-binaries.mjs`; `pr.yml`, job `release-package`; artifact `phi-<git tree>` kept 3 days). A merge whose tree no PR packaged gets its package from `.github/workflows/package.yml`. The Mac still builds and releases its own: after a flip, `scripts/release-compare.mjs` runs beside it at low priority, downloads the package, checks where it came from and its sha256, and compares it file by file with the live release. It cannot delay or fail a release. A failed download is tried 5 times, then given up for that release. Result: one line in the release log and a row in kv `release-package` (last 60). Off: config `release.comparePackage: false`.
- PRs (brook 12-01, GitHub native auto-merge): open every PR with `pr` (hub/bin/pr: push + gh pr create + `gh pr merge --auto --squash`; `pr --draft` = not ready, no auto-merge until `gh pr ready` and `pr` again). Ruleset `main`: PR required, squash only, required check `test (locked)`, no bypass (admins too); GitHub merges when they are green and rejects any direct push to main. The nightly's own changes (pi bump, quarantine) also go through an auto-merge PR (`scripts/nightly.mjs` `autoMergePr`).
- Phone transports (docs/method/remote.md): config `remote.transports` (default cloudflare then tailscale). The phone page is served by the relay Worker (`plugins/remote/transports/cloudflare/worker/`), not the Mac. While cloudflare is enabled, `scripts/release.mjs --follow` deploys the relay from the live release through the gate (`mls gate --checks phi`) when its inputs changed since the last deployed release (`RELAY_INPUTS` in `plugins/remote/transports/cloudflare/index.ts`). The gate's phi checks run there too (`PHI_DIR`, with that release's node_modules); a failed deploy is tried up to three times per release. By hand: `npm run deploy:relay`, which refuses anything but a clean checkout whose HEAD is in origin/main.
- Personal plugins (4u, accounts, phi-anthropic, phi-codex, chat, computer, image-gen, btw, history, health, time) live in the private repo `MisterBrookT/phi-personal`, a Pi package on this base (its CI runs its tests against phi's main). Config `release.packages` names it: `release.mjs` puts its main at `~/.phi/live/personal` (release id `<base sha>+personal-<sha>`, so a new main of either releases), links it to that release's base, runs the chain check with both, and lists it in Pi's settings `packages`. The nightly runs its whole suite against tonight's base; red = the night is red. A test of 4u behaviour belongs there, not here.


## Pair evidence shadow

`node scripts/release-pair.mjs BASE_REPO OVERLAY_REPO WORKFLOW_ID RUN_ID RUN_ATTEMPT (--first | PREVIOUS_PROOF)` verifies one explicitly selected Actions attempt and prints a JSON proof. Use trusted GitHub `owner/repo` values with protected `main` branches and the numeric ID of the overlay repository’s `pair.yml` Actions workflow. Use `--first` only to start a new shadow history; for subsequent checks, pass the last accepted proof kept by the caller. A failed or missing check produces no proof and does not reset that history.

The successful main push or manual run must publish `phi-release-pair-<runId>-<runAttempt>`, a ZIP containing only `pair.json` with `version: 1`, full `baseSha` and `overlaySha`, and numeric `runId` and `runAttempt`. The verifier checks the repository, workflow, attempt, overlay run head, and artifact digest. It fetches both commits into temporary Git stores at their configured origins, checks main ancestry, and rejects older attempts and regressions on either source.

This command does not build or install a release, change `live`, or write gate, rollback, or release status. It does not dispatch CI. Continue using the existing release process for production.
