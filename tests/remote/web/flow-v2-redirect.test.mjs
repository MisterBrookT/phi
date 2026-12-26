// @area ui-phone @speed pr
// tools 2026-12-26 (brook keeps today's page): "delete the terminal page; /v2 and /v2/ on the hub and on the relay answer with a
// redirect to / ... opening /v2/#token=... ends signed in on /. An old session query must not break it."
// Rule: a bookmark, a Home Screen app or a Mac app that still opens /v2/ lands on today's page, signed in; / and /v1/ serve
// today's page whatever the device or the config chose before. One case per layout: iPhone 402, iPad 1180, monitor 1920.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-v2-gone-"));
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const { withLocalBuild } = await import("../../../plugins/remote/hub/page-pick.ts");
const worker = (await import("../../../plugins/remote/transports/cloudflare/worker/src/index.ts")).default;

const token = "s".repeat(32), old = ["/v2", "/v2/", "/v2/?tab=3", "/v2/?session=S-gone&engine=xterm"];
useBrowser();
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(() => hub.close());

const isRedirect = (r, path) => { assert.equal(r.status, 302, path); assert.equal(r.headers.get("location"), "/", path); assert.match(r.headers.get("cache-control"), /no-store/, path); };

test("the hub: /v2 goes to /, and / and /v1/ are today's page, also with an old phiPage cookie or knobs.page.v2", async () => {
	const today = withLocalBuild(remoteAppHtml), get = (p, cookie) => fetch(base + p, { redirect: "manual", headers: cookie ? { cookie } : {} });
	writeFileSync(join(process.env.PHI_HOME, "config.json"), JSON.stringify({ knobs: { page: { v2: true } } }));
	try {
		for (const cookie of [undefined, "phiPage=v2"]) {
			for (const p of old) isRedirect(await get(p, cookie), p);
			for (const p of ["/", "/v1", "/v1/"]) assert.equal(await (await get(p, cookie)).text(), today, p);
		}
	} finally { writeFileSync(join(process.env.PHI_HOME, "config.json"), "{}"); }
	assert.equal((await get("/v2/x")).status, 401, "only the page's own address");
});

test("the relay: /v2 goes to /, and /v1/ is the page of /", async () => {
	const get = p => worker.fetch(new Request("https://rc.test" + p), {});
	for (const p of old) isRedirect(await get(p), p);
	const text = async p => (await (await get(p)).text()).replace(/nonce="\w+"/g, "");
	assert.match(await text("/"), /id="messages"/);
	assert.equal(await text("/v1/"), await text("/"));
});

for (const [layout, viewport] of [["iPhone 402", { width: 402, height: 874 }], ["iPad 1180", { width: 1180, height: 820 }], ["monitor 1920", { width: 1920, height: 1080 }]]) {
	test(`${layout}: an old /v2/ link ends signed in on /`, async t => {
		const page = await newPage(t, { viewport }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}/v2/?session=S-gone&tab=3#token=${token}`);
		await page.waitForFunction(() => document.getElementById("connection")?.classList.contains("on") || events?.readyState === 1, null, { timeout: 20000 });
		const at = () => page.evaluate(() => ({ url: location.pathname + location.search + location.hash, saved: localStorage.phiRemoteToken, login: document.getElementById("login").hidden, chat: !!document.getElementById("messages") }));
		assert.deepEqual(await at(), { url: "/", saved: token, login: true, chat: true });
		await page.goto(`${base}/v2/`); // the saved sign-in, no token in the address
		await page.waitForFunction(() => events?.readyState === 1, null, { timeout: 20000 });
		assert.deepEqual(await at(), { url: "/", saved: token, login: true, chat: true });
		assert.deepEqual(errors, []);
	});
}

test("the relay in a browser: the pairing key in an old /v2/ link arrives on /", async t => {
	const srv = createServer(async (req, res) => {
		const r = await worker.fetch(new Request(`http://${req.headers.host}${req.url}`), {});
		res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
	});
	await new Promise(ok => srv.listen(0, "127.0.0.1", ok)); t.after(() => { srv.closeAllConnections(); srv.close(); });
	const page = await newPage(t, { viewport: { width: 402, height: 874 } }), key = "k".repeat(43);
	await page.goto(`http://localhost:${srv.address().port}/v2/#key=${key}`);
	await page.waitForFunction(() => typeof connect === "function");
	assert.deepEqual(await page.evaluate(() => [location.pathname + location.hash, localStorage.phiRelayKey, document.getElementById("login").hidden]), ["/", key, true]);
});
