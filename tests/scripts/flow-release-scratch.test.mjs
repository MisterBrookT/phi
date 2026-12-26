// @area tools @speed commit
// @passes-on-base 12-26 home guard: only the list of files copied for the check grew by phi-home.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

test("release smoke uses a private token and discards its home even on hub failure", t => {
	const dir = mkdtempSync(join(tmpdir(), "phi-smoke-test-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const home = join(dir, "operator"), tmp = join(dir, "tmp");
	const token = join(home, ".pi/agent/phi-remote/token");
	mkdirSync(dirname(token), { recursive: true });
	writeFileSync(token, "operator".repeat(8));
	mkdirSync(tmp);
	for (const path of ["scripts/release-check.mjs", "plugins/core/hub-paths.ts", "plugins/core/phi-home.ts"]) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		copyFileSync(new URL("../../" + path, import.meta.url), join(dir, path));
	}
	mkdirSync(join(dir, "plugins/remote/hub"), { recursive: true });
	writeFileSync(join(dir, "plugins/remote/hub/hub-service.ts"), `
		import { readFileSync } from "node:fs";
		import { dirname } from "node:path";
		import { remoteTokenPath } from "../../core/hub-paths.ts";
		export function startHubService({ tokenPath }) {
			const token = readFileSync(tokenPath, "utf8").trim();
			if (token === "operator".repeat(8)) throw Error("operator token copied");
			if (tokenPath !== remoteTokenPath || token.length < 32) throw Error("invalid session token");
			// tools 2026-12-24: the check runs without hermetic.mjs, so its hub and Pi must be given a tmux server of their own.
			if (dirname(process.env.PHI_TMUX_SOCKET ?? "/") !== process.env.HOME) throw Error("the live tmux server is in reach");
			throw Error("simulated hub failure");
		}
	`);
	const r = spawnSync(process.execPath, ["scripts/release-check.mjs"], {
		cwd: dir, encoding: "utf8", env: { HOME: home, TMPDIR: tmp, PI_OFFLINE: "1" },
	});
	assert.equal(r.status, 1, r.stderr);
	assert.match(r.stderr, /simulated hub failure/);
	assert.equal(readFileSync(token, "utf8"), "operator".repeat(8));
	assert.deepEqual(readdirSync(tmp).filter(f => f.startsWith("phi-release-")), []);
});
