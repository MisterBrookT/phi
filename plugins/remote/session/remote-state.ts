// Converts Pi transcript messages into the compact shape the remote-control web app renders.
import { createHash } from "node:crypto";
import { renderRemoteMarkdown } from "./remote-markdown.ts";
import { displayOnly, ONLY_YOU } from "../../core/display-only.ts";
import type { MentionContext } from "../files/remote-files.ts";
import { toolSummary } from "../../core/tool-summary.ts";
import { shownMessage, shownTool } from "../../core/shown-renderers.ts";
const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export interface RemoteImage { id: string; mimeType: string }
/** brook 2026-12-15 (code audit item 10): what comes in from Pi (or a helper's transcript file) is not trusted to have any
 *  shape: every field is unknown and checked where it is read. What goes out to the hub is RemoteMessage below. */
export interface PiPart { type?: unknown; text?: unknown; thinking?: unknown; id?: unknown; name?: unknown; arguments?: unknown; mimeType?: unknown; data?: unknown }
export interface PiMessage {
  role?: unknown; content?: unknown; timestamp?: unknown; toolCallId?: unknown; isError?: unknown; details?: unknown;
  stopReason?: unknown; errorMessage?: unknown; /** brook's own stop cut it (branchMessages). */ userStop?: boolean; customType?: unknown; display?: unknown;
}
const partsOf = (content: unknown): PiPart[] => Array.isArray(content) ? content.filter((p): p is PiPart => !!p && typeof p === "object") : [];
export interface RemoteMedia extends RemoteImage { data: string }
export const maxImageBase64 = 1_200_000; // Encrypted relay frames must stay below 2 MB.
const imageTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

// Every snapshot walks the whole history; checking and hashing each image (up to 1.2 MB of base64) every time kept idle
// sessions at 10-25% CPU (brook 11-03). Strings are immutable, so the answer for (mimeType, data) never changes: remember it.
// Keyed by the part object (Pi keeps the same message objects) with a small LRU on the data string for copies.
const refByPart = new WeakMap<object, RemoteImage | null>();
const refByData = new Map<string, RemoteImage | null>();
function imageRefUncached(part: PiPart): RemoteImage | undefined {
  if (part?.type !== "image" || typeof part.mimeType !== "string" || !imageTypes.has(part.mimeType) || typeof part.data !== "string"
    || !part.data.length || part.data.length > maxImageBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(part.data)) return;
  return { id: createHash("sha256").update(part.mimeType).update(part.data).digest("hex"), mimeType: part.mimeType };
}
export function imageRef(part: PiPart | undefined): RemoteImage | undefined {
  if (part?.type !== "image" || typeof part.data !== "string" || typeof part.mimeType !== "string") return;
  // Only supported, well-formed parts are remembered (a rejected type for the same bytes must not hide a later valid one).
  if (!imageTypes.has(part.mimeType)) return;
  const own = refByPart.get(part);
  if (own && own.mimeType === part.mimeType) return { ...own };
  // Keyed by the data string itself (V8 caches a string's hash): no 1 MB concatenation per call. The type is part of the hash, so
  // the same bytes under another supported type are hashed fresh.
  let ref = refByData.get(part.data);
  if (ref && ref.mimeType !== part.mimeType) ref = undefined;
  if (ref === undefined) {
    ref = imageRefUncached(part) ?? null;
    refByData.set(part.data, ref);
    if (refByData.size > 256) refByData.delete(refByData.keys().next().value!);
  }
  if (ref) refByPart.set(part, ref);
  return ref ? { ...ref } : undefined;
}
const imagesOf = (content: unknown): RemoteImage[] => partsOf(content).filter(part => part.type === "image").flatMap(part => { const ref = imageRef(part); return ref ? [ref] : []; });

/** Image bytes stay on the authenticated Mac hub; transcript snapshots carry only references. */
export function remoteMedia(messages: readonly (PiMessage | undefined)[]): RemoteMedia[] {
  const media = new Map<string, RemoteMedia>();
  for (const message of messages) {
    if (message?.role !== "user" && message?.role !== "toolResult") continue;
    for (const part of partsOf(message.content)) {
      const ref = imageRef(part);
      if (ref) media.set(ref.id, { ...ref, data: part.data as string });
    }
  }
  return [...media.values()];
}

interface RemoteTool {
  id: string;
  name: string;
  input?: string;
  label?: string;
  /** Pi's call line for this tool on the Mac (its renderCall), else `name label`. */
  call?: string;
  /** Pi's collapsed result (renderResult, expanded false), else Pi's fallback: the first 10 lines and "... (N more lines". */
  preview?: string;
  /** Pi's expanded result (Ctrl+O): the whole text. */
  output?: string;
  isError?: boolean;
  /** brook stopped the turn while it was open (session/user-stop.ts): it did not fail. */
  stopped?: boolean;
  images?: RemoteImage[];
  /** How long the call ran (ms), and when a running call started; from Pi's tool events on this Mac. */
  ms?: number;
  startedAt?: number;
  /** A running call's latest partial output (its tail). */
  live?: string;
  /** The model is still writing this call's arguments (no result, not started). */
  streaming?: boolean;
  /** Set when the call read a skill's SKILL.md: shown as "Skill loaded", not as a plain read. */
  skill?: { name: string; description: string };
  /** Set by the hub's first read when input and output were left out (they load on expand). */
  cut?: boolean;
}

interface RemoteBackground {
  id: string;
  state: "running" | "completed" | "failed" | "stopped";
  command: string;
  output: string;
  truncated: boolean;
  fullOutputPath?: string;
}

interface RemoteBase { id: string; text: string; html?: string; timestamp: number; /** Set by the hub's first read when long tool text was left out. */ cut?: boolean }
/** One row the phone draws, keyed on role: a user's words (with images), the assistant's answer with its tool calls, or a
 *  system row (a background job, a custom message drawn as one block, a display-only note, a card in html). */
interface RemoteUserMessage extends RemoteBase { role: "user"; images?: RemoteImage[] }
interface RemoteAssistantMessage extends RemoteBase {
  role: "assistant"; tools?: RemoteTool[];
  /** What it thought before its text and calls. A step of its own on the page, never a tool: other code counts and labels tools. */
  thinking?: RemoteThinking;
  /** The answer ended in an error (its text says which): Pi may try again. */
  failed?: boolean;
}
/** `text` is only its start when `cut` (GET ?tool=<id> has the rest) or while `live` (being written). `ms`: how long it took, when this Pi saw it. */
interface RemoteThinking { id: string; text: string; ms?: number; live?: boolean; cut?: boolean }
interface RemoteSystemMessage extends RemoteBase {
  role: "system";
  background?: RemoteBackground;
  /** A custom message drawn by its Pi renderer (pi-subagents notices): collapsed and expanded text, one block like a tool. */
  block?: { preview: string; full: string };
  /** A state note, not new input (`passive`, core/inject.ts), in short. */
  note?: string;
  /** brook 11-10: display-only (core/display-only.ts); never in any model context. */
  onlyYou?: boolean;
}
export type RemoteMessage = RemoteUserMessage | RemoteAssistantMessage | RemoteSystemMessage;

const ROLES = new Set(["user", "assistant", "system"]);
/** The hub's boundary: a snapshot's messages come over HTTP from a Mac plugin (maybe an older one). Rows that are not an
 *  object with a known role are dropped; the rest are taken as sent. */
export const remoteMessagesIn = (x: unknown): RemoteMessage[] => Array.isArray(x)
  ? x.filter((m): m is RemoteMessage => !!m && typeof m === "object" && ROLES.has((m as { role?: unknown }).role as string)) : [];

const clip = (text: string, limit = 12_000) => (text.length > limit ? `${text.slice(0, limit)}\n… truncated` : text);

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part: PiPart | undefined) => (part?.type === "text" ? part.text : part?.type === "image" && !imageRef(part) ? "[image too large or unsupported]" : ""))
    .filter(Boolean)
    .join("\n");
}

/** The row's key detail: the same core summary the Mac row shows (brook 11-09). */
function toolLabel(name: string, args: unknown): string | undefined {
  return toolSummary(name, args).detail || undefined;
}

/** An answer's thinking: its parts, a blank line between them. Empty when the provider hides it. */
export const thinkingOf = (content: unknown): string => partsOf(content).filter(p => p.type === "thinking" && typeof p.thinking === "string").map(p => (p.thinking as string).trim()).filter(Boolean).join("\n\n");
/** How much of a thought the lists carry. */
export const THINKING_SHORT = 240;
const thinkingId = (timestamp: number, index: number) => `thinking-${timestamp || index}`;
/** All thoughts of a snapshot together. A snapshot has a size limit and drops its oldest messages past it (fit-snapshot.ts): old
 *  thoughts must not cost old messages, so past this many characters only their start is sent. */
const THINKING_TOTAL = 150_000;
export function shortenOldThoughts(messages: readonly RemoteMessage[], total = THINKING_TOTAL): void {
  for (const m of messages.toReversed()) if (m.role === "assistant" && m.thinking && (total -= m.thinking.text.length) < 0 && m.thinking.text.length > THINKING_SHORT) m.thinking.text = `${m.thinking.text.slice(0, THINKING_SHORT)}…`;
}

/** What the model is still writing before its text: its thinking (the start) and its calls (partial arguments), as one assistant row
 *  the phone shows right away. `index`: its place in the branch, so the row has the id it will have once it is committed. */
export function streamingRow(partial: PiMessage | undefined, messages: readonly RemoteMessage[], index: number): RemoteMessage | undefined {
  const parts = partsOf(partial?.content), calls = parts.filter(p => p.type === "toolCall"), timestamp = Number(partial?.timestamp) || 0;
  const live = parts.at(-1)?.type === "thinking", whole = thinkingOf(parts), text = whole.slice(0, THINKING_SHORT);
  const known = new Set(messages.flatMap(m => (m.role === "assistant" ? m.tools ?? [] : []).map(t => t.id)));
  const tools: RemoteTool[] = calls.filter(c => !!c.id && !known.has(String(c.id)))
    .map(c => ({ id: String(c.id), name: String(c.name), label: toolLabel(String(c.name), c.arguments), streaming: true }));
  if (!tools.length && !live && !text) return undefined;
  return { id: `${timestamp}-${index}`, role: "assistant", text: "", html: "", ...(tools.length ? { tools } : {}), ...(live || text ? { thinking: { id: thinkingId(timestamp, index), text, ...(live ? { live } : {}), ...(whole.length > text.length ? { cut: true } : {}) } } : {}), timestamp };
}

const skillPath = /(?:^|\/)([^/]+)\/SKILL\.md$/;
/** A read of `<name>/SKILL.md` is a skill load; name and description come from its frontmatter when present. */
function skillOf(name: string, args: unknown, output: string): RemoteTool["skill"] {
  const p = (args as { path?: unknown } | undefined)?.path, path = name === "read" && typeof p === "string" ? p : "";
  const dir = path.match(skillPath)?.[1];
  if (!dir) return undefined;
  const front = output.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  const field = (key: string) => front.match(new RegExp(`^${key}:\\s*(.+)$`, "m"))?.[1].trim().replace(/^["']|["']$/g, "") ?? "";
  return { name: field("name") || dir, description: field("description").slice(0, 240) };
}

function stringify(value: unknown): string {
  if (typeof value === "string") return value;
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

/** Pi's fallback preview for a result with no renderer (tool-execution.js createResultFallback): the first 10 lines. */
const FALLBACK_PREVIEW_LINES = 10;
function fallbackPreview(text: string): string {
  const lines = text.split("\n"), more = lines.length - FALLBACK_PREVIEW_LINES;
  return more > 0 ? `${lines.slice(0, FALLBACK_PREVIEW_LINES).join("\n")}\n... (${more} more lines, ctrl+o to expand)` : text;
}
/** Full tool text sent to the hub; the phone's first read gets only the preview (hub session-read.ts). */
const FULL_CHARS = 200_000;

const escapeText = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
import { LOOP_MESSAGE, loopMessage, loopPromptSummary, quietSummary } from "../../core/loop-message.ts";
import { messageKindOf } from "../../core/message-kinds.ts";
/** brook 11-05: a message that lands in a chat (another session, watchdog, a plugin's message kind) is one card in the tool-card family:
 * header = who (+ small meta), body = the message as markdown, tinted per kind. The reply boilerplate shows only with Ctrl+O. */
const msgCardHtml = (kind: string, who: string, meta: string, body: string, extra: string) =>
  `<div class="msgcard mc-${kind}"><div class="mc-head"><b>${escapeText(who)}</b>${meta ? `<small>${escapeText(meta)}</small>` : ""}</div><div class="mc-body rich">${body}</div>${extra ? `<div class="mc-extra">${escapeText(extra)}</div>` : ""}</div>`;
/** A quiet automatic input: a registered message kind is a card in its tint (body without the "[label: ...]" head). */
const quietRow = (quiet: string, text: string) => { const k = messageKindOf(text); return k ? msgCardHtml(k.id, k.label, quiet.replace(/\s*·\s*/g, ", "), renderRemoteMarkdown(text.replace(/^\[[^\]]*\]\s*/, "")), "") : quietHtml(quiet, text); };
const quietHtml = (line: string, text: string) => `<details class="loop-ctx quiet"><summary>${escapeText(line)}</summary><pre>${escapeText(text)}</pre></details>`;
const loopPromptHtml = (s: { title: string; you?: string }, text: string) => `<p><b>${escapeText(s.title)}</b>${s.you ? `<br>You: ${escapeText(s.you)}` : ""}</p><details class="loop-ctx"><summary>Details</summary><pre>${escapeText(text)}</pre></details>`;

const BG_STATES: readonly RemoteBackground["state"][] = ["running", "completed", "failed", "stopped"];
/** A phi-background message's details, checked: a job row, or undefined. */
function backgroundOf(details: unknown): RemoteBackground | undefined {
  const d = details as { id?: unknown; state?: unknown; command?: unknown; output?: unknown; truncated?: unknown; fullOutputPath?: unknown } | undefined;
  if (!d || typeof d.id !== "string" || !BG_STATES.includes(d.state as RemoteBackground["state"]) || typeof d.command !== "string" || typeof d.output !== "string") return undefined;
  return { id: d.id, state: d.state as RemoteBackground["state"], command: clip(d.command, 240), output: clip(d.output, 4_000),
    truncated: Boolean(d.truncated), ...(typeof d.fullOutputPath === "string" ? { fullOutputPath: d.fullOutputPath } : {}) };
}

/** Build remote messages from Pi agent messages; tool results attach to the assistant call that produced them. */
/** `from`: skip (not render) messages before this index; ids keep their full-branch index so they stay stable. */
export function remoteMessages(messages: readonly (PiMessage | undefined)[], files?: MentionContext, from = 0, cwd = ""): RemoteMessage[] {
  const result: RemoteMessage[] = [];
  const tools = new Map<string, RemoteTool>();
  const args = new Map<string, unknown>();
  messages.forEach((message, index) => {
    if (index < from) return;
    const timestamp = typeof message?.timestamp === "number" ? message.timestamp : 0;
    const id = `${timestamp}-${index}`;
    if (message?.role === "user") {
      const text = textOf(message.content);
      const images = imagesOf(message.content);
      const loop = loopPromptSummary(text), quiet = !loop && !images.length ? quietSummary(text) : undefined;
      if (quiet) { result.push({ id, role: "system", text: clip(text), html: quietRow(quiet, clip(text)), timestamp }); return; }
      // "/skill:name args" arrives expanded as <skill name location>body</skill> then the args: show a skill row plus what was typed.
      const sk = text.match(/^<skill name="([^"]+)" location="([^"]+)">\n([\s\S]*?)\n<\/skill>(?:\n\n([\s\S]*))?$/);
      if (sk) {
        const desc = (sk[3].match(/^#\s+.+\n\n([^\n]+)/m)?.[1] ?? "").slice(0, 200);
        result.push({ id: id + "-skill", role: "system", text: `Skill ${sk[1]}`, html: `<div class="skill-row"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/></svg><span>Skill</span><b>${escapeText(sk[1])}</b>${desc ? `<small>${escapeText(desc)}</small>` : ""}</div>`, timestamp });
        const typed = (sk[4] ?? "").trim();
        if (typed || images.length) result.push({ id, role: "user", text: clip(typed), html: renderRemoteMarkdown(clip(typed), files, { inline: true }), images: images.length ? images : undefined, timestamp });
        return;
      }
      if (text || images.length) result.push({ id, role: "user", text: clip(text), html: loop ? loopPromptHtml(loop, clip(text)) : renderRemoteMarkdown(clip(text), files, { inline: true }), images: images.length ? images : undefined, timestamp });
    } else if (message?.role === "assistant") {
      const parts = partsOf(message.content);
      const calls: RemoteTool[] = parts
        .filter(part => part.type === "toolCall")
        .map(part => ({ id: String(part.id), name: String(part.name), input: clip(stringify(part.arguments), 2_000), label: toolLabel(String(part.name), part.arguments), ...(message.userStop ? { stopped: true } : {}) }));
      for (const call of calls) { tools.set(call.id, call); const c = shownTool(call.name, call.id, parts.find(p => p.type === "toolCall" && String(p.id) === call.id)?.arguments, undefined, cwd).call; if (c) call.call = c; }
      for (const part of parts) if (part.type === "toolCall") args.set(String(part.id), part.arguments);
      const text = textOf(parts);
      const error = message.stopReason === "error" && message.errorMessage ? `Error: ${String(message.errorMessage)}` : "";
      const thought = thinkingOf(parts), thinking = thought ? { id: thinkingId(timestamp, index), text: clip(thought, 40_000) } : undefined;
      if (!calls.length && !error && /^\s*No change\.?\s*$/i.test(text)) return;
      if (text || calls.length || error || thinking) result.push({ id, role: "assistant", text: clip(text || error), html: renderRemoteMarkdown(clip(text || error), files, { inline: true }), tools: calls.length ? calls : undefined, ...(thinking ? { thinking } : {}), ...(error ? { failed: true } : {}), timestamp });
    } else if (message?.role === "toolResult") {
      const call = tools.get(String(message.toolCallId));
      if (call) {
        call.isError = Boolean(message.isError); if (call.isError && message.userStop) call.stopped = true;
        const shown = shownTool(call.name, call.id, args.get(call.id), { content: message.content, details: message.details, isError: call.isError }, cwd);
        const out = textOf(message.content);
        if (shown.call) call.call = shown.call;
        call.output = clip(shown.full ?? out, FULL_CHARS);
        call.preview = clip(shown.preview ?? fallbackPreview(out), 4_000);
        const skill = call.isError ? undefined : skillOf(call.name, args.get(call.id), textOf(message.content));
        if (skill) call.skill = skill;
        const images = imagesOf(message.content);
        if (images.length) call.images = images;
      }
    } else if (message?.role === "custom" && message.customType === LOOP_MESSAGE) {
      const text = textOf(message.content);
      const loop = loopPromptSummary(text);
      if (text) result.push({ id, role: "user", text: clip(text), html: loop ? loopPromptHtml(loop, clip(text)) : renderRemoteMarkdown(clip(text)), timestamp });
    } else if (message?.role === "custom" && message.display !== false) {
      const text = textOf(message.content);
      if (!text) return;
      // brook 11-10: messages only brook sees get an "only you" tag and a muted colour.
      if (displayOnly(message.customType)) { result.push({ id, role: "system", text: clip(text), onlyYou: true, html: `<div class="only-you"><span class="only-you-tag">${ONLY_YOU}:</span><pre class="only-you-body">${escapeHtml(clip(text))}</pre></div>`, timestamp }); return; }
      // brook 11-05: watchdog and chat-check notes are one slim line (who + first sentence); the full text on tap.
      const who = ({ "phi-watchdog": "watchdog", "phi-chat-check": "chat" } as Record<string, string>)[String(message.customType)];
      if (who) { result.push({ id, role: "system", text: clip(text), html: msgCardHtml("note", who, "", renderRemoteMarkdown(clip(text)), ""), timestamp }); return; }
      // brook 11-04: a message from another session is a collapsed card like a tool call (sender + first line).
      const peer = message.customType === "phi-chat" ? message.details as { from?: string; text?: string } | undefined : undefined;
      if (peer?.from && typeof peer.text === "string") {
        const lines = peer.text.trim().split("\n"), body = clip(peer.text.trim(), 8_000);
        const thread = String((message.details as { thread?: string }).thread ?? "");
        const rest = text.slice(text.indexOf(peer.text.trim()) + peer.text.trim().length).trim();
        result.push({ id, role: "system", text: clip(text), html: msgCardHtml("chat", peer.from, thread ? `thread ${thread}` : "", renderRemoteMarkdown(body), rest), timestamp });
        return;
      }
      // Old 4u batches and chat notes without details: the phone draws the quiet form as a card (card family).
      const quiet = quietSummary(text);
      if (quiet) { result.push({ id, role: "system", text: clip(text), html: quietRow(quiet, clip(text)), timestamp }); return; }
      const background = message.customType === "phi-background" ? backgroundOf(message.details) : undefined;
      if (background) { result.push({ id, role: "system", text: clip(text), background, timestamp }); return; }
      // brook 12-04: every other custom message is one block, drawn the way Pi draws it on the Mac (its renderer, else
      // Pi's default "[type]" box): the collapsed text is the preview, Ctrl+O's text the full view. No phone-side code per type.
      const shown = shownMessage(message) ?? { full: `[${message.customType}]\n\n${text}` };
      const inject = (message.details as { inject?: { passive?: unknown; summary?: unknown } } | undefined)?.inject;
      const head = (shown.preview ?? "").replace(/\s*\(ctrl\+o to expand\)$/, ""), body = shown.full.startsWith(head) ? shown.full.slice(head.length).replace(/^\n+/, "") : shown.full;
      result.push({ id, role: "system", text: clip(text), block: { preview: clip([head, body && fallbackPreview(body)].filter(Boolean).join("\n\n"), 4_000), full: clip(shown.full, FULL_CHARS) }, ...(inject?.passive ? { note: String(inject.summary ?? "").slice(0, 240) } : {}), timestamp });
    }
  });
  return result;
}

/** The entry session/user-stop.ts writes: the answer brook's stop cut (its time) and the calls still open then. */
export const USER_STOP = "phi-user-stop";
export interface UserStop { timestamp?: number; calls: string[] }

/** Visible messages on the active branch, including Pi's custom_message session entries. */
export function branchMessages(entries: readonly { type?: unknown; message?: PiMessage; customType?: unknown; data?: unknown; content?: unknown; display?: unknown; details?: unknown; timestamp?: unknown }[]): (PiMessage | undefined)[] {
  const stops = entries.flatMap(e => e?.type === "custom" && e.customType === USER_STOP ? [e.data as UserStop] : []), cut = new Set(stops.map(s => s.timestamp)), calls = new Set(stops.flatMap(s => s.calls ?? []));
  const his = (m: PiMessage | undefined) => m?.role === "assistant" ? m.stopReason === "aborted" && cut.has(m.timestamp as number) : m?.role === "toolResult" && calls.has(String(m.toolCallId));
  return entries.flatMap((entry) => {
    if (entry?.type === "message") return [stops.length && his(entry.message) ? { ...entry.message, userStop: true } : entry.message];
    if (entry?.type === "custom_message" && entry.display !== false) return [{
      role: "custom", customType: entry.customType, content: entry.content,
      display: entry.display, details: entry.details, timestamp: Date.parse(String(entry.timestamp)) || 0,
    }];
    return [];
  });
}

/** The text of a tool's (partial) result. */
export const toolText = (r: unknown): string | undefined => { const c = (r as { content?: unknown } | undefined)?.content; return typeof r === "string" ? r : Array.isArray(c) ? (c as PiPart[]).filter(p => p?.type === "text").map(p => p.text).join("") : undefined; };

const big = (t: RemoteTool, chars: number) => (t.input?.length ?? 0) > chars || (t.output?.length ?? 0) > chars;
/** A message without its long texts, which load when a step is opened (GET ?tool=<id>); the message itself when none is long. */
export function lightMessage(m: RemoteMessage, chars: number): RemoteMessage {
  if (m?.role === "system" && m.block && m.block.full.length > chars) return { ...m, block: { preview: m.block.preview, full: "" }, cut: true };
  if (m?.role !== "assistant") return m;
  const light = { ...m };
  if ((m.thinking?.text?.length ?? 0) > chars) light.thinking = { ...m.thinking!, text: m.thinking!.text.slice(0, chars), cut: true };
  if (Array.isArray(m.tools) && m.tools.some(t => big(t, chars))) light.tools = m.tools.map(t => big(t, chars) ? { ...t, input: "", output: t.output == null ? t.output : "", cut: true } : t);
  return light.thinking !== m.thinking || light.tools !== m.tools ? light : m;
}

/** How long each thought and step took, as this Pi saw it; a step still running has its start. */
export function withTimes(messages: readonly RemoteMessage[], thoughtFor: (timestamp: number) => number | undefined, times: ReadonlyMap<string, { ms?: number; startedAt?: number; live?: string }>): void {
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    if (m.thinking) m.thinking.ms = thoughtFor(m.timestamp);
    for (const t of m.tools ?? []) {
      const x = times.get(t.id); if (!x) continue;
      if (x.ms !== undefined) t.ms = x.ms; else if (t.output == null) { t.startedAt = x.startedAt; if (x.live) t.live = x.live; }
    }
  }
}
