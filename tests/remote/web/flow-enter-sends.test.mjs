// @area ui-phone @speed pr
// brook 2026-12-08: "Enter sends consistently. Today returnSends() guesses a hardware keyboard from 'a key typed in the
// last 30 s', so after a pause or a paste, Enter makes a newline and only Cmd+Enter sends. New rule, with no timer: a
// hardware keyboard means Enter sends and Shift+Enter makes a newline. On-screen keyboard: Return makes a newline, and
// the send button sends. Cmd+Enter always sends." One case per layout: iPhone 402, iPad 1180, monitor 1920.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import playwright from "playwright";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";

// PHI_ENTER_ENGINE: flow-enter-sends-webkit.test.mjs runs this file in Safari's engine.
const ENGINE = process.env.PHI_ENTER_ENGINE || "chromium";
async function open(t, viewport, touch) {
  const server = await new Promise(r => { const s = createServer((q, res) => { res.setHeader("content-type", "text/html"); res.end(q.url === "/" ? remoteAppHtml : ""); }); s.listen(0, "127.0.0.1", () => r(s)); });
  t.after(() => server.close());
  const browser = await playwright[ENGINE].launch({ headless: true, ...(ENGINE === "chromium" && process.env.PHI_TEST_BROWSER_PATH ? { executablePath: process.env.PHI_TEST_BROWSER_PATH } : {}) });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch });
  await page.clock.install();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate(() => {
    document.getElementById("login").hidden = true;
    window.submits = 0; document.getElementById("form").addEventListener("submit", e => { e.preventDefault(); window.submits++; });
    window.fakeKeyboard = 0; Object.defineProperty(window.visualViewport, "height", { get: () => innerHeight - window.fakeKeyboard });
  });
  return { page, input: page.getByPlaceholder("Message Pi") };
}

test("iPad 1180 with a hardware keyboard: Enter sends after 60 s idle and after a paste; Shift+Enter breaks a line", async t => {
  const { page, input } = await open(t, { width: 1180, height: 820 }, true);
  await input.pressSequentially("hi");
  await page.clock.fastForward(60_000);
  await input.press("Enter");
  assert.equal(await page.evaluate(() => submits), 1, "Enter sends after a minute idle");
  await input.fill("pasted text");
  await page.clock.fastForward(120_000);
  await input.press("Enter");
  assert.equal(await page.evaluate(() => submits), 2, "Enter sends after a paste");
  await input.fill("one"); await input.press("Shift+Enter");
  assert.equal(await input.inputValue(), "one\n");
});

test("iPhone 402 on-screen keyboard: Return is a newline, ⌘Return sends", async t => {
  const { page, input } = await open(t, { width: 402, height: 874 }, true);
  await page.evaluate(() => { window.fakeKeyboard = 336; });
  await input.pressSequentially("draft");
  await input.press("Enter");
  assert.equal(await input.inputValue(), "draft\n");
  assert.equal(await page.evaluate(() => submits), 0);
  await input.press("Meta+Enter");
  assert.equal(await page.evaluate(() => submits), 1);
});

test("monitor 1920 (fine pointer): Enter sends without typing first", async t => {
  const { page, input } = await open(t, { width: 1920, height: 1080 }, false);
  await input.fill("pasted");
  await input.press("Enter");
  assert.equal(await page.evaluate(() => submits), 1);
});

// brook 2026-12-28 (via tools): on the iPad with an external keyboard Enter did not send while ⌘Enter did. "Same behavior as Mac: Enter
// sends once, Shift+Enter newline ... Preserve IME candidate confirmation (Chinese), menus, soft keyboard safety. Test first key after
// paste/reload, viewport changes, IME." Under a Chinese input method iPadOS reports keyCode 229 for every key, Enter too; then only the
// line break (beforeinput) tells, so key() sends what iPadOS sends: the keydown and, unless it was taken, the line break.
const IPAD = { width: 1180, height: 820 };
const key = (page, name, o = {}) => page.evaluate(([name, o]) => {
  const el = document.getElementById("input");
  const down = el.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...o }));
  if (name === "Enter" && down && !o.candidate && el.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertLineBreak", bubbles: true, cancelable: true }))) el.setRangeText("\n", el.selectionStart, el.selectionEnd, "end");
  if (!o.lostUp) el.dispatchEvent(new KeyboardEvent("keyup", { key: name, bubbles: true, ...o }));
}, [name, o]);
const sent = page => page.evaluate(() => submits);

test("iPad: Enter as the very first key (a paste by touch, a draft back after a reload) sends once", async t => {
  const { page, input } = await open(t, IPAD, true);
  await input.fill("pasted"); await input.press("Enter");
  assert.equal(await sent(page), 1); assert.equal(await input.inputValue(), "pasted");
});

test("iPad, Chinese input method (keyCode 229): Enter sends once, first key or after typing; Shift+Enter breaks a line", async t => {
  for (const typed of [[], ["n", "i"]]) {
    const { page, input } = await open(t, IPAD, true);
    await input.fill("你好"); for (const k of typed) await key(page, k, { keyCode: 229 });
    await key(page, "Enter", { keyCode: 229, shiftKey: true });
    assert.equal(await sent(page), 0); assert.equal(await input.inputValue(), "你好\n");
    await key(page, "Enter", { keyCode: 229 });
    assert.equal(await sent(page), 1, `after ${typed.length} keys`); assert.equal(await input.inputValue(), "你好\n", "no line break is added");
  }
});

test("iPad: Enter that takes a pinyin candidate never sends, also when Safari ends the composition before the key; the next one sends", async t => {
  const { page, input } = await open(t, IPAD, true);
  const compose = async type => { await page.evaluate(type => { document.getElementById("input").dispatchEvent(new CompositionEvent(type, { bubbles: true })); }, type); await page.waitForFunction(on => composing === on, type === "compositionstart"); };
  await input.fill("你好");
  await compose("compositionstart"); await key(page, "Enter", { keyCode: 229, isComposing: true, candidate: true }); await compose("compositionend");
  await compose("compositionstart"); await compose("compositionend"); await key(page, "Enter", { keyCode: 229, candidate: true });
  assert.equal(await sent(page), 0);
  await key(page, "Enter", { keyCode: 229 }); assert.equal(await sent(page), 1);
});

test("iPad: a Shift whose key-up never came does not turn Enter into a line break for long: 1.5 s, or until another key", async t => {
  const { page, input } = await open(t, IPAD, true);
  for (const keyCode of [229, 13]) {
    const before = await sent(page);
    await input.fill("hi"); await key(page, "Shift", { keyCode: 229, shiftKey: true, lostUp: true });
    await page.clock.fastForward(1_600); await key(page, "Enter", { keyCode });
    assert.equal(await sent(page), before + 1, `${keyCode}: after the limit`);
    await key(page, "Shift", { keyCode: 229, shiftKey: true, lostUp: true }); await key(page, "i", { keyCode: 229 }); await key(page, "Enter", { keyCode });
    assert.equal(await sent(page), before + 2, `${keyCode}: after another key`); assert.equal(await input.inputValue(), "hi");
  }
});

test("the on-screen keyboard comes and goes: Return breaks a line while it is up, also on a scrolled page, and sends when it is gone", async t => {
  for (const viewport of [{ width: 402, height: 874 }, IPAD]) {
    const { page, input } = await open(t, viewport, true);
    await page.evaluate(() => { window.panned = 0; Object.defineProperty(visualViewport, "offsetTop", { get: () => window.panned }); });
    const at = (keyboard, panned = 0) => page.evaluate(([k, p]) => { window.fakeKeyboard = k; window.panned = p; visualViewport.dispatchEvent(new Event("resize")); }, [keyboard, panned]);
    await input.fill("a"); await at(336); await input.press("Enter"); await at(336, 250); await input.press("Enter"); await key(page, "Enter", { keyCode: 229 });
    assert.equal(await sent(page), 0); assert.equal(await input.inputValue(), "a\n\n\n");
    await at(60); await input.press("Enter"); assert.equal(await sent(page), 1, "iPadOS's shortcut bar is not a keyboard");
    await at(336); await input.press("Enter"); assert.equal(await sent(page), 1); await at(0); await input.press("Enter"); assert.equal(await sent(page), 2);
  }
});

test("iPad: with the / list open Enter fills in the command and does not send; a pinyin candidate does not pick", async t => {
  const { page, input } = await open(t, IPAD, true);
  await page.evaluate(() => { lastCommands = [{ name: "compact", description: "", source: "builtin" }]; });
  await input.fill("/co"); assert.equal(await page.locator("#mentionList").isVisible(), true);
  await page.evaluate(() => { const el = document.getElementById("input"), c = x => el.dispatchEvent(new CompositionEvent(x, { bubbles: true })); c("compositionstart"); c("compositionend");
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true })); });
  assert.equal(await input.inputValue(), "/co");
  await page.waitForFunction(() => !composing);
  await key(page, "Enter", { keyCode: 229 }); assert.equal(await input.inputValue(), "/compact "); assert.equal(await sent(page), 0);
});

// brook 2026-12-30 (iPad, dictating): a line break sometimes sent the message; "this should be separate". Dictation gives a line break
// with no key pressed. It sent as soon as any hardware key had been used on the page. Now a line break sends only right after its own key.
const say = (page, words) => page.evaluate(words => {
  const el = document.getElementById("input");
  for (const w of words) {
    const how = w === "\n" ? { inputType: "insertLineBreak" } : { inputType: "insertText", data: w };
    if (el.dispatchEvent(new InputEvent("beforeinput", { ...how, bubbles: true, cancelable: true }))) el.setRangeText(w, el.selectionStart, el.selectionEnd, "end");
  }
}, words);

test("a dictated line break never sends, also after a hardware key: one, several, and in the middle of the text", async t => {
  for (const [name, viewport, touch] of [["iPhone", { width: 402, height: 874 }, true], ["iPad", IPAD, true], ["monitor", { width: 1920, height: 1080 }, false]]) {
    const { page, input } = await open(t, viewport, touch);
    await input.pressSequentially("hi"); await say(page, ["\n"]);
    assert.equal(await sent(page), 0, `${name}: one`); assert.equal(await input.inputValue(), "hi\n");
    await say(page, ["one", "\n", "\n", "two", "\n", "three"]);
    assert.equal(await sent(page), 0, `${name}: several`); assert.equal(await input.inputValue(), "hi\none\n\ntwo\nthree");
    await input.press("Enter"); assert.equal(await sent(page), 1, `${name}: Enter still sends`);
    await say(page, ["\n"]); assert.equal(await sent(page), 1, `${name}: a line break after a sent Enter`);
  }
});

test("iPad, Chinese input method: a dictated line break after other keys, or long after a key whose key-up was lost, does not send", async t => {
  const { page, input } = await open(t, IPAD, true);
  await input.fill("你好"); await key(page, "n", { keyCode: 229 }); await say(page, ["\n"]);
  assert.equal(await sent(page), 0, "after a key that came up again");
  await key(page, "Unidentified", { keyCode: 229, lostUp: true }); await page.clock.fastForward(5_000); await say(page, ["\n"]);
  assert.equal(await sent(page), 0, "long after a key"); assert.equal(await input.inputValue(), "你好\n\n");
  await key(page, "Unidentified", { keyCode: 229, lostUp: true }); await say(page, ["\n"]);
  assert.equal(await sent(page), 1, "Enter without a name sends");
});

test("iPad: Shift+Enter never sends when only the key or only the line break carries the Shift", async t => {
  const { page, input } = await open(t, IPAD, true);
  await input.fill("a");
  await key(page, "Enter", { keyCode: 229, shiftKey: true });
  await page.evaluate(() => { const el = document.getElementById("input"), e = new InputEvent("beforeinput", { inputType: "insertLineBreak", bubbles: true, cancelable: true });
    Object.defineProperty(e, "shiftKey", { value: true });
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true }));
    if (el.dispatchEvent(e)) el.setRangeText("\n", el.selectionStart, el.selectionEnd, "end"); });
  assert.equal(await sent(page), 0); assert.equal(await input.inputValue(), "a\n\n");
});

// brook 2026-12-31: "Shift+Enter on his iPad keyboard sometimes sends", about 1 in 20, also in 0.1.2. The page took Enter's own Shift flag
// as the whole truth. So a Shift pressed alone just before Enter counts too, on both ways to send (the key, and the line break of a
// Chinese input method): while it is down up to 1.5 s, and 200 ms after it came up.
const up = (page, name) => page.evaluate(name => { document.getElementById("input").dispatchEvent(new KeyboardEvent("keyup", { key: name, bubbles: true })); }, name);
test("iPad: Shift+Enter breaks a line when Enter comes without its Shift flag; Enter alone sends", async t => {
  const { page, input } = await open(t, IPAD, true);
  const shift = () => key(page, "Shift", { shiftKey: true, lostUp: true });
  let sends = 0;
  for (const keyCode of [13, 229]) {
    const enter = (o = {}) => key(page, "Enter", { keyCode, ...o }), is = async (value, more, why) => { sends += more; assert.equal(await sent(page), sends, `${keyCode}: ${why}`); assert.equal(await input.inputValue(), value, `${keyCode}: ${why}`); };
    await input.fill("a"); await shift(); await enter(); await is("a\n", 0, "Shift is down");
    await up(page, "Shift"); await page.clock.fastForward(300); await enter(); await is("a\n", 1, "Shift came up a while ago");
    await input.fill("b"); await shift(); await page.clock.fastForward(1_000); await enter(); await is("b\n", 0, "held for a second");
    await up(page, "Shift"); await page.clock.fastForward(300);
    await input.fill("bb"); await shift(); await page.clock.fastForward(1_000); await enter({ shiftKey: true }); await page.clock.fastForward(1_000); await enter(); await is("bb\n\n", 0, "Shift still down after a first new line");
    await up(page, "Shift"); await page.clock.fastForward(300);
    await input.fill("c"); await shift(); await up(page, "Shift"); await enter(); await is("c\n", 0, "Shift came up just before Enter");
    await page.clock.fastForward(300); await enter(); await is("c\n", 1, "a bare Shift tap (the Chinese/English switch), then Enter");
    await input.fill("d?"); await shift(); await key(page, "?", { shiftKey: true }); await up(page, "Shift"); await enter(); await is("d?", 1, "Enter right after ?");
    await shift(); await key(page, "Enter", { keyCode, metaKey: true }); await is("d?", 1, "Cmd+Enter"); await up(page, "Shift"); await page.clock.fastForward(300);
  }
});

test("iPad: Shift that comes up between Enter and its line break does not make it send", async t => {
  const { page, input } = await open(t, IPAD, true);
  await input.fill("a"); await key(page, "Shift", { shiftKey: true, lostUp: true });
  await page.evaluate(() => { document.getElementById("input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, shiftKey: true, bubbles: true, cancelable: true })); });
  await up(page, "Shift"); await say(page, ["\n"]);
  assert.equal(await sent(page), 0); assert.equal(await input.inputValue(), "a\n");
});

test("iPad: a Shift that switches to English while pinyin is being composed does not hold back the next Enter", async t => {
  const { page, input } = await open(t, IPAD, true);
  await input.fill("nihao");
  await page.evaluate(() => { const el = document.getElementById("input"); el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })); });
  await key(page, "Shift", { keyCode: 229, shiftKey: true, isComposing: true });
  await page.evaluate(() => { document.getElementById("input").dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })); });
  await page.waitForFunction(() => !composing);
  await key(page, "Enter", { keyCode: 229 }); assert.equal(await sent(page), 1); assert.equal(await input.inputValue(), "nihao");
});
