// @area relay/pins @speed commit
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stageRelease } from "../../scripts/release-install.mjs";

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), "phi-release-install-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return realpathSync(root);
}
const run = (cmd, args, options = {}) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim();

test("the installer stages a detached clone without touching launchd or the developer checkout", t => {
  const root = scratch(t), home = join(root, "home & space"), source = join(root, "dev"), seen = [];
  const plist = stageRelease({ home, source, command: (cmd, args) => {
    seen.push([cmd, ...args]);
    if (args[2] === "remote") return "file:///origin";
    return "";
  } });
  const checkout = plist.slice(0, -".plist".length);
  assert.equal(seen[0][2], source);
  assert.ok(seen.some(call => call.includes("--detach")));
  assert.ok(seen.some(call => call.join(" ") === `npm --prefix ${checkout} ci`));
  assert.ok(seen.some(call => call.join(" ") === `plutil -lint ${plist}`));
  assert.ok(!seen.some(([cmd]) => cmd === "launchctl"));
  assert.ok(!existsSync(join(home, "Library", "LaunchAgents")));
  assert.ok(readFileSync(plist, "utf8").includes(`${checkout.replace("&", "&amp;")}/scripts/release.mjs`));
});

test("the managed checkout's release command fetches and re-executes newer committed code", t => {
  const root = scratch(t), origin = join(root, "origin"), checkout = join(root, "checkout"), home = join(root, "home");
  const git = (cwd, ...args) => run("git", ["-C", cwd, ...args]);
  mkdirSync(join(origin, "scripts"), { recursive: true });
  mkdirSync(join(origin, "plugins/core"), { recursive: true });
  mkdirSync(home);
  git(origin, "init", "-q", "-b", "main");
  const commit = () => {
    git(origin, "add", ".");
    git(origin, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture");
  };
  writeFileSync(join(origin, "scripts/release.mjs"), readFileSync(new URL("../../scripts/release.mjs", import.meta.url)));
  writeFileSync(join(origin, "plugins/core/phidb.ts"), "export const kvGet = () => '0', kvSet = () => {};\n");
  commit();
  git(root, "clone", "-q", "--no-local", `file://${origin}`, checkout);
  git(checkout, "checkout", "-q", "--detach");
  const old = git(checkout, "rev-parse", "HEAD");
  writeFileSync(join(origin, "scripts/release.mjs"), "console.log('new runner', process.env.PHI_RELEASE_HEAD, process.argv[2]);\n");
  commit();
  const current = git(origin, "rev-parse", "HEAD");
  const env = { ...process.env, HOME: home, PHI_RELEASE_HOME: home };
  delete env.PHI_RELEASE_REPO;
  delete env.PHI_RELEASE_HEAD;
  assert.equal(run(process.execPath, [join(checkout, "scripts/release.mjs"), "--follow"], { env }), `new runner ${current} --follow`);
  assert.equal(git(checkout, "rev-parse", "HEAD"), old);
  assert.equal(git(checkout, "rev-parse", "origin/main"), old);
  assert.equal(git(checkout, "status", "--porcelain"), "");
});
