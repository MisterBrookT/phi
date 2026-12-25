// Reads running pi-subagents async runs for one parent session, so the phone can show live helpers.
import { openSync, readdirSync, readFileSync, readSync, closeSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export interface RemoteHelper {
  id: string;
  agent: string;
  task: string;
  tools: number;
  activityAt: number;
  /** Milliseconds since last activity when the snapshot was taken, so phone clock skew does not matter. */
  idleMs: number;
  state: string;
  startedAt?: number;
}

/** Same root pi-subagents uses: PI_SUBAGENTS_TEMP_ROOT, else <tmpdir>/pi-subagents-uid-<uid>/async-subagent-runs. */
function subagentRunsDir(env: NodeJS.ProcessEnv = process.env): string {
  const root = env.PI_SUBAGENTS_TEMP_ROOT?.trim();
  const scope = typeof process.getuid === "function" ? `uid-${process.getuid()}` : "shared";
  return join(root ? resolve(root) : join(tmpdir(), `pi-subagents-${scope}`), "async-subagent-runs");
}

/** Finished runs of this session whose saved result pi-subagents will not deliver: this same Pi process started them under another
 *  owner id (a restart keeps the pid). A dead owner's result is handed over; a workflow reports its own children. */
export function refusedResults(sessionFile: string | undefined, owner: string | undefined, { dir = join(dirname(subagentRunsDir()), "async-subagent-results"), pid = process.pid } = {}): string[] {
  if (!sessionFile || !owner) return [];
  let names: string[];
  try { names = readdirSync(dir).filter(n => n.endsWith(".json")); } catch { return []; }
  return names.flatMap(n => {
    try {
      const r = JSON.parse(readFileSync(join(dir, n), "utf8"));
      return r.sessionId === sessionFile && !r.parentWorkflowRunId && r.completionOwnerProcess?.pid === pid && r.completionOwnerId !== owner ? [String(r.id)] : [];
    } catch { return []; }
  });
}

const alive = (pid: unknown) => {
  if (typeof pid !== "number" || pid <= 0) return true;
  try { process.kill(pid, 0); return true; } catch (error: any) { return error?.code === "EPERM"; }
};

/** status.json per run carries sessionId = the parent session file; only running runs are returned. */
export function runningHelpers(sessionFile: string | undefined, dir = subagentRunsDir(), now = Date.now()): RemoteHelper[] {
  if (!sessionFile) return [];
  let ids: string[];
  try { ids = readdirSync(dir); } catch { return []; }
  const helpers: RemoteHelper[] = [];
  for (const id of ids) {
    const file = join(dir, id, "status.json");
    try {
      // Runs untouched for 6 hours are finished or dead; skip parsing them.
      if (now - statSync(file).mtimeMs > 6 * 3600_000) continue;
      const status = JSON.parse(readFileSync(file, "utf8"));
      if (status?.sessionId !== sessionFile || status.state !== "running" || !alive(status.pid)) continue;
      // A parallel start's workflow wrapper has no tool counts; its children have their own status files (brook 11-10).
      if (status.mode === "workflow") continue;
      const steps: any[] = Array.isArray(status.steps) ? status.steps : [];
      const step = steps[Number(status.currentStep) || 0] ?? steps[0] ?? {};
      const name = typeof step.sessionName === "string" ? step.sessionName : "";
      const agent = String(step.agent || status.agent || "subagent");
      const task = name.startsWith(agent + ":") ? name.slice(agent.length + 1).trim() : name;
      const activityAt = Number(step.lastActivityAt || status.lastActivityAt || status.lastUpdate) || 0;
      helpers.push({
        id: String(status.runId || id),
        agent,
        task: task.slice(0, 200),
        tools: Number(status.toolCount ?? step.toolCount) || 0,
        activityAt,
        idleMs: activityAt ? Math.max(0, now - activityAt) : 0,
        state: String(step.activityState || status.activityState || "running"),
        startedAt: Number(step.startedAt || status.startedAt) || undefined,
      });
    } catch {}
  }
  return helpers.sort((a, b) => b.activityAt - a.activityAt).slice(0, 8);
}

/** brook 11-25 (workspace inspector): one helper as the phone inspector lists it, from the Mac's own subagent rows
 * (core/subagent-line.ts, the rows the Mac widget draws), plus where pi-subagents keeps its transcript
 * (plugins/subagents/backend shared/artifacts.ts: <session dir>/subagent-artifacts/<runId>_<agent>_transcript.jsonl). */
export interface InspectorHelper { id: string; agent: string; task: string; line: string; running: boolean; state?: string; startedAt?: number; endedAt?: number; transcript?: string; session?: string }
/** brook 12-20 (/v2/ sidebar: two workers both read "phi-personal"): the pi session id a helper run is, from the first
 * line of its session file (<parent session file minus .jsonl>/<runId>/run-0/session.jsonl, pi-subagents' layout), so the
 * sidebar can show the helper's task as that session's name. Cached per run; undefined when the file is not there yet. */
const runSessions = new Map<string, string>();
export function helperSession(sessionFile: string, runId: string): string | undefined {
  const key = sessionFile + "\0" + runId;
  if (runSessions.has(key)) return runSessions.get(key);
  try {
    const fd = openSync(join(sessionFile.replace(/\.jsonl$/, ""), runId, "run-0", "session.jsonl"), "r"), buf = Buffer.alloc(600);
    try { const n = readSync(fd, buf, 0, 600, 0), head = JSON.parse(buf.subarray(0, n).toString("utf8").split("\n")[0]);
      if (typeof head?.id === "string" && head.id) { runSessions.set(key, head.id.slice(0, 100)); if (runSessions.size > 200) runSessions.delete(runSessions.keys().next().value!); return head.id.slice(0, 100); } } finally { closeSync(fd); }
  } catch {}
  return undefined;
}
export function inspectorHelpers(rows: readonly { runId?: string; agent: string; task: string; line?: string; running?: boolean; state?: string; startedAt?: number; endedAt?: number }[], sessionFile: string | undefined): InspectorHelper[] {
  const dir = sessionFile ? join(dirname(sessionFile), "subagent-artifacts") : undefined;
  return rows.filter(r => r.runId).map(r => ({
    id: String(r.runId), agent: r.agent, task: r.task, line: r.line || [r.agent, r.task].filter(Boolean).join("  "), running: r.running !== false,
    ...(r.state ? { state: r.state } : {}), ...(r.startedAt ? { startedAt: r.startedAt } : {}), ...(r.endedAt && r.running === false ? { endedAt: r.endedAt } : {}),
    ...(dir ? { transcript: join(dir, `${r.runId}_${r.agent.replace(/[^\w.-]/g, "_")}_transcript.jsonl`) } : {}),
    ...(() => { const s = sessionFile && helperSession(sessionFile, String(r.runId)); return s ? { session: s } : {}; })(),
  }));
}
