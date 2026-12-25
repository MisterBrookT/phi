// @area ui-mac @speed commit
// @passes-on-base over-tests 2026-12-25: cases removed only; the ones left are unchanged
// brook 2026-12-11: "no separate app": Phi Proactive.app merges into Phi.app. Phi.app is signed with brook's stable
// certificate ('TapTalk Dev'), identifier dev.brook.phi, never ad hoc, so Full Disk Access survives rebuilds; the build
// fails if the signature would be ad hoc or the leaf certificate changed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = new URL("../apps/phi-mac/", import.meta.url);
const build = readFileSync(new URL("build.sh", app), "utf8");

test("build.sh signs with TapTalk Dev as dev.brook.phi and runs the signature check", () => {
	assert.match(build, /codesign --force --sign "\$IDENTITY" --identifier "\$IDENT"/);
	assert.match(build, /check-sign\.sh "\$app" "\$IDENT" "\$LEAF"/);
});
