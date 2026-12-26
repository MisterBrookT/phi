# core

Shared pieces 2+ plugins use, and nothing else (`tests/flow-depcruise.test.mjs`): settings and data (`config*.ts`, `phidb.ts`), the tools panel (`/tool`), session launch and liveness, the Mac's screen strip, questions and plans, model routing hooks.

## How it is built

The files listed in `pi.extensions` (package.json) are Pi extensions; the rest are modules other plugins import. Most files say their job in their first lines. Which data file each one writes: `tests/one-owner.json`.

- **Check:** `npm run doctor`; `node --test tests/flow-depcruise.test.mjs tests/core/launch-guard.test.mjs tests/remote/flow-no-idle-close.test.mjs`.
