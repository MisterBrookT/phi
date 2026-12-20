// @area relay/pins @speed pr
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("term-proxy imports without eagerly hashing the terminal host crate", async () => {
	const source = readFileSync(new URL("../../../plugins/remote/hub/term-proxy.ts", import.meta.url), "utf8");
	assert.doesNotMatch(source, /const hostCode = crateHash\(/);
	const mod = await import(`../../../plugins/remote/hub/term-proxy.ts?import-test=${Date.now()}`);
	assert.equal(typeof mod.termProxy, "function");
	assert.equal(typeof mod.termRelayAllowed, "function");
});
