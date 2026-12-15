# Prune plan: phi-personal's vendored pi-subagents backend

Date: 2026-12-15. Plan only, no code changed. Audit item 9 (`report.md`).

## What is there (measured on phi-personal origin/main, f299121)

- `plugins/subagents/backend`: pi-subagents **0.87.0** (MIT, nicobailon/pi-subagents), copied in on 11-21 and patched in place. Upstream npm is at **0.90.0**.
- 290 JS/MJS/CJS files, **89.7k lines** (wc -l, `.d.ts` already dropped in #53). Phi's own wrapper `plugins/subagents/*.ts`: 814 lines.

| dir | lines | note |
|---|---:|---|
| `src/runs/background` | 21.7k | async runner, spawned by path |
| `src/runs/shared` | 20.9k | incl. codex / cursor / herdr adapters (630) |
| `src/runs/foreground` | 11.5k | the executor (7.8k code lines in one file) |
| `src/agents` | 7.4k | agent discovery and frontmatter |
| `src/tui` | 6.9k | widgets; phi re-renders most of it |
| `src/workflows` | 5.1k | scripted multi-agent workflows |
| `src/shared` | 4.7k | |
| `src/extension` | 4.5k | `index.js` registers the tools |
| `src/slash` | 2.3k | slash commands |
| `src/intercom` | 1.8k | |
| `src/api`, `integrations`, `watchdog`, `policy` | 0.9k | |

## What we actually use

- One entry: `plugins/subagents/index.ts` imports `./backend/index.js` (default export `registerSubagents`) and calls it with a proxied `pi`.
  The proxy **drops `registerCommand`** (so every slash command upstream registers is dead at runtime), drops the `bg_wait` tool,
  rewrites `subagent_supervisor` and `subagent`, and re-renders notices.
- Direct imports from phi-personal into the backend (plugins and tests): `src/tui/fleet-status.js`, `src/tui/subagent-messages.js`,
  `src/tui/render.js`, `src/runs/shared/{subagent-prompt-runtime,subagent-control,child-session,child-launch}.js`,
  `src/runs/foreground/subagent-executor.js`, `src/runs/background/{notify,async-execution}.js`, `src/extension/{config,schemas}.js`,
  `src/agents/agents.js`, `src/shared/child-session-name.js`, `bridge.ts`.
- **knip reachability with the vendor ignore removed** (entry = `backend/index.js` + `backend/*.{mjs,cjs}`, `ignoreIssues` cleared;
  with and without tests as entries): **11 files / 6.8k lines unreachable by import, 473 unused exports**. All 11 are reached at run
  time anyway: `async-execution.js` and `binary-bootstrap.js` spawn `subagent-runner(-bootstrap).js` by path, and the runner imports
  the other 9 (codex / cursor / herdr adapters, runner-child-*, session-tokens). So **file-level reachability trims ~0 lines**.
  The 473 unused exports are mostly upstream API surface; removing them saves a few hundred lines at most.

Conclusion: static reachability is not the lever. The real cut is by **feature** (code that is reachable but never runs in Phi).

## What to cut (by feature)

| cut | lines | why it is safe | confidence |
|---|---:|---|---|
| `src/slash` + its registration in `extension/index.js` | ~2.3k | the proxy makes `registerCommand` a no-op | high |
| external-agent adapters: `runs/shared/{codex-exec,cursor-agent,herdr-external}-adapter*`, `extension/herdr-pi-bridge.js` | ~0.9k | Phi runs Pi children only; verify no agent file sets an external runtime | medium |
| `src/intercom` | ~1.8k | Phi has its own chat plugin; verify `contact_supervisor` is not the path children use | low until checked |
| `src/workflows` | ~5.1k | only if Phi's workflows (`workflows.config.ts`) do not use upstream workflow scripts; the wrapper mentions `workflowRunId`, so today they likely do | low |
| unused exports (knip, 473) | few hundred | dead API surface | high, but low value |

Realistic: **~3-5k lines** with high/medium confidence, up to ~10k if intercom and workflows turn out unused. The report's 40-50k guess does not hold: the runner, executor and agents code (≈60k) is what runs.

## Options

1. **Pin upstream as an npm dependency + a small patch** (`patch-package` or a fork tag). Our in-tree edits become one reviewed patch file; the vendored 89.7k lines leave the repo (they move to `node_modules`, outside lint, knip, file-size and tsc by default). Upgrades are `npm i pi-subagents@x` + re-apply the patch. Cost: first diff our copy against 0.87.0 to extract the patch; Node strips TS types only outside `node_modules`, fine here since the backend is JS (`bridge.ts` stays in phi-personal).
2. **Trim in place by feature** (table above). Keeps the code in-repo, saves 3-10k lines, but every upstream merge gets harder.
3. Both: option 1, and send the feature flags upstream (disable slash, adapters) so the patch stays small.

**Recommendation: option 1.** It removes all 89.7k lines from our tree for one patch file, which is what the audit wanted (agents and checks stop reading upstream code), and keeps upgrades a version bump. Trimming in place (2) fights the "upgrades are a merge we choose" rule for a smaller win.

## Steps (option 1)

1. `git diff` our `backend/` against the published `pi-subagents@0.87.0` tarball (`npm pack pi-subagents@0.87.0`), and list each local change with its reason (most are in phi-personal history since cd6950b).
2. Decide per change: move it into the wrapper (`plugins/subagents/*.ts`, preferred), or keep it in `patches/pi-subagents+0.87.0.patch` (patch-package, `postinstall`).
3. Add `pi-subagents@0.87.0` to dependencies, point `index.ts` and the direct imports (list above) at `pi-subagents/...` (check its `exports` map allows the deep paths; if not, the patch adds them).
4. Delete `plugins/subagents/backend`, its knip entries/ignores, the eslint ignore, its file-size baseline rows.
5. Then a separate PR: bump to 0.90.0 with the patch re-applied.

## Risks

- Live subagents break (they run every session). Mitigate: land behind the release check, which runs a subagent end to end; keep the old dir for one release (revert = restore the import).
- Deep imports into upstream internals (13 paths above) may not be exported by the package: needs the patch or an exports entry.
- The runner is spawned by file path: the path must resolve inside `node_modules` in the release folder (release.mjs clones node_modules; check `addPackages` puts the dependency where the base resolves it).
- Local patches we forgot: step 1's diff is the guard; any hunk with no reason is a question for brook, not dropped silently.

## How to verify

- phi-personal: `tests/subagents/*` (31 files) green; `npm run check`; knip clean with no backend ignores.
- phi base: `scripts/release-check.mjs` chain (hub, session, prompt answered, a subagent run) green on a candidate with the new pin.
- Manual: start a subagent, a background subagent, `/reload` mid-run (`flow-survives-reload`), a workflow run if workflows stay.
- Size: `git ls-files plugins/subagents | xargs wc -l` before/after (expect -89.7k + patch size).
