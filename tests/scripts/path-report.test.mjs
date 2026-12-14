// @area relay/pins @speed commit
// brook 2026-12-04: "measure Cloudflare relay vs Tailscale from the real phone, speed and stability, over a day."
// scripts/path-report.mjs: per path samples, failure %, p50/p90/p99 ms, longest outage (consecutive failures), per hour.
import test from "node:test";
import assert from "node:assert/strict";
import { summarize, format, sinceMs } from "../../scripts/path-report.mjs";

test("report math on fixture rows", () => {
  const H = 3600e3, rows = [];
  for (let i = 0; i < 10; i++) rows.push({ ts: i * 30e3, device: "iPhone", path: "relay", ok: 1, ms: (i + 1) * 10 });
  for (let i = 0; i < 10; i++) rows.push({ ts: H + i * 30e3, device: "iPhone", path: "tailnet", ok: i >= 3 && i < 6 ? 0 : 1, ms: i >= 3 && i < 6 ? 5000 : 50 });
  rows.push({ ts: H + 400e3, device: "iPhone", path: "tailnet", ok: 0, ms: 5000 });
  const s = summarize(rows);
  assert.deepEqual([s.relay.samples, s.relay.failures, s.relay.p50, s.relay.p90, s.relay.p99, s.relay.outage.n], [10, 0, 50, 90, 100, 0]);
  assert.deepEqual([s.tailnet.samples, s.tailnet.failures, s.tailnet.failPct, s.tailnet.p50, s.tailnet.outage.n], [11, 4, 36.4, 50, 3]);
  assert.equal(s.tailnet.outage.from, H + 90e3); assert.equal(s.tailnet.outage.to, H + 150e3);
  assert.equal(s.relay.hours.length, 1); assert.equal(s.tailnet.hours[0].failures, 4);
  assert.match(format(s), /tailnet: 11 samples, 4 failed \(36.4%\)/);
  assert.equal(sinceMs("24h"), 86400e3); assert.throws(() => sinceMs("x"));
});
