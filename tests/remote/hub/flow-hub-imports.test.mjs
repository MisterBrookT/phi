// @area relay/pins @speed commit
// brook 2026-12-29 ("memory below 1 GB"): the server held all of Pi, about 50 MB, for one class it never used. What it
// imports must not bring the agent or the model clients in again. A session hands Pi's parts over (recordMessageBox).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";

test("phi's server loads neither Pi's agent, its model clients nor a DOM", () => {
	const hub = join(import.meta.dirname, "../../../plugins/remote/hub/remote-hub.ts");
	const code = `import { registerHooks } from "node:module"; const got = new Set();
registerHooks({ load(u, c, n) { const p = /node_modules\\/(@earendil-works\\/pi-(?:coding-agent|ai|agent-core)|undici|linkedom|@mozilla\\/readability)\\//.exec(u); if (p) got.add(p[1]); return n(u, c); } });
await import(${JSON.stringify(hub)}); process.stdout.write(JSON.stringify([...got]), () => process.exit(0));`;
	assert.deepEqual(JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })), []);
});

test("a session's own message is still drawn with the box the session handed over", async () => {
	const { recordMessageBox, shownMessage } = await import("../../../plugins/core/shown-renderers.ts"), { CustomMessageComponent, initTheme } = await import("@earendil-works/pi-coding-agent");
	initTheme("dark");
	const message = { role: "custom", customType: "note", content: "hello there", display: true, timestamp: 1 };
	assert.equal(shownMessage({ ...message }), undefined, "no box yet: the caller writes the text itself");
	recordMessageBox(CustomMessageComponent);
	assert.match(shownMessage({ ...message }).full, /^\[note\]\s+hello there$/);
});
