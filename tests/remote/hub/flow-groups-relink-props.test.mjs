// @area relay/pins @speed commit
// brook 2026-12-15 (code audit): "finish the code audit ... (c) relinkParents: write the fast-check property (forest, no
// moved ids in parents, no self-parent, idempotent)". Rule: over any run of sessions appearing, reloading under a new id
// (same pid, or gone and back with its name and cwd), dying and being re-parented by brook (the POST route's loop check),
// relinkParents keeps the parent links a forest: no session is its own parent, no link names an id that moved, and a
// second pass over its own output changes nothing.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { relinkParents } from "../../../plugins/remote/hub/groups.ts";

const loops = (s, p, parents) => { for (let q = p, n = 0; q && n < 100; q = parents[q], n++) if (q === s) return true; return false; };
const step = fc.oneof(
	fc.record({ op: fc.constant("new"), name: fc.constantFrom("a", "b", "c") }),
	fc.record({ op: fc.constant("reload"), i: fc.nat(), byName: fc.boolean() }),
	fc.record({ op: fc.constant("die"), i: fc.nat() }),
	fc.record({ op: fc.constant("parent"), i: fc.nat(), j: fc.nat() }),
);

test("relinkParents keeps parents a forest with no moved ids, and is idempotent", () => {
	fc.assert(fc.property(fc.array(step, { maxLength: 30 }), steps => {
		let live = [], known = {}, parents = {}, n = 0, pid = 100, now = 1_000_000;
		for (const s of steps) {
			now += 1000;
			const pick = i => live[i % live.length];
			if (s.op === "new") live.push({ id: `s${n++}`, pid: pid++, name: s.name, cwd: "/w" });
			else if (!live.length) continue;
			else if (s.op === "reload") { const o = pick(s.i); live = live.filter(x => x !== o); live.push({ ...o, id: `s${n++}`, pid: s.byName ? pid++ : o.pid }); }
			else if (s.op === "die") live = live.filter(x => x !== pick(s.i));
			else { const a = pick(s.i).id, b = pick(s.j).id; if (a !== b && !loops(a, b, parents)) parents = { ...parents, [a]: b }; }
			const r = relinkParents(known, live, parents, now);
			known = r.known; parents = r.parents;
			for (const [k, v] of Object.entries(parents)) {
				assert.notEqual(k, v, `self-parent ${k} after ${JSON.stringify(steps)}`);
				assert.ok(!known[v]?.movedTo && !known[k]?.movedTo, `moved id in parents ${k}->${v}`);
				assert.ok(!loops(k, v, parents), `cycle through ${k}`);
			}
			assert.deepEqual(relinkParents(known, live, parents, now).parents, parents, "a second pass changes nothing");
		}
	}), { numRuns: Number(process.env.PHI_FC_RUNS) || 300 });
});
