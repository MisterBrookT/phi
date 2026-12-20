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

// A fake Pi plugin host: `load()` is one plugin load (a /reload loads again; the old copy's handlers stop being called,
// as Pi does). Timers go through the real single-timer table with setInterval captured, so a reload's timer replaces the
// old one exactly as in a live Pi.
function host() {
	const ticks = new Map(); let gen = 0, handlers = {};
	const real = { set: globalThis.setInterval, clear: globalThis.clearInterval };
	globalThis.setInterval = f => { const h = { id: Symbol(), unref() {} }; ticks.set(h.id, f); return h; };
	globalThis.clearInterval = h => { if (h?.id) ticks.delete(h.id); };
	return {
		load(watch, deps) { gen++; handlers = {}; const mine = gen; watch({ on: (e, f) => { handlers[e] = (...a) => mine === gen && f(...a); } }, deps); },
		emit: e => handlers[e]?.(),
		tick: async () => { for (const f of [...ticks.values()]) f(); for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); },
		timers: () => ticks.size,
		done: () => { globalThis.setInterval = real.set; globalThis.clearInterval = real.clear; delete globalThis.__phiTimers; },
	};
}

test("the agy process ends after 5 idle minutes, never during a turn", async t0 => {
	const h = host(); t0.after(h.done);
	let t = 0, ps = 0; const killed = [], state = { turns: 0, lastTurn: 0 };
	h.load(watchAgyIdle, { now: () => t, ps: async () => (ps++, PS), kill: p => killed.push(p), pid: 100, state });
	h.emit("agent_start"); t = AGY_IDLE_MS * 3; await h.tick();
	assert.deepEqual(killed, [], "a turn in progress keeps it");
	h.emit("agent_settled"); t += AGY_IDLE_MS - 1; await h.tick();
	assert.deepEqual(killed, [], "4:59 after the turn it stays");
	assert.equal(ps, 0, "no ps call while not due");
	t += 1; await h.tick();
	assert.deepEqual(killed, [200]);
});

// tools 12-20 (desk's Neon turns killed mid-turn): each /reload left the old watcher's timer running with its own stale
// turn state, so 5 min after a reload it killed agy every minute, mid-turn included. Rule: after any number of reloads
// there is one timer, a turn that runs past the idle time is never cut, and an idle Pi still gets its agy ended.
test("two reloads leave one timer; a long turn after them is never cut; idle after it still ends agy", async t0 => {
	const h = host(); t0.after(h.done);
	const { turnState } = await import("../../plugins/core/agy-idle.ts");
	let t = 0; const killed = [];
	const deps = { now: () => t, ps: async () => PS, kill: p => killed.push(p), pid: 100 };
	h.load(watchAgyIdle, deps); t += 1000; h.load(watchAgyIdle, deps); t += 1000; h.load(watchAgyIdle, deps);
	assert.equal(h.timers(), 1, "a reload replaces the timer");
	assert.ok(turnState() === globalThis.__phiAgyTurns, "one turn record per process");
	h.emit("agent_start");
	for (let i = 0; i < 12; i++) { t += 60_000; await h.tick(); }
	assert.deepEqual(killed, [], "a 12-minute turn after two reloads keeps its agy");
	h.emit("agent_settled"); t += AGY_IDLE_MS; await h.tick();
	assert.deepEqual(killed, [200], "5 idle minutes later it goes");
	delete globalThis.__phiAgyTurns;
});

test("a reload in the middle of a turn: no kill for the idle time after the load", async t0 => {
	const h = host(); t0.after(h.done);
	let t = 0; const killed = [];
	const deps = { now: () => t, ps: async () => PS, kill: p => killed.push(p), pid: 100 };
	h.load(watchAgyIdle, deps); h.emit("agent_start");
	t += 10 * 60_000; h.load(watchAgyIdle, deps); // the old copy's agent_settled is never called
	t += AGY_IDLE_MS - 1; await h.tick();
	assert.deepEqual(killed, [], "the turn that spanned the reload may still be running");
	delete globalThis.__phiAgyTurns;
});
