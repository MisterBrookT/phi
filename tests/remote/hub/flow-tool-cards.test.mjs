// @area ui-phone @speed pr
// @passes-on-base only the /rc call and option names changed for phi-rc transports (tests/remote/transports/index.test.mjs carries the rule)
// brook 11-05: the phone shows tool calls like Pi on the Mac: each block tinted by state (ok, error, running) with a mark + duration.
import assert from "node:assert/strict";
import { sessionHub } from "../../helpers/session-hub.mjs";
import test from "node:test";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { flat } from "../../helpers/session-read.mjs";

// brook 2026-12-03: "one generic tool block = a header (tool name + key args) + a result preview of a few lines by default;
// Ctrl+O toggles full output for all blocks, like Pi." Clarified: Ctrl+O on Mac and iPad (hardware keyboard); on iPhone a
// tap toggles every block, like Ctrl+O; no per-block tap on iPad or desktop. Subagent notices are the same block.
const lines = (n, w = "line") => Array.from({ length: n }, (_, i) => `${w} ${i}`).join("\n");
const preview = (t) => `${t.split("\n").slice(0, 10).join("\n")}\n... (${t.split("\n").length - 10} more lines, ctrl+o to expand)`;
const big = lines(400) + "\nTHE END", result = lines(60, "finding");
const tools = [
	{ id: "t1", name: "bash", call: "$ ssh dgx curl :8396/health", input: "{}", output: "200", preview: "200", ms: 1200 },
	{ id: "t2", name: "chat", call: "chat send 4u", input: "{}", output: big, preview: preview(big), ms: 800 },
	{ id: "t3", name: "bash", call: "$ mk serve status", input: "{}", output: "error: invalid choice", preview: "error: invalid choice", isError: true, ms: 400 },
	{ id: "t4", name: "web_search", label: "pi docs", input: "{}", startedAt: Date.now() - 4000, live: "searching" },
];
const notice = { id: "n1", role: "system", text: "", block: { preview: `[subagent] worker completed\n\nBackground task completed: worker (fix the relay deploy)\n\n${preview(result)}`, full: `[subagent] worker completed\n\nBackground task completed: worker (fix the relay deploy)\n\n${result}` } };

for (const [name, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`tool blocks on ${name} ${viewport.width}: Pi's call line + preview; ${name === "iPhone" ? "a tap" : "Ctrl+O"} expands every block in full`, async (t) => {
		const tk = "c".repeat(32), hub = await startRemoteHub({ token: tk, port: 0 });
		const browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		const messages = [{ id: "u", role: "user", text: "is live v4 back?" }, { id: "a", role: "assistant", text: "", tools: tools.filter(x => x.id !== "t4") }, notice, { id: "b", role: "assistant", text: "Live v4 is back.", tools: tools.filter(x => x.id === "t4") }];
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${tk}` }, body: JSON.stringify({ name: "for-you", named: true, cwd: "/tmp", busy: true, messages }) });
		const page = await browser.newPage({ viewport, hasTouch: name !== "monitor" });
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${tk}`);
		await page.locator('details.tool[data-tool="t4"]').waitFor();
		const card = (id) => page.locator(`details.tool[data-tool="${id}"]`);
		const state = async (id) => (await card(id).getAttribute("class")).split(" ").find((c) => ["ok", "err", "run"].includes(c));
		assert.deepEqual([await state("t1"), await state("t3"), await state("t4")], ["ok", "err", "run"]);
		assert.equal(await card("t1").locator("summary").innerText(), "$ ssh dgx curl :8396/health", "Pi's call line, no extra tool name");
		assert.match(await card("t1").innerText(), /Took 1\.2s$/, "brook 12-03 (Otty/Pi): Took at the bottom");
		assert.equal(await card("t2").locator("summary").innerText(), "chat send 4u");
		assert.equal(await card("t4").locator("summary").innerText(), "web_search pi docs", "no renderer: name + key args");
		assert.match(await card("t4").innerText(), /Elapsed \d+s$/, "running: Pi's Elapsed");
		const t2 = await card("t2").innerText();
		assert.match(t2, /line 9\n\.\.\. \(391 more lines, ctrl\+o to expand\)/, "collapsed: Pi's preview of N lines");
		assert.doesNotMatch(t2, /line 10\b/);
		const n1 = await card("n1").innerText();
		assert.match(n1, /^\[subagent\] worker completed[\s\S]*fix the relay deploy[\s\S]*finding 9\n\.\.\. \(50 more lines/, "subagent collapsed: agent, status, task");
		for (const id of ["t1", "t2", "t3", "t4", "n1"]) { const b = await card(id).boundingBox(); assert.ok(b.x >= 0 && b.x + b.width <= viewport.width + 1, `${id} fits ${name}`); }
		await page.screenshot({ path: `.shots/tool-blocks-${name}.png` });
		const toggle = () => name === "iPhone" ? card("t1").locator("summary").tap() : page.keyboard.press("Control+o");
		if (name !== "iPhone") {
			await card("t1").locator("summary").click();
			assert.equal(await page.evaluate(() => document.body.classList.contains("expand-all")), false, "no per-block tap on iPad or desktop");
		}
		await toggle();
		await page.waitForFunction(() => document.querySelector('details.tool[data-tool="t2"]')?.innerText.includes("THE END"));
		assert.ok((await card("t2").innerText()).includes(big), "expanded: the whole output, no truncation");
		assert.ok((await card("n1").innerText()).includes(result), "every block expands, the subagent result in full");
		assert.doesNotMatch(await card("t2").innerText(), /more lines/);
		await page.screenshot({ path: `.shots/tool-blocks-${name}-expanded.png` });
		await toggle();
		await page.waitForFunction(() => !document.querySelector('details.tool[data-tool="t2"]')?.innerText.includes("THE END"));
	});
}

test("the Mac sends each tool call's duration, and a running call's start and live output (real Pi session)", async (t) => {
	const { default: registerRemote } = await import("../../../plugins/remote/index.ts");
	const { piSession, say, call } = await import("../../helpers/pi-session.mjs");
	const { mkdtemp, readFile } = await import("node:fs/promises");
	const { tmpdir } = await import("node:os");
	const { join } = await import("node:path");
	const dir = await mkdtemp(join(tmpdir(), "tool-cards-")), tokenPath = join(dir, "token");
	const probe = await sessionHub(t, tokenPath), port = probe.port;
	let step = 0;
	const h = await piSession(t, () => (step++ === 0 ? call("bash", { command: "echo hi; sleep 0.3; echo done" }, "b1") : say("ok")), { tools: ["bash"], extensions: [(pi) => registerRemote(pi, { port, tokenPath, transports: [] })] });
	await h.session.prompt("/rc");
	await h.session.prompt("run it");
	const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}` };
	let tool;
	for (let i = 0; i < 100 && !(tool?.ms >= 0); i++) {
		const s = await (await fetch(`http://127.0.0.1:${port}/api/sessions/${h.session.sessionManager.getSessionId()}?after=0&all=1`, { headers })).json().then(flat);
		tool = s.messages?.flatMap((m) => m.tools ?? []).find((x) => x.id === "b1");
		await new Promise((r) => setTimeout(r, 50));
	}
	assert.ok(tool, "the call reached the phone");
	assert.ok(tool.ms >= 250, `duration in ms (${tool.ms})`);
	assert.equal(tool.live, undefined, "no live tail once finished");
	assert.match(tool.output, /done/);
});
