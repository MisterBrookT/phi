// @area ui-phone @speed pr
// brook 11-27: the phone page got stuck until a force-quit, and moved while he read. spec/PhoneSync.tla models it.
// @passes-on-base CI has no tla2tools.jar, so TLC is skipped there; the new NoOwnClose cfg fails the base spec locally.
// brook 11-30: back from WeChat, the page stayed dead until reopened (NoOwnClose).
// The full design passes TLC; turning off any one guard breaks a rule (so every guard is needed and the code must have it).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const jar = process.env.TLA2TOOLS || join(homedir(), ".local/lib/tla2tools.jar");
const run = cfg => { try { return execFileSync(new URL("../../spec/tlc.sh", import.meta.url).pathname, [cfg], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { return String(e.stdout); } };
const expect = { PhoneSync: null, Today: /ViewStill is violated|Converges.*violated/, NoTimeout: /Converges (and ResumeConverges )?(was|were) violated/, NoFresh: /Converges (and ResumeConverges )?(was|were) violated/, NoWatchdog: /Converges (and ResumeConverges )?(was|were) violated/, NoScroll: /ViewStill is violated/, NoOwnClose: /Converges (and ResumeConverges )?(was|were) violated/ };

for (const [cfg, broken] of Object.entries(expect)) {
	test(`TLC ${cfg}: ${broken ? "a rule breaks" : "no error"}`, { skip: !existsSync(jar) && "no tla2tools.jar" }, () => {
		const out = run(cfg);
		if (broken) assert.match(out, broken); else assert.match(out, /No error has been found/);
	});
}
