// @area ui-phone @speed pr
// @passes-on-base tools 2026-12-27: only drops the deleted /v2/ page and its ?outputs=1 field; what it checks on / is unchanged
import "../helpers/hermetic.mjs";
import { startRemoteHub } from "../../plugins/remote/hub/remote-hub.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { Script } from "node:vm";
import { matchSessionRoute, sessionRoutes, sessionRouteScript } from "../../plugins/remote/api/session-routes.ts";
import { remoteAppHtml } from "../../plugins/remote/web/build.ts";

const web = new URL("../../plugins/remote/web/", import.meta.url);
const hub = readFileSync(new URL("../../plugins/remote/hub/remote-hub.ts", import.meta.url), "utf8");

function browserKeys(source) {
  return [...new Set([...source.matchAll(/(?:sessionApi|sessionPath|fileApi)\('([\w]+)'/g)].map(match => match[1]))].sort();
}

test("owned session routes have hub handlers and browser consumers, not parallel literals", () => {
  const source = readdirSync(web, { recursive: true }).filter(name => name.endsWith(".ts"))
    .map(name => readFileSync(new URL(name, web), "utf8")).join("\n");
  assert.doesNotMatch(source, /['"`]\/api\/sessions(?:\/|['"`])/);
  assert.doesNotMatch(hub.replace(/^\s*\/\/.*$/gm, ""), /\/api(?:\\?\/)sessions/);
  const implemented = [...hub.matchAll(/\broute\("(\w+)"\)|\[("[\w", ]+")\] as const\)\.find\(k => route\(k\)\)/g)]
    .flatMap(([, id, keys]) => id ?? [...keys.matchAll(/"(\w+)"/g)].map(m => m[1]));
  assert.deepEqual(implemented.sort(), Object.keys(sessionRoutes).sort());
  const expected = Object.keys(sessionRoutes).filter(key => !["list", "upload"].includes(key)).sort();
  assert.deepEqual(browserKeys(source), expected);
  for (const key of ["files", "source", "thumb"]) {
    const withoutCaller = source.replaceAll(`fileApi('${key}'`, "removed(");
    assert.deepEqual(browserKeys(withoutCaller), expected.filter(route => route !== key), `${key} must disappear when its actual caller is removed`);
  }
});

test("the page emits the same route methods and encoded parameters as the hub", () => {
  assert.ok(remoteAppHtml.includes(sessionRouteScript));
  const build = new Script(`${sessionRouteScript}\n({sessionPath, sessionApi})`).runInNewContext({ api: (path, opts) => [path, opts.method] });
  for (const [key, [method, pattern]] of Object.entries(sessionRoutes)) {
    const parts = [...pattern.matchAll(/:(\w+)/g)].map(([, param]) => param === "hash" ? "a".repeat(64) : "x/y ü");
    const path = build.sessionPath(key, ...parts);
    assert.deepEqual([...matchSessionRoute(key, method, path)].slice(1).map(decodeURIComponent), parts);
    assert.equal(matchSessionRoute(key, method === "GET" ? "POST" : "GET", path), null);
    assert.deepEqual([...build.sessionApi(key, parts, "?after=1")], [path + "?after=1", method]);
  }
});

test("hub dispatch keeps authorization, query selectors, and encoded session IDs", async t => {
  const token = "r".repeat(32), server = await startRemoteHub({ token, port: 0, transports: [], plugins: [] });
  t.after(() => server.close());
  const root = `http://127.0.0.1:${server.port}`, id = encodeURIComponent("test/ü");
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  assert.equal((await fetch(`${root}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ id: "test/ü", name: "fixture", messages: [] }) })).status, 200);
  const url = `${root}/api/sessions/${id}?tool=nope`;
  assert.equal((await fetch(url)).status, 401);
  assert.deepEqual(await (await fetch(url, { headers })).json(), { error: "tool not found" });
  assert.equal((await fetch(url, { headers, method: "POST" })).status, 404);
  assert.equal((await fetch(`${root}/api/sessions/${id}/abort`, { headers })).status, 404);
  assert.equal((await fetch(`${root}/api/sessions/${id}/abort`, { headers, method: "POST", body: "{}" })).status, 202);
});
