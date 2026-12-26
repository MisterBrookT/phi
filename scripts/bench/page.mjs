// Today's page (web/core) in headless Chromium on a real hub with 20 sessions: open one, switch between them, type.
import { chromium } from "playwright";
import { KEY_PROBE, timeKey } from "../perf.mjs";
import { snapshot } from "./data.mjs";
import { pids, scratch, startHub, TOKEN } from "./rig.mjs";

const SWITCHES = 10, KEYS = 20;
const median = xs => [...xs].sort((a, b) => a - b)[xs.length >> 1];

export async function pagePart({ nodeArgs } = {}) {
	const s = scratch();
	try {
		const hub = await startHub(s, { nodeArgs });
		const all = pids(s, 20).map((pid, i) => { const x = snapshot(i, pid); return { ...x, messages: [...x.messages, { id: `end-${i}`, role: "assistant", text: `end of session ${i}.`, html: `<p>end of session ${i}.</p>`, timestamp: 1 }] }; });
		for (const x of all) await hub.call("PUT", `/agent/${x.id}`, x);
		const browser = await chromium.launch();
		s.after(() => browser.close());
		const page = await browser.newPage({ viewport: { width: 1180, height: 820 } }), cdp = await page.context().newCDPSession(page);
		await cdp.send("Performance.enable", { timeDomain: "threadTicks" }); // the main thread's CPU time, not wall time
		const read = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(m => [m.name, m.value]));
		// Runs `act`, then waits for the frame that shows session n's last row.
		const shown = `window.__shown=(n,act)=>new Promise((ok,bad)=>{const t0=performance.now(),want='end of session '+n+'.';act();const tick=()=>{if((document.querySelector('#messages')?.textContent??'').includes(want))requestAnimationFrame(()=>requestAnimationFrame(()=>ok(performance.now()-t0)));else if(performance.now()-t0>15000)bad(new Error('session '+n+' never showed'));else requestAnimationFrame(tick)};tick()})`;
		await page.addInitScript(`localStorage.phiRemoteSession='bench-0';${shown}`);
		const t0 = performance.now();
		await page.goto(`${hub.base}/v1/#token=${TOKEN}`);
		await page.evaluate(() => window.__shown(0, () => {}));
		const open = performance.now() - t0;
		await page.waitForFunction(n => document.querySelectorAll('#sessions .row[data-id^="bench-"]').length === n, all.length); // the list may come after the chat
		const opened = await read(), switches = [];
		for (let i = 1; i <= SWITCHES; i++) switches.push(await page.evaluate(n => window.__shown(n, () => document.querySelector(`#sessions .row[data-id="bench-${n}"]`).click()), i));
		const switched = await read();
		await page.evaluate(KEY_PROBE);
		await page.locator("#input").focus();
		const keys = [];
		for (let i = 0; i < KEYS; i++) { await page.evaluate(n => { window.__want = n; }, i + 1); keys.push(await timeKey(page, () => document.querySelector("#input").value.length >= window.__want)); }
		const typed = await read();
		await cdp.send("HeapProfiler.collectGarbage");
		const end = await read();
		return {
			"page.open": open, "page.switch": median(switches), "page.key": median(keys),
			"page.openCpu": opened.TaskDuration * 1000, "page.switchCpu": (switched.TaskDuration - opened.TaskDuration) * 1000 / SWITCHES, "page.keyCpu": (typed.TaskDuration - switched.TaskDuration) * 1000 / KEYS,
			"page.heap": end.JSHeapUsedSize / 1048576, "page.nodes": end.Nodes,
		};
	} finally { await s.stop(); }
}
