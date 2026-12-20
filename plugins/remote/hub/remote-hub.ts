// Local remote-control hub: a loopback HTTP service shared by every Pi session that ran /rc.
// Sessions push snapshots and long-poll for phone prompts; phones read Server-Sent Events.
import { localHosts, readPreviews, type TailnetWeb } from "../transports/tailscale/web.ts";
import { enabledTransports, probeCors, probePaths, trustedBy, type Transport } from "../transports/index.ts";
import { recordProbes } from "./path-probe.ts"; import { countUse } from "../../core/usage.ts";
import { pageRoutes } from "./page-routes.ts"; import { body, multiQuestions, validQuestion, type Body } from "./hub-input.ts";
import { pinProxy, sessionPorts } from "./pin-proxy.ts"; import { termProxy } from "./term-proxy.ts"; import { parentField } from "../../core/session-parent.ts";
import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { logAccess } from "./access-log.ts";
import { imageRef, remoteMessagesIn, type RemoteMedia, type RemoteMessage, type RemoteTool } from "../session/remote-state.ts";
import { validSubscription, type PushSender } from "../push/remote-push.ts";
import { remoteServiceWorker } from "../web/remote-sw.ts";
import { launchableFolder, listFolders, pastSessions, resumableSession, sessionFileById, listMemory, readMemory, recentFolders } from "../mac/remote-mac.ts";
import { renderRemoteMarkdown } from "../session/remote-markdown.ts";
import { checkRemotePath, listRemoteFiles, readEditable, createEditable, saveMarkdownImage, saveUpload, saveUploadChunk, saveEditable } from "../files/remote-files.ts";
import { servePreview } from "../preview/core.ts";
import { clampWidth } from "../preview/shared.ts";
import { webFrameHtml, webFrameHeaders } from "../web/web-frame.ts";
import { mediaThumbnail, remoteThumbnail } from "../files/remote-thumb.ts";
import { remoteIconPng, remoteIconSvg, remoteManifest } from "../web/remote-web.ts";
import { pageHtml, localBuild } from "./page-pick.ts"; import { autoThemes } from "../web/themes/theme-hub.ts";
import { liveActivity } from "../../core/live-line.ts"; import { quiet, quietly, quietlyVoid } from "../../core/stale.ts"; import { singleInterval } from "../../core/single-timer.ts";
import { withWorking, workingPart } from "../../core/screen-state.ts";
import { readControls, type NotifyEvents } from "../mac/mac-controls.ts";
import { phiHome } from "../../core/phi-home.ts";
import { pidAlive, sessionTree } from "./session-tree.ts";
import { ottySyncTick, type OttySyncDeps } from "../mac/otty-sync.ts";
import type { OttyPiPane, PaneState } from "../mac/otty-reconcile.ts";
import { registeredHubPlugins, type HubPlugin, type HubContext } from "../../core/hub-plugin.ts";

import { LEARN_ID, learnSession } from "./learn-session.ts";
import { queuedCids, sendQueue } from "./send-queue.ts";
import { remoteHost, remoteDefaultPort, remoteUploadsDir, readRemoteLinks } from "../../core/hub-paths.ts";

import { cleanHelpers, cleanJobs, helperTranscript, jobLog, publicHelpers, publicJobs, type HubHelper, type HubJob } from "./workspace-routes.ts";
export interface RemoteSnapshot {
  id: string;
  /** What each phone-sent id became: the chat message's timestamp, or "" when it was a command (brook 11-09: one row per message). */
  delivered?: Record<string, number | "">;
  /** The phone-sent ids this Pi took from the hub (newest last): the page shows such a message as delivered (brook 12-19). */
  got?: string[];
  name: string;
  /** True when the name is a Pi session name, not the fallback folder name. */
  /** parent: the session that started this one (core/session-parent.ts); the page nests it there (brook 12-11). */
  /** role: the agent role (PHI_AGENT); run: the workflow run it works for (PHI_RUN's run id first); the board shows both. */
  /** pid: the Pi process; a session with no session file keeps it across /reload while its id changes (groups.ts relinkParents). */
  named?: boolean; parent?: string; role?: string; run?: string; pid?: number;
  cwd: string;
  busy: boolean;
  /** A question tool call waiting for Brook; answerable from the phone. */
  question?: RemoteQuestion;
  /** Background jobs still running while the agent is idle: Pi will resume on its own. */
  waiting?: number;
  /** Chat asks/handoffs to other sessions without a reply yet ("Waiting for phi"); not running work. */
  /** Next scheduled background health check (epoch ms), shown on the phone like the Mac footer. */
  nextLook?: number;
  /** A running job's last N/M, e.g. "rerun 40/100". */
  progress?: string;
  messages: RemoteMessage[];
  streaming?: string;
  streamingHtml?: string;
  /** Context window use, and the latest Phi todo plan. */
  context?: { tokens: number | null; window: number; percent: number | null };
  todos?: { id: string; text: string; status: string; parentId?: string }[];
  /** What the session made: files it wrote or edited and PR/doc links (session/outputs.ts), newest first. */
  outputs?: import("../session/outputs.ts").SessionOutput[];
  /** The slash commands this Pi offers (name, one-line description), for the phone's / menu. */
  commands?: { name: string; description?: string; source?: string }[];
  /** This session's helpers (subagent rows) and background jobs, for the phone inspector (brook 11-25 workspace). Mac paths and log text stay in the hub. */
  helpers?: HubHelper[];
  jobList?: HubJob[];
  /** The one screen-state model (core/screen-state.ts): ordered rows every screen renders. */
  screen?: import("../../core/screen-state.ts").ScreenRow[];
  /** The Mac subagent widget's own rows (core/subagent-line.ts), drawn the same on the phone. */
  subagents?: { agent: string; task: string; startedAt?: number; model?: string; running?: boolean; endedAt?: number }[];
  footer?: { path?: string; work?: string; core?: string; waits?: string; metrics?: string; right?: string; status?: string };
  /** Current model and thinking level, and the choices the phone may switch between. */
  model?: { id: string; name: string };
  thinking?: string;
  models?: { id: string; name: string }[];
  thinkingLevels?: string[];
  /** The one model label (core/model-auto.ts modelLabel): "Auto: GPT-6.1 Sol, low". */
  modelLabel?: string;
  /** Earlier user messages on this branch that the phone may rewind to, like double Esc on the Mac. */
  rewinds?: { id: string; text: string }[];
}

/** `brook`: typed in the phone composer (POST /prompt); a plugin's queue() or note() never sets it. */
export interface RemotePrompt { text: string; images: { mimeType: string; data: string }[]; mode?: "steer" | "followUp" | "quiet"; cid?: string; brook?: true }
/** A phone request to stop the current Pi turn, like pressing Escape in the terminal. */
export interface RemoteAbort { abort: true }
type RemoteActionName = "reload" | "new" | "compact" | "close" | "delete";
const ACTIONS: readonly RemoteAction["action"][] = ["reload", "new", "compact", "close", "delete", "model", "cycleModel", "thinking", "answer", "rewind"];
export interface RemoteCommand { command: string }
export interface RemoteAction { action: RemoteActionName | "model" | "cycleModel" | "thinking" | "answer" | "rewind"; value?: string }
export interface RemoteQuestion { id: string; question: string; context?: string; options: { label: string; description?: string }[]; questions?: { header: string; question: string; context?: string; options: { label: string; description?: string }[] }[] }

interface Registered extends RemoteSnapshot {
  seenAt: number;
  updatedAt: number;
  /** brook 12-19 (hub-stability, session-tree.ts): first registered (the list's order); quiet with its pid alive; restored from phi.db. */
  createdAt: number; stale?: boolean; restored?: boolean;
  prompts: (string | RemotePrompt | RemoteAbort | RemoteAction | RemoteCommand)[];
  waiter?: (prompts: (string | RemotePrompt | RemoteAbort | RemoteAction | RemoteCommand)[]) => void;
  /** Phone-sent message ids already queued (idempotent send); they outlive snapshots. */
  cids?: string[];
}

/** A fresh open shows the last 5 whole turns; "Show earlier" asks for all. */
const relayTurns = 5;
const pollMs = 25_000;
// A relay frame base64-encodes the encrypted JSON again; leave room for that wrapper.
/**
 * Only the last `turns` turns (0 = all): from the `turns`-th last user message on. Tool calls and results
 * are messages too, so counting messages would cut a single turn. `older` counts what was left out.
 */
export function tailSession<T extends { messages: unknown[] }>(session: T, turns: number): T & { older?: number } {
  if (!(turns > 0)) return session;
  let start = session.messages.length, seen = 0;
  while (start > 0 && seen < turns) if ((session.messages[--start] as { role?: string })?.role === "user") seen++;
  if (seen < turns) start = 0;
  if (start === 0) return session;
  return { ...session, messages: session.messages.slice(start), older: start };
}
/** For the phone's first view: a tool (or a block message) carries Pi's collapsed preview; long input and full output are
 *  left out and load when Ctrl+O (or a tap on iPhone) expands every block. */
const toolPreviewChars = 240;
const big = (t: RemoteTool, chars: number) => (t.input?.length ?? 0) > chars || (t.output?.length ?? 0) > chars;
function lightSession<T extends { messages: RemoteMessage[] }>(session: T, chars = toolPreviewChars): T {
  let changed = false;
  const messages = session.messages.map(m => {
    if (m?.role === "system" && m.block && m.block.full.length > chars) { changed = true; return { ...m, block: { preview: m.block.preview, full: "" }, cut: true }; }
    if (m?.role !== "assistant" || !Array.isArray(m.tools) || !m.tools.some(t => big(t, chars))) return m;
    changed = true;
    return { ...m, tools: m.tools.map(t => big(t, chars) ? { ...t, input: "", output: t.output == null ? t.output : "", cut: true } : t) };
  });
  return changed ? { ...session, messages } : session;
}
// Callers outside the extension (hub service, relay agent, tests) keep importing these from the hub.

function sameToken(given: string | null | undefined, token: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}


function send(res: ServerResponse, status: number, value: unknown, type = "application/json") {
  const text = type === "application/json" ? JSON.stringify(value) : String(value);
  res.writeHead(status, {
    "content-type": `${type}; charset=utf-8`,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  res.end(text);
}

export interface RemoteHub {
  server: Server;
  port: number;
  close(): Promise<void>;
}

/** Start the hub on loopback. Rejects with EADDRINUSE when another session already hosts it. */
export interface RemoteHubOptions {
  token: string; port?: number; host?: string; push?: PushSender;
  /** The enabled transports (transports/index.ts; default from config `remote.transports`). The hub only asks them who is
   *  trusted, what the page probes and which Mac-local dev pages they can show; it names none of them. */
  transports?: Transport[];
  /** Mac-local dev-page routes (tests inject; default the first transport that has them). */
  devPages?: () => Promise<TailnetWeb | undefined>;
  webPreviews?: () => Record<string, string>;
  /** Where files sent from the phone composer are saved (default ~/.pi/agent/phi-remote/uploads). */
  uploadsDir?: string;
  /** Start a new Pi process with remote on in this already validated folder. */
  launch?: (dir: string, session?: string, first?: { prompt?: string; model?: string; sessionId?: string; name?: string; skill?: string; tmuxName?: string; env?: Record<string, string> }) => Promise<void>;
  /** Start (or keep) the tmux server on a socket from the hub process, so no terminal app owns it (POST /api/tmux). */
  ensureTmux?: (socket: string) => Promise<void>;
  /** Access log file (tests); default ~/.phi/remote/access.log. */
  accessLog?: string;
  /** Phi home for phi.db (tests pass a temp dir); default $PHI_HOME or ~/.phi. */
  phiHome?: string;
  home?: string; sessionsDir?: string; memoryRoot?: string; linksPath?: string; readClipboard?: () => Promise<string>;
  /** Milliseconds since the Mac keyboard or mouse was last used; injectable for tests. */
  macIdleMs?: () => number;
  /** How long one "visible" presence report counts as Phi on screen; injectable for tests. */
  presenceMs?: number;
  /** Event-stream ping period (default 5 s); injectable for tests. */
  eventPingMs?: number;
  timing?: { staleMs?: number; sweepMs?: number }; // tests: stale after 20 s without a PUT or poll, swept every 5 s
  /** Features that add their own routes, phone events and session fields (4u, …). */
  plugins?: HubPlugin[];
  /** Reconcile against Otty every 30 s (live panes are the truth for alive; sure orphan pi processes are killed). Off unless given. */
  ottySync?: (port: number) => OttySyncDeps;
  /** Told the registered session ids whenever the list changes (kept for the post-boot launch guard). */
  onRegistered?: (ids: string[]) => void; termSocket?: string; // termSocket: the terminal host's unix socket (term-host.ts)
}

/** Pushes are sent only once Brook has left the Mac this long. */
const macAwayMs = 5 * 60_000;

/** macOS HID idle time. Unknown counts as away, so a failure never swallows a notification. */
function readMacIdleMs(): number {
  try {
    const out = execFileSync("ioreg", ["-c", "IOHIDSystem", "-d", "4"], { encoding: "utf8", timeout: 1000 });
    const ns = /"HIDIdleTime" = (\d+)/.exec(out)?.[1];
    return ns ? Number(ns) / 1e6 : Infinity;
  } catch { return Infinity; }
}



export { multiQuestions };
const previewOf = (m: RemoteMessage | undefined) => m?.role === "system" && m.background ? `Job ${m.background.id}: ${m.background.state}` : m?.text.slice(0, 140) ?? "";

/** The agent events a session change raises, each gated by its toggle (Settings > Notifications, phi.db kv "mac-controls" notify). */
function agentEvents(old: Registered, next: Registered, on: NotifyEvents) {
  const out: { title: string; body: string; session: string; tag: string }[] = [], say = (body: string, tag: string) => out.push({ title: next.name, body, session: next.id, tag: `${tag}-${next.id}` });
  if (on.working && !old.busy && next.busy) say("Pi is working", "turn");
  if (on.ask && next.question && next.question.id !== old.question?.id) say("Pi has a question", "ask");
  if (on.done && old.busy && !next.busy && !next.waiting) say("Pi finished", "turn");
  return out;
}

export async function startRemoteHub(options: RemoteHubOptions): Promise<RemoteHub> {
  const { token, push } = options; const links = pageRoutes(); // frame check, web tabs, file tabs (page-routes.ts)
  // Notify the phone when a session finishes a turn, i.e. Pi is waiting for Brook. Background jobs
  // alone do not notify; when one ends Pi resumes, and that turn's end notifies. Only the session
  // name and outcome are sent, never message text: the push service can read the title.
  const notifyChanges = (old: Registered | undefined, next: Registered) => {
    if (!push || !old) return;
    // brook 11-17 ("one behaviour on Mac or away; only notifications differ"): no push while Brook is using the Mac.
    if ((options.macIdleMs ?? readMacIdleMs)() < macAwayMs) return;
    // Like chat apps: no notification on a phone that has Phi open on screen right now.
    // Idle but background work still running: Pi resumes by itself, so Brook is not needed yet.
    for (const n of agentEvents(old, next, readControls(options.phiHome ?? phiHome()).notify)) notifyPhones(n);
  };
  // A phone that switches apps may be suspended before its "hidden" report arrives, so a "visible"
  // report is only trusted until it expires. A push held back for an on-screen phone is sent then if
  // the phone went silent; any newer presence report means it was really showing Phi, so it stays quiet.
  const presenceMs = options.presenceMs ?? 25_000;
  const heldBack = new Set<ReturnType<typeof setTimeout>>();
  const onScreenNow = (endpoint: string) => (onScreen.get(endpoint) ?? 0) > Date.now();
  const notifyPhones = (message: { title: string; body: string; session: string; tag: string; view?: string }) => {
    for (const [endpoint, until] of onScreen) if (until > Date.now()) holdBack(message, endpoint, until);
    void quiet(() => push!.notify(message, onScreenNow));
  };
  const holdBack = (message: { title: string; body: string; session: string; tag: string; view?: string }, endpoint: string, until: number) => {
    const timer = setTimeout(quietly(() => {
      heldBack.delete(timer);
      if (onScreen.get(endpoint) === until) void quiet(() => push!.notify(message, other => other !== endpoint));
    }), until - Date.now() + 50);
    timer.unref?.();
    heldBack.add(timer);
  };
  // Phone endpoint -> time until which it counts as looking at Phi (refreshed every 10 s while visible).
  const onScreen = new Map<string, number>();
  const sessions = new Map<string, Registered>();
  let learnStartedAt = 0;
  const mediaBySession = new Map<string, Map<string, RemoteMedia>>();
  const phones = new Set<ServerResponse>();

  // Otty reconcile results: a label per session, and live Pi panes the hub has no entry for.
  let paneStates: Record<string, PaneState> = {}, unregistered: OttyPiPane[] = [], missing: Record<string, number> = {};
  const summary = () => { return [...sessions.values()]
    .sort((a, b) => b.createdAt - a.createdAt) // newest first, fixed: a stall or a heartbeat never moves a row
    .map((entry) => {
      const { id, name, named, cwd, busy, waiting, nextLook, progress, updatedAt, messages, todos, question } = entry;
      // The same text as this session's spinner row (core/live-line.ts), for every session list (brook 11-09).
      const live = liveActivity(entry);
      const last = messages.at(-1);
      const preview = previewOf(last);
      // The step it is on now: 4u uses this to see what brook is working on.
      const todo = todos?.find(t => t.status === "active")?.text.slice(0, 160);
      return { id, name, named, cwd, busy, ...parentField(entry.parent), waiting, nextLook, ...(progress ? { progress } : {}), updatedAt, preview, ...(live ? { live } : {}), ...(todo ? { todo } : {}), ...extraSummary(id), ...(question ? { asks: question.question.replace(/\s+/g, " ").slice(0, 160) || "?" } : {}) /* the question itself: 4u points at it (brook 11-17) */, ...(paneStates[id] ? { pane: paneStates[id] } : {}), ...(entry.stale ? { stale: true } : {}) };
    }).concat(unregistered.map(p => ({ id: p.sessionId, name: p.name || "Pi session", named: true, cwd: p.cwd, busy: p.state === "processing", waiting: 0, nextLook: undefined, updatedAt: 0, preview: "", pane: p.state, unregistered: true } as any))); };
  let lastIds = "";
  const publish = (event: string, data: unknown) => {
    if (event === "sessions" && options.onRegistered) { const ids = [...sessions.keys()].sort(), key = ids.join(","); if (key !== lastIds) { lastIds = key; options.onRegistered(ids); } }
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const phone of phones) phone.write(frame);
  };
  // Plugins: each gets the hub's shared pieces and adds routes, phone events and session fields.
  const ctx: HubContext = {
    publish: (event, data) => publish(event, data),
    notify: message => { if (push) notifyPhones(message); },
    liveSessions: () => [...sessions.values()].map(({ id, name, cwd, busy, pid, parent, waiting, question, todos, role, run, stale }) => ({ id, name, cwd, busy, ...(Number.isInteger(pid) && pid! > 0 ? { pid } : {}), parent, waiting, todos, asks: question?.question, role, run, ...(stale ? { stale } : {}) })),
    queue: (sid, text) => {
      const live = sessions.get(sid);
      if (!live) return false;
      live.prompts.push(live.busy ? { text, images: [], mode: "followUp" } : text);
      wake(live)
      return true;
    },
    note: (sid, text) => {
      const live = sessions.get(sid);
      if (!live) return false;
      live.prompts.push({ text, images: [], mode: "quiet" });
      wake(live)
      return true;
    },
    refreshSession: id => { advance(id); publish("sessions", summary()); },
  };
  const transports = enabledTransports(undefined, options.transports), hubPlugins = (options.plugins ?? registeredHubPlugins()).map(p => p(ctx));
  const extras = () => hubPlugins.flatMap(p => p.initial?.() ?? []);
  function extraSummary(id: string): Record<string, unknown> { return Object.assign({}, ...hubPlugins.map(p => p.summary?.(id) ?? {})) as Record<string, unknown>; }
  function extraSession(id: string, snapshot?: RemoteSnapshot): Record<string, unknown> { return Object.assign({}, ...hubPlugins.map(p => p.session?.(id, snapshot) ?? {})) as Record<string, unknown>; }
  // brook 11-25 (one-cursor protocol): every change to a session moves a hub-wide clock; the phone asks "after N".
  // The clock starts at wall time, so a cursor from an earlier hub is older than any session registered here (=> fresh open).
  let clock = Date.now();
  const tick = () => (clock = Math.max(clock + 1, Date.now()));
  type Track = { cursor: number; resetAt: number; metaAt: number; meta: string; ids: string[]; json: string[]; at: number[] };
  const tracks = new Map<string, Track>();
  /** Record what a session looks like now; returns true when it moved (and nudges phones). */
  const advance = (id: string) => {
    const s = sessions.get(id);
    if (!s) return false;
    const { messages, updatedAt: _u, ...meta } = publicSession(s);
    const json = messages.map(m => JSON.stringify(m)), metaJson = JSON.stringify(meta), old = tracks.get(id);
    if (!old || (old.ids.length && json.length && old.ids[0] !== messages[0]?.id)) {
      const c = tick();
      tracks.set(id, { cursor: c, resetAt: c, metaAt: c, meta: metaJson, ids: messages.map(m => m.id), json, at: json.map(() => c) });
      if (old) publish("cursor", { id, cursor: c });
      return true;
    }
    let c = 0;
    const now = () => (c ||= tick());
    const at = json.map((j, i) => (old.json[i] === j ? old.at[i] : now()));
    if (json.length < old.json.length) now();
    const metaAt = metaJson === old.meta ? old.metaAt : now();
    if (!c) return false;
    tracks.set(id, { cursor: c, resetAt: json.length < old.json.length ? c : old.resetAt, metaAt, meta: metaJson, ids: messages.map(m => m.id), json, at });
    publish("cursor", { id, cursor: c });
    return true;
  };
  /** The one read: what changed after cursor N. after=0 (or a cursor this hub cannot answer) is a fresh open of the last 5 turns,
   long tool text cut to Pi's preview; all=1 is every message, whole ("Show earlier", scripts). */
  const since = (s: Registered, after: number, all: boolean) => {
    const t = tracks.get(s.id)!;
    const { messages, updatedAt: _u, ...meta } = publicSession(s);
    if (!(after > 0) || after < t.resetAt || after > t.cursor || all) {
      const tail = all ? 0 : messages.length - tailSession({ messages }, relayTurns).messages.length;
      return { cursor: t.cursor, n: messages.length, reset: true, meta, changed: (all ? messages : lightSession({ messages: messages.slice(tail) }).messages).map((m, i) => [tail + i, m]) };
    }
    const changed: [number, unknown][] = [];
    t.at.forEach((c, i) => { if (c > after) changed.push([i, messages[i]]); });
    return { cursor: t.cursor, n: messages.length, ...(t.metaAt > after ? { meta } : {}), changed: lightSession({ messages: changed.map(x => x[1]) as RemoteMessage[] }).messages.map((m, k) => [changed[k][0], m]) };
  };
  const publicSession = ({ prompts: _p, waiter: _w, seenAt: _s, cids: _c, restored: _r, createdAt: _ca, ...s }: Registered) => ({ ...s, queued: queuedCids(_p), helpers: publicHelpers(s.helpers), jobList: publicJobs(s.jobList), messages: s.messages, streaming: s.streaming, streamingHtml: s.streamingHtml, updatedAt: s.updatedAt, ...extraSession(s.id, s) });
  // brook 12-19 (v2 audit, lost sends): a phone message waits in its session's queue until the session's poll takes it;
  // the queue outlives a stale drop (Pi reconnecting) and the hub process (send-queue.ts).
  type Prompt = string | RemotePrompt | RemoteAbort | RemoteAction | RemoteCommand;
  const queue = sendQueue<Prompt>(options.phiHome);
  const wake = (session: Registered) => {
    if (session.waiter && session.prompts.length) { const w = session.waiter; session.waiter = undefined; w(session.prompts.splice(0)); }
    queue.save(session.id, session.prompts);
  };
  const forget = (id: string, session = sessions.get(id)) => {
    if (!session) return;
    session.waiter?.([]);
    queue.hold(id, session.prompts);
    sessions.delete(id);
    mediaBySession.delete(id);
    tracks.delete(id);
  };
  const drop = (id: string) => {
    if (!sessions.has(id)) return;
    forget(id);
    tree.persist();
    publish("sessions", summary());
  };
  /** A PUT or poll: the session is live again. */
  const seen = (session: Registered) => { session.seenAt = Date.now(); if (session.stale) { session.stale = false; if (advance(session.id)) publish("sessions", summary()); } return undefined; };
  // brook 12-19 (hub-stability, session-tree.ts): a restarted hub starts with the last tree, stale until each Pi PUTs.
  const timing = { staleMs: 20_000, sweepMs: 5_000, ...options.timing }, tree = sessionTree(sessions, options.phiHome, timing.staleMs);
  tree.restore((r, now) => ({ ...r, named: !!r.named, busy: false, messages: [], seenAt: now, updatedAt: r.createdAt, prompts: queue.restore(r.id) }));
  [...sessions.keys()].forEach(advance);
  const sweep = singleInterval(`hub-sweep:${options.port}`, quietly(() => {
    // Dropped only when its Pi is gone; a quiet live one stays, stale. An open /next poll counts as alive (idle sessions skip identical PUTs).
    let changed = false;
    for (const [id, session] of sessions) {
      const r = session.waiter ? seen(session) : tree.check(session);
      if (r === "drop") forget(id); else if (r === "stale") advance(id);
      changed ||= !!r;
    }
    if (changed) { tree.persist(); publish("sessions", summary()); }
    queue.sweep();
  }), timing.sweepMs);
  sweep.unref();
  // GuardWatchdog (brook 11-27, spec/PhoneSync.tla): a data-only "ping" block every 5 s. EventSource drops ": comments", so the page's
  // watchdog sees this as a "message" event; the relay agent forwards only typed events, so it adds no relay traffic.
  const pinger = singleInterval(`hub-ping:${options.port}`, quietly(() => { for (const phone of phones) phone.write("data: ping\n\n"); }), options.eventPingMs ?? 5_000);
  pinger.unref();

  const server = createServer(quietlyVoid(async (req: IncomingMessage, res: ServerResponse) => {
    const t0 = performance.now();
    res.once("finish", quietly(() => logAccess({ method: req.method, path: req.url ?? "/", status: res.statusCode, ms: performance.now() - t0 }, options.accessLog)));
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;
      // One auth check for every route (page, API, event stream, push): the token, or a transport that vouches for the request.
      const trusted = !!await trustedBy(transports, req);
      if (req.method === "GET" && /^\/(index\.html|v[12]\/?)?$/.test(path)) return send(res, 200, pageHtml(path, req.headers.cookie, trusted), "text/html");
      if (req.method === "GET" && path === "/version") return send(res, 200, { build: localBuild }); // no token, like the relay's; only the build id
      if (req.method === "GET" && path === "/manifest.webmanifest") return send(res, 200, remoteManifest, "application/manifest+json");
      if (req.method === "GET" && path === "/sw.js") return send(res, 200, remoteServiceWorker, "text/javascript");
      if (req.method === "GET" && path.startsWith("/term/")) return await term.route(req, res, path); if (req.method === "GET" && path === "/icon.svg") return send(res, 200, remoteIconSvg, "image/svg+xml"); if (req.method === "GET" && path === "/icon.png") { res.writeHead(200, { "content-type": "image/png" }); return res.end(remoteIconPng); }

      // The empty sandboxed frame an HTML preview's bundle is written into (same shell the relay Worker serves).
      if (req.method === "GET" && path === "/phi-frame") { res.writeHead(200, webFrameHeaders); return res.end(webFrameHtml); }
      // Path probe (brook 12-04): no token, only the Mac time; page origins of the enabled transports may read it.
      if (path === "/api/ping" && (req.method === "GET" || req.method === "OPTIONS")) {
        res.writeHead(req.method === "GET" ? 200 : 204, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...probeCors(transports, req.headers.origin), "x-content-type-options": "nosniff" });
        return res.end(req.method === "GET" ? JSON.stringify({ t: Date.now() }) : undefined);
      }
      const bearer = req.headers.authorization?.replace(/^Bearer /, "");
      if (!trusted && !sameToken(bearer ?? url.searchParams.get("token"), token)) return send(res, 401, { error: "unauthorized" });

      if (path === "/api/push" && req.method === "GET") return push ? send(res, 200, { publicKey: await push.publicKey(), phones: await push.count() }) : send(res, 404, { error: "notifications are off" });
      if (path === "/api/push" && req.method === "POST") {
        if (!push) return send(res, 404, { error: "notifications are off" });
        const input = await body(req);
        if (typeof input?.presence === "string" && typeof input.endpoint === "string" && input.endpoint.length < 1000) {
          if (input.presence === "visible") onScreen.set(input.endpoint, Date.now() + presenceMs); else onScreen.delete(input.endpoint);
          if (onScreen.size > 20) onScreen.delete(onScreen.keys().next().value!);
          return send(res, 200, { ok: true });
        }
        if (typeof input?.unsubscribe === "string" && input.unsubscribe.length < 1000) { await push.unsubscribe(input.unsubscribe); onScreen.delete(input.unsubscribe); return send(res, 200, { ok: true }); }
        if (!validSubscription(input?.subscription)) return send(res, 400, { error: "invalid subscription" });
        await push.subscribe(input.subscription);
        if (input.test) await push.notify({ title: "phi", body: "Notifications are on", tag: "phi-test" });
        return send(res, 200, { ok: true });
      }
      if (req.method === "GET" && path === "/api/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write(`event: sessions\ndata: ${JSON.stringify(summary())}\n\n`);
        for (const [event, data] of extras()) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        phones.add(res);
        req.on("close", quietly(() => phones.delete(res)));
        return;
      }
      if (req.method === "GET" && path === "/api/sessions") return send(res, 200, summary()); // An image pasted into a terminal tab (the new page): saved like the chat page's large files; the page pastes its path.
      if (req.method === "POST" && path === "/api/term/upload") { const { status, ...result } = saveUploadChunk(await body(req), options.uploadsDir ?? remoteUploadsDir); return send(res, status, result); }
      if (path.startsWith("/api/term/")) return await term.route(req, res, path);
      if (req.method === "GET" && path === "/api/extras") return send(res, 200, extras()); if (req.method === "GET" && path === "/api/theme") return send(res, 200, autoThemes());
      for (const p of hubPlugins) {
        const r = await p.route?.(req.method ?? "GET", path, () => body(req));
        if (r) return send(res, r.status, r.body);
      }
      if (req.method === "GET" && path === "/api/folders") {
        const browse = await listFolders(url.searchParams.get("path") ?? "", options.home);
        if (!browse) return send(res, 404, { error: "folder unavailable" });
        return send(res, 200, { ...browse, recent: url.searchParams.get("path") ? undefined : await recentFolders(options.sessionsDir) });
      }
      if (req.method === "POST" && path === "/api/launch") {
        if (!options.launch) return send(res, 404, { error: "starting sessions is unavailable" });
        const b = await body(req), dir = await launchableFolder(b?.path, options.home, options.sessionsDir);
        if (!dir) return send(res, 400, { error: "choose a folder in your home directory" });
        // New chat from the phone: the first message (and model) start Pi, so nothing runs until brook sends.
        const prompt = typeof b?.prompt === "string" && b.prompt.trim() ? b.prompt.slice(0, 100_000) : undefined;
        const model = typeof b?.model === "string" && /^[\w.:/-]{1,120}$/.test(b.model) ? b.model : undefined;
        try { await (prompt || model ? options.launch(dir, undefined, { prompt, model }) : options.launch(dir)); } catch (error) { return send(res, 500, { error: `Could not start Pi: ${error instanceof Error ? error.message : String(error)}` }); }
        return send(res, 202, { started: true, path: dir });
      }
      // brook 11-15: the learn session (hub/learn-session.ts) opens idle in ~, learn skill on; a live one is just shown.
      if (req.method === "POST" && path === "/api/learn") {
        // One learn session only (11-15: five fast taps before it joined made five tabs): a start in flight counts as live.
        if (sessions.has(LEARN_ID) || Date.now() - learnStartedAt < 60_000) return send(res, 200, { started: false, id: LEARN_ID });
        learnStartedAt = Date.now();
        if (!options.launch) return send(res, 404, { error: "starting sessions is unavailable" });
        const l = learnSession(options.home);
        try { await options.launch(l.cwd, undefined, { sessionId: l.id, name: l.name, skill: l.skill }); } catch (error) { learnStartedAt = 0; return send(res, 500, { error: `Could not start Pi: ${error instanceof Error ? error.message : String(error)}` }); }
        return send(res, 202, { started: true, id: LEARN_ID });
      }
      // Reopen a saved session, like `pi -r` on the Mac. Live sessions are already in the list.
      if (req.method === "GET" && path === "/api/past") return send(res, 200, await pastSessions(options.sessionsDir, new Set(sessions.keys())));
      // brook 12-18 (tmux-owner): also by session id, so the lead can move a live session into the hub's tmux server: same
      // file and id; its name and parent (PI_SESSION_ID) are kept when given. Body: { path } or { id, name?, parent? }.
      if (req.method === "POST" && path === "/api/resume") {
        if (!options.launch) return send(res, 404, { error: "starting sessions is unavailable" });
        const b = await body(req);
        const target = await resumableSession(typeof b?.id === "string" && /^[\w-]{1,100}$/.test(b.id) ? await sessionFileById(b.id, options.sessionsDir) : b?.path, options.sessionsDir);
        if (!target) return send(res, 400, { error: "choose a saved session" });
        const name = typeof b?.name === "string" && /^[^\0\n]{1,80}$/.test(b.name) ? b.name : undefined, parent = typeof b?.parent === "string" && /^[\w-]{1,100}$/.test(b.parent) ? b.parent : undefined;
        try { await (name || parent ? options.launch(target.cwd, target.file, { ...(name ? { tmuxName: name.replace(/[.:]/g, "_") } : {}), ...(parent ? { env: { PI_SESSION_ID: parent } } : {}) }) : options.launch(target.cwd, target.file)); } catch (error) { return send(res, 500, { error: `Could not start Pi: ${error instanceof Error ? error.message : String(error)}` }); }
        return send(res, 202, { started: true, path: target.cwd });
      }
      // Callers outside the hub (a pi in Otty, a Settings tab) never start Phi's tmux server: they ask here, then run `tmux -N`.
      if (req.method === "POST" && path === "/api/tmux") {
        if (!options.ensureTmux) return send(res, 404, { error: "tmux is unavailable" });
        const socket = (await body(req))?.socket ?? "phi";
        if (typeof socket !== "string" || !/^[\w-]{1,64}$/.test(socket)) return send(res, 400, { error: "bad socket" });
        try { await options.ensureTmux(socket); } catch (error) { return send(res, 500, { error: `Could not start tmux: ${error instanceof Error ? error.message : String(error)}` }); }
        return send(res, 200, { socket });
      }
      if (req.method === "GET" && path === "/api/clipboard") {
        // What an agent copied on the Mac (pbcopy), so brook can take it on the phone. Text only, capped.
        try { const text = await (options.readClipboard ?? (async () => execFileSync("pbpaste", { encoding: "utf8", timeout: 3000, maxBuffer: 1 << 20 })))(); return send(res, 200, { text: String(text).slice(0, 200_000) }); }
        catch { return send(res, 500, { error: "Could not read the Mac clipboard" }); }
      }
      if (req.method === "GET" && path === "/api/links") return send(res, 200, await readRemoteLinks(options.linksPath));
      if (req.method === "GET" && path === "/api/memory") return send(res, 200, await listMemory(options.memoryRoot));
      if (req.method === "GET" && path === "/api/memory/file") {
        const file = await readMemory(url.searchParams.get("path"), options.memoryRoot);
        return file ? send(res, 200, { path: file.path, html: renderRemoteMarkdown(file.text) }) : send(res, 404, { error: "file unavailable" });
      }
      const mediaGet = path.match(/^\/api\/sessions\/([^/]+)\/media\/([a-f0-9]{64})$/);
      if (req.method === "GET" && mediaGet) {
        const id = decodeURIComponent(mediaGet[1]);
        if (!sessions.has(id)) return send(res, 404, { error: "session is no longer connected" });
        const media = mediaBySession.get(id)?.get(mediaGet[2]);
        if (!media) return send(res, 404, { error: "image unavailable" });
        // The chat shows a small copy (~640 px JPEG); the full image loads only when brook opens it.
        if (url.searchParams.get("thumb") === "1") return send(res, 200, { ...media, ...(await mediaThumbnail(media)) });
        return send(res, 200, media);
      }
      // Mac files named in chat or browsed in the Files panel; remote-files.ts checks every path.
      // Phone editor: open and save existing Markdown/text files; saveEditable refuses stale overwrites.
      const makeMatch = path.match(/^\/api\/sessions\/([^/]+)\/file\/(create|image|upload|chunk)$/);
      if (makeMatch && req.method === "POST") {
        if (!sessions.has(decodeURIComponent(makeMatch[1]))) return send(res, 404, { error: "session is no longer connected" });
        const roots = { home: options.home, hubRoot: options.memoryRoot };
        const input = await body(req);
        const { status, ...result } = makeMatch[2] === "create" ? createEditable(input, roots) : makeMatch[2] === "chunk" ? saveUploadChunk(input, options.uploadsDir ?? remoteUploadsDir) : makeMatch[2] === "upload" ? saveUpload(input, options.uploadsDir ?? remoteUploadsDir) : saveMarkdownImage(input, roots);
        return send(res, status, result);
      }
      const editMatch = path.match(/^\/api\/sessions\/([^/]+)\/file\/(source|save)$/);
      if (editMatch && (req.method === "GET" && editMatch[2] === "source" || req.method === "POST" && editMatch[2] === "save")) {
        if (!sessions.has(decodeURIComponent(editMatch[1]))) return send(res, 404, { error: "session is no longer connected" });
        const roots = { home: options.home, hubRoot: options.memoryRoot };
        const { status, ...result } = editMatch[2] === "source" ? readEditable(url.searchParams.get("path"), roots) : saveEditable(await body(req), roots);
        return send(res, status, result);
      }
      // Phone only: a Mac-local dev link (localhost/LAN) becomes a transport's https URL for that port (Tailscale Serve, tailnet-only).
      if (req.method === "GET" && path === "/api/web-map") { const web = await (options.devPages ?? (() => transports.find(t => t.devPages)?.devPages?.() ?? Promise.resolve(undefined)))(); const previews = options.webPreviews ? options.webPreviews() : readPreviews(); return send(res, 200, { ...(web ?? { ports: [] }), local: web?.local?.length ? web.local : localHosts(), previews }); }
      // /rc status: each enabled transport's state, the primary first.
      if (req.method === "GET" && path === "/api/transports") return send(res, 200, await Promise.all(transports.map(async t => ({ name: t.name, label: t.label, ...await t.status().catch(e => ({ state: "down", detail: String(e?.message ?? e) })) }))));
      if (req.method === "GET" && path === "/api/ping/config") return send(res, 200, { paths: await probePaths(transports) });
      if (req.method === "POST" && path === "/api/usage") return send(res, 200, { ok: countUse((await body(req))?.name, Date.now(), options.phiHome) }); if (req.method === "POST" && path === "/api/ping/log") return send(res, 200, { ok: true, n: recordProbes(await body(req), options.phiHome) });
      if (req.method === "POST" && path === "/api/pin-proxy") { const r = await pinProxy(await body(req), { autoPorts: () => new Set([...sessionPorts([...sessions.values()].flatMap(x => x.messages), Date.now(), [Number((server.address() as AddressInfo | null)?.port)]), ...links.ports()]), blocked: [Number((server.address() as AddressInfo | null)?.port)] }); return send(res, r.status, r.body); }
      { const r = await links.route(req.method ?? "", path, url.searchParams, { hubPort: Number((server.address() as AddressInfo | null)?.port), home: options.home, memoryRoot: options.memoryRoot }); if (r) return send(res, r.status, r.body); } // page-routes.ts
      // Mac files and links on the phone: the folder list, album thumbnails, and every preview through preview/core.ts.
      const fileMatch = path.match(/^\/api\/sessions\/([^/]+)\/(files|file\/thumb|preview)$/);
      if (req.method === "GET" && fileMatch) {
        const session = sessions.get(decodeURIComponent(fileMatch[1]));
        if (!session) return send(res, 404, { error: "session is no longer connected" });
        const roots = { home: options.home, hubRoot: options.memoryRoot };
        const target = url.searchParams.get("path");
        if (fileMatch[2] === "files") {
          const list = listRemoteFiles(target || (checkRemotePath(session.cwd, roots)?.dir ? session.cwd : ""), roots);
          return list ? send(res, 200, list) : send(res, 404, { error: "folder unavailable" });
        }
        if (fileMatch[2] === "file/thumb") {
          const { status, ...result } = await remoteThumbnail(target, roots);
          return send(res, status, result);
        }
        const page = Number(url.searchParams.get("page"));
        const r = await servePreview(url.searchParams, { roots, width: clampWidth(url.searchParams.get("width")), page: Number.isInteger(page) && page > 0 ? page : undefined,
          markdown: (text, dir) => renderRemoteMarkdown(text, { home: options.home, hubRoot: options.memoryRoot, dirs: [dir] }) });
        return send(res, r.status, r.body);
      }
      // brook 11-25 workspace: a helper's conversation (read-only) and a job's log by byte offset.
      const wsMatch = req.method === "GET" ? path.match(/^\/api\/sessions\/([^/]+)\/(helper|job)\/([^/]+)$/) : null;
      if (wsMatch) {
        const session = sessions.get(decodeURIComponent(wsMatch[1])), item = decodeURIComponent(wsMatch[3]);
        if (!session) return send(res, 404, { error: "session is no longer connected" });
        if (wsMatch[2] === "helper") { const h = session.helpers?.find(x => x.id === item); return h ? send(res, 200, await helperTranscript(h)) : send(res, 404, { error: "helper not found" }); }
        const j = session.jobList?.find(x => x.id === item);
        return j ? send(res, 200, await jobLog(j, Number(url.searchParams.get("from") ?? -1))) : send(res, 404, { error: "job not found" });
      }
      const sessionMatch = path.match(/^\/api\/sessions\/([^/]+)(\/prompt|\/abort|\/action|\/command)?$/);
      if (sessionMatch) {
        const session = sessions.get(decodeURIComponent(sessionMatch[1]));
        // A session that went quiet a moment ago (Pi reconnecting, reloading) still takes a message: it waits for its return.
        const away = !session && req.method === "POST" && sessionMatch[2] === "/prompt" ? queue.away(decodeURIComponent(sessionMatch[1])) : undefined;
        if (away) { const r = queue.add({ id: decodeURIComponent(sessionMatch[1]), prompts: away.prompts }, await body(req), false); if (r[0] < 300) away.at = Date.now(); return send(res, ...r); }
        if (!session) return send(res, 404, { error: "session is no longer connected" });
        if (req.method === "GET" && !sessionMatch[2]) {
          // Field selector: ?outputs=1 is only what the session made (v2's Info, brook 12-20).
          if (url.searchParams.get("outputs") === "1") return send(res, 200, { outputs: session.outputs ?? [] });
          // Field selector: ?tool=<id> is one tool row's full input and output (the read shows Pi's short preview).
          const toolId = url.searchParams.get("tool");
          if (toolId) {
            // A block message (a subagent notice) is read the same way, by its message id.
            const tool = session.messages.flatMap((m): { id: string; input?: string; output?: string }[] => m.role === "system" && m.block ? [{ id: m.id, input: "", output: m.block.full }] : m.role === "assistant" ? m.tools ?? [] : []).find(t => t.id === toolId);
            return tool ? send(res, 200, { id: tool.id, input: tool.input, output: tool.output }) : send(res, 404, { error: "tool not found" });
          }
          return send(res, 200, since(session, Number(url.searchParams.get("after")) || 0, url.searchParams.get("all") === "1"));
        }
        if (req.method === "POST" && sessionMatch[2] === "/abort") {
          await body(req);
          session.prompts.push({ abort: true });
          wake(session)
          return send(res, 202, { queued: true });
        }
        if (req.method === "POST" && sessionMatch[2] === "/command") {
          // brook 11-09: a phone "/command" runs the session's registered command, like the Mac's editor; never a chat message.
          const input = await body(req), text = typeof input.text === "string" ? input.text.trim().slice(0, 10_000) : "";
          const name = /^\/(\S+)/.exec(text)?.[1];
          if (!name || !session.commands?.some(c => c.name === name)) return send(res, 400, { error: `Unknown command /${name ?? ""}` });
          session.prompts.push({ command: text });
          wake(session)
          return send(res, 202, { queued: true });
        }
        if (req.method === "POST" && sessionMatch[2] === "/action") {
          const input = await body(req), action = input.action as RemoteAction["action"], value = typeof input.value === "string" ? input.value : undefined;
          if (!ACTIONS.includes(action)) return send(res, 400, { error: "unknown action" });
          // Only offer what this session listed, so the phone cannot pick arbitrary models.
          if (action === "answer" && (!session.question || !value?.trim())) return send(res, 400, { error: "no question is waiting" });
          if (action === "model" && !session.models?.some(m => m.id === value)) return send(res, 400, { error: "unknown model" });
          if (action === "rewind" && !session.rewinds?.some(r => r.id === value)) return send(res, 400, { error: "unknown message" });
          if (action === "thinking" && !session.thinkingLevels?.includes(value ?? "")) return send(res, 400, { error: "unknown thinking level" });
          // A question arrives mid-turn, so answering is the one action allowed while Pi works.
          if (session.busy && action !== "answer") return send(res, 409, { error: "Pi is working. Stop it or wait, then try again." });
          session.prompts.push(value ? { action, value } : { action });
          wake(session)
          return send(res, 202, { queued: true });
        }
        if (req.method === "POST" && sessionMatch[2] === "/prompt") {
          const r = queue.add(session, await body(req), true);
          if (r[0] < 300) { wake(session); if (advance(session.id)) publish("sessions", summary()); }
          return send(res, ...r);
        }
      }

      const mediaPut = path.match(/^\/agent\/([^/]+)\/media\/([a-f0-9]{64})$/);
      if (req.method === "PUT" && mediaPut) {
        const media = (await body(req)) as Partial<RemoteMedia>;
        const ref = imageRef({ type: "image", ...media });
        if (!ref || ref.id !== mediaPut[2]) return send(res, 400, { error: "invalid image" });
        const id = decodeURIComponent(mediaPut[1]);
        let items = mediaBySession.get(id);
        if (!items) { items = new Map(); mediaBySession.set(id, items); }
        items.delete(ref.id);
        items.set(ref.id, { ...ref, data: media.data as string });
        while (items.size > 24) items.delete(items.keys().next().value!);
        return send(res, 200, { ok: true });
      }
      const streamPut = path.match(/^\/agent\/([^/]+)\/stream$/);
      if (req.method === "PUT" && streamPut) {
        const session = sessions.get(decodeURIComponent(streamPut[1]));
        if (!session) return send(res, 404, { error: "not registered" });
        const input = await body(req);
        session.streaming = typeof input.streaming === "string" && input.streaming ? input.streaming.slice(-12_000) : undefined;
        session.streamingHtml = session.streaming && typeof input.streamingHtml === "string" ? input.streamingHtml.slice(0, 200_000) : undefined;
        session.busy = session.busy || !!session.streaming; seen(session);
        publish("stream", { id: session.id, streaming: session.streaming ?? "", streamingHtml: session.streamingHtml ?? "" });
        return send(res, 200, { ok: true });
      }
      const agentMatch = path.match(/^\/agent\/([^/]+)(\/next)?$/);
      if (agentMatch) {
        const id = decodeURIComponent(agentMatch[1]);
        if (req.method === "PUT" && !agentMatch[2]) {
          const snapshot = (await body(req)) as Partial<RemoteSnapshot> & Body;
          const old = sessions.get(id);
          const { prompts: _p, waiter: _w, seenAt: _s, updatedAt: _u, cids: _c, stale: _st, restored: _re, createdAt: _ca, ...extra } = snapshot as typeof snapshot & Partial<Registered>;
          const was = tree.reloadOf(id, snapshot.pid); // a /reload under a new id in the same pid takes the old row's place
          const next: Registered = {
            ...extra,
            id, name: String(snapshot.name || "Pi session"), named: snapshot.named === true, cwd: String(snapshot.cwd || ""), busy: Boolean(snapshot.busy), question: validQuestion(snapshot.question), waiting: Math.max(validQuestion(snapshot.question) ? 1 : 0, Number(snapshot.waiting) || 0) /* an open question is something waiting for brook (brook 11-17) */, nextLook: Number.isFinite(Number(snapshot.nextLook)) && Number(snapshot.nextLook) > 0 ? Number(snapshot.nextLook) : undefined, progress: typeof snapshot.progress === "string" && snapshot.progress ? snapshot.progress.slice(0, 40) : undefined,
            model: snapshot.model, thinking: snapshot.thinking, models: Array.isArray(snapshot.models) ? snapshot.models : undefined, thinkingLevels: Array.isArray(snapshot.thinkingLevels) ? snapshot.thinkingLevels.slice(0, 10) : undefined, modelLabel: typeof snapshot.modelLabel === "string" ? snapshot.modelLabel.slice(0, 120) : undefined,
            rewinds: Array.isArray(snapshot.rewinds) ? (snapshot.rewinds as { id?: unknown; text?: unknown }[]).slice(-40).map(r => ({ id: String(r?.id ?? "").slice(0, 100), text: String(r?.text ?? "").slice(0, 300) })) : undefined,
            messages: remoteMessagesIn(snapshot.messages), streaming: snapshot.streaming || undefined, streamingHtml: snapshot.streamingHtml || undefined,
            helpers: cleanHelpers(snapshot.helpers), jobList: cleanJobs(snapshot.jobList),
            seenAt: Date.now(), updatedAt: Date.now(), createdAt: old?.createdAt ?? was?.createdAt ?? Date.now(), prompts: queue.restore(id, old?.prompts), waiter: old?.waiter,
            // Sent-message ids outlive snapshots, or a phone retry after any update is queued twice.
            ...(old?.cids ? { cids: old.cids } : {}),
          };
          // The screen model's working row is the session's one live line (core/screen-state.ts workingPart), the same text
          // as `live` in /api/sessions; a snapshot that came without it (an older Mac plugin, a test fixture) gets it here, still on the Mac.
          const screen = Array.isArray(next.screen) ? next.screen : [];
          if (!screen.some(r => r?.kind === "working")) next.screen = withWorking(screen, workingPart(next));
          if (was) { tree.replace(was.id, next); forget(was.id, was); } else sessions.set(id, next);
          tree.persist();
          const joined = !old || old.restored;
          notifyChanges(joined ? undefined : old, next);
          // A session joining can add a "Send to" button to the card.
          if (joined) for (const p of hubPlugins) p.sessionJoined?.(id);
          // Phones get a "now at cursor M" nudge and ask for what changed; a heartbeat with nothing new moves nothing.
          if (advance(id) || joined || was) publish("sessions", summary());
          // "fresh": this hub has no images from this session (it restarted, or the session is new here), so the session
          // must upload them again; otherwise the phone shows "Image unavailable" after a reconnect.
          return send(res, 200, { ok: true, fresh: !mediaBySession.has(id) });
        }
        if (req.method === "DELETE" && !agentMatch[2]) { drop(id); return send(res, 200, { ok: true }); }
        if (req.method === "GET" && agentMatch[2]) {
          const session = sessions.get(id);
          if (!session) return send(res, 404, { error: "not registered" });
          if (session.restored) return send(res, 404, { error: "not registered" }); // restored (hub restart): its Pi must PUT first
          seen(session);
          if (session.prompts.length) { const prompts = session.prompts.splice(0); queue.save(id, []); return send(res, 200, { prompts }); }
          if (url.searchParams.get("wait") === "0") return send(res, 200, { prompts: [] }); // a peek: answer now (tests)
          session.waiter?.([]);
          let finished = false;
          let timer: ReturnType<typeof setTimeout>;
          const finish = (prompts: (string | RemotePrompt | RemoteAbort | RemoteAction | RemoteCommand)[]) => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            if (session.waiter === finish) session.waiter = undefined;
            // The Mac's poll went away (sleep, network change): keep its prompts for the next poll instead of dropping them.
            if (!res.destroyed && !res.writableEnded) send(res, 200, { prompts });
            else if (prompts.length) { session.prompts.unshift(...prompts); queue.save(id, session.prompts); }
          };
          timer = setTimeout(quietly(() => finish([])), pollMs);
          session.waiter = finish;
          res.on("close", quietly(() => finish([])));
          return;
        }
      }
      send(res, 404, { error: "not found" });
    } catch (error) {
      if (!res.headersSent) send(res, error instanceof Error && error.message === "body too large" ? 413 : 400, { error: error instanceof Error ? error.message : String(error) });
    }
  })); const term = termProxy({ socket: options.termSocket }); term.sockets(server, async (req, t) => !!(await trustedBy(transports, req)) || sameToken(t, token)); // tab sockets: the same login

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(options.port ?? remoteDefaultPort, options.host ?? remoteHost, () => { server.off("error", reject); resolve(); });
    });
  } catch (error) {
    // Another process holds the port: stop what this one already started, or every session keeps the 4u file watchers
    // and timers of a hub that never ran (brook 11-03: idle sessions re-parsed the 1.5 MB inbox all day).
    clearInterval(sweep); clearInterval(pinger);
    for (const p of hubPlugins) try { p.close?.(); } catch {}
    throw error;
  }
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : options.port ?? remoteDefaultPort;
  const ottyDeps = options.ottySync?.(port);
  let syncing = false;
  // One line per hub start, so ~/.phi/logs/orphan-pi.log shows the sync is running even before any kill.
  ottyDeps?.log(`${new Date().toISOString()} otty sync started hub pid=${process.pid}`);
  const ottyTimer = ottyDeps && singleInterval(`hub-otty:${port}`, quietlyVoid(async () => {
    if (syncing) return; syncing = true;
    try {
      // A session with no Otty pane (4u daemon, a chat started from the phone) lives while it talks to the hub.
      const r = await ottySyncTick(ottyDeps, [...sessions.keys()], missing, new Set([process.pid]), 60_000, id => Date.now() - (sessions.get(id)?.seenAt ?? 0) < 90_000, id => sessions.get(id)?.name);
      missing = r.missingSince;
      const before = JSON.stringify([paneStates, unregistered]);
      paneStates = r.states; unregistered = r.unregistered;
      // An Otty pane gone is not a gone Pi: a session whose pid lives stays (brook 12-19, hub-stability).
      for (const id of r.drop) if (!pidAlive(sessions.get(id)?.pid)) drop(id);
      if (JSON.stringify([paneStates, unregistered]) !== before) publish("sessions", summary());
    } catch {} finally { syncing = false; }
  }), 30_000);
  ottyTimer && ottyTimer.unref();
  return {
    server,
    port,
    close: () => new Promise<void>((resolve) => {
      clearInterval(sweep); clearInterval(pinger); if (ottyTimer) clearInterval(ottyTimer);
      for (const p of hubPlugins) p.close?.();
      for (const timer of heldBack) clearTimeout(timer);
      for (const session of sessions.values()) session.waiter?.([]);
      for (const phone of phones) phone.end();
      server.close(() => resolve());
      server.closeAllConnections?.();
    }),
  };
}
