#!/usr/bin/env node
// brook 2026-12-11: "Prepare phi for going public": refresh MisterBrookT/phi-public from the current origin/main as ONE
// commit with no history, authored with the GitHub noreply address. Refuses when gitleaks finds anything.
// Usage: node scripts/publish-public.mjs [--dry-run]
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = "MisterBrookT/phi-public", NAME = "MisterBrookT", MAIL = "132243877+MisterBrookT@users.noreply.github.com";
const dry = process.argv.includes("--dry-run");
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", ...opts });
const root = sh("git", ["rev-parse", "--show-toplevel"]).trim();
const dir = mkdtempSync(join(tmpdir(), "phi-public-"));
try {
  sh("git", ["fetch", "-q", "origin", "main"], { cwd: root });
  const sha = sh("git", ["rev-parse", "--short", "origin/main"], { cwd: root }).trim();
  execFileSync("sh", ["-c", `git -C "${root}" archive origin/main | tar -x -C "${dir}"`], { stdio: "inherit" });
  const env = { ...process.env, GIT_AUTHOR_NAME: NAME, GIT_AUTHOR_EMAIL: MAIL, GIT_COMMITTER_NAME: NAME, GIT_COMMITTER_EMAIL: MAIL };
  const git = (...a) => sh("git", a, { cwd: dir, env });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", `phi (from main ${sha})`);
  execFileSync("gitleaks", ["git", ".", "--no-banner", "--redact"], { cwd: dir, stdio: "inherit" });
  if (dry) console.log(`dry run: ${dir} holds the squash of ${sha}; not pushed`);
  else {
    git("push", "-q", "--force", `https://github.com/${REPO}.git`, "main");
    console.log(`pushed ${sha} to ${REPO} as one commit`);
  }
} finally {
  if (!dry) rmSync(dir, { recursive: true, force: true });
}
