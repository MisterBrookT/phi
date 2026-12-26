// @area tools @speed pr
// @passes-on-base rename follow-up (`@nightly` -> `@group nightly @real`)
// brook 2026-11-30: "a test setup that blocks non-loopback network connects in tests (except files tagged @nightly), 12-02: `@real` (with `@group nightly`),
// with a test proving it" (testing.md rule 3: tests are hermetic). test-run.mjs preloads tests/helpers/hermetic.mjs.
// Bug behind it: a test read the real Claude keychain (#60).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runFiles } from "../../scripts/test-run.mjs";

const body = `import test from "node:test"; import assert from "node:assert/strict"; import net from "node:net"; import { createServer } from "node:http";
const tryConnect = (host, port) => new Promise(ok => { const s = net.connect({ host, port }); s.on("error", e => ok(e.code)); s.on("connect", () => { s.destroy(); ok("connected"); }); });
test("net", async () => {
  const srv = createServer((q, r) => r.end("x")); await new Promise(r => srv.listen(0, "127.0.0.1", r));
  assert.equal(await tryConnect("127.0.0.1", srv.address().port), "connected"); srv.close();
  await assert.rejects(fetch("http://10.255.255.1/"), e => /EHERMETIC/.test(String(e.cause?.message ?? e.message)));
  assert.equal(await tryConnect("10.255.255.1", 9), "EHERMETIC");
  assert.notEqual(await tryConnect("site.localhost", 9), "EHERMETIC"); // *.localhost is always this machine
  for (const h of ["localhost.example.com", "evil-localhost"]) assert.equal(await tryConnect(h, 9), "EHERMETIC");
});`;

test("a gated test file reaches loopback but not the outside network", async () => {
	const dir = mkdtempSync(join(tmpdir(), "phi-hermetic-"));
	writeFileSync(join(dir, "net.test.mjs"), `// @area tools @speed commit\n${body}`);
	const r = await runFiles(["net.test.mjs"], { cwd: dir, rerun: false, log: join(dir, "t.jsonl"), print: () => {} });
	assert.ok(r.ok, JSON.stringify(r));
});

test("a @real file is not blocked", async () => {
	const dir = mkdtempSync(join(tmpdir(), "phi-hermetic-"));
	writeFileSync(join(dir, "net.test.mjs"), `// @area tools @speed nightly @real\nimport test from "node:test"; import net from "node:net";
test("free", async () => { const code = await new Promise(ok => { const s = net.connect({ host: "10.255.255.1", port: 9 }); s.on("error", e => ok(e.code)); setTimeout(() => { s.destroy(); ok("pending"); }, 300); });
  if (code === "EHERMETIC") throw Error("blocked"); });`);
	const r = await runFiles(["net.test.mjs"], { cwd: dir, rerun: false, log: join(dir, "t.jsonl"), print: () => {} });
	assert.ok(r.ok, JSON.stringify(r));
});
