// @area models @speed pr
// brook 2026-12-19 02:20 (net-safety item B): "must never happen again". Every pi died at 19:23 and 01:40-02:02 when the
// proxy dropped: Pi retries "fetch failed", but its default budget (3 retries, 2 s base, 60 s cap) is about a minute while
// the outages last 20+ min. Rule: the release writes a long network retry budget into Pi's settings.json (about an hour,
// at most 2 min apart), only where brook has not set one; a turn whose provider fails with "fetch failed" more times than
// Pi's default allows still finishes. Auth and limit errors stay non-retryable (pi-ai's classifier, unchanged).
import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { retryDelayMs } from "@earendil-works/pi-ai";
import { NET_RETRY, setPiRetry } from "../../scripts/release.mjs";
import { piSession, say } from "../helpers/pi-session.mjs";

test("the network retry budget covers a 20+ min outage, at most 2 min apart", () => {
	const total = Array.from({ length: NET_RETRY.maxRetries }, (_, i) => retryDelayMs(NET_RETRY, i + 1)).reduce((a, b) => a + b, 0);
	assert.ok(total >= 45 * 60_000, `total ${Math.round(total / 60_000)} min`);
	assert.ok(NET_RETRY.maxAgentDelayMs <= 120_000);
	assert.equal(NET_RETRY.enabled, true);
});

test("setPiRetry: writes the budget into Pi settings once, keeps brook's own values and other keys", () => {
	const agent = mkdtempSync(join(tmpdir(), "net-retry-")); mkdirSync(agent, { recursive: true });
	const f = join(agent, "settings.json");
	writeFileSync(f, JSON.stringify({ packages: ["../live"], theme: "t" }));
	assert.equal(setPiRetry(agent), true);
	assert.deepEqual(JSON.parse(readFileSync(f, "utf8")), { packages: ["../live"], theme: "t", retry: NET_RETRY });
	assert.equal(setPiRetry(agent), false, "already set: nothing written");
	writeFileSync(f, JSON.stringify({ retry: { maxRetries: 5, provider: { timeoutMs: 1 } } }));
	assert.equal(setPiRetry(agent), true);
	assert.deepEqual(JSON.parse(readFileSync(f, "utf8")).retry, { ...NET_RETRY, maxRetries: 5, provider: { timeoutMs: 1 } }, "brook's own value wins");
});

test("a turn whose provider fails 'fetch failed' 8 times then answers finishes under the phi budget", async (t) => {
	let n = 0;
	const h = await piSession(t, () => { if (n++ < 8) throw new Error("TypeError: fetch failed"); return say("back"); }, {
		tools: [], settings: { compaction: { enabled: false }, retry: { ...NET_RETRY, baseDelayMs: 1, maxAgentDelayMs: 5 } },
	});
	await h.session.prompt("hi");
	await h.until(() => h.settledCount() > 0 && !h.session.retryAttempt);
	const last = h.session.messages.at(-1);
	assert.equal(last.role, "assistant");
	assert.equal(last.stopReason, "stop");
	assert.deepEqual(last.content, [{ type: "text", text: "back" }]);
	assert.equal(n, 9);
});
