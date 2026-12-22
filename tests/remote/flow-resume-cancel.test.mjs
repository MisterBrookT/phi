// @area ui-phone @speed commit
import assert from "node:assert/strict";
import test from "node:test";
import { remoteResume } from "../../plugins/remote/session/resume.ts";

test("cancelling resume stops a scheduled or not-yet-scheduled retry", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const inFlight of [false, true]) {
    let calls = 0;
    const resume = remoteResume(async () => { calls++; throw new Error("fixture"); }, async () => {}, () => {}, () => assert.fail("unexpected retry"));
    const first = resume.start(null);
    if (!inFlight) await first;
    assert.equal(await resume.cancel(), true);
    await first;
    t.mock.timers.runAll();
    assert.equal(calls, 1);
  }
});

test("a failed rollback of partial connection does not suppress the retry", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const logs = [];
  const resume = remoteResume(async () => { if (++calls === 1) throw Error("fixture"); }, async () => { throw Error("cleanup fixture"); }, message => logs.push(message), () => assert.fail("unexpected warning"));
  await resume.start(null);
  t.mock.timers.runAll();
  assert.equal(calls, 2);
  assert.ok(logs.some(line => line.includes("cleanup")));
});
