# core

Shared pieces 2+ plugins use: knobs, launch guard, 4u queue, tool settings, cache watch.

## How it is built

No Pi extension of its own except `capabilities.ts` and `tool.ts` (in `pi.extensions`); the rest are modules other plugins import. Rule: only code 2+ plugins use lives here (`tests/flow-depcruise.test.mjs`).

- Settings and data: `config.ts` (strict load of `~/.phi/config.json`), `config-schema.ts` (every key), `config-defaults.json` (every default), `env.ts`, `phidb.ts` (`~/.phi/phi.db`), `hub-paths.ts`
- Tools panel (`/tool`): `tool*.ts`, `capabilit*.ts`
- Session launch and liveness: `launch*.ts`, `live-*.ts`, `session-cache.ts`, `stale.ts`, `turn-resume.ts`
- Mac screen strip and widgets: `strip-line.ts`, `screen-state.ts`, `widget-order.ts`, `subagent-line.ts`
- Questions, plans, talk, chat waits: `ask-*.ts`, `question-events.ts`, `plan-state.ts`, `talk.ts`, `chat-waiting.ts`
- Model routing hooks: `model-auto.ts`, `route-outcome.ts`, `fast-mode.ts`
- Math span detector: `math-spans.ts` (`$…$` / `$$…$$`, currency stays text), used by the Mac TUI (the math plugin, in phi-personal) and the phone (`plugins/remote`)
- Model choices: `models.ts`, the one place with model names, by role (`main`, `fallback`, `4u`, `4u-round`, `search`, `helper-fallback`); a role is `{provider, family, version}`; version `newest` resolves against Pi's catalog; defaults in `config-defaults.json`, `~/.phi/config.json` `models` overrides

## Ownership

- **Writes:** ~/.phi/config.json `accounts` only (`writeAccounts`), ~/.phi/run/{registered,registered-at-shutdown,auto-launches}.json, ~/.phi/proactive/queue.jsonl, activity.json, memory-seen.json, phi-tools.json, cache-watch events.
- **Check:** `npm run doctor`; `node --test tests/flow-depcruise.test.mjs tests/core/launch-guard.test.mjs tests/remote/flow-no-idle-close.test.mjs`.
