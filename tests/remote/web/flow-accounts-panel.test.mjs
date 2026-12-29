// @area ui-phone @speed pr
// brook 2026-12-27: "current is very ugly, very big. I will recover all after it's finished. do them all." and, for the accounts,
// "functional, simple, pretty like Pi Roam". The list and the sign-in, over a local relay as on the iPad and the iPhone.
// brook 2026-12-27, 23:2x: "current is too large and not good-looking... click it should only show the accounts, like all Anthropic; adding
// an account I can do in Settings". So the popover has one provider's accounts, and everything else about them is in Settings.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { fakeSignin, out, providerPage, row } from "../../helpers/fake-signin.mjs";
import { fakeRelay } from "../preview/rig.mjs";
import { startRemoteRelayAgent } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";

const kind = process.env.PHI_TEST_WEBKIT ? "webkit" : "chromium"; useBrowser(kind);
const dir = mkdtempSync(join(tmpdir(), "acct-panel-")), token = "p".repeat(32), secret = randomBytes(32).toString("base64url");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts"), { fake, plugin } = fakeSignin();
let hub, relay, agent, provider;
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], plugins: [plugin], termSocket: join(dir, "term.sock") }); relay = await fakeRelay(); provider = await providerPage();
	agent = startRemoteRelayAgent({ origin: relay.origin + "/", secret, localBase: `http://127.0.0.1:${hub.port}`, localToken: token }); await agent.ready;
});
test.after(async () => { agent.stop(); relay.close(); provider.close(); await hub.close(); });
test.beforeEach(() => fake.reset());

const LAYOUTS = [["iPhone", 402, 874], ["iPad", 1180, 820], ["monitor", 1920, 1080]].slice(0, kind === "webkit" ? 2 : 3);
const each = (name, run) => { for (const [layout, width, height] of LAYOUTS) test(`${layout} ${width}: ${name}`, { timeout: 60_000 }, t => run(t, { width, height })); };
const ready = async page => { await page.waitForFunction(() => typeof loadAccounts === "function" && !!token, null, { timeout: 20_000 }); await page.evaluate(() => loadAccounts(true)); await page.waitForFunction(() => accountsData?.accounts.length > 0, null, { timeout: 20_000 }); };
/** where: a provider (its popover, as a tap on its logo opens it) or "settings". */
async function open(t, viewport, where = "claude") {
	const page = await newPage(t, { viewport, serviceWorkers: "block", hasTouch: viewport.width < 1900, timezoneId: "Asia/Tokyo", ...(kind === "chromium" && viewport.width < 1900 ? { isMobile: true } : {}) }), errors = [];
	page.on("pageerror", e => { if (!/due to access control checks/.test(e.message)) errors.push(e.message); }); t.after(() => assert.deepEqual(errors, []));
	await page.goto(`${relay.origin}/#key=${secret}`); await ready(page);
	await page.evaluate(w => w === "settings" ? (showSettings(), setPage("accounts")) : showAccounts(w), where);
	const box = page.locator(where === "settings" ? "#accountsRows" : "#accountsPanel"); await box.locator(".acct-row,.acct-b").first().waitFor();
	return { page, box };
}
const account = (box, name) => box.locator(".acct-row,.acct-b", { has: box.page().getByText(name, { exact: true }) });
/** Tapped, and the Mac has it: only then may a test move the sign-in along. */
const asked = async (what, n) => { while (fake.asked(what).length < n) await new Promise(r => setTimeout(r, 20)); };
/** The Mac's sign-in is at another step; the page asks at once, as when he comes back to it (it asks by itself every 2 s). */
const move = async (page, id, s) => { fake.set(id, s); await page.evaluate(() => window.dispatchEvent(new Event("pageshow"))); };
const signIn = async (box, name) => { const n = fake.asked("start").length; await account(box, name).getByRole("button", { name: /^Sign in/ }).click(); await asked("start", n + 1); };
const link = (box, name = "Claude") => box.getByRole("link", { name: `Open ${name} to sign in` });
/** Every button and text action takes a tap over 44 px of height on the iPhone and the iPad, however small it is drawn. */
const tappable = (box, { width }) => width >= 1900 ? undefined : box.locator(".acct :is(button,a)").evaluateAll(all => all.filter(b => { b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return ![-21, 21].every(d => b.contains(document.elementFromPoint(x, y + d))); }).map(b => `${b.textContent} ${b.getBoundingClientRect().height}`)).then(small => assert.deepEqual(small, []));
/** Opens the provider's page (the local one) and closes it again: he went to Safari and is back. */
async function visit(page, box, name) { const [tab] = await Promise.all([page.context().waitForEvent("page"), link(box, name).click()]); await tab.close(); }

each("Settings: one line per account under its provider, plain words, no address, code or address of a login", async (t, viewport) => {
	const { page, box } = await open(t, viewport, "settings");
	assert.deepEqual(await box.locator(".acct-provider").allInnerTexts(), ["Claude", "Codex", "Google"]);
	// "Sign in" only where the row says brook must act.
	assert.deepEqual(await box.getByRole("button", { name: /^Sign in/ }).evaluateAll(all => all.map(b => b.getAttribute("aria-label"))), ["Sign in to Home", "Sign in to Team"]);
	assert.equal(await account(box, "Work").locator(".acct-state").innerText(), "80% left");
	// The account the open session runs on is marked, and only that one.
	await page.evaluate(() => { current = { ...current, account: "one" }; paintAccounts(); }); assert.deepEqual(await box.getByText("this session").count(), 1); await account(box, "Work").getByText("this session").waitFor(); await page.evaluate(() => { current = null; paintAccounts(); });
	// A time is the device's own (here Tokyo), whatever the Mac's zone is.
	const back = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" }).format(fake.rows[2].backAt);
	assert.equal(await account(box, "Spare").locator(".acct-state").innerText(), `Used up, back ${back}`);
	assert.equal(await account(box, "Own").locator(".acct-state").innerText(), "12% left, login ends in 3 days");
	assert.doesNotMatch(await box.innerText(), /HTTP|https?:|unverified|@example/);
	// The size of a sidebar row, 44 px for a finger; nothing wider than its box.
	const size = await account(box, "Work").boundingBox(); assert.ok(size.height >= (viewport.width < 1900 ? 44 : 28) && size.height <= 46, `row ${size.height}px`);
	assert.equal(await box.evaluate(b => [...b.querySelectorAll("*")].every(e => e.scrollWidth <= b.clientWidth + 1)), true);
	// Amber only where brook must act: not a used-up or low account.
	assert.deepEqual(await box.locator(".acct-amber").allInnerTexts(), ["Signed out", "Signed out", "login ends in 3 days"]);
	await tappable(box, viewport);
});

// The popover: a logo's own accounts, each with its name, the tighter of its two limits and when that is back. No Add, Remove, plan or email.
each("a tap on a logo: only that provider's accounts; Escape, a tap outside and a second tap close it", async (t, viewport) => {
	fake.rows = fake.rows.map(r => r.id === "one" ? { ...r, windows: [{ ...r.windows[0], left: 85 }, { ...r.windows[1], left: 28 }] } : r);
	const { page, box } = await open(t, viewport); await page.keyboard.press("Escape"); assert.equal(await box.isVisible(), false);
	await page.evaluate(() => { localStorage.phiPasskeyNo = "1"; document.getElementById("pkOffer")?.remove(); if (innerWidth < 760) setDrawer(true); }); await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== "running" || a.effect.getTiming().iterations === Infinity));
	const logo = name => page.locator("#acctLine").getByRole("button", { name: new RegExp(`^${name} accounts: `) }), names = () => box.locator(".acct-b b").allInnerTexts();
	await logo("Claude").click(); await box.waitFor(); assert.deepEqual(await names(), ["Work", "Home", "Spare"]); assert.equal(await logo("Claude").getAttribute("aria-expanded"), "true"); assert.equal(await box.getAttribute("aria-label"), "Claude accounts");
	const work = await account(box, "Work").innerText(); assert.match(work, /28%/); assert.doesNotMatch(work, /85%/, "only the tighter limit");
	// The time says what it is, with the day when that is not today; nothing left: when it is back, and no bar. All of it fits, a long name is cut.
	const when = ms => { const f = o => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", ...o }).format(ms), day = m => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", dateStyle: "short" }).format(m), clock = f({ hour: "2-digit", minute: "2-digit" }); return day(ms) === day(Date.now()) ? clock : `${f({ weekday: "short" })} ${clock}`; };
	assert.deepEqual(await box.locator(".acct-at").allInnerTexts(), [`resets ${when(fake.rows[0].windows[1].resetsAt)}`, `back ${when(fake.rows[2].backAt)}`]); assert.equal(await account(box, "Spare").locator(".acct-bar").count(), 0);
	await page.evaluate(() => { accountsData.accounts[0].label = "Northwind Trading, second workspace"; paintAccounts(); });
	assert.deepEqual(await box.evaluate(b => { const e = b.querySelector(".acct-b"), n = e.querySelector("b"), all = [...e.querySelectorAll("span")].filter(x => x.scrollWidth > x.clientWidth + 1 || x.getBoundingClientRect().right > e.getBoundingClientRect().right); return [n.scrollWidth > n.clientWidth, all.length]; }), [viewport.width > 760, 0], "the name is cut, not the time"); await page.evaluate(() => { accountsData.accounts[0].label = "Work"; paintAccounts(); });
	assert.equal(await box.getByRole("meter", { name: "Work left" }).getAttribute("aria-valuetext"), "28% left");
	assert.equal(await account(box, "Work").locator(".acct-bar i").evaluate(i => Math.round(100 * i.offsetWidth / i.parentNode.offsetWidth)), 28); assert.match(await account(box, "Spare").innerText(), /0%/);
	assert.doesNotMatch(await box.innerText(), /Add|Remove|Max|Plan|@example/); assert.deepEqual(await box.locator(".acct :is(button,a)").evaluateAll(all => all.map(b => b.getAttribute("aria-label"))), ["Sign in to Home"], "the one thing to do here");
	await page.evaluate(() => { current = { ...current, account: "one" }; paintAccounts(); }); assert.deepEqual(await box.locator(".acct-b:has(.acct-mine) b").allInnerTexts(), ["Work"], "the account of this session has a mark"); await page.evaluate(() => { current = null; paintAccounts(); });
	await tappable(box, viewport); const at = await box.boundingBox(); if (viewport.width < 760) { assert.equal(at.width, viewport.width); assert.equal(Math.round(at.y + at.height), viewport.height); assert.ok(at.height < 320, `a short sheet: ${at.height}`); } else assert.ok(at.width >= 200 && at.width <= 260 && at.height < 300, `${at.width}x${at.height}`);
	// Closed by Escape (the focus goes back to the logo), by a tap outside, and by a second tap on the logo.
	await page.keyboard.press("Escape"); assert.equal(await box.isVisible(), false); assert.equal(await page.evaluate(() => document.activeElement.dataset.id), "claude"); assert.equal(await logo("Claude").getAttribute("aria-expanded"), "false");
	await page.keyboard.press("Enter"); await box.waitFor(); await page.mouse.click(viewport.width - 30, 200); assert.equal(await box.isVisible(), false);
	if (viewport.width > 760) { // on the iPhone the sheet lies over the line
		const mid = async name => { const b = await logo(name).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; }, tap = async name => page.mouse.click(...await mid(name));
		await tap("Claude"); await box.waitFor(); await tap("Claude"); assert.equal(await box.isVisible(), false);
		await tap("Claude"); await tap("Codex"); assert.deepEqual(await names(), ["Team", "Own"], "another logo: its accounts, in one tap");
	} else await logo("Codex").click();
	// A login that ends soon says so here; its way out is in Settings, with that account open.
	await box.getByRole("button", { name: "Login ends in 3 days" }).click(); assert.equal(await box.isVisible(), false); await page.locator("#accountsRows").getByRole("button", { name: "Sign in again" }).waitFor();
});

each("Settings: details on tap; Remove asks once and says what stays", async (t, viewport) => {
	const { box } = await open(t, viewport, "settings");
	await account(box, "Work").locator(".acct-line").click();
	const more = await box.locator(".acct-more").innerText(); for (const part of [/5 hours/, /80% left/, /Week/, /91% left/, /Works in\s+Claude Code, Pi/, /Max/, /one@example\.test/, /5 min ago/]) assert.match(more, part);
	await box.getByRole("button", { name: "Remove", exact: true }).click(); assert.deepEqual(fake.asked("remove"), [], "asks first");
	assert.match(await box.locator(".acct-more").innerText(), /login and its folder stay on the Mac/);
	await box.getByRole("button", { name: "Keep" }).click(); await box.getByRole("button", { name: "Remove", exact: true }).click();
	await box.getByRole("button", { name: "Remove from Phi" }).click(); await account(box, "Work").waitFor({ state: "detached" }); assert.deepEqual(fake.asked("remove"), ["one"]);
});

each("Claude: open its page, paste the code, checking, signed in, then the next account", async (t, viewport) => {
	const { page, box } = await open(t, viewport); // The Mac still says "done" from the last sign-in, days ago: that is not this one.
	fake.set("two", { step: "done" }); await signIn(box, "Home"); await box.getByText("Starting on the Mac").waitFor(); assert.deepEqual(fake.asked("start"), ["two"]);
	await move(page, "two", { step: "open", url: provider.url, paste: true }); await link(box).waitFor({ timeout: 8000 });
	assert.match(await box.innerText(), /two@example\.test/, "says which email"); assert.doesNotMatch(await box.innerText(), /authorize/, "never the raw address"); assert.equal(await box.getByRole("textbox").count(), 0, "one step at a time");
	// iPadOS opens a tab only as the direct result of a tap: the page opens it inside the click itself.
	await page.evaluate(() => { const real = window.newTab; window.newTab = (...a) => { window.__inClick = window.event?.type === "click"; return real(...a); }; });
	await visit(page, box); assert.equal(await page.evaluate(() => window.__inClick), true);
	const code = "made-up-code#1"; await box.getByRole("textbox").fill(code);
	// Away and back: the reads go on, the half-typed code and the field stay as they are.
	await page.evaluate(() => { window.__field = document.querySelector("#accountsPanel input"); }); const reads = fake.asked("read").length;
	await page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("pageshow")); }); await asked("read", reads + 2);
	assert.equal(await page.evaluate(() => window.__field.isConnected && window.__field.value), code);
	await box.getByRole("button", { name: "Continue" }).click(); await box.getByText("Checking the sign-in").waitFor(); assert.deepEqual(fake.asked("input"), [code]);
	// A code that is not whole comes back as "open" with a word about it, above the field, and he pastes again.
	await move(page, "two", { step: "open", url: provider.url, paste: true, error: "That code is not whole" }); await box.getByText("That code is not whole").waitFor({ timeout: 8000 }); assert.equal(await box.getByRole("textbox").inputValue(), "");
	// The words around the field change while he is in it: it stays the same field, with its focus (a new one loses a paste in progress and closes the iPad's keyboard).
	const inField = async when => assert.deepEqual(await page.evaluate(() => [window.__field.isConnected, document.activeElement === window.__field, window.__field.value]), [true, true, "ma"], when);
	await box.getByRole("textbox").fill("ma"); await page.evaluate(() => { window.__field = document.querySelector("#accountsPanel input"); });
	await move(page, "two", { step: "open", url: provider.url, paste: true }); await box.getByText("That code is not whole").waitFor({ state: "detached" }); await inField("the error went");
	await page.evaluate(() => { signin.note = "No answer from the Mac. Trying again."; paintAccounts(); }); await box.getByText("No answer from the Mac").waitFor(); await inField("a note came");
	await page.evaluate(() => { signin.note = ""; paintAccounts(); }); await box.getByText("No answer from the Mac").waitFor({ state: "detached" }); assert.equal(await box.locator(".acct-foot, .acct-paste, .acct-paste button").count(), 3, "and nothing is there twice");
	await box.getByRole("textbox").fill(code); await box.getByRole("button", { name: "Continue" }).click(); await box.getByText("Checking the sign-in").waitFor(); assert.deepEqual(fake.asked("input"), [code, code]);
	// A pasted code is never kept: not in this browser's storage, not in the page's own markup.
	assert.equal(await page.evaluate(c => (JSON.stringify({ ...localStorage, ...sessionStorage }) + document.documentElement.outerHTML).includes(c), code), false);
	fake.passed("two"); await page.evaluate(() => window.dispatchEvent(new Event("pageshow"))); await box.getByText("Signed in", { exact: true }).waitFor({ timeout: 8000 });
	await box.getByRole("button", { name: "Next: Team (Codex)" }).click(); await asked("start", 2); assert.deepEqual(fake.asked("start"), ["two", "cx"]);
});

// The way brook has it on the iPad: Phi goes to the background while he is in Safari, and iPadOS may throw its page away.
each("away at Claude's page, back to a page that was thrown away or not: the paste step, its field focused", async (t, viewport) => {
	const { page, box } = await open(t, viewport); await signIn(box, "Home"); await move(page, "two", { step: "open", url: provider.url, paste: true }); await link(box).waitFor({ timeout: 8000 });
	const focused = async p => { await p.locator("#accountsPanel").getByText("Paste the code Claude shows").waitFor({ timeout: 20_000 }); await p.locator("#accountsPanel .acct-head").getByText("Home").waitFor(); assert.equal(await p.evaluate(() => document.activeElement?.id), "acctCode"); };
	await visit(page, box); await focused(page);
	const back = await page.context().newPage(); await page.close(); await back.goto(relay.origin); await focused(back);
	assert.deepEqual(fake.asked("start"), ["two"], "the same sign-in, not a new one");
	await back.keyboard.type("made-up"); await back.keyboard.press("Enter"); await asked("input", 1); assert.deepEqual(fake.asked("input"), ["made-up"]);
});

each("Codex: the code with Copy, then its page; a reload brings the form back", async (t, viewport) => {
	const { page, box } = await open(t, viewport, "codex"); await signIn(box, "Team"); await move(page, "cx", { step: "open", url: provider.url, code: "ABCD-12345" }); await link(box, "Codex").waitFor({ timeout: 8000 });
	assert.equal(await box.locator(".acct-code").innerText(), "ABCD-12345"); assert.equal(await box.getByRole("textbox").count(), 0, "nothing to paste");
	await box.getByRole("button", { name: "Doesn't work?" }).click(); await box.getByRole("button", { name: "Start again" }).waitFor(); await tappable(box, viewport);
	if (kind === "chromium") { await page.context().grantPermissions(["clipboard-read", "clipboard-write"]); await box.getByRole("button", { name: "Copy", exact: true }).click(); await box.getByRole("button", { name: "Copied" }).waitFor(); assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "ABCD-12345"); }
	await visit(page, box, "Codex"); await page.reload(); await box.locator(".acct-code").waitFor({ timeout: 20_000 }); assert.deepEqual(fake.asked("start"), ["cx"], "the same sign-in, not a new one");
	// Cancel ends it on the Mac and comes back to the list; after that a reload brings nothing back.
	await box.getByRole("button", { name: "Cancel" }).click(); await account(box, "Team").waitFor(); await asked("cancel", 1);
	await page.reload(); await ready(page); assert.equal(await box.count(), 0);
});

each("a wrong email says which was used and which is needed; a failure says why; both offer Try again", async (t, viewport) => {
	const { page, box } = await open(t, viewport); await signIn(box, "Home"); await move(page, "two", { step: "wrongEmail", signedInAs: "other@example.test" });
	await box.getByText("You signed in as other@example.test. This account needs two@example.test.").waitFor({ timeout: 8000 });
	await move(page, "two", { step: "failed", error: "The code ran out" }); await box.getByRole("button", { name: "Try again" }).click(); await asked("start", 2);
	await move(page, "two", { step: "failed", error: "The code ran out" }); await box.getByText("The code ran out").waitFor({ timeout: 8000 });
	fake.startError = "The Mac is busy"; await box.getByRole("button", { name: "Try again" }).click(); await box.getByText("The Mac is busy").waitFor();
	await box.getByRole("button", { name: "Back to accounts" }).click(); await account(box, "Home").waitFor();
});

// brook 2026-12-27 ("i mean fully ... improved", "design and implement it"): step 2, the way in. A quiet line at the bottom of the
// sidebar, a notice that opens the panel, and Add account, which goes straight on into the sign-in.
each("the line at the bottom of the sidebar: a provider each, amber when one needs him", async (t, viewport) => {
	const { page, box } = await open(t, viewport); await page.keyboard.press("Escape"); await page.evaluate(() => { localStorage.phiPasskeyNo = "1"; document.getElementById("pkOffer")?.remove(); if (innerWidth < 760) setDrawer(true); });
	const line = page.locator("#acctLine"), words = () => line.locator(".acct-p").evaluateAll(all => all.map(p => [p.innerText.replace(/\s+/g, " ").trim(), p.matches(".acct-amber,:has(.acct-dot)")]));
	const draw = rows => { fake.rows = rows; return page.evaluate(() => loadAccounts(true)); };
	await line.waitFor(); await page.waitForTimeout(400); assert.deepEqual((await words()).map(w => w[1]), [true, true], "Google has no reading: nothing to say"); assert.match((await words())[0][0], /80%/); assert.match((await words())[1][0], /12%/);
	const spoken = () => line.locator(".acct-p").evaluateAll(all => all.map(p => p.getAttribute("aria-label")));
	assert.deepEqual(await spoken(), ["Claude accounts: 80% left, one account is signed out", "Codex accounts: 12% left, one account is signed out, one login ends in 3 days"]);
	const at = await line.boundingBox(), side = await page.locator("aside.list").boundingBox(); assert.ok(at.height >= (viewport.width < 1900 ? 44 : 28) && at.height <= 46, `${at.height}px`); assert.ok(side.y + side.height - at.y - at.height < 40, "at the bottom");
	const reach = () => line.locator(".acct-p").evaluateAll(all => all.map(b => { const r = b.getBoundingClientRect(); return r.width >= 44 && [1, 22, 43].every(y => [4, r.width / 2, r.width - 4].every(x => b.contains(document.elementFromPoint(r.x + x, r.y + r.height / 2 - 22 + y)))); }));
	if (viewport.width < 1900) assert.deepEqual(await reach(), [true, true], "each logo takes a tap over 44 x 44");
	// brook's own case: three providers in a 240 px sidebar, a dot on each, 100%: one line, whole. The dot has words, on hover too.
	const soon = { endsAt: Date.now() + 70 * 3_600_000, endsSoon: true }, full = { left: 100, text: "100% left" };
	await draw([row("one", "Work", "claude", full), row("two", "Home", "claude", out), row("three", "Spare", "claude", out), row("cx", "Team", "codex", full), row("cy", "Own", "codex", out), row("g", "Google", "google", { ...full, ...soon })]); await page.waitForTimeout(50);
	assert.deepEqual((await words()).map(w => [w[0].match(/\d+%/)[0], w[1]]), [["100%", true], ["100%", true], ["100%", true]]);
	const oneLine = async () => assert.ok(await line.evaluate(b => b.scrollWidth <= b.clientWidth && new Set([...b.children].map(p => p.offsetTop)).size === 1 && [...b.children].every(p => p.getBoundingClientRect().right <= b.getBoundingClientRect().right)), "one line, nothing cut off");
	await oneLine(); assert.deepEqual(await line.locator(".acct-p").evaluateAll(all => all.map(p => p.title)), ["Claude: two accounts are signed out", "Codex: one account is signed out", "Google: one login ends in 3 days"]);
	assert.deepEqual(await spoken(), ["Claude accounts: 100% left, two accounts are signed out", "Codex accounts: 100% left, one account is signed out", "Google accounts: 100% left, one login ends in 3 days"]);
	// And in the Mac app's sidebar, 187 px (--otty-side-w): every size is one row, whole. Used up is "0%", all signed out is "out".
	const claude = more => [row("one", "Work", "claude", more), row("two", "Home", "claude", out)], codexOut = row("cx", "Team", "codex", out), google = left => row("g", "Google", "google", { left, text: `${left}% left` }), used = { status: "used", text: "Used up", left: 0, backAt: Date.now() + 5 * 3_600_000 };
	const cases = [[[...claude(full), row("cx", "Team", "codex", full), row("cy", "Own", "codex", out), row("g", "Google", "google", { ...full, ...soon })], ["100%", "100%", "100%"]], [[...claude({ left: 33, text: "33% left" }), codexOut, google(65)], ["33%", "out", "65%"]], [[...claude(used), codexOut, google(65)], ["0%", "out", "65%"]]];
	const short = () => line.locator(".acct-s").allInnerTexts();
	for (const w of viewport.width < 760 ? ["phone"] : ["app", "187px", "240px", "420px"]) {
		await page.evaluate(v => { document.documentElement.classList.toggle("is-mac-app", v === "app"); if (/px/.test(v)) document.documentElement.style.setProperty("--side-w", v); }, w);
		if (w === "app") assert.equal((await page.locator("aside.list").boundingBox()).width, 187);
		for (const [rows, say] of cases) { await draw(rows); await page.waitForTimeout(300); await oneLine(); if (w !== "app" && viewport.width < 1900) assert.deepEqual(await reach(), rows.length ? [true, true, true] : [], w); if (w === "app" || w === "187px") assert.deepEqual(await short(), say); }
	}
	await page.evaluate(() => document.documentElement.style.removeProperty("--side-w"));
	await draw([row("one", "Work", "claude", out), row("cx", "Team", "codex", out)]); assert.deepEqual(await words(), [["Claude: Sign in", true], ["Codex: Sign in", true]].map(w => [viewport.width < 760 ? w[0] : w[0].split(": ")[1], w[1]]));
	await draw([row("one", "Work", "claude")]); await line.getByRole("button").click(); await account(box, "Work").waitFor();
});

each("a tapped notice opens Settings at the accounts (it names no provider), in an open page and in a new one", async (t, viewport) => {
	const { page, box } = await open(t, viewport); await page.keyboard.press("Escape"); assert.equal(await box.isVisible(), false);
	// What the service worker sends for a notice with view "accounts" (remote-sw.ts; pi-x's account-notices.ts sends it).
	await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { phiOpenView: "accounts" } }))); await account(page.locator("#accountsRows"), "Home").waitFor(); assert.equal(await box.isVisible(), false);
	const cold = await page.context().newPage(); await cold.goto(`${relay.origin}/?view=accounts`); await account(cold.locator("#accountsRows"), "Home").waitFor({ timeout: 20_000 });
});

each("Settings: Add account: provider, name, then its sign-in; a taken name says so and stays", async (t, viewport) => {
	const { page, box } = await open(t, viewport, "settings"); await box.getByRole("button", { name: "Add account" }).click(); await tappable(box, viewport);
	const name = box.getByLabel("A name for it, such as Work"); assert.equal(await page.evaluate(() => document.activeElement?.id), "acctName");
	await name.fill("Team"); await box.getByRole("button", { name: "Codex" }).click(); assert.equal(await name.inputValue(), "Team", "the name stays when he picks");
	await box.getByRole("button", { name: "Back to accounts" }).click(); await box.getByRole("button", { name: "Add account" }).click(); assert.equal(await name.inputValue(), "");
	await box.getByRole("button", { name: "Codex" }).click(); await name.fill("Team"); await box.getByRole("button", { name: "Continue to sign in" }).click(); await box.getByText("There is already an account named Team").waitFor(); assert.equal(await name.inputValue(), "Team"); assert.deepEqual(fake.asked("start"), []);
	await name.fill("Second"); await name.press("Enter"); await asked("start", 1); assert.deepEqual([fake.asked("add"), fake.asked("start")], [["codex Team", "codex Second"], ["new"]]);
	await box.locator(".acct-head").getByText("Second").waitFor(); await box.getByRole("button", { name: "Cancel" }).click(); await account(box, "Second").waitFor();
	// He stopped the sign-in: the account stays, signed out, and he can take it off again.
	assert.equal(await account(box, "Second").locator(".acct-state").innerText(), "Signed out"); await account(box, "Second").locator(".acct-line").click(); await box.getByRole("button", { name: "Remove", exact: true }).click(); await box.getByRole("button", { name: "Remove from Phi" }).click(); await account(box, "Second").waitFor({ state: "detached" }); assert.deepEqual(fake.asked("remove"), ["new"]);
});
