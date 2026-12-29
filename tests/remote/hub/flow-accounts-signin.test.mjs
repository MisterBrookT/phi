// @area ui-phone @speed pr
// brook 2026-12-28: the same Claude sign-in on a real tmux server, with a stand-in `claude`: the link comes whole though it is longer than the
// pane, the code reaches the login as typed, the login gets the account's own folder, and the session goes when it has passed.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fakeAccounts } from "../../helpers/fake-accounts.mjs";
import { testTmux } from "../../helpers/tmux-socket.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "acct-fl-"))), bin = join(dir, "bin"), configDir = join(dir, "it's here"), LINK = `https://claude.example/oauth/authorize?${"state=made-up&".repeat(20)}end`, CODE = "-l $(touch x) `id` ; made'up#code";
Object.assign(process.env, { PHI_HOME: dir, PHI_PACKAGES: dir, PATH: `${bin}:${process.env.PATH}`, SEEN: join(dir, "seen") }); mkdirSync(bin); mkdirSync(configDir);
writeFileSync(join(bin, "claude"), `#!/bin/sh\necho "Visit: ${LINK}"\nprintf 'Paste code here if prompted > '\nIFS= read -r code\nprintf '%s\\n' "$CLAUDE_CONFIG_DIR" "$BROWSER" "$*" "$code" > '${join(dir, "seen")}'\n`); chmodSync(join(bin, "claude"), 0o700);
const { accountsHub } = await import("../../../plugins/remote/hub/accounts.ts"), { closePhiDb } = await import("../../../plugins/core/phidb.ts"), { PHI_TMUX } = await import("../../../plugins/core/tmux-server.ts");

test("a sign-in through a real terminal", async t => {
	t.after(closePhiDb); const { tmux } = testTmux(t, PHI_TMUX), fake = fakeAccounts(dir); writeFileSync(join(dir, "config.json"), JSON.stringify({ accounts: [{ id: "cl", label: "Work", configDir }] }));
	fake.mode({ config: "config.json", facts: { cl: { provider: "claude", state: "signedOut", windows: [] } }, check: { ok: true, signedInAs: "work@x.test" } });
	const hub = accountsHub({ go: false, freshMs: 0 })({}), ask = async (method, path, body) => (await hub.route(method, `/api/accounts/signin${path}`, async () => body)).body;
	const until = async (what, ok) => { for (let n = 0; n < 300; n++) { const v = await what(); if (ok(v)) return v; await new Promise(r => { setTimeout(r, 25); }); } assert.fail("it did not come"); };
	assert.deepEqual(await ask("POST", "", { id: "cl" }), { created: true });
	assert.equal((await until(() => ask("GET", "/cl"), s => s.step === "open")).url, LINK);
	assert.deepEqual(await ask("POST", "/cl/input", { text: CODE }), { sent: true }); await until(() => ask("GET", "/cl"), s => s.step === "done");
	assert.deepEqual(readFileSync(join(dir, "seen"), "utf8").trimEnd().split("\n"), [configDir, "/usr/bin/true", "auth login", CODE]); assert.ok(!existsSync(join(dir, "x")));
	assert.equal(JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).accounts[0].email, "work@x.test");
	await until(() => { try { return tmux("ls"); } catch { return ""; } }, s => !s.includes("signin-cl"));
});
