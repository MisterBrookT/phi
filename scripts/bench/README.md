# bench

What phi costs in memory, CPU and time. `scripts/bench.mjs` runs the parts, compares each number with `limits.json` and prints a table; the PR job and the nightly put it on their summary page.

| Run | What |
|---|---|
| `npm run bench` | the short set, about 5 min in one go; a PR runs it as three jobs side by side (up to 2.4 min) |
| `npm run bench -- --full` | 5 runs of each part (nightly) |
| `-- --only hub,page,pi,reload,idle,long` | some parts |
| `-- --plant slow` or `leak` | a planted fault, to see it go red |

- The limits are for GitHub's Linux runners. On a Mac the numbers are printed, not judged (`--check` judges them).
- CPU time is divided by a fixed piece of work (a fresh Node that loads TypeScript) measured beside each run, because the runners differ by up to two thirds. Counts and heap are compared as they are.
- Everything runs in a scratch home on free ports, with made-up sessions and a model nobody calls. `probe.mjs` is loaded into the measured process and answers with its own counters.
- After a gain, lower the limit. A limit goes up only with the reason in the PR.
- `npm run memory` is the other view: what the phi you are using holds right now, by part, against the goal of 1 GB.
- Not covered: the installed add-ons (`scripts/perf.mjs` times Pi with them, nightly on the Mac), the relay and Otty.

## Baseline, 2026-12-26

Five runs of one commit on GitHub runners of different CPU models: the middle one, the lowest and highest, and how far apart those are.

| Number | What | Middle | Lowest to highest | Spread | Limit | Unit |
|---|---|---|---|---|---|---|
| `hub.startCpu` | hub worker start | 1177 | 1094 to 1226 | 11 % | 1840 | ms CPU |
| `hub.idleCpu` | 20 sessions connected, nothing happens | 67.2 | 60.3 to 75.0 | 22 % | 113 | ms CPU per min |
| `hub.putCpu` | one session snapshot (567 KB) arrives | 5.49 | 4.88 to 5.89 | 18 % | 8.84 | ms CPU each |
| `hub.streamCpu` | one piece of a streamed answer | 0.33 | 0.32 to 0.35 | 9 % | not judged | ms CPU each |
| `hub.putProcesses` | processes started per snapshot | 0.00 | 0.00 to 0.00 | 0 % | 0 | processes each |
| `hub.heap` | live JS heap, 20 sessions | 85.1 | 85.1 to 85.1 | 0 % | 89.2 | MB |
| `hub.memory` | memory only this process holds | 115 | 114 to 116 | 2 % | 128 | MB |
| `hub.busyGrowth` | heap kept after 300 snapshots and 600 stream pieces | 6.74 | 6.74 to 6.74 | 0 % | 7.43 | MB |
| `hub.peak` | highest resident memory | 257 | 257 to 261 | 2 % | 289 | MB |
| `page.open` | page load until the session shows | 143 | 126 to 180 | 38 % | 270 | ms |
| `page.switch` | click a session until it shows | 48.5 | 48.5 to 48.6 | 0 % | 72.9 | ms |
| `page.key` | key until painted | 47.2 | 46.6 to 47.3 | 1 % | 70.9 | ms |
| `page.openCpu` | main thread | 106 | 98.1 to 112 | 14 % | 169 | ms CPU |
| `page.switchCpu` | main thread | 14.4 | 13.3 to 16.3 | 20 % | 24.4 | ms CPU each |
| `page.keyCpu` | main thread | 4.16 | 3.53 to 5.02 | 36 % | 7.53 | ms CPU each |
| `page.heap` | after 10 switches | 3.26 | 3.25 to 3.26 | 0 % | 3.42 | MB |
| `page.nodes` | after 10 switches | 1907 | 1907 to 1907 | 0 % | 2010 | nodes |
| `pi.plain.startCpu` | plain Pi, 2 MB session | 1290 | 1279 to 1319 | 3 % | not judged | ms CPU |
| `pi.phi.startCpu` | the same with phi | 1473 | 1460 to 1502 | 3 % | 2250 | ms CPU |
| `pi.plain.idleCpu` | nothing happens | 0.45 | 0.43 to 0.63 | 44 % | not judged | ms CPU per min |
| `pi.phi.idleCpu` | nothing happens, hub connected | 92.3 | 86.4 to 101 | 16 % | 151 | ms CPU per min |
| `pi.plain.heap` |  | 50.3 | 50.2 to 50.3 | 0 % | not judged | MB |
| `pi.phi.heap` |  | 56.5 | 56.5 to 56.5 | 0 % | 59.7 | MB |
| `pi.plain.memory` |  | 76.0 | 74.9 to 76.7 | 2 % | not judged | MB |
| `pi.phi.memory` |  | 98.1 | 96.3 to 98.9 | 3 % | 110 | MB |
| `reload.kept` | heap left by 12 reloads in all | 23.9 | 23.8 to 28.9 | 21 % | not judged | MB |
| `reload.growth` | median change over the last 5 of 12 reloads | 0.08 | 0.08 to 0.10 | 25 % | 0.8 | MB per reload |
| `reload.cpu` | one /reload | 1827 | 1768 to 1844 | 4 % | 2770 | ms CPU each |
| `long.open` | 150 MB file until it is on the hub | 1533 | 1222 to 1558 | 22 % | 2340 | ms |
| `long.openCpu` |  | 1527 | 1513 to 1551 | 2 % | 2330 | ms CPU |
| `long.peak` | highest resident memory | 307 | 306 to 309 | 1 % | 376 | MB |
| `long.heap` | live JS heap after opening | 190 | 190 to 190 | 0 % | 200 | MB |

Not judged: `hub.streamCpu` (the planted slowdown gave 0.33 to 0.46 and normal runs 0.32 to 0.35, too close to noise), `reload.kept` (moves in steps of 5 MB) and plain Pi (not ours, shown to compare).

The three idle rows are from five later runs (GitHub run 51944101882). V8 cleans up its heap once, some seconds after a load (100 to 200 ms), so the window starts 30 s after it. It is a minute long, because phi's Pi builds a whole snapshot once a minute. The hub's row does not contain what the processes it starts use.

`hub.putCpu` and `hub.putProcesses` are from five later runs (GitHub run 51935516923), after the hub stopped starting `ioreg` for every snapshot. `page.heap` is from 2026-12-27 (GitHub job 161071392773, #423).

### These are first limits

- Time and CPU: 1.5 times the highest of the five runs. Five runs are too few for a tight limit on a required check. So a number that gets up to about 1.5 times slower can pass; read the table too. Counts, heap and memory have their own, tighter limits.
- After 20 CI runs, set them from the real spread. Where to read the runs: each run of the `pr` workflow has the table on its summary page and at the end of its three `bench` jobs' logs (`gh run list --workflow pr.yml --limit 20`, then `gh run view <id> --log | grep "| hub.putCpu |"`). The nightly's five runs of each part are in its artifact `bench`.
- What the planted slowdown shows with these limits (two runs, GitHub run 51924803664): `hub.putCpu`, `pi.phi.startCpu`, `reload.cpu`, `long.open` and `long.openCpu` go red.
- Not shown to go red by it: `hub.startCpu`, `hub.idleCpu`, `pi.phi.idleCpu` and every `page` time. It slows only the reading of large JSON, which these hardly do or not at all; it did not turn them red under the tighter limits either. `pi.phi.idleCpu` does go red when a Pi builds its snapshot at every heartbeat again: 372 to 424 on the five machines of run 51944101882.
