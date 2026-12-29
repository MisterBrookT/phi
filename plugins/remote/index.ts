// /rc: expose this live Pi session to the Phi Remote web app through a loopback-only hub.
import { quiet, quietAsync, quietly } from "../core/stale.ts";
import { onScreenChange } from "../core/screen-state.ts";
import { markBrookMessage } from "../core/ask-timeout.ts";
import { statusOnce } from "../core/status-once.ts";
import { singleInterval } from "../core/single-timer.ts";
import { runFile } from "./session/run-file.ts";
import { createHash } from "node:crypto";
import { unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile, execFileSync } from "node:child_process";
import { CustomMessageComponent, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Container, Image, Text } from "@earendil-works/pi-tui";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { kindInjector } from "../core/inject.ts";
import { messageKindOf } from "../core/message-kinds.ts";
import type { RemoteAbort, RemoteAction, RemoteCommand, RemotePrompt, RemoteSnapshot } from "./hub/types/remote.ts";
// Not from hub/remote-hub.ts: that loads the hub server and phone page into every Pi (tests/remote/flow-startup-imports.test.mjs).
import { multiQuestions } from "./hub/hub-input.ts";
import { fitRemoteSnapshot } from "./session/fit-snapshot.ts";
import { remoteResume } from "./session/resume.ts"; import { sleepSide } from "./session/sleep.ts"; import { sessionOutputs } from "./session/outputs.ts"; import { changedBody } from "./session/changes.ts";
import { readRemoteToken, remoteTokenPath, remoteDefaultPort, remoteHost } from "../core/hub-paths.ts";
import { branchMessages, remoteMedia, remoteMessages, withTimes, type RemoteMessage, shortenOldThoughts, streamingRow, toolText, type PiMessage, type PiPart } from "./session/remote-state.ts";
import { relayLog } from "./session/relay-log.ts"; import { trackDialog } from "./session/dialog.ts"; import { trackTurn } from "./session/live-turn.ts"; import { trackUserStop } from "./session/user-stop.ts"; import { endedBySignal, hubSignOff } from "./session/sign-off.ts";
import { sessionBranch, sessionContextUsage, sessionEntries } from "../core/session-cache.ts";
import { confirmed } from "./session/confirm-controls.ts";
import { takenIds } from "./session/taken-ids.ts";
import { BACKGROUND_CHANGED, backgroundState } from "../core/background-state.ts";
import { emitBrookInput } from "../core/brook-input.ts";
import { AUTO_KEY, effectiveAutoModel, modelLabel } from "../core/model-auto.ts";
import { inspectorHelpers, runningHelpers } from "./session/remote-helpers.ts";
import { currentSubagentRows } from "../core/subagent-line.ts";
import { currentLiveSession } from "../core/live-session.ts";
import { screenKey } from "../core/live-line.ts";
import { registerServices } from "./session/services.ts";
import { registerSessionEvents } from "./session/session-events.ts";
import { codeVersion, createAutoReload, loadedVersion, phiCodeVersion, movedRelease, reloadTiming, restartProcess, logRefusedResults, restoreDraft, runReload } from "./session/remote-autoreload.ts";
import { QUESTION_ANSWER, QUESTION_CLOSE, QUESTION_OPEN, cancelQuestions, openQuestions } from "../core/question-events.ts";
import { markdownMedia, renderRemoteMarkdown } from "./session/remote-markdown.ts"; import { olderReader, type OlderAsk } from "./session/older-read.ts";
import remend from "remend"; import { registerSide } from "./session/side.ts";
import { openPairingQR } from "./transports/pair.ts";
import { enabledTransports } from "./transports/index.ts";
import type { Transport } from "./transports/types.ts";
import { deletableSessionFile, remoteSessionsDir } from "./mac/remote-mac.ts";
import { bypassProxyForLoopback } from "./session/remote-loopback.ts";
import { macCommand, macControlsHub, macControlsRelayAllowed, readControls } from "./mac/mac-controls.ts";
import { registerHubPlugin } from "../core/hub-plugin.ts"; import { agentFields, sessionParent, startAgentEnv } from "../core/session-parent.ts";
import { recordMessageBox, recordToolRenderers } from "../core/shown-renderers.ts";
import { codeServerHub, codeRelayAllowed } from "./hub/code-server.ts";
import { planFromResult, planItems } from "../core/plan-state.ts";
import { modelKey, cycleScopedModel, modelCatalog, REMOTE_FULL_MS, REMOTE_HEARTBEAT_MS } from "./session/remote-models.ts";

/** True when brook has typed something not yet sent in the Mac input box (a reload would lose it). */
export function hasDraft(ctx: { hasUI?: boolean; ui?: { getEditorText?: () => string } } | undefined) {
  try { return !!ctx?.hasUI && !!ctx.ui?.getEditorText?.().trim(); } catch { return false; }
}

const messageLimit = 200;
/** Safety net only: screen changes push on onScreenChange; this catches a part changed without it (brook 11-14). */
const SCREEN_SAFETY_MS = 5_000;

/** A QR is for adding a device, not for every /rc session. */
export function shouldShowRemotePairing(action: string, paired: boolean) {
  return !paired || action === "pair";
}

/**
 * Whether a session turns remote on at startup. The session only talks to the hub over loopback; which transports carry
 * the phone link is the hub's business (transports/index.ts).
 * PHI_REMOTE_AUTOSTART=1 (set by the phone's New session) always turns it on; =0/off disables
 * auto-on. Otherwise only an interactive, non-subagent Pi turns on, and only when some enabled transport is paired.
 */
export function remoteAutostart(input: { env: Record<string, string | undefined>; mode: string; paired: boolean }): boolean {
  const flag = input.env.PHI_REMOTE_AUTOSTART;
  if (flag === "0" || flag === "off") return false;
  if (flag) return true;
  if (input.mode !== "tui" || input.env.PI_SUBAGENT_CHILD === "1" || Number(input.env.PI_SUBAGENT_DEPTH || 0) > 0) return false;
  return input.paired;
}

export interface RemoteOptions {
  port?: number; tokenPath?: string;
  /** The transports /rc pairs and reports on (default: config `remote.transports`, primary first). */
  transports?: Transport[];
  /** Test seams for the phone's Delete action and rendering. */
  sessionsDir?: string; home?: string; memoryRoot?: string;
}

/** Survives extension reloads within one Pi process (module state does not). */
const reloadResume: Map<string, true> = ((globalThis as any).__phiRemoteReloadResume ??= new Map());
/** Key for "keep remote on in the next session", set by the phone's New chat action. */
const nextSession = "__next";

export default function registerRemote(pi: ExtensionAPI, options: RemoteOptions = {}) {
  registerServices(pi);
  registerSessionEvents(pi); // after registerServices: its answer to phi:host:state must be the last one
  // Mac cover and keep-awake: manual toggles in phone Settings (and their shortcuts).
  registerHubPlugin("mac-controls", macControlsHub(), macControlsRelayAllowed);
  registerHubPlugin("code", codeServerHub(), codeRelayAllowed);
  // /awake and /cover share phi.db kv "mac-controls" with phone Settings and ⌃⌥C / ⌃⌥W. Footer says "awake" only while on.
  let macUi: any;
  const statusSet = statusOnce();
  const showAwake = () => { try { statusSet.set(macUi, "phi-awake", readControls().awake ? "awake" : undefined); } catch {} };
  singleInterval("remote-awake", showAwake, 5000);
  pi.on("session_start", (_e: any, ctx: any) => { macUi = ctx.ui; statusSet.forget(); showAwake(); });
  for (const key of ["awake", "cover"] as const) pi.registerCommand(key, {
    description: key === "awake" ? "Keep the Mac awake: on, off, or toggle" : "Privacy cover over the Mac screen: on, off, or toggle",
    getArgumentCompletions: (prefix: string) => { const o = ["on", "off", "toggle", "status"].filter(v => v.startsWith(prefix)).map(v => ({ value: v, label: v })); return o.length ? o : null; },
    handler: async (args: string, ctx: any) => { macUi = ctx.ui; const r = macCommand(key, args); ctx.ui.notify(r.text, r.ok ? "info" : "error"); showAwake(); },
  });
  // The phone shows each tool as Pi draws it here: record the renderers Pi resolves (core/shown-renderers.ts).
  recordMessageBox(CustomMessageComponent); pi.registerToolRenderer?.(recordToolRenderers);
  bypassProxyForLoopback();
  const port = options.port ?? Number(process.env.PHI_REMOTE_PORT || remoteDefaultPort);
  const base = `http://${remoteHost}:${port}`;
  const transports = () => options.transports ?? enabledTransports();
  let ctx: ExtensionContext | undefined;
  // Pi's terminal shows user images only as text. For photos sent from the phone, add a display-only
  // entry after the message so the terminal draws them. It stores a timestamp, not a second copy.
  const phoneImages = new Set<string>();
  pi.registerEntryRenderer<{ timestamp: number }>("phi-remote-image", (entry, _options, theme) => {
    const message = ctx && sessionEntries(ctx).find(e => e.type === "message" && e.message.role === "user" && e.message.timestamp === entry.data?.timestamp);
    const content: unknown = message?.type === "message" ? message.message.content : undefined;
    const images = (Array.isArray(content) ? content as { type?: unknown; data?: unknown; mimeType?: unknown }[] : []).filter((part): part is { type: "image"; data: string; mimeType: string } => part?.type === "image" && typeof part.data === "string" && typeof part.mimeType === "string");
    if (!images.length) return undefined;
    const box = new Container();
    box.addChild(new Text(theme.fg("dim", "Photo from phone"), 1, 0));
    for (const image of images) box.addChild(new Image(image.data, image.mimeType, { fallbackColor: text => theme.fg("muted", text) }, { maxWidthCells: 60 }));
    return box;
  });
  let token = "";
  let connected = false;
  let busy = false;
  // brook 11-17 ("quit and reopen or reconnects. It's gone"): the open question is read from the process-wide registry
  // (core/question-events.ts) on every snapshot, not kept from a one-time QUESTION_OPEN event: a /reload re-created this
  // plugin with no memory of it while the picker stayed open, so every later snapshot (and so the phone) lost the card.
  type PendingQuestion = { id: string; question: string; context?: string; options: { label: string; description?: string }[]; questions?: { header: string; question: string; options: { label: string; description?: string }[] }[] };
  const answeredIds = new Set<string>();
  // A question only announced on the bus (a picker outside the registry) still shows; it is answered through the bus.
  const busOnly = new Map<string, any>();
  const openHere = () => { const reg = openQuestions(ctx?.sessionManager?.getSessionId?.()); return [...reg, ...[...busOnly.values()].filter(b => !reg.some(q => q.id === b.id))].filter(q => !answeredIds.has(q.id)); };
  const pendingNow = (): PendingQuestion | undefined => {
    const q = openHere()[0];
    return q ? { id: String(q.id), question: String(q.question ?? "").slice(0, 4000), ...(q.context ? { context: String(q.context).slice(0, 2000) } : {}), options: (Array.isArray(q.options) ? q.options : []).slice(0, 12).map((o: any) => ({ label: String(o?.label ?? "").slice(0, 200), description: o?.description ? String(o.description).slice(0, 400) : undefined })), ...multiQuestions(q.questions) } : undefined;
  };
  pi.events.on(QUESTION_OPEN, (d: any) => { if (d?.id && !openQuestions().some(q => q.id === d.id)) busOnly.set(String(d.id), { ...d, id: String(d.id), answer: (a: string) => pi.events.emit(QUESTION_ANSWER, { id: String(d.id), answer: a }), cancel: () => {} }); schedulePush(); });
  pi.events.on(BACKGROUND_CHANGED, () => schedulePush());
  pi.events.on(QUESTION_CLOSE, (d: unknown) => { const data = d as { id?: unknown } | undefined; answeredIds.delete(String(data?.id)); busOnly.delete(String(data?.id)); schedulePush(); });
  // Clear the question as soon as it is answered: the picker closes a moment later (QUESTION_CLOSE), and a message
  // typed in that gap used to be taken as a second answer to an already-answered question, so it was lost.
  const answerQuestion = (answer: string) => {
    const q = openHere()[0];
    if (!q || !answer.trim()) return false;
    answeredIds.add(q.id); setTimeout(quietly(() => answeredIds.delete(q.id)), 60_000).unref?.(); schedulePush();
    q.answer(answer);
    return true;
  };
  let streaming = "";
  let sessionId = ""; const agentEnv = startAgentEnv(); // PHI_AGENT, PHI_RUN, read before the agents extension removes them
  let polling: AbortController | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  // 4u 11-10: the hub never keeps an older live state. Every 500 ms the live line (the same one Otty shows) is compared;
  // a change pushes at once instead of waiting for the 8 s heartbeat. Cheap: liveLine over in-memory rows, no snapshot.
  let liveWatch: ReturnType<typeof setInterval> | undefined, lastLive = "";
  let pushTimer: ReturnType<typeof setTimeout> | undefined;
  let cleanupPairing: (() => Promise<void>) | undefined;
  const uploadedMedia = new Set<string>();
  let deleteOnShutdown: string | undefined;

  const request = (path: string, init: RequestInit = {}) => fetch(base + path, {
    ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) },
  });

  const logRelay = relayLog(options.tokenPath ?? remoteTokenPath), signOff = hubSignOff(request); registerSide(pi, async (path, init) => { token ||= await readRemoteToken(options.tokenPath); return request(path, init); }); endedBySignal(); // from here on a signal is noted
  // Reload this session when Phi code on disk changes, so the hub and phone never run stale code.
  const phiRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
  const processFile = runFile((() => {
    let commit: string | undefined;
    try { commit = execFileSync("git", ["-C", phiRoot, "rev-parse", "--short", "HEAD"], { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch {}
    return { commit, code: createHash("sha1").update(phiCodeVersion(phiRoot)).digest("hex").slice(0, 12), loadedAt: Date.now(), root: phiRoot };
  })());
  // Why a session does not auto-reload, for a quick look from the inspector: globalThis.__phiReloadBlockers?.()
  (globalThis as any).__phiReloadBlockers = () => ({ connected, idle: !!ctx?.isIdle(), question: !!pendingNow(), draft: hasDraft(ctx), jobs: backgroundState(pi).running, helpers: runningHelpers(ctx?.sessionManager?.getSessionFile?.()).length });
  const autoReload = createAutoReload({
    ...reloadTiming(phiRoot),
    version: () => codeVersion(phiRoot), loaded: loadedVersion(phiRoot),
    // Async subagent runs count too: a reload kills their parent workflow tracker even though the children live on.
    // A draft in the Mac input box would be wiped by the reload: wait until it is sent or cleared.
    ready: () => !!ctx?.isIdle() && !pendingNow() && !hasDraft(ctx) && backgroundState(pi).running === 0 && runningHelpers(ctx?.sessionManager?.getSessionFile?.()).length === 0,
    hold: () => !!pendingNow(),
    reload: (force) => pi.sendUserMessage(force ? "/rc reload now" : "/rc reload", { expandPromptTemplates: true }),
    log: logRelay,
  });
  // brook 11-10 ("Wi-Fi"): the hub is its own svkit service (hub-service.ts) and owns the relay, share links and cover.
  // A session only connects; when the hub is down it keeps retrying (push/poll).
  let hubDownLogged = false;
  const ensureHub = async () => {
    try {
      const probe = await request("/api/sessions", { signal: AbortSignal.timeout(1_500) });
      if (probe.ok) { hubDownLogged = false; return; }
      if (probe.status === 401) throw new Error(`Port ${port} is used by a Phi Remote hub with a different token.`);
      throw new Error(`Port ${port} is in use by another service.`);
    } catch (error) {
      if (error instanceof Error && /Phi Remote|another service/.test(error.message)) throw error;
    }
    if (!hubDownLogged) { hubDownLogged = true; logRelay("hub not reachable; waiting for the phi-hub service"); }
  };

  // Like double Esc on the Mac: earlier user messages the phone may rewind to (newest last).
  const rewindPoints = (entries: readonly { type?: unknown; id?: unknown; message?: PiMessage }[]) => entries.flatMap(e => {
    if (e?.type !== "message" || e.message?.role !== "user") return [];
    const c = e.message.content, text = typeof c === "string" ? c : Array.isArray(c) ? (c as PiPart[]).filter(p => p?.type === "text").map(p => p.text).join(" ") : "";
    return text.trim() ? [{ id: String(e.id), text: text.trim().slice(0, 300) }] : [];
  }).slice(-40);
  const addTimes = (messages: RemoteMessage[]) => withTimes(messages, turn.thoughtFor, toolTimes);
  const answerAsk = olderReader({ branch: () => ctx ? leafMessages(ctx) : [], files: () => ({ cwd: ctx?.cwd ?? "", home: options.home, hubRoot: options.memoryRoot }), addTimes,
    tell: (n, answer) => request(`/agent/${encodeURIComponent(sessionId)}/asked/${n}`, { method: "PUT", body: JSON.stringify({ answer }) }) });
  const snapshot = (branch: readonly (PiMessage | undefined)[]): RemoteSnapshot | undefined => {
    if (!ctx) return;
    const manager = ctx.sessionManager;
    // Render only the tail: markdown for a whole long session took ~1 s per push and froze typing (2026-10-31).
    // A margin of messages keeps tool calls paired with their results; ids stay full-branch indexes.
    const drawn = remoteMessages(branch, { cwd: ctx.cwd, home: options.home, hubRoot: options.memoryRoot }, Math.max(0, branch.length - messageLimit * 3), ctx.cwd), messages = drawn.slice(-messageLimit), cut = drawn.length > messageLimit || branch.length > messageLimit * 3;
    shortenOldThoughts(messages);
    addTimes(messages);
    const pending = streamingRow(turn.partial(), messages, branch.length); if (pending) messages.push(pending);
    const visibleStream = streaming.slice(-12_000);
    const named = pi.getSessionName?.() || manager.getSessionName(), parent = sessionParent(manager.getSessionFile?.(), sessionId);
    return fitRemoteSnapshot({ asks: true, sleep: sleep.state(), id: sessionId, name: named || basename(ctx.cwd) || "Pi session", named: !!named, pid: process.pid, ...(parent ? { parent } : {}), ...agentFields(sessionEntries(ctx), agentEnv), cwd: ctx.cwd, ...taken?.snapshot(), ...(() => { const bg = backgroundState(pi); const n = bg.running; return { waiting: (busy ? 0 : n) + (pendingNow() ? 1 : 0), nextLook: n ? bg.nextLook : undefined, ...(n && bg.progress ? { progress: bg.progress } : {}) }; })(), rewinds: rewindPoints(sessionBranch(ctx)), ...(pendingNow() ? {} : { dialog: dialog() }), ...turn.fields(), messages, ...(cut ? { cut } : {}), ...modelChoices(), context: contextUsage(), todos: latestTodos(branch), outputs: sessionOutputs(branch, ctx.cwd), commands: slashCommands(), helpers: inspectorHelpers(currentSubagentRows(), manager.getSessionFile?.()), jobList: backgroundState(pi).jobs ?? [], ...currentLiveSession(pi, busy, pendingNow()), streaming: visibleStream || undefined, streamingHtml: visibleStream ? renderRemoteMarkdown(remend(visibleStream), { cwd: ctx.cwd, home: options.home, hubRoot: options.memoryRoot }) : undefined });
  };

  // The same / list Pi shows on the Mac: built-ins the phone can run, plus extension commands, prompts and skills.
  const phoneBuiltins: [string, string][] = [["new", "Start a new session"], ["compact", "Manually compact the session context"], ["reload", "Reload keybindings, extensions, skills, prompts, themes, and context files"], ["name", "Set session display name"]];
  const slashCommands = () => {
    let extra: { name: string; description?: string; source?: string }[] = [];
    try { extra = (pi as any).getCommands?.() ?? []; } catch {}
    const seen = new Set<string>();
    return [...phoneBuiltins.map(([name, description]) => ({ name, description })), ...extra.map(c => ({ name: String(c.name), description: String(c.description ?? "").slice(0, 120), ...(c.source ? { source: String(c.source) } : {}) }))]
      .filter(c => c.name && !seen.has(c.name) && (seen.add(c.name), true));
  };
  const contextUsage = () => {
    const u = ctx && sessionContextUsage(ctx);
    return u ? { tokens: u.tokens, window: u.contextWindow, percent: u.percent } : undefined;
  };
  // update_plan (or the old todo tool) stores the whole plan in each result; the newest one on this branch is current.
  const latestTodos = (branch: readonly any[]) => {
    for (let i = branch.length - 1; i >= 0; i--) {
      const m = branch[i]?.type === "message" ? branch[i].message : branch[i];
      if (m?.role !== "toolResult" || !planFromResult(m.toolName, m.details)) continue;
      return planItems(planFromResult(m.toolName, m.details) ?? []).slice(0, 60).map(x => ({ id: x.id, text: x.text.slice(0, 300), status: x.status }));
    }
    return undefined;
  };

  const modelChoices = (): Pick<RemoteSnapshot, "model" | "thinking" | "models" | "scopedModels" | "modelLabel" | "thinkingLevels"> & { selectedModel?: string } => {
    if (!ctx) return {};
    const current = effectiveAutoModel(pi, ctx);
    const levels: string[] = current ? getSupportedThinkingLevels(current) : ["off"];
    return {
      model: current ? { id: modelKey(current), name: current.name || current.id } : undefined,
      selectedModel: ctx.model ? modelKey(ctx.model) : AUTO_KEY,
      thinking: pi.getThinkingLevel(),
      ...modelCatalog(ctx, modelLabel({ provider: "phi-auto", id: "auto" }, current)),
      modelLabel: modelLabel(ctx.model, current, pi.getThinkingLevel()),
      thinkingLevels: levels,
    };
  };
  // Presses queue (11-17 flake was real): two quick presses both read the old model and both stepped forward.
  let cycling: Promise<void> = Promise.resolve();
  const cycleModel = (direction: "forward" | "backward") => cycling = cycling.then(() => cycleOnce(direction)).catch(() => {});
  const cycleOnce = async (direction: "forward" | "backward") => {
    if (ctx?.isIdle() && await cycleScopedModel(pi, ctx, direction)) schedulePush();
  };
  const switchModel = async (value: string) => {
    if (!ctx?.isIdle()) return;
    const model = ctx.modelRegistry.getAvailable().find(m => modelKey(m) === value);
    if (!model) return;
    await pi.setModel(model);
    schedulePush();
  };

  // The 8 s heartbeat pushes: reuse the branch until the leaf moves (brook 11-09, typing-perf.test.mjs).
  let leafMemo: { branch: readonly unknown[]; messages: (PiMessage | undefined)[] } | undefined;
  const leafMessages = (c: ExtensionContext) => {
    const branch = sessionBranch(c);
    if (leafMemo?.branch !== branch) leafMemo = { branch, messages: branchMessages(branch) };
    return leafMemo.messages;
  };
  let streamTimer: ReturnType<typeof setTimeout> | undefined, streamBusy = false, streamDirty = false;
  // tools 2026-12-26 (idle CPU): `changed` is set where changes arrive, schedulePush and scheduleStream; a heartbeat without it
  // builds nothing. What nobody announces (a file behind a link, a late slash command) goes with the full PUT each minute.
  const puts = changedBody(); let lastPutAt = 0, changed = true, sending = 0; // sending: since when a push is on its way, 0 = none
  const push = async () => {
    if (!connected) return;
    for (let i = 0; i < 40 && streamBusy; i++) await new Promise(r => setTimeout(r, 25));
    const branch = ctx ? leafMessages(ctx) : [];
    const body = snapshot(branch);
    if (!body) return; changed = false; const since = sending = Date.now();
    const media = [...remoteMedia(branch.slice(-messageLimit * 2)), ...markdownMedia()];
    const publish = async () => {
      for (const image of media) {
        if (uploadedMedia.has(image.id)) continue;
        const res = await request(`/agent/${encodeURIComponent(sessionId)}/media/${image.id}`, { method: "PUT", body: JSON.stringify(image) });
        if (!res.ok) throw new Error(`Image upload failed: ${res.status}`);
        uploadedMedia.add(image.id);
      }
      // An idle heartbeat with nothing new sends nothing: every hub PUT is a ~1 MB JSON parse in the hub, 13 sessions
      // every 8 s (brook 11-03, idle CPU). The /next long-poll keeps the session alive; a full PUT still goes out each minute.
      const next = puts.next(body as never);
      if (next.same && Date.now() - lastPutAt < REMOTE_FULL_MS && !media.some(m => !uploadedMedia.has(m.id))) return;
      const got = await next.send(body => request(`/agent/${encodeURIComponent(sessionId)}`, { method: "PUT", body }));
      lastPutAt = Date.now();
      // A restarted hub has lost our images: upload them again (once; an empty session stays fresh, so stop there).
      if (got.fresh && media.length && uploadedMedia.size) { uploadedMedia.clear(); for (const image of media) { const r = await request(`/agent/${encodeURIComponent(sessionId)}/media/${image.id}`, { method: "PUT", body: JSON.stringify(image) }); if (r.ok) uploadedMedia.add(image.id); } }
    };
    try { await publish(); }
    catch {
      // The phi-hub service may have restarted: probe it again (logs once while it is down).
      puts.forget(); try { await ensureHub(); uploadedMedia.clear(); await publish(); } catch {}
    } finally { if (sending === since) sending = 0; }
  };
  // Live text goes out on its own small channel: only the growing reply, not the whole session,
  // so the phone sees it word by word instead of in lumps. One request in flight; the newest text wins.
  const sendStream = async () => {
    if (!connected || !ctx) return;
    if (streamBusy) { streamDirty = true; return; }
    streamBusy = true; streamDirty = false;
    const text = streaming.slice(-12_000);
    try {
      const res = await request(`/agent/${encodeURIComponent(sessionId)}/stream`, { method: "PUT", body: JSON.stringify({ streaming: text, streamingHtml: text ? renderRemoteMarkdown(remend(text), { cwd: ctx.cwd, home: options.home, hubRoot: options.memoryRoot }) : "" }) });
      if (res.status === 404) schedulePush(); // the hub does not know this session yet
    } catch {} finally { streamBusy = false; if (streamDirty) scheduleStream(); }
  };
  const scheduleStream = () => { changed = true; if (!connected || streamTimer) return; streamTimer = setTimeout(quietly(() => { streamTimer = undefined; void quietAsync(sendStream); }), 80); };
  const schedulePush = (delay = 0) => {
    changed = true; if (!connected || pushTimer) return;
    pushTimer = setTimeout(quietly(() => { pushTimer = undefined; void quietAsync(push); }), delay);
  };

  let taken: ReturnType<typeof takenIds> | undefined;
  const injectKind = kindInjector(pi);
  const deliver = (prompt: string | RemotePrompt | RemoteAbort | RemoteAction | RemoteCommand) => {
    if (!ctx || sleep.leaving()) return; if (typeof prompt === "object" && "action" in prompt && prompt.action === "sleep") { if (sleep.leave(Number(prompt.value))) polling?.abort(); return; } sleep.used();
    // A phone "/command" (brook 11-09): Pi's own dispatch, the same as typing it on the Mac (runs even while Pi works).
    // Only a name this session lists runs; anything else is dropped, never sent as a chat message.
    if (typeof prompt === "object" && "command" in prompt) {
      const name = /^\/(\S+)/.exec(prompt.command)?.[1];
      const named = /^\/name\s+(.+)$/.exec(prompt.command);
      if (named) { (pi as any).setSessionName?.(named[1].trim()); schedulePush(); return; }
      if (name && slashCommands().some(c => c.name === name)) { emitBrookInput(pi.events, prompt, prompt.command); pi.sendUserMessage(prompt.command, { expandPromptTemplates: true, ...(ctx.isIdle() ? {} : { deliverAs: "steer" as const }) }); setTimeout(quietly(() => schedulePush()), 50); }
      else { pi.sendMessage({ customType: "phi-remote-command", content: `Command ${prompt.command} is not supported remotely. Use the Mac terminal.`, display: true }, { triggerTurn: false }); schedulePush(); }
      return;
    }
    // A quiet note (a plugin's card decision, hub-plugin note()) waits for the next turn; it never starts one or answers a question.
    if (typeof prompt === "object" && "mode" in prompt && prompt.mode === "quiet") {
      pi.sendMessage({ customType: "phi-note", content: prompt.text, display: true }, { deliverAs: "nextTurn" });
      return;
    }
    // Exactly once: a phone retry whose first try did arrive (reply lost while the hub moved to a new process) is dropped here.
    const cid = typeof prompt === "object" && "cid" in prompt && typeof prompt.cid === "string" ? prompt.cid : "";
    if (cid) { if (!taken?.take(cid)) return; schedulePush(); }
    // One row per phone message (brook 11-09: "the message i sent happened twice"): the page drops its own copy when the
    // Mac says what that cid became, never by guessing. A chat message gets its timestamp at message_end; anything else
    // (a command such as /talk, an action, a quiet note) is settled at once with "".
    const settle = () => { if (cid) { taken?.settle(cid); schedulePush(); } };
    const chatText = typeof prompt === "object" && "text" in prompt && !("action" in prompt) && !("abort" in prompt) && !/^\/\S/.test((prompt as RemotePrompt).text ?? "") ? (prompt as RemotePrompt).text || "(photo)" : "";
    if (cid && chatText) taken?.wait(cid, chatText); else settle();
    // brook 11-11: a phone message is brook (online for questions in every session); a plugin's automatic inputs are not.
    if (!messageKindOf(typeof prompt === "string" ? prompt : (prompt as RemotePrompt).text ?? "")) markBrookMessage();
    // Stop is Esc: it also closes an open question picker (the tool then returns "cancelled" and the turn stops).
    if (typeof prompt === "object" && "abort" in prompt) { cancelQuestions(sessionId || undefined); if (!ctx.isIdle()) userStop(ctx); schedulePush(); return; }
    // Reload and New chat need a command context, so phone actions run through a Phi command.
    if (typeof prompt === "object" && "action" in prompt && prompt.action === "answer") { answerQuestion(prompt.value ?? ""); return; }
    // A typed phone message while a question waits is the answer (the terminal picker cannot be tapped remotely).
    if (pendingNow() && (typeof prompt === "string" || (!("action" in prompt) && !("abort" in prompt) && !prompt.images?.length))) {
      const text = typeof prompt === "string" ? prompt : (prompt as RemotePrompt).text;
      if (answerQuestion(text)) { settle(); return; }
    }
    if (typeof prompt === "object" && "action" in prompt && prompt.action === "model") { void quiet(() => switchModel(prompt.value ?? "")); return; }
    if (typeof prompt === "object" && "action" in prompt && prompt.action === "cycleModel") { void quiet(() => cycleModel(prompt.value === "backward" ? "backward" : "forward")); return; }
    if (typeof prompt === "object" && "action" in prompt && prompt.action === "thinking") {
      if (ctx.isIdle() && modelChoices().thinkingLevels?.includes(prompt.value ?? "")) pi.setThinkingLevel(prompt.value as any);
      schedulePush(); return;
    }
    // Close and Delete quit this Pi process like /quit; Delete also removes its saved session file.
    if (typeof prompt === "object" && "action" in prompt && (prompt.action === "close" || prompt.action === "delete")) {
      if (!ctx.isIdle()) return;
      if (prompt.action === "delete") deleteOnShutdown = ctx.sessionManager.getSessionFile() ?? "";
      ctx.shutdown(); return;
    }
    if (typeof prompt === "object" && "action" in prompt && prompt.action === "rewind") {
      if (ctx.isIdle() && /^[\w-]+$/.test(prompt.value ?? "")) pi.sendUserMessage(`/rc rewind ${prompt.value}`, { expandPromptTemplates: true });
      return;
    }
    if (typeof prompt === "object" && "action" in prompt) { pi.sendUserMessage(`/rc ${prompt.action}`, { expandPromptTemplates: true }); return; }
    const content = typeof prompt === "string" ? prompt : !prompt.images?.length ? prompt.text : [
      // Pi always sends a text part, and Anthropic rejects an empty one, so a photo-only message gets a short label.
      { type: "text" as const, text: prompt.text || "(photo)" },
      ...prompt.images.map(image => ({ type: "image" as const, data: image.data, mimeType: image.mimeType })),
    ];
    if (typeof prompt === "object") for (const image of prompt.images) phoneImages.add(image.data);
    // While Pi works, a phone message steers the current turn by default, like Enter in the terminal.
    // "/name x", "/skill:…", "/todo …": run like the Mac's editor does (extension commands, skills, prompt templates).
    const slash = typeof content !== "string" && prompt && typeof prompt === "object" && !prompt.images?.length && /^\/\S/.test(prompt.text ?? "") ? prompt.text : typeof content === "string" && /^\/\S/.test(content) ? content : "";
    const nameCmd = /^\/name\s+(.+)$/.exec(slash);
    if (nameCmd) { (pi as any).setSessionName?.(nameCmd[1].trim()); schedulePush(); return; }
    if (slash) { emitBrookInput(pi.events, prompt, slash); pi.sendUserMessage(slash, { expandPromptTemplates: true, ...(ctx.isIdle() ? {} : { deliverAs: typeof prompt === "object" && "mode" in prompt && prompt.mode === "followUp" ? "followUp" as const : "steer" as const }) }); return; }
    // brook 11-09: Phi's own automatic inputs (a registered message kind) are injections, shown as one muted row.
    if (typeof content === "string" && messageKindOf(content)) {
      injectKind(content, ctx.isIdle() ? { triggerTurn: true } : { triggerTurn: true, deliverAs: typeof prompt === "object" && prompt.mode === "followUp" ? "followUp" : "steer" });
      settle();
      return;
    }
    emitBrookInput(pi.events, prompt, typeof prompt === "object" && "text" in prompt ? prompt.text || "(photo)" : String(prompt)); if (ctx.isIdle()) pi.sendUserMessage(content);
    else pi.sendUserMessage(content, { deliverAs: typeof prompt === "object" && prompt.mode === "followUp" ? "followUp" : "steer" });
  };

  // Each poll names the messages this Pi has taken, so the hub can tell a lost answer from a delivered one.
  const poll = async () => {
    const controller = polling = new AbortController();
    while (connected && polling === controller) {
      try {
        const res = await request(`/agent/${encodeURIComponent(sessionId)}/next?controls=1&got=${(taken?.all() ?? []).join(",")}`, { signal: controller.signal });
        if (res.status === 404) { puts.forget(); await push(); continue; }
        const { prompts = [], asks = [] } = (await res.json()) as { prompts?: (string | RemotePrompt | RemoteAbort | RemoteAction)[]; asks?: OlderAsk[] };
        for (const ask of asks) void quietAsync(() => answerAsk(ask));
        for (const prompt of await confirmed(prompts, sessionId, request, controller.signal)) deliver(prompt);
      } catch {
        if (controller.signal.aborted) return;
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        if (!controller.signal.aborted) await quietAsync(push);
      }
    }
  };

  // keep: a /reload, the same Pi process comes right back; the hub keeps its row (and its children's group) instead of
  // dropping it for a moment (brook 12-19, hub-stability). Quitting still unregisters.
  const disconnect = async (keep = false, pending = false, quit = false) => {
    if (!connected && !pending) return;
    connected = false;
    polling?.abort();
    clearInterval(heartbeat); clearInterval(liveWatch); onScreenChange("remote-push", undefined);
    clearTimeout(pushTimer);
    pushTimer = undefined;
    if (!keep && sessionId && token) await signOff.send(sessionId, quit, sleep.signOff());
    const cleanup = cleanupPairing; cleanupPairing = undefined;
    try { ctx?.ui.setStatus("phi-remote", undefined); } finally { await cleanup?.(); }
  };

  const connect = async (next: ExtensionContext, phase = (_name: string) => {}) => {
    ctx = next;
    await signOff.settled();
    phase("token"); token ||= await readRemoteToken(options.tokenPath);
    phase("hub"); await ensureHub();
    phase("setup"); sessionId = next.sessionManager.getSessionId(); taken = takenIds(next, (type, data) => pi.appendEntry(type, data));
    uploadedMedia.clear(); puts.forget();
    busy = !next.isIdle();
    connected = true;
    phase("snapshot"); await push();
    // The first heartbeat always builds: a plugin may register a slash command just after the start.
    phase("watchers"); let first = true; heartbeat = singleInterval("remote-heartbeat", () => { void quietAsync(async () => { if (first || changed || (Date.now() - sending >= REMOTE_FULL_MS && (!puts.known() || Date.now() - lastPutAt >= REMOTE_FULL_MS)) || (ctx && sessionBranch(ctx) !== leafMemo?.branch)) { first = false; await push(); } }); autoReload?.tick(); }, REMOTE_HEARTBEAT_MS);
    heartbeat.unref?.();
    lastLive = ""; // Sample on the safety tick, not during connection setup.
    // brook 11-14 "the filter in iPhone or iPad is not consistent with what is shown in Mac": only the live line was
    // watched, so a new plan, 4u rows or status row waited for the 8 s heartbeat (and an unchanged-looking heartbeat
    // skipped). The whole screen (rows + footer, the very parts the Mac draws) is watched now.
    // A screen part that changed pushes at once (core/screen-state.ts onScreenChange); the slow poll is a safety net.
    onScreenChange("remote-push", quietly(() => { const s = currentLiveSession(pi, busy, pendingNow()); lastLive = screenKey(s); schedulePush(); }));
    liveWatch = singleInterval("remote-live-watch", () => { const s = currentLiveSession(pi, busy, pendingNow()), l = screenKey(s); if (l !== lastLive) { lastLive = l; schedulePush(); } }, SCREEN_SAFETY_MS);
    liveWatch.unref?.();
    void quiet(poll);
    next.ui.setStatus("phi-remote", "remote on");
  };

  const track = (_event: unknown, next: ExtensionContext) => { ctx = next; };
  const toolTimes = new Map<string, { startedAt: number; ms?: number; live?: string }>();
  const trimTimes = () => { while (toolTimes.size > 600) toolTimes.delete(toolTimes.keys().next().value!); };
  const userStop = trackUserStop(pi, () => schedulePush()), turn = trackTurn(pi, delay => schedulePush(delay)), dialog = trackDialog(pi, next => { ctx = next; schedulePush(); }), /* our own questions have a card on the page instead */ sleep = sleepSide(pi, { ctx: () => ctx, helper: () => !!agentEnv.run || process.env.PI_SUBAGENT_CHILD === "1", open: () => pendingNow() ? "a question is open" : dialog() !== undefined ? "a dialog is open" : backgroundState(pi).running ? "background work runs" : undefined });
  pi.on("agent_start", (_e, next) => { ctx = next; busy = true; streaming = ""; schedulePush(); });
  pi.on("agent_settled", (_e, next) => { ctx = next; busy = false; streaming = ""; schedulePush(); if (connected) autoReload?.tick(); });
  pi.on("message_update", (event, next) => {
    ctx = next;
    const delta = event.assistantMessageEvent;
    if (delta.type === "text_delta") { streaming += delta.delta; scheduleStream(); }
  });
  pi.on("message_end", (event, next) => {
    ctx = next; streaming = ""; clearTimeout(streamTimer); streamTimer = undefined; streamDirty = false; schedulePush();
    const message = event.message;
    if (message.role === "user" && taken) {
      const text = typeof message.content === "string" ? message.content : (message.content as PiPart[]).filter(p => p.type === "text").map(p => p.text).join("\n");
      if (taken.wrote(text, typeof message.timestamp === "number" ? message.timestamp : "")) schedulePush();
    }
    if (message.role !== "user" || !Array.isArray(message.content)) return;
    const fromPhone = message.content.filter(part => part.type === "image" && phoneImages.delete(part.data));
    // Pi saves the message after this handler returns; wait so the picture lands below it.
    if (fromPhone.length) setTimeout(quietly(() => pi.appendEntry("phi-remote-image", { timestamp: message.timestamp })), 0);
  });
  // Tool timing and live output for the phone's cards (brook 11-05): start time, duration, the running tail.
  pi.on("tool_execution_start", (e, next) => { track(e, next); toolTimes.set(e.toolCallId, { startedAt: Date.now() }); trimTimes(); schedulePush(); });
  pi.on("tool_execution_update", (e) => {
    const t = toolTimes.get(e.toolCallId); if (!t) return;
    const text = toolText(e.partialResult); if (text === undefined) return;
    t.live = text.slice(-1_500); schedulePush(400);
  });
  pi.on("tool_execution_end", (e, next) => {
    track(e, next); const t = toolTimes.get(e.toolCallId);
    if (t) { t.ms = typeof e.durationMs === "number" ? Math.round(e.durationMs) : Date.now() - t.startedAt; delete t.live; }
    schedulePush();
  });
  pi.on("session_tree", (e, next) => { track(e, next); schedulePush(); });
  pi.on("session_compact", (e, next) => { track(e, next); schedulePush(); });
  pi.on("session_info_changed", (e, next) => { track(e, next); schedulePush(); });
  pi.on("model_select", (e, next) => { track(e, next); schedulePush(); });
  pi.on("thinking_level_select", (e, next) => { track(e, next); schedulePush(); });
  const resume = remoteResume(connect, disconnect, logRelay, (next, phase) => next.ui.notify(`Remote control could not resume after reload (${phase}). Run /rc to turn it on.`, "warning"));
  // /reload replaces this extension instance; remember "remote on" so the new instance resumes it.
  // Quitting or switching sessions still turns remote off.
  pi.on("session_start", async (event, next) => { if (next.hasUI) setTimeout(quietly(() => restoreDraft(next.ui)), 0);
    logRefusedResults(next, logRelay);
    processFile.start(next);
    // Every interactive Pi turns remote on by itself when a device is paired (see remoteAutostartMode).
    // It never blocks startup: an unreachable hub or relay only logs, and the session keeps working.
    // brook 11-24 ("all sessions automatically connected to remote, that is /rc on"): a reload turns it on too, not only
    // startup. A session whose remote plugin once failed to load (a half-moved file) used to stay "Mac only" after its next reload.
    if ((event.reason === "startup" || (event.reason === "reload" && !reloadResume.has(next.sessionManager.getSessionId()))) && !connected) {
      const explicit = process.env.PHI_REMOTE_AUTOSTART;
      delete process.env.PHI_REMOTE_AUTOSTART;
      const start = async () => {
        if (remoteAutostart({ env: { ...process.env, PHI_REMOTE_AUTOSTART: explicit }, mode: next.mode, paired: transports().some(t => t.paired()) })) await connect(next);
      };
      const failed = async (error: unknown) => {
        await disconnect();
        if (explicit) next.ui.notify(`Remote control could not start: ${error instanceof Error ? error.message : String(error)}`, "warning");
        else logRelay(`auto-on failed: ${error instanceof Error ? error.message : String(error)}`);
      };
      if (explicit) { try { await start(); } catch (error) { await failed(error); } }
      else void start().catch(failed);
      return;
    }
    const key = event.reason === "new" ? nextSession : next.sessionManager.getSessionId();
    const shouldResume = reloadResume.get(key);
    reloadResume.delete(key);
    if (!shouldResume || connected) return;
    if (event.reason === "reload") { sessionId = key; await resume.start(next); }
    else if (event.reason === "new") try { await connect(next); } catch (error) {
      await disconnect(); next.ui.notify(`Remote control could not resume after reload: ${error instanceof Error ? error.message : String(error)}`, "warning");
    }
  });
  pi.on("session_shutdown", async (event, next) => {
    processFile.stop(next, event.reason);
    const pending = await resume.cancel();
    if (event.reason === "reload" && (connected || pending) && sessionId) reloadResume.set(sessionId, true);
    // A restart onto a new release (restartProcess: same pid) comes right back too, so its row stays; if it never does, the hub's pid sweep drops it.
    await disconnect(event.reason === "reload" || process.env.PHI_RESTARTING === "1", pending, event.reason === "quit" && !endedBySignal());
    if (deleteOnShutdown !== undefined) {
      const file = await deletableSessionFile(deleteOnShutdown, sessionId, options.sessionsDir ?? remoteSessionsDir);
      deleteOnShutdown = undefined;
      if (file) await unlink(file).catch(() => {});
    }
  });

  pi.registerCommand("code", {
    description: "Open VS Code in this session's folder",
    handler: async (_args, next) => {
      execFile("open", ["-a", "Visual Studio Code", next.cwd], quietly(error => { if (error) next.ui.notify(`VS Code did not open: ${error.message}`, "error"); }));
    },
  });

  pi.registerCommand("rc", {
    description: "Control this Pi session from Phi Remote on your phone",
    getArgumentCompletions: (prefix: string) => {
      const items = ["off", "status", "pair", "reset", "reload", "new", "compact"].filter((value) => value.startsWith(prefix)).map((value) => ({ value, label: value }));
      return items.length ? items : null;
    },
    handler: async (args, next) => {
      const action = args.trim();
      // Phone quick actions arrive as /rc reload|new|compact; typing them in the terminal also works.
      const rewind = /^rewind ([\w-]+)$/.exec(action);
      if (rewind) {
        if (!next.isIdle()) { next.ui.notify("Pi is working. Stop it or wait, then try again.", "warning"); return; }
        const entry = next.sessionManager.getEntry?.(rewind[1]) as any;
        if (entry?.type !== "message" || entry.message?.role !== "user") { next.ui.notify("That message is not in this session.", "warning"); return; }
        await next.navigateTree(rewind[1], { summarize: false });
        schedulePush(); return;
      }
      if (action === "reload" || action === "reload now") { await runReload(next, action === "reload now", { restart: movedRelease(phiRoot) && !backgroundState(pi).running && !runningHelpers(next.sessionManager.getSessionFile?.()).length ? args => restartProcess(next, args) : undefined }); return; }
      if (action === "new" || action === "compact") {
        if (!next.isIdle()) { next.ui.notify("Pi is working. Stop it or wait, then try again.", "warning"); return; }
        if (action === "compact") { next.compact({ onError: error => next.ui.notify(`Compact failed: ${error.message}`, "error") }); return; }
        if (connected) reloadResume.set(nextSession, true);
        if ((await next.newSession()).cancelled) reloadResume.delete(nextSession);
        return;
      }
      if (action === "off") {
        await disconnect(false, await resume.cancel());
        next.ui.notify("Remote control is off for this session.", "info");
        return;
      }
      if (action === "status") {
        // Each transport's state, as the hub (which runs them) sees it; the primary first.
        let rows: { name: string; label: string; state: string; detail?: string; url?: string }[] = [];
        try { const r = await request("/api/transports", { signal: AbortSignal.timeout(3_000) }); if (r.ok) rows = await r.json(); } catch {}
        const lines = rows.map((t, i) => `${t.name}${i === 0 ? " (primary)" : ""}: ${t.state}${t.url ? ` ${t.url}` : ""}${t.detail ? `, ${t.detail}` : ""}`);
        next.ui.notify([connected ? "Remote control is on." : "Remote control is off. Run /rc to turn it on.", ...(lines.length ? lines : ["transports: none enabled or the phi-hub service is not reachable"])].join("\n"), "info");
        return;
      }
      if (action && action !== "reset" && action !== "pair") { next.ui.notify("Usage: /rc [off|status|pair|reset|reload|new|compact]", "warning"); return; }
      if (action === "reset") { next.ui.notify("/rc reset is not available in a session: the phi-hub service owns the pairing keys.", "warning"); return; }
      const list = transports(), primary = list[0];
      const showPairing = shouldShowRemotePairing(action, list.some(t => t.paired()));
      try {
        await resume.cancel();
        if (!connected) await connect(next);
        else await ensureHub();
      } catch (error) {
        await disconnect();
        next.ui.notify(`Remote control failed: ${error instanceof Error ? error.message : String(error)}`, "error");
        return;
      }
      if (!showPairing) { next.ui.notify("Remote control is on. Refresh phi on your paired phone. Use /rc pair to add another device.", "info"); return; }
      if (!primary) { next.ui.notify("Remote control is on, but no transport is enabled (remote.transports in ~/.phi/config.json).", "warning"); return; }
      // /rc pair: the primary transport's link (QR in the terminal app), the other enabled ones listed by name and address.
      const others = (await Promise.all(list.slice(1).map(async t => `${t.name} (${t.label})${await t.url().catch(() => "") ? `: ${await t.url().catch(() => "")}` : ""}`))).join("; ");
      const also = others ? ` Also enabled: ${others}.` : "";
      let link: string;
      try { link = await primary.pairUrl({ port, token }); }
      catch (error) { next.ui.notify(`Remote control is on. ${primary.name} cannot pair: ${error instanceof Error ? error.message : String(error)}${also}`, "warning"); return; }
      if (next.mode === "tui") {
        await cleanupPairing?.();
        const pairing = await openPairingQR(link);
        cleanupPairing = pairing.cleanup;
        next.ui.notify(`Remote control is on via ${primary.label}. ${pairing.message}${also}`, "info");
      } else next.ui.notify(`Remote control is on. Open ${link}${also}`, "info");
    },
  });
}
