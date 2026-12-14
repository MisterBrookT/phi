// Reads running pi-subagents async runs for one parent session, so the phone can show live helpers.
import { readdirSync, readFileSync, statSync } from "node:fs";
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
export interface InspectorHelper { id: string; agent: string; task: string; line: string; running: boolean; state?: string; startedAt?: number; endedAt?: number; transcript?: string }
export function inspectorHelpers(rows: readonly { runId?: string; agent: string; task: string; line?: string; running?: boolean; state?: string; startedAt?: number; endedAt?: number }[], sessionFile: string | undefined): InspectorHelper[] {
  const dir = sessionFile ? join(dirname(sessionFile), "subagent-artifacts") : undefined;
  return rows.filter(r => r.runId).map(r => ({
    id: String(r.runId), agent: r.agent, task: r.task, line: r.line || [r.agent, r.task].filter(Boolean).join("  "), running: r.running !== false,
    ...(r.state ? { state: r.state } : {}), ...(r.startedAt ? { startedAt: r.startedAt } : {}), ...(r.endedAt && r.running === false ? { endedAt: r.endedAt } : {}),
    ...(dir ? { transcript: join(dir, `${r.runId}_${r.agent.replace(/[^\w.-]/g, "_")}_transcript.jsonl`) } : {}),
  }));
}
