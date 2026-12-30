// @area tools @speed pr
// mackit 2026-12-30: phi owns the list of the services it needs; a release that changes the list has mackit read it, and nothing
// mackit says can fail a release.
import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyServices } from "../../scripts/release.mjs";

const root = mkdtempSync(join(tmpdir(), "phi-services-")), asked = join(root, "asked");
const release = (name, list) => { const d = join(root, name); mkdirSync(d); if (list !== undefined) writeFileSync(join(d, "services.yaml"), list); return d; };
const program = (name, body) => { const f = join(root, name); writeFileSync(f, `#!/bin/sh\necho "$*" >> "${asked}"\n${body}\n`); chmodSync(f, 0o755); return f; };
const a = release("a", "one"), same = release("same", "one"), b = release("b", "two"), none = release("none"), ok = program("ok", "exit 0");
const times = () => existsSync(asked) ? readFileSync(asked, "utf8").split("\n").filter(Boolean) : [];

test("mackit reads the list again only when a flip changed it, in either direction", () => {
	assert.equal(applyServices(a, same, { mackit: ok }), ""); assert.deepEqual(times(), []);
	assert.match(applyServices(a, b, { mackit: ok }), /applied/); assert.match(applyServices(b, a, { mackit: ok }), /applied/);
	assert.match(applyServices(undefined, a, { mackit: ok }), /applied/, "the first release");
	assert.deepEqual(times(), ["apply", "apply", "apply"]);
});
test("no mackit, a list that is gone, a mackit that fails or hangs: said, never thrown", () => {
	assert.equal(applyServices(a, b, { mackit: join(root, "not-there") }), "");
	assert.match(applyServices(a, none, { mackit: program("bad", "echo 'list phi: no file' >&2; exit 1") }), /keep running as they were: list phi: no file/);
	assert.match(applyServices(a, b, { mackit: program("slow", "exec sleep 20"), timeout: 300 }), /failed.*ETIMEDOUT/);
});
test("the public list names no home folder of a person and no machine", () => {
	const list = readFileSync(new URL("../../services.yaml", import.meta.url), "utf8");
	assert.match(list, /^ {2}phi-hub:$/m); assert.doesNotMatch(list, /\/Users\/|workspace|ssh |\.fun\b|(?!127\.0\.0\.1)\b\d+\.\d+\.\d+\.\d+/);
});
test("a rollback by the watch or the hub guard hands over both releases, so the list goes back too", async () => {
	const { rollBack } = await import("../../scripts/release-watch.mjs"), { rollBackHub } = await import("../../scripts/hub-guard.mjs"), { symlinkSync } = await import("node:fs");
	for (const back of [(o, restart) => rollBack({ ...o, restart }), (o, restart) => rollBackHub({ ...o, restart, kill() {}, isHub: () => false })]) {
		const phiHome = mkdtempSync(join(root, "home-")), dirs = ["new", "old"].map(n => join(phiHome, "releases", n)), got = [];
		for (const d of dirs) mkdirSync(d, { recursive: true }); symlinkSync(dirs[0], join(phiHome, "live"));
		await back({ phiHome, release: dirs[0], previous: dirs[1], why: "test" }, (...a) => got.push(a));
		assert.deepEqual(got, [dirs]);
	}
});
