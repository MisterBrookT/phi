// @area health @speed commit
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// Migration step 1 (docs/archive/architecture-map.md): every store that is not yet in the event log gets a mirror event,
// written next to the old file. Append only; nothing reads it yet.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const T = mkdtempSync(join(tmpdir(), "writers-"));
process.env.STATE_EVENTS = join(T, "events"); process.env.PHI_HOME = join(T, "phi"); process.env.PHI_PROACTIVE_DIR = join(T, "pro");
mkdirSync(process.env.PHI_HOME, { recursive: true }); mkdirSync(process.env.PHI_PROACTIVE_DIR, { recursive: true });
const S = await import("../../state/index.ts");
const ev = (kind, subj, event) => S.read(kind, subj).filter(e => e.event === event);


test("the mirror never writes the real log under a test without STATE_EVENTS", () => {
	const keep = process.env.STATE_EVENTS; delete process.env.STATE_EVENTS;
	try { S.mirror("session", "zz", "status", {}, "t"); } finally { process.env.STATE_EVENTS = keep; }
	assert.equal(S.read("session", "zz").length, 0);
});
