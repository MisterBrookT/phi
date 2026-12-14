// @area relay/pins @speed commit
// @passes-on-base new model of current behaviour (invariant #9); it fails on the mutants tried: deploy to the live slot, flip before the check, a 5 s KV cache
// brook 12-10 (the invariants report, #9): "relay slot flips: model it with a small in-memory stand-in for the Worker's
// KV, and add a property test." The real router (worker/router/index.ts) and the real deploy plan (scripts/deploy-relay.mjs
// relayPlan, run the way mk gate runs it: steps in order, the rollback on the first failure) over a Map that stands in for
// KV `live`, with KV read errors, junk values, clock steps, page and socket requests in any order.
//   F1 the live slot (KV) always holds a build that passed its check: a deploy only uploads the idle slot, and any failure
//      leaves KV on, or flips it back to, the old checked slot.
//   F2 a page request reaches the slot KV named at the router's last good read, and that read is under 1 s old unless KV
//      failed or held junk since (then the last good value stays; blue before any).
//   F3 a socket's ?slot= always reaches that slot, whatever KV says.
import test from "node:test";
import assert from "node:assert/strict";
import { checkAsync, fc } from "../../../helpers/props.mjs";
import router, { resetLiveCache } from "../../../../plugins/remote/transports/cloudflare/worker/router/index.ts";
import { relayPlan } from "../../../../scripts/deploy-relay.mjs";

const SLOTS = ["blue", "green"];
const room = "a".repeat(64), ws = { upgrade: "websocket", origin: "https://rc.test" };

function world() {
	const kv = new Map([["live", "blue"]]), w = { kv, fail: false, builds: { blue: 1, green: 1 }, checked: { blue: 1, green: 1 }, next: 2, lastGood: { at: -Infinity, live: "blue" }, now: 0 };
	const slot = name => ({ fetch: r => new Response(name, { headers: { "x-live": r.headers.get("x-phi-live") ?? "" } }) });
	w.env = { LIVE: { get: async k => { if (w.fail) throw new Error("kv down"); return kv.get(k) ?? null; } }, BLUE: slot("blue"), GREEN: slot("green") };
	return w;
}
/** One shell step of the plan, against the model. Returns false when the step fails (mk gate then runs the rollback). */
function runStep(w, s, failing) {
	if (failing) { if (/^deploy /.test(s.name)) w.builds[s.name.slice(7)] = w.next++; return false; } // a half upload is a broken build
	const flip = s.cmd.match(/ live (blue|green) --remote$/);
	if (flip) { w.kv.set("live", flip[1]); return true; }
	if (/^deploy /.test(s.name)) { w.builds[s.name.slice(7)] = w.next++; return true; }
	if (/^check /.test(s.name)) { const t = s.name.slice(6); w.checked[t] = w.builds[t]; return true; }
	return true; // router redeploy, served-page check
}

const event = fc.oneof(
	fc.record({ t: fc.constant("deploy"), failAt: fc.option(fc.nat(5), { nil: undefined }), router: fc.boolean() }),
	fc.record({ t: fc.constant("kvDown"), on: fc.boolean() }),
	fc.record({ t: fc.constant("junk"), v: fc.constantFrom("red", "", "BLUE") }),
	fc.record({ t: fc.constant("tick"), ms: fc.integer({ min: 0, max: 2500 }) }),
	fc.record({ t: fc.constant("page") }),
	fc.record({ t: fc.constant("socket"), slot: fc.constantFrom("blue", "green", "red") }),
);

test("slot flips: live always checked, pages follow KV within 1 s, sockets keep their slot (any order)", async t => {
	const realNow = Date.now; t.after(() => { Date.now = realNow; });
	await checkAsync(fc.asyncProperty(fc.array(event, { maxLength: 30 }), async events => {
		resetLiveCache();
		const w = world(); Date.now = () => w.now; // the router reads its clock from Date.now
		// Router read model: what the router should have cached (the code's own 1 s rule, observed through liveSlot).
		const expectLive = () => {
			if (w.now - w.lastGood.at < 1000) return w.lastGood.live;
			const v = w.fail ? undefined : w.kv.get("live");
			const good = SLOTS.includes(v) ? v : w.lastGood.live;
			w.lastGood = { at: w.now, live: good };
			return good;
		};
		for (const e of events) {
			if (e.t === "deploy") {
				const live = w.kv.get("live");
				if (!SLOTS.includes(live)) continue; // deploy-relay reads /slots first; junk there stops it (its own test)
				const plan = relayPlan({ relay: "/r", scripts: "/s", live, changed: e.router ? ["plugins/remote/transports/cloudflare/worker/router/index.ts"] : [] });
				assert.equal(plan.target, live === "blue" ? "green" : "blue");
				const liveBuild = w.builds[live];
				let ok = true;
				for (const [i, s] of plan.steps.entries()) {
					if (!runStep(w, s, i === e.failAt)) { ok = false; break; }
					assert.equal(w.checked[w.kv.get("live")], w.builds[w.kv.get("live")], `F1 after step ${s.name}: live holds a checked build`);
				}
				if (!ok) w.kv.set("live", plan.rollback.match(/ live (blue|green) --remote$/)[1]);
				assert.equal(w.builds[live], liveBuild, "a deploy never touches the live slot");
			}
			else if (e.t === "kvDown") w.fail = e.on;
			else if (e.t === "junk") w.kv.set("live", e.v);
			else if (e.t === "tick") w.now += e.ms;
			else if (e.t === "page") {
				const want = expectLive();
				const r = await router.fetch(new Request("https://rc.test/"), w.env);
				assert.equal(await r.text(), want, "F2 a page goes to the live slot");
				assert.equal(r.headers.get("x-live"), want);
			}
			else if (e.t === "socket") {
				const want = expectLive(); // every request reads the live slot (and refreshes the cache)
				const r = await router.fetch(new Request(`https://rc.test/socket/${room}/phone?slot=${e.slot}`, { headers: ws }), w.env);
				assert.equal(await r.text(), SLOTS.includes(e.slot) ? e.slot : want, "F3 a socket keeps its slot");
			}
			const live = w.kv.get("live");
			if (SLOTS.includes(live)) assert.equal(w.checked[live], w.builds[live], `F1 live ${live} holds a checked build`);
		}
	}));
});
