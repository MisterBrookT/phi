# bench

What phi costs in memory, CPU and time. `scripts/bench.mjs` runs the parts, compares each number with `limits.json` and prints a table; the PR job and the nightly put it on their summary page.

| Run | What |
|---|---|
| `npm run bench` | the short set, under 2.5 min in one go; a PR runs it as two jobs side by side |
| `npm run bench -- --full` | 5 runs of each part (nightly) |
| `-- --only hub,page,pi,long` | some parts |
| `-- --plant slow` or `leak` | a planted fault, to see it go red |

- The limits are for GitHub's Linux runners. On a Mac the numbers are printed, not judged (`--check` judges them).
- CPU time is divided by a fixed piece of work (a fresh Node that loads TypeScript) measured beside each run, because the runners differ by up to two thirds. Counts and heap are compared as they are.
- Everything runs in a scratch home on free ports, with made-up sessions and a model nobody calls. `probe.mjs` is loaded into the measured process and answers with its own counters.
- After a gain, lower the limit. A limit goes up only with the reason in the PR.
- Not covered: the installed add-ons (`scripts/perf.mjs` times Pi with them, nightly on the Mac), the relay and Otty.

## Baseline, 2026-12-26

Three runs of one commit on GitHub runners of different CPU models: the middle one, and the lowest and highest.

| Number | What | Middle | Lowest to highest | Limit | Unit |
|---|---|---|---|---|---|
| `hub.startCpu` | hub worker start | 1139 | 1123 to 1227 | 1360 | ms CPU |
| `hub.idleCpu` | 20 sessions connected, nothing happens | 1626 | 1471 to 1788 | 2160 | ms CPU per min |
| `hub.putCpu` | one session snapshot (567 KB) arrives | 7.95 | 7.76 to 8.29 | 10.2 | ms CPU each |
| `hub.streamCpu` | one piece of a streamed answer | 0.32 | 0.32 to 0.33 | 0.41 | ms CPU each |
| `hub.putProcesses` | processes started per snapshot | 1.00 | 1.00 to 1.00 | 1 | processes each |
| `hub.heap` | live JS heap, 20 sessions | 84.9 | 84.9 to 84.9 | 89.2 | MB |
| `hub.memory` | memory only this process holds | 115 | 115 to 116 | 128 | MB |
| `hub.busyGrowth` | heap kept after 300 snapshots and 600 stream pieces | 6.74 | 6.74 to 6.75 | 7.43 | MB |
| `hub.peak` | highest resident memory | 261 | 260 to 263 | 289 | MB |
| `page.open` | page load until the session shows | 112 | 109 to 162 | 222 | ms |
| `page.switch` | click a session until it shows | 48.8 | 48.4 to 48.9 | 63.5 | ms |
| `page.key` | key until painted | 47.6 | 46.7 to 48.3 | 62.7 | ms |
| `page.openCpu` | main thread | 103 | 88.6 to 103 | 129 | ms CPU |
| `page.switchCpu` | main thread | 13.8 | 13.6 to 14.7 | 18.1 | ms CPU each |
| `page.keyCpu` | main thread | 3.93 | 3.82 to 4.02 | 5.71 | ms CPU each |
| `page.heap` | after 10 switches | 3.07 | 3.07 to 3.07 | 3.23 | MB |
| `page.nodes` | after 10 switches | 1906 | 1906 to 1906 | 2010 | nodes |
| `pi.plain.startCpu` | plain Pi, 2 MB session | 1313 | 1256 to 1368 | 1470 | ms CPU |
| `pi.phi.startCpu` | the same with phi | 1507 | 1437 to 1517 | 1680 | ms CPU |
| `pi.plain.idleCpu` | nothing happens | 496 | 486 to 521 | 673 | ms CPU per min |
| `pi.phi.idleCpu` | nothing happens, hub connected | 1477 | 1459 to 1521 | 1940 | ms CPU per min |
| `pi.plain.heap` |  | 50.2 | 50.2 to 50.3 | 52.8 | MB |
| `pi.phi.heap` |  | 56.5 | 56.5 to 56.5 | 59.7 | MB |
| `pi.plain.memory` |  | 75.6 | 74.2 to 76.5 | 85.4 | MB |
| `pi.phi.memory` |  | 98.9 | 97.3 to 99.4 | 110 | MB |
| `pi.reload.heapGrowth` | median change over 10 reloads | 0.21 | 0.21 to 0.26 | 0.8 | MB per reload |
| `pi.reload.cpu` | one /reload | 1782 | 1747 to 1835 | 2110 | ms CPU each |
| `long.open` | 150 MB file until it is on the hub | 1679 | 1238 to 1823 | 1980 | ms |
| `long.openCpu` |  | 1549 | 1547 to 1578 | 1890 | ms CPU |
| `long.peak` | highest resident memory | 307 | 306 to 307 | 376 | MB |
| `long.heap` | live JS heap after opening | 190 | 190 to 190 | 200 | MB |
