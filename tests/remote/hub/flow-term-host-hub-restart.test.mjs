// @area relay/pins @speed pr
// brook 2026-12-19 (v2 audit, before switching to the New page): "surviving a hub restart: the page reconnects by itself,
// no lost tabs." A hub worker that dies without a handoff (crash, kill, the supervisor's restart) took every terminal tab
// with it: the host saw no live hub within 1 s and exited.
// Rule: after its last hub dies the terminal host waits PHI_TERM_ORPHAN_GRACE_MS (default 2 min) for a hub to come back;
// a hub that comes back in time finds every tab, and the open page reconnects and types into the same shell. With no hub
// back by then it exits with its tabs (flow-term-host-orphan.test.mjs). The reconnect does not depend on the layout:
// one case at iPad 1180.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-hubrestart-")), sock = join(dir, "term.sock"), token = "r".repeat(32);
const auth = { authorization: `Bearer ${token}` }, browser = useBrowser();
const file = p => JSON.stringify(new URL(`../../../plugins/remote/hub/${p}`, import.meta.url).pathname);
let child, port = 0;
// A hub in its own process, so the test can kill it like a crash and start a new one on the same port.
function startHub() {
	const code = `const { startRemoteHub } = await import(${file("remote-hub.ts")}), { inspectorHub } = await import(${file("inspector-routes.ts")});
const hub = await startRemoteHub({ token: ${JSON.stringify(token)}, port: ${port}, transports: [], termSocket: ${JSON.stringify(sock)}, home: ${JSON.stringify(dir)}, phiHome: ${JSON.stringify(join(dir, "p"))}, plugins: [inspectorHub()] });
console.log("up " + hub.port);`;
	return new Promise((ok, bad) => {
		child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, SHELL: "/bin/bash", PHI_TERM_ORPHAN_MS: "50", PHI_TERM_ORPHAN_GRACE_MS: "60000", STATE_EVENTS: join(dir, "events") } });
		const timer = setTimeout(() => bad(Error("hub not up in 60 s")), 60_000);
		child.stdout.on("data", d => { const m = /up (\d+)/.exec(String(d)); if (m) { clearTimeout(timer); port = Number(m[1]); ok(); } });
	});
}
const killHub = () => new Promise(ok => { child.once("exit", ok); child.kill("SIGKILL"); });
const base = () => `http://127.0.0.1:${port}`;
const json = { ...auth, "content-type": "application/json" };
// The terminal is a session's shell in the inspector's Terminal tab.
const put = () => fetch(`${base()}/agent/A`, { method: "PUT", headers: json, body: JSON.stringify({ name: "alpha", named: true, cwd: dir, busy: false, messages: [] }) }).catch(() => {});
let beat;
test.before(async () => {
	await startHub(); await put(); beat = setInterval(put, 1000);
	await fetch(`${base()}/api/inspector`, { method: "POST", headers: json, body: JSON.stringify({ tabs: [{ name: "Info", icon: "info", sections: ["info"] }, { name: "Terminal", icon: "terminal", sections: ["terminal"] }] }) });
}, { timeout: 70_000 });
test.after(async () => { clearInterval(beat); await fetch(`${base()}/api/term/quit`, { method: "POST", headers: auth }).catch(() => {}); child?.kill("SIGKILL"); });

const screen = page => page.evaluate(() => { const t = termViews.get("sh:A")?.t; if (!t) return ""; const b = t.buffer.active, o = []; for (let y = 0; y < b.length; y++) o.push(b.getLine(y)?.translateToString(true) ?? ""); return o.join("\n"); });
async function waitText(page, re, ms = 30_000) { const end = Date.now() + ms; while (Date.now() < end) { if (re.test(await screen(page))) return; await page.waitForTimeout(150); } assert.match(await screen(page), re); }

test("iPad 1180: a hub killed and started again: same tabs, the page reconnects and types into the same shell", { timeout: 180_000 }, async t => {
	const page = await newPage(t, { viewport: { width: 1180, height: 820 }, hasTouch: true }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "A"; localStorage.phiTermPick = "shell"; });
	await page.goto(`${base()}/#token=${token}`);
	await page.waitForFunction(() => INSP_TABS.includes("terminal") && current?.id === "A", null, { timeout: 30000 });
	await page.evaluate(() => inspGo({ type: "open", tab: "terminal" }));
	await page.waitForFunction(() => termViews.get("sh:A")?.up, null, { timeout: 30000 });
	await page.evaluate(() => termViews.get("sh:A").t.focus());
	await page.keyboard.type("X=kept-shell; echo before-$((1+1))\n");
	await waitText(page, /^before-2$/m);
	const ids = async () => (await (await fetch(`${base()}/api/term/tabs`, { headers: auth })).json()).map(x => x.id);
	const before = await ids();
	await killHub();
	await new Promise(r => setTimeout(r, 1500));
	await startHub();
	assert.deepEqual(await ids(), before, "the new hub finds every tab");
	await page.evaluate(() => termViews.get("sh:A").t.focus());
	await page.keyboard.type("echo $X-$((2+3))\n");
	await waitText(page, /^kept-shell-5$/m);
	assert.deepEqual(await ids(), before, "no second shell");
	assert.deepEqual(errors, []);
});
