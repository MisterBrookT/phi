// @area tools @speed commit
// phi-perf 12-20 (tools: "~/.phi/bin is never pruned"): each release with new Rust code adds a binary (~2 MB) to
// ~/.phi/bin, and building leaves a cargo target dir (~400 MB) per crate. Rule: after a release prune, only the binaries of
// releases still on disk stay; the target dirs go; files that are not ours stay.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("binaries of releases still on disk stay; others and the cargo target dirs go; other files stay", async () => {
	const d = mkdtempSync(join(tmpdir(), "bins-"));
	process.env.PHI_BIN_DIR = join(d, "bin"); mkdirSync(process.env.PHI_BIN_DIR);
	const { crateDir, crateHash, pruneBinaries } = await import("../../../plugins/remote/hub/rust-bin.ts");
	const rel = join(d, "r1"), src = crateDir("phi-hub");
	cpSync(src, join(rel, "apps/phi-hub"), { recursive: true, filter: p => !p.includes("/target") });
	const keep = `phi-hub-${crateHash(join(rel, "apps/phi-hub"))}`;
	for (const n of [keep, "phi-hub-0000000000000000", "phi-term-host-1111111111111111", "phi-cover-abc", "notes.txt"]) writeFileSync(join(process.env.PHI_BIN_DIR, n), "");
	mkdirSync(join(process.env.PHI_BIN_DIR, "target-phi-hub/release"), { recursive: true });
	const gone = pruneBinaries([rel]).sort();
	assert.deepEqual(gone, ["phi-hub-0000000000000000", "phi-term-host-1111111111111111", "target-phi-hub"]);
	assert.deepEqual(readdirSync(process.env.PHI_BIN_DIR).sort(), [keep, "notes.txt", "phi-cover-abc"].sort());
	assert.ok(existsSync(join(process.env.PHI_BIN_DIR, keep)));
});
