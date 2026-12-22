// Real Pi session + deployed relay acceptance. The model is scripted; no private transcript leaves this fixture.
import { cloudflare } from "../plugins/remote/transports/cloudflare/index.ts";
import { cloudflareOrigin } from "../plugins/remote/transports/cloudflare/origin.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import registerRemote from "../plugins/remote/index.ts";
import { startRemoteHub } from "../plugins/remote/hub/remote-hub.ts";
import { readRemoteToken } from "../plugins/core/hub-paths.ts";
import { readRelayKey, startRemoteRelayAgent } from "../plugins/remote/transports/cloudflare/relay-agent.ts";
import { relayRoom, sealRelayFrame, openRelayFrame } from "../plugins/remote/transports/cloudflare/relay-agent.ts";
import { piSession, say } from "../tests/helpers/pi-session.mjs";

test("public relay delivers a phone prompt into the same Pi transcript", { timeout: 30_000 }, async t => {
  const relayOrigin = cloudflareOrigin();
  if (!relayOrigin) throw Error("Set remote.cloudflare.origin in ~/.phi/config.json (or PHI_REMOTE_RELAY_URL) before the hosted relay test");
  const dir = await mkdtemp(join(tmpdir(), "phi-relay-live-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const tokenPath = join(dir, "token"), relayKeyPath = join(dir, "key");
  // The session only connects; this script plays the phi-hub service (hub + relay agent).
  const hubToken = await readRemoteToken(tokenPath), hub = await startRemoteHub({ token: hubToken, port: 0 }), port = hub.port;
  { const agent = startRemoteRelayAgent({ origin: relayOrigin, secret: await readRelayKey(relayKeyPath), localBase: `http://127.0.0.1:${port}`, localToken: hubToken }); agent.ready.catch(() => {}); t.after(() => { agent.stop(); return hub.close(); }); }
  const h = await piSession(t, ({ context }) => say(`echo: ${context.messages.at(-1).content.map(p => p.text).join("")}`), {
    tools: [], extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [cloudflare({ origin: relayOrigin }, relayKeyPath)] })],
  });
  await h.session.prompt("/rc");
  const secret = (await readFile(relayKeyPath, "utf8")).trim();
  const socket = new WebSocket(relayOrigin.replace(/^https:/, "wss:") + `/socket/${relayRoom(secret)}/phone`, { headers: { origin: relayOrigin } });
  t.after(() => socket.close());
  const frames = [], signals = [];
  const waitFor = async predicate => {
    for (let i = 0; i < 100; i++) {
      const result = frames.find(predicate); if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail("Encrypted phone frame did not arrive");
  };
  socket.onmessage = e => { try { const signal = JSON.parse(e.data).signal; if (signal) signals.push(signal); else frames.push(openRelayFrame(secret, String(e.data))); } catch {} };
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Phone connection timed out")), 10_000);
    socket.onopen = () => { clearTimeout(timer); resolve(); };
    socket.onerror = error => { clearTimeout(timer); reject(error); };
  });
  socket.send(sealRelayFrame(secret, { kind: "hello" }));
  await waitFor(m => m.kind === "event" && m.event === "sessions" && m.data.some(s => s.id === h.session.sessionManager.getSessionId()));
  await h.session.prompt("from terminal");
  await h.until(() => h.settledCount() >= 1);
  const id = h.session.sessionManager.getSessionId();
  await waitFor(m => m.kind === "event" && m.event === "session" && m.data.id === id && m.data.messages.some(x => x.text === "echo: from terminal"));
  const request = sealRelayFrame(secret, { kind: "request", id: "phone-1", path: `/api/sessions/${id}/prompt`, method: "POST", body: JSON.stringify({ text: "from phone" }) });
  socket.send(request);
  assert.equal((await waitFor(m => m.kind === "response" && m.id === "phone-1")).status, 202);
  await h.until(() => h.settledCount() >= 2);
  await waitFor(m => m.kind === "event" && m.event === "session" && m.data.id === id && m.data.messages.some(x => x.text === "echo: from phone"));
  assert.ok(h.session.messages.some(m => m.role === "user" && m.content.some?.(p => p.text === "from phone")));
  socket.send(request); // A relay replay must not deliver a second prompt.
  await waitFor(() => frames.filter(m => m.kind === "response" && m.id === "phone-1").length >= 2);
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(h.session.messages.filter(m => m.role === "user" && m.content.some?.(p => p.text === "from phone")).length, 1);
  console.log("PASS public relay → same live Pi conversation, with an encrypted reply back to the phone client");
});
