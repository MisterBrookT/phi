// @area relay/pins @speed pr
// tools 2026-12-26: a phone message handed to a Pi is confirmed by its id, and that must hold across a reload and a restart.
// A real Pi and a scripted hub that hands the same ids out again, as the hub will do when an answer was lost.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import registerRemote from "../../../plugins/remote/index.ts";
import { piSession, say } from "../../helpers/pi-session.mjs";

const userTexts = h => h.sm.getEntries().filter(e => e.type === "message" && e.message.role === "user").map(e => typeof e.message.content === "string" ? e.message.content : e.message.content.map(p => p.text).join(""));

async function rig(t) {
	const dir = await mkdtemp(join(tmpdir(), "phi-taken-")); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token"); await writeFile(tokenPath, "t".repeat(32), { mode: 0o600 });
	const queue = [], polls = []; let waiter, last = {};
	const answer = res => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ prompts: queue.splice(0) })); };
	const server = createServer((req, res) => {
		if (req.url.includes("/next")) { polls.push((new URL(req.url, "http://hub").searchParams.get("got") ?? "none").split(",").filter(Boolean)); if (queue.length) return answer(res); waiter = res; res.on("close", () => { if (waiter === res) waiter = undefined; }); return; }
		let body = ""; req.on("data", d => { body += d; }); req.on("end", () => {
			if (req.method === "PUT" && /^\/agent\/[^/]+$/.test(req.url)) last = JSON.parse(body);
			res.setHeader("content-type", "application/json"); res.end("{}");
		});
	});
	await new Promise(r => server.listen(0, "127.0.0.1", r));
	t.after(() => { server.closeAllConnections(); server.close(); });
	const port = server.address().port;
	return {
		dir, polls, last: () => last,
		extension: pi => registerRemote(pi, { port, tokenPath, transports: [] }),
		hand: (...prompts) => { queue.push(...prompts.map(([cid, text]) => ({ cid, text, images: [], brook: true }))); if (waiter) { const w = waiter; waiter = undefined; answer(w); } },
	};
}
const until = async (what, ok) => { for (let i = 0; i < 200; i++) { if (ok()) return; await new Promise(r => setTimeout(r, 25)); } assert.fail(`timed out: ${what}`); };
/** The process is new after a restart, so nothing kept in memory is left. */
const forget = () => globalThis.__phiRemoteTaken?.clear();

test("a message handed out again after a reload is not taken twice, and its id is still reported", async t => {
	const r = await rig(t), h = await piSession(t, () => say("ok"), { tools: [], extensions: [r.extension] });
	await h.session.prompt("/rc");
	r.hand(["cid-one-0001", "one"]);
	await until("one is settled", () => r.last().delivered?.["cid-one-0001"]);
	await h.until(() => h.settledCount() >= 1);
	assert.deepEqual(r.polls[0], [], "the first poll has nothing to report");
	assert.deepEqual(r.polls.at(-1), ["cid-one-0001"], "the very next poll reports it");
	const before = r.polls.length;
	await h.session.reload();
	await until("a poll after the reload", () => r.polls.length > before);
	assert.deepEqual(r.polls[before], ["cid-one-0001"], "and so does the first poll after a reload");
	await until("reported after the reload", () => r.last().got?.includes("cid-one-0001"));
	r.hand(["cid-one-0001", "one"], ["cid-two-0002", "two"]);
	await until("two is settled", () => r.last().delivered?.["cid-two-0002"]);
	assert.deepEqual(userTexts(h), ["one", "two"]);
	assert.deepEqual(h.extensionErrors, []);
});

test("after a restart: a message in the chat is still taken, one that never reached the chat is taken again", async t => {
	const r = await rig(t), sm = SessionManager.create(r.dir, join(r.dir, "sessions"));
	const h = await piSession(t, () => say("ok"), { tools: [], sessionManager: sm, extensions: [r.extension] });
	await h.session.prompt("/rc");
	r.hand(["cid-one-0001", "one"]);
	await until("one is settled", () => r.last().delivered?.["cid-one-0001"]);
	await h.until(() => h.settledCount() >= 1);
	// Pi was killed between writing the id and writing its message.
	sm.appendCustomEntry("phi-remote-taken", { cid: "cid-lost-0002", at: 12345 });
	await h.session.prompt("/rc off");
	forget();
	const again = await piSession(t, () => say("ok"), { tools: [], sessionManager: SessionManager.open(sm.getSessionFile()), extensions: [r.extension] });
	await again.session.prompt("/rc");
	await until("the first report", () => r.last().got);
	assert.deepEqual(r.last().got, ["cid-one-0001"]);
	r.hand(["cid-one-0001", "one"], ["cid-lost-0002", "lost"]);
	await until("lost is settled", () => r.last().delivered?.["cid-lost-0002"]);
	assert.deepEqual(userTexts(again), ["one", "lost"]);
});

test("a steer still waiting in Pi's memory: kept over a reload's memory, not saved as taken", async t => {
	let release; const held = new Promise(res => { release = res; });
	const r = await rig(t), h = await piSession(t, async ({ index }) => { if (!index) await held; return say("ok"); }, { tools: [], extensions: [r.extension] });
	await h.session.prompt("/rc");
	r.hand(["cid-one-0001", "one"]);
	await until("the turn runs", () => h.requests.length === 1);
	r.hand(["cid-steer-002", "steer"]);
	await until("the steer is taken", () => r.last().got?.includes("cid-steer-002"));
	const savedIds = () => h.sm.getEntries().filter(e => e.customType === "phi-remote-taken").map(e => e.data.cid);
	assert.deepEqual(savedIds(), ["cid-one-0001"]);
	r.hand(["cid-steer-002", "steer"]);
	release();
	await until("the steer is settled", () => r.last().delivered?.["cid-steer-002"]);
	assert.deepEqual(userTexts(h), ["one", "steer"]);
	assert.deepEqual(savedIds(), ["cid-one-0001", "cid-steer-002"]);
});
