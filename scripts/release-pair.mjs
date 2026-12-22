#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const sha = value => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const number = value => Number.isSafeInteger(value) && value > 0;
const repoName = value => typeof value === "string" && /^[\w.-]+\/[\w.-]+$/.test(value) && value.split("/").every(part => ![".", ".."].includes(part));
const workflowPath = ".github/workflows/pair.yml";
const artifactName = (id, attempt) => `phi-release-pair-${id}-${attempt}`;
const pairKeys = ["baseSha", "overlaySha", "runAttempt", "runId", "version"];

function requireMatch(ok, why) { if (!ok) throw Error(why); }
function pairShape(pair) {
  return pair && Object.keys(pair).sort().join() === pairKeys.join() && pair.version === 1 && sha(pair.baseSha) && sha(pair.overlaySha) && number(pair.runId) && number(pair.runAttempt);
}
function runMatches(run, trust, id, attempt) {
  return run?.id === id && run.run_attempt === attempt && run.workflow_id === trust.workflowId
    && run.path === workflowPath && run.head_branch === "main" && run.status === "completed" && run.conclusion === "success"
    && ["push", "workflow_dispatch"].includes(run.event) && sha(run.head_sha)
    && run.repository?.full_name === trust.overlayRepo && run.head_repository?.full_name === trust.overlayRepo;
}
function position(pair, old) { return Math.sign(pair.runId - old.runId || pair.runAttempt - old.runAttempt); }

/** Read-only shadow. Only successful evidence returns a new proof; never writes release state. */
export function verifyReleasePair({ trust, id, attempt, previous, first, io }) {
  requireMatch(repoName(trust.baseRepo) && repoName(trust.overlayRepo) && trust.baseRepo !== trust.overlayRepo && number(trust.workflowId), "Invalid trusted repository or workflow configuration");
  requireMatch(number(id) && number(attempt), "Invalid run or attempt");
  requireMatch(Boolean(first) !== Boolean(previous), "Pass a previous verified proof or explicitly start a new shadow history");
  if (previous) validatePrevious(previous, trust, id, attempt);
  const run = io.run(trust.overlayRepo, id, attempt);
  requireMatch(runMatches(run, trust, id, attempt), "Run is not a successful trusted main attempt");
  const artifact = findArtifact(io.artifacts(trust.overlayRepo, id), run);
  const archive = io.download(trust.overlayRepo, artifact.id);
  requireMatch(`sha256:${createHash("sha256").update(archive).digest("hex")}` === artifact.digest, "Pair artifact digest mismatch");
  const pair = io.manifest(archive);
  requireMatch(pairShape(pair) && pair.runId === id && pair.runAttempt === attempt && pair.overlaySha === run.head_sha, "Manifest does not bind the trusted run");
  if (previous && position(pair, previous.pair) === 0) requireMatch(artifact.digest === previous.digest && artifact.id === previous.artifactId, "Previously verified attempt changed");
  io.source(trust.baseRepo, pair.baseSha, previous?.pair.baseSha);
  io.source(trust.overlayRepo, pair.overlaySha, previous?.pair.overlaySha);
  return { trust, pair, artifactId: artifact.id, digest: artifact.digest };
}
function validatePrevious(previous, trust, runId, runAttempt) {
  requireMatch(pairShape(previous.pair) && /^sha256:[a-f0-9]{64}$/.test(previous.digest) && number(previous.artifactId), "Invalid previous proof");
  requireMatch(Object.keys(trust).every(key => previous.trust?.[key] === trust[key]), "Previous proof is from another trust configuration");
  requireMatch(position({ runId, runAttempt }, previous.pair) >= 0, "Evidence is older than the previous proof");
}
function findArtifact(artifacts, run) {
  const found = artifacts.filter(a => a.name === artifactName(run.id, run.run_attempt));
  requireMatch(found.length === 1, "Missing or ambiguous pair artifact");
  const a = found[0];
  requireMatch(!a.expired && number(a.id) && /^sha256:[a-f0-9]{64}$/.test(a.digest) && a.workflow_run?.id === run.id && a.workflow_run?.head_sha === run.head_sha, "Pair artifact is not bound to the trusted run");
  return a;
}

function localIO(root) {
  const exec = (cmd, args) => execFileSync(cmd, args, { cwd: root, timeout: 90_000, maxBuffer: 1 << 20, stdio: ["ignore", "pipe", "pipe"] });
  const api = (path, flags = []) => exec("gh", ["api", "--hostname", "github.com", ...flags, path]);
  return {
    run: (repo, id, attempt) => JSON.parse(api(`repos/${repo}/actions/runs/${id}/attempts/${attempt}`)),
    artifacts: (repo, id) => JSON.parse(api(`repos/${repo}/actions/runs/${id}/artifacts?per_page=100`, ["--paginate", "--slurp"])).flatMap(page => page.artifacts),
    download: (repo, id) => api(`repos/${repo}/actions/artifacts/${id}/zip`),
    manifest: archive => readManifest(root, archive, exec),
    source: (repo, head, older) => verifyPairSource(root, `https://github.com/${repo}.git`, head, older),
  };
}
export function verifyPairSource(root, url, head, older) {
  requireMatch(sha(head) && (older === undefined || sha(older)), "Invalid source commit");
  const dir = mkdtempSync(join(root, "source-"));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  const git = (...args) => execFileSync("git", ["-C", dir, "-c", "credential.https://github.com.helper=!gh auth git-credential", "-c", "http.followRedirects=false", ...args], { env: { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0" }, timeout: 90_000, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  git("init", "--bare", "-q");
  git("fetch", "-q", "--no-tags", "--no-write-fetch-head", "--", url, head, "refs/heads/main:refs/heads/trusted-main");
  requireMatch(git("cat-file", "-t", head) === "commit", "Source SHA does not name a commit");
  git("merge-base", "--is-ancestor", head, "refs/heads/trusted-main");
  if (older) git("merge-base", "--is-ancestor", older, head);
}
function readManifest(root, archive, exec) {
  const zip = join(root, "pair.zip");
  writeFileSync(zip, archive);
  requireMatch(exec("unzip", ["-Z1", zip]).toString().trim() === "pair.json", "Pair artifact must contain only pair.json");
  return JSON.parse(exec("unzip", ["-p", zip, "pair.json"]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = mkdtempSync(join(tmpdir(), "phi-release-pair-"));
  try {
    const [baseRepo, overlayRepo, workflowId, id, attempt, prior, ...extra] = process.argv.slice(2);
    requireMatch(prior && !extra.length, "Usage: node scripts/release-pair.mjs BASE_REPO OVERLAY_REPO WORKFLOW_ID RUN_ID RUN_ATTEMPT (--first | PREVIOUS_PROOF)");
    const first = prior === "--first";
    const previous = first ? undefined : JSON.parse(readFileSync(prior, "utf8"));
    console.log(JSON.stringify(verifyReleasePair({ trust: { baseRepo, overlayRepo, workflowId: Number(workflowId) }, id: Number(id), attempt: Number(attempt), previous, first, io: localIO(root) }), null, 2));
  } catch (error) {
    console.error(`[release-pair] ${error.message}`);
    process.exitCode = 1;
  } finally { rmSync(root, { recursive: true, force: true }); }
}
