// @area ui-phone @speed pr
// @passes-on-base 2027-01-01: an existing check of phi's own code, taken over from the add-on's tests; the code did not change
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 11-15: "add learn session ... Use the book icon." brook 11-23 (sidebar v2): "4u and learn should not be special
// ad-hoc rows." "4u and learn are not special. Each is just a Pi session running a different agent." The phone has no learn
// entry; a running learn session is an ordinary row (flow-sidebar-v2.test.mjs). The hub keeps POST /api/learn: one idle start in ~.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../helpers/temp-dir.mjs";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

test("launch command carries --skill and no prompt for learn", async () => {
	const { launchCommand } = await import("../../../plugins/core/launch.ts");
	const l = launchCommand("/Users/x", { sessionId: "phi-learn", name: "learn", skill: "/Users/x/.pi/agent/skills/learn" });
	assert.match(l.args.at(-1), /--session-id 'phi-learn' --name 'learn' --skill '\/Users\/x\/\.pi\/agent\/skills\/learn'$/);
});

// brook 2026-12-30, phi on a clean home: a Mac without the learn skill gets a plain answer, not a Pi started with a path that is not there.
test("POST /api/learn without the learn skill says so and starts nothing; with it, one start in the home folder", async t => {
	const home = tempDir("learn-"), starts = [], token = "t".repeat(43);
	const hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: join(home, ".phi"), home, launch: async (cwd, _s, o) => { starts.push([cwd, o.sessionId, o.skill]); } });
	t.after(() => hub.close());
	const learn = async () => { const r = await fetch(`http://127.0.0.1:${hub.port}/api/learn`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" }); return { status: r.status, body: await r.json() }; };
	assert.deepEqual(await learn(), { status: 404, body: { error: "The learn skill is not installed" } });
	assert.deepEqual(starts, []);
	const skill = join(home, ".pi/agent/skills/learn"); mkdirSync(skill, { recursive: true });
	assert.equal((await learn()).status, 202, "installed a moment later: it starts at once");
	assert.deepEqual(starts, [[home, "phi-learn", skill]]);
});

test("repeated taps while learn starts launch it once, under the name learn", async t => {
	const home = tempDir("learn-"), launches = [], token = "m".repeat(43); mkdirSync(join(home, ".pi/agent/skills/learn"), { recursive: true });
	const hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: join(home, ".phi"), home, launch: async (_cwd, _s, o) => { launches.push(o.name); } });
	t.after(() => hub.close());
	const tap = () => fetch(`http://127.0.0.1:${hub.port}/api/learn`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: "{}" }).then(r => r.status);
	assert.deepEqual((await Promise.all([tap(), tap(), tap(), tap(), tap()])).sort(), [200, 200, 200, 200, 202]);
	assert.deepEqual(launches, ["learn"], "five fast taps (brook 11-15: five tabs) start one session, not named after the folder (me-2..5)");
});
