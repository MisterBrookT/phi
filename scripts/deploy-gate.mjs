// Phi's checks for the one deploy gate, mlschedule's `mls gate --checks phi` (brook 11-03: phone/iPad connection breaks must
// never happen again). The gate (pre-check, deploy, post-check, rollback, alert) lives in mlkit/gate.py; this file only
// says whether the phone path works: node scripts/deploy-gate.mjs --check [--only relay,phone,link,proxy] (exit 0/1).
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { createHash } from "node:crypto";
import { logTiming, TIMINGS } from "./test-run.mjs";
import { cloudflareOrigin } from "../plugins/remote/transports/cloudflare/origin.ts";

// ---- The real checks: what the phone and iPad need ----
const pr = join(homedir(), ".pi/agent/phi-remote");
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return d; } };
const fetchT = (url, o = {}) => fetch(url, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(o.timeout ?? 12_000), ...o });

/** A link counts as up when its server answers without an error (a token link answers 302 to set its cookie; brook 11-10:
 * a 401 login wall is up too). */
export const linkUp = status => (status >= 200 && status < 400) || status === 401;

/** The code the deploy set ran on: a release folder's id (RELEASE, its code never changes), else the git tree of HEAD when
 *  clean ("" when unknown or dirty: never reused). brook 12-12: release folders have no .git, so the set never reused its
 *  pre-check pass and ran twice per deploy. */
export function deploySetTree(cwd = join(import.meta.dirname, "..")) {
  try { const id = readFileSync(join(cwd, "RELEASE"), "utf8").trim(); if (id) return `release:${basename(realpathSync(cwd))}`; } catch {}
  try { const t = execSync("git rev-parse HEAD^{tree}", { cwd, encoding: "utf8" }).trim(), dirty = execSync("git status --porcelain --untracked-files=no", { cwd, encoding: "utf8" }); return dirty.trim() ? "" : t; } catch { return ""; }
}
const DEPLOY_SET_KEY = "gate-deploy-set", DEPLOY_SET_TTL = 20 * 60_000;
/** "reused ..." when this tree passed within the TTL, else "". */
export function deploySetReuse(tree, { get = k => kvGetSync(k), now = Date.now() } = {}) {
  if (!tree) return "";
  const r = get(DEPLOY_SET_KEY);
  return r?.tree === tree && now - r.at < DEPLOY_SET_TTL ? `reused the pass from ${Math.round((now - r.at) / 1000)} s ago (same code)` : "";
}
export function deploySetPassed(tree, { set = (k, v) => kvSetSync(k, v), now = Date.now() } = {}) { if (tree) set(DEPLOY_SET_KEY, { tree, at: now }); }
let phidb = null;
const kvGetSync = k => { try { return phidb?.kvGet(k, null); } catch { return null; } };
const kvSetSync = (k, v) => { try { phidb?.kvSet(k, v); } catch {} };
try { phidb = await import("../plugins/core/phidb.ts"); } catch {}

export function realChecks({ origin = cloudflareOrigin(), marker, slot = process.env.PHI_RELAY_SLOT } = {}) {
  const checks = [];
  // Blue/green (brook 11-17): PHI_RELAY_SLOT=green checks the not-yet-live slot through the router before KV flips to it.
  const q = slot ? `slot=${encodeURIComponent(slot)}` : "";
  // brook 11-09 (approved via 4u 8a733518): "deploy must be within 5 min". One deploy set, the test files tagged
  // `@deploy` (chat once at iPad 1180 + iPhone 390, 4u strip, local pages via /pin/, Mac parity, one spinner, typing),
  // run 4 at a time. Slow files (layout grid, TUI jitter, one live state, e2e talk) run in the full check, never here.
  // brook 12-04: mls gate runs this same check before the upload and again after the flip, each under its 30 s cap; the
  // browser set took 24 s quiet and over 30 s under load, so the post-check timed out and two merges never reached the iPad.
  // The set now runs once per tree: a pass for the same code (git tree of HEAD) within 20 min is reused.
  // brook 12-03: the set itself takes 25 s quiet, so a 30 s cap failed every deploy under load (047b286c, phone math). It
  // gets its own 120 s budget, like the phone -> relay -> Mac check; the other checks keep the 30 s cap.
  checks.push({ name: "deploy set", group: "relay page", budgetMs: 120_000, run: async () => { const tree = deploySetTree(), hit = deploySetReuse(tree); if (hit) return hit; try { execSync("node scripts/test-run.mjs --deploy", { cwd: join(import.meta.dirname, ".."), stdio: "pipe", timeout: 115_000, maxBuffer: 64 << 20 }); deploySetPassed(tree); } catch (e) { const out = String(e.stdout || ""); try { mkdirSync(join(homedir(), ".phi/logs"), { recursive: true }); writeFileSync(join(homedir(), ".phi/logs/deploy-set-fail.log"), `${new Date().toISOString()} exit ${e.status} signal ${e.signal}\n--- stdout\n${out}\n--- stderr\n${String(e.stderr || "")}`); } catch {} const bad = out.split("\n").filter(l => /^\s*not ok/.test(l)).map(l => l.trim()).slice(0, 6); if (e.signal === "SIGTERM" || e.code === "ETIMEDOUT") throw new Error(`timed out after 115 s (the Mac may be busy)${bad.length ? ": " + bad.join("; ") : ""}`); throw new Error(bad.length ? bad.join("; ") : ((String(e.stderr || e.message).split("\n").filter(Boolean).slice(-3).join(" | ") || `exit ${e.status}`) + " (full output: ~/.phi/logs/deploy-set-fail.log)")); } return "@deploy files, 4 at a time"; } });
  if (origin) {
    checks.push({ name: "relay page", run: async () => {
      const r = await fetchT(origin + "/?v=" + Date.now() + (q ? "&" + q : "")); if (r.status !== 200) throw Error(`HTTP ${r.status}`);
      const body = await r.text(); if (!/<form class="composer"/.test(body)) throw Error("not the Phi page");
      if (marker && !body.includes(marker)) throw Error("old version still served");
      return "200";
    } });
    // The whole phone path: a phone socket on the relay hears that the Mac's agent socket is online.
    checks.push({ name: "phone -> relay -> Mac", budgetMs: 60_000, run: async () => {
      let secret; try { secret = readFileSync(join(pr, "relay-key"), "utf8").trim(); } catch { throw Error("no relay key on this Mac"); }
      const room = createHash("sha256").update("room:" + secret).digest("hex");
      const url = origin.replace(/^https:/, "wss:").replace(/\/$/, "") + `/socket/${room}/phone` + (q ? "?" + q : "");
      // A just-deployed slot may not have the Mac's socket yet (it reconnects within seconds): wait for "agent-online" up to 60 s.
      return await new Promise((ok, bad) => {
        const ws = new WebSocket(url, { headers: { origin } }), t = setTimeout(() => { try { ws.close(); } catch {} bad(Error(`no Mac in 60 s (last: ${last || "no answer"})`)); }, 60_000);
        let last = "";
        ws.onmessage = e => { let s; try { s = JSON.parse(String(e.data)).signal; } catch {} if (!s) return; last = s; if (s !== "agent-online") return; clearTimeout(t); ws.close(); ok("Mac online"); };
        ws.onerror = () => { clearTimeout(t); bad(Error("socket error")); };
      });
    } });
  }
  const links = [...readJson(join(pr, "links.json"), []).map(l => [l.label, l.url]), ...Object.entries(readJson(join(pr, "web-previews.json"), {})).map(([port, url]) => [`preview ${port}`, url])];
  // brook 11-17: a hub link that is down (its own server) is a warning, never a reason to refuse a relay ship.
  for (const [label, url] of links) checks.push({ name: `link ${label}`, warn: true, run: async () => { const r = await fetchT(url); if (!linkUp(r.status)) throw Error(`HTTP ${r.status}`); return String(r.status); } });
  const proxy = process.env.https_proxy || process.env.HTTPS_PROXY;
  if (proxy) checks.push({ name: "Mac proxy", run: async () => { execSync(`curl -sS -m 10 -o /dev/null -w "%{http_code}" -x ${JSON.stringify(proxy)} https://www.gstatic.com/generate_204 | grep -q 204`, { stdio: "pipe" }); return proxy; } });
  return checks;
}

// ---- brook 11-10: all checks in parallel, each timed to ~/.phi/timings.jsonl, each under 30 s or it fails loudly (brook 11-17: "15s is a bit harder. Maybe within 30 seconds") ----
export const CHECK_BUDGET_MS = 30_000;
// brook 11-17 ("not hard-code these ... find some better way"; picked "each check against its own history"): a check
// fails when it takes over 2x its slow end (90th percentile of the last 20 good runs), floor 5 s so network jitter
// doesn't flap, never above the 30 s cap. No history yet: the cap alone.
export function budgetFor(name, rows, cap = CHECK_BUDGET_MS) {
  const ms = rows.filter(r => r.name === `gate ${name}` && r.ok && r.ms > 0).slice(-20).map(r => r.ms).sort((a, b) => a - b);
  if (ms.length < 3) return cap;
  return Math.min(cap, Math.max(5_000, 2 * ms[Math.min(ms.length - 1, Math.floor(ms.length * 0.9))]));
}
const history = () => { try { return readFileSync(TIMINGS, "utf8").trim().split("\n").slice(-5000).map(l => { try { return JSON.parse(l); } catch { return {}; } }); } catch { return []; } };
export async function runChecks(checks, { budgetMs, rows, log = rows => logTiming(rows), print = l => console.log(l) } = {}) {
  // brook 11-23 ("make it deterministic"): one slow or failed network round trip (the proxy, a far edge) blocked deploys
  // twice in a row while the page was fine. A failing check gets one more try; only two misses in a row fail the gate.
  const once = async c => { const t0 = Date.now(); let ok = true, note; try { note = await c.run(); } catch (e) { ok = false; note = e.message; } return { ok, note, ms: Date.now() - t0 }; };
  const res = await Promise.all(checks.map(async c => {
    // brook 11-26: a check with its own wait (phone -> relay -> Mac waits up to 60 s for the Mac on a fresh slot) keeps
    // that limit; the history budget (~5 s from 0.3 s runs) refused a fresh slot whose Mac arrived in 20 s.
    const limit = c.budgetMs ?? budgetMs ?? budgetFor(c.name, rows ??= history());
    let r = await once(c);
    if (!c.warn && (!r.ok || r.ms > limit)) r = await once(c);
    let { ok, note } = r; const ms = r.ms, over = ms > limit;
    if (c.warn && (!ok || over)) return { name: c.name, ms, ok: true, line: `warn ${c.name}: ${over ? `slow ${ms} ms` : note}` };
    return { name: c.name, ms, ok: ok && !over, line: ok && !over ? `ok   ${c.name}${note ? `: ${note}` : ""} (${ms} ms)` : `FAIL ${c.name}: ${over ? `OVER BUDGET ${ms} ms > ${limit} ms (2x its usual slow end)` : note}` };
  }));
  log(res.map(r => ({ name: `gate ${r.name}`, ms: r.ms, ok: r.ok })));
  const lines = res.map(r => r.line); lines.forEach(l => print(l));
  return { failed: res.filter(r => !r.ok).map(r => r.name), lines };
}

// ---- CLI ----
if (import.meta.url === `file://${process.argv[1]}`) {
  const i = process.argv.indexOf("--only"), only = i > 0 ? process.argv[i + 1].split(",") : undefined;
  let checks = realChecks(); if (only) checks = checks.filter(c => only.some(o => c.name.includes(o) || c.group === o)); // a group rides along with mls gate's --only "relay page"
  const { failed } = await runChecks(checks);
  process.exit(failed.length ? 1 : 0);
}
