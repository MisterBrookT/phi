# Code audit

2026-12-15. Hub recipe `audit-code` steps 3-4 for phi and phi-personal, from origin/main (phi 73c4cf39). Four scouts (simplify, types, tests, speed) did step 2; each finding below was checked in a scratch worktree after `npm ci`. Verified means: deletion = tests green with it applied; speedup = before/after number; bug = counterexample.

## Ranked

| # | Finding | Evidence | Size | Risk | PR |
|---|---|---|---|---|---|
| 1 | **Bug: `relinkParents` can make a session its own parent** | fast-check property (forest, no moved id in parents, no self-parent, idempotent) fails in <60 runs. Counterexample: two live sessions with the same name+cwd, A under B, A exits -> B is taken as A's reload -> `parents[B] = B`. Second case: two dead ids both claim one new session. `groups.ts:143` compared `first >= o.first`; fixed to `first >= o.last`, plus one successor per old id. Verified, 15k runs green | +9 lines, +42 test | low | **landed** phi #39 |
| 2 | Drop the 284 generated `.d.ts` in phi-personal `plugins/subagents/backend/src` | excluded by tsconfig and knip; nothing imports them (only `backend/index.d.ts`, kept). With them gone: `npm run check` ok, tsc 47 err / 437 any unchanged, knip unchanged, 31 subagent/backend test files green. Verified | -14,974 LOC | low | **landed** phi-personal #53 |
| 3 | `flow-release-watch.test.mjs` waits out a real 3 s window | `watch()` takes `now` beside `sleep`; the test runs a fake clock. 6.60 s -> 0.22 s, 8/8 pass. Verified | -6.4 s of the commit tier | low | **landed** phi #40 |
| 4 | Types ratchet "stale" (scouts: 23/86 vs baseline 18/47) | not stale: `typeCounts` after `npm ci` gives phi 18/256, phi-personal 47/437, exactly the baselines; raw `tsc` in phi also 18. The scouts' 23/86 came from a non-`npm ci` tree (missing MCP SDK, TS2307) and `.base/` files that `typeCounts` drops. Verified | 0 | none | none |
| 5 | Type-aware lint: `no-floating-promises`, `switch-exhaustiveness-check` (default counts as exhaustive), `no-misused-promises` | phi: 9 misused-promises (hub-service.ts:210, mcp.ts:137, remote-hub.ts:396,733, term-host.ts:166, term-proxy.ts:69, relay-agent.ts:188,252, share-links.ts:66), 0 floating, 0 switch. phi-personal: floating route-log.ts:55, phi-anthropic/stream.ts:479; misused docs-watch.ts:21. Cost: phi lint 1.8 s -> 3.8 s, phi-personal 5.4 s -> 9.3 s. Fine for the pr gate; too slow for pre-commit. Verified | 12 sites | low-med (each is an async handler; read before fixing) | lint: type-aware rules in the pr gate |
| 6 | Hub page sent uncompressed on direct (LAN/Tailscale) access | `remote-hub.ts:175 send()` has no content-encoding. The relay path is served by the Cloudflare worker (`worker/src/index.ts:31`), which the edge compresses. Only pins gzip (`pin-proxy.ts:50`). v1 487 KB -> 144 KB gzip, v2 190 KB -> 58 KB; gzip once at build. Sizes verified, wire effect not measured | -343 KB/page load | low-med (hub hot path) | hub: gzip the page when `accept-encoding` has it |
| 7 | Commit-tier sleep loops | `flow-term-host-orphan` 2.2 s: its 100 ms poll is not the cost; term-host checks its hub only every 1000 ms (`term-host.ts:206`), so a test-only shorter interval is needed. `flow-timer-never-crashes` 1.7 s: 1.6 s is the deliberate 1.5 s held write lock, not the 10 ms poll. Not landed | ~1.5 s | low | term-host: orphan check interval as an option |
| 8 | Commit tier over the 10 s budget | on this Mac under load: 14-42 s run to run (scout: 28.6 s); #40 takes off 6.4 s. The rest is spread across files; the budget needs per-file work or a higher number | - | - | after #40, re-measure |
| 9 | Prune the vendored pi-subagents backend to what phi-personal reaches | 87.8k JS LOC for a 662-line plugin; knip skips the vendor by config. Not verified | ~40-50k LOC | high (upstream code, live subagents) | own design PR |
| 10 | `any` and optional-everything shapes in `remote-hub.ts`, `remote/index.ts`, `remote-state.ts:63-70` | 26+25+13 `any`; 9 of 18 phi tsc errors are in remote-hub.ts. Not verified | ~60 `any` | medium | types: RemoteMessage/RemoteTool unions |
| 11 | `BROWSER_JOBS = 2` (`scripts/test-run.mjs:114`) | browser files use 1-5 s CPU against 20-94 s wall; 4 was red before. Not verified | ~2x page tier | medium (flakes) | test-runner: 4 jobs after ui-phone is green |
| 12 | `release.mjs:315,328` `rmSync(dir)` on a failed check | could delete the dir `live.previous` points to on a manual re-run of the previous sha. Not verified (no counterexample built) | - | medium | model test in flow-release-model |
| 13 | `alert.ts:40` `at[id] ?? now` | a key in SENT without SENT_AT never reminds; `fixed` deletes SENT, not SENT_AT. Read only, no failing test | - | low | property over {text, fixed, clock} |
| 14 | Small dead code in phi-personal | knip: `avatarkit.ts` avatarDir:18, sourceOf:22, resolveWho:70, WhoSource:14; 2 dead entry globs and ~21 stale hints in `knip.config.js`. Verified by knip | ~40 LOC | low | knip clean-up |

## Notes

- Lint counts are with the existing suppressions turned off; the extra rules applied to plugins/ and scripts/ .ts only.
- Commit-tier wall times on this Mac move 2-3x with load, so only per-file before/after numbers are reported.
