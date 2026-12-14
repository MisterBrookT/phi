// @area relay/pins @speed commit
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base the hub service option usage: false is renamed jobs: false; same behaviour
// brook 2026-12-05: "make remote control general: one remote-control unit ('phi-rc') with pluggable transports, Cloudflare
// and Tailscale both supported, chosen by config." remote.transports in ~/.phi/config.json lists the enabled ones in order
// (the first is the primary /rc pair shows); disabling one stops it fully (no relay agent, no deploy; no serve check).
// Default: both, cloudflare primary. A new transport plugs in with registerTransport and no hub change.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { startHubService } from "../../../plugins/remote/hub/hub-service.ts";
import { DEFAULT_TRANSPORTS, enabledDeploys, enabledTransports, registerTransport, remoteConfig, startTransports } from "../../../plugins/remote/transports/index.ts";
import { transportDeploys } from "../../../scripts/release.mjs";
import { deploysFor } from "../../../scripts/deploy-commit.mjs";

const token = "t".repeat(40);
/** A third transport: records what the hub asks of it. */
const fake = (calls = []) => ({
  name: "pigeon", label: "carrier pigeon",
  start: hub => { calls.push(["start", hub.port]); },
  stop: () => calls.push(["stop"]),
  status: async () => ({ state: "up", url: "https://pigeon.example" }),
  url: async () => "https://pigeon.example",
  pairUrl: async ({ token }) => `https://pigeon.example/#token=${token}`,
  paired: () => true,
  auth: async req => req.headers["x-pigeon"] === "coo",
  cors: origin => origin === "https://pigeon.example",
  probe: async () => ({ path: "pigeon", origin: "https://pigeon.example" }),
});

test("config: default is both, cloudflare primary; the order and the list come from remote.transports", () => {
  assert.deepEqual(DEFAULT_TRANSPORTS, ["cloudflare", "tailscale"]);
  assert.deepEqual(remoteConfig({}).transports, ["cloudflare", "tailscale"]);
  assert.deepEqual(enabledTransports({}).map(t => t.name), ["cloudflare", "tailscale"]);
  assert.deepEqual(enabledTransports({ remote: { transports: ["tailscale"] } }).map(t => t.name), ["tailscale"]);
  assert.deepEqual(enabledTransports({ remote: { transports: ["tailscale", "cloudflare"] } }).map(t => t.name), ["tailscale", "cloudflare"], "the first is primary");
  assert.deepEqual(enabledTransports({ remote: { transports: ["nope", "cloudflare"] } }).map(t => t.name), ["cloudflare"], "unknown names are dropped");
  assert.deepEqual(enabledTransports({ remote: { transports: [] } }), []);
  assert.equal(remoteConfig({ remote: { cloudflare: { origin: "https://rc.example" } } }).settings("cloudflare").origin, "https://rc.example");
});

test("a fake third transport plugs in with zero hub changes: auth, CORS, probe list and status", async t => {
  const calls = [], pigeon = fake(calls);
  const hub = await startRemoteHub({ token, port: 0, transports: [pigeon] }); t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  assert.equal((await fetch(`${base}/api/sessions`)).status, 401);
  assert.equal((await fetch(`${base}/api/sessions`, { headers: { "x-pigeon": "coo" } })).status, 200, "the transport vouches for it");
  assert.match(await (await fetch(`${base}/`, { headers: { "x-pigeon": "coo" } })).text(), /window\.phiTrusted=1/);
  assert.equal((await fetch(`${base}/api/ping`, { headers: { origin: "https://pigeon.example" } })).headers.get("access-control-allow-origin"), "https://pigeon.example");
  const auth = { authorization: `Bearer ${token}` };
  assert.deepEqual(await (await fetch(`${base}/api/ping/config`, { headers: auth })).json(), { paths: [{ path: "pigeon", origin: "https://pigeon.example" }] });
  assert.deepEqual(await (await fetch(`${base}/api/transports`, { headers: auth })).json(), [{ name: "pigeon", label: "carrier pigeon", state: "up", url: "https://pigeon.example" }]);
  registerTransport("pigeon", () => fake());
  assert.deepEqual(enabledTransports({ remote: { transports: ["pigeon", "tailscale"] } }).map(t => t.name), ["pigeon", "tailscale"], "and config can pick it");
  const run = await startTransports([pigeon], { port: 7, token, log: () => {} }); run.stop();
  assert.deepEqual(calls, [["start", 7], ["stop"]]);
});

test("probe: /api/ping/config lists the enabled transports' paths, primary first (both = relay + tailnet, one = only it)", async t => {
  const tailscaleOnly = enabledTransports({ remote: { transports: ["tailscale"] } }), both = enabledTransports({ remote: { transports: ["cloudflare", "tailscale"], cloudflare: { origin: "https://rc.example" } } });
  const cloudflareOnly = enabledTransports({ remote: { transports: ["cloudflare"], cloudflare: { origin: "https://rc.example" } } });
  for (const [list, want] of [[both, ["relay"]], [cloudflareOnly, ["relay"]], [tailscaleOnly, []]]) {
    // Tailscale's path needs a running tailnet; a hermetic test has none, so only its absence-safe part is checked here.
    const hub = await startRemoteHub({ token, port: 0, transports: list }); t.after(() => hub.close());
    const r = await (await fetch(`http://127.0.0.1:${hub.port}/api/ping/config`, { headers: { authorization: `Bearer ${token}` } })).json();
    assert.deepEqual(r.paths.map(p => p.path).filter(p => p !== "tailnet"), want);
  }
});

test("hub service: only tailscale starts no relay agent; only cloudflare runs no serve check; both run both", async t => {
  const dir = mkdtempSync(join(tmpdir(), "rc-transports-")); writeFileSync(join(dir, "token"), token + "\n");
  writeFileSync(join(dir, "relay-key"), "k".repeat(43) + "\n");
  const quiet = { tokenPath: join(dir, "token"), ottySync: false, reopen: false, cover: false, watchCode: false, jobs: false, eventCap: false, plugins: [] };
  const run = async config => {
    const lines = [], started = [];
    const list = enabledTransports(config).map(tr => ({ ...tr, start: async hub => { started.push(tr.name); return tr.start?.(hub); } }));
    const s = await startHubService({ ...quiet, port: 0, transports: list, log: l => lines.push(l) });
    s.close();
    return { started, lines: lines.join("\n") };
  };
  const cf = { origin: "http://127.0.0.1:1", keyPath: join(dir, "relay-key") };
  const ts = await run({ remote: { transports: ["tailscale"], cloudflare: cf } });
  assert.deepEqual(ts.started, ["tailscale"]); assert.doesNotMatch(ts.lines, /relay|cloudflare/, "no relay agent");
  const c = await run({ remote: { transports: ["cloudflare"], cloudflare: cf } });
  assert.deepEqual(c.started, ["cloudflare"]); assert.doesNotMatch(c.lines, /tailscale/, "no serve check");
  const both = await run({ remote: { cloudflare: cf } });
  assert.deepEqual(both.started, ["cloudflare", "tailscale"]); assert.match(both.lines, /transports: cloudflare, tailscale/);
});

test("release and post-commit deploy only enabled transports: tailscale alone skips the relay deploy", async () => {
  const root = new URL("../../../", import.meta.url).pathname;
  assert.deepEqual((await transportDeploys(root, { remote: { transports: ["tailscale"] } })).map(d => d.name), []);
  assert.deepEqual((await transportDeploys(root, {})).map(d => [d.name, d.script]), [["cloudflare", "scripts/deploy-relay.mjs"]], "default: the relay deploys");
  const page = ["plugins/remote/web/core/js/02-stream.ts"];
  assert.deepEqual(deploysFor(page, enabledDeploys({})).map(d => d.name), ["cloudflare"]);
  assert.deepEqual(deploysFor(page, enabledDeploys({ remote: { transports: ["tailscale"] } })), []);
  assert.deepEqual(deploysFor(["plugins/some-plugin/logic.ts"], enabledDeploys({})), [], "a Mac-only change deploys nothing");
});

test("pairing uses the primary: its link, and the others are listed", async () => {
  const [primary, other] = enabledTransports({ remote: { transports: ["cloudflare", "tailscale"], cloudflare: { origin: "https://rc.example", keyPath: "/nonexistent/relay-key" } } });
  assert.equal(primary.name, "cloudflare"); assert.equal(other.name, "tailscale");
  assert.equal(await primary.url(), "https://rc.example");
  const [first] = enabledTransports({ remote: { transports: ["tailscale", "cloudflare"] } });
  assert.equal(first.name, "tailscale", "reordering makes tailscale the one /rc pair shows");
});

test("/rc pair shows the primary's link and lists the others; /rc status shows each transport's state", async t => {
  const { default: registerRemote } = await import("../../../plugins/remote/index.ts");
  const { sessionHub } = await import("../../helpers/session-hub.mjs");
  const { piSession, say } = await import("../../helpers/pi-session.mjs");
  const dir = mkdtempSync(join(tmpdir(), "rc-pair-")), tokenPath = join(dir, "token");
  const second = { ...fake(), name: "smoke", label: "smoke signal", url: async () => "https://smoke.example", status: async () => ({ state: "down", detail: "no fire" }) };
  const list = [fake(), second];
  const hub = await sessionHub(t, tokenPath, { transports: list });
  const h = await piSession(t, () => say("ok"), { tools: [], extensions: [pi => registerRemote(pi, { port: hub.port, tokenPath, transports: list })] });
  const notes = [], ui = h.session.extensionRunner.uiContext ?? {}, orig = ui.notify?.bind(ui);
  ui.notify = (m, l) => { notes.push(m); orig?.(m, l); };
  await h.session.prompt("/rc pair");
  const pair = notes.find(n => /pigeon/.test(n)) ?? "";
  assert.match(pair, /https:\/\/pigeon\.example\/#token=/, "the primary's private link");
  assert.match(pair, /Also enabled: smoke \(smoke signal\): https:\/\/smoke\.example/);
  await h.session.prompt("/rc status");
  const status = notes.at(-1);
  assert.match(status, /pigeon \(primary\): up https:\/\/pigeon\.example/);
  assert.match(status, /smoke: down, no fire/);
  await h.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
});
