// @area ui-phone @speed commit
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { remoteMemoryRoot } from "../../plugins/core/hub-paths.ts";
import { listMemory, readMemory } from "../../plugins/remote/mac/remote-mac.ts";
import { checkRemotePath } from "../../plugins/remote/files/remote-files.ts";

test("memory follows only an explicit root or a validated installed AGENTS link", async t => {
  const home = mkdtempSync(join(tmpdir(), "phi-memory-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const agent = join(home, "agent"), link = join(agent, "AGENTS.md");
  const env = { PI_CODING_AGENT_DIR: agent };
  mkdirSync(agent);
  for (const name of ["old", "renamed"]) {
    mkdirSync(join(home, name, "skills"), { recursive: true });
    writeFileSync(join(home, name, "AGENTS.md"), "fixture");
  }
  const root = () => remoteMemoryRoot({ home, env });
  assert.equal(root(), undefined);
  for (const name of ["old", "renamed", "broken"]) {
    symlinkSync(join(home, name, "AGENTS.md"), link);
    assert.equal(root()?.split("/").at(-1), name === "broken" ? undefined : name);
    rmSync(link);
  }
  env.PHI_REMOTE_MEMORY_ROOT = join(home, "old");
  symlinkSync(join(home, "renamed", "AGENTS.md"), link);
  assert.equal(root(), env.PHI_REMOTE_MEMORY_ROOT);
  const hidden = join(home, "renamed", "private");
  mkdirSync(hidden); writeFileSync(join(hidden, "fixture.md"), "fixture");
  const alias = join(home, "looks-public.md");
  symlinkSync(join(hidden, "fixture.md"), alias);
  assert.equal(checkRemotePath(alias, { home }), undefined);
  symlinkSync(join(home, "old", "AGENTS.md"), join(hidden, "alias.md"));
  assert.equal(checkRemotePath(join(hidden, "alias.md"), { home }), undefined);
  const rootPath = join(home, "renamed"), skill = join(rootPath, "skills");
  symlinkSync(join(hidden, "fixture.md"), join(skill, "alias.md"));
  assert.equal(await readMemory("skills/alias.md", rootPath), undefined);
  assert.deepEqual((await listMemory(rootPath)).map(item => item.path), ["AGENTS.md"]);
});
