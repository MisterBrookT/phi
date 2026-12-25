// @area ui-phone @speed pr
// 2026-12-25 (M6, the page parts move to phi): pi-x's command makes the health views, the hub runs it. Rules: a view and one
// argument (with spaces) reach the command as they are; anything else never does; a slow view is {pending} and fetched by its
// run; without the command the tab is not offered.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fakeHealth } from "../../helpers/fake-health.mjs";
import { healthHub, healthRelayAllowed } from "../../../plugins/remote/hub/health.ts";

const dir = mkdtempSync(join(tmpdir(), "health-")), fake = fakeHealth(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const hub = (o = {}) => { const h = healthHub(o)({ liveSessions: () => [] }); return (path, method = "GET") => h.route(method, path, async () => undefined); };
test.beforeEach(() => { process.env.PHI_PACKAGES = dir; fake.reset(); });

test("the summary, a view and its argument reach the command as they are", async () => {
	const call = hub();
	assert.equal((await call("/api/health")).body.sections[0].title, "Health");
	assert.equal((await call("/api/health/dev")).body.view, "dev");
	assert.deepEqual((await call("/api/health/agents/week%20phi")).body.sections, [{ title: "agents detail", lines: ["week phi"] }]);
	assert.deepEqual(fake.calls(), [[], ["dev"], ["agents", "week phi"]]);
});

test("an option, a path or a broken escape never reaches the command", async () => {
	const call = hub();
	for (const bad of ["--eval", "%2Fetc", "a%20b", "%", "dev/--x", "dev/%0A", "x".repeat(41)]) assert.equal((await call("/api/health/" + bad)).status, 400, bad);
	assert.equal(call("/api/health", "POST"), undefined); assert.equal(call("/api/healthy"), undefined);
	assert.deepEqual(fake.calls(), []);
});

test("a slow view is pending, then fetched by its run; a crash is an error", async () => {
	fake.mode({ slow: "agents", ms: 500 });
	const call = hub({ answerMs: 50 }); let r = await call("/api/health/agents");
	assert.ok(r.body.pending);
	for (let n = 0; r.body.pending && n < 100; n++) r = await call("/api/health/run/" + r.body.pending);
	assert.equal(r.body.view, "agents"); assert.equal(fake.calls().length, 1);
	fake.mode({ crash: true });
	assert.deepEqual(await hub()("/api/health"), { status: 502, body: { error: "The health command failed" } });
});

// 2026-12-25: agents and rhythm took 75 and 82 s on a cold cache. Past the limit the answer says so, and asking again is a new run.
test("a view over the time limit says so, and the next ask runs the command again", async () => {
	fake.mode({ slow: "rhythm", ms: 60_000 });
	const call = hub({ limitMs: 1500 });
	assert.deepEqual(await call("/api/health/rhythm"), { status: 504, body: { error: "Health took over 2 s; try again" } });
	fake.mode({});
	assert.equal((await call("/api/health/rhythm")).body.view, "rhythm"); assert.equal(fake.calls().length, 2);
});

test("the tab is offered only when a package has the command", async () => {
	const call = hub();
	assert.deepEqual(await call("/api/health-tab"), { status: 200, body: { available: true } });
	process.env.PHI_PACKAGES = "";
	assert.deepEqual(await call("/api/health-tab"), { status: 200, body: { available: false } });
	assert.equal((await call("/api/health")).status, 404); assert.deepEqual(fake.calls(), []);
});

test("the phone may read every health route, and nothing else", () => {
	for (const path of ["/api/health-tab", "/api/health", "/api/health/dev", "/api/health/agents/week%20phi", "/api/health/run/abc"]) { assert.ok(healthRelayAllowed(path, "GET"), path); assert.equal(healthRelayAllowed(path, "POST"), false, path); }
	assert.equal(healthRelayAllowed("/api/healthy", "GET"), false);
});
