#!/usr/bin/env node
// After the full suite in the GitHub workflow `nightly` (job `after`): its nightly.json -> one auto-merge PR with the
// quarantine list and the lower file-size limits, and stale quarantine PRs closed (scripts/quarantine.mjs).
//   node scripts/nightly-after.mjs <nightly.json> [--count]   --count: this night counts as a green night (scheduled runs)
import { readFileSync } from "node:fs";
import { write } from "./file-size.mjs";
import { closeQuarantinePrs, openNightPr } from "./quarantine.mjs";

/** nightly.json -> what the quarantine needs; a suite that did not end (no files) says nothing about any test. */
export const nightRows = (r, count) => ({ at: r.at.slice(0, 10), flaky: r.flaky, failed: [...r.breaks, ...r.known.map(k => k.file)], count: count && r.files > 0 });

if (import.meta.main) {
	const night = nightRows(JSON.parse(readFileSync(process.argv[2], "utf8")), process.argv.includes("--count"));
	if (night.count) for (const p of closeQuarantinePrs([...night.flaky, ...night.failed], { log: console.error })) console.log(`closed ${p.url} (${p.why})`);
	console.log(await openNightPr(night, { lowerSizes: () => write() }) || "nothing to change");
}
