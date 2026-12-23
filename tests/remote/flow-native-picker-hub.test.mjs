// @area ui-phone @speed pr
// @passes-on-base the phone already followed the cap by a timed recount; now by the cache key (tests/core/flow-usage-window.test.mjs)
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import registerRemote from "../../plugins/remote/index.ts";
import { piSession, say } from "../helpers/pi-session.mjs";
import { sessionHub } from "../helpers/session-hub.mjs";
import { flat } from "../helpers/session-read.mjs";

test("an idle hub snapshot follows native scope and physical Auto limits without moving the leaf", async t => {
  const dir = await mkdtemp(join(tmpdir(), "phi-picker-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const tokenPath = join(dir, "token"), { port } = await sessionHub(t, tokenPath);
  let registry;
  const auto = pi => { pi.on("session_start", (_event, ctx) => { registry = ctx.modelRegistry; }); pi.registerVirtualModel({ provider: "phi-auto", id: "auto", name: "Auto", contextWindow: 200000, thinkingLevels: ["off"],
    route: (_request, ctx) => ({ model: ctx.modelRegistry.getAvailable().find(m => m.provider !== "phi-auto"), thinkingLevel: "off" }) }); };
  const { session } = await piSession(t, () => say("ok"), { tools: [], extensions: [auto, pi => registerRemote(pi, { port, tokenPath, transports: [] })] });
  const physical = session.model;
  await session.setModel(registry.find("phi-auto", "auto"));
  // Cap the model that answers in the catalog, where the context cap does it; the real getContextUsage projects against it.
  let cap = 100000;
  const models = registry.runtime.models, original = models.getModel;
  models.getModel = (...a) => { const m = original.apply(models, a); return m && m.provider === physical.provider && m.id === physical.id ? { ...m, contextWindow: cap } : m; };
  await session.prompt("hi");
  session.setScopedModels([{ model: physical }]);
  await session.prompt("/rc");
  const leaf = session.sessionManager.getLeafId(), selected = session.model;
  const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}` };
  const url = `http://127.0.0.1:${port}/api/sessions/${session.sessionManager.getSessionId()}?after=0&all=1`;
  const get = async () => (await fetch(url, { headers })).json().then(flat);
  const first = await get();
  assert.deepEqual(first.scopedModels?.map(m => m.id), [`${physical.provider}/${physical.id}`]);
  assert.equal(first.context?.window, cap);
  session.setScopedModels([]);
  cap = 123000;
  let next;
  const deadline = Date.now() + 18000;
  while (Date.now() < deadline) {
    next = await get();
    if (next.context?.window === cap && next.scopedModels?.length === 0) break;
    await delay(100);
  }
  assert.equal(next.context?.window, cap);
  assert.deepEqual(next.scopedModels, []);
  assert.deepEqual(next.models, first.models);
  assert.equal(session.sessionManager.getLeafId(), leaf);
  assert.equal(session.model, selected);
});
