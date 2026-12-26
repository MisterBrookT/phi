// @area relay/pins @speed pr
// tools 2026-12-26: "the 8 s heartbeat must not build a snapshot when nothing changed. Prefer one 'something changed' mark.
// It must still build and send after: a new message, streaming, a tool starting, running or ending, a changed file behind a
// link, model or thinking, name, parent, plan, status rows, slash commands, context use, delivered and taken ids, a hub
// restart, a reload. Safety net: a full build at least once a minute, so a missed mark heals itself."
// A real Pi session and hub; the test calls the heartbeat itself, on a clock it moves.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import registerRemote from "../../plugins/remote/index.ts";
import { logRead } from "../../plugins/core/phidb.ts";
import { setScreenPart } from "../../plugins/core/screen-state.ts";
import { call, piSession, say } from "../helpers/pi-session.mjs";
import { sessionHub } from "../helpers/session-hub.mjs";

const BEAT = 8_000;

async function start(t, script = () => say("ok")) {
	const dir = await mkdtemp(join(tmpdir(), "phi-builds-")), tokenPath = join(dir, "token");
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	let hub = await sessionHub(t, tokenPath, { transports: [], phiHome: dir });
	const { port } = hub, base = `http://127.0.0.1:${port}`, headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
	const s = { builds: 0, beat: undefined, later: 0, hidden: undefined, pi: undefined, dir, base, headers };
	const every = globalThis.setInterval, now = Date.now, made = new Map();
	globalThis.setInterval = (fn, ms, ...a) => { if (ms !== BEAT) { const h = every(fn, ms, ...a); made.set(h, fn); return h; } s.beat = fn; return every(() => {}, 1 << 30); };
	Date.now = () => now() + s.later;
	t.after(() => { globalThis.setInterval = every; Date.now = now; });
	const waits = new Map(), plan = { plan: [{ step: "measure", status: "in_progress" }] };
	s.release = id => waits.get(id)?.();
	const h = await piSession(t, script, { tools: null, extensions: [pi => {
		s.pi = pi;
		const name = pi.getSessionName.bind(pi);
		pi.getSessionName = () => { s.builds++; return s.hidden ?? name(); }; // asked once per build
		const tool = (n, execute) => pi.registerTool({ name: n, label: n, description: n, parameters: { type: "object", properties: {} }, execute });
		tool("slow", async (id, _p, _signal, update) => { await new Promise(r => waits.set("running", r)); update({ content: [{ type: "text", text: "half way" }] }); await new Promise(r => waits.set("end", r)); return { content: [{ type: "text", text: "all done" }] }; });
		tool("update_plan", async () => ({ content: [{ type: "text", text: "planned" }], details: plan }));
		registerRemote(pi, { port, tokenPath, transports: [], home: tmpdir() });
	}] });
	await h.session.prompt("/rc");
	const id = h.session.sessionManager.getSessionId();
	s.read = async () => { const r = await fetch(`${base}/api/sessions/${id}?after=0&all=1`, { headers }); const j = r.ok ? await r.json() : undefined; return j?.meta ? { ...j.meta, messages: j.changed.map(x => x[1]) } : j; };
	s.sees = async (what, ok) => { let last; for (let i = 0; i < 150; i++) { last = await s.read(); if (last && ok(last)) return last; await delay(30); } assert.fail(`the hub never got: ${what}\n${JSON.stringify(last)?.slice(0, 1500)}`); };
	s.quiet = async () => { for (let last = -1; last !== s.builds;) { last = s.builds; await delay(250); } };
	/** The 5 s screen check, taken off the real clock: its first look after a connect always pushes, and on a slow machine that
	 *  landed between counted heartbeats (tools 2026-12-26, flaky in the gate of #370). */
	s.look = async () => { const { handle } = globalThis.__phiReloadResources.get("remote-live-watch"); clearInterval(handle); made.get(handle)(); await s.quiet(); };
	/** `n` heartbeats, 8 s apart on the test's clock -> how many snapshots they built. */
	s.beats = async n => { const before = s.builds; for (let i = 0; i < n; i++) { s.later += BEAT; s.beat(); await delay(40); } return s.builds - before; };
	s.post = (path, body) => fetch(`${base}/api/sessions/${id}/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
	s.restartHub = async () => { await hub.close(); hub = await sessionHub(t, tokenPath, { transports: [], port, phiHome: dir }); };
	await s.sees("the session", x => x.cwd); await s.quiet(); await s.look();
	return Object.assign(s, { h, id });
}
const has = text => x => x.messages.some(m => m.text === text);

test("heartbeats of an idle session build nothing, but once a minute all of it", async t => {
	const s = await start(t);
	await s.h.session.prompt("hello"); await s.sees("the answer", has("ok")); await s.quiet();
	await s.beats(1); s.later = 0; await s.quiet();
	assert.ok(await s.beats(6) <= 1, "48 s idle");
	assert.ok(await s.beats(75) <= 11, "10 min idle: one build a minute, not one a heartbeat");
	const before = s.builds; await s.look(); await s.look(); assert.equal(s.builds, before, "a screen check that finds nothing new builds nothing");
});

// tools 2026-12-26: "a slash command that a plugin registers just after the start would be missing on the page for a minute
// after every reload. So the first heartbeat after connecting always builds, once."
test("the first heartbeat after connecting builds, once: a command registered just after a start or a reload", async t => {
	const s = await start(t), late = name => s.pi.registerCommand(name, { description: name, handler: async () => {} });
	late("after-start"); assert.equal(await s.beats(1), 1, "the first heartbeat");
	await s.sees("the command", x => x.commands?.some(c => c.name === "after-start"));
	assert.equal(await s.beats(4), 0, "only the first one");
	await s.h.session.reload(); await s.quiet();
	await s.look(); late("after-reload"); assert.equal(await s.beats(1), 1, "the first heartbeat after the reload");
	await s.sees("the command after the reload", x => x.commands?.some(c => c.name === "after-reload"));
	assert.equal(await s.beats(4), 0, "only the first one after the reload");
});

// tools 2026-12-26: "If a slow send really makes a live Pi build twice, that is a product fault: fix it in the code, not in the
// test." The heartbeat asked when the last send was answered, so each one during a slow send built and sent all of it again.
test("a send slower than the next heartbeats is not built again, but a change is, and so is a send that hangs a minute", async t => {
	const s = await start(t), real = globalThis.fetch; let release; const gate = new Promise(r => { release = r; });
	await s.beats(1); await s.quiet();
	globalThis.fetch = async (url, init) => { if (init?.method === "PUT") await gate; return real(url, init); };
	t.after(() => { release(); globalThis.fetch = real; });
	s.later += 60_000; assert.equal(await s.beats(4), 1, "the send of the first heartbeat is still on its way");
	s.pi.setSessionName("changed meanwhile"); await s.quiet();
	assert.equal(await s.beats(3), 0, "the change was built at once, and is on its way too");
	assert.ok(await s.beats(6) >= 1, "a send that hangs is given up after a minute");
	release(); await s.sees("the change", x => x.name === "changed meanwhile");
	await s.quiet(); await s.beats(1); await s.quiet(); assert.equal(await s.beats(4), 0, "idle again");
});

test("a missed mark heals within a minute", async t => {
	const s = await start(t);
	s.later += 60_000; s.beat(); await s.quiet(); // a fresh minute
	s.hidden = "nobody said so"; // the name changes and no event tells
	assert.equal(await s.beats(5), 0, "40 s: nobody knows");
	assert.ok(await s.beats(2) >= 1, "built before the minute is over");
	await s.sees("the name", x => x.name === "nobody said so");
});

test("messages, a tool's start, output and end, and the context use reach the hub", async t => {
	const s = await start(t, ({ index }) => index === 0 ? call("slow", {}, "t1") : say("finished")), tool = x => x.messages.flatMap(m => m.tools ?? []).find(y => y.id === "t1");
	const done = s.h.session.prompt("go");
	await s.sees("the new message", has("go"));
	await s.sees("the tool's start", x => tool(x)?.startedAt);
	s.release("running"); await s.sees("the tool's output", x => tool(x)?.live === "half way");
	s.release("end"); await s.sees("the tool's end", x => tool(x)?.output === "all done" && tool(x).ms !== undefined);
	await done; await s.sees("the answer", has("finished"));
	await s.sees("the context use", x => x.context?.window > 0);
	await s.quiet(); await s.beats(1); assert.ok(await s.beats(4) <= 1, "quiet again after the turn");
});

test("text still streaming is in the next heartbeat's snapshot", async t => {
	let go; const s = await start(t, () => new Promise(r => { go = () => r(say("later")); }));
	const done = s.h.session.prompt("write"); await s.sees("busy", x => x.busy); await s.quiet();
	const message = { role: "assistant", content: [{ type: "text", text: "so far" }] };
	await s.h.session.extensionRunner.emit({ type: "message_update", message, assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "so far", partial: message } });
	assert.equal(await s.beats(1), 1);
	await s.sees("the text so far", x => x.streaming === "so far");
	go(); await done; await s.sees("the answer", has("later"));
});

test("model, thinking, name, plan, status row and a taken phone message reach the hub at once", async t => {
	const s = await start(t, ({ index }) => index === 0 ? call("update_plan", {}, "p1") : say("ok")), { session } = s.h;
	const other = session.modelRuntime.getModels("anthropic").find(m => m.id !== session.model.id && m.reasoning);
	await session.setModel(other); await s.sees("the model", x => x.model?.id.endsWith(other.id));
	const level = (await s.read()).thinkingLevels.find(l => l !== session.thinkingLevel);
	session.setThinkingLevel(level); await s.sees("thinking", x => x.thinking === level);
	session.setSessionName("renamed"); await s.sees("the name", x => x.name === "renamed");
	await session.prompt("plan"); await s.sees("the plan", x => x.todos?.[0]?.text === "measure");
	t.after(() => setScreenPart("status", undefined));
	setScreenPart("status", { text: "Waiting on a build", kind: "wait", spin: true }); await s.sees("the status row", x => x.screen?.some(r => r.status?.text === "Waiting on a build"));
	await s.post("prompt", { text: "from the phone", cid: "cid-phone-1" });
	await s.sees("the taken and delivered ids", x => x.got?.includes("cid-phone-1") && "cid-phone-1" in (x.delivered ?? {}));
});

// tools 2026-12-26: "an idle session with a message handed out but not confirmed must still confirm it, without waiting for
// the once-a-minute build." The first answer is lost, then the poll that confirms is held while the heartbeats build nothing.
test("an idle session confirms a handed-out phone message without a build", async t => {
	const s = await start(t), real = globalThis.fetch, cid = "cid-held-0001"; let lose = true, held = 0, release;
	const gate = new Promise(r => { release = r; });
	const steps = () => logRead("phone-message", 0, s.dir).map(r => r.data).filter(r => r.id === cid).map(r => r.step);
	globalThis.fetch = async (url, init) => {
		const next = /\/agent\/.*\/next\?/.test(String(url));
		if (next && String(url).includes(cid)) { held++; await gate; }
		const res = await real(url, init);
		if (next && lose && (await res.clone().text()).includes(cid)) { lose = false; throw new Error("the answer was lost"); }
		return res;
	};
	t.after(() => { release(); globalThis.fetch = real; });
	// The poll already open does not go through the wrapper: a first message ends it.
	await s.post("prompt", { text: "first", cid: "cid-first-0000" }); await s.sees("the first message", has("first")); await s.quiet();
	await s.post("prompt", { text: "from the phone", cid });
	await s.sees("the message", has("from the phone"));
	for (let i = 0; i < 100 && !held; i++) await delay(20);
	await s.quiet(); await s.beats(1); await s.quiet();
	assert.equal(await s.beats(4), 0, "idle");
	assert.deepEqual(steps(), ["accepted", "handed out", "handed out again"], "not confirmed yet");
	const before = s.builds; release();
	for (let i = 0; i < 100 && steps().at(-1) !== "confirmed"; i++) await delay(20);
	assert.equal(steps().at(-1), "confirmed"); assert.equal(s.builds, before, "no build was needed");
	assert.equal((await s.read()).messages.filter(m => m.text === "from the phone").length, 1, "taken once");
});

test("what nobody announces reaches the hub within a minute: a file behind a link, a new slash command, the parent", async t => {
	const s = await start(t, () => say("see `notes.md`")), file = join(s.h.dir, "notes.md");
	await writeFile(file, "x"); await s.h.session.prompt("write notes");
	const html = x => x.messages.map(m => m.html ?? "").join("");
	await s.sees("the file chip", x => /notes\.md[\s\S]*1 B/.test(html(x)));
	const env = process.env.PI_SESSION_ID; t.after(() => { if (env === undefined) delete process.env.PI_SESSION_ID; else process.env.PI_SESSION_ID = env; });
	await s.quiet();
	await writeFile(file, "x".repeat(77)); s.pi.registerCommand("late", { description: "late", handler: async () => {} }); process.env.PI_SESSION_ID = "the-parent";
	await s.beats(7);
	await s.sees("the file's new size", x => /77 B/.test(html(x)));
	await s.sees("the command", x => x.commands?.some(c => c.name === "late"));
	await s.sees("the parent", x => x.parent === "the-parent");
});

test("an entry another plugin saved is in the next heartbeat's snapshot", async t => {
	const s = await start(t); await s.beats(1); await s.quiet();
	s.pi.appendEntry("phi-agent", { role: "lead" });
	assert.equal(await s.beats(1), 1);
	await s.sees("the role", x => x.role === "lead");
});

test("a restarted hub gets everything again, and so does the hub after a reload", async t => {
	const s = await start(t); await s.h.session.prompt("hello"); await s.sees("the answer", has("ok")); await s.quiet();
	await s.restartHub(); await s.sees("the session again, with no heartbeat", has("ok"));
	await s.quiet(); await s.restartHub(); await s.beats(1); await s.sees("the session again", has("ok"));
	const before = s.builds; await s.h.session.reload(); await s.quiet(); assert.ok(s.builds > before, "a reload builds");
	await s.sees("the session after the reload", has("ok"));
	await s.h.session.prompt("again"); await s.sees("a message after the reload", has("again"));
});

test("a push the hub did not take is sent by a later heartbeat", async t => {
	const s = await start(t), real = globalThis.fetch; let down = true, refused = 0;
	globalThis.fetch = (url, init) => { if (down && init?.method === "PUT") { refused++; return Promise.reject(new Error("down")); } return real(url, init); };
	t.after(() => { globalThis.fetch = real; });
	s.h.session.setSessionName("sent late"); for (let i = 0; i < 100 && refused < 2; i++) await delay(20);
	await s.quiet(); assert.ok(refused >= 2); down = false;
	assert.equal(await s.beats(1), 1); await s.sees("the name", x => x.name === "sent late");
});
