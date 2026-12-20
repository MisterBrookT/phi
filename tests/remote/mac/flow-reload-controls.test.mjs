// @area relay/pins @speed commit
// 2026-12-20: "nothing survives a reload". Only the new controls may start caffeinate.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

test("a replacement Mac poll is the sole owner of awake changes", async t => {
	const home = mkdtempSync(join(tmpdir(), "controls-"));
	process.env.PHI_HOME = home;
	t.after(() => rmSync(home, { recursive: true, force: true }));
	const { macControlsHub, writeControls } = await import("../../../plugins/remote/mac/mac-controls.ts");
	const file = join(home, "controls.json"), starts = [];
	for (const id of ["old", "new"]) {
		const hub = macControlsHub({ file, followMs: 5, caffeinate: () => { starts.push(id); return { kill() {} }; } })({});
		t.after(() => hub.close());
	}
	writeControls({ awake: true }, file);
	await delay(50);
	assert.deepEqual(starts, ["new"]);
});
