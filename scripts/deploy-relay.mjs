// Deploy the relay Worker (phone page) through the one deploy gate, mlschedule's `mls gate --checks phi` (brook 11-03):
// pre-check the phone path, deploy, then the served-page check, post-check, on failure flip KV `live` back, recheck, alert.
// The phi checks themselves live in scripts/deploy-gate.mjs (--check --only ...).
// The domain is served by the router (worker/router/, Worker pix-remote-relay); this script only uploads the slot Workers
// pix-relay-blue/green and flips KV `live`. Rollback = flip KV back. There is no single-Worker path (brook 11-17 root fix).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { logTiming } from "./test-run.mjs";

const q = s => `'${s.replace(/'/g, `'\\''`)}'`;
// ---- Blue/green (brook 11-17: "when blue one is okay, then switch ... within 1 seconds") ----
// After the cutover the domain is served by the router (worker/router/) and the page by two slot Workers. A deploy updates the
// slot that is NOT live, checks it through the router (?slot=), then flips KV `live`: open pages move their socket over
// without a gap (the Mac already holds a socket in both slots). Rollback = flip KV back. The router redeploys only when
// worker/router/ changed; nothing else ever uploads the router.
const KV_NAMESPACE = "71df97bbc477451b9275c5fe1bc3ed7f";
/** The relay Worker has no file system, so the installed web pieces (plugins/core/installed-web.ts finds them at run time)
 *  are written as static imports to a file wrangler bundles in place of `#installed-web` (--alias). -> the source. */
export const installedWebModule = files => [
  ...files.map((f, i) => `import { web as w${i} } from ${JSON.stringify(f)};`),
  `export const installedWeb = [${files.map((_, i) => `w${i}`).join(", ")}];`, "",
].join("\n");
const workerDir = join(import.meta.dirname, "../plugins/remote/transports/cloudflare/worker");
/** The installed web pieces as one file in `dir`: a temp folder, because a release folder never changes after it is built. */
async function writeInstalledWeb(dir) {
  const { pluginFiles } = await import("../plugins/core/installed.ts"), file = join(dir, "installed-web.ts");
  writeFileSync(file, installedWebModule(pluginFiles("web.ts")));
  return file;
}
/** Minified: without it the bundle holds the path of each source file, so every release folder gives other bytes. */
const dryRun = (config, outdir, web) => {
  const r = spawnSync("npx", ["--no-install", "wrangler", "deploy", "-c", config, "--minify", "--dry-run", "--outdir", outdir, ...(config.startsWith("slot/") ? ["--alias", `#installed-web:${web}`] : [])], { cwd: workerDir, encoding: "utf8", timeout: 60_000 });
  if (r.status !== 0) throw Error(`wrangler --dry-run ${config}: ${r.error?.message ?? r.stderr.trim().slice(-300)}`);
};
/** What a deploy of this tree would upload, as one hash: the built slot and router Workers and their configs. "" = could not
 *  be built, which counts as changed. tools 2026-12-26: a list of file names deployed the page for a README (#346, 54 s). */
export async function bundleId({ build = dryRun, log = console.log } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "phi-relay-id-")), hash = createHash("sha256");
  try {
    const web = await writeInstalledWeb(tmp);
    for (const config of ["slot/wrangler.blue.jsonc", "slot/wrangler.green.jsonc", "router/wrangler.jsonc"]) hash.update(`${config}\0`).update(readFileSync(join(workerDir, config)));
    for (const [name, config] of [["slot", "slot/wrangler.blue.jsonc"], ["router", "router/wrangler.jsonc"]]) {
      const out = join(tmp, name); build(config, out, web);
      const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter(e => e.isFile() && !e.name.endsWith(".map") && e.name !== "README.md").map(e => join(e.parentPath, e.name)).sort();
      if (!files.length) throw Error(`${config}: empty bundle`);
      for (const f of files) hash.update(`${f.slice(tmp.length)}\0`).update(readFileSync(f));
    }
    return hash.digest("hex").slice(0, 16);
  } catch (e) { log(`[relay deploy] bundle not compared: ${e.message}`); return ""; }
  finally { rmSync(tmp, { recursive: true, force: true }); }
}
/** kv: the bundleId the last release deploy put live; "" while a deploy runs, after a failed one and after one by hand. */
export const BUNDLE_KEY = "relay-bundle";
const otherSlot = live => live === "blue" ? "green" : "blue";
export const flipCmd = (relay, slot) => `cd ${q(relay)} && npx wrangler kv key put --namespace-id ${KV_NAMESPACE} live ${slot} --remote`;
/** The ordered shell steps of a blue/green deploy, and the rollback. `changed` = files of the commit. */
export function relayPlan({ relay, scripts, live, changed = [], web = "" }) {
  const target = otherSlot(live);
  const node = (f, env = "") => `${env}node ${q(join(scripts, f))}`;
  const up = c => `npx wrangler deploy -c ${c}${web && c.startsWith("slot/") ? ` --alias ${q(`#installed-web:${web}`)}` : ""}`;
  const retry = c => `(${up(c)} || (sleep 5 && ${up(c)}) || (sleep 10 && ${up(c)}))`;
  const steps = [];
  if (changed.some(f => f.startsWith("plugins/remote/transports/cloudflare/worker/router/"))) steps.push({ name: "router", cmd: `cd ${q(relay)} && ${retry("router/wrangler.jsonc")}` });
  steps.push({ name: `deploy ${target}`, cmd: `cd ${q(relay)} && ${retry(`slot/wrangler.${target}.jsonc`)} 2>&1 | tee ${q(join(homedir(), ".phi/relay-deploy.out"))}; test \${PIPESTATUS[0]} -eq 0` });
  steps.push({ name: `check ${target}`, cmd: `${node("relay-served.mjs", `PHI_RELAY_SLOT=${target} `)} && ${node("deploy-gate.mjs", `PHI_RELAY_SLOT=${target} `)} --check --only 'phone -> relay -> Mac'` });
  steps.push({ name: `flip to ${target}`, cmd: flipCmd(relay, target) });
  steps.push({ name: "served page", cmd: node("relay-served.mjs") });
  return { target, steps, rollback: flipCmd(relay, live) };
}
/** mls gate runs phi's checks from PHI_DIR: the tree being deployed (a release folder with its own node_modules), never the
 *  checkout. brook 12-12: the gate ran them from ~/workspace/tools/phi, whose node_modules lacked the release's new
 *  dependency (@zerodice0/ghostty-web): MODULE_NOT_FOUND, and the relay deploy was blocked. */
/** The gate's command line: `mls gate --checks phi --rollback <cmd> -- <deploy>` (its usage puts --rollback before --).
 *  `mls` is found on PATH (~/.local/bin); PHI_MLS overrides it. */
export const gateArgs = (deploy, rollback) => ["gate", "--checks", "phi", "--rollback", rollback, "--", deploy];
export const gateBin = (env = process.env) => env.PHI_MLS ?? join(homedir(), ".local/bin/mls");
/** Does this `mls gate --help` text take gateArgs' order? mls is another repo's tool: when it changes, the deploy stops here and says so. */
export const gateFits = usage => /--checks NAME .*--rollback CMD\] -- DEPLOY_CMD/.test(usage);
export const gateEnv = (scripts, env = process.env) => ({ ...env, PHI_DIR: join(scripts, "..") });
/** Live slot from the router, or undefined when /slots cannot be read. */
export async function readLive(origin, fetcher = fetch) {
  if (!origin) return undefined;
  try { const r = await fetcher(origin.replace(/\/$/, "") + "/slots", { cache: "no-store", signal: AbortSignal.timeout(8000) }); if (!r.ok) return undefined; const v = await r.json(); return v?.live === "blue" || v?.live === "green" ? v.live : undefined; } catch { return undefined; }
}

/** Why this tree may not go live, or "". Only merged code does: a release folder (RELEASE file, no .git), or a checkout with
 *  nothing uncommitted whose HEAD is in origin/main or, for a published fix, origin/live. The branch name proves nothing: a local main can hold unpushed commits. */
export function deployRefusal(root) {
  if (!existsSync(join(root, ".git"))) return existsSync(join(root, "RELEASE")) ? "" : `${root} is neither a release nor a git checkout`;
  const git = (...a) => spawnSync("git", ["-C", root, ...a], { encoding: "utf8" });
  const status = git("status", "--porcelain");
  if (status.status !== 0) return `git status failed: ${status.stderr.trim()}`;
  if (status.stdout) return `uncommitted files:\n${status.stdout.trimEnd()}`;
  if (!["main", "live"].some(b => git("merge-base", "--is-ancestor", "HEAD", `refs/remotes/origin/${b}`).status === 0)) return "HEAD is not in origin/main; merge it first, or run `git fetch` if it is merged";
  return "";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const refusal = deployRefusal(join(import.meta.dirname, ".."));
  if (refusal) { console.error(`[relay deploy] refused, nothing changed: ${refusal}`); process.exit(1); }
  const relay = workerDir, scripts = new URL("./", import.meta.url).pathname;
  const log = m => console.log(`[relay deploy] ${m}`);
  const { cloudflareOrigin } = await import("../plugins/remote/transports/cloudflare/origin.ts");
  const origin = cloudflareOrigin();
  const live = await readLive(origin);
  // Unreadable /slots (network blip, slow edge): stop, nothing changed. There is no fallback deploy.
  if (!live) { log(`could not read the live slot from ${origin || "(no origin)"}/slots; not deploying, nothing changed. Retry.`); process.exit(1); }
  if (live) {
    // release --follow runs this from a release folder (no .git) and passes the files changed since the last release.
    const changed = process.env.PHI_RELAY_CHANGED != null ? process.env.PHI_RELAY_CHANGED.split("\n").filter(Boolean) : spawnSync("git", ["diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
    const tmp = mkdtempSync(join(tmpdir(), "phi-relay-deploy-")), web = await writeInstalledWeb(tmp);
    process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
    const plan = relayPlan({ relay, scripts, live, changed, web });
    log(`live slot ${live}; deploying ${plan.target}: ${plan.steps.map(s => s.name).join(" -> ")}; rollback = flip back to ${live}`);
    mkdirSync(join(homedir(), ".phi"), { recursive: true });
    const deploy = plan.steps.map(s => `echo '[relay deploy] ${s.name}' && ${s.cmd}`).join(" && ") + (process.env.PHI_DEPLOY_DRILL === "1" ? " && false" : "");
    const mls = gateBin();
    const help = spawnSync(mls, ["gate", "--help"], { encoding: "utf8", timeout: 30_000 });
    if (!help.error && !gateFits(`${help.stdout}${help.stderr}`)) { log(`${mls} gate takes other arguments than gateArgs sends (see \`mls gate --help\`); not deployed, nothing changed`); process.exit(1); }
    const { kvSet } = await import("../plugins/core/phidb.ts"), id = await bundleId();
    kvSet(BUNDLE_KEY, "");
    const t0 = Date.now();
    const r = spawnSync(mls, gateArgs(`bash -c ${q(deploy)}`, plan.rollback), { stdio: "inherit", env: gateEnv(scripts) });
    if (r.error) log(`could not run ${mls}: ${r.error.message}. Not deployed; the commit is kept.`);
    // By hand, only HEAD's own files say whether the router goes up, so an older router change may be missing: stays unknown.
    if (r.status === 0 && process.env.PHI_RELAY_CHANGED != null) kvSet(BUNDLE_KEY, id);
    logTiming([{ name: "deploy relay", ms: Date.now() - t0, ok: r.status === 0 }]);
    log(`${r.status === 0 ? `deployed, ${plan.target} is live` : "NOT deployed (live slot unchanged or flipped back)"} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    process.exit(r.status ?? 1);
  }
}

