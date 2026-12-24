// @area ui-phone @speed pr
// The board stream may redraw the sidebar when grouping changes. Unchanged rows keep their DOM nodes. A change that moves no session
// between groups keeps the order; a session that becomes a meta session is a group of its own, above the no-group sessions,
// and the other groups' rows stay together in their order (brook 12-14: no-group sessions come after every group).
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { groupsHub } from "../../../plugins/remote/hub/groups.ts";

const dir = mkdtempSync(join(tmpdir(), "phi-sidebar-groups-"));
const token = "g".repeat(32), browser = useBrowser(), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const sessions = [
  ["S-meta", "tools", "/w/tools", { role: "meta" }],
  ["S-phi", "phi", "/w/tools/phi", { parent: "S-meta" }],
  ["S-hub", "hub", "/w/hub", {}],
];
let hub, base;
const put = (id, name, cwd, extra = {}) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name, named: true, cwd, busy: false, messages: [], ...extra }) });
test.before(async () => {
  hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock"), plugins: [groupsHub({ phiHome: dir, tickMs: 40 })] });
  base = `http://127.0.0.1:${hub.port}`;
  for (const [id, name, cwd, extra] of sessions) await put(id, name, cwd, extra);
});
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {}); await hub.close(); });

test("groups stream dedupes equal boards and preserves unchanged sidebar nodes", async t => {
  const page = await newPage(t, { viewport: { width: 1920, height: 1080 }, colorScheme: "dark" });
  await page.addInitScript(() => {
    window.__groupsFrames = 0;
    window.__groupsHashes = [];
    const Native = window.EventSource;
    window.EventSource = class extends Native {
      addEventListener(type, listener, options) {
        if (type !== "groups") return super.addEventListener(type, listener, options);
        return super.addEventListener(type, event => { window.__groupsFrames++; window.__groupsHashes.push(event.data); listener(event); }, options);
      }
    };
  });
  await page.goto(`${base}/v1/#token=${token}`);
  await page.waitForFunction(() => document.querySelector('#sessions [data-id="S-phi"]'));
  const snap = () => page.evaluate(() => {
    const nodes = [...document.querySelectorAll("#sessions [data-key]")];
    const prior = window.__sidebarNodes ?? new Map();
    const current = new Map(nodes.map(node => [node.dataset.key, node]));
    const same = [...current].filter(([key, node]) => prior.get(key) === node).map(([key]) => key);
    window.__sidebarNodes = current;
    return { keys: nodes.map(node => node.dataset.key), same, frames: window.__groupsFrames, hashes: window.__groupsHashes.length };
  });
  const first = await snap();
  await put("S-hub", "hub", "/w/hub");
  await new Promise(resolve => setTimeout(resolve, 160));
  const equal = await snap();
  assert.equal(equal.frames, first.frames, "an equal board does not publish another groups event");
  assert.deepEqual(equal.keys, first.keys, "an equal board keeps sidebar order");

  const tabs = keys => keys.filter(key => key.startsWith("tab:"));
  assert.deepEqual(tabs(first.keys), ["tab:S-meta", "tab:S-phi", "tab:S-hub"], "the group, then the no-group session");
  await put("S-hub", "hub", "/w/hub", { busy: true });
  await page.waitForFunction(n => window.__groupsFrames > n, equal.frames);
  const busy = await snap();
  assert.deepEqual(tabs(busy.keys), tabs(first.keys), "a change that moves no session keeps the order");

  await put("S-hub", "hub", "/w/hub", { role: "meta" });
  await page.waitForFunction(() => document.querySelector('#sessions .head[data-key="tab:S-hub"]'));
  const changed = await snap();
  assert.ok(changed.frames > first.frames, "a changed board publishes a groups event");
  assert.deepEqual(tabs(changed.same).filter(key => key !== "tab:S-hub").sort(), ["tab:S-meta", "tab:S-phi"], "unchanged rows keep their DOM nodes");
  const order = tabs(changed.keys);
  assert.equal(order.length, 3, "no row lost or doubled");
  assert.equal(order.indexOf("tab:S-phi"), order.indexOf("tab:S-meta") + 1, "the other group's rows stay together, in order");
});
