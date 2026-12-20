// @area relay/pins @speed commit
// 2026-12-20: "nothing survives a reload". A replacement proxy watch owns the poll.
import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { startProxyWatch } from "../../../plugins/remote/hub/net-env.ts";

test("only the replacement proxy poll checks the network", async t => {
	const options = { everyMs: 5, proxy: () => undefined, notify() {} };
	const old = startProxyWatch(options), current = startProxyWatch(options);
	t.after(() => { old.stop(); current.stop(); });
	await delay(50);
	assert.ok(current.checks > 0);
	assert.equal(old.checks, 0);
});
