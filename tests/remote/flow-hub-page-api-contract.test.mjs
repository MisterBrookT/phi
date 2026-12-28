// @area ui-phone @speed pr
// @passes-on-base nightly 12-25: only this test's route list was behind (term/history, #253); the code on the base is right
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { Script } from "node:vm";
import { matchPageRoute, pageRoutes, pageRouteScript, sessionRouteScript } from "../../plugins/remote/api/session-routes.ts";

const root = new URL("../../plugins/remote/", import.meta.url);
const src = file => readFileSync(new URL(file, root), "utf8");
const delegated = /^\/api\/(?:accounts\/signin(?:\/|$)|behavior$|here$|phone-link$|port-ticket$|term\/(?:history|open-session|tabs|ws)(?:\/|$))/;
test("the remaining hub contract has handlers and browser literals remain only for delegated routes", () => {
  const routers = ["hub/remote-hub.ts", "hub/code-server.ts", "hub/accounts.ts", "hub/gateway.ts", "hub/groups.ts", "hub/inspector-routes.ts", "hub/model-roles.ts", "hub/open-quickly.ts", "hub/settings-routes.ts", "mac/mac-controls.ts"];
  const implemented = new Set(routers.flatMap(file => [...src(file).matchAll(/\b(?:page|matchPageRoute)\("(\w+)"/g)].map(m => m[1])));
  assert.deepEqual([...implemented].sort(), Object.keys(pageRoutes).sort());
  const files = readdirSync(new URL("web/", root), { recursive: true }).filter(file => file.endsWith(".ts"));
  const literals = files.flatMap(file => [...src(`web/${file}`).matchAll(/['"](\/api\/[\w/-]+)(?:['"?])/g)].map(m => m[1]));
  assert.deepEqual([...new Set(literals.filter(path => !delegated.test(path)))], []);
  for (const [, path] of Object.values(pageRoutes)) assert.equal(delegated.test(path), false, path);
  // brook 12-27 (a separate address for Mac pages): the page asks the Mac's relay agent for a ticket, not the hub, so no route table covers it.
  const agent = src("transports/cloudflare/relay-agent.ts");
  for (const path of ["/api/phone-link", "/api/port-ticket"]) assert.ok(literals.includes(path) && agent.includes(`message.path === "${path}" && message.method === "POST"`), `${path}: asked by the page, answered by the relay agent`);
});

test("emitted routes enforce methods; ping stays before auth and all other contracts follow it", () => {
  const source = src("hub/remote-hub.ts"), auth = source.indexOf('error: "unauthorized"');
  assert.ok(auth > 0);
  assert.deepEqual([...source.slice(0, auth).matchAll(/\bpage\("(\w+)"/g)].map(m => m[1]), ["getPing", "optionsPing"]);
  const paths = new Script(`${pageRouteScript}\n${sessionRouteScript}\n({pagePath,pageApi})`).runInNewContext({ api: (path, opts) => [path, opts.method] });
  for (const [key, [method, shape]] of Object.entries(pageRoutes)) {
    const parts = shape.includes(":") ? ["dir/a ü"] : [];
    const path = paths.pagePath(key, ...parts);
    assert.deepEqual([...matchPageRoute(key, method, path)].slice(1).map(decodeURIComponent), parts);
    assert.equal(matchPageRoute(key, method === "GET" ? "POST" : "GET", path), null);
    assert.deepEqual([...paths.pageApi(key, parts, "?q=1")], [path + "?q=1", method]);
  }
});
