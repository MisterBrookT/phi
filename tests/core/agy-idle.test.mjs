// @area tools @speed commit
// phi-perf 12-20: pi-agy-acp keeps its `antigravity acp` process (~150-230 MB with its --worker) 30 min after the last turn
// (hard-coded TTL in a package that is not ours). Rule: a Pi ends its own idle agy process once no turn ran for 5 min;
// never during a turn, never another Pi's, never the --worker directly (it goes with its parent).
import assert from "node:assert/strict";
import test from "node:test";
import { AGY_IDLE_MS, agyChildren, watchAgyIdle } from "../../plugins/core/agy-idle.ts";

const PS = [
	"  100     1 pi",
	"  200   100 /opt/homebrew/Caskroom/antigravity-cli/1.6.0/antigravity acp --gemini-dir /x --agent pi-bridge",
	"  201   200 /opt/homebrew/Caskroom/antigravity-cli/1.6.0/antigravity acp --worker --gemini_dir=/x",
	"  300   999 /opt/homebrew/Caskroom/antigravity-cli/1.6.0/antigravity acp --gemini-dir /x",
	"  400   100 /opt/homebrew/Caskroom/antigravity-cli/1.6.0/antigravity usage --output-format json",
	"  500   100 /opt/homebrew/bin/node /x/gmail-mcp/dist/index.js",
].join("\n");

test("only this Pi's agy acp parent is picked, not its worker, another Pi's, or `agy usage`", () => {
	assert.deepEqual(agyChildren(PS, 100), [200]);
	assert.deepEqual(agyChildren(PS, 999), [300]);
	assert.deepEqual(agyChildren(PS, 42), []);
});

test("the agy process ends after 5 idle minutes, never during a turn", async () => {
	const handlers = {}, pi = { on: (e, f) => { handlers[e] = f; } };
	let t = 0, ticks = 0;
	const killed = [];
	const realSetInterval = globalThis.setInterval;
	let tick;
	globalThis.setInterval = (f) => { tick = f; return { unref() {} }; };
	try {
		watchAgyIdle(pi, { now: () => t, ps: async () => (ticks++, PS), kill: p => killed.push(p), pid: 100 });
	} finally { globalThis.setInterval = realSetInterval; }
	const run = async () => { tick(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); };
	handlers.agent_start(); t = AGY_IDLE_MS * 3; await run();
	assert.deepEqual(killed, [], "a turn in progress keeps it");
	handlers.agent_settled(); t += AGY_IDLE_MS - 1; await run();
	assert.deepEqual(killed, [], "4:59 after the turn it stays");
	assert.equal(ticks, 0, "no ps call while not due");
	t += 1; await run();
	assert.deepEqual(killed, [200]);
});

// tools 12-20 (desk's Neon turns killed mid-turn): every /reload left the old watcher's timer running with stale state,
// so 5 min after a reload it killed this Pi's agy every minute, turn or not. Rule until the fix lands: loading the plugin
// starts no watcher.
test("the plugin entry starts no idle watcher (off until reload-safe)", async () => {
	const { default: agyIdle } = await import("../../plugins/core/agy-idle.ts");
	const on = [];
	agyIdle({ on: (e) => on.push(e) });
	assert.deepEqual(on, []);
});
