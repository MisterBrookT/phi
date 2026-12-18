// @area relay/pins @speed commit
// brook 12-02: the release/nightly launchd jobs hard-coded http://127.0.0.1:7890; the proxy moved to 7897, git fetch failed
// 860 times and nothing went live from 11-30. "Never hard-code the proxy": mk net (~/.mlschedule/net-init.sh) is the one source.
// No plist under scripts/ sets a proxy or names a proxy port; each one runs its node script through net-init.sh.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

// mlinfra renamed ~/.mlkit to ~/.mlschedule (2026-12): the fallback works before and after `mls migrate-state`, which refuses while a plist names the old path.
const FALLBACK = 'for f in "$HOME/.mlschedule/net-init.sh" "$HOME/.mlkit/net-init.sh"; do [ -f "$f" ] &amp;&amp; . "$f" &amp;&amp; break; done';
const plists = readdirSync("scripts").filter(f => f.endsWith(".plist"));
test("launchd plists: no hard-coded proxy, env comes from mk net", () => {
	assert.ok(plists.length >= 2);
	for (const f of plists) {
		const s = readFileSync(`scripts/${f}`, "utf8");
		assert.doesNotMatch(s, /<key>(https?|all|no)_proxy<\/key>/i, `${f} sets a proxy key`);
		assert.doesNotMatch(s, /127\.0\.0\.1:\d{2,5}|localhost:\d{2,5}/, `${f} names a proxy port`);
		if (/node/.test(s)) assert.ok(s.includes(FALLBACK), `${f} sources mk net`);
	}
});

// brook 2026-12-19 02:20: svkit started the hub with a hard-coded proxy port while mls net said another; every pi died when the
// proxy dropped. No file in plugins/ or scripts/ names a local proxy port (127.0.0.1:78xx); the hub reads mls net (hub/net-env.ts).
test("no local proxy port literal in plugins/ or scripts/", () => {
	const bad = [];
	for (const top of ["plugins", "scripts"]) for (const f of readdirSync(top, { recursive: true })) {
		if (!/\.(m?[jt]s|sh|plist|json|toml)$/.test(f)) continue;
		const s = readFileSync(`${top}/${f}`, "utf8");
		if (/(127\.0\.0\.1|localhost):78\d\d\b/.test(s)) bad.push(`${top}/${f}`);
	}
	assert.deepEqual(bad, []);
});

test("launchd plists name .mlkit only inside the fallback line", () => {
	for (const f of plists) {
		const s = readFileSync(`scripts/${f}`, "utf8").replace(FALLBACK, "").split("\n").filter(l => !l.trim().startsWith("<!--"));
		assert.doesNotMatch(s.join("\n"), /\.mlkit/, `${f} names .mlkit outside the fallback`);
	}
});
