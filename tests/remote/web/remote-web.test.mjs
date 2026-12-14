// brook 11-10: "can we add tests. so that migrating guarantee, ui behavior not changed?" (plan ~/Desktop/phi-remote-layout.md, step B).
// @area ui-phone @speed commit
// Replaces the byte-hash test (pieces moved into core/ and features/<name>/, so bytes stop being the guard; tests/ui-net-* are).
// build must use every piece under plugins/remote/web exactly once, and features.json must list every feature, all on by default.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const WEB = fileURLToPath(new URL("../../../plugins/remote/web/", import.meta.url));
const PLUGINS = fileURLToPath(new URL("../../../plugins/", import.meta.url));
// Base pieces under plugins/remote/web; a plugin's under plugins/<name>/web (its web.ts), named from plugins/.
const onDisk = [...readdirSync(WEB, { recursive: true }).filter(f => /\/(css|js)\/[^/]+\.ts$/.test(f)),
	...readdirSync(PLUGINS).filter(p => p !== "remote").flatMap(p => { try { return readdirSync(`${PLUGINS}${p}/web`, { recursive: true }).filter(f => /^(css|js)\/[^/]+\.ts$/.test(f)).map(f => `${p}/web/${f}`); } catch { return []; } })].sort();
const features = JSON.parse(readFileSync(WEB + "features.json", "utf8"));

test("build joins every piece on disk exactly once", async () => {
	const { allCss: cssPieces, allJs: jsPieces } = await import("../../../plugins/remote/web/build.ts");
	const used = [...cssPieces, ...jsPieces].map(p => p[1]);
	assert.equal(new Set(used).size, used.length, "a piece is listed twice");
	assert.deepEqual([...used].sort(), onDisk);
	for (const [feature, file, text] of [...cssPieces, ...jsPieces]) {
		assert.equal(feature, file.startsWith("core/") ? "core" : file.startsWith("features/") ? file.split("/")[1] : file.split("/")[0], file);
		assert.ok(text.length > 0, file);
	}
	const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
	for (const [, file, text] of [...cssPieces, ...jsPieces]) assert.ok(remoteAppHtml.includes(text), file + " missing from the page");
});

// brook 2026-12-10 (repo split): a plugin's web feature is on unless features.json sets it false; the file lists base features.
test("features.json lists every feature folder, all on by default; experiments are exp-*", async () => {
	const dirs = readdirSync(WEB + "features").sort();
	assert.deepEqual(Object.keys(features).sort(), dirs);
	assert.ok(Object.values(features).every(v => v === true));
	for (const x of ["exp-doodle"]) assert.ok(dirs.includes(x), x);
});

test("switching an experiment off leaves its pieces out", async () => {
	const { buildPage } = await import("../../../plugins/remote/web/build.ts");
	const { allCss: cssPieces, allJs: jsPieces } = await import("../../../plugins/remote/web/build.ts");
	const off = buildPage({ ...features, "exp-doodle": false });
	for (const [f, file, text] of [...cssPieces, ...jsPieces]) if (f.startsWith("exp-")) assert.ok(!off.includes(text), file);
	assert.ok(off.length < buildPage().length);
});
// brook 2026-12-09 (refactor phase 2b): a plugin's web.ts pieces are placed right after the base piece they name.
test("a plugin piece goes right after the base piece it names; an unknown one is an error", async () => {
	const { withPlugins } = await import("../../../plugins/remote/web/build.ts");
	assert.deepEqual(withPlugins([["core", "a", "A"], ["core", "b", "B"]], [{ feature: "x", file: "x1", after: "a", text: "X1" }, { feature: "x", file: "x2", after: "a", text: "X2" }]).map(p => p[1]), ["a", "x1", "x2", "b"]);
	assert.throws(() => withPlugins([["core", "a", "A"]], [{ feature: "x", file: "x1", after: "nope", text: "" }]), /no base piece nope/);
});

// brook 2026-12-12: "board is a plugin" (phi-personal plugins/board). A piece placed after a term/script/* file joins the
// new page only; today's page leaves it out instead of failing its build.
test("a plugin piece naming a new-page piece stays off today's page", async () => {
	const { v1Pieces } = await import("../../../plugins/remote/web/build.ts");
	const extra = [{ feature: "x", file: "x1", after: "a", text: "" }, { feature: "x", file: "x2", after: "t", text: "" }, { feature: "x", file: "x3", after: "nope", text: "" }];
	assert.deepEqual(v1Pieces(extra, [["core", "a", "A"]], [["core", "t", "T"]]).map(p => p.file), ["x1", "x3"]);
});
