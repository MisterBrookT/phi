// @area health @speed commit
// @passes-on-base 2026-12-26 flake fix: writes the watched file until the watcher answers; same rule
// 2026-12-20: "nothing survives a reload" even if the new copy never registers the old names.
// Bug behind it: a reload left the old intervals running.
import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { piSession } from "../helpers/pi-session.mjs";

test("two Pi reloads retire old intervals, timeouts, watchers and listeners", async t => {
	const dir = mkdtempSync(join(tmpdir(), "reload-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	process.env.PHI_HOME = process.env.PI_CODING_AGENT_DIR = dir;
	const resources = await import("../../plugins/core/single-timer.ts");
	const counts = [];
	const { session, extensionErrors } = await piSession(t, undefined, { extensions: [pi => {
		resources.default(pi);
		const id = counts.length, hits = [0, 0, 0, 0];
		counts.push(hits);
		resources.singleInterval("tick" + id, () => hits[0]++, 5);
		const loop = () => { hits[1]++; resources.singleTimeout("loop" + id, loop, 5); };
		loop();
		resources.singleWatch("watch" + id, dir, () => hits[2]++);
		resources.singleListener("listen" + id, process, "phiProbe", () => hits[3]++);
	}] });
	for (let i = 0; i <= 2; i++) {
		if (i) await session.reload();
		assert.equal(counts.length, i + 1);
		const old = structuredClone(counts.slice(0, i));
		process.emit("phiProbe");
		// Write again on each try: a watcher that starts late on a busy machine misses a single write.
		for (const end = Date.now() + 20_000; !counts[i].every(Boolean) && Date.now() < end;) { appendFileSync(join(dir, "probe"), "x"); await delay(10); }
		await delay(30);
		assert.ok(counts[i].every(Boolean));
		assert.deepEqual(counts.slice(0, i), old);
		assert.deepEqual(extensionErrors, []);
	}
});
