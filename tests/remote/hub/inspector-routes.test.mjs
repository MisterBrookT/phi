// @area ui-phone @speed commit
// brook 2026-12-13 (inspector PR 3): "Info: Working Directory with Copy Path, Reveal in Finder, Open in VS Code (Reveal/Open
// via a hub endpoint that runs `open -R <path>` / `code <path>` on the Mac, only for the session's own cwd)." The tabs are
// config.json `inspector.tabs`, read by GET /api/inspector.
// brook 2026-12-27: a page with an old list saved it whole and the Terminal tab was lost. POST is one action on the saved list; a whole
// list (a page of the release before) is refused.
// 12-15: hermetic under plain `node --test` too: the preload keeps this Mac's packages (a personal "Feed" tab) and config out.
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const H = process.env.PHI_HOME = mkdtempSync(join(tmpdir(), "phi-insp-"));
const { inspectorHub, inspectorRelayAllowed } = await import("../../../plugins/remote/hub/inspector-routes.ts");
const rig = () => { const runs = [], sent = []; const p = inspectorHub({ run: (c, a) => runs.push([c, ...a]) })({ publish: (...e) => sent.push(e), liveSessions: () => [{ id: "s1", name: "x", cwd: "/w/proj", busy: false }] }); return { p, runs, sent, act: async a => p.route("POST", "/api/inspector", async () => a) }; };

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

const file = () => JSON.parse(readFileSync(join(H, "config", "inspector.json"), "utf8"));
const names = () => file().tabs.map(t => t.name);

test("GET gives the default tabs; an action is saved, answered and sent to every page with a higher rev", async () => {
	const { p, sent, act } = rig(), was = (await p.route("GET", "/api/inspector")).body;
	assert.deepEqual(was.tabs.map(t => t.name), ["Info", "Board", "Files"]);
	assert.deepEqual(was.cron, { running: true, finished: false });
	const r = await act({ do: "add", section: "steps", name: "Steps", icon: "list-tree" });
	assert.equal(r.status, 200); assert.ok(r.body.rev > was.rev);
	assert.deepEqual(file().tabs.at(-1), { name: "Steps", icon: "list-tree", sections: ["steps"] });
	assert.deepEqual(sent, [["inspector", r.body]]); assert.deepEqual(p.initial(), [["inspector", r.body]], "a page that connects gets it too");
	assert.equal((await act({ do: "add", section: "steps", name: "Steps", icon: "list-tree" })).status, 200);
	assert.equal(sent.length, 1, "a second one changes nothing");
});

test("two actions at the same moment are both kept", async () => {
	const { act } = rig();
	await Promise.all([act({ do: "add", section: "terminal", name: "Terminal", icon: "terminal" }), act({ do: "rename", tab: "Files", name: "Docs" }), act({ do: "remove", tab: "Board" })]);
	assert.deepEqual(names(), ["Info", "Docs", "Steps", "Terminal"]);
});

test("a whole list from an older page is refused and says why; nothing is written", async () => {
	const { act, sent } = rig(), was = file(), r = await act({ tabs: [{ name: "Info", icon: "info", sections: ["info"] }] });
	assert.equal(r.status, 409); assert.match(r.body.error, /older Phi.*Reload/);
	assert.deepEqual(file(), was); assert.equal(sent.length, 0);
});

test("Info stays, also under another name; what cannot be done is refused with a reason", async () => {
	const { act } = rig(), no = async (a, why) => { const r = await act(a); assert.equal(r.status, 400, JSON.stringify(a)); assert.match(r.body.error, why); };
	await no({ do: "remove", tab: "Info" }, /Info stays/);
	await act({ do: "rename", tab: "Info", name: "Home" }); await no({ do: "remove", tab: "Home" }, /Info stays/);
	await act({ do: "rename", tab: "Home", name: "Info" });
	const was = file();
	assert.equal((await act({ do: "remove", tab: "gone" })).status, 200, "closed twice is closed");
	await no({ do: "rename", tab: "gone", name: "x" }, /no longer there/);
	await no({ do: "rename", tab: "Steps", name: "docs" }, /already a tab/);
	await no({ do: "rename", tab: "Steps", name: " " }, /name/);
	await no({ do: "add", name: "x", icon: "list", section: "Not A Key" }, /section key/);
	await no({ do: "nope", tab: "Steps" }, /do:/); await no({ do: "move", tab: "Steps", by: 5 }, /by:/); await no({}, /./);
	assert.deepEqual(file(), was);
});

test("a tab with several sections loads as it is; sections and tabs move, a section goes in and out; the + never touches it", async () => {
	const { act } = rig(), info = () => file().tabs[0].sections;
	assert.deepEqual(info(), ["info", "helpers", "cron", "todo", "outputs"]);
	await act({ do: "add", section: "cron", name: "Jobs", icon: "clock" }); assert.deepEqual(info(), ["info", "helpers", "cron", "todo", "outputs"]);
	await act({ do: "move", tab: "Info", section: "cron", by: -1 }); await act({ do: "section", tab: "Info", section: "todo", on: false }); await act({ do: "section", tab: "Info", section: "board", on: true });
	assert.deepEqual(info(), ["info", "cron", "helpers", "outputs", "board"]);
	await act({ do: "move", tab: "Jobs", by: -1 }); await act({ do: "move", tab: "Info", by: -1 });
	assert.deepEqual(names(), ["Info", "Docs", "Steps", "Jobs", "Terminal"]);
	await act({ do: "add", name: "Steps", icon: "list" }); assert.equal(names().at(-1), "Steps 2", "a taken name gets a number");
});
