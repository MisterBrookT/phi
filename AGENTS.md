# AGENTS.md

Behavior is defined by tests/: each rule is a comment on its test. Rules a check enforces are not repeated here; `docs/code_quality.md` maps each to its check. This file keeps only what no check catches.

## Working

- `npm test` (<= 10 s): the fast tests of the changed files; run it while working and before the PR. `npm run test:slow` when a change needs the browser/hub/Pi/tmux tests here (one at a time machine-wide, it waits for the lock). The rest is CI's and the nightly's; never run an unfiltered suite on the Mac.
- docs/ = current state only; history goes in the PR text (what changed, why, its test), which becomes the commit message on `main`. CHANGELOG.md is closed. Data rule: `docs/data-model.md`.
- Personal plugins (4u, accounts, providers, chat, computer, health, history, time, ...) live in the private repo `MisterBrookT/phi-personal`; a test of their behaviour belongs there. Open PRs with `pr` in each repo.
- Diagnostics never open the inspector (SIGUSR1, --inspect) on a live user pi: start your own pi in tmux to profile.
- Phone pages: give tests that depend on layout one case per layout (iPhone ~402px, iPad ~1180px, monitor 1920px).
- Waiting on a PR or a release: `node scripts/wait.mjs pr <n>` / `wait.mjs live <n>` as a background job; never a sleep loop.
- Never git stash in a worktree; commit WIP on its branch instead.
- The Mac runs the checked release `~/.phi/live`, never the checkout (`docs/releases.md`). Mac plugin changes are picked up by `remote-autoreload`; confirm the pickup. Phone relay deploys: `docs/method/remote.md`.

## Phone UI dev loop

- Never boot the iOS Simulator without asking brook first, and shut it down when done (`scripts/sim stop` + `xcrun simctl shutdown all`); it overloaded the Mac into a kernel panic on 12-08. Default to headless Chromium at the layout widths.
- `npm run sim` opens the phone page in the Simulator against the live hub; `scripts/sim shot [file]` saves a screenshot.
