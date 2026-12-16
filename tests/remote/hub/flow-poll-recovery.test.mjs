// @area ui-phone @speed commit
// @passes-on-base moved from flow-remote.test.mjs; this fixes a race in the test harness, not production behavior
import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const token = "t".repeat(32);
const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };

// 2026-12-16: "reproduce/fix and only unquarantine with evidence". A later GET can reach the hub first.
test("remote hub recovers from replaced and closed agent polls without breaking phone sends", async (t) => {
  const hub = await startRemoteHub({ token, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "demo", messages: [] }) });
  const pendingPoll = () => new Promise(resolve => {
    hub.server.once("request", (_req, res) => {
      // The /next handler installs its response close listener after registering the waiter.
      res.once("newListener", event => {
        assert.equal(event, "close");
        resolve(res);
      });
    });
  });
  const firstReady = pendingPoll();
  const first = fetch(`${base}/agent/s1/next`, { headers: auth });
  await firstReady;
  const second = fetch(`${base}/agent/s1/next`, { headers: auth });
  assert.deepEqual(await (await first).json(), { prompts: [] });
  const posted = await fetch(`${base}/api/sessions/s1/prompt`, { method: "POST", headers: auth, body: JSON.stringify({ text: "from phone" }) });
  assert.equal(posted.status, 202);
  assert.deepEqual(await (await second).json(), { prompts: [{ text: "from phone", images: [], brook: true }] });
  const third = new AbortController();
  const thirdReady = pendingPoll();
  const stale = fetch(`${base}/agent/s1/next`, { headers: auth, signal: third.signal });
  const closed = once(await thirdReady, "close");
  third.abort();
  await assert.rejects(stale, { name: "AbortError" });
  await closed;
  const again = await fetch(`${base}/api/sessions/s1/prompt`, { method: "POST", headers: auth, body: JSON.stringify({ text: "again" }) });
  assert.equal(again.status, 202);
  assert.deepEqual(await (await fetch(`${base}/agent/s1/next`, { headers: auth })).json(), { prompts: [{ text: "again", images: [], brook: true }] });
});
