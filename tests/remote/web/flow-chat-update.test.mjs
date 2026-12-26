// @area ui-phone @speed pr
// brook 12-26 (Phi next): "the main page is easy to read, beautiful, very fast, easy to maintain". An update used to draw the whole
// chat again. Rules: an update builds only the rows that changed, however long the chat is; a row that did not change keeps its
// node, its selection and its Copy button; the reader's place and an open question's typed text stay; a reply being written
// keeps its finished blocks; what is drawn equals a fresh drawing. Reading: the chat and the message box share a
// middle and nothing scrolls sideways; on the phone Copy never covers the code. The wider look is flow-mac-chat-look's.
import assert from "node:assert/strict";
import test from "node:test";
import { launch, settle, startFakeHub } from "../../helpers/ui-net.mjs";
import { renderRemoteMarkdown as md } from "../../../plugins/remote/session/remote-markdown.ts";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const answer = "Some words to read here, and again.\n\n## Part\n\n- one\n- two\n\n```\nconst wide = '" + "x".repeat(200) + "';\n```\n\n> quoted\n\n| a | b |\n|---|---|\n| 1 | 2 |";
const step = (id, output = "ok") => ({ id, name: "bash", call: "$ npm test", output, preview: output, ms: 5 });
const chat = n => Array.from({ length: n }, (_, i) => i % 3 === 0 ? { id: `m${i}`, role: "user", text: `question ${i}` }
	: { id: `m${i}`, role: "assistant", text: answer, html: md(`${answer}\n\nreply ${i} ${"word ".repeat(60)}`), tools: [step(`t${i}`)] });

async function rig(t, { width, height, n = 300 }) {
	const hub = await startFakeHub(remoteAppHtml), browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	Object.assign(hub.state.details.work, { messages: chat(n), busy: false, question: undefined, streaming: undefined });
	const page = await (await browser.newContext({ viewport: { width, height }, hasTouch: width < 1900, reducedMotion: "reduce" })).newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await page.waitForFunction(() => document.querySelectorAll("#messages .copy-btn").length > 5); await settle(page);
	// update(change): the state a live update leaves, drawn the way an update draws it.
	await page.evaluate(() => { window.update = o => { current = { ...current, ...o }; renderChat(nearBottom()); }; window.add = (...m) => update({ messages: [...current.messages, ...m] });
		window.shown = () => { const c = $("messages").cloneNode(true); for (const x of c.querySelectorAll(".copy-btn")) x.remove(); for (const x of c.querySelectorAll(".fresh")) { x.classList.remove("fresh"); if (!x.className) x.removeAttribute("class"); } return c.innerHTML; }; });
	return { page, errors };
}
const LAYOUTS = [["iPhone", 402, 874], ["iPad", 1180, 820], ["monitor", 1920, 1080]];

test("an update builds only what changed, the same work in a chat of 30 and of 1200 messages; the rest keeps node and Copy button", async t => {
	const work = [];
	for (const n of [30, 1200]) {
		const { page, errors } = await rig(t, { width: 1920, height: 1080, n });
		work.push(await page.evaluate(async () => {
			const before = [...$("messages").children], copies = document.querySelectorAll("#messages .copy-btn").length; let built = 0;
			const mo = new MutationObserver(l => { for (const r of l) built += r.addedNodes.length + r.removedNodes.length; }); mo.observe($("messages"), { childList: true, subtree: true });
			renderChat(true); await 0; const idle = built;
			add({ id: "new", role: "assistant", text: "new reply" }); await 0;
			return { idle, built, kept: before.every(e => e.isConnected), copies: document.querySelectorAll("#messages .copy-btn").length === copies };
		}));
		assert.deepEqual(errors, []);
	}
	assert.deepEqual(work[0], { idle: 0, built: 1, kept: true, copies: true });
	assert.deepEqual(work[1], work[0], "a long chat costs no more changes than a short one");
});

test("whatever the order of updates, the page shows what a fresh drawing shows", async t => {
	const { page, errors } = await rig(t, { width: 402, height: 874, n: 30 });
	const diffs = await page.evaluate(() => {
		const all = current.messages, bad = [], same = { id: "s1", role: "user", text: "go" }, tool = o => ({ id: "x", role: "assistant", text: "", tools: [{ id: "x1", name: "bash", call: "$ ls", output: "a", preview: "a" }, { id: "x2", name: "bash", call: "$ pwd", ...o }] });
		const steps = { "one more": [...all, tool({})], "its result": [...all, tool({ output: "b", preview: "b" })], "window slides": all.slice(5), "one changes": all.map((m, i) => i === 7 ? { ...m, text: "edited", html: "" } : m), "broken html": all.map((m, i) => i === 7 ? { ...m, html: "<b>open <div>" } : m), "twice the same text": [same, { ...same, id: "s2" }, ...all], "none": [], "back": all };
		for (const [name, messages] of Object.entries(steps)) for (const streaming of [undefined, "live **words"]) {
			update({ messages, streaming, streamingHtml: streaming && "<p>live <b>words</b></p>" }); const live = shown();
			$("messages").innerHTML = ""; renderChat(true); if (shown() !== live) bad.push(name + (streaming ? ", streaming" : ""));
		}
		return bad;
	});
	assert.deepEqual(diffs, []); assert.deepEqual(errors, []);
});

for (const [layout, width, height] of LAYOUTS) {
	test(`${layout} ${width}: selection, the reader's place, the reply being written and a typed answer survive updates`, async t => {
		const { page, errors } = await rig(t, { width, height, n: 60 });
		// Selected text high in the chat, with the reader there.
		const read = await page.evaluate(() => {
			setFollow(false); const row = $("messages").children[20], c = $("chat"); c.scrollTop += row.getBoundingClientRect().top - c.getBoundingClientRect().top;
			const p = row.nextElementSibling.querySelector(".rich p"); getSelection().selectAllChildren(p);
			const top = row.getBoundingClientRect().top, text = String(getSelection());
			add({ id: "n1", role: "assistant", text: "more" }); update({ messages: current.messages.slice(6) });
			return { text, now: String(getSelection()), moved: Math.abs(row.getBoundingClientRect().top - top), follow };
		});
		assert.ok(read.text.length > 5); assert.equal(read.now, read.text, "the selection stays");
		assert.ok(read.moved <= 1, `the row being read moved ${read.moved}px`); assert.equal(read.follow, false);
		// A reply being written: a full update in the middle keeps its bubble and finished blocks, also one with a Copy button.
		const live = await page.evaluate(() => {
			setFollow(true); const html = w => `<p>first</p><pre><code>code</code></pre><p>${w}</p>`;
			update({ busy: true, streaming: "a", streamingHtml: html("a") }); const box = document.querySelector(".live-text"), [p, pre] = box.children;
			add({ id: "n2", role: "user", text: "steer" }); update({ streaming: "a b", streamingHtml: html("a b") });
			patchLive(box, html("a b c")); const c = $("chat");
			return { same: document.querySelector(".live-text") === box && box.children[0] === p && box.children[1] === pre, text: box.lastChild.textContent, last: $("messages").lastElementChild.contains(box), gap: c.scrollHeight - c.scrollTop - c.clientHeight };
		});
		assert.deepEqual({ ...live, gap: live.gap < 4 }, { same: true, text: "a b c", last: true, gap: true });
		// An open question with half an answer typed in.
		const typed = await page.evaluate(() => {
			update({ streaming: undefined, streamingHtml: undefined, question: { id: "q1", question: "Which?", options: [{ label: "A" }] } });
			document.querySelector("[data-ask-other]").click(); const ta = document.querySelector(".ask-write textarea"); ta.value = "half an ans"; ta.focus(); ta.setSelectionRange(2, 4);
			add({ id: "n3", role: "assistant", text: "still here" }); const now = document.querySelector(".ask-write:not([hidden]) textarea");
			return [now?.value, document.activeElement === now, now?.selectionStart, now?.selectionEnd];
		});
		assert.deepEqual(typed, ["half an ans", true, 2, 4]); assert.deepEqual(errors, []);
	});

	test(`${layout} ${width}: text is readable: in line with the message box, nothing sideways, on the phone Copy never over code`, async t => {
		const { page } = await rig(t, { width, height, n: 9 });
		const r = await page.evaluate(() => {
			const p = [...document.querySelectorAll("#messages .rich p")].at(-1), range = document.createRange(); range.selectNodeContents(p);
			const lines = new Set([...range.getClientRects()].map(x => Math.round(x.top))).size, box = e => e.getBoundingClientRect(), chat = $("chat"), pre = document.querySelector("#messages .rich pre"), b = pre.querySelector(".copy-btn");
			const col = box($("messages")), form = box(document.querySelector("#form .box")), code = document.createRange(); code.selectNodeContents(pre.querySelector("code"));
			return { perLine: p.textContent.length / lines, off: Math.abs(col.left + col.right - form.left - form.right) / 2, sideways: chat.scrollWidth - chat.clientWidth, page: document.documentElement.scrollWidth - innerWidth, hidden: getComputedStyle(b).opacity === "0", under: box(b).bottom <= code.getBoundingClientRect().top + 1 };
		});
		assert.ok(r.perLine >= 30, `${r.perLine} characters a line`);
		assert.ok(r.off <= 1, `messages and box share a middle (${r.off})`); assert.ok(r.sideways <= 0 && r.page <= 0, "no sideways scroll");
		if (width <= 760) assert.ok(r.hidden || r.under, "Copy is hidden until hover, or above the code");
	});
}
