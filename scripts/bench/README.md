# bench

What phi costs in memory, CPU and time. `scripts/bench.mjs` runs the parts, compares each number with `limits.json` and prints a table; the PR job and the nightly put it on their summary page.

| Run | What |
|---|---|
| `npm run bench` | the short set, about 3.5 min in one go; a PR runs it as two jobs side by side (about 1.3 and 2.3 min) |
| `npm run bench -- --full` | 5 runs of each part (nightly) |
| `-- --only hub,page,pi,reload,long` | some parts |
| `-- --plant slow` or `leak` | a planted fault, to see it go red |

- The limits are for GitHub's Linux runners. On a Mac the numbers are printed, not judged (`--check` judges them).
- CPU time is divided by a fixed piece of work (a fresh Node that loads TypeScript) measured beside each run, because the runners differ by up to two thirds. Counts and heap are compared as they are.
- Everything runs in a scratch home on free ports, with made-up sessions and a model nobody calls. `probe.mjs` is loaded into the measured process and answers with its own counters.
- After a gain, lower the limit. A limit goes up only with the reason in the PR.
- Not covered: the installed add-ons (`scripts/perf.mjs` times Pi with them, nightly on the Mac), the relay and Otty.

## Baseline, 2026-12-26

Five runs of one commit on GitHub runners of different CPU models: the middle one, the lowest and highest, and how far apart those are.

| Number | What | Middle | Lowest to highest | Spread | Limit | Unit |
|---|---|---|---|---|---|---|
| `hub.startCpu` | hub worker start | 1177 | 1094 to 1226 | 11 % | 1360 | ms CPU |
| `hub.idleCpu` | 20 sessions connected, nothing happens | 1655 | 1415 to 1821 | 25 % | 2160 | ms CPU per min |
| `hub.putCpu` | one session snapshot (567 KB) arrives | 7.37 | 6.93 to 8.90 | 27 % | 10.2 | ms CPU each |
| `hub.streamCpu` | one piece of a streamed answer | 0.33 | 0.32 to 0.35 | 9 % | not judged | ms CPU each |
| `hub.putProcesses` | processes started per snapshot | 1.00 | 1.00 to 1.00 | 0 % | 1 | processes each |
| `hub.heap` | live JS heap, 20 sessions | 85.1 | 85.1 to 85.1 | 0 % | 89.2 | MB |
| `hub.memory` | memory only this process holds | 115 | 114 to 116 | 2 % | 128 | MB |
| `hub.busyGrowth` | heap kept after 300 snapshots and 600 stream pieces | 6.74 | 6.74 to 6.74 | 0 % | 7.43 | MB |
| `hub.peak` | highest resident memory | 257 | 257 to 261 | 2 % | 289 | MB |
| `page.open` | page load until the session shows | 143 | 126 to 180 | 38 % | 222 | ms |
| `page.switch` | click a session until it shows | 48.5 | 48.5 to 48.6 | 0 % | 63.5 | ms |
| `page.key` | key until painted | 47.2 | 46.6 to 47.3 | 1 % | 62.7 | ms |
| `page.openCpu` | main thread | 106 | 98.1 to 112 | 14 % | 129 | ms CPU |
| `page.switchCpu` | main thread | 14.4 | 13.3 to 16.3 | 20 % | 18.1 | ms CPU each |
| `page.keyCpu` | main thread | 4.16 | 3.53 to 5.02 | 36 % | 5.71 | ms CPU each |
| `page.heap` | after 10 switches | 3.08 | 3.08 to 3.08 | 0 % | 3.23 | MB |
| `page.nodes` | after 10 switches | 1907 | 1907 to 1907 | 0 % | 2010 | nodes |
| `pi.plain.startCpu` | plain Pi, 2 MB session | 1290 | 1279 to 1319 | 3 % | not judged | ms CPU |
| `pi.phi.startCpu` | the same with phi | 1473 | 1460 to 1502 | 3 % | 1680 | ms CPU |
| `pi.plain.idleCpu` | nothing happens | 482 | 466 to 533 | 14 % | not judged | ms CPU per min |
| `pi.phi.idleCpu` | nothing happens, hub connected | 1470 | 1442 to 1520 | 5 % | 1940 | ms CPU per min |
| `pi.plain.heap` |  | 50.3 | 50.2 to 50.3 | 0 % | not judged | MB |
| `pi.phi.heap` |  | 56.5 | 56.5 to 56.5 | 0 % | 59.7 | MB |
| `pi.plain.memory` |  | 76.0 | 74.9 to 76.7 | 2 % | not judged | MB |
| `pi.phi.memory` |  | 98.1 | 96.3 to 98.9 | 3 % | 110 | MB |
| `reload.kept` | heap left by 12 reloads in all | 23.9 | 23.8 to 28.9 | 21 % | not judged | MB |
| `reload.growth` | median change over the last 5 of 12 reloads | 0.08 | 0.08 to 0.10 | 25 % | 0.8 | MB per reload |
| `reload.cpu` | one /reload | 1827 | 1768 to 1844 | 4 % | 2110 | ms CPU each |
| `long.open` | 150 MB file until it is on the hub | 1533 | 1222 to 1558 | 22 % | 1980 | ms |
| `long.openCpu` |  | 1527 | 1513 to 1551 | 2 % | 1890 | ms CPU |
| `long.peak` | highest resident memory | 307 | 306 to 309 | 1 % | 376 | MB |
| `long.heap` | live JS heap after opening | 190 | 190 to 190 | 0 % | 200 | MB |

Not judged: `hub.streamCpu` (the planted slowdown gave 0.44 against a limit of 0.41, too close to noise), `reload.kept` (moves in steps of 5 MB) and plain Pi (not ours, shown to compare).
