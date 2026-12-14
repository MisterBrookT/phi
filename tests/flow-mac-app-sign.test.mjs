// @area ui-mac @speed commit
// brook 2026-12-11: "no separate app": Phi Proactive.app merges into Phi.app. Phi.app is signed with brook's stable
// certificate ('TapTalk Dev'), identifier dev.brook.phi, never ad hoc, so Full Disk Access survives rebuilds; the build
// fails if the signature would be ad hoc or the leaf certificate changed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const app = new URL("../apps/phi-mac/", import.meta.url);
const build = readFileSync(new URL("build.sh", app), "utf8");
const check = readFileSync(new URL("check-sign.sh", app), "utf8");

test("build.sh signs with TapTalk Dev as dev.brook.phi and runs the signature check", () => {
	assert.match(build, /IDENTITY="TapTalk Dev"/);
	assert.match(build, /IDENT=dev\.brook\.phi\n/);
	assert.match(build, /LEAF=[0-9a-f]{40}\n/);
	assert.match(build, /codesign --force --sign "\$IDENTITY" --identifier "\$IDENT"/);
	assert.doesNotMatch(build, /--sign "?-"?\s/, "never ad hoc");
	assert.match(build, /check-sign\.sh "\$app" "\$IDENT" "\$LEAF"/);
	assert.equal(JSON.parse(readFileSync(new URL("tauri.conf.json", app), "utf8")).identifier, "dev.brook.phi");
});

test("check-sign.sh rejects ad hoc, another identifier, another leaf", () => {
	assert.match(check, /adhoc/);
	assert.match(check, /Identifier=/);
	assert.match(check, /certificate leaf/);
});

test("no file names the old 'Phi Proactive' app", () => {
	const hits = [];
	const walk = d => { for (const n of readdirSync(d)) {
		if ([".git", "node_modules", "target", "dist"].includes(n) || n === "CHANGELOG.md" || n === "decisions.md" /* history: old entries are never edited */) continue;
		const p = join(d, n); const s = statSync(p);
		if (s.isDirectory()) walk(p); else if (s.size < 2e6 && p !== new URL(import.meta.url).pathname && readFileSync(p, "utf8").includes("Phi Proactive")) hits.push(p);
	} };
	walk(new URL("..", import.meta.url).pathname);
	assert.deepEqual(hits, []);
});
