# Bug classes and their properties

Every fixed bug whose rule is general has a fast-check property (brook 12-09, refactor phase 4). Mined from `git log`
of main (subjects with fix, broke, regress, flake, hang, leak, lost, duplicate, width), test comments that cite an
incident, and CHANGELOG. Seeds and run counts live in `tests/helpers/props.mjs` (fixed seed, 300 runs by default;
`PHI_FC_SEED` / `PHI_FC_RUNS` for a deeper search by hand). All files are commit tier (< 2 s).

| Bug class | Commits | Property | File |
|---|---|---|---|
| TUI line wider than the pane (Pi throws) | 722a17a2, 9dcc9eea, 0c64c4dd | strip lines (wordCut, todo, work line) never exceed the width, for any CJK/emoji/accent text. **Found a bug:** wordCut cut by code points (fix #184) | `phi-personal:tests/core/flow-strip-width-props.test.mjs` |
| Rows that don't read like native Pi | 62fb373b, b1fc56ed | nativeLine leaves no `·`/`•` and no foreign "click/x to expand" hint; plain rows unchanged | `tests/core/flow-native-text-props.test.mjs` |
| Tool call hangs or loads the Mac | ca76a159 (grep -D skip -r on a FIFO, 22 h), a7c19a3a (find /) | grep device skip is idempotent and covers every recursive grep; root walks without a depth limit are blocked, quoted text ignored | `tests/core/flow-bash-props.test.mjs` |
| Env leaks into child processes | 3b9c7156 (PI_SUBAGENT_*), 4536b7b3 / 7a211e58 (GIT_*) | childEnv and suiteEnv drop exactly NODE_TEST_CONTEXT, PI_SUBAGENT*, GIT_* and keep the rest | `tests/scripts/flow-env-props.test.mjs` |
| Message order | 3ecf5523 (two chat notes in one ms swapped) | any burst of notes drains in send order | `phi-personal:tests/chat/flow-note-order-props.test.mjs` |
| Lost or doubled phone messages | 426a0858, bce234a7 | see invariants D1-D3 | `tests/remote/hub/flow-prompt-delivery-model.test.mjs` |
| Reload leaks timers / loses state | dd4c11b8, e4e10ebd, ac9bca37, ea0093c5, bea45945, cea12723 | see invariants L1-L2 | `phi-personal:tests/core/flow-check-clock-model.test.mjs` |
| 4u dedupe | d255a05b, 8f3cf7a0 | see invariants I1-I4. **Found a bug:** restore made a second open item (fix #185) | `phi-personal:tests/foryou/flow-intake-model.test.mjs` |
| Release slot switching | f8982311, 6f8fe450, 12-02 fetch failures | see invariants S1-S4. **Found a bug:** rollback undone by the next --follow (fix #186) | `tests/scripts/flow-release-model.test.mjs` |
| Ratchet and quarantine drift | ee1570a3, 6f73496a, ec7c0f8e | see invariants R1-R3, Q1 | `tests/scripts/flow-ratchet-props.test.mjs` |

## Invariants (brook 12-10, the invariants report)

One row per implicit invariant: where it lives, how it is checked, the test. "Found" = the check failed on the code of
the day and the fix shipped with it.

| Invariant | Where | Check | Test |
|---|---|---|---|
| Model and context window survive pick, reload, turn edge, scope and limit edits (window = min(real, limit) iff scoped); a fast-mode refusal sticks across reload and restart | `phi-personal:plugins/account/context-cap.ts`, `account/chain.ts`, `core/fast-mode.ts` | model test on a fake Pi; reverting e1c3ba9d, d6605193, bd46152d or b7358111 each fails it. **Found:** a scope edit never reached a running session's turn edges (#222) | `phi-personal:tests/account/flow-model-window-model.test.mjs` |
| Every hub `/api` route is relay-allowed or listed Mac-only | `relayAllowed` (`remote/transports/cloudflare/relay-agent.ts`), routers in `remote/hub/remote-hub.ts` and plugin `hub.ts` | whole set read from the router sources; fails with d70e7b27's parent rule | `tests/remote/transports/cloudflare/flow-relay-allow-all-routes.test.mjs` |
| Phone outbox: at most once, in order, across hub restarts and the 200-cid window | page outbox (`remote/web/core/js/31-submit.ts`), hub cid window (`remote/hub/send-queue.ts`, phi.db kv `remote-cids`) | model test {send, retry, poll, restart} on the real hub. **Found:** send, restart, retry queued twice (#221) | `tests/remote/hub/flow-outbox-restart-model.test.mjs` |
| Every tool and shown message type has a renderer; Mac and phone draw the same row | `core/shown-renderers.ts`, `core/tool-summary.ts` | table over every registered tool x state; fast-check over argument shapes; message types read from `display: true` senders. **Found:** computer's call line threw on a non-string script (#223) | `phi-personal:tests/core/flow-every-renderer.test.mjs` |
| Status line, chat busy, helper rows and session list agree on running children; one row per child | `core/subagent-line.ts` (`runningAgents`, `stepStatus`), `subagents/subagent-widget.ts` | property over random wrappers, children and statuses. **Found:** count and rows read different statuses for a child (#229) | `phi-personal:tests/subagents/flow-one-count-props.test.mjs` |
| Every plugin dir is base or personal | `eslint.config.mjs` `BASE_PLUGINS`, `PERSONAL_PLUGINS` | whole set vs `ls plugins/` | `tests/core/flow-plugin-lists.test.mjs` |
| Config: defaults parse; unknown or retyped keys refused with the path | `core/config-schema.ts`, `config-defaults.json` | property over schema paths and JSON values | `tests/core/flow-config-props.test.mjs` |
| Baselines only shrink (file-size, types, eslint suppressions, knip, fixed waits) | the baseline files | every number compared with the merge base | `tests/scripts/flow-baselines-only-shrink.test.mjs` |
| Widgets above the input keep one fixed order | `core/widget-order.ts` | property over show/update/hide sequences | `phi-personal:tests/core/flow-widget-order-props.test.mjs` |
| Routing: chosen account never limited, provider order and lock respected, keep / next_on_limit | `account/route-decide.ts` | property over accounts, usage, failures, seats and spec | `phi-personal:tests/account/flow-route-props.test.mjs` |
| Every relay page input triggers a deploy | `RELAY_INPUTS` (`remote/transports/cloudflare/index.ts`) | transitive import walk of the Worker (already there) | `tests/remote/transports/cloudflare/worker/src/flow-deploy-hook.test.mjs` |
| Relay slot flips: the live slot always holds a checked build; pages follow KV `live` within 1 s (last good value on KV errors or junk); a socket's `?slot=` keeps its slot | `remote/transports/cloudflare/worker/router/index.ts`, `scripts/deploy-relay.mjs` `relayPlan` | model test: the real router and deploy plan over an in-memory KV, with step failures and rollback, KV errors, junk values, clock steps, page and socket requests | `tests/remote/transports/cloudflare/flow-slot-flip-model.test.mjs` |
| Status writes (jitter, group F): Pi is called exactly when a status value changes and shows the last one; reload forgets | `core/status-once.ts` | property over set/reload sequences; screen-level rules (no shifted rows, no full redraws) stay the example test `tests/core/flow-tui-jitter.test.mjs` (needs a real Pi TUI) | `tests/core/flow-status-once-props.test.mjs` |
| Phone chat state after a reconnect equals the Mac snapshot | `remote/web/core/sync-state.ts` `syncState` (embedded verbatim in `core/js/08-sessions.ts` applySync) | property on the real hub over appends, edits, shrinks, new session files, meta changes, reads, lost replies, then a reconnect read | `tests/remote/web/flow-sync-state-props.test.mjs` |
| One hub after a lost port race | `remote/hub/remote-hub.ts` | example (already there) | `tests/remote/hub/flow-idle-heartbeat.test.mjs` |

## Classes kept as example tests

Not general enough for a property; the example test stays the rule.

| Class | Commits | Test |
|---|---|---|
| Rename leftovers (the old name) | 2567609f, bc3e79bf, aebbbd26 | `tests/core/flow-no-old-name.test.mjs`, `tests/scripts/flow-rename-guard.test.mjs` |
| Phone page live sync / scroll | 11-27, 11-30 | `spec/PhoneSync.tla` (TLC), `tests/core/flow-spec-phone-sync.test.mjs` |
| Flaky tests (fixed waits) | 90346172, 9193daa9, 28521271 | `tests/core/flow-no-fixed-waits.test.mjs` |
| Computer-use clone/await crashes | 9349c0b2, f765a361, a58a1c53 | computer plugin tests |
| Footer repaint after reload | 864f4db6, bc0ca68a | footer tests, `tests/core/flow-tui-jitter.test.mjs` |
