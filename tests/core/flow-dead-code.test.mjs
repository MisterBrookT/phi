// @area models @speed commit
// brook 11-10: "stale one can of course removed... consistency part, agreed" (Phi core audit, step 1).
// oauth.ts, refresh-persistence.ts and session-label.ts had no importers; Pi's built-in login and claude-auth.ts handle auth.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

test("dead phi-anthropic auth shims and core/session-label stay deleted", () => {
  for (const f of ["plugins/phi-anthropic/oauth.ts", "plugins/phi-anthropic/refresh-persistence.ts", "plugins/core/session-label.ts"])
    assert.equal(existsSync(new URL(`../../${f}`, import.meta.url)), false, f);
});
