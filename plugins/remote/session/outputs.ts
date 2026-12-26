// brook 12-20 (outputs): what a session made, read from its transcript for the inspector's Outputs section. Files the agent
// wrote or edited (write / edit tool calls) and deliverable links (PRs, Feishu/Lark docs, gists) from tool results and
// assistant text. Pure: no file system, no network.
import { basename, isAbsolute, resolve } from "node:path";

export interface SessionOutput { kind: "image" | "doc" | "file" | "pr" | "link"; path?: string; url?: string; title: string; at: number }

const IMAGE = /\.(png|svg|jpe?g|webp|gif)$/i, DOC = /\.(pdf|html?|md)$/i;
// The allow-list of links that read as a deliverable; any other link is talk, not output.
const LINKS: [RegExp, (m: RegExpExecArray) => { kind: SessionOutput["kind"]; title: string }][] = [
  [/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)$/, m => ({ kind: "pr", title: `PR #${m[1]}` })],
  [/^https:\/\/[\w-]+\.feishu\.cn\/(docx|docs|wiki|sheets|base|file)\/\w+$/, () => ({ kind: "link", title: "Feishu doc" })],
  [/^https:\/\/[\w-]+\.larksuite\.com\/(docx|docs|wiki|sheets|base|file)\/\w+$/, () => ({ kind: "link", title: "Lark doc" })],
  [/^https:\/\/gist\.github\.com\/[\w-]+\/\w+$/, () => ({ kind: "link", title: "Gist" })],
];
const URL_RE = /https:\/\/[^\s<>()"'`\]]+/g;

type Msg = { role?: unknown; content?: unknown; timestamp?: unknown };
const textOf = (content: unknown) => typeof content === "string" ? content
  : Array.isArray(content) ? content.map(p => p && typeof p === "object" && (p as { type?: unknown }).type === "text" ? String((p as { text?: unknown }).text ?? "") : "").join("\n") : "";

const messageOf = (e: unknown) => (e && typeof e === "object" && (e as { type?: unknown }).type === "message" ? (e as { message?: unknown }).message : e) as Msg | undefined;
const writtenPaths = (m: Msg) => !Array.isArray(m.content) ? [] : m.content.flatMap(p => {
  if (p?.type !== "toolCall" || (p.name !== "write" && p.name !== "edit")) return [];
  const raw = (p.arguments as { path?: unknown } | undefined)?.path;
  return typeof raw === "string" && raw.trim() ? [raw] : [];
});
const fileOutput = (raw: string, cwd: string): Omit<SessionOutput, "at"> => {
  const path = isAbsolute(raw) ? raw : resolve(cwd || "/", raw);
  return { kind: IMAGE.test(path) ? "image" : DOC.test(path) ? "doc" : "file", path, title: basename(path) };
};
const linkOutput = (hit: string): Omit<SessionOutput, "at">[] => {
  const url = hit.replace(/[.,;:!?]+$/, "");
  for (const [re, of] of LINKS) { const x = re.exec(url); if (x) return [{ ...of(x), url }]; }
  return [];
};

// Every page update asks for the outputs of the whole branch, so each message is read once (tools 12-26: an 80 MB session
// was read in full each time, and that blocks its Pi). Pi keeps the same message objects; one whose content was replaced, or
// asked for another folder, is read again. A tree move, compaction or fork only changes which messages are asked for.
interface Found { content: unknown; cwd: string; made: Omit<SessionOutput, "at">[] }
const foundIn = new WeakMap<object, Found>();
function madeBy(m: Msg, cwd: string): Found["made"] {
  if (m.role !== "assistant" && m.role !== "toolResult") return [];
  const had = foundIn.get(m);
  if (had && had.content === m.content && had.cwd === cwd) return had.made;
  const files = m.role === "assistant" ? writtenPaths(m).map(raw => fileOutput(raw, cwd)) : [];
  // Each link once, at its last place in the message, as a copy: a string cut out of the text would keep all of it in memory.
  const last = [...new Set((textOf(m.content).match(URL_RE) ?? []).toReversed())].reverse();
  const made = [...files, ...last.flatMap(linkOutput).map(o => ({ ...o, url: Buffer.from(o.url!).toString() }))];
  foundIn.set(m, { content: m.content, cwd, made });
  return made;
}

/** Newest first, each file or link once (at its latest mention), at most `cap`: read from the end, and only as far as needed. */
export function sessionOutputs(entries: readonly unknown[], cwd: string, cap = 40): SessionOutput[] {
  const seen = new Map<string, SessionOutput>();
  for (let i = entries.length - 1; i >= 0; i--) {
    const m = messageOf(entries[i]);
    if (!m || typeof m !== "object") continue;
    const at = typeof m.timestamp === "number" ? m.timestamp : i;
    for (const o of madeBy(m, cwd).toReversed()) {
      if (seen.size >= cap) return [...seen.values()];
      const key = o.url ?? o.path!;
      if (!seen.has(key)) seen.set(key, { ...o, at });
    }
  }
  return [...seen.values()];
}
