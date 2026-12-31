// @area tools @speed commit
// brook 2026-12-28 (a 177 MB session costs 350 MB in a bare Pi): "keep a light index of EVERY entry in memory and read a body
// from disk only when asked. The original JSONL is never truncated or rewritten by this. If the Pi version or the code shape
// is not exactly the one known, do nothing: fail safe." Every case runs plain Pi and light Pi on the same made-up file.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { knownPi, makeLight } from "../../plugins/core/light-history.ts";

const root = resolve(import.meta.dirname, "../.."), pi = join(root, "node_modules/@earendil-works/pi-coding-agent"), cli = join(pi, "dist/bundle/cli.js");
const preload = join(root, "plugins/core/light-history.ts");
const chunk = knownPi(cli);
assert.ok(chunk, "the pinned Pi is the known one: a new Pi needs a look at session-manager.js and a new sha256 in light-history.ts");
const { SessionManager: Plain } = await import(chunk + "?plain"), { SessionManager: Light } = await import(chunk);
makeLight(Light);

const dir = mkdtempSync(join(tmpdir(), "light-"));
const long = (tag, n = 3000) => `${tag} ` + "é漢😀x".repeat(n / 5);
const at = i => new Date(1.7e12 + i * 1000).toISOString();
const usage = i => ({ input: i, output: 2, cacheRead: 3, cacheWrite: 0, totalTokens: i + 5, cost: { input: 0.1, output: 0.2, cacheRead: 0, cacheWrite: 0, total: 0.3 } });
/** A session with every kind of entry, a side branch, labels, a compaction and long texts everywhere. */
function made(version = 3) {
	const lines = [{ type: "session", version, id: "s1", timestamp: at(0), cwd: dir }];
	let parentId = null, i = 0;
	const add = (type, body, id = `e${++i}`) => { lines.push({ type, id, parentId, timestamp: at(i), ...body }); parentId = id; return id; };
	const say = (role, content, more = {}) => add("message", { message: { role, content, timestamp: 1.7e12 + i, ...more } });
	const turn = k => {
		say("user", k % 2 ? long(`ask ${k}`) : [{ type: "text", text: `short ${k}` }, { type: "image", data: "A".repeat(5000), mimeType: "image/png" }]);
		say("assistant", [{ type: "thinking", thinking: long("think"), thinkingSignature: "S".repeat(4000) }, { type: "text", text: long(`answer ${k}`) },
			{ type: "toolCall", id: `t${k}`, name: "bash", arguments: { command: long("cmd"), list: [long("in a list"), "short", 3, null] } }], { api: "a", provider: "p", model: "m", usage: usage(k), stopReason: "toolUse" });
		say("toolResult", [{ type: "text", text: long(`out ${k}`) }], { toolCallId: `t${k}`, toolName: "bash", isError: false, details: { diff: long("diff") } });
	};
	add("model_change", { provider: "p", modelId: "m" }); add("thinking_level_change", { thinkingLevel: "high" });
	for (let k = 1; k < 6; k++) turn(k);
	const fork = parentId; turn(6); parentId = fork; // a side branch
	add("branch_summary", { fromId: "x", summary: long("branch"), usage: usage(9) });
	add("custom", { customType: "todo", data: { small: 1, big: long("state") } });
	add("custom_message", { customType: "note", content: long("note"), display: true, details: { a: long("d") } });
	const kept = say("user", long("kept"));
	add("compaction", { summary: long("summary"), firstKeptEntryId: kept, tokensBefore: 9, usage: usage(11) });
	turn(7); add("label", { targetId: kept, label: "here" }); add("session_info", { name: "made" }); turn(8);
	return lines.map(l => JSON.stringify(l) + "\n").join("");
}
let files = 0;
const file = (text = made()) => { const f = join(dir, `f${files++}.jsonl`); writeFileSync(f, text); return f; };
const lazy = o => !o || typeof o !== "object" ? 0 : Object.entries(Object.getOwnPropertyDescriptors(o)).reduce((n, [, d]) => n + (d.get ? 1 : lazy(d.value)), 0);
const lazyIn = m => m.getEntries().reduce((n, e) => n + lazy(e), 0);
const both = text => { const f = file(text), g = f + ".plain.jsonl"; copyFileSync(f, g); return { f, g, light: Light.open(f), plain: Plain.open(g) }; };
const views = {
	entries: m => m.getEntries(), branch: m => m.getBranch(), tree: m => m.getTree(), header: m => m.getHeader(), context: m => m.buildSessionContext(), contextEntries: m => m.buildContextEntries(),
	each: m => m.getEntries().map(e => m.getEntry(e.id)), side: m => m.getBranch("e20"), children: m => m.getChildren("e17"), name: m => m.getSessionName(), label: m => m.getEntries().map(e => m.getLabel(e.id)),
	json: m => m.getEntries().map(e => JSON.stringify(e)), clone: m => structuredClone(m.getEntries()), usage: m => m.getEntries().map(e => e.usage ?? e.message?.usage),
};
const same = (light, plain) => { for (const [name, view] of Object.entries(views)) assert.deepStrictEqual(view(light), view(plain), name); };

test("every reading answers as plain Pi, and the long texts are really not in memory", () => {
	const { light, plain } = both();
	assert.ok(lazyIn(light) > 60); assert.equal(lazyIn(plain), 0);
	same(light, plain);
	assert.equal(light.getEntry("e5"), light.getEntries()[4], "one object per entry"); assert.equal(light.getBranch()[4], light.getEntry("e5"));
});

test("the file: the same bytes after open and reading, the old bytes plus the new line after an append", () => {
	const text = made(), { f, light, plain } = both(text);
	same(light, plain); assert.equal(readFileSync(f, "utf8"), text);
	const id = light.appendMessage({ role: "user", content: long("new"), timestamp: 1 }), now = readFileSync(f, "utf8");
	assert.ok(now.startsWith(text)); assert.deepEqual(JSON.parse(now.slice(text.length)), light.getEntry(id));
	same(Light.open(f), Plain.open(f));
});

test("a rewrite of the file from memory loses nothing: Pi's _rewriteFile, and a fork", () => {
	const { f, light, plain } = both(), text = readFileSync(f, "utf8");
	light._rewriteFile(); assert.equal(readFileSync(f, "utf8"), text);
	const rest = p => readFileSync(p, "utf8").split("\n").slice(1).filter(l => l && JSON.parse(l).type !== "label");
	assert.deepEqual(rest(light.createBranchedSession("e19")), rest(plain.createBranchedSession("e19")));
	light.branch("e4"); plain.branch("e4"); assert.deepStrictEqual(light.buildSessionContext(), plain.buildSessionContext());
	const to = join(dir, "forks"), a = Light.forkFrom(f, dir, to), b = Plain.forkFrom(f, dir, to);
	assert.deepStrictEqual(a.getEntries(), b.getEntries()); assert.deepEqual(rest(a.getSessionFile()), rest(b.getSessionFile()));
});

test("an old format is migrated by plain Pi: nothing light, every entry on disk", () => {
	const { f, g, light } = both(made(2));
	assert.equal(lazyIn(light), 0); assert.equal(readFileSync(f, "utf8"), readFileSync(g, "utf8")); assert.equal(readFileSync(f, "utf8"), made(3));
});

test("a loop over all entries brings no text back for good; the active context is in memory and only that", () => {
	const { light } = both(), before = lazyIn(light);
	for (let i = 0; i < 3; i++) JSON.stringify(light.getEntries());
	assert.equal(lazyIn(light), before);
	light.buildSessionContext();
	const active = new Set(light.buildContextEntries());
	for (const e of light.getEntries()) if (active.has(e)) assert.equal(lazy(e), 0); else assert.equal(lazy(e) > 0, JSON.stringify(e).length > 1500, e.id);
});

test("the footer's and plugins' loops read nothing from disk", t => {
	const { light } = both();
	const parse = t.mock.method(JSON, "parse");
	for (const e of light.getEntries()) { void e.usage?.cost; void e.message?.usage; void e.message?.role; void e.customType; void e.data?.small; if (e.message?.role === "assistant") e.message.content.filter(c => c.type === "toolCall").map(c => c.name); }
	assert.equal(parse.mock.callCount(), 0);
});

test("a change to an entry stays, whatever is read after it", () => {
	const { light, plain } = both();
	for (const m of [light, plain]) {
		const [a, b] = [m.getEntry("e4").message, m.getEntry("e7").message];
		a.content[1].text = "changed"; a.content.push({ type: "text", text: "added" }); a.content[2].arguments.list[0] = "in the list"; b.content = "whole"; delete m.getEntry("e5").message.details; m.getEntry("e8").extra = { x: 1 };
	}
	same(light, plain); same(light, plain);
	assert.equal(light.getEntry("e4").message.content[1].text, "changed");
});

test("the file changed, cut or deleted under it: the history is what was read at the open, as in plain Pi", () => {
	for (const harm of [f => writeFileSync(f, "x".repeat(statSync(f).size)), f => truncateSync(f, 100), unlinkSync]) {
		const { f, g, light, plain } = both(); harm(f); harm(g); same(light, plain);
	}
});

test("bad lines, blank lines, a cut last line, characters across reads and a very long line load as in plain Pi", () => {
	const [head, ...rest] = made().trimEnd().split("\n"), join1 = l => l.join("\n");
	const big = JSON.stringify({ type: "message", id: "big", parentId: "e4", timestamp: at(99), message: { role: "user", content: "😀漢é".repeat(400_000), timestamp: 1 } });
	const cases = {
		"no newline at the end": join1([head, ...rest]), "blank last line": join1([head, ...rest]) + "\n\n", "spaces at the end": join1([head, ...rest]) + "\n  ", "windows line ends": [head, ...rest].join("\r\n") + "\r\n",
		"bad lines": join1(["", "{oops", head, "", "null", "0", "{bad", ...rest]) + "\n", "cut last line": join1([head, ...rest]).slice(0, -50),
		"long line": join1([head, big, ...rest]) + "\n", "long last line": join1([head, ...rest, big]),
	};
	// Pi reads 1 MB at a time: every offset of a 4-byte character over that edge.
	for (let i = 0; i < 4; i++) cases[`edge ${i}`] = join1([head, "x".repeat(i), big, big.replace('"big"', '"big2"'), ...rest]) + "\n";
	cases["bad utf-8"] = Buffer.concat([Buffer.from(join1([head, ...rest]) + "\n"), Buffer.from(rest[4]).fill(0xe2, 200, 203), Buffer.from("\n")]);
	for (const [name, text] of Object.entries(cases)) {
		const { f, g, light, plain } = both(text);
		assert.ok(lazyIn(light) > 60, name); same(light, plain); assert.deepEqual(readFileSync(f), readFileSync(g), name);
	}
});

test("what is not a session fails or starts as in plain Pi", () => {
	const run = (M, f) => { try { const m = M.open(f); return [m.getEntries(), readFileSync(f).length > 0]; } catch (e) { return e.message.replace(f, "F"); } };
	for (const text of ["", "hello\n", '{"type":"message","id":"a"}\n', '{"type":"session"}\n']) assert.deepEqual(run(Light, file(text)), run(Plain, file(text)));
	assert.deepEqual(run(Light, join(dir, "no-1")), run(Plain, join(dir, "no-1")).toString().includes("ENOENT") ? run(Plain, join(dir, "no-1")) : run(Plain, join(dir, "no-2")));
});

test("another version, other code or another script is not touched", () => {
	const fake = join(dir, "pi"); mkdirSync(join(fake, "dist/bundle"), { recursive: true });
	cpSync(join(pi, "dist/bundle/chunks"), join(fake, "dist/bundle/chunks"), { recursive: true }); writeFileSync(join(fake, "dist/bundle/cli.js"), "");
	const known = v => { writeFileSync(join(fake, "package.json"), JSON.stringify({ version: v })); return knownPi(join(fake, "dist/bundle/cli.js")); };
	assert.ok(known("1.12.0")); assert.equal(known("1.12.1"), undefined);
	const name = readdirSync(join(fake, "dist/bundle/chunks")).find(f => chunk.endsWith(f)); appendFileSync(join(fake, "dist/bundle/chunks", name), "\n");
	assert.equal(known("1.12.0"), undefined); assert.equal(knownPi(join(dir, "none")), undefined); assert.equal(knownPi(import.meta.filename), undefined);
});

test("the real pi with the preload: it runs, reaches SessionManager in the bundle, and exports the same page", () => {
	const link = join(dir, "pi-link"); symlinkSync(cli, link);
	const probe = join(dir, "probe.mjs"); writeFileSync(probe, `const { SessionManager } = await import(${JSON.stringify(chunk)}); process.stderr.write("LIGHT " + /loadLight/.test(SessionManager.prototype._setSessionFile) + "\\n");`);
	const f = file(), text = readFileSync(f), run = (...flags) => { const out = join(dir, `o${files++}.html`); const r = execFileSync(process.execPath, [...flags, link, "--export", f, out], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PI_OFFLINE: "1" } }); assert.ok(r); return readFileSync(out); };
	assert.ok(existsSync(preload));
	assert.deepEqual(run(`--import=${preload}`), run()); assert.deepEqual(readFileSync(f), text);
	const seen = execFileSync("/bin/sh", ["-c", `"${process.execPath}" "--import=${preload}" "--import=${probe}" "${link}" --version 2>&1`], { encoding: "utf8" });
	assert.match(seen, /LIGHT true/); assert.doesNotMatch(seen, /Warning/);
});

test("the setting: off by default, on = the hub's launch command has the preload", async () => {
	const { launchCommand } = await import("../../plugins/core/launch.ts"), command = () => launchCommand("/w", { name: "n" }, { socket: "none" }).args.at(-1);
	assert.doesNotMatch(command(), /--import/);
	writeFileSync(join(process.env.PHI_HOME, "config.json"), '{"lightHistory":true}');
	assert.match(command(), /node --max-semi-space-size=1 --max-old-space-size=1792 '--import=file:[^']+\/plugins\/core\/light-history\.ts' "\$\(command -v pi\)"/);
});

// brook 2026-12-30 (light history is tried on one session first): the list names the sessions that have it while it is off for all.
// Its own key: a release before it ignores the list, where another shape of `lightHistory` would make it refuse the whole file.
test("lightHistoryOnly: only the named sessions start with the preload, by name or id, also when resumed", async () => {
	const { launchCommand } = await import("../../plugins/core/launch.ts"), id = "01a0b1c2-0000-7000-8000-000000000001";
	const light = (args, place) => /--import=/.test(launchCommand("/w", args, { socket: "none", ...place }).args.at(-1));
	writeFileSync(join(process.env.PHI_HOME, "config.json"), JSON.stringify({ lightHistoryOnly: ["blog", "v1.2", id] }));
	assert.deepEqual([light({ name: "blog" }), light({ session: "/s/x.jsonl" }, { tmuxName: "blog" }), light({ session: "/s/x.jsonl" }, { tmuxName: "v1_2" })], [true, true, true]);
	assert.deepEqual([light({ sessionId: id }), light({ session: `/s/2026-12-30T00-00-00-000Z_${id}.jsonl` }, { tmuxName: "other" })], [true, true]);
	assert.deepEqual([light({ name: "blog2" }), light({}), light({ session: "/s/blog/x.jsonl" }, { tmuxName: "other" })], [false, false, false]);
});
