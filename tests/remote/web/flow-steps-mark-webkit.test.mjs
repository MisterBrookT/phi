// @area relay/pins @speed nightly
// brook 2026-12-28, a picture from Phi.app: "Thinking…" with nothing before it. "after my mouse hangs on the spinner it becomes weird, or some
// status triggers it, not stable". Seen in WebKit only: each time the mouse came and went the mark slid on, until it was out of its box.
// Rule: the mark is there to see (its pixels, not only its element) and at the step its own time says, whatever the mouse and the step do.
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "steps-mark-")));
process.env.PHI_HOME = join(dir, "p"); process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { inspectorHub } = await import("../../../plugins/remote/hub/inspector-routes.ts");
const { settingsHub } = await import("../../../plugins/remote/hub/settings-routes.ts");
const { newPage, useBrowser } = await import("../../helpers/browser.mjs");
useBrowser("webkit");
const token = "m".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }, now = Date.now();
let hub, base;
const put = (messages, more = {}) => fetch(`${base}/agent/A`, { method: "PUT", headers, body: JSON.stringify({ name: "alpha", named: true, pid: process.pid, cwd: dir, busy: true, messages: [{ id: "u1", role: "user", text: "ask", timestamp: now - 9000 }, ...messages], ...more }) });
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), plugins: [inspectorHub(), settingsHub()] }); base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/api/density`, { method: "POST", headers, body: JSON.stringify({ density: "concise" }) });
});
test.after(() => hub?.close());

const thinks = (id, live) => ({ id, text: "compare the sizes", ...(live ? { live: true } : { ms: 1200 }) }), call = (id, more) => ({ id, name: "bash", label: "make", call: "$ make", input: "make", startedAt: now, ...more });
const answer = (id, thinking, tools) => ({ id, role: "assistant", text: "", timestamp: now - 4000, thinking, ...(tools ? { tools } : {}) });
const STATES = [["Thinking…", [answer("b1", thinks("h1", true))]], ["Running", [answer("b1", thinks("h1"), [call("t1")])]], ["Thinking…", [answer("b1", thinks("h1"), [call("t1", { output: "ok", ms: 900 })]), answer("b2", thinks("h2", true))]], ["Running", [answer("b1", thinks("h1"), [call("t1", { output: "ok", ms: 900 })]), answer("b2", thinks("h2"), [call("t2")])]]];

for (const colorScheme of ["dark", "light"]) test(`${colorScheme}: the mouse comes, rests, leaves and clicks while the step changes: the mark stays`, async t => {
	await put([]);
	const page = await newPage(t, { viewport: { width: 1000, height: 700 }, serviceWorkers: "block", colorScheme }), eye = await page.context().newPage();
	page.setDefaultTimeout(8000);
	await page.addInitScript(() => { localStorage.phiRemoteSession = "A"; localStorage.phiDensity = "concise"; });
	await page.goto(`${base}/v1/#token=${token}`); const line = page.locator("#messages .step-run.live"), mark = line.locator(".step-mark"); await mark.waitFor();
	/** How far the brightest and the darkest pixel of the mark's box are apart: 0 = nothing is drawn there. */
	const drawn = async () => { const shot = (await page.screenshot({ clip: await mark.boundingBox() })).toString("base64"); return eye.evaluate(async src => { const i = new Image(); i.src = "data:image/png;base64," + src; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext("2d"); c.drawImage(i, 0, 0); const d = c.getImageData(0, 0, i.width, i.height).data, v = []; for (let k = 0; k < d.length; k += 4) v.push(d[k] + d[k + 1] + d[k + 2]); return Math.max(...v) - Math.min(...v); }, shot); };
	/** How far the picture is from the step its own time says; a step is 16 px. Read as a frame is drawn: between two frames WebKit's clock can
	 * already be steps ahead of the picture (2027-01-02: 34 px on a slow Mac, 9 px two frames later). A mark that slid stays off in every frame. */
	const slid = () => mark.evaluate(m => new Promise(done => requestAnimationFrame(() => done(Math.abs(parseFloat(getComputedStyle(m).backgroundPositionX) + m.getAnimations()[0].effect.getComputedTiming().progress * 320)))));
	const away = () => page.mouse.move(500, 60), seen = [];
	const check = async what => { seen.push([what, Math.round(await slid()), await drawn()]); };
	await check("at rest");
	for (const [words, messages] of STATES) {
		await put(messages); await line.getByText(words).waitFor();
		const r = await line.boundingBox(), on = () => page.mouse.move(r.x + 8, r.y + r.height / 2);
		for (const ms of [40, 160, 330]) { await on(); await page.waitForTimeout(ms); await check(`${words} under the mouse`); await away(); await page.waitForTimeout(70); await check(`${words} after it`); }
		await on(); await page.mouse.down(); await page.waitForTimeout(50); await page.mouse.up(); await check(`${words} clicked`); await away();
	}
	assert.deepEqual(seen.filter(([, off, pixels]) => off > 17 || pixels < 60), [], "the mark is drawn, and where its time says");
});
