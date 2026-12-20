// @area relay/pins @speed commit
// @passes-on-base the rule held before; this change only sets PHI_TERM_ORPHAN_GRACE_MS=0 so the new 2-min hub-return wait (tested in flow-term-host-hub-restart) stays out of it; 12-20 the host is the Rust binary, so the process it looks for is phi-term-host-<hash>
// lead 2026-12-11: "20 term-host.ts processes from your tests are still running ... Make term-host exit when its parent
// hub goes away, and add a test that checks no term-host is left after a hub test."
// brook 2026-12-15 (code audit item 7): the host checks its hub every PHI_TERM_ORPHAN_MS; 50 ms here instead of 1 s.
// Rule: the terminal host the hub starts exits (with its tabs) once no hub that talked to it is alive (after
// PHI_TERM_ORPHAN_GRACE_MS, 0 here; the wait for a restarted hub is flow-term-host-hub-restart.test.mjs).
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const hosts = sock => { try { return execFileSync("pgrep", ["-f", `phi-term-host-[0-9a-f]+ --socket ${sock}`], { encoding: "utf8" }).trim().split("\n").filter(Boolean); } catch { return []; } };

test("a hub that dies without quitting leaves no terminal host behind", async () => {
	const sock = join(mkdtempSync(join(tmpdir(), "orphan-")), "term.sock");
	const hubFile = new URL("../../../plugins/remote/hub/remote-hub.ts", import.meta.url).pathname;
	const code = `const { startRemoteHub } = await import(${JSON.stringify(hubFile)});
const tk = "o".repeat(32), hub = await startRemoteHub({ token: tk, port: 0, transports: [], termSocket: ${JSON.stringify(sock)} });
const r = await fetch("http://127.0.0.1:" + hub.port + "/api/term/tabs", { method: "POST", headers: { authorization: "Bearer " + tk }, body: "{}" });
console.log(r.status); process.exit(0);`;
	const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, PHI_TERM_ORPHAN_MS: "50", PHI_TERM_ORPHAN_GRACE_MS: "0" } });
	let out = ""; child.stdout.on("data", d => { out += d; });
	await new Promise(ok => child.on("exit", ok));
	assert.equal(out.trim(), "200", "the hub opened a tab, so a host ran");
	for (let i = 0; i < 50 && hosts(sock).length; i++) await new Promise(r => setTimeout(r, 100));
	assert.deepEqual(hosts(sock), [], "the host exits once its hub is gone");
});
