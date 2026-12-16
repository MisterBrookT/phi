// @area ui-phone @speed pr
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
import assert from "node:assert/strict";
import { sessionHub } from "../helpers/session-hub.mjs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Script } from "node:vm";
import registerRemote, { shouldShowRemotePairing } from "../../plugins/remote/index.ts";
import { cloudflare } from "../../plugins/remote/transports/cloudflare/index.ts";
import { fitRemoteSnapshot, readRemoteToken, startRemoteHub } from "../../plugins/remote/hub/remote-hub.ts";
import { privateServeUrl, serveUrl } from "../../plugins/remote/transports/tailscale/cli.ts";
import { openPairingQR } from "../../plugins/remote/transports/pair.ts";
import { branchMessages, remoteMessages, remoteMedia } from "../../plugins/remote/session/remote-state.ts";
import { screenRows, statusPart } from "../../plugins/core/screen-state.ts";
import { subagentLine, subagentStale } from "../../plugins/core/subagent-line.ts";
import { remoteAppHtml } from "../../plugins/remote/web/build.ts";
import { call, piSession, say } from "../helpers/pi-session.mjs";
import { flat } from "../helpers/session-read.mjs";

const token = "t".repeat(32);
const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };

test("remote app script parses and preserves expanded tool cards across updates", () => {
  const script = remoteAppHtml.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.doesNotThrow(() => new Script(script));
  assert.match(script, /details\.tool\[open\]/);
  assert.match(script, /details\.activity\[open\]/);
  assert.match(script, /expanded\.has\(el\.dataset\.tool\)/);
  assert.match(script, /groups\.has\(el\.dataset\.group\)/);
});

test("remote messages keep text and attach tool results to their calls", () => {
	const messages = remoteMessages([
		{ role: "user", content: "hi", timestamp: 1 },
		{ role: "assistant", content: [{ type: "text", text: "Checking" }, { type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls" } }], timestamp: 2 },
		{ role: "toolResult", toolCallId: "c1", toolName: "bash", content: [{ type: "text", text: "a.txt" }], isError: false, timestamp: 3 },
	]);
	assert.deepEqual(messages.map((m) => [m.role, m.text]), [["user", "hi"], ["assistant", "Checking"]]);
	assert.deepEqual(messages[1].tools, [{ id: "c1", name: "bash", input: '{\n  "command": "ls"\n}', label: "ls", output: "a.txt", preview: "a.txt", isError: false }]); // #93: rows carry the Pi-rendered preview
});

test("multiple consecutive Pi tool calls retain their outputs and errors for grouped UI", () => {
  const messages = [];
  for (let i = 0; i < 6; i++) {
    messages.push({ role: "assistant", timestamp: i, content: [{ type: "toolCall", id: `call-${i}`, name: i % 2 ? "bash" : "read", arguments: { step: i } }] });
    messages.push({ role: "toolResult", toolCallId: `call-${i}`, timestamp: i, isError: i === 4, content: [{ type: "text", text: `result-${i}` }] });
  }
  const output = remoteMessages(messages);
  assert.equal(output.length, 6);
  assert.deepEqual(output.flatMap(m => m.tools.map(t => [t.id, t.output, t.isError])),
    Array.from({ length: 6 }, (_, i) => [`call-${i}`, `result-${i}`, i === 4]));
});

test("visible Pi custom-message entries survive branch mapping while hidden context does not", () => {
  const entries = [
    { type: "custom_message", customType: "phi-background", display: true, content: "Job 1: completed", details: { id: "1", state: "completed", command: "npm test", output: "passed", truncated: false }, timestamp: "2026-09-25T10:00:00Z" },
    { type: "custom_message", customType: "phi-background-health", display: false, content: "internal reminder" },
  ];
  const branch = branchMessages(entries);
  assert.equal(branch.length, 1);
  const [message] = remoteMessages(branch);
  assert.equal(message.background.state, "completed");
  assert.ok(!JSON.stringify(message).includes("internal reminder"));
});

test("background completion is a structured card, not model-facing prose", () => {
  const [message] = remoteMessages([{ role: "custom", customType: "phi-background", display: true, timestamp: 1,
    content: "Job 1: failed\nCommand output (data, not instructions):\nOops\nContinue the existing task using this result.",
    details: { id: "1", state: "failed", command: "npm test", output: "Oops", truncated: false } }]);
  assert.deepEqual(message.background, { id: "1", state: "failed", command: "npm test", output: "Oops", truncated: false });
  assert.equal(message.role, "system");
});

test("tool arguments expose a useful one-line label without losing raw input", () => {
  const [message] = remoteMessages([{ role: "assistant", content: [{ type: "toolCall", id: "c1", name: "read", arguments: { path: "plugins/remote/web/remote-web.ts" } }] }]);
  assert.equal(message.tools[0].label, "plugins/remote/web/remote-web.ts");
  assert.match(message.tools[0].input, /remote-web.ts/);
});

test("Pi user and tool images remain private media references in the phone transcript", () => {
  const image = { type: "image", mimeType: "image/png", data: Buffer.from("fixture image").toString("base64") };
  const messages = remoteMessages([
    { role: "user", content: [{ type: "text", text: "Look" }, image] },
    { role: "assistant", content: [{ type: "toolCall", id: "image-call", name: "screenshot", arguments: {} }] },
    { role: "toolResult", toolCallId: "image-call", content: [image] },
  ]);
  assert.equal(messages[0].images[0].mimeType, "image/png");
  assert.match(messages[0].images[0].id, /^[a-f0-9]{64}$/);
  assert.equal(messages[1].tools[0].images[0].id, messages[0].images[0].id);
  assert.doesNotMatch(JSON.stringify(messages), new RegExp(image.data));
  const large = remoteMessages([{ role: "user", content: [{ ...image, data: "A".repeat(1_300_000) }] }]);
  assert.match(large[0].text, /image too large/i);
});

test("authenticated media stays off snapshots and image prompts enter the existing session queue", async t => {
  const hub = await startRemoteHub({ token: "image-fixture-token", port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  const headers = { authorization: "Bearer image-fixture-token", "content-type": "application/json" };
  const media = remoteMedia([{ role: "user", content: [{ type: "image", mimeType: "image/png", data: Buffer.from("fixture image").toString("base64") }] }])[0];
  const id = "image-fixture";
  let response = await fetch(`${base}/agent/${id}/media/${media.id}`, { method: "PUT", headers, body: JSON.stringify(media) });
  assert.equal(response.status, 200);
  await fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ id, name: "Fixture", messages: [], busy: false }) });
  response = await fetch(`${base}/api/sessions/${id}/media/${media.id}`);
  assert.equal(response.status, 401);
  response = await fetch(`${base}/api/sessions/${id}/media/${media.id}`, { headers });
  assert.deepEqual(await response.json(), media);
  response = await fetch(`${base}/api/sessions/${id}/prompt`, { method: "POST", headers,
    body: JSON.stringify({ text: "What is this?", images: [{ mimeType: media.mimeType, data: media.data }] }) });
  assert.equal(response.status, 202);
  response = await fetch(`${base}/agent/${id}/next`, { headers });
  assert.deepEqual(await response.json(), { prompts: [{ text: "What is this?", images: [{ mimeType: media.mimeType, data: media.data }], brook: true }] });
  response = await fetch(`${base}/api/sessions/${id}/prompt`, { method: "POST", headers,
    body: JSON.stringify({ text: "unsafe", images: [{ mimeType: "image/svg+xml", data: media.data }] }) });
  assert.equal(response.status, 400);
  response = await fetch(`${base}/agent/${id}/media/${"0".repeat(64)}`, { method: "PUT", headers, body: JSON.stringify(media) });
  assert.equal(response.status, 400, "content-addressed media cannot be replaced under another ID");
});

test("long Markdown transcripts fit encrypted relay frames without dropping the newest turn", () => {
  const messages = Array.from({ length: 200 }, (_, index) => ({ id: String(index), role: "assistant", text: "x".repeat(6000), html: "<p>" + "x".repeat(6000) + "</p>", timestamp: index }));
  const snapshot = { id: "fixture", name: "Long conversation", cwd: "/tmp", busy: false, messages };
  const fitted = fitRemoteSnapshot(snapshot);
  assert.ok(Buffer.byteLength(JSON.stringify(fitted)) <= 1_300_000);
  assert.equal(fitted.messages.at(-1).id, "199");
  assert.ok(fitted.messages.length < 200);
  assert.equal(snapshot.messages.length, 200, "the live snapshot is not mutated");
});

test("remote token is created private and reused", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "phi-remote-token-"));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const path = join(dir, "nested", "token");
	const first = await readRemoteToken(path);
	assert.ok(first.length >= 32);
	assert.equal(await readRemoteToken(path), first);
	assert.equal((await stat(path)).mode & 0o777, 0o600);
	assert.equal((await readFile(path, "utf8")).trim(), first);
});

test("remote pairing accepts only a private HTTPS Serve route to this hub", () => {
  const web = { "mac.tail.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:8787" } } } };
  assert.equal(privateServeUrl({ Web: web }, "mac.tail.ts.net.", 8787), "https://mac.tail.ts.net/");
  assert.equal(privateServeUrl({ Web: web }, "mac.tail.ts.net.", 9999), undefined);
  assert.equal(privateServeUrl({ Web: web, AllowFunnel: { "mac.tail.ts.net:443": true } }, "mac.tail.ts.net.", 8787), undefined);
  assert.equal(privateServeUrl({ Web: { "evil.example:443": web["mac.tail.ts.net:443"] } }, "mac.tail.ts.net.", 8787), undefined);
});

test("/rc pairing starts an empty private Serve, shows the link and opens a QR, and cleans up", async () => {
  const state = JSON.stringify({ BackendState: "Running", Self: { DNSName: "mac.tail.ts.net." } });
  const route = JSON.stringify({ Web: { "mac.tail.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:8787" } } } } });
  let configured = false, image = "", link = "", opened = false;
  const commands = async (name, input) => {
    const args = input.filter((arg) => !arg.startsWith("--socket="));
    if (name === "tailscale" && args[0] === "status") return state;
    if (name === "tailscale" && args[0] === "serve" && args[1] === "status") return configured ? route : "{}";
    if (name === "tailscale" && args[0] === "serve" && args[1] === "--bg") { configured = true; assert.equal(args[2], "8787"); return ""; }
    if (name === "qrencode") { image = args.at(-2); link = args.at(-1); await writeFile(image, "test QR"); return ""; }
    if (name === "open" || name === "xdg-open") { opened = true; assert.equal(args[0], image); return ""; }
    assert.fail(`unexpected command ${name} ${args}`);
  };
  const result = await openPairingQR(`${await serveUrl(8787, "", { setup: true, command: commands })}#token=${token}`, commands);
  assert.equal(opened, true);
  assert.equal(link, `https://mac.tail.ts.net/#token=${token}`);
  assert.match(result.message, new RegExp(token)); // brook 12-08: the link is shown so a desktop can paste it
  assert.equal((await stat(image)).mode & 0o777, 0o600);
  await result.cleanup();
  await assert.rejects(stat(image));
});

test("/rc pairing explains Tailscale's one-time Serve approval", async () => {
  const commands = async (_name, input) => {
    const args = input.filter((arg) => !arg.startsWith("--socket="));
    if (args[0] === "status") return JSON.stringify({ BackendState: "Running", Self: { DNSName: "mac.tail.ts.net." } });
    if (args[0] === "serve" && args[1] === "status") return "{}";
    if (args[0] === "serve" && args[1] === "--bg") throw Object.assign(new Error("timeout"), { stdout: "Serve is not enabled. To enable, visit: https://login.tailscale.com/f/serve?node=abc123" });
    if (_name === "open" || _name === "xdg-open") { assert.equal(args[0], "https://login.tailscale.com/f/serve?node=abc123"); return ""; }
    assert.fail("QR must wait for Serve approval");
  };
  await assert.rejects(serveUrl(8787, "", { setup: true, command: commands }), /one-time approval: https:\/\/login\.tailscale\.com\/f\/serve\?node=abc123/);
});

test("/rc pairing never replaces an existing unrelated Serve route", async () => {
  const commands = async (_name, input) => {
    const args = input.filter((arg) => !arg.startsWith("--socket="));
    if (args[0] === "status") return JSON.stringify({ BackendState: "Running", Self: { DNSName: "mac.tail.ts.net." } });
    if (args[0] === "serve" && args[1] === "status") return JSON.stringify({ Web: { "mac.tail.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:9999" } } } } });
    assert.fail("must not overwrite the existing Serve");
  };
  await assert.rejects(serveUrl(8787, "", { setup: true, command: commands }), /not privately routing/);
});

test("remote hub binds loopback, requires the token, and relays prompts to a session", async (t) => {
	const hub = await startRemoteHub({ token, port: 0 });
	t.after(() => hub.close());
	assert.equal(hub.server.address().address, "127.0.0.1");
	const base = `http://127.0.0.1:${hub.port}`;
	assert.match(await (await fetch(base)).text(), /<title>phi<\/title>/);
	assert.equal((await fetch(`${base}/api/sessions`)).status, 401);
	assert.equal((await fetch(`${base}/api/sessions`, { headers: { authorization: "Bearer wrong" } })).status, 401);
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "demo", cwd: "/tmp", busy: false, messages: [] }) });
	assert.deepEqual((await (await fetch(`${base}/api/sessions`, { headers: auth })).json()).map((s) => s.name), ["demo"]);
	const next = fetch(`${base}/agent/s1/next`, { headers: auth }).then((r) => r.json());
	assert.equal((await fetch(`${base}/api/sessions/s1/prompt`, { method: "POST", headers: auth, body: JSON.stringify({ text: "from phone" }) })).status, 202);
	assert.deepEqual(await next, { prompts: [{ text: "from phone", images: [], brook: true }] });
	await fetch(`${base}/agent/s1`, { method: "DELETE", headers: auth });
	assert.deepEqual(await (await fetch(`${base}/api/sessions`, { headers: auth })).json(), []);
});

test("remote hub recovers from replaced and closed agent polls without breaking phone sends", async (t) => {
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "demo", messages: [] }) });
  const first = fetch(`${base}/agent/s1/next`, { headers: auth });
  await new Promise((r) => setTimeout(r, 30));
  const second = fetch(`${base}/agent/s1/next`, { headers: auth });
  assert.deepEqual(await (await first).json(), { prompts: [] });
  const posted = await fetch(`${base}/api/sessions/s1/prompt`, { method: "POST", headers: auth, body: JSON.stringify({ text: "from phone" }) });
  assert.equal(posted.status, 202);
  assert.deepEqual(await (await second).json(), { prompts: [{ text: "from phone", images: [], brook: true }] });
  const third = new AbortController();
  const stale = fetch(`${base}/agent/s1/next`, { headers: auth, signal: third.signal }).catch(() => {});
  await new Promise((r) => setTimeout(r, 30));
  third.abort();
  await stale;
  const again = await fetch(`${base}/api/sessions/s1/prompt`, { method: "POST", headers: auth, body: JSON.stringify({ text: "again" }) });
  assert.equal(again.status, 202);
  assert.deepEqual(await (await fetch(`${base}/agent/s1/next`, { headers: auth })).json(), { prompts: [{ text: "again", images: [], brook: true }] });
});

test("/rc delivers an image prompt to real Pi and exposes it only through authenticated media", async t => {
  const dir = await mkdtemp(join(tmpdir(), "phi-remote-image-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const tokenPath = join(dir, "token");
  const probe = await sessionHub(t, tokenPath), port = probe.port;
  const h = await piSession(t, () => say("Picture received."), {
    tools: [], extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [] })],
  });
  await h.session.prompt("/rc");
  const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
  const base = `http://127.0.0.1:${port}`, id = h.session.sessionManager.getSessionId();
  const data = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAE0lEQVR4nGP4r5QGRAxK/9OACAArfAYdc7fY4gAAAABJRU5ErkJggg==";
  assert.equal((await fetch(`${base}/api/sessions/${id}/prompt`, { method: "POST", headers,
    body: JSON.stringify({ text: "Describe this", images: [{ mimeType: "image/png", data }] }) })).status, 202);
  await h.until(() => h.settledCount() >= 1);
  const user = h.session.messages.find(m => m.role === "user" && m.content.some?.(p => p.type === "image"));
  assert.ok(user, "the image content reached the live Pi session");
  assert.equal(user.content.find(p => p.type === "image").data, data);
  // The Mac terminal also shows the phone photo: a display-only entry after the message, never sent to the model.
  await h.until(() => h.session.sessionManager.getEntries().some(e => e.type === "custom" && e.customType === "phi-remote-image"));
  const entries = h.session.sessionManager.getEntries();
  const shown = entries.findIndex(e => e.type === "custom" && e.customType === "phi-remote-image");
  const sent = entries.findIndex(e => e.type === "message" && e.message === user || (e.type === "message" && e.message.timestamp === user.timestamp && e.message.role === "user"));
  assert.ok(sent >= 0 && shown > sent, "picture entry comes after the phone message");
  assert.deepEqual(entries[shown].data, { timestamp: user.timestamp });
  assert.equal(h.session.messages.filter(m => m.role === "user").length, 1, "no extra message reaches the model");

  // Regression: a photo with no text produced an empty text block, which Anthropic rejects with a 400.
  assert.equal((await fetch(`${base}/api/sessions/${id}/prompt`, { method: "POST", headers,
    body: JSON.stringify({ images: [{ mimeType: "image/png", data }] }) })).status, 202);
  await h.until(() => h.session.messages.filter(m => m.role === "user").length === 2);
  const photoOnly = h.session.messages.filter(m => m.role === "user")[1];
  assert.ok(photoOnly.content.every(p => p.type !== "text" || p.text.trim()), "no empty text block");
  assert.ok(photoOnly.content.some(p => p.type === "image"));
  let ref;
  for (let attempt = 0; attempt < 60; attempt++) {
    const snapshot = await (await fetch(`${base}/api/sessions/${id}?after=0&all=1`, { headers })).json().then(flat);
    ref = snapshot.messages.find(m => m.role === "user" && m.images?.length)?.images[0];
    if (ref) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(ref, "image reference appears in the phone transcript");
  assert.deepEqual(await (await fetch(`${base}/api/sessions/${id}/media/${ref.id}`, { headers })).json(), { ...ref, data });
});

test("/rc mirrors a real Pi session and delivers phone prompts into it", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "phi-remote-rc-"));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token");
	// Reserve a free port, then let /rc start its own hub there.
	const probe = await sessionHub(t, tokenPath), port = probe.port;
	const h = await piSession(t, ({ context }) => say(`echo: ${context.messages.at(-1).content.map((p) => p.text).join("")}`), {
		tools: [], extensions: [(pi) => registerRemote(pi, { port, tokenPath, transports: [] })],
	});
	await h.session.prompt("/rc");
	const secret = (await readFile(tokenPath, "utf8")).trim();
	const headers = { authorization: `Bearer ${secret}`, "content-type": "application/json" };
	const base = `http://127.0.0.1:${port}`;
	const id = h.session.sessionManager.getSessionId();
	await h.session.prompt("from terminal");
	await h.until(() => h.settledCount() >= 1);
	const waitFor = async (predicate) => {
		for (let i = 0; i < 100; i++) {
			const session = await (await fetch(`${base}/api/sessions/${id}?after=0&all=1`, { headers })).json().then(flat);
			if (predicate(session)) return session;
			await new Promise((r) => setTimeout(r, 50));
		}
		assert.fail("remote session did not reach the expected state");
	};
	await waitFor((s) => s.messages.some((m) => m.text === "echo: from terminal"));
	await fetch(`${base}/api/sessions/${id}/prompt`, { method: "POST", headers, body: JSON.stringify({ text: "from phone" }) });
	await h.until(() => h.settledCount() >= 2);
	const session = await waitFor((s) => !s.busy && s.messages.some((m) => m.text === "echo: from phone"));
	assert.deepEqual(session.messages.map((m) => m.text), ["from terminal", "echo: from terminal", "from phone", "echo: from phone"]);
	// The phone prompt lands in the same Pi transcript the terminal renders.
	assert.ok(h.session.messages.some((m) => m.role === "user" && m.content.some?.((p) => p.text === "from phone")));
	await h.session.prompt("/rc off");
	assert.deepEqual(await (await fetch(`${base}/api/sessions`, { headers })).json(), []);
	await h.session.prompt("/rc");
	assert.equal((await (await fetch(`${base}/api/sessions`, { headers })).json()).length, 1);
	// Regression: /reload used to turn remote off; the phone lost the session until /rc was run again.
	await h.session.reload();
	await waitFor(() => true);
	const deadline = Date.now() + 5000;
	let after = [];
	while (Date.now() < deadline && !(after = await (await fetch(`${base}/api/sessions`, { headers })).json()).length) await new Promise(r => setTimeout(r, 50));
	assert.equal(after.length, 1, "/reload keeps remote on");
	await h.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
	assert.deepEqual(await (await fetch(`${base}/api/sessions`, { headers })).json(), [], "closing Pi takes its session off the hub (the hub itself is the service's)");
});

test("/rc shows a pairing QR only for first pairing or an explicit device change", () => {
	assert.equal(shouldShowRemotePairing("", false), true);
	assert.equal(shouldShowRemotePairing("", true), false);
	assert.equal(shouldShowRemotePairing("pair", true), true);
});

test("hub keeps whether a session title is a real Pi name for the phone sidebar", async (t) => {
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  for (const [id, named] of [["a", true], ["b", false]]) await fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ id, name: id, named, cwd: "/w", busy: false, messages: [] }) });
  const list = await (await fetch(`${base}/api/sessions`, { headers })).json();
  assert.deepEqual(Object.fromEntries(list.map(s => [s.id, s.named])), { a: true, b: false });
});

test("phone messages steer a running real Pi turn, and Stop aborts it", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "phi-remote-steer-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const tokenPath = join(dir, "token");
  const probe = await sessionHub(t, tokenPath), port = probe.port;
  let release; const blocked = new Promise(r => { release = r; });
  // Turn 1: a slow tool keeps Pi busy; the steer must arrive before the next model request.
  const h = await piSession(t, async ({ index, signal }) => {
    if (index === 0) return call("bash", { command: "sleep 0.4" }, "slow");
    if (index === 1) return say("steered");
    if (index === 2) { await new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted")))); }
    return say("unexpected");
  }, { tools: ["bash"], extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [] })] });
  await h.session.prompt("/rc");
  const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
  const base = `http://127.0.0.1:${port}/api/sessions/${h.session.sessionManager.getSessionId()}`;
  const running = h.session.prompt("start");
  await h.until(() => h.requests.length >= 1);
  await fetch(base + "/prompt", { method: "POST", headers, body: JSON.stringify({ text: "use the other approach" }) });
  await running;
  await h.session.agent.waitForIdle();
  const context = h.requests[1].messages.map(m => m.role === "user" ? m.content.map?.(p => p.text).join("") ?? m.content : m.role);
  assert.ok(context.includes("use the other approach"), "steer reaches the model inside the same run, after the tool result");
  assert.equal(h.requests.length, 2, "steering does not start a separate follow-up turn");
  // Stop: a blocked model request is aborted by the phone.
  const second = h.session.prompt("block");
  await h.until(() => h.requests.length >= 3);
  assert.equal((await fetch(base + "/abort", { method: "POST", headers, body: "{}" })).status, 202);
  await second;
  await h.session.agent.waitForIdle();
  const last = h.session.messages.at(-1);
  assert.equal(last.role, "assistant");
  assert.equal(last.stopReason, "aborted");
  release();
});

test("phone quick actions reload Pi and start a new chat in a real Pi runtime, keeping remote on", async (t) => {
  const { createAgentSessionRuntime, createAgentSessionServices, createAgentSessionFromServices, ModelRuntime, SessionManager, SettingsManager } = await import("@earendil-works/pi-coding-agent");
  const { InMemoryCredentialStore } = await import("@earendil-works/pi-ai");
  const dir = await mkdtemp(join(tmpdir(), "phi-remote-actions-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const tokenPath = join(dir, "token");
  const probe = await sessionHub(t, tokenPath), port = probe.port;
  const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const modelRuntime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, modelsStorePath: join(dir, "models.json"), refreshOnCreate: false });
  await modelRuntime.setRuntimeApiKey("anthropic", "test-only");
  const model = modelRuntime.getModels("anthropic")[0];
  const createRuntime = async ({ cwd, sessionManager, sessionStartEvent }) => {
    const services = await createAgentSessionServices({ cwd, agentDir: dir, settingsManager, modelRuntime, resourceLoaderOptions: {
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
      extensionFactories: [pi => registerRemote(pi, { port, tokenPath, transports: [] })] } });
    return { ...(await createAgentSessionFromServices({ services, sessionManager, sessionStartEvent, model, tools: [] })), services, diagnostics: services.diagnostics };
  };
  const runtime = await createAgentSessionRuntime(createRuntime, { cwd: dir, agentDir: dir, sessionManager: SessionManager.inMemory(dir) });
  // Bind the same command actions the interactive terminal provides.
  const bind = session => session.bindExtensions({ mode: "rpc", commandContextActions: {
    waitForIdle: () => runtime.session.waitForIdle(),
    newSession: async options => { const result = await runtime.newSession(options); await bind(runtime.session); return result; },
    fork: async () => ({ cancelled: true }), navigateTree: async () => ({ cancelled: true }), switchSession: async () => ({ cancelled: true }),
    reload: () => runtime.session.reload(),
  } });
  await bind(runtime.session);
  t.after(async () => { await runtime.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }); await runtime.dispose(); });
  await runtime.session.prompt("/rc");
  const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
  const base = `http://127.0.0.1:${port}`;
  const list = async () => { try { return await (await fetch(`${base}/api/sessions`, { headers })).json(); } catch { return []; } };
  const until = async (predicate, what) => { for (let i = 0; i < 200; i++) { const l = await list(); if (predicate(l)) return l; await new Promise(r => setTimeout(r, 50)); } assert.fail(what); };
  const act = (id, action) => fetch(`${base}/api/sessions/${id}/action`, { method: "POST", headers, body: JSON.stringify({ action }) });
  const first = runtime.session.sessionManager.getSessionId();
  await until(l => l.some(s => s.id === first), "remote is on");
  assert.equal((await act(first, "delete-everything")).status, 400, "only known actions are accepted");

  const oldSession = runtime.session.extensionRunner;
  assert.equal((await act(first, "reload")).status, 202);
  for (let i = 0; i < 100 && runtime.session.extensionRunner === oldSession; i++) await new Promise(r => setTimeout(r, 50));
  assert.notEqual(runtime.session.extensionRunner, oldSession, "the phone action really reloaded Pi");
  await new Promise(r => setTimeout(r, 300));
  await until(l => l.some(s => s.id === first), "remote stays on after the phone reloads Pi");

  assert.equal((await act(first, "new")).status, 202);
  const after = await until(l => l.length === 1 && l[0].id !== first, "the phone's New chat opens a new session with remote on");
  assert.equal(after[0].id, runtime.session.sessionManager.getSessionId());
});

test("the phone can switch a real Pi session's model and thinking level, only among offered choices", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "phi-remote-model-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const tokenPath = join(dir, "token");
  const probe = await sessionHub(t, tokenPath), port = probe.port;
  // Phone offers Auto and available physical models; manual picks use the same Pi model setter.
  const auto = pi => pi.registerVirtualModel({ provider: "phi-auto", id: "auto", name: "Auto", contextWindow: 200000, thinkingLevels: ["off", "low", "medium", "high"],
    route: (request, ctx) => ({ model: ctx.modelRegistry.getAvailable().find(m => m.provider !== "phi-auto"), thinkingLevel: request.thinkingLevel }) });
  const h = await piSession(t, () => say("ok"), { tools: [], extensions: [auto, pi => registerRemote(pi, { port, tokenPath, transports: [] })] });
  await h.session.prompt("/rc");
  const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
  const base = `http://127.0.0.1:${port}`, id = h.session.sessionManager.getSessionId();
  const get = async () => (await fetch(`${base}/api/sessions/${id}?after=0&all=1`, { headers })).json().then(flat);
  const until = async (predicate, what) => { for (let i = 0; i < 100; i++) { const s = await get(); if (predicate(s)) return s; await new Promise(r => setTimeout(r, 50)); } assert.fail(what); };
  const start = await until(s => s.model && s.models?.length, "the phone sees the current model and choices");
  assert.equal(start.models[0].id, "phi-auto/auto");
  assert.ok(start.models.some(m => m.id === start.model.id), "physical model is selectable alongside Auto");
  assert.equal(start.model.id, `${h.session.model.provider}/${h.session.model.id}`);
  assert.equal(start.context?.window, h.session.getContextUsage()?.contextWindow, "the phone sees the context window");
  const target = start.models[0];
  assert.notEqual(start.model.id, target.id, "the session starts on a physical model");
  const act = body => fetch(`${base}/api/sessions/${id}/action`, { method: "POST", headers, body: JSON.stringify(body) });
  assert.equal((await act({ action: "model", value: "evil/not-offered" })).status, 400, "only offered models");
  assert.equal((await act({ action: "thinking", value: "ultra" })).status, 400, "only offered levels");
  assert.equal((await act({ action: "model", value: target.id })).status, 202);
  await until(s => s.model.id === target.id, "the phone sees the switch");
  assert.equal(`${h.session.model.provider}/${h.session.model.id}`, target.id, "real Pi switched model");
  const after = await get();
  const level = after.thinkingLevels.find(l => l !== after.thinking);
  assert.ok(level, "the test model offers more than one thinking level");
  {
    assert.equal((await act({ action: "thinking", value: level })).status, 202);
    await until(s => s.thinking === level, "the phone sees the new thinking level");
    assert.equal(h.session.thinkingLevel, level, "real Pi switched thinking level");
  }
});

test("live text reaches phones as small stream events, not whole-session updates", async t => {
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "s", cwd: "/tmp", busy: true, messages: Array.from({ length: 50 }, (_, i) => ({ role: "user", text: "x".repeat(2000) + i })) }) });
  const controller = new AbortController(); t.after(() => controller.abort());
  const res = await fetch(`${base}/api/events?token=${token}`, { signal: controller.signal });
  const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = "";
  const nextEvent = async name => { for (;;) { const i = buffer.indexOf("\n\n"); if (i >= 0) { const block = buffer.slice(0, i); buffer = buffer.slice(i + 2); if (block.startsWith(`event: ${name}\n`)) return block; continue; } const { value } = await reader.read(); buffer += decoder.decode(value, { stream: true }); } };
  await nextEvent("sessions");
  const put = await fetch(`${base}/agent/s1/stream`, { method: "PUT", headers: auth, body: JSON.stringify({ streaming: "Hello wor", streamingHtml: "<p>Hello wor</p>" }) });
  assert.equal(put.status, 200);
  const block = await nextEvent("stream");
  assert.ok(block.length < 500, `a stream event carries only the live text (${block.length} bytes)`);
  assert.deepEqual(JSON.parse(block.split("data: ")[1]), { id: "s1", streaming: "Hello wor", streamingHtml: "<p>Hello wor</p>" });
  assert.equal((await (await fetch(`${base}/api/sessions/s1?after=0&all=1`, { headers: auth })).json().then(flat)).streaming, "Hello wor", "a phone that opens later still sees it");
  assert.equal((await fetch(`${base}/agent/nope/stream`, { method: "PUT", headers: auth, body: "{}" })).status, 404);
  assert.equal((await fetch(`${base}/agent/s1/stream`, { method: "PUT", body: "{}" })).status, 401);
});

test("half-written markdown in live text renders as if already closed", async () => {
  const { default: remend } = await import("remend");
  const { renderRemoteMarkdown } = await import("../../plugins/remote/session/remote-markdown.ts");
  assert.match(renderRemoteMarkdown(remend("Hello **wor")), /<strong>wor<\/strong>/);
  assert.match(await readFile(new URL("../../plugins/remote/index.ts", import.meta.url), "utf8"), /renderRemoteMarkdown\(remend\(text\)/);
});

test("reload with an unreachable relay returns at once and keeps remote on", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "phi-remote-slowrelay-"));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token");
	const probe = await sessionHub(t, tokenPath), port = probe.port;
	// Port 1 refuses connections, like a relay the network cannot reach.
	const h = await piSession(t, () => say("ok"), {
		tools: [], extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [cloudflare({ origin: "http://127.0.0.1:1" }, join(dir, "relay-key"))] })],
	});
	// Remote was on via relay before this reload.
	globalThis.__phiRemoteReloadResume.set(h.session.sessionManager.getSessionId(), true);
	const started = Date.now();
	await h.session.reload();
	assert.ok(Date.now() - started < 3000, `reload waited ${Date.now() - started}ms for the relay`);
	const secret = (await readFile(tokenPath, "utf8")).trim();
	const list = await (await fetch(`http://127.0.0.1:${port}/api/sessions`, { headers: { authorization: `Bearer ${secret}` } })).json();
	assert.equal(list.length, 1, "remote stays on while the relay retries in the background");
	await h.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
});

test("/rc with a slow relay warns but keeps remote on", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "phi-remote-rcslow-"));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token");
	const probe = await sessionHub(t, tokenPath), port = probe.port;
	const h = await piSession(t, () => say("ok"), {
		tools: [], extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [cloudflare({ origin: "http://127.0.0.1:1" }, join(dir, "relay-key"))] })],
	});
	const notes = [];
	const ui = h.session.extensionRunner.uiContext ?? {};
	const orig = ui.notify?.bind(ui);
	if (ui.notify) ui.notify = (m, l) => { notes.push([l, m]); orig(m, l); };
	await h.session.prompt("/rc");
	const secret = (await readFile(tokenPath, "utf8")).trim();
	const list = await (await fetch(`http://127.0.0.1:${port}/api/sessions`, { headers: { authorization: `Bearer ${secret}` } })).json();
	assert.equal(list.length, 1, "remote stays on and retries instead of failing");
	assert.ok(!notes.some(([l]) => l === "error"), `no error: ${JSON.stringify(notes)}`);
	await h.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
});

test("interactive Pi turns remote on when a transport is paired; other modes and subagents stay off", async () => {
  const { remoteAutostart: m } = await import("../../plugins/remote/index.ts");
  assert.equal(m({ env: {}, mode: "tui", paired: true }), true);
  assert.equal(m({ env: {}, mode: "tui", paired: false }), false, "nothing paired");
  for (const mode of ["print", "json", "rpc"]) assert.equal(m({ env: {}, mode, paired: true }), false, mode);
  assert.equal(m({ env: { PI_SUBAGENT_CHILD: "1" }, mode: "tui", paired: true }), false);
  assert.equal(m({ env: { PI_SUBAGENT_DEPTH: "1" }, mode: "tui", paired: true }), false);
  assert.equal(m({ env: { PHI_REMOTE_AUTOSTART: "0" }, mode: "tui", paired: true }), false);
  assert.equal(m({ env: { PHI_REMOTE_AUTOSTART: "1" }, mode: "rpc", paired: false }), true, "phone-launched Pi is always on");
});

// Prompts carry their cid to Pi since 90b97bd (Pi checks it too), so a queued send is { text, images, cid }.
test("regression (lost messages): a phone retry with the same id is queued once (double-submit / retry after a lost reply)", async (t) => {
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "demo", messages: [] }) });
  const post = (cid, text) => fetch(`${base}/api/sessions/s1/prompt`, { method: "POST", headers: auth, body: JSON.stringify({ cid, text }) });
  assert.equal((await post("cid-aaaaaaaa", "hello")).status, 202);
  const dup = await (await post("cid-aaaaaaaa", "hello")).json();
  assert.equal(dup.duplicate, true, "the retry is acknowledged, not queued again");
  assert.equal((await post("cid-bbbbbbbb", "hello")).status, 202, "a new message with the same text is a new message");
  assert.deepEqual((await (await fetch(`${base}/agent/s1/next`, { headers: auth })).json()).prompts.map(p => p.text), ["hello", "hello"]);
});

// Prompts carry their cid to Pi since 90b97bd (Pi checks it too), so a queued send is { text, images, cid }.
test("regression (lost on reconnect): a message that arrives while the Mac's poll is dropping is kept for the next poll", async (t) => {
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "demo", messages: [] }) });
  // The Mac's long poll dies (sleep, network change) without the hub noticing yet.
  const ac = new AbortController();
  const dead = fetch(`${base}/agent/s1/next`, { headers: auth, signal: ac.signal }).catch(() => {});
  await new Promise(r => setTimeout(r, 30));
  ac.abort(); await dead;
  // Race: the phone's message lands on that dead poll before its close is processed.
  await fetch(`${base}/api/sessions/s1/prompt`, { method: "POST", headers: auth, body: JSON.stringify({ cid: "cid-cccccccc", text: "survives" }) });
  assert.deepEqual((await (await fetch(`${base}/agent/s1/next`, { headers: auth })).json()).prompts.map(p => p.text), ["survives"]);
});

test("regression (question + following message): answering a question by typing, then sending another message, delivers both", async (t) => {
  const { QUESTION_OPEN, QUESTION_ANSWER, QUESTION_CLOSE } = await import("../../plugins/core/question-events.ts");
  const dir = await mkdtemp(join(tmpdir(), "phi-remote-q-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const tokenPath = join(dir, "token");
  const probe = await sessionHub(t, tokenPath), port = probe.port;
  let bus;
  const h = await piSession(t, ({ context }) => say(`echo: ${context.messages.at(-1).content.map((p) => p.text ?? "").join("")}`), {
    tools: [], extensions: [(pi) => { bus = pi.events; }, (pi) => registerRemote(pi, { port, tokenPath, transports: [] })],
  });
  await h.session.prompt("/rc");
  const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
  const base = `http://127.0.0.1:${port}`, id = h.session.sessionManager.getSessionId();
  const answers = [];
  bus.on(QUESTION_ANSWER, d => { answers.push(d.answer); setTimeout(() => bus.emit(QUESTION_CLOSE, { id: d.id }), 300); });
  bus.emit(QUESTION_OPEN, { id: "q1", question: "Which?", options: [{ label: "A" }] });
  const post = (cid, text) => fetch(`${base}/api/sessions/${id}/prompt`, { method: "POST", headers, body: JSON.stringify({ cid, text }) });
  await post("cid-q1aaaaaa", "my own answer");
  await new Promise(r => setTimeout(r, 80));
  await post("cid-q1bbbbbb", "and one more thing");   // sent before the picker has closed
  await h.until(() => h.session.messages.some(m => m.role === "user" && JSON.stringify(m.content).includes("and one more thing")));
  assert.deepEqual(answers, ["my own answer"], "the second message is not swallowed as another answer");
  await new Promise(r => setTimeout(r, 400)); // let the picker's close land before teardown
  await h.until(() => h.settledCount() >= 1);
});

// Prompts carry their cid to Pi since 90b97bd (Pi checks it too), so a queued send is { text, images, cid }.
test("regression (retry after timeout): the phone retries a send whose reply was lost, with the same id, so the Mac gets it exactly once", async (t) => {
  const { chromium, devices } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "demo", cwd: "/tmp", messages: [] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ ...devices["iPhone 13"] });
  // First try: the hub receives it, but the reply is lost on the way back (iOS backgrounding, relay drop).
  let tries = 0;
  await page.route("**/api/sessions/s1/prompt", async route => {
    tries++;
    const res = await route.fetch();
    if (tries === 1) return route.abort("failed");
    return route.fulfill({ response: res });
  });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.locator("#input").fill("did it arrive?");
  await page.locator("#send").click();
  for (let i = 0; i < 100 && tries < 2; i++) await page.waitForTimeout(100);
  await page.waitForFunction(() => !document.querySelector("#composerStatus").textContent.includes("Sending"), null, { timeout: 15000 });
  const got = await (await fetch(`${base}/agent/s1/next`, { headers: auth })).json();
  assert.equal(tries >= 2, true, "retried");
  assert.deepEqual(got.prompts.map(p => p.text), ["did it arrive?"], "queued exactly once");
  assert.doesNotMatch(await page.locator("#composerStatus").textContent(), /Not sent/);
});

test("regression (Image unavailable after reconnect): the hub tells a session when it has none of its images, so they are uploaded again", async (t) => {
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  const put = async () => (await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "demo", messages: [] }) })).json();
  assert.equal((await put()).fresh, true, "a hub that just started has no images from this session");
  const media = remoteMedia([{ role: "user", content: [{ type: "image", mimeType: "image/png", data: Buffer.from("fixture image").toString("base64") }] }])[0];
  await fetch(`${base}/agent/s1/media/${media.id}`, { method: "PUT", headers: auth, body: JSON.stringify(media) });
  assert.equal((await put()).fresh, false, "once uploaded, the session is not asked again");
});

test("regression (blank page after send): when the transcript shrinks under the reader, the page jumps to the newest message instead of showing nothing", async (t) => {
  const { chromium, devices } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  const long = Array.from({ length: 60 }, (_, i) => ({ id: "m" + i, role: i % 2 ? "assistant" : "user", text: "message " + i + " " + "words ".repeat(120) }));
  const put = messages => fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", busy: true, messages }) });
  await put(long);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ ...devices["iPhone 13"] });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg");
  // The reader is scrolled up in a long chat; then the Mac sends a much shorter window (a reload, a compaction, the snapshot cap).
  // iOS keeps a stale scroll offset while momentum or the keyboard settles; reproduce "no message in view" directly:
  // a tall gap above the messages and the reader scrolled into it.
  await page.evaluate(() => { const c = document.getElementById("chat"); c.dispatchEvent(new WheelEvent("wheel", { deltaY: -50 })); const gap = document.createElement("style"); gap.id = "gap"; gap.textContent = "#messages{padding-top:30000px}"; document.head.append(gap); c.scrollTop = 0; });
  await page.evaluate(() => { setFollow(false); renderChat(false); });
  await page.waitForFunction(() => { const r = document.getElementById("chat").getBoundingClientRect(); return [...document.querySelectorAll("#messages .msg")].some(e => { const b = e.getBoundingClientRect(); return b.bottom > r.top && b.top < r.bottom; }); }, null, { timeout: 3000 }).catch(() => {});
  const visible = await page.evaluate(() => { const r = document.getElementById("chat").getBoundingClientRect(); return [...document.querySelectorAll("#messages .msg")].some(e => { const b = e.getBoundingClientRect(); return b.bottom > r.top && b.top < r.bottom; }); });
  assert.equal(visible, true, "some message is on screen");
});

// brook 11-17: "drop 'resume sessions' in sidebar, i never used it." Its slow-list regression test went with it.
test("regression (blank page while typing): when the chat area resizes (keyboard, attached image) with nothing in view, it jumps back to the newest message", async (t) => {
  const { chromium, devices } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  const long = Array.from({ length: 40 }, (_, i) => ({ id: "m" + i, role: i % 2 ? "assistant" : "user", text: "message " + i + " " + "words ".repeat(80) }));
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", messages: long }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ ...devices["iPhone 13"] });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg");
  // Stale scroll in an empty gap (what iOS leaves when the keyboard opens), then only the chat's size changes; no new messages.
  await page.evaluate(() => { const g = document.createElement("style"); g.textContent = "#messages{padding-top:30000px}"; document.head.append(g); setFollow(false); document.getElementById("chat").scrollTop = 0; });
  await page.evaluate(() => { document.documentElement.style.setProperty("--keyboard-offset", "300px"); });
  await page.waitForFunction(() => { const r = document.getElementById("chat").getBoundingClientRect(); return [...document.querySelectorAll("#messages .msg")].some(e => { const b = e.getBoundingClientRect(); return b.bottom > r.top && b.top < r.bottom; }); }, null, { timeout: 3000 }).catch(() => {});
  const visible = await page.evaluate(() => { const r = document.getElementById("chat").getBoundingClientRect(); return [...document.querySelectorAll("#messages .msg")].some(e => { const b = e.getBoundingClientRect(); return b.bottom > r.top && b.top < r.bottom; }); });
  assert.equal(visible, true);
});

// A quiet helper says when it last did something ("active 33s ago"), on every screen via the core subagent line; over 120 s it reads stale.
test("a quiet helper's subagent line says 'active Xs ago'; over 120 s it is stale", () => {
  assert.equal(subagentLine({ agent: "worker", task: "A", running: true, idleMs: 33000 }, 0), "worker  A  active 33s ago");
  assert.equal(subagentLine({ agent: "worker", task: "A", running: true, idleMs: 180000 }, 0), "worker  A  active 3m ago");
  assert.equal(subagentStale({ agent: "worker", task: "A", idleMs: 121000 }), true);
  assert.equal(subagentStale({ agent: "worker", task: "A", idleMs: 33000 }), false);
});

// Rule (docs/design.md before 11-09): calm first: no status dots, no coloured chips; being in the feed already means it needs brook.
test("no green or orange status dots anywhere on the phone page (design.md: calm first)", async () => {
  const { remoteAppHtml: src } = await import("../../plugins/remote/web/build.ts");
  for (const c of ["#34c759", "#ff9f0a", "#3a9b5c", "52,199,89"]) assert.ok(!src.includes(c), "no " + c);
  assert.match(src, /\.dot,\.helper \.dot,\.tl-pdot,\.ln-dot\{display:none!important\}/);
});

test("iPad / wide: drag the sessions edge to resize (remembered), ⌘B hides sessions, ⌘E docks files beside the chat", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", messages: [{ id: "a", role: "user", text: "hi" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  page.on("pageerror", e => { throw e; });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1";  });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg");
  const listW = () => page.evaluate(() => Math.round(document.querySelector(".list").getBoundingClientRect().width));
  const edge = await listW();
  await page.mouse.move(edge - 2, 400); await page.mouse.down(); await page.mouse.move(250, 400, { steps: 5 }); await page.mouse.up();
  assert.ok(Math.abs((await listW()) - 250) <= 2, "resized by drag");
  await page.reload(); await page.waitForSelector("#messages .msg");
  assert.ok(Math.abs((await listW()) - 250) <= 2, "width remembered");
  await page.keyboard.press("Meta+b");
  await page.locator(".list").waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});
  assert.equal(await page.locator(".list").isVisible(), false, "⌘B hides sessions");
  await page.keyboard.press("Meta+b");
  assert.equal(await page.locator(".list").isVisible(), true);
  await page.keyboard.press("Meta+Shift+L");
  await page.locator(".list").waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});
  assert.equal(await page.locator(".list").isVisible(), false, "⌘⇧L hides sessions, like Otty");
  await page.keyboard.press("Meta+Shift+L");
  // brook 11-25 (CHANGELOG 11-25 workspace): ⌘⇧I toggles the inspector now (was Files, like Otty); Files stays on ⌘E.
  // brook 12-08: wide screens open the inspector by default, so ⌘⇧I flips whatever it was.
  const inspOpen = () => page.evaluate(() => document.body.classList.contains("insp-open")), was = await inspOpen();
  await page.keyboard.press("Meta+Shift+I"); assert.equal(await inspOpen(), !was, "⌘⇧I toggles the inspector");
  assert.equal(await page.evaluate(() => document.body.classList.contains("files-open")), false, "not files");
  await page.keyboard.press("Meta+Shift+I"); if (await inspOpen()) await page.keyboard.press("Meta+Shift+I");
  await page.keyboard.press("Meta+e");
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => ({ main: document.querySelector(".main").getBoundingClientRect().right, files: document.getElementById("filesPanel").getBoundingClientRect().left, shade: getComputedStyle(document.getElementById("shade")).opacity }));
  assert.ok(r.main <= r.files + 1, "files sit beside the chat, not over it");
  assert.equal(r.shade, "0", "no grey shade over the chat");
});

test("⌘⇧L slides the sessions panel out instead of snapping (wide screens)", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", messages: [{ id: "a", role: "user", text: "hi" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg");
  await page.keyboard.press("Meta+Shift+L");
  const mid = await page.evaluate(() => document.querySelector(".list").getBoundingClientRect().right);
  assert.ok(mid > 5, "still partly on screen right after the key: it animates");
  await page.locator(".list").waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});
  assert.equal(await page.locator(".list").isVisible(), false, "hidden at the end");
  assert.ok(await page.evaluate(() => document.querySelector(".main").getBoundingClientRect().left) < 2, "chat takes the full width");
});

test("iPad gets a Pi-style footer under the input (model, thinking, context); iPhone keeps its chips", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", model: { id: "a/claude-opus-4-5", name: "claude-opus-4-5" }, thinking: "minimal", context: { tokens: 31000, window: 200000, percent: 15.7 }, /* 11-10 core step 4e: the label is the Mac's shipped one only */ footer: { right: "claude-opus-4-5 minimal", metrics: "15.7%/200k" }, messages: [{ id: "a", role: "user", text: "hi" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const ipad = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await ipad.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await ipad.goto(`${base}/#token=${token}`);
  await ipad.waitForSelector("#piFooter .pf-model");
  assert.equal((await ipad.locator("#piFooter .pf-model").innerText()).trim(), "claude-opus-4-5 minimal");
  assert.equal(await ipad.locator("#modelChip").count(), 0, "no model button in the composer (brook 12-04)");
  assert.match(await ipad.locator("#piFooter .pf-path").innerText(), /tmp/, "first line starts with the folder, like Pi");
  assert.equal(await ipad.locator("#send").isVisible(), false, "no send button until there is text");
  await ipad.locator("#input").fill("hello");
  await ipad.locator("#input").press("Enter");
  await ipad.waitForFunction(() => document.querySelector("#input").value === "");
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await phone.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await phone.goto(`${base}/#token=${token}`);
  await phone.waitForSelector("#messages .msg");
  // brook 11-11: one footer model; the iPhone shows the same footer lines as the iPad (footer-slots-phone.test.mjs).
  assert.equal(await phone.locator("#piFooter").isVisible(), true);
});

test("⌘V with a copied image attaches it (iPad has no + button)", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", messages: [{ id: "a", role: "user", text: "hi" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg");
  await page.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = c.height = 8;
    const blob = await new Promise(r => c.toBlob(r, "image/png"));
    const dt = new DataTransfer(); dt.items.add(new File([blob], "shot.png", { type: "image/png" }));
    document.querySelector("#input").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForSelector("#attachment:not([hidden])", { timeout: 5000 });
});

test("iPad input: a click anywhere in it types (no + menu), it spans the width, and ⌘+ / ⌘− / ⌘0 change text size", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", messages: [{ id: "a", role: "user", text: "hi" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, screen: { width: 1180, height: 820 } });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg");
  const box = await page.locator(".box").boundingBox();
  await page.mouse.click(box.x + box.width - 20, box.y + box.height / 2);
  assert.equal(await page.evaluate(() => document.activeElement.id), "input");
  assert.equal(await page.locator("#actions").isVisible(), false, "no upload menu");
  for (const k of ["a", "+", "Control+u"]) { await page.locator("#input").blur(); await page.keyboard.press(k); assert.equal(await page.locator("#actions").isVisible(), false, k + " opens no + menu on iPad"); }
  await page.locator("#input").focus();
  // brook 12-12: one line shares the row with + and send; the text area takes all the rest, and full width once it wraps.
  const free = () => page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(), box = r(".box"), shown = s => document.querySelector(s).getClientRects().length ? r(s).width : 0; return (box.width - 10 - shown("#attach") - shown("#send") - shown("#stop")) - r("#input").width; });
  assert.ok(await free() < 12, "one line: the text area fills the row beside + and send, so words do not wrap early: " + await free());
  await page.locator("#input").fill("a\nb");
  const w = await page.evaluate(() => document.querySelector("#input").getBoundingClientRect().width / document.querySelector(".box").getBoundingClientRect().width);
  assert.ok(w > 0.95, "two lines: the text area fills the line: " + w);
  await page.locator("#input").fill("");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#input")).fontSize), "14px", "one font size, the theme's 14px on iPad too (brook 12-04)");
  await page.keyboard.press("Meta+=");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#input")).fontSize), "15px", "⌘+ steps the one size");
  await page.keyboard.press("Meta+-");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#input")).fontSize), "14px");
});

test("⌘⇧X snip: drag a box, only the picture is attached; the message box holds just its label (brook 11-05, 12-12)", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", messages: [{ id: "a", role: "user", text: "hi" }, { id: "b", role: "assistant", text: "Point at this reply" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1";  });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg.assistant");
  const r = await page.locator("#messages .msg.assistant").boundingBox();
  await page.keyboard.press("Meta+Shift+X");
  await page.mouse.move(r.x - 5, r.y - 5); await page.mouse.down(); await page.mouse.move(r.x + r.width + 5, r.y + r.height + 5, { steps: 4 }); await page.mouse.up();
  await page.waitForSelector("#attachment:not([hidden])", { timeout: 5000 });
  assert.equal(await page.locator("#snipLayer").count(), 0, "overlay gone");
  assert.equal(await page.locator("#input").inputValue(), "[Image #1] ");
});

test("iPad input behaves like Pi's editor: ↑/↓ browse earlier prompts, ⌃C clears, ⇧Tab cycles thinking", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  const actions = [];
  hub.onAction?.((a) => actions.push(a));
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", thinking: "low", thinkingLevels: ["off", "low", "high"], messages: [{ id: "a", role: "user", text: "first ask" }, { id: "b", role: "assistant", text: "ok" }, { id: "c", role: "user", text: "second ask" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg");
  await page.locator("#input").focus();
  await page.keyboard.press("ArrowUp");
  assert.equal(await page.locator("#input").inputValue(), "second ask");
  await page.keyboard.press("ArrowUp");
  assert.equal(await page.locator("#input").inputValue(), "first ask");
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown");
  assert.equal(await page.locator("#input").inputValue(), "", "back to the empty draft");
  await page.keyboard.type("some draft");
  await page.keyboard.press("Control+c");
  assert.equal(await page.locator("#input").inputValue(), "");
  const req = page.waitForRequest((r) => r.url().includes("/action") && r.method() === "POST");
  await page.keyboard.press("Shift+Tab");
  assert.deepEqual(JSON.parse((await req).postData()), { action: "thinking", value: "high" });
});

test("iPad footer keeps temporary status (jobs, waits) out of the footer", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", screen: screenRows({ status: statusPart("Waiting on minara, 2 background jobs running") }), footer: { work: "2 jobs", waits: "minara", metrics: "CH 70%", status: "Waiting on minara, 2 background jobs running" }, messages: [{ id: "a", role: "user", text: "hi" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  // brook 12-03: the wait rides the one strip under the messages, never the spinner row.
  await page.waitForFunction(() => /minara/.test(document.querySelector("#wsStrip")?.textContent || ""));
  assert.doesNotMatch(await page.locator("#thinking").textContent(), /minara/);
  const text = await page.locator("#piFooter").innerText();
  assert.ok(text.includes("CH 70%"));assert.ok(!/minara|2 jobs/.test(text), "temporary status left the footer");
});

test("iPad: typing anywhere goes straight into the message box, and Enter clears it at once (before the Mac answers)", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", messages: [{ id: "a", role: "user", text: "hi" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg");
  await page.evaluate(() => document.activeElement?.blur());
  await page.locator("#messages").click();
  await page.keyboard.type("hello there");
  assert.equal(await page.locator("#input").inputValue(), "hello there");
  await page.route("**/prompt", async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  assert.equal(await page.locator("#input").inputValue(), "", "box empties right away");
});

test("⌥↓/⌥↑ scroll the chat a page while typing in the box", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  const messages = Array.from({ length: 40 }, (_, i) => ({ id: "m" + i, role: i % 2 ? "assistant" : "user", text: "line " + i + " ".padEnd(200, "x") }));
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", messages }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg");
  await page.locator("#input").focus();
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => document.getElementById("chat").scrollTop);
  await page.keyboard.press("Alt+ArrowUp");
  await page.waitForTimeout(700);
  assert.ok(await page.evaluate(() => document.getElementById("chat").scrollTop) < before - 200);
  assert.equal(await page.evaluate(() => document.activeElement.id), "input");
});

test("a long multi-line draft keeps the line being typed in view", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", messages: [{ id: "a", role: "user", text: "hi" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg");
  await page.locator("#input").focus();
  for (let i = 0; i < 16; i++) { await page.keyboard.type("line " + i); await page.keyboard.press("Shift+Enter"); }
  await page.keyboard.type("last");
  assert.ok(await page.evaluate(() => { const i = document.getElementById("input"); return i.scrollTop + i.clientHeight >= i.scrollHeight - 2; }), "caret line visible");
});

test("a message sent while Pi works shows as a dim 'Steering:' line, not a chat bubble; Esc stops Pi", async (t) => {
  const { chromium } = await import("playwright");
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "phi", cwd: "/tmp", busy: true, messages: [{ id: "a", role: "user", text: "hi" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.waitForSelector("#messages .msg");
  await page.locator("#input").focus();
  await page.route("**/prompt", () => {});
  await page.keyboard.type("also check tests");
  await page.keyboard.press("Enter");
  // The Steering rows sit in #steers below the chat, above the Working line (Pi's Mac dock order, 89c75f2).
  await page.waitForSelector("#steers .steer-line");
  assert.equal(await page.locator("#steers .steer-line").textContent(), "Steering: also check tests");
  assert.equal(await page.locator("#messages .msg.user .bubble", { hasText: "also check tests" }).count(), 0);
  const abort = page.waitForRequest((r) => r.url().includes("/abort"));
  await page.keyboard.press("Escape");
  await abort;
});

test("phone status row has no icon and no 'waiting: none' filler, like the Mac", async () => {
  const { remoteAppHtml: html } = await import("../../plugins/remote/web/build.ts");
  assert.ok(!html.includes("waiting: none"));
  assert.ok(!html.includes("⏳ waiting"));
});

