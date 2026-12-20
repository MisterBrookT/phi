// brook 11-25 (CHANGELOG 11-25 workspace): the phone workspace reads a session's helpers and background ("cron") jobs.
// The Mac stores nothing new: helper transcripts (pi-subagents subagent-artifacts/<runId>_<agent>_transcript.jsonl) and
// job logs (bash fullOutputPath, else the in-memory output the snapshot carries) already exist; the hub only reads them.
import { open, stat } from "node:fs/promises";
import { remoteMessages, type RemoteMessage } from "../session/remote-state.ts";

export interface HubHelper { id: string; agent: string; task: string; line: string; running: boolean; state?: string; startedAt?: number; endedAt?: number; transcript?: string; session?: string }
export interface HubJob { id: string; command: string; label: string; state: string; started: number; ended?: number; exit?: number; last?: string; fullOutputPath?: string; tail?: string }

const str = (v: unknown, n: number) => typeof v === "string" ? v.slice(0, n) : "";
const num = (v: unknown) => Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined;

/** The snapshot's helpers and jobList, checked and capped (they come from the Mac plugin). */
export function cleanHelpers(v: unknown): HubHelper[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.filter(h => h && typeof h.id === "string" && h.id).slice(0, 24).map((h: any) => ({
    id: str(h.id, 100), agent: str(h.agent, 60) || "helper", task: str(h.task, 200), line: str(h.line, 300), running: h.running !== false,
    ...(h.state ? { state: str(h.state, 30) } : {}), ...(num(h.startedAt) ? { startedAt: num(h.startedAt) } : {}), ...(num(h.endedAt) ? { endedAt: num(h.endedAt) } : {}),
    ...(typeof h.transcript === "string" && h.transcript.endsWith("_transcript.jsonl") ? { transcript: h.transcript } : {}),
    ...(typeof h.session === "string" && /^[\w-]{1,100}$/.test(h.session) ? { session: h.session } : {}),
  }));
}
export function cleanJobs(v: unknown): HubJob[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.filter(j => j && typeof j.id === "string" && j.id).slice(-32).map((j: any) => ({
    id: str(j.id, 40), command: str(j.command, 240), label: str(j.label, 40) || "job", state: str(j.state, 20) || "running", started: num(j.started) ?? 0,
    ...(num(j.ended) ? { ended: num(j.ended) } : {}), ...(Number.isInteger(j.exit) ? { exit: j.exit } : {}), ...(j.last ? { last: str(j.last, 200) } : {}),
    ...(typeof j.fullOutputPath === "string" && j.fullOutputPath.startsWith("/") ? { fullOutputPath: j.fullOutputPath } : {}), ...(typeof j.tail === "string" ? { tail: j.tail.slice(-16_000) } : {}),
  }));
}
/** What phones see: no Mac paths, no log text (the job route serves that). */
export const publicHelpers = (hs?: HubHelper[]) => hs?.map(({ transcript: _t, ...h }) => h);
export const publicJobs = (js?: HubJob[]) => js?.map(({ fullOutputPath: _f, tail: _t, ...j }) => j);

const cache = new Map<string, { key: string; messages: RemoteMessage[] }>();
/** A helper's conversation, drawn by the normal chat renderer: the transcript's message records (last 300). */
export async function helperTranscript(h: HubHelper): Promise<{ id: string; agent: string; task: string; running: boolean; state?: string; messages: RemoteMessage[]; missing?: boolean }> {
  const head = { id: h.id, agent: h.agent, task: h.task, running: h.running, ...(h.state ? { state: h.state } : {}) };
  if (!h.transcript) return { ...head, messages: [], missing: true };
  try {
    const st = await stat(h.transcript), key = `${st.size}:${st.mtimeMs}`, hit = cache.get(h.transcript);
    if (hit?.key === key) return { ...head, messages: hit.messages };
    const f = await open(h.transcript, "r");
    let text: string;
    try { const start = Math.max(0, st.size - 4_000_000), buf = Buffer.alloc(st.size - start); await f.read(buf, 0, buf.length, start); text = buf.toString("utf8"); if (start) text = text.slice(text.indexOf("\n") + 1); } finally { await f.close(); }
    const raw: any[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try { const r = JSON.parse(line); if (r?.recordType === "message" && r.message && r.message.role !== "system") raw.push({ ...r.message, timestamp: r.message.timestamp ?? r.ts }); } catch {}
    }
    const messages = remoteMessages(raw, undefined, Math.max(0, raw.length - 600)).slice(-300);
    cache.set(h.transcript, { key, messages });
    if (cache.size > 20) cache.delete(cache.keys().next().value!);
    return { ...head, messages };
  } catch { return { ...head, messages: [], missing: true }; }
}

/** A job's log from byte offset `from` (a fresh open, from < 0, gets the last 64 KB). In-memory output has no stable offsets: it answers whole (reset). */
export async function jobLog(j: HubJob, from: number): Promise<{ id: string; command: string; state: string; exit?: number; text: string; next: number; reset: boolean; missing?: boolean }> {
  const head = { id: j.id, command: j.command, state: j.state, ...(j.exit !== undefined ? { exit: j.exit } : {}) };
  if (j.fullOutputPath) {
    try {
      const size = (await stat(j.fullOutputPath)).size, reset = !(from >= 0 && from <= size), start = reset ? Math.max(0, size - 65_536) : from;
      const len = Math.min(size - start, 1_000_000), buf = Buffer.alloc(len), f = await open(j.fullOutputPath, "r");
      try { await f.read(buf, 0, len, start); } finally { await f.close(); }
      return { ...head, text: buf.toString("utf8"), next: start + len, reset };
    } catch {}
  }
  if (typeof j.tail === "string") return { ...head, text: j.tail, next: -1, reset: true };
  return { ...head, text: "", next: -1, reset: true, missing: true };
}
