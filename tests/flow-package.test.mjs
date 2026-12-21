// @area tools @speed commit
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, access } from "node:fs/promises";
const root=new URL("../",import.meta.url);

// Request: package.json `files` must include Rust crate source files for apps/phi-term-host and apps/phi-hub. 2026-12-21

/**
 * The command list is the user-facing surface, so its size is a contract, not
 * an implementation detail. Verbs live under a parent command instead of
 * claiming another top-level name.
 */
// brook 11-10: "delete unnecessary, especially ones I rarely type." /mac (0 typed uses) and /subagent-config (an alias of
// /tool subagent roles, 0 uses) are gone; /btw stays (15 uses). Nine is the ceiling.
test("package files cover every Rust crate source used by the release builder", async () => {
  const manifest = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
  const crates = ["phi-term-host", "phi-hub"];
  const required = [];
  for (const crate of crates) for (const file of ["Cargo.toml", "Cargo.lock", "README.md"]) {
    try { await access(new URL(`apps/${crate}/${file}`, root)); required.push(`apps/${crate}/${file}`); } catch (error) { assert.equal(error.code, "ENOENT"); }
  }
  for (const crate of crates) {
    try {
      for (const entry of await readdir(new URL(`apps/${crate}/src/`, root), { recursive: true, withFileTypes: true })) {
        if (entry.isFile()) required.push(`apps/${crate}/src/${entry.name}`);
      }
    } catch (error) {
      assert.equal(error.code, "ENOENT");
    }
  }
  const covered = path => manifest.files.some(entry => path === entry || path.startsWith(`${entry}/`));
  assert.deepEqual(required.filter(path => !covered(path)), []);
});

test("Phi ships a self-hostable relay but no personal endpoint or Wrangler state", async () => {
  const manifest = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
  assert.ok(manifest.files.includes("plugins"), "the Worker ships inside plugins/remote/transports/cloudflare/worker");
  const client = await readFile(new URL("plugins/remote/transports/cloudflare/relay-agent.ts", root), "utf8");
  const config = (await Promise.all(["router/wrangler.jsonc", "slot/wrangler.blue.jsonc", "slot/wrangler.green.jsonc"].map(f => "plugins/remote/transports/cloudflare/worker/" + f).map(f => readFile(new URL(f, root), "utf8")))).join("\n");
  assert.doesNotMatch(client + config, /doabit\.dev|brooktang\.fun/);
});

test("Phi's base keeps at most seven top-level slash commands", async () => {
  // The whole extension tree is scanned instead of the declared entry points.
  const names = [];
  for (const entry of await readdir(new URL("plugins/", root), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const source = await readFile(new URL(`${entry.parentPath}/${entry.name}`, root), "utf8");
    for (const match of source.matchAll(/pi\.registerCommand(?:\?\.)?\("([^"]+)"/g)) names.push(match[1]);
  }
  assert.deepEqual(names.sort(), [
    "code",
    "rc",
    "tool",
  ]);
  assert.ok(names.length <= 7);
});

/**
 * Computer use is a `/tool` capability, so its maintenance actions are verbs on
 * that row. A second top-level command would name one optional capability in
 * the command list twice over.
 */

test("the benchmark is a delivery check, not a slash command", async () => {
  const manifest = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
  assert.equal(manifest.scripts.bench, "node scripts/bench.mjs");
  await access(new URL("scripts/bench.mjs", root));
  await assert.rejects(access(new URL("extensions/benchmark.ts", root)));
  await assert.rejects(access(new URL("extensions/prompt-inspector.ts", root)));
});
