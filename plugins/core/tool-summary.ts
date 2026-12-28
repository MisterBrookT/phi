/**
 * One summary of a tool call for every device: the Mac row (renderCall) and the phone/iPad row (remote-state label)
 * both take their key detail from here, so a call reads the same everywhere and in every state (brook 11-09).
 * `args` may be partial while the model is still streaming the call.
 */
import { homedir } from "node:os";
import { Text } from "@earendil-works/pi-tui";

type ToolStatus = "streaming" | "running" | "done" | "error" | "aborted";
export interface ToolSummary { title: string; detail: string; status: ToolStatus }
export interface ToolResultLike { text?: string; isError?: boolean }

const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : typeof v === "string" && v.trim() ? [v] : []);
/** Paths read like Pi's own Mac rows: the home folder as ~. */
const home = homedir();
const tilde = (p: string) => (home && (p === home || p.startsWith(home + "/")) ? "~" + p.slice(home.length) : p);
const oneLine = (s: string, max = 120) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** The script's API verbs (`cua.look` → look, `s.act` → act), the same words the computer tool's Mac title shows. */
export const computerVerbs = (script: string): string[] =>
  [...new Set([...script.matchAll(/\b(?:cua|s|state|page|next)\s*\.\s*([a-zA-Z]+)\s*\(/g)].map(m => m[1]))].filter(v => v !== "then" && v !== "catch");

function detailOf(name: string, a: any): string {
  switch (name) {
    case "bash": case "job": return [a.action && name === "job" && a.action !== "start" ? a.action : "", str(a.command) || str(a.id)].filter(Boolean).join(" ");
    case "read": case "write": case "edit": case "ls": case "find": case "grep": return [str(a.pattern), tilde(str(a.path))].filter(Boolean).join(" in ");
    case "web_search": return [...list(a.query), ...list(a.queries)].join(", ");
    case "fetch_content": return [...list(a.url), ...list(a.urls)].join(", ");
    case "chat": return [str(a.action), a.action === "send" ? str(a.to) : ""].filter(Boolean).join(" ");
    case "question": return str(a.question) || (Array.isArray(a.questions) ? a.questions.map((q: any) => str(q?.header) || str(q?.question)).filter(Boolean).join(", ") : "");
    case "todo": return str(a.action);
    case "update_plan": return str(a.explanation);
    case "computer": return computerVerbs(str(a.script)).join(" → ");
    case "loops": return [str(a.action), str(a.id)].filter(Boolean).join(" ");
    case "subagent": {
      // Like Pi's `$ command`: one task reads `start worker <task>`; several list their agents.
      const tasks: any[] = Array.isArray(a.tasks) ? a.tasks : a.agent || a.task ? [a] : [];
      const rest = tasks.length === 1 ? [str(tasks[0]?.agent), str(tasks[0]?.task)] : tasks.map(t => str(t?.agent));
      return [str(a.action), ...rest, tasks.length ? "" : str(a.id)].filter(Boolean).join(" ");
    }
    case "codemode": return str(a.code).split("\n").find(l => l.trim() && !l.trim().startsWith("//")) ?? "";
  }
  const first = [a.path, a.command, a.query, a.url, a.task, a.description, ...Object.values(a)].find(v => typeof v === "string" && v.trim());
  return str(first);
}

export function toolSummary(name: string, args: unknown, result?: ToolResultLike, opts: { streaming?: boolean } = {}): ToolSummary {
  const a = args && typeof args === "object" ? args as any : {};
  const status: ToolStatus = result
    ? result.isError ? (/\b(aborted|cancelled|canceled)\b/i.test(result.text ?? "") ? "aborted" : "error") : "done"
    : opts.streaming ? "streaming" : "running";
  return { title: name, detail: oneLine(detailOf(name, a)), status };
}

/** Pi's call line (render-utils formatToolCallWithArgs shape): the tool name bold in toolTitle, then the key argument. */
export function nativeCallText(name: string, args: unknown, theme: any): string {
  const detail = toolSummary(name, args).detail;
  return theme.fg("toolTitle", theme.bold(name)) + (detail ? " " + theme.fg("accent", detail) : "");
}

/** Tools whose Mac row would otherwise be Pi's raw JSON (or a multi-line upstream card); they get the one-line summary. */
const summaryRowTool = (name: string) => name === "subagent" || name === "loops" || name === "codemode" || name.startsWith("mcp__");
const abortedText = (content: unknown) => Array.isArray(content) && /\b(aborted|cancelled|canceled)\b/i.test(content.map((c: any) => c?.type === "text" ? c.text : "").join("\n"));

/**
 * Mac renderers through `pi.registerToolRenderer`: subagent, loops, codemode and MCP calls show `name detail` from
 * toolSummary, like the web row; an aborted result of any tool reads muted "aborted", not as an error (brook 11-09).
 */
export function toolSummaryRenderer(name: string, next: () => any): any {
  const base = next();
  if (!base && !summaryRowTool(name)) return base;
  const renderCall = summaryRowTool(name)
    ? (args: unknown, theme: any) => new Text(nativeCallText(name, args, theme), 0, 0)
    : base?.renderCall;
  const baseResult = base?.renderResult;
  const renderResult = (result: any, opts: any, theme: any, ctx: any) => {
    // Pi's renderer runs for an aborted result too: it stops the row's one-second clock there. Skipped, each stopped command kept one running.
    const drawn = baseResult?.(result, opts, theme, ctx);
    if (ctx?.isError && abortedText(result?.content)) return new Text(theme.fg("muted", "aborted"), 0, 0);
    if (baseResult) return drawn;
    const text = Array.isArray(result?.content) ? result.content.map((c: any) => c?.type === "text" ? c.text : "").join("\n").trim() : "";
    return new Text(text ? theme.fg("toolOutput", text.split("\n").slice(0, opts?.expanded ? undefined : 10).join("\n")) : "", 0, 0);
  };
  return { ...base, renderCall, renderResult };
}
