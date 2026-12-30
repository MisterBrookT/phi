// @area relay/pins @speed pr
// @passes-on-base 2026-12-30: new coverage of what phi already does alone; seen to fail with each part broken by hand
// brook 2026-12-30: "Write one test that proves phi works on a clean home with official Pi and NO other package installed."
// Rule: phi alone is a whole product. In an empty home, with this checkout as the only package in Pi's settings, the hub service
// starts with every part loaded, Pi's own command answers a prompt sent from the page's API, a route of an absent add-on says so
// (never a 5xx), the page shows nothing of one, keys of one in config.json are only named in the log, and nothing is left behind.
// The hub runs as its real worker (the entry the supervisor starts); only the model is fake.
import "../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync, fork, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { stopTmux } from "../helpers/tmux-socket.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url)), hasTmux = spawnSync("tmux", ["-V"]).status === 0;
const until = async (what, ok, ms = 30_000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) { const v = await ok(); if (v) return v; } assert.fail(`never: ${what()}`); };
const listen = server => new Promise(ok => server.listen(0, "127.0.0.1", () => ok(server.address().port)));
const freePort = async () => { const s = createServer(), port = await listen(s); await new Promise(ok => s.close(ok)); return port; };
const names = (dir, deep = true) => { try { return readdirSync(dir, { recursive: deep }); } catch { return []; } };

const ps = (...args) => execFileSync("ps", args, { encoding: "utf8", maxBuffer: 64 << 20 }).split("\n").map(l => l.trim()).filter(Boolean);
/** Processes with this home in their arguments or environment, also ones that left their parent. */
const holders = home => ps(...process.platform === "darwin" ? ["-Aww", "-E", "-o", "pid=,command="] : ["axeww", "-o", "pid=,command="]).filter(l => l.includes(home)).map(l => l.slice(0, 160));
/** The processes under `pid`, by parent: Pi renames itself, and macOS then no longer shows its environment. */
const under = pid => { const all = ps("-A", "-o", "pid=,ppid=").map(l => l.split(/\s+/).map(Number)), of = p => all.filter(([, parent]) => parent === p).flatMap(([c]) => [c, ...of(c)]); return of(pid); };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** What a program that ignores its home would leave: files beside the home, in the checkout, in the user's own ~/.phi and ~/.pi.
 *  Those two are in use while this runs, so there only a name of this test (`marks`) counts. */
const outside = (home, marks) => ({
	beside: names(tmpdir(), false).filter(f => f !== "jiti" && join(tmpdir(), f) !== home).flatMap(f => [f, ...names(join(tmpdir(), f)).map(x => join(f, x))]).sort(),
	// .shots/ is where page tests that run beside this one keep their screenshots.
	checkout: execFileSync("git", ["-C", root, "status", "--porcelain", "--ignored"], { encoding: "utf8" }).split("\n").filter(l => l !== "!! .shots/").join("\n"),
	user: ["", ".phi", ".phi/run", ".phi/state/events/session", ".pi", ".pi/agent", ".pi/agent/sessions"].flatMap(d => names(join(userInfo().homedir, d), false).filter(f => marks.some(m => f.includes(m))).map(f => join(d, f))),
});

/** An OpenAI-compatible model that answers with the question. */
async function model(t) {
	const server = createServer(async (req, res) => {
		let body = ""; for await (const c of req) body += c;
		const { content } = JSON.parse(body).messages.at(-1), asked = typeof content === "string" ? content : content.map(p => p.text ?? "").join("");
		res.writeHead(200, { "content-type": "text/event-stream" });
		for (const [delta, finish_reason] of [[{ role: "assistant", content: `answer to: ${asked}` }, null], [{}, "stop"]]) res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		res.end("data: [DONE]\n\n");
	});
	const port = await listen(server);
	t.after(() => { server.closeAllConnections(); server.close(); });
	return `http://127.0.0.1:${port}/v1`;
}

/** What only an add-on shows. */
const ADDON_WORDS = /\b4u\b|\blearn\b|\bschedules?\b|\bhealth\b|\bcomputer\b|\bmodel roles\b|\brouting\b|\bbehavior\b|\badd-on\b|\bnot installed\b|\b(claude|codex|google)\b/i;

test("phi alone, in a clean home: hub, Pi and page work, and nothing is left", { skip: !hasTmux && "tmux is not installed" }, async t => {
	const own = realpathSync(tmpdir()), home = join(own, "clean"), agent = join(home, ".pi/agent"), phi = join(home, ".phi"), bin = join(home, "bin"), temp = join(home, "tmp"), socket = join(home, "tmux");
	const mark = `clean-${process.pid}-${Date.now()}`, work = join(home, mark), llm = await model(t), port = await freePort(), before = outside(join(tmpdir(), "clean"), [mark]);
	for (const d of [agent, phi, bin, temp, work]) mkdirSync(d, { recursive: true });
	const json = (file, value) => writeFileSync(file, JSON.stringify(value));
	json(join(agent, "settings.json"), { packages: [root], defaultProvider: "faux", defaultModel: "m" });
	json(join(agent, "models.json"), { providers: { faux: { baseUrl: llm, api: "openai-completions", apiKey: "faux", models: [{ id: "m" }] } } });
	// Left by add-ons that are gone. `accounts` is phi's own key (config-schema.ts), the others are nobody's here.
	json(join(phi, "config.json"), { accounts: [{ id: "work", label: "Work" }], foryou: { on: true }, agents: { limit: 3 }, routing: { default: "auto" }, knobs: { computer: { on: true } }, models: { scout: { family: "haiku" } } });
	symlinkSync(join(root, "node_modules/@earendil-works/pi-coding-agent/dist/cli.js"), join(bin, "pi")); // Pi's own command, no wrapper
	// Written out, not process.env: nothing of this process (PHI_PACKAGES, a session's id) reaches the hub.
	const env = { PATH: `${bin}:${process.env.PATH}`, HOME: home, TMPDIR: temp, PHI_HOME: phi, PI_CODING_AGENT_DIR: agent, PHI_REMOTE_PORT: String(port), PHI_HERMETIC: "1", PHI_TMUX_SOCKET: socket, PHI_AGY: "", PI_OFFLINE: "1", LANG: "en_US.UTF-8" };

	// 1. The hub service starts whole.
	let printed = "";
	const hub = fork(join(root, "plugins/remote/hub/hub-service.ts"), ["--worker"], { cwd: home, env, execArgv: [], stdio: ["ignore", "pipe", "pipe", "ipc"] });
	const ended = new Promise(ok => hub.once("exit", code => ok(code)));
	t.after(() => { hub.kill("SIGKILL"); if (existsSync(home)) stopTmux(socket); });
	for (const s of [hub.stdout, hub.stderr]) s.on("data", d => { printed += d; });
	const logFile = join(agent, "phi-remote/relay.log"), log = () => printed + (existsSync(logFile) ? readFileSync(logFile, "utf8") : "");
	const up = new Promise(ok => hub.once("message", ok));
	hub.send({ type: "start", options: { transports: [], reopen: false, cover: false } });
	assert.deepEqual(await Promise.race([up, ended.then(code => `the hub ended (${code}): ${log()}`)]), { type: "up" });
	assert.match(log(), /hub up on .* plugins=accounts,mac-controls,open-quickly,inspector,settings,model-roles,gateway,groups,code\n/, "every part of phi, and no other");
	const complaints = () => log().split("\n").filter(l => /fail|error|uncaught|warn|skipped|hidden|did not|could not|cannot/i.test(l));
	assert.deepEqual(complaints(), []);
	assert.match(log(), /config\.json keys no installed plugin knows: agents, foryou, knobs\.computer, models\.scout, routing\n/, "named, not refused");
	const base = `http://127.0.0.1:${port}`, token = readFileSync(join(agent, "phi-remote/token"), "utf8").trim(), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const api = async (path, body) => { const r = await fetch(base + path, { headers, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() }; };
	const index = await fetch(`${base}/`); assert.equal(index.status, 200); assert.match(await index.text(), /<textarea[^>]*id="input"/);

	// 2. Pi starts through the hub, registers and answers.
	const tmux = (...args) => { try { return execFileSync("tmux", ["-S", socket, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); } catch (e) { return String(e.stderr); } }, screen = () => tmux("capture-pane", "-p", "-S", "-200");
	const started = await api("/api/launch", { path: work }); assert.equal(started.status, 202, JSON.stringify(started.body));
	const { id, cwd } = await until(() => `Pi registers\n${screen()}\n${log()}`, async () => (await api("/api/sessions")).body[0]); assert.equal(cwd, work);
	assert.ok([200, 202].includes((await api(`/api/sessions/${id}/prompt`, { cid: "one", text: "ping" })).status));
	await until(() => `the answer\n${screen()}`, async () => JSON.stringify((await api(`/api/sessions/${id}?after=0`)).body).includes("answer to: ping"));
	await until(() => `the answer in the terminal\n${screen()}`, () => screen().includes("answer to: ping"));
	assert.doesNotMatch(screen(), /failed to load|extension (error|issues)|cannot find/i, "Pi loads the package whole");

	// 3. An add-on's routes say it is not there, and the page shows nothing of it.
	const mac = process.platform === "darwin", accounts = await api("/api/accounts");
	// On a Mac phi has one kind of account itself, OpenCode Go.
	assert.deepEqual(accounts, mac ? { status: 200, body: { accounts: [], providers: [], add: [{ provider: "opencode", name: "OpenCode Go", window: true }] } } : { status: 404, body: { error: "Accounts are not installed" } });
	assert.deepEqual(await api("/api/model-roles"), { status: 200, body: { available: false } });
	for (const [path, body] of [["/api/foryou"], ["/api/board"], ["/api/agents"], ["/api/schedule"], ["/api/health"], ["/api/history"], [`/api/model-roles/${id}`], [`/api/model-roles/${id}`, { role: "scout", list: null }], ["/api/accounts/add", { provider: "claude", name: "Work" }], ["/api/accounts/remove", { id: "work", confirm: "unregister-only" }], ["/api/accounts/signin", { id: "work" }]]) {
		const r = await api(path, body); assert.equal(r.status, 404, `${path}: ${JSON.stringify(r)}`); assert.match(r.body.error, /^(not found|.* are not installed)$/, path);
	}
	const browser = await chromium.launch({ env: { ...process.env, HOME: home } }); t.after(() => browser.close()); // on Linux it writes a font cache in its home
	const page = await browser.newPage({ viewport: { width: 1180, height: 820 } }), errors = [], refused = new Set(); page.setDefaultTimeout(30_000);
	page.on("pageerror", e => errors.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) errors.push(m.text()); });
	page.on("response", r => { if (r.status() >= 400) refused.add(`${r.status()} ${new URL(r.url()).pathname}`); });
	const shows = async what => { const text = (await page.locator("body").innerText()).replaceAll(mark, ""); assert.doesNotMatch(text, ADDON_WORDS, `${what}: ${text}`); };
	await page.goto(`${base}/#token=${token}`); await page.locator("#messages").getByText("answer to: ping").waitFor(); await shows("the chat");
	const roles = page.waitForResponse(r => r.url().endsWith("/api/model-roles")); await page.evaluate(() => ncMenu("model")); await roles; await page.locator("#ncMenu").waitFor(); await shows("the model menu");
	// Without accounts (not a Mac) the page hides that section once it knows, and the gateway card in it is then never asked for.
	if (!mac) await page.waitForFunction(() => accountsGone);
	const read = ["accounts", ...(mac ? ["gateway"] : [])].map(p => page.waitForResponse(r => r.url().endsWith(`/api/${p}`))); await page.evaluate(() => { ncDone(); showSettings(); }); await Promise.all(read);
	const nav = page.locator("[data-set-nav]:visible"), want = ["Appearance", ...(mac ? ["Accounts"] : []), "Inspector", "Mac", "Notifications", "Keyboard", "This device"];
	await until(() => `Settings lists ${want}`, async () => String(await nav.allInnerTexts()) === String(want));
	for (const b of await nav.all()) { await b.click(); await shows(`Settings > ${await b.innerText()}`); }
	assert.deepEqual(errors, []); assert.deepEqual([...refused], [mac ? "404 /api/gateway" : "404 /api/accounts"], "no gateway runs here, and no accounts off a Mac; nothing else is asked for that phi lacks");
	await browser.close();

	// 4. Closed as from the page: Pi ends by itself, then the hub; its tmux server is made to outlive it, so the test stops that one.
	const server = Number(tmux("display-message", "-p", "#{pid}")), pi = under(server); assert.ok(pi.length > 0 && holders(home).some(l => l.startsWith(`${hub.pid} `)), "the processes are seen while they run");
	const ran = [hub.pid, server, ...pi, ...under(hub.pid)];
	await api(`/api/sessions/${id}/action`, { action: "close" }); await until(() => `Pi ends\n${screen()}`, () => !pi.some(alive));
	hub.kill("SIGTERM"); assert.equal(await ended, 0, log());
	assert.deepEqual(complaints(), []);
	stopTmux(socket);
	await until(() => `everything ended: ${ran.filter(alive)}\n${holders(home).join("\n")}`, () => !ran.some(alive) && !holders(home).length);
	assert.deepEqual(outside(join(tmpdir(), "clean"), [mark, id]), before);
});
