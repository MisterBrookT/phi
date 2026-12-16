// @area ui-phone @speed pr
// @passes-on-base stale test after #110 (Model and Voice moved into the + menu); updated to the shipped menu
import test from "node:test";
import { sessionHub } from "../../helpers/session-hub.mjs";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { relayAllowed } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";
import registerRemote from "../../../plugins/remote/index.ts";
import { say } from "../../helpers/pi-session.mjs";
import { flat } from "../../helpers/session-read.mjs";

const token = "composer-token-1234567890abcdef";

// brook, 2026-11-22: "+ opens ONE popup with exactly four simple options: Photos, Videos, Files, Take photo. No secondary popup."
// brook, 2026-11-22: "rename 'Take photo' to 'Record'. It opens the camera directly to take a photo or a video." A photo joins
// the photo attachments; a video goes up through the chunked video upload.
// Each option has its own hidden input, so iOS goes straight to the right picker instead of showing its own chooser.
// brook 2026-12-04 (#110): no ✦ model button; Model (and Voice, when on) sit at the end of the + menu.
test("+ holds Photos, Videos, Files, Record, each with its own input, then Model and Voice; the model sheet holds model, thinking and session actions", () => {
  const plus = remoteAppHtml.match(/<div class="actions" id="actions"[\s\S]*?<\/div>/)[0];
  assert.deepEqual([...plus.matchAll(/data-action="(\w+)"/g)].map(m => m[1]), ["photos", "videos", "files", "camera", "model", "voice"]);
  assert.deepEqual([...plus.matchAll(/<b>([^<]+)<\/b>/g)].map(m => m[1]), ["Photos", "Videos", "Files", "Record", "Model", "Voice"]);
  const input = id => remoteAppHtml.match(new RegExp(`<input type="file" id="${id}"[^>]*>`))[0];
  assert.match(input("file"), /accept="image\/\*"/); assert.match(input("file"), / multiple/); assert.doesNotMatch(input("file"), /capture/);
  assert.match(input("videoFile"), /accept="video\/\*"/); assert.doesNotMatch(input("videoFile"), /capture/);
  assert.doesNotMatch(input("anyFile"), /accept=|capture/);
  assert.match(input("cameraFile"), /accept="image\/\*,video\/\*"/); assert.match(input("cameraFile"), /capture="environment"/);
  const js = remoteAppHtml.match(/\$\('cameraFile'\)\.onchange=[^;]*;[^\n]*/)[0];
  assert.match(js, /video\//); assert.match(js, /sendLarge\(/); assert.match(js, /\$\('file'\)\.onchange/);
  const sheet = remoteAppHtml.match(/id="modelSheet"[\s\S]*?<\/div><\/div>/)[0];
  for (const a of ["rewind", "reload", "new", "compact"]) assert.match(sheet, new RegExp(`data-action="${a}"`));
  assert.match(sheet, /id="modelList"/); assert.match(sheet, /id="levelList"/);
});

test("phone file upload saves under the uploads folder, never overwrites, and is relay-allowed", async t => {
  const dir = await mkdtemp(join(tmpdir(), "phi-upload-")); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const uploads = join(dir, "uploads");
  const hub = await startRemoteHub({ token, port: 0, home: dir, uploadsDir: uploads }); t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  await fetch(`${base}/agent/s1`, { method: "PUT", headers, body: JSON.stringify({ name: "S", cwd: dir, busy: false, messages: [] }) });
  const up = (name, text) => fetch(`${base}/api/sessions/s1/file/upload`, { method: "POST", headers, body: JSON.stringify({ name, data: Buffer.from(text).toString("base64") }) });
  const a = await (await up("notes.txt", "one")).json(), b = await (await up("notes.txt", "two")).json();
  assert.ok(a.path.startsWith(uploads + "/") && a.path.endsWith("notes.txt"));
  assert.notEqual(a.path, b.path, "a second upload with the same name gets its own file");
  assert.equal(await readFile(a.path, "utf8"), "one");
  assert.equal(await readFile(b.path, "utf8"), "two");
  assert.equal((await up("../escape.txt", "x")).status, 400, "names cannot leave the uploads folder");
  assert.equal(relayAllowed("/api/sessions/s1/file/upload", "POST"), true);
});

// brook, 2026-11-22: videos and files go up in chunks so real phone videos work; no more 1.2 MB file cap.
test("chunked upload reassembles byte-exact under the uploads folder, refuses escapes and oversize, and is relay-allowed", async t => {
  const dir = await mkdtemp(join(tmpdir(), "phi-chunk-")); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const uploads = join(dir, "uploads");
  const hub = await startRemoteHub({ token, port: 0, home: dir, uploadsDir: uploads }); t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  await fetch(`${base}/agent/s1`, { method: "PUT", headers, body: JSON.stringify({ name: "S", cwd: dir, busy: false, messages: [] }) });
  const chunk = body => fetch(`${base}/api/sessions/s1/file/chunk`, { method: "POST", headers, body: JSON.stringify(body) });
  const bytes = Buffer.alloc(2_000_000); for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + (i >> 9)) & 255;
  const size = 800_000, parts = Math.ceil(bytes.length / size); let last;
  for (let i = 0; i < parts; i++) {
    const r = await chunk({ upload: "abc12345", index: i, last: i === parts - 1, name: "clip.mov", size: bytes.length, data: bytes.subarray(i * size, (i + 1) * size).toString("base64") });
    assert.equal(r.status, 200, `chunk ${i}`); last = await r.json();
  }
  assert.ok(last.path.startsWith(uploads + "/") && last.path.endsWith("clip.mov"));
  assert.ok((await readFile(last.path)).equals(bytes), "reassembled byte-exact");
  assert.deepEqual((await readdir(uploads)).filter(f => f.includes(".part")), [], "no partial left behind");
  assert.equal((await chunk({ upload: "abc99999", index: 0, last: true, name: "../escape.mov", data: "eA==" })).status, 400);
  assert.equal((await chunk({ upload: "../x", index: 0, last: true, name: "a.mov", data: "eA==" })).status, 400);
  assert.equal((await chunk({ upload: "abc77777", index: 0, last: false, name: "big.mov", size: 300_000_000, data: "eA==" })).status, 413, "oversized refused");
  assert.equal((await chunk({ upload: "abc88888", index: 1, last: true, name: "gap.mov", data: "eA==" })).status, 409, "out-of-order chunk refused");
  assert.equal(relayAllowed("/api/sessions/s1/file/chunk", "POST"), true);
});

test("a real Pi session lists its / commands for the phone, and a typed /name from the phone renames it like on the Mac", async t => {
  const { createAgentSessionRuntime, createAgentSessionServices, createAgentSessionFromServices, ModelRuntime, SessionManager, SettingsManager } = await import("@earendil-works/pi-coding-agent");
  const { InMemoryCredentialStore } = await import("@earendil-works/pi-ai");
  const dir = await mkdtemp(join(tmpdir(), "phi-remote-slash-")); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const tokenPath = join(dir, "token");
  const probe = await sessionHub(t, tokenPath), port = probe.port;
  const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const modelRuntime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, modelsStorePath: join(dir, "models.json"), refreshOnCreate: false });
  await modelRuntime.setRuntimeApiKey("anthropic", "test-only");
  const model = modelRuntime.getModels("anthropic")[0];
  const sessionManager = SessionManager.inMemory(dir);
  // Seed two finished turns directly in the session tree; no model call is needed to rewind.
  sessionManager.appendMessage({ role: "user", content: [{ type: "text", text: "first question" }], timestamp: 1 });
  sessionManager.appendMessage(say("first answer"));
  const u2 = sessionManager.appendMessage({ role: "user", content: [{ type: "text", text: "second question" }], timestamp: 3 });
  sessionManager.appendMessage(say("second answer"));
  const createRuntime = async ({ cwd, sessionManager, sessionStartEvent }) => {
    const services = await createAgentSessionServices({ cwd, agentDir: dir, settingsManager, modelRuntime, resourceLoaderOptions: {
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
      extensionFactories: [pi => registerRemote(pi, { port, tokenPath, transports: [] })] } });
    return { ...(await createAgentSessionFromServices({ services, sessionManager, sessionStartEvent, model, tools: [] })), services, diagnostics: services.diagnostics };
  };
  const runtime = await createAgentSessionRuntime(createRuntime, { cwd: dir, agentDir: dir, sessionManager });
  await runtime.session.bindExtensions({ mode: "rpc", commandContextActions: {
    waitForIdle: () => runtime.session.waitForIdle(), newSession: async () => ({ cancelled: true }), fork: async () => ({ cancelled: true }),
    navigateTree: (id, o) => runtime.session.navigateTree(id, o), switchSession: async () => ({ cancelled: true }), reload: () => runtime.session.reload(),
  } });
  t.after(async () => { await runtime.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }); await runtime.dispose(); });
  await runtime.session.prompt("/rc");
  const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
  const base = `http://127.0.0.1:${port}`, id = runtime.session.sessionManager.getSessionId();
  const get = async () => { try { return await (await fetch(`${base}/api/sessions/${id}?after=0&all=1`, { headers })).json().then(flat); } catch { return {}; } };
  const until = async (p, what) => { for (let i = 0; i < 200; i++) { const s = await get(); if (p(s)) return s; await new Promise(r => setTimeout(r, 50)); } assert.fail(what); };
  const s = await until(x => x.commands?.length, "the phone gets the command list");
  const names = s.commands.map(c => c.name);
  for (const n of ["new", "compact", "reload", "name", "rc"]) assert.ok(names.includes(n), n);
  assert.ok(s.commands.find(c => c.name === "rc").description, "with Pi's description");
  await fetch(`${base}/api/sessions/${id}/prompt`, { method: "POST", headers, body: JSON.stringify({ cid: "c1", text: "/name news-infra", images: [] }) });
  await until(x => x.name === "news-infra", "the session is renamed, no model turn");
  assert.equal(runtime.session.sessionManager.getSessionName(), "news-infra");
  // Exactly once: the same phone retry (same cid) reaching Pi twice, as when the hub moved to a new process and
  // forgot the ids it had seen (brook saw messages sent 2-3 times ~20 s apart), runs once.
  const body = JSON.stringify({ cid: "c2-retry-same", text: "/name once-only", images: [] });
  await fetch(`${base}/api/sessions/${id}/prompt`, { method: "POST", headers, body });
  await until(x => x.name === "once-only", "first try delivered");
  await fetch(`${base}/agent/${id}`, { method: "DELETE", headers }).catch(() => {});
  let named = 0; const orig = runtime.session.sessionManager.appendSessionInfo.bind(runtime.session.sessionManager);
  runtime.session.sessionManager.appendSessionInfo = n => { if (n === "once-only") named++; return orig(n); };
  await until(x => x.id === id, "Pi re-registers with the hub");
  await fetch(`${base}/api/sessions/${id}/prompt`, { method: "POST", headers, body });
  await new Promise(r => setTimeout(r, 800));
  assert.equal(named, 0, "the retry was not delivered a second time");
});

// brook 11-12 "dont lock, i can select other model"; 11-13 iPad /model: the phone lists Auto first, then the available models.
// 2026-12-16: "Cmd+P ... must step only through Pi's scoped models ... in Pi's order".
test("Ctrl+P walks the session scope in Pi's order and comes back; Auto is listed first", async t => {
  const { createAgentSessionRuntime, createAgentSessionServices, createAgentSessionFromServices, ModelRuntime, SessionManager, SettingsManager } = await import("@earendil-works/pi-coding-agent");
  const { InMemoryCredentialStore } = await import("@earendil-works/pi-ai");
  const dir = await mkdtemp(join(tmpdir(), "phi-remote-cycle-")); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const tokenPath = join(dir, "token");
  const probe = await sessionHub(t, tokenPath), port = probe.port;
  const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const modelRuntime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, modelsStorePath: join(dir, "models.json"), refreshOnCreate: false });
  await modelRuntime.setRuntimeApiKey("anthropic", "test-only");
  const all = modelRuntime.getModels("anthropic").filter(m => m.reasoning);
  const model = all[0];
  modelRuntime.registerProvider("other-anthropic", { api: model.api, baseUrl: model.baseUrl, apiKey: "test-only", models: [model] });
  const twin = modelRuntime.getModel("other-anthropic", model.id);
  const scope = [{ model }, { model: twin, thinkingLevel: "high" }, { model: all[2] }];
  const sessionManager = SessionManager.inMemory(dir);
  // Seed two finished turns directly in the session tree; no model call is needed to rewind.
  sessionManager.appendMessage({ role: "user", content: [{ type: "text", text: "first question" }], timestamp: 1 });
  sessionManager.appendMessage(say("first answer"));
  const u2 = sessionManager.appendMessage({ role: "user", content: [{ type: "text", text: "second question" }], timestamp: 3 });
  sessionManager.appendMessage(say("second answer"));
  const createRuntime = async ({ cwd, sessionManager, sessionStartEvent }) => {
    const services = await createAgentSessionServices({ cwd, agentDir: dir, settingsManager, modelRuntime, resourceLoaderOptions: {
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
      extensionFactories: [pi => registerRemote(pi, { port, tokenPath, transports: [] })] } });
    return { ...(await createAgentSessionFromServices({ services, sessionManager, sessionStartEvent, model, tools: [], scopedModels: scope })), services, diagnostics: services.diagnostics };
  };
  const runtime = await createAgentSessionRuntime(createRuntime, { cwd: dir, agentDir: dir, sessionManager });
  await runtime.session.bindExtensions({ mode: "rpc", commandContextActions: {
    waitForIdle: () => runtime.session.waitForIdle(), newSession: async () => ({ cancelled: true }), fork: async () => ({ cancelled: true }),
    navigateTree: (id, o) => runtime.session.navigateTree(id, o), switchSession: async () => ({ cancelled: true }), reload: () => runtime.session.reload(),
  } });
  t.after(async () => { await runtime.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }); await runtime.dispose(); });
  await runtime.session.prompt("/rc");
  const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
  const base = `http://127.0.0.1:${port}`, id = runtime.session.sessionManager.getSessionId();
  const get = async () => { try { return await (await fetch(`${base}/api/sessions/${id}?after=0&all=1`, { headers })).json().then(flat); } catch { return {}; } };
  const until = async (p, what) => { for (let i = 0; i < 200; i++) { const s = await get(); if (p(s)) return s; await new Promise(r => setTimeout(r, 50)); } assert.fail(what); };
  const key = m => `${m.provider}/${m.id}`;
  const s0 = await until(x => x.model?.id, "the phone sees the model");
  assert.equal(s0.model.id, key(all[0]));
  assert.equal(s0.models[0].id, "phi-auto/auto");
  assert.ok(s0.models.some(m => m.id === key(all[0])), "the current model is offered too");
  const cycle = value => fetch(`${base}/api/sessions/${id}/action`, { method: "POST", headers, body: JSON.stringify({ action: "cycleModel", value }) });
  assert.equal(twin.id, model.id);
  for (const [direction, want] of [["forward", twin], ["forward", all[2]], ["forward", model], ["backward", all[2]], ["backward", twin]]) {
    assert.equal((await cycle(direction)).status, 202);
    await until(x => x.model?.id === key(want), `the next ${direction} model in scope is ${key(want)}`);
    assert.equal(key(runtime.session.model), key(want));
    if (want === twin) assert.equal(runtime.session.thinkingLevel, "high", "scoped thinking level applies");
  }
  const pick = await fetch(`${base}/api/sessions/${id}/action`, { method: "POST", headers, body: JSON.stringify({ action: "model", value: key(model) }) });
  assert.equal(pick.status, 202);
  await until(x => x.model?.id === key(model), "the picker can return to the original provider with the same model ID");
});

test("the phone rewinds a real Pi session to an earlier message, only among offered ones", async t => {
  const { createAgentSessionRuntime, createAgentSessionServices, createAgentSessionFromServices, ModelRuntime, SessionManager, SettingsManager } = await import("@earendil-works/pi-coding-agent");
  const { InMemoryCredentialStore } = await import("@earendil-works/pi-ai");
  const dir = await mkdtemp(join(tmpdir(), "phi-remote-rewind-")); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const tokenPath = join(dir, "token");
  const probe = await sessionHub(t, tokenPath), port = probe.port;
  const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const modelRuntime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, modelsStorePath: join(dir, "models.json"), refreshOnCreate: false });
  await modelRuntime.setRuntimeApiKey("anthropic", "test-only");
  const model = modelRuntime.getModels("anthropic")[0];
  const sessionManager = SessionManager.inMemory(dir);
  // Seed two finished turns directly in the session tree; no model call is needed to rewind.
  sessionManager.appendMessage({ role: "user", content: [{ type: "text", text: "first question" }], timestamp: 1 });
  sessionManager.appendMessage(say("first answer"));
  const u2 = sessionManager.appendMessage({ role: "user", content: [{ type: "text", text: "second question" }], timestamp: 3 });
  sessionManager.appendMessage(say("second answer"));
  const createRuntime = async ({ cwd, sessionManager, sessionStartEvent }) => {
    const services = await createAgentSessionServices({ cwd, agentDir: dir, settingsManager, modelRuntime, resourceLoaderOptions: {
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
      extensionFactories: [pi => registerRemote(pi, { port, tokenPath, transports: [] })] } });
    return { ...(await createAgentSessionFromServices({ services, sessionManager, sessionStartEvent, model, tools: [] })), services, diagnostics: services.diagnostics };
  };
  const runtime = await createAgentSessionRuntime(createRuntime, { cwd: dir, agentDir: dir, sessionManager });
  await runtime.session.bindExtensions({ mode: "rpc", commandContextActions: {
    waitForIdle: () => runtime.session.waitForIdle(), newSession: async () => ({ cancelled: true }), fork: async () => ({ cancelled: true }),
    navigateTree: (id, o) => runtime.session.navigateTree(id, o), switchSession: async () => ({ cancelled: true }), reload: () => runtime.session.reload(),
  } });
  t.after(async () => { await runtime.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }); await runtime.dispose(); });
  await runtime.session.prompt("/rc");
  const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
  const base = `http://127.0.0.1:${port}`, id = runtime.session.sessionManager.getSessionId();
  const get = async () => { try { return await (await fetch(`${base}/api/sessions/${id}?after=0&all=1`, { headers })).json().then(flat); } catch { return {}; } };
  const until = async (p, what) => { for (let i = 0; i < 200; i++) { const s = await get(); if (p(s)) return s; await new Promise(r => setTimeout(r, 50)); } assert.fail(what); };
  const start = await until(s => s.rewinds?.length === 2, "the phone sees both earlier messages as rewind points");
  assert.deepEqual(start.rewinds.map(r => r.text), ["first question", "second question"]);
  const act = body => fetch(`${base}/api/sessions/${id}/action`, { method: "POST", headers, body: JSON.stringify(body) });
  assert.equal((await act({ action: "rewind", value: "not-a-message" })).status, 400, "only offered messages");
  assert.equal((await act({ action: "rewind", value: u2 })).status, 202);
  await until(s => s.rewinds?.length === 1, "the phone sees the rewound branch");
  assert.equal(runtime.session.sessionManager.getLeafId(), sessionManager.getEntry(u2).parentId, "Pi moved to just before the chosen message");
  assert.ok(runtime.session.sessionManager.getEntry(u2), "later turns stay saved in the tree");
});

test("typing /rewind in the phone composer opens the same Rewind picker as the ✦ sheet (iPad without Esc)", async t => {
  const { chromium } = await import("playwright");
  for (const viewport of [{ width: 402, height: 874 }, { width: 1180, height: 820 }, { width: 1920, height: 1080 }]) {
    const hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
    try {
      const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
      await fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "w", named: true, cwd: "/tmp", busy: false, messages: [{ id: "m", role: "user", text: "go" }], rewinds: [{ id: "u1", text: "first question" }] }) });
      const page = await browser.newPage({ viewport, hasTouch: true });
      await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
      await page.goto(`${base}/#token=${token}`);
      await page.getByText("go", { exact: true }).waitFor();
      await page.fill("#input", "/rewind");
      await page.evaluate(() => document.querySelector("#form").requestSubmit());
      await page.locator('[data-rewind="u1"]').waitFor({ timeout: 3000 });
      assert.equal(await page.inputValue("#input"), "", `box cleared (${viewport.width})`);
      const got = await fetch(`${base}/agent/s1/next`, { headers: h, signal: AbortSignal.timeout(1500) }).then(r => r.json()).catch(() => ({}));
      assert.ok(!(got.prompts ?? []).length, "not sent to Pi as a prompt");
    } finally { await browser.close(); await hub.close(); }
  }
});
