/**
 * One timing rule for foreground calls (brook 11-10, phi-vs-codex-timing.md, the Codex way): bash gets a
 * wall-clock limit, 600 s unless the model sets its own. Pi's bash timeout kills the whole process group
 * (tests/core/bash-timeout.test.mjs checks it), so no silence watchdog or shell-`timeout` parsing is needed.
 */
import { createBashToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export const BASH_DEFAULT_TIMEOUT_S = 600;

/** Mutates a bash tool call's input in place (Pi's tool_call contract). */
export function applyBashDefaultTimeout(event: { toolName: string; input: unknown }) {
  if (event.toolName !== "bash" || !event.input || typeof event.input !== "object") return;
  const input = event.input as { timeout?: unknown };
  if (input.timeout === undefined) input.timeout = BASH_DEFAULT_TIMEOUT_S;
}

/** Pi's bash, with the default stated in its description and parameter. */
export function phiBashTool(cwd: string) {
  const t = createBashToolDefinition(cwd);
  const timeout = Type.Optional(Type.Number({ description: `Timeout in seconds (default ${BASH_DEFAULT_TIMEOUT_S})` }));
  return {
    ...t,
    description: `${t.description} Default timeout ${BASH_DEFAULT_TIMEOUT_S} s; set a higher one for longer work.`,
    parameters: Type.Object({ ...(t.parameters as any).properties, timeout }),
  } as typeof t;
}

/**
 * A recursive grep opens every file it walks, and opening a FIFO blocks until a writer appears: `grep -r ~/.phi`
 * hung 22 h on one (brook 11-04). `-D skip` makes grep skip FIFOs, sockets and devices; add it to recursive greps
 * that do not choose a -D/--devices themselves. Pipes into grep (no -r) are untouched.
 */
const recursiveGrep = /(^|[\s;&|(`])(grep|egrep|fgrep)((?:\s+-[A-Za-z]+|\s+--[a-z-]+(?:=\S+)?)*?\s+(?:-[A-Za-z]*[rR][A-Za-z]*|--recursive|--dereference-recursive)\b)/g;
export function skipDevicesInGrep(command: string): string {
  return command.replace(recursiveGrep, (all, pre, cmd, flags, offset: number, whole: string) => {
    const rest = whole.slice(offset + all.length).split(/[;&|\n]/)[0];
    if (/\bgit\s*$/.test(whole.slice(0, offset + pre.length))) return all; // git grep has no -D
    return /(?:^|\s)(?:-D\s*\S|--devices)/.test(flags + rest) ? all : `${pre}${cmd} -D skip${flags}`;
  });
}
export function applyGrepDeviceSkip(event: { toolName: string; input: unknown }) {
  if (event.toolName !== "bash" || !event.input || typeof event.input !== "object") return;
  const input = event.input as { command?: unknown };
  if (typeof input.command === "string") input.command = skipDevicesInGrep(input.command);
}

/**
 * brook 12-05: a 4u worker ran `find / -name development.jsonl.gz` and held the Mac at load 13 for 10+ min. find, fd,
 * rg and du rooted at / or ~ (or $HOME, the Data volume) with no depth limit are blocked; quoted text (ssh/mk run
 * remote commands, patterns) is not looked at.
 */
export const WIDE_SEARCH_REASON = "Blocked: this walks the whole disk (find/fd/rg/du at / or ~ without a depth limit). Use a scoped path (~/workspace/<project>, /tmp/<dir>), add -maxdepth N, or use mdfind -name <file> (Spotlight index) instead.";
const ROOTS = new Set(["/", "~", "~/", "$HOME", "$HOME/", "${HOME}", "/Users", "/System/Volumes/Data"]);
const DEPTH = /^(-maxdepth|-d|--max-depth|--maxdepth)$|^(-d\d+|--max-depth=\d+)$/;
export function wideSearch(command: string): boolean {
  const bare = command.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, " Q ");
  for (const seg of bare.split(/&&|\|\||[;&|\n(`]/)) {
    const w = seg.trim().split(/\s+/).filter(Boolean);
    while (w[0] && /^(sudo|nice|time|command|-n|\d+|timeout)$/.test(w[0])) w.shift();
    if (!["find", "fd", "rg", "du"].includes(w[0] ?? "")) continue;
    const args = w.slice(1);
    if (args.some(a => DEPTH.test(a))) continue;
    if (args.some(a => ROOTS.has(a))) return true;
  }
  return false;
}
export function blockWideSearch(event: { toolName: string; input: unknown }): { block: true; reason: string } | undefined {
  const c = event.toolName === "bash" && event.input && typeof event.input === "object" ? (event.input as { command?: unknown }).command : undefined;
  return typeof c === "string" && wideSearch(c) ? { block: true, reason: WIDE_SEARCH_REASON } : undefined;
}
