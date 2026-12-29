// @area tools @speed pr
// @passes-on-base a budget for the memory phi holds today; the made-up leaks prove that it can fail
// brook 2026-12-29 ("our memory usage must be below 1GB, set this as goal"): what was won must not creep back. MB of JS heap and
// buffers after a clean-up, in a process of its own; the limits are about a third above what was measured on 2026-12-30 (in brackets).
// A limit that is passed: find what holds the memory first; raise it only for something brook uses.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const probe = fileURLToPath(new URL("../helpers/memory-probe.mjs", import.meta.url)), hermetic = fileURLToPath(new URL("../helpers/hermetic.mjs", import.meta.url));
const LIMITS = {
	server: { empty: 21, sessions: 29, grew: 6 }, // [15.9] just started; [22.0] 20 chats of 200 messages, 0.6 MB of text each; [1.3] 800 updates later
	session: { empty: 44, grew: 6 }, // [33.1] a new session with phi's plugins, Pi included; [2.9] 50 turns of 7 KB
};
async function held(part, leak, cache) {
	const { stdout } = await promisify(execFile)(process.execPath, ["--expose-gc", "--import", hermetic, probe, part], { env: { ...process.env, LEAK: leak ? "1" : "", NODE_COMPILE_CACHE: cache }, maxBuffer: 1 << 26 });
	return JSON.parse(/^HELD (.*)$/m.exec(stdout)[1]);
}
const over = (part, got) => Object.entries(LIMITS[part]).filter(([k, max]) => !(got[k] <= max)).map(([k, max]) => `${part} ${k}: ${got[k]} MB, limit ${max}`);

for (const part of ["server", "session"]) test(`the ${part} stays within its memory budget, and a leak is noticed`, async t => {
	// Measured as phi runs, with Node's compile cache filled: without it the server holds 12 MB more (the first run on a CI machine).
	const cache = mkdtempSync(join(tmpdir(), "phi-mem-cache-")); t.after(() => rmSync(cache, { recursive: true, force: true }));
	await held(part, false, cache);
	const [real, leaking] = await Promise.all([held(part, false, cache), held(part, true, cache)]);
	assert.deepEqual(over(part, real), []);
	assert.deepEqual(over(part, leaking).map(x => x.split(":")[0]), [`${part} grew`]);
});
