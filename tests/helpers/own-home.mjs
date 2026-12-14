// brook 2026-12-14 (audit: nightly reds since about #260 were not flakes): the full suite (`npm run ratchet`, the nightly's
// bisect) is one `node --test` over every file with one PHI_HOME, so files leaked state into each other through it:
// flow-term-otty saved kv term-ui {group: "project"} and flow-page-look saved open files, and the next term/settings files
// painted a different sidebar. Preloaded (`--import`) into each test process there: every file gets its own empty home.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.PHI_HOME = mkdtempSync(join(tmpdir(), "phi-test-home-"));
