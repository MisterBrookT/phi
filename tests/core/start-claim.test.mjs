// @area job/subagents @speed pr
// 2026-12-30: one session, one process, whoever starts it. Rules: of many starters at the same moment one starts, also when
// they are separate processes and when they take over an old claim; a claim is old after 120 s, whoever made it; a failed
// start and the session's end free it at once; a takeover cut off by a crash does not block for good.
import "../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { launchPi } from "../../plugins/core/launch.ts";
import { userAgent } from "../../plugins/core/phi-home.ts";
import { claimStart } from "../../plugins/core/start-claim.ts";

const ID = "01a24c29-9519-759f-8516-fcb821fd36fa", fresh = t => { const d = mkdtempSync(join(tmpdir(), "phi-claim-")); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const aged = (file, ms) => { const at = (Date.now() - ms) / 1000; utimesSync(file, at, at); };

test("a second start waits 120 s", t => {
	const dir = fresh(t), file = join(dir, `start-${ID}`);
	assert.equal(claimStart(ID, dir), true); assert.equal(claimStart(ID, dir), false); assert.equal(claimStart("other", dir), true);
	aged(file, 119_000); assert.equal(claimStart(ID, dir), false);
	aged(file, 121_000); assert.equal(claimStart(ID, dir), true); assert.equal(claimStart(ID, dir), false, "the taken claim is new again");
});

test("a takeover in progress is left alone, one cut off by a crash is not", t => {
	const dir = fresh(t), file = join(dir, `start-${ID}`), take = `${file}.take`;
	claimStart(ID, dir); aged(file, 200_000); writeFileSync(take, "");
	assert.equal(claimStart(ID, dir), false);
	aged(take, 11_000); assert.equal(claimStart(ID, dir), true); assert.equal(existsSync(take), false);
});

for (const old of [false, true]) test(`eight processes at the same moment, ${old ? "an old claim there" : "no claim there"}: one starts, 10 times`, async t => {
	const dir = fresh(t), code = `const { claimStart } = await import(${JSON.stringify(new URL("../../plugins/core/start-claim.ts", import.meta.url).href)}); process.stdout.write("r"); process.stdin.on("data", d => { for (const id of String(d).trim().split("\\n")) process.stdout.write(claimStart(id, ${JSON.stringify(dir)}) ? "1" : "0"); });`;
	const all = Array.from({ length: 8 }, () => { const c = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["pipe", "pipe", "inherit"] }); c.out = ""; c.stdout.on("data", d => { c.out += d; }); return c; });
	t.after(() => { for (const c of all) c.kill(); });
	const until = async n => { while (all.some(c => c.out.length < n)) await new Promise(r => setTimeout(r, 5)); };
	await until(1);
	for (let i = 0; i < 10; i++) {
		if (old) { writeFileSync(join(dir, `start-s${i}`), ""); aged(join(dir, `start-s${i}`), 200_000); }
		for (const c of all) c.stdin.write(`s${i}\n`);
		await until(i + 2);
		assert.equal(all.filter(c => c.out[i + 1] === "1").length, 1, `round ${i}`);
	}
	assert.deepEqual(readdirSync(dir).filter(f => f.endsWith(".take")), []);
});

test("launchPi starts a saved session once; a failed start may be tried again; a new session needs no claim", async t => {
	const session = join(fresh(t), "2026-12-06T16-22-03-292Z_the-old-id.jsonl"), ran = [], spawn = async (_c, args) => { ran.push(args); };
	writeFileSync(session, `${JSON.stringify({ type: "session", id: ID, cwd: "/" })}\n`);
	await assert.rejects(launchPi("/", { session, spawn, running: async id => id === ID }), /already running/); assert.equal(ran.length, 0);
	await assert.rejects(launchPi("/", { session, spawn: async () => { throw new Error("no tmux"); } }), /no tmux/);
	const both = await Promise.allSettled([launchPi("/", { session, spawn }), launchPi("/", { session, spawn })]);
	assert.deepEqual(both.map(r => r.status).sort(), ["fulfilled", "rejected"]); assert.match(both.find(r => r.reason).reason.message, /already starting/);
	assert.equal(ran.length, 1); assert.ok(existsSync(join(userAgent(), "run", `start-${ID}`)));
	await launchPi("/", { spawn }); await launchPi("/", { spawn }); assert.equal(ran.length, 3);
});
