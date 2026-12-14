// @area ui-phone @speed pr
// @passes-on-base test audit 2026-12-14: waits for the queued /model pick and the status line (CI flake fix, same behaviour)
// Phone "/commands" (brook 11-27, test audit step 5: flow-code-slash, flow-model-slash and flow-phone-commands merged; one
// browser per file, one case per layout).
// brook 11-09 (iPad): typed "/talk" and it went to the 4u chat as a normal message ("that's bad").
// A phone "/command" runs the session's registered command through Pi's own dispatch, like the Mac's editor:
// never a chat or Steering row, never a user message; an unknown one is not sent.
// /code opens VS Code at the session's folder: on the phone page it opens the Code view (code-server on the Mac) and is
// not sent to the Mac, and a Close button goes back; the Mac registers the same command. There is no Code shortcut.
// brook 11-13: iPad /model must open the existing picker, including hardware Enter, without a Mac-only dialog.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { useBrowser } from "../../helpers/browser.mjs";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { codeServerHub } from "../../../plugins/remote/hub/code-server.ts";

const browser = useBrowser();

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) for (const busy of [false, true]) {
	test(`phone /command (${layout}, ${busy ? "Pi working" : "idle"}): /talk runs the command, no chat row; unknown /x is not sent`, async t => {
		const token = "c".repeat(32), hub = await startRemoteHub({ token, port: 0 });
		t.after(() => hub.close());
		const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
		const msgs = Array.from({ length: 6 }, (_, i) => ({ id: `${1000 + i}-${i}`, role: i % 2 ? "assistant" : "user", text: `msg ${i}` }));
		let state = { name: "4u", named: true, cwd: "/tmp", busy, messages: msgs, commands: [{ name: "talk", description: "Talk without interruptions" }, { name: "footer" }], footer: { right: "opus" } };
		const put = b => { state = { ...state, ...b }; return fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify(state) }); };
		await put({});
		const page = await browser.newPage({ viewport, hasTouch: viewport.width < 1900 });
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`); await page.getByText("msg 5").waitFor();
		const submit = async text => { await page.fill("#input", text); await page.evaluate(() => document.getElementById("form").requestSubmit()); await page.waitForTimeout(300); };
		const rows = () => page.evaluate(() => [...document.querySelectorAll("#messages .msg.user, #steers .msg")].filter(e => /\/talk|\/x\b/.test(e.textContent)).length);

		await submit("/talk");
		assert.equal(await rows(), 0, "no chat row and no Steering row for a command");
		assert.equal(await page.inputValue("#input"), "", "the box is cleared");
		const got = await (await fetch(`${base}/agent/s1/next?wait=0`, { headers: h })).json();
		const list = Array.isArray(got) ? got : got.prompts ?? [got];
		assert.deepEqual(list, [{ command: "/talk" }], "the Mac gets a command, not a chat prompt");
		// The Mac runs it: talk mode shows on the bottom footer line (brook 11-09), not the row above the input.
		await put({ footer: { right: "opus", notices: "talk mode" }, screen: [] });
		await page.waitForFunction(() => /talk mode/.test(document.getElementById("piFooter").innerText));
		assert.ok(!/talk mode/.test(await page.locator("#phoneWaits").innerText()), "not in the row above the input");
		assert.equal(await rows(), 0);

		await submit("/x hello");
		assert.match(await page.locator("#composerStatus, .composer-status").first().textContent().catch(() => ""), /Unknown command \/x/);
		assert.equal(await page.inputValue("#input"), "/x hello", "kept in the box, not sent");
		const after = await (await fetch(`${base}/agent/s1/next?wait=0`, { headers: h })).json();
		assert.ok(!JSON.stringify(after).includes("/x"), "nothing reached the Mac");
		const direct = await fetch(`${base}/api/sessions/s1/command`, { method: "POST", headers: h, body: JSON.stringify({ text: "/x" }) });
		assert.equal(direct.status, 400, "the hub refuses a name the session did not list");
		if (layout === "iPad" && !busy) await page.screenshot({ path: ".shots/phone-command-1180.png" });
	});
}

test("the Mac registers /code, the hub service serves /api/code over the relay, and the phone shortcuts have no Code entry", async () => {
	const { defaultHubPlugins } = await import("../../../plugins/remote/hub/hub-service.ts");
	assert.ok(defaultHubPlugins.some(p => p.name === "code"), "hub service loads the code plugin");
	assert.match(readFileSync(new URL("../../../plugins/remote/index.ts", import.meta.url), "utf8"), /registerCommand\("code"/);
	assert.doesNotMatch(readFileSync(new URL("../../../plugins/remote/web/features/settings/js/20b-shortcuts.ts", import.meta.url), "utf8"), /'code'/);
});

for (const [label, width] of [["iPhone", 402], ["iPad", 1180], ["monitor", 1920]]) test(`/code opens the Code view at the session folder (${label} ${width}px)`, async t => {
	const site = createServer((q, r) => r.end(`<h1>VS Code ${q.url}</h1>`)); await new Promise(r => site.listen(0, "127.0.0.1", r));
	const port = site.address().port, token = "e".repeat(32), cwd = "/w/proj";
	const hub = await startRemoteHub({ token, port: 0, plugins: [codeServerHub({ port, up: async () => true, state: mkdtempSync("/tmp/codes-") + "/c.json", isDir: () => true })] });
	t.after(async () => { await hub.close(); site.close(); });
	const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${token}` };
	await fetch(base + "/agent/s1", { method: "PUT", headers, body: JSON.stringify({ name: "test", cwd, busy: false, messages: [{ id: "1", role: "assistant", text: "ready" }], commands: [{ name: "code" }] }) });
	const page = await browser.newPage({ viewport: { width, height: 860 } });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
	await page.goto(`${base}/#token=${token}`); await page.getByText("ready", { exact: true }).waitFor();
	await page.fill("#input", "/code"); await page.locator("#input").press("Enter");
	await page.frameLocator("#codeFrame").getByText("VS Code").waitFor();
	assert.match(await page.getAttribute("#codeFrame", "src"), /\?folder=%2Fw%2Fproj/);
	assert.equal(await page.inputValue("#input"), "");
	await page.getByRole("button", { name: "Close Code" }).click();
	assert.equal(await page.locator("#codeView").isHidden(), true, "Close goes back");
	const sent = await (await fetch(base + "/agent/s1/next?wait=0", { headers })).json();
	assert.ok(!JSON.stringify(sent).includes("/code"), "handled on the page, not sent to the Mac");
});

// /model
for (const width of [402,1180,1920]) test(`/model keyboard command at ${width}`, async t => {
 const token='d'.repeat(32), hub=await startRemoteHub({token,port:0});
 t.after(()=>hub.close());
 const base=`http://127.0.0.1:${hub.port}`, headers={authorization:`Bearer ${token}`};
 await fetch(base+'/agent/s1',{method:'PUT',headers,body:JSON.stringify({name:'test',cwd:'/tmp',busy:false,messages:[{id:'1',role:'assistant',text:'ready'}],commands:[],model:{id:'phi-auto/auto',name:'Auto'},models:[{id:'phi-auto/auto',name:'Auto'},{id:'phi-codex/gpt-6.1-sol',name:'GPT'}]})});
 const page=await browser.newPage({viewport:{width,height:900}});
 await page.addInitScript(()=>{localStorage.phiRemoteSession='s1'});
 await page.goto(base+'/#token='+token); await page.getByText('ready',{exact:true}).waitFor();
 await page.fill('#input','/model'); await page.locator('#input').press('Enter');
 await page.waitForFunction(()=>!document.getElementById('modelSheet').hidden,{},{timeout:3000});
 assert.equal(await page.inputValue('#input'),'');
 await page.locator('[data-model="phi-codex/gpt-6.1-sol"]').click();
 // @passes-on-base flake fix: the click posts the pick; poll until it lands (an immediate read raced it on CI, 12-14).
 let picked; for (let i=0;i<30;i++){picked=await(await fetch(base+'/agent/s1/next?wait=0',{headers})).json(); if(JSON.stringify(picked).includes('"action"')) break; await new Promise(r=>setTimeout(r,100));}
 assert.match(JSON.stringify(picked), /"action":"model","value":"phi-codex\/gpt-6.1-sol"/);
 await page.fill('#input','/login'); await page.locator('#input').press('Enter');
 // test audit 2026-12-14: wait for the status line and the queued pick (read at once they raced the page, as #8 found for the click).
 await page.waitForFunction(()=>/requires the Mac terminal/.test(document.getElementById('composerStatus').textContent));
 assert.equal(await page.inputValue('#input'),'/login');
 await page.fill('#input','/model phi-codex/gpt-6.1-sol'); await page.locator('#input').press('Enter');
 await page.waitForFunction(()=>document.getElementById('input').value==='');
 let explicit; for (let i=0;i<30;i++){explicit=await(await fetch(base+'/agent/s1/next?wait=0',{headers})).json(); if(JSON.stringify(explicit).includes('"action"')) break; await new Promise(r=>setTimeout(r,100));}
 assert.match(JSON.stringify(explicit), /"action":"model","value":"phi-codex\/gpt-6.1-sol"/);
 await page.fill('#input','/model nonexistent'); await page.locator('#input').press('Enter');
 await page.waitForFunction(()=>/Unknown model/.test(document.getElementById('composerStatus').textContent));
 assert.equal(await page.inputValue('#input'),'/model nonexistent');
 const got=await(await fetch(base+'/agent/s1/next?wait=0',{headers})).json();
 assert.ok(!JSON.stringify(got).includes('/model'),'picker is local, no TUI command sent');
});
