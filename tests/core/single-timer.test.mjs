// @area health @speed commit
// brook 11-03: reloads leaked timers from old module copies. A named timer replaces the previous one, from any copy.
import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
const load = () => createJiti(import.meta.url, { moduleCache: false }).import("../../plugins/core/single-timer.ts");

test("a second module copy starting the same named timer stops the first", async () => {
	const a = await load(), b = await load();
	assert.notEqual(a, b, "two copies, like before and after /reload");
	let first = 0, second = 0;
	a.singleInterval("t", () => first++, 10);
	await new Promise(r => setTimeout(r, 35));
	b.singleInterval("t", () => second++, 10);
	const seen = first;
	await new Promise(r => setTimeout(r, 50));
	assert.equal(first, seen, "the old copy's timer is stopped");
	assert.ok(second > 0);
	b.stopSingle("t");
	const s = second;
	await new Promise(r => setTimeout(r, 30));
	assert.equal(second, s);
});
