// @area ui-phone @speed commit
// @passes-on-base removes tests only (the subagent notice card is gone; tests/remote/hub/flow-tool-cards.test.mjs covers the block)
import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";
import { remoteMessages } from "../../../plugins/remote/session/remote-state.ts";
import { screenRows, todoPart } from "../../../plugins/core/screen-state.ts";

const script = remoteAppHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
const pick = prefix => script.split("\n").find(line => line.startsWith(prefix)) ?? assert.fail(`missing ${prefix}`);
const load = (names, globals = {}) => runInNewContext([pick("const esc="), ...names.map(pick), `({${names.map(n => n.replace(/^(function |const |let )/, "").replace(/[=(].*$/, "")).join(",")}})`].join("\n"), globals);

// brook 12-04: an unknown custom type is Pi's default block ("[type]" then its text), not a background card.
test("user messages and unknown custom messages that look like notices are no background card", () => {
  const text = "Background task completed: **scout**\n\nplease read this";
  const [user, other] = remoteMessages([{ role: "user", content: text }, { role: "custom", customType: "something-else", display: true, content: text }]);
  assert.equal(user.background, undefined);
  assert.equal(other.background, undefined);
  assert.match(other.block.full, /please read this/);
});

test("background job cards are collapsed by default and show job, status and command", () => {
  const app = load(["function background("]);
  const html = app.background({ id: "1", state: "failed", command: "npm test", output: "", truncated: false }, "m2");
  assert.match(html, /^<details class="background[^"]*"(?![^>]*\sopen)/);
  assert.match(html, /<b>Job 1<\/b>.*failed.*npm test/);
});

test("session rows keep a stable order while activity and busy state change", () => {
  const app = load(["let sessionOrder", "function orderedSessions("], { localStorage: {} });
  const ids = list => JSON.parse(JSON.stringify(app.orderedSessions(list))).map(s => s.id);
  assert.deepEqual(ids([{ id: "a" }, { id: "b" }, { id: "c" }]), ["a", "b", "c"]);
  // The hub re-sorts by latest activity on every streaming update; the sidebar must not follow.
  assert.deepEqual(ids([{ id: "c", busy: true }, { id: "a" }, { id: "b", waiting: 1 }]), ["a", "b", "c"]);
  assert.deepEqual(ids([{ id: "d" }, { id: "b" }, { id: "c" }]), ["d", "b", "c"], "a new session appears on top; closed ones drop out");
});

test("session order survives shuffled polls, transient disappearance and reload", () => {
  const localStorage = {};
  const boot = () => load(["let sessionOrder", "function orderedSessions("], { localStorage });
  const ids = (app, list) => JSON.parse(JSON.stringify(app.orderedSessions(list.map(id => ({ id }))))).map(s => s.id);
  let app = boot();
  assert.deepEqual(ids(app, ["a", "b", "c", "d"]), ["a", "b", "c", "d"]);
  assert.deepEqual(ids(app, ["d", "b", "a", "c"]), ["a", "b", "c", "d"], "shuffled snapshot");
  assert.deepEqual(ids(app, ["c", "a", "d"]), ["a", "c", "d"], "b briefly missing");
  assert.deepEqual(ids(app, ["b", "d", "c", "a"]), ["a", "b", "c", "d"], "b returns to its old slot, not the top");
  assert.deepEqual(ids(app, ["c", "e", "a", "b", "d"]), ["e", "a", "b", "c", "d"], "only a never-seen session goes on top");
  app = boot();
  assert.deepEqual(ids(app, ["d", "c", "b", "a", "e"]), ["e", "a", "b", "c", "d"], "reload keeps order");
  localStorage.phiRemoteOrder = "garbage";
  assert.deepEqual(ids(boot(), ["b", "a"]), ["b", "a"]);
});

test("todo bar reflects done, active and pending items and keeps the full list expandable", () => {
  const els = {};
  const $ = id => (els[id] ||= { hidden: false, textContent: "", innerHTML: "", style: { setProperty(k, v) { this[k] = v; } } });
  // Input is the core-built screen model (one screen state, brook 11-09).
  const current = { screen: screenRows({ todo: todoPart([{ id: "1", text: "Read", status: "done" }, { id: "2", text: "Fix", status: "active" }, { id: "3", text: "Ship", status: "pending" }]) }) };
  const app = load(["const scr=", "function renderTodos("], { $, current });
  app.renderTodos();
  assert.equal(els.todoBar.hidden, false);
  assert.equal(els.todoCount.textContent, "1/3");
  assert.equal(els.todoNow.textContent, "Fix");
  assert.equal(els.todoList.innerHTML, '<li class="done"><span class="td-n">1</span><span>Read</span></li><li class="active"><span class="td-n">2</span><span>Fix</span></li><li class="pending"><span class="td-n">3</span><span>Ship</span></li>');
});

test("/skill:name shows a Skill row plus what was typed, not the whole SKILL.md as a user bubble", () => {
  const text = '<skill name="remote" location="/s/remote/SKILL.md">\nReferences are relative to /s/remote.\n\n# Remote\n\nKeep the Mac for editing.\n\nlong body\n</skill>\n\ncheck dgx';
  const [row, user] = remoteMessages([{ role: "user", content: text, timestamp: 1 }]);
  assert.equal(row.role, "system");
  assert.match(row.html, /class="skill-row".*<b>remote<\/b><small>Keep the Mac for editing\.<\/small>/);
  assert.equal(user.role, "user");
  assert.equal(user.text, "check dgx");
});

// c2be895 (brook 11-09 "sidebar cannot show they are working"): the page's thinkingLine is core/live-line.ts liveLine,
// embedded as source, so session list rows show the same text; the rule is checked on that one function.
// brook 12-03: "the working spinner line keeps Pi's original style": Pi's text only, never a wait.
test("the one Thinking line: Thinking... for the whole turn, never a wait, none while asking", async () => {
  const { liveLine: thinkingLine } = await import("../../../plugins/core/live-line.ts");
  /* one screen state step 2 (11-10): the page draws the screen model's working part (core workingPart = liveLine) as given */
  assert.match(script, /function thinkingLine\(c\)\{const w=[^}]*r\.kind==='working'/);
  const wait = [{ kind: "status", status: { text: "Waiting for news-running", kind: "wait" } }];
  assert.equal(thinkingLine({ busy: true, screen: wait }, "Waiting for news-running"), "Thinking...", "a wait never replaces Pi's text");
  assert.equal(thinkingLine({ busy: false, screen: wait }), "", "idle: nothing, the wait is in the strip");
  assert.equal(thinkingLine({ busy: true, streaming: "Hi" }), "Thinking...", "like the Mac loader: it runs the whole turn, streaming too");
  assert.equal(thinkingLine({ busy: true, question: { id: "q" } }), "");
  assert.equal(thinkingLine(undefined), "");
});
