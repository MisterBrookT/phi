#!/usr/bin/env node
// post-commit (scripts/git-hooks/post-commit): deploy each enabled transport (config remote.transports) whose inputs the
// commit touched, e.g. cloudflare's Worker when the phone page changed. A transport that is off deploys nothing.
// Only main deploys (4u 11-10: a worker commit on a worktree branch went live by accident).
import { execFileSync, spawnSync } from "node:child_process";
import { transportDeploys } from "./release.mjs";

/** The deploys whose inputs match one of the changed files. */
export const deploysFor = (changed, deploys) => deploys.filter(d => changed.some(f => d.inputs.test(f)));

if (import.meta.url === `file://${process.argv[1]}`) {
  const git = a => execFileSync("git", a, { encoding: "utf8" }).trim();
  if (git(["rev-parse", "--abbrev-ref", "HEAD"]) !== "main") process.exit(0);
  const changed = git(["diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"]).split("\n").filter(Boolean);
  let failed = 0;
  for (const d of deploysFor(changed, await transportDeploys())) failed |= spawnSync(process.execPath, [d.script], { stdio: "inherit" }).status ?? 1;
  process.exit(failed ? 1 : 0);
}
