// @area relay/pins @speed commit
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyReleasePair, verifyPairSource } from "../../scripts/release-pair.mjs";

const trust = { baseRepo: "example/base", overlayRepo: "example/overlay", workflowId: 10 };
const base = "a".repeat(40), overlay = "b".repeat(40), newer = "c".repeat(40);
function fixture(id = 20, attempt = 1, baseSha = base) {
  const pair = { version: 1, baseSha, overlaySha: overlay, runId: id, runAttempt: attempt };
  const archive = Buffer.from(JSON.stringify(pair));
  const digest = `sha256:${createHash("sha256").update(archive).digest("hex")}`;
  const run = { id, run_attempt: attempt, workflow_id: trust.workflowId, path: ".github/workflows/pair.yml", head_branch: "main", status: "completed", conclusion: "success", event: "workflow_dispatch", head_sha: overlay, repository: { full_name: trust.overlayRepo }, head_repository: { full_name: trust.overlayRepo } };
  const artifact = { name: `phi-release-pair-${id}-${attempt}`, id: 100, expired: false, digest, workflow_run: { id, head_sha: overlay } };
  const sources = [];
  const io = { run: () => run, artifacts: () => [artifact], download: () => archive, manifest: bytes => JSON.parse(bytes), source: (...args) => sources.push(args) };
  return { run, artifact, io, sources, verify: previous => verifyReleasePair({ trust, id, attempt, previous, first: !previous, io }) };
}

test("shadow verifies exact evidence and forwards both immutable SHAs for ancestry checking", () => {
  const f = fixture(), proof = f.verify();
  assert.deepEqual(f.sources, [[trust.baseRepo, base, undefined], [trust.overlayRepo, overlay, undefined]]);
  assert.deepEqual(f.verify(proof), proof);
  const next = fixture(21, 1, newer);
  assert.equal(next.verify(proof).pair.baseSha, newer);
  assert.deepEqual(next.sources, [[trust.baseRepo, newer, base], [trust.overlayRepo, overlay, overlay]]);
});

test("shadow rejects failed, spoofed, absent, ambiguous, and inconsistent evidence before source fetch", () => {
  for (const [change, why] of [
    [f => { f.run.conclusion = "failure"; }, /successful trusted/],
    [f => { f.run.path = ".github/workflows/other.yml"; }, /successful trusted/],
    [f => { f.run.workflow_id++; }, /successful trusted/],
    [f => { f.run.head_branch = "topic"; }, /successful trusted/],
    [f => { f.run.head_repository = { full_name: "example/fork" }; }, /successful trusted/],
    [f => { f.io.artifacts = () => []; }, /ambiguous/],
    [f => { f.io.artifacts = () => [f.artifact, f.artifact]; }, /ambiguous/],
    [f => { f.artifact.expired = true; }, /not bound/],
    [f => { f.io.download = () => Buffer.from("change"); }, /digest/],
    [f => { f.io.manifest = bytes => ({ ...JSON.parse(bytes), overlaySha: newer }); }, /does not bind/],
  ]) {
    const f = fixture(); change(f);
    assert.throws(() => f.verify(), why);
    assert.deepEqual(f.sources, []);
  }
});

test("shadow rejects older runs and attempts, same-attempt substitution, and source rollback", () => {
  const accepted = fixture(20, 2).verify();
  const snapshot = JSON.stringify(accepted);
  assert.throws(() => fixture(19, 5).verify(accepted), /older/);
  assert.throws(() => fixture(20, 1).verify(accepted), /older/);
  assert.throws(() => fixture(20, 2, newer).verify(accepted), /attempt changed/);
  const rollback = fixture(21, 1, newer);
  rollback.io.source = (_repo, head, older) => {
    assert.equal(older, base);
    assert.equal(head, newer);
    throw Error("source is not a descendant of prior base");
  };
  assert.throws(() => rollback.verify(accepted), /not a descendant/);
  assert.equal(JSON.stringify(accepted), snapshot);
});

test("scratch Git source must be a protected-main ancestor and descend from the previous source", t => {
  const dir = mkdtempSync(join(tmpdir(), "phi-pair-git-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = join(dir, "origin");
  execFileSync("git", ["init", "-q", "-b", "main", origin]);
  const git = (...args) => execFileSync("git", ["-C", origin, ...args], { encoding: "utf8" }).trim();
  const commit = title => {
    git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", title, "--allow-empty");
    return git("rev-parse", "HEAD");
  };
  const initial = commit("initial"), current = commit("trusted main");
  git("checkout", "-qb", "untrusted", initial);
  const untrusted = commit("branch only");
  const source = `file://${origin}`;
  assert.doesNotThrow(() => verifyPairSource(dir, source, current, initial));
  assert.throws(() => verifyPairSource(dir, source, initial, current), /merge-base/);
  assert.throws(() => verifyPairSource(dir, source, untrusted), /merge-base/);
});
