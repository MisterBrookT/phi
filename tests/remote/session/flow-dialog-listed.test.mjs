// @area ui-phone @speed pr
// brook 2026-12-26 (Phi next): a dialog only the terminal can answer must not look like an idle session on the page.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import registerRemote from "../../../plugins/remote/index.ts";
import { piSession, say } from "../../helpers/pi-session.mjs";
import { sessionHub } from "../../helpers/session-hub.mjs";

test("a dialog an extension opens in Pi is on the session list until it closes; our own question is not one", async (t) => {
  const { QUESTION_OPEN, QUESTION_CLOSE } = await import("../../../plugins/core/question-events.ts");
  const dir = await mkdtemp(join(tmpdir(), "phi-remote-d-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const tokenPath = join(dir, "token"), { port } = await sessionHub(t, tokenPath);
  let answer, bus;
  const h = await piSession(t, () => say("ok"), { tools: [], extensions: [pi => { bus = pi.events; pi.registerCommand("allow", { description: "x", handler: async (_a, ctx) => { void ctx.ui.select("Allow  Accessibility?", ["Yes"]); } }); }, pi => registerRemote(pi, { port, tokenPath, transports: [] })] });
  await h.session.bindExtensions({ mode: "rpc", uiContext: { ...h.session.extensionRunner.uiContext, select: () => new Promise(ok => { answer = ok; }) } });
  await h.session.prompt("/rc");
  const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}` };
  const row = async () => (await (await fetch(`http://127.0.0.1:${port}/api/sessions`, { headers })).json())[0];
  const until = async (f, what) => { for (let i = 0; i < 100; i++) { const r = await row(); if (r && f(r)) return; await new Promise(r => setTimeout(r, 50)); } assert.fail(what); };
  await until(r => r.dialog === undefined, "registered, nothing open");
  await h.session.prompt("/allow");
  await until(r => r.dialog === "Allow Accessibility?", "the open dialog");
  bus.emit(QUESTION_OPEN, { id: "q", question: "Which?", options: [{ label: "A" }] });
  await until(r => r.asks === "Which?" && r.dialog === undefined, "a question with a card counts as the question");
  bus.emit(QUESTION_CLOSE, { id: "q" });
  await until(r => r.dialog !== undefined, "the dialog is still open");
  answer("Yes");
  await until(r => r.dialog === undefined, "closed");
});
