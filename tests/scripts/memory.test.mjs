// @area tools @speed commit
// brook 2026-12-29: all of phi, the agents included, under 1 GB; `npm run memory` says who holds what.
import assert from "node:assert/strict";
import test from "node:test";
import { footprints, parts, processes, report } from "../../scripts/memory.mjs";

const PS = `
  100     1 /Users/x/.phi/live/bin/phi-hub-0abc12 run
  101   100 node /x/hub-service.ts
  102   100 /x/phi-cover
  200     1 node /x/pi --session a
  201   200 bash -c npm test
  202   201 node --test
  203   200 <defunct>
  300     1 /Applications/Phi.app/Contents/MacOS/phi-mac
  301     1 /System/x/com.apple.WebKit.WebContent
  302     1 /System/x/com.apple.WebKit.WebContent
  400     1 node /x/other.js
`;
const list = parts(processes(PS), new Map([[200, "paper"]]), pid => pid === 301);

test("every process of phi is in one part; another app's page, an unrelated node and an ended process are in none", () => {
	assert.deepEqual(list.map(p => [p.pid, p.part, p.name]).sort((a, b) => a[0] - b[0]), [
		[100, "phi server", "supervisor"], [101, "phi server", "server"], [102, "phi server", "privacy cover"],
		[200, "sessions", "paper"], [201, "jobs and subagents", "paper"], [202, "jobs and subagents", "paper"],
		[300, "Phi.app", "app"], [301, "Phi.app", "page"],
	]);
});

test("a session started by another session is counted once, as a session", () => {
	const both = parts(processes("1 0 launchd\n10 1 node pi\n11 10 node pi\n12 11 bash"), new Map([[10, "lead"], [11, "helper"]]));
	assert.deepEqual(both.map(p => [p.pid, p.part]), [[10, "sessions"], [11, "sessions"], [12, "jobs and subagents"]]);
});

test("footprint's units become MB", () => {
	const mb = footprints("node [101]: 64-bit    Footprint: 2 GB (16384 bytes per page)\nx [102]: 64-bit    Footprint: 512 KB (16384 bytes per page)\n");
	assert.deepEqual([...mb], [[101, 2048], [102, 0.5]]);
});

test("the parts add up to the total, and the last line says whether the goal is met", () => {
	const at = n => report(list, new Map(list.map(p => [p.pid, n])));
	assert.equal(at(100).total, 800); assert.match(at(100).text, /800 MB {2}all of phi, under the goal/);
	assert.match(at(200).text, /1600 MB {2}all of phi, over the goal/);
});
