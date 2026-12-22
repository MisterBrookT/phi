#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const label = "dev.brook.phi-release";
const minimum = "cd640e301bd35098a65d9d1685aafa0f9f0b4239"; // Object-only release fetch.
const template = new URL(`./${label}.plist`, import.meta.url);
const xml = value => value.replace(/[&<>]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]);
export function releasePlist(text, home, repo) {
  return text.replace(/__HOME__|__REPO__/g, marker => xml(marker === "__HOME__" ? home : repo));
}

const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
export function stageRelease({ home, source, command = run }) {
  const state = join(home, ".phi");
  const root = join(state, "release-bootstrap");
  const git = (cwd, ...args) => command("git", ["-C", cwd, ...args]);
  mkdirSync(join(state, "logs"), { recursive: true });
  mkdirSync(root, { recursive: true });
  const stage = mkdtempSync(join(realpathSync(root), "checkout-"));
  try {
    const origin = git(source, "remote", "get-url", "origin");
    command("git", ["clone", "--no-checkout", "--no-local", "--single-branch", "--branch", "main", "--", origin, stage]);
    git(stage, "merge-base", "--is-ancestor", minimum, "refs/remotes/origin/main");
    git(stage, "checkout", "--detach", "refs/remotes/origin/main");
    command("npm", ["--prefix", stage, "ci"]);
    if (git(stage, "status", "--porcelain")) throw Error("Release bootstrap checkout is not clean");
    const plist = `${stage}.plist`;
    writeFileSync(plist, releasePlist(readFileSync(template, "utf8"), home, stage));
    try { command("plutil", ["-lint", plist]); }
    catch (error) { rmSync(plist, { force: true }); throw error; }
    return plist;
  } catch (error) {
    rmSync(stage, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw Error("Usage: npm run release:install (stages only)");
    console.log(stageRelease({ home: homedir(), source: fileURLToPath(new URL("../", import.meta.url)) }));
  } catch (error) {
    console.error(error.stderr?.trim() || error.message);
    process.exitCode = 1;
  }
}
