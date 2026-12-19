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
const fileOutput = (raw: string, cwd: string, at: number): SessionOutput => {
  const path = isAbsolute(raw) ? raw : resolve(cwd || "/", raw);
  return { kind: IMAGE.test(path) ? "image" : DOC.test(path) ? "doc" : "file", path, title: basename(path), at };
};
const linkOutput = (hit: string, at: number): SessionOutput | undefined => {
  const url = hit.replace(/[.,;:!?]+$/, "");
  for (const [re, of] of LINKS) { const x = re.exec(url); if (x) return { ...of(x), url, at }; }
  return undefined;
};

export function sessionOutputs(entries: readonly unknown[], cwd: string, cap = 40): SessionOutput[] {
  const seen = new Map<string, SessionOutput>();
  const add = (o: SessionOutput) => { const key = o.url ?? o.path!; seen.delete(key); seen.set(key, o); };
  entries.forEach((e, i) => {
    const m = messageOf(e);
    if (!m || typeof m !== "object") return;
    const at = typeof m.timestamp === "number" ? m.timestamp : i;
    if (m.role === "assistant") for (const raw of writtenPaths(m)) add(fileOutput(raw, cwd, at));
    if (m.role !== "assistant" && m.role !== "toolResult") return;
    for (const hit of textOf(m.content).match(URL_RE) ?? []) { const o = linkOutput(hit, at); if (o) add(o); }
  });
  return [...seen.values()].reverse().slice(0, cap);
}
