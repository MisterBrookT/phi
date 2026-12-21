// @area ui-phone @speed commit
// @passes-on-base hermetic fix: the base passes under the runner preload; it failed only under plain node --test on this Mac
// brook 2026-12-13 (inspector PR 3): "Info: Working Directory with Copy Path, Reveal in Finder, Open in VS Code (Reveal/Open
// via a hub endpoint that runs `open -R <path>` / `code <path>` on the Mac, only for the session's own cwd)." The tabs are
// config.json `inspector.tabs`, read and saved by GET/POST /api/inspector.
// 12-15: hermetic under plain `node --test` too: the preload keeps this Mac's packages (a personal "Feed" tab) and config out.
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const H = process.env.PHI_HOME = mkdtempSync(join(tmpdir(), "phi-insp-"));
const { inspectorHub, inspectorRelayAllowed } = await import("../../../plugins/remote/hub/inspector-routes.ts");
const rig = () => { const runs = []; const p = inspectorHub({ run: (c, a) => runs.push([c, ...a]) })({ liveSessions: () => [{ id: "s1", name: "x", cwd: "/w/proj", busy: false }] }); return { p, runs }; };

test("reveal and open run only for the session's own cwd", async () => {
	const { p, runs } = rig();
	assert.equal((await p.route("POST", "/api/reveal", async () => ({ session: "s1", how: "finder", path: "/w/proj" }))).status, 200);
	assert.equal((await p.route("POST", "/api/reveal", async () => ({ session: "s1", how: "code", path: "/w/proj" }))).status, 200);
	// brook 12-18: "Open in VS Code does nothing": the `code` CLI is not installed, so it opens the app by name.
	assert.deepEqual(runs, [["open", "-R", "/w/proj"], ["open", "-a", "Visual Studio Code", "/w/proj"]]);
	for (const b of [{ session: "s1", how: "finder", path: "/etc" }, { session: "s1", how: "code", path: "/w/proj/../x" }, { session: "nope", how: "finder", path: "/w/proj" }])
		assert.equal((await p.route("POST", "/api/reveal", async () => b)).status, 403, JSON.stringify(b));
	assert.equal(runs.length, 2, "a refused path runs nothing");
	assert.equal(inspectorRelayAllowed("/api/reveal", "POST"), false, "the relay never forwards it");
});

test("GET /api/inspector gives the default tabs; POST saves a checked list into config/inspector.json", async () => {
	const { p } = rig();
	const initial = (await p.route("GET", "/api/inspector")).body;
	assert.deepEqual(initial.tabs.map(t => t.name), ["Info", "Board", "Files"]);
	assert.deepEqual(initial.cron, { running: true, finished: false });
	const tabs = [{ name: "Run", icon: "bolt", sections: ["cron", "helpers"] }];
	assert.equal((await p.route("POST", "/api/inspector", async () => ({ tabs }))).status, 200);
	assert.deepEqual(JSON.parse(readFileSync(join(H, "config", "inspector.json"), "utf8")).tabs, tabs);
	assert.deepEqual((await p.route("GET", "/api/inspector")).body.cron, { running: true, finished: false });
	assert.equal((await p.route("POST", "/api/inspector", async () => ({ tabs: [{ name: "", icon: "x", sections: [] }] }))).status, 400, "a bad list is refused");
});
