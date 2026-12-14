// @area relay/pins @speed commit
// brook 11-17: "my goal is that when i worked on my ipad or iphone, even if i ship the new feature, my working not
// interupted. Instead, it just switched to new one without no relay." and "green blue is necessary, like when blue one is
// okay, then switch the old one to green one like within 1 seconds." The domain is a tiny router (worker/router/); the page
// and sockets live in two slot Workers; KV `live` picks the slot; a deploy updates the idle slot, checks it, then flips.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const req = (path, init = {}) => new Request("https://rc.test" + path, init);
function env(live) {
  const seen = [];
  const slot = name => ({ fetch: r => { seen.push({ name, url: r.url, live: r.headers.get("x-phi-live") }); return new Response(name); } });
  return { seen, LIVE: { get: async k => (k === "live" ? live.value : null) }, BLUE: slot("blue"), GREEN: slot("green") };
}

test("router: /slots names the live slot; pages go to the live slot; a socket's ?slot= picks its slot; phones keep the origin check", async () => {
  const { default: router, resetLiveCache } = await import("../../../../plugins/remote/transports/cloudflare/worker/router/index.ts");
  const live = { value: "blue" }, e = env(live);
  resetLiveCache();
  assert.deepEqual(await (await router.fetch(req("/slots"), e)).json(), { live: "blue", slots: ["blue", "green"] });
  for (const p of ["/", "/version", "/sw.js", "/icon.svg", "/manifest.webmanifest", "/pin/3300/"]) assert.equal(await (await router.fetch(req(p), e)).text(), "blue", p);
  assert.equal(e.seen.at(-1).live, "blue", "the slot learns which slot is live (x-phi-live) for /version");
  const room = "a".repeat(64), ws = { upgrade: "websocket", origin: "https://rc.test" };
  assert.equal(await (await router.fetch(req(`/socket/${room}/agent?slot=green`, { headers: ws }), e)).text(), "green");
  assert.equal(await (await router.fetch(req(`/socket/${room}/phone`, { headers: ws }), e)).text(), "blue", "no slot: the live one");
  assert.equal(await (await router.fetch(req(`/socket/${room}/phone?slot=red`, { headers: ws }), e)).text(), "blue", "unknown slot: the live one");
  assert.equal((await router.fetch(req(`/socket/${room}/phone`, { headers: { upgrade: "websocket", origin: "https://evil.test" } }), e)).status, 403);
  assert.equal((await router.fetch(req(`/socket/${room}/phone`), e)).status, 426);
  live.value = "green"; resetLiveCache();
  assert.equal(await (await router.fetch(req("/"), e)).text(), "green", "after the KV flip, new requests go to green");
  live.value = "junk"; resetLiveCache();
  assert.equal(await (await router.fetch(req("/"), e)).text(), "blue", "a bad KV value falls back to blue");
});

test("router: the live slot is re-read from KV within about a second", async () => {
  const { liveSlot, resetLiveCache } = await import("../../../../plugins/remote/transports/cloudflare/worker/router/index.ts");
  const live = { value: "blue" }, e = env(live);
  resetLiveCache();
  assert.equal(await liveSlot(e, 1000), "blue");
  live.value = "green";
  assert.equal(await liveSlot(e, 1500), "blue", "cached for under a second");
  assert.equal(await liveSlot(e, 2100), "green");
});

test("slot worker: the page embeds its slot; /version says build, slot and live", async () => {
  const { default: worker } = await import("../../../../plugins/remote/transports/cloudflare/worker/src/index.ts");
  const html = await (await worker.fetch(req("/"), { PHI_SLOT: "green" })).text();
  assert.match(html, /const PHI_SLOT="green"/);
  const v = await (await worker.fetch(req("/version", { headers: { "x-phi-live": "blue" } }), { PHI_SLOT: "green" })).json();
  assert.equal(v.slot, "green"); assert.equal(v.live, "blue"); assert.ok(v.build);
  assert.deepEqual(Object.keys(await (await worker.fetch(req("/version"), {})).json()), ["build"], "the old single relay answers as before");
});

test("wrangler configs: router keeps the domain's worker name and binds KV + both slots; slots are not on workers.dev", () => {
  const strip = s => JSON.parse(s.replace(/^\s*\/\/.*$/gm, ""));
  const router = strip(readFileSync(new URL("../../../../plugins/remote/transports/cloudflare/worker/router/wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(router.name, "pix-remote-relay");
  assert.equal(router.kv_namespaces[0].id, "71df97bbc477451b9275c5fe1bc3ed7f");
  assert.deepEqual(router.services.map(s => s.service), ["pix-relay-blue", "pix-relay-green"]);
  for (const c of ["blue", "green"]) {
    const s = strip(readFileSync(new URL(`../../../../plugins/remote/transports/cloudflare/worker/slot/wrangler.${c}.jsonc`, import.meta.url), "utf8"));
    assert.equal(s.name, `pix-relay-${c}`); assert.equal(s.workers_dev, false); assert.equal(s.vars.PHI_SLOT, c); assert.equal(s.main, "../src/index.ts");
  }
});

test("deploy plan: deploy the idle slot, check it through ?slot=, flip KV, check the served page; rollback flips back; router only when it changed", async () => {
  const { relayPlan } = await import("../../../../scripts/deploy-relay.mjs");
  const page = relayPlan({ relay: "/r/", scripts: "/s/", live: "blue", changed: ["plugins/remote/web/core/js/31-submit.ts"] });
  assert.equal(page.target, "green");
  assert.deepEqual(page.steps.map(s => s.name), ["deploy green", "check green", "flip to green", "served page"]);
  assert.match(page.steps[0].cmd, /wrangler deploy -c slot\/wrangler\.green\.jsonc/);
  assert.match(page.steps[1].cmd, /PHI_RELAY_SLOT=green .*phone -> relay -> Mac/);
  assert.match(page.steps[2].cmd, /kv key put --namespace-id 71df97bbc477451b9275c5fe1bc3ed7f live green --remote/);
  assert.match(page.rollback, /live blue --remote/);
  assert.ok(!page.steps.some(s => /router/.test(s.cmd)), "a page-only change never redeploys the router");
  const r = relayPlan({ relay: "/r/", scripts: "/s/", live: "green", changed: ["plugins/remote/transports/cloudflare/worker/router/index.ts"] });
  assert.equal(r.target, "blue"); assert.equal(r.steps[0].name, "router");
  assert.match(readFileSync(new URL("../../../../scripts/deploy-relay.mjs", import.meta.url), "utf8"), /"gate", "--checks", "phi"/, "still through the mk gate");
});

test("deploy checks can aim at one slot (PHI_RELAY_SLOT) without touching the live one", async () => {
  const { realChecks } = await import("../../../../scripts/deploy-gate.mjs");
  const urls = [];
  const realFetch = globalThis.fetch; globalThis.fetch = async u => { urls.push(String(u)); return new Response("<form class=\"composer\">"); };
  try { await realChecks({ origin: "https://rc.example", slot: "green" }).find(c => c.name === "relay page").run(); } finally { globalThis.fetch = realFetch; }
  assert.match(urls[0], /slot=green/);
});

test("Mac agent: one socket per slot when the router answers /slots; an old relay (404) keeps one plain socket", async () => {
  const { relaySlots } = await import("../../../../plugins/remote/transports/cloudflare/relay-agent.ts");
  assert.deepEqual(await relaySlots("https://rc.test", async () => new Response(JSON.stringify({ live: "blue", slots: ["blue", "green"] }))), ["blue", "green"]);
  assert.equal(await relaySlots("https://rc.test", async () => new Response("Not found", { status: 404 })), undefined);
  assert.equal(await relaySlots("https://rc.test", async () => { throw Error("offline"); }), undefined);
});

test("the page never reloads for a new build while in use: a send in flight, or touched in the last minute", async () => {
  const { pageUpdateScript } = await import("../../../../plugins/remote/web/remote-relay-web.ts");
  const run = ({ pending = 0, usedAgo = Infinity, back = false }) => {
    let reloads = 0, timer, now = 1e6; const doc = {}, win = {};
    const g = {
      PHI_BUILD: "old", Date: { now: () => now }, setInterval: f => { timer = f; },
      fetch: async () => ({ json: async () => ({ build: "new" }) }), location: { reload: () => reloads++ }, sessionStorage: {},
      relayPending: { size: pending },
      document: { visibilityState: "visible", activeElement: {}, getElementById: () => ({ value: "" }), addEventListener: (k, f) => { doc[k] = f; } },
      addEventListener: (k, f) => { win[k] = f; },
    };
    g.window = { phiLastUse: now + 31000 - usedAgo };
    new Function(...Object.keys(g), pageUpdateScript)(...Object.values(g));
    return async () => { now += 31000; if (back) { g.document.visibilityState = "hidden"; doc.visibilitychange(); g.document.visibilityState = "visible"; doc.visibilitychange(); } else timer(); await new Promise(r => setTimeout(r, 0)); return reloads; };
  };
  assert.equal(await run({ pending: 1 })(), 0, "a request in flight");
  assert.equal(await run({ usedAgo: 20_000 })(), 0, "touched 20 s ago");
  assert.equal(await run({ usedAgo: 20_000, back: true })(), 1, "coming back to the screen after being away reloads");
  assert.equal(await run({})(), 1, "idle: reloads");
});

// Rule: a deploy that cannot read /slots stops, nothing changed; there is no other deploy path (brook 11-17 root fix:
// the old single-Worker path replaced the router and cut every phone off from the Mac).
test("deploy-relay: unreadable /slots stops; no single-Worker path exists", async () => {
	const { readFileSync } = await import("node:fs");
	const src = readFileSync(new URL("../../../../scripts/deploy-relay.mjs", import.meta.url), "utf8");
	assert.match(src, /if \(!live\) \{[^\n]*not deploying[^\n]*process\.exit\(1\)/);
	assert.doesNotMatch(src, /PHI_RELAY_LEGACY|LIVE_FILE|wrangler rollback|npx wrangler deploy 2>/);
});

// brook 11-17 "make it impossible for an ordinary deploy (or an agent typing `wrangler deploy`) to replace the router":
// a non-router change uploads only slot Workers; only worker/router/wrangler.jsonc carries the router's name; worker/ has
// no wrangler config at its root, so a bare `wrangler deploy` there fails.
test("deploy-relay: an ordinary deploy can only upload pix-relay-blue/green", async () => {
	const { readFileSync, readdirSync, existsSync } = await import("node:fs");
	const { relayPlan } = await import("../../../../scripts/deploy-relay.mjs");
	for (const live of ["blue", "green"]) for (const changed of [["plugins/remote/transports/cloudflare/worker/src/index.ts"], ["plugins/remote/web/app.ts"], []]) {
		const cmds = relayPlan({ relay: "/r", scripts: "/s", live, changed }).steps.map(s => s.cmd).join("\n");
		const configs = [...cmds.matchAll(/wrangler deploy(.*)/g)].map(m => /-c (\S+)/.exec(m[1])?.[1]);
		assert.ok(configs.length > 0);
		for (const c of configs) assert.match(c ?? "(none)", /^slot\/wrangler\.(blue|green)\.jsonc$/);
	}
	const router = relayPlan({ relay: "/r", scripts: "/s", live: "blue", changed: ["plugins/remote/transports/cloudflare/worker/router/index.ts"] }).steps.map(s => s.cmd).join("\n");
	assert.match(router, /wrangler deploy -c router\/wrangler\.jsonc/);
	const root = new URL("../../../..", import.meta.url).pathname;
	for (const f of ["wrangler.jsonc", "wrangler.json", "wrangler.toml"]) assert.ok(!existsSync(root + "plugins/remote/transports/cloudflare/worker/" + f), `worker/${f} must not exist`);
	const named = [];
	const walk = d => { for (const e of readdirSync(root + d, { withFileTypes: true })) {
		if (["node_modules", ".git", ".wrangler", ".private"].includes(e.name)) continue;
		const p = d + e.name;
		if (e.isDirectory()) walk(p + "/");
		else if (/^wrangler.*\.(jsonc?|toml)$/.test(e.name) && /"?name"?\s*[:=]\s*"pix-remote-relay"/.test(readFileSync(root + p, "utf8"))) named.push(p);
	} };
	walk("");
	assert.deepEqual(named, ["plugins/remote/transports/cloudflare/worker/router/wrangler.jsonc"]);
});
