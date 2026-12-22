// @area tools @speed commit
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 2026-12-09: "prepare for public": the relay host, home paths, the Gmail address and the tailnet name come from
// ~/.phi/config.json (or $HOME at install time), never from tracked files. CHANGELOG.md is history and stays as written.
// brook 2026-12-11: "Prepare phi for going public": the user name alone and the Mac's tailnet IP count too; fixtures use made-up names.
// brook 2026-12-14: "make phi open source now": brook's Chinese name too; Kaji lives only in its own repo (MisterBrookT/kaji);
// the 4u prompt and the personal WeChat groups and seed lines stay in phi-personal, never in the base.
import test from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const root = new URL("../", import.meta.url).pathname;
const PRIVATE = /brooktang\.fun|tangyinghao|Chen Kai|10\.197\.57\.46|yinghaotang\d*@|tangdemacbook|tailafcdb0|唐英豪|英豪|Yinghao Tang|Tang Yinghao/;

test("no tracked file holds brook's host, home path, mail address or tailnet name", () => {
	const hits = execSync(`git grep -nIE "${PRIVATE.source.replace(/\\/g, "\\\\")}" -- . ":!CHANGELOG.md" ":!tests/flow-no-private-names.test.mjs" || true`, { cwd: root, encoding: "utf8" }).trim();
	assert.equal(hits, "", "move these to ~/.phi/config.json or $HOME");
});

test("the launchd plist sources are templates: install writes this Mac's $HOME and checkout", () => {
	for (const f of ["dev.brook.phi-nightly", "dev.brook.phi-release"]) {
		const p = execSync(`cat scripts/${f}.plist`, { cwd: root, encoding: "utf8" });
		assert.match(p, /__HOME__/, f);
	}
	const pkg = JSON.parse(execSync("cat package.json", { cwd: root, encoding: "utf8" })).scripts;
	assert.match(pkg["nightly:install"], /sed .*__HOME__.*\$HOME.*__REPO__/);
	// The release install flow tests the staged template using a temporary home and managed checkout.
	assert.equal(pkg["release:install"], "node scripts/release-install.mjs");
});

test("the base holds no Kaji copy and no personal 4u prompt, WeChat groups or seed lines", () => {
	const files = execSync("git ls-files", { cwd: root, encoding: "utf8" }).split("\n");
	assert.deepEqual(files.filter(f => /^apps\/kaji\/|^plugins\/foryou\//.test(f)), []);
	const hits = execSync(`git grep -nIE "wechatWorkGroups|SEED_LINES" -- . ":!CHANGELOG.md" ":!tests/flow-no-private-names.test.mjs" || true`, { cwd: root, encoding: "utf8" }).trim();
	assert.equal(hits, "");
});
