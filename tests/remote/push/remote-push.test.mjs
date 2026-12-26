// @area relay/pins @speed pr
// @passes-on-base 12-26 gate flake: the presence test drives the clock, the on-screen test waits for the send itself; same behaviour checked
// @passes-on-base timing fix (wait for the event, not a fixed window); the behavior is unchanged
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createPushSender, encryptPushPayload } from "../../../plugins/remote/push/remote-push.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { flat } from "../../helpers/session-read.mjs";

const hmac = (k, d) => createHmac("sha256", k).update(d).digest();
// A phone-side subscription and the RFC 8291 decryption a browser performs.
const phone = () => {
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys(); const auth = randomBytes(16);
  const sub = { endpoint: "https://push.example/abc", keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } };
  const decrypt = body => {
    const salt = body.subarray(0, 16), idlen = body[20], asPublic = body.subarray(21, 21 + idlen), data = body.subarray(21 + idlen);
    const ikm = hmac(hmac(auth, ecdh.computeSecret(asPublic)), Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), asPublic, Buffer.from([1])]));
    const prk = hmac(salt, ikm);
    const d = createDecipheriv("aes-128-gcm", hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16), hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12));
    d.setAuthTag(data.subarray(-16));
    const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
    assert.equal(plain.at(-1), 2, "last-record delimiter");
    return JSON.parse(plain.subarray(0, -1).toString());
  };
  return { sub, decrypt };
};

test("push payloads decrypt on the phone and carry a valid VAPID signature", async t => {
  const dir = await mkdtemp(join(tmpdir(), "phi-push-")); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const sent = [];
  const sender = createPushSender(join(dir, "push.json"), { fetch: async (url, init) => { sent.push({ url, init }); return new Response(null, { status: 201 }); } });
  const p = phone();
  await sender.subscribe(p.sub);
  await sender.notify({ title: "workspace", body: "Pi finished", session: "s1" });
  assert.equal(sent.length, 1);
  assert.deepEqual(p.decrypt(Buffer.from(sent[0].init.body)), { title: "workspace", body: "Pi finished", session: "s1" });
  const [, jwt, k] = sent[0].init.headers.authorization.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, await sender.publicKey());
  const [h, c, sig] = jwt.split(".");
  assert.equal(JSON.parse(Buffer.from(c, "base64url")).aud, "https://push.example");
  const pub = Buffer.from(k, "base64url");
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") }, format: "jwk" });
  assert.ok(verify("sha256", Buffer.from(`${h}.${c}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")));
  assert.equal((await stat(join(dir, "push.json"))).mode & 0o777, 0o600, "keys are private");
});

test("expired phone subscriptions are dropped", async t => {
  const dir = await mkdtemp(join(tmpdir(), "phi-push-")); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const sender = createPushSender(join(dir, "push.json"), { fetch: async () => new Response(null, { status: 410 }) });
  await sender.subscribe(phone().sub);
  await sender.notify({ title: "x", body: "y" });
  assert.equal(await sender.count(), 0);
});

test("the hub notifies only when a turn ends (Pi waits for you), not on background jobs, without message text", async t => {
  const notes = [];
  const push = { publicKey: async () => "k", count: async () => 1, subscribe: async () => {}, notify: async m => { notes.push(m); } };
  const token = "t".repeat(40);
  const hub = await startRemoteHub({ token, port: 0, push, macIdleMs: () => Infinity }); t.after(() => hub.close());
  const put = body => fetch(`http://127.0.0.1:${hub.port}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ id: "s1", name: "workspace", cwd: "/w", ...body }) });
  const job = state => ({ role: "assistant", text: "", background: { id: 3, state, command: "npm test" } });
  await put({ busy: true, messages: [{ role: "user", text: "secret plan" }] });
  await put({ busy: true, messages: [{ role: "user", text: "secret plan" }, job("running")] });
  assert.equal(notes.length, 0, "starting work is not a notification");
  await put({ busy: true, messages: [{ role: "user", text: "secret plan" }, job("failed")] });
  await put({ busy: false, messages: [{ role: "user", text: "secret plan" }, job("failed"), { role: "assistant", text: "secret answer" }] });
  await put({ busy: false, messages: [{ role: "user", text: "secret plan" }, job("failed"), { role: "assistant", text: "secret answer" }] });
  assert.deepEqual(notes.map(n => n.body), ["Pi finished"]);
  assert.ok(notes.every(n => n.session === "s1" && n.title === "workspace"));
  assert.ok(!JSON.stringify(notes).includes("secret"), "no message text in notifications");
});

test("no notification when Pi goes idle only to wait for its own background jobs", async t => {
  const notes = [];
  const push = { publicKey: async () => "k", count: async () => 1, subscribe: async () => {}, notify: async m => { notes.push(m); } };
  const token = "t".repeat(40);
  const hub = await startRemoteHub({ token, port: 0, push, macIdleMs: () => Infinity }); t.after(() => hub.close());
  const put = body => fetch(`http://127.0.0.1:${hub.port}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ id: "s1", name: "w", cwd: "/", messages: [], ...body }) });
  await put({ busy: true }); await put({ busy: false, waiting: 1 });
  assert.equal(notes.length, 0, "still waiting on a job: Brook is not needed");
  await put({ busy: true }); await put({ busy: false, waiting: 0 });
  assert.deepEqual(notes.map(n => n.body), ["Pi finished"]);
  const list = await (await fetch(`http://127.0.0.1:${hub.port}/api/sessions`, { headers: { authorization: `Bearer ${token}` } })).json();
  assert.equal(list.sessions?.[0]?.waiting ?? list[0]?.waiting, 0);
});

test("a waiting question notifies once and can be answered from the phone", async t => {
  const notes = [];
  const push = { publicKey: async () => "k", count: async () => 1, subscribe: async () => {}, notify: async m => { notes.push(m); } };
  const token = "t".repeat(40);
  const hub = await startRemoteHub({ token, port: 0, push, macIdleMs: () => Infinity }); t.after(() => hub.close());
  const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const put = body => fetch(`http://127.0.0.1:${hub.port}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ id: "s1", name: "w", cwd: "/", messages: [], busy: true, ...body }) });
  const act = body => fetch(`http://127.0.0.1:${hub.port}/api/sessions/s1/action`, { method: "POST", headers: auth, body: JSON.stringify(body) });
  await put({});
  assert.equal((await act({ action: "answer", value: "Yes" })).status, 400, "no question waiting");
  const q = { id: "call_1", question: "Allow?", options: [{ label: "Yes" }, { label: "No" }] };
  await put({ question: q }); await put({ question: q });
  assert.deepEqual(notes.map(n => n.body), ["Pi has a question"], "one notification per question, while busy");
  assert.equal((await act({ action: "answer", value: "Yes" })).status, 202);
  const next = await (await fetch(`http://127.0.0.1:${hub.port}/agent/s1/next`, { headers: auth })).json();
  assert.deepEqual(next.prompts, [{ action: "answer", value: "Yes" }]);
});

test("no notification to a phone that has Phi on screen; it resumes once the phone leaves", async t => {
  const dir = await mkdtemp(join(tmpdir(), "phi-push-")); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const sent = [];
  const sender = createPushSender(join(dir, "push.json"), { fetch: async url => { sent.push(url); return new Response(null, { status: 201 }); } });
  // tools 2026-12-26: a push is encrypted before it is sent. The hub starts it before it answers the update, so the test waits
  // for that work itself, not 50 ms.
  const sending = [], push = { ...sender, notify: (...a) => { const p = sender.notify(...a); sending.push(p); return p; } };
  const p = phone(); await push.subscribe(p.sub);
  const token = "t".repeat(40);
  const hub = await startRemoteHub({ token, port: 0, push, macIdleMs: () => Infinity }); t.after(() => hub.close());
  const req = (path, body) => fetch(`http://127.0.0.1:${hub.port}${path}`, { method: body.id ? "PUT" : "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  const turn = async () => { await req("/agent/s1", { id: "s1", name: "w", cwd: "/", busy: true, messages: [] }); await req("/agent/s1", { id: "s1", name: "w", cwd: "/", busy: false, messages: [] }); await Promise.all(sending); };
  await turn();
  assert.equal(sent.length, 1, "notifies while Phi is not open");
  await req("/api/push", { presence: "visible", endpoint: p.sub.endpoint });
  await turn();
  assert.equal(sent.length, 1, "silent while Phi is on screen");
  await req("/api/push", { presence: "hidden", endpoint: p.sub.endpoint });
  await turn();
  assert.equal(sent.length, 2, "notifies again after leaving Phi");
});

test("a turn finishing after the phone left Phi without a hidden report still notifies", async t => {
  const notes = [];
  const push = { publicKey: async () => "k", count: async () => 1, subscribe: async () => {}, notify: async (m, skip = () => false) => { if (!skip("https://push.example/abc")) notes.push(m); } };
  const token = "t".repeat(40);
  // tools 2026-12-26: a report was good for 200 ms here, and on a busy runner the first refresh came later than that: the hub
  // was right to push. Now the time is the real one (a report every 10 s, good for 25 s) and passes only when the test says so.
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  const pass = ms => t.mock.timers.tick(ms);
  const hub = await startRemoteHub({ token, port: 0, push, macIdleMs: () => Infinity, presenceMs: 25_000 }); t.after(() => hub.close());
  const req = (path, body) => fetch(`http://127.0.0.1:${hub.port}${path}`, { method: body.id ? "PUT" : "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  const turn = async () => { await req("/agent/s1", { id: "s1", name: "w", cwd: "/", busy: true, messages: [] }); await req("/agent/s1", { id: "s1", name: "w", cwd: "/", busy: false, messages: [] }); };
  const visible = () => req("/api/push", { presence: "visible", endpoint: "https://push.example/abc" });
  // Brook sends from the phone, then switches apps; iOS suspends Phi before "hidden" is sent.
  await visible(); pass(10_000);
  await turn(); pass(14_000);
  assert.equal(notes.length, 0, "held back while the last report says Phi is on screen");
  pass(2_000);
  assert.deepEqual(notes.map(n => n.body), ["Pi finished"], "sent once the stale presence expires");
  // Actually reading Phi: presence keeps being refreshed, so the held push is dropped.
  await visible();
  await turn();
  for (let i = 0; i < 6; i++) { pass(10_000); await visible(); }
  assert.equal(notes.length, 1, "no notification while Brook is reading Phi");
});

test("encryption matches the RFC 8291 example byte for byte", () => {
  const as = createECDH("prime256v1"); as.setPrivateKey(Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url")); // ggignore: RFC 8291 Appendix A public known-answer test vector, not a real secret
  const out = encryptPushPayload({ endpoint: "https://x", keys: { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" } }, "When I grow up, I want to be a watermelon", Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"), as);
  assert.equal(out.toString("base64url"), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

// Rule (brook 11-17, simplification step 3): 'one behaviour on Mac or away; only notifications differ'. Sessions carry
// no Mac/phone origin; a turn end or question pushes unless brook is at the Mac (keyboard/mouse in the last 5 min).
test("11-17 brook: 'one behaviour on Mac or away; only notifications differ': push depends on Mac use only, never on where the turn started", async t => {
  const notes = [];
  const push = { publicKey: async () => "k", count: async () => 1, subscribe: async () => {}, notify: async m => { notes.push(m); } };
  let idleMs = 1_000;
  const token = "t".repeat(40);
  const hub = await startRemoteHub({ token, port: 0, push, macIdleMs: () => idleMs }); t.after(() => hub.close());
  const put = body => fetch(`http://127.0.0.1:${hub.port}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ id: "s1", name: "w", cwd: "/", messages: [], ...body }) });
  const turn = async origin => { await put({ busy: true, origin }); await put({ busy: false, origin }); };
  const q = { id: "call_1", question: "Allow?", options: [{ label: "Yes" }] };
  await turn("mac"); await turn("phone");
  await put({ busy: true, question: q });
  assert.equal(notes.length, 0, "brook at the Mac: no push, whoever started the turn");
  const s = await (await fetch(`http://127.0.0.1:${hub.port}/api/sessions/s1?after=0&all=1`, { headers: { authorization: `Bearer ${token}` } })).json().then(flat).catch(() => ({}));
  assert.equal(s.origin, undefined, "no origin is kept");
  idleMs = 10 * 60_000;
  await turn("mac");
  await turn();
  assert.deepEqual(notes.map(n => n.body), ["Pi finished", "Pi finished"], "brook away: push for every turn end");
});

test("the session list carries the next background health check for the phone", async t => {
  const push = { publicKey: async () => "k", count: async () => 1, subscribe: async () => {}, notify: async () => {} };
  const token = "t".repeat(40);
  const hub = await startRemoteHub({ token, port: 0, push, macIdleMs: () => Infinity }); t.after(() => hub.close());
  const put = body => fetch(`http://127.0.0.1:${hub.port}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ id: "s1", name: "w", cwd: "/", messages: [], ...body }) });
  const at = Date.UTC(2026, 9, 11, 7, 30);
  await put({ busy: false, waiting: 1, nextLook: at });
  const list = async () => { const j = await (await fetch(`http://127.0.0.1:${hub.port}/api/sessions`, { headers: { authorization: `Bearer ${token}` } })).json(); return j.sessions?.[0] ?? j[0]; };
  assert.equal((await list()).nextLook, at);
  await put({ busy: false, waiting: 1, nextLook: "junk" });
  assert.equal((await list()).nextLook, undefined, "invalid values are dropped");
});

test("sidebar links come from a local file, only http(s), and the relay allows the route", async t => {
  const { mkdtemp, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { relayAllowed } = await import("../../../plugins/remote/transports/cloudflare/relay-agent.ts");
  const dir = await mkdtemp(join(tmpdir(), "links-"));
  const linksPath = join(dir, "links.json");
  await writeFile(linksPath, JSON.stringify([{ label: "Book", url: "https://decision.example/" }, { label: "Bad", url: "javascript:alert(1)" }, { label: "", url: "https://x" }]));
  const token = "t".repeat(40);
  const hub = await startRemoteHub({ token, port: 0, linksPath }); t.after(() => hub.close());
  const get = async () => (await fetch(`http://127.0.0.1:${hub.port}/api/links`, { headers: { authorization: `Bearer ${token}` } })).json();
  assert.deepEqual(await get(), [{ label: "Book", url: "https://decision.example/" }]);
  assert.ok(relayAllowed("/api/links", "GET"));
  assert.ok(!relayAllowed("/api/links", "POST"));
});
