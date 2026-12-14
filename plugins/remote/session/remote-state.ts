// Converts Pi transcript messages into the compact shape the remote-control web app renders.
import { createHash } from "node:crypto";
import { renderRemoteMarkdown } from "./remote-markdown.ts";
import { displayOnly, ONLY_YOU } from "../../core/display-only.ts";
import type { MentionContext } from "../files/remote-files.ts";
import { toolSummary } from "../../core/tool-summary.ts";
import { shownMessage, shownTool } from "../../core/shown-renderers.ts";
const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export interface RemoteImage { id: string; mimeType: string }
export interface RemoteMedia extends RemoteImage { data: string }
export const maxImageBase64 = 1_200_000; // Encrypted relay frames must stay below 2 MB.
const imageTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

// Every snapshot walks the whole history; checking and hashing each image (up to 1.2 MB of base64) every time kept idle
// sessions at 10-25% CPU (brook 11-03). Strings are immutable, so the answer for (mimeType, data) never changes: remember it.
// Keyed by the part object (Pi keeps the same message objects) with a small LRU on the data string for copies.
const refByPart = new WeakMap<object, RemoteImage | null>();
const refByData = new Map<string, RemoteImage | null>();
function imageRefUncached(part: any): RemoteImage | undefined {
  if (part?.type !== "image" || !imageTypes.has(part.mimeType) || typeof part.data !== "string"
    || !part.data.length || part.data.length > maxImageBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(part.data)) return;
  return { id: createHash("sha256").update(part.mimeType).update(part.data).digest("hex"), mimeType: part.mimeType };
}
export function imageRef(part: any): RemoteImage | undefined {
  if (part?.type !== "image" || typeof part.data !== "string") return;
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
const imagesOf = (content: unknown): RemoteImage[] => Array.isArray(content)
  ? content.filter((part: any) => part?.type === "image").flatMap((part: any) => { const ref = imageRef(part); return ref ? [ref] : []; }) : [];

/** Image bytes stay on the authenticated Mac hub; transcript snapshots carry only references. */
export function remoteMedia(messages: readonly any[]): RemoteMedia[] {
  const media = new Map<string, RemoteMedia>();
  for (const message of messages) {
    if (message?.role !== "user" && message?.role !== "toolResult") continue;
    if (!Array.isArray(message.content)) continue;
    for (const part of message.content) {
      const ref = imageRef(part);
      if (ref) media.set(ref.id, { ...ref, data: part.data });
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
}

interface RemoteBackground {
  id: string;
  state: "running" | "completed" | "failed" | "stopped";
  command: string;
  output: string;
  truncated: boolean;
  fullOutputPath?: string;
}

export interface RemoteMessage {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  html?: string;
  tools?: RemoteTool[];
  background?: RemoteBackground;
  /** A custom message drawn by its Pi renderer (pi-subagents notices): collapsed and expanded text, one block like a tool. */
  block?: { preview: string; full: string };
  images?: RemoteImage[];
  /** brook 11-10: display-only (core/display-only.ts); never in any model context. */
  onlyYou?: boolean;
  timestamp: number;
}

const clip = (text: string, limit = 12_000) => (text.length > limit ? `${text.slice(0, limit)}\n… truncated` : text);

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part: any) => (part?.type === "text" ? part.text : part?.type === "image" && !imageRef(part) ? "[image too large or unsupported]" : ""))
    .filter(Boolean)
    .join("\n");
}

/** The row's key detail: the same core summary the Mac row shows (brook 11-09). */
function toolLabel(name: string, args: any): string | undefined {
  return toolSummary(name, args).detail || undefined;
}

/** Tool calls the model is still writing (partial arguments), as one assistant row the phone shows right away. */
export function streamingToolRow(calls: readonly any[], messages: readonly RemoteMessage[]): RemoteMessage | undefined {
  const known = new Set(messages.flatMap(m => (m.tools ?? []).map(t => t.id)));
  const tools: RemoteTool[] = calls.filter(c => c?.id && !known.has(String(c.id)))
    .map(c => ({ id: String(c.id), name: String(c.name), label: toolLabel(String(c.name), c.arguments), streaming: true }));
  return tools.length ? { id: `streaming-${tools[0].id}`, role: "assistant", text: "", html: "", tools, timestamp: Date.now() } : undefined;
}

const skillPath = /(?:^|\/)([^/]+)\/SKILL\.md$/;
/** A read of `<name>/SKILL.md` is a skill load; name and description come from its frontmatter when present. */
function skillOf(name: string, args: any, output: string): RemoteTool["skill"] {
  const path = name === "read" && typeof args?.path === "string" ? args.path : "";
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
/** Full tool text sent to the hub; the phone's first read gets only the preview (remote-hub lightSession). */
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

/** Build remote messages from Pi agent messages; tool results attach to the assistant call that produced them. */
/** `from`: skip (not render) messages before this index; ids keep their full-branch index so they stay stable. */
export function remoteMessages(messages: readonly any[], files?: MentionContext, from = 0, cwd = ""): RemoteMessage[] {
  const result: RemoteMessage[] = [];
  const tools = new Map<string, RemoteTool>();
  const args = new Map<string, any>();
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
      const parts = Array.isArray(message.content) ? message.content : [];
      const calls: RemoteTool[] = parts
        .filter((part: any) => part?.type === "toolCall")
        .map((part: any) => ({ id: String(part.id), name: String(part.name), input: clip(stringify(part.arguments), 2_000), label: toolLabel(String(part.name), part.arguments) }));
      for (const call of calls) { tools.set(call.id, call); const c = shownTool(call.name, call.id, parts.find((p: any) => p?.type === "toolCall" && String(p.id) === call.id)?.arguments, undefined, cwd).call; if (c) call.call = c; }
      for (const part of parts) if (part?.type === "toolCall") args.set(String(part.id), part.arguments);
      const text = textOf(parts);
      const error = message.stopReason === "error" && message.errorMessage ? `Error: ${message.errorMessage}` : "";
      if (!calls.length && !error && /^\s*No change\.?\s*$/i.test(text)) return;
      if (text || calls.length || error) result.push({ id, role: "assistant", text: clip(text || error), html: renderRemoteMarkdown(clip(text || error), files, { inline: true }), tools: calls.length ? calls : undefined, timestamp });
    } else if (message?.role === "toolResult") {
      const call = tools.get(String(message.toolCallId));
      if (call) {
        call.isError = Boolean(message.isError);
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
      const who = ({ "phi-watchdog": "watchdog", "phi-chat-check": "chat" } as Record<string, string>)[message.customType];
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
      const details = message.customType === "phi-background" ? message.details : undefined;
      const valid = details && typeof details.id === "string" && ["running", "completed", "failed", "stopped"].includes(details.state)
        && typeof details.command === "string" && typeof details.output === "string";
      const background: RemoteBackground | undefined = valid ? {
        id: details.id, state: details.state, command: clip(details.command, 240), output: clip(details.output, 4_000),
        truncated: Boolean(details.truncated), ...(typeof details.fullOutputPath === "string" ? { fullOutputPath: details.fullOutputPath } : {}),
      } : undefined;
      if (background) { result.push({ id, role: "system", text: clip(text), background, timestamp }); return; }
      // brook 12-04: every other custom message is one block, drawn the way Pi draws it on the Mac (its renderer, else
      // Pi's default "[type]" box): the collapsed text is the preview, Ctrl+O's text the full view. No phone-side code per type.
      const shown = shownMessage(message) ?? { full: `[${message.customType}]\n\n${text}` };
      const head = (shown.preview ?? "").replace(/\s*\(ctrl\+o to expand\)$/, ""), body = shown.full.startsWith(head) ? shown.full.slice(head.length).replace(/^\n+/, "") : shown.full;
      result.push({ id, role: "system", text: clip(text), block: { preview: clip([head, body && fallbackPreview(body)].filter(Boolean).join("\n\n"), 4_000), full: clip(shown.full, FULL_CHARS) }, timestamp });
    }
  });
  return result;
}

/** Visible messages on the active branch, including Pi's custom_message session entries. */
export function branchMessages(entries: readonly any[]): any[] {
  return entries.flatMap((entry) => {
    if (entry?.type === "message") return [entry.message];
    if (entry?.type === "custom_message" && entry.display !== false) return [{
      role: "custom", customType: entry.customType, content: entry.content,
      display: entry.display, details: entry.details, timestamp: Date.parse(entry.timestamp) || 0,
    }];
    return [];
  });
}
