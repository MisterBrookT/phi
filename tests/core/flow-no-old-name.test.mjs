// @area tools @speed commit
// @passes-on-base 2027-01-01: skips pdf.js (vendor/pdfjs), code of others kept unedited; the rule for our files is unchanged
// @passes-on-base 2026-12-30: allows pixInterface, the key in the other package's package.json that phi reads, and its event names (pix:x); the rule is unchanged
// @passes-on-base 2026-12-27: allows the address of the repo now called pix (was pi-x); the rule for phi's own old name is unchanged
// brook 2026-12-06: "use the new name, delete the old one" (pix -> phi, hard cut: no aliases, no shims).
// No tracked file may say the old name again, case-insensitive at a word start. Allowed: CHANGELOG.md (history), "pixel(s)",
// ffmpeg's -pix_fmt, base64 image data, the address MisterBrookT/pix (another repo: the extensions, called pi-x until 2026-12-27), and the Cloudflare Worker names (renaming them = new Workers + moving the domain).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../..", import.meta.url).pathname;
// The one-time id migration and its test name the old ids by design.
const skip = new Set(["CHANGELOG.md", "package-lock.json", "apps/phi-mac/Cargo.lock", "tests/core/flow-no-old-name.test.mjs", "scripts/migrate-model-ids.mjs", "tests/scripts/flow-migrate-model-ids.test.mjs"]);
const allowed = /\bpixInterface\b|\bpix:(?=[a-z"])|\bpixels?\b|\bpixel[A-Z]\w*|-pix_fmt|pix-relay-|pix-remote-relay|MisterBrookT\\?\/pix\b|data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/gi;

test("the old name pix is gone from the repo", () => {
	const files = execFileSync("git", ["-C", root, "ls-files"], { encoding: "utf8" }).split("\n").filter(f => f && !skip.has(f) && !f.includes("/vendor/pdfjs/"));
	const hits = [];
	for (const f of files) {
		if (/\bpix/i.test(f.replace(allowed, ""))) hits.push(`${f} (path)`);
		let text;
		try { text = readFileSync(join(root, f), "utf8"); } catch { continue; }
		if (text.includes("\0")) continue;
		text.split("\n").forEach((line, i) => { if (/\bpix/i.test(line.replace(allowed, ""))) hits.push(`${f}:${i + 1}`); });
	}
	assert.deepEqual(hits, []);
});
