// @area ui-phone @speed pr @mac
// @passes-on-base 2026-12-26 the times moved to scripts/perf.mjs; same size budgets
// @mac: the chat-image thumbnail check needs macOS sips (remote-thumb.ts); on Linux the hub falls back to the original, ratio 1
// What the phone downloads for a heavy, fixed session (tests/helpers/remote-perf.mjs). Times are not judged here: a busy
// machine fails them with nothing wrong. The nightly tracks them (scripts/perf.mjs, phone.*).
import assert from "node:assert/strict";
import test from "node:test";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { budgets, heavySession, measurePayloads, pageGzipKB } from "../../helpers/remote-perf.mjs";

test("phone downloads stay within budget: page size, opening a heavy session, chat images", async t => {
	const token = "p".repeat(32), hub = await startRemoteHub({ token, port: 0 });
	t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`;
	const page = pageGzipKB();
	const load = await measurePayloads(base, token, heavySession());
	t.diagnostic(JSON.stringify({ pageGzipKB: page, ...load }));
	assert.ok(page <= budgets.pageGzipKB, `page ${page} KB > ${budgets.pageGzipKB}`);
	assert.ok(load.openKB <= budgets.openKB, `opening ${load.openKB} KB > ${budgets.openKB} (full would be ${load.fullKB})`);
	assert.ok(load.thumbRatio <= budgets.thumbRatio, `chat images are ${load.thumbRatio} of full size`);
});
