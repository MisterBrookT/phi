/**
 * Renderers Pi uses on the Mac, kept so other devices can show the same text (brook 12-03: "tool calls on the phone/iPad
 * follow Pi's official tool block, no per-tool ad-hoc views"). Pi does not expose a tool's resolved renderers or a
 * message type's renderer to extensions, so they are recorded here as they pass by:
 *  - tools: a `registerToolRenderer` resolver sees each tool's resolved chain (`next`) when Pi draws it;
 *  - messages: Phi plugins register message renderers through `registerMessageRenderer` below, which hands the renderer
 *    to Pi and records it in one step. A type with no recorded renderer is drawn with Pi's default (brook 12-04).
 * One Map on globalThis, so every extension loader instance sees the same one.
 */
import type { CustomMessageComponent, ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { nativeLine } from "./native-text.ts";

const KEY = Symbol.for("phi:shown-renderers");
type Store = { tools: Map<string, () => any>; messages: Map<string, (m: any, o: any, theme: any) => any>; box?: typeof CustomMessageComponent };
const store = (): Store => ((globalThis as any)[KEY] ??= { tools: new Map(), messages: new Map() });
const THEME = Symbol.for("@earendil-works/pi-coding-agent:theme");
const theme = () => (globalThis as any)[THEME];

/** Pi's own message box, handed over by a session (remote/index.ts). phi's server reads this file too and draws nothing:
 *  importing the class here loaded all of Pi into it, about 50 MB. */
export const recordMessageBox = (box: typeof CustomMessageComponent) => { store().box = box; };
/** The resolver to register: records `next` per tool name and changes nothing. */
export const recordToolRenderers = (name: string, next: () => any) => { store().tools.set(name, next); return next(); };
/** The one way a Phi plugin registers a message renderer: Pi gets it for the Mac, and the phone draws the same thing. */
export const registerMessageRenderer = (pi: Pick<ExtensionAPI, "registerMessageRenderer">, customType: string, render: (m: any, o: any, theme: any) => any) => {
  store().messages.set(customType, render);
  pi.registerMessageRenderer?.(customType, render as never);
};

const WIDTH = 400;
/** A component's lines as plain text: styling and the padding Pi adds to the terminal width removed, blank edges trimmed. */
function plain(component: any, width = WIDTH): string | undefined {
  if (!component || typeof component.render !== "function") return undefined;
  // Pi's key hint is empty outside its TUI (no keybindings loaded): "(N more lines,  to expand)" reads "ctrl+o to expand".
  const lines = (component.render(width) as string[]).map(l => { const t = stripTerminalSequences(l).trimEnd().replace(/(\(|,) +to (expand|collapse)\)/, (_m, p: string, w: string) => `${p === "(" ? "(" : ", "}ctrl+o to ${w})`); return /ctrl\+o to/.test(t) ? t : nativeLine(t); });
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  const indent = Math.min(...lines.filter(l => l.trim()).map(l => l.length - l.trimStart().length));
  return lines.map(l => l.slice(indent)).join("\n");
}
const safe = <T>(f: () => T): T | undefined => { try { return f(); } catch { return undefined; } };

export interface ShownTool { call?: string; preview?: string; full?: string }
// brook 12-03 (Mac slow, typing stuck): every phone snapshot re-rendered every tool call in the session, collapsed and
// expanded, through nativeLine: 4u sat at 85-90% CPU. A finished message never changes, so its rendering is kept per
// message object (the session's own entries; dropped with them): each call renders once, not once per snapshot.
const toolCache = new WeakMap<object, Map<string, ShownTool>>();
const messageCache = new WeakMap<object, { preview?: string; full?: string } | undefined>();
const keyOf = (v: unknown) => (v && typeof v === "object" ? v : undefined);
/** A tool call as Pi draws it on the Mac: its call line, and its result collapsed and expanded (Ctrl+O). */
export function shownTool(name: string, id: string, args: unknown, result?: { content: unknown; details?: unknown; isError?: boolean }, cwd = ""): ShownTool {
  const key = keyOf(result ? result.content : args), slot = `${name}\0${id}\0${result ? 1 : 0}`;
  const hit = key && toolCache.get(key)?.get(slot);
  if (hit) return hit;
  const shown = renderTool(name, id, args, result, cwd);
  if (key && theme()) { let m = toolCache.get(key); if (!m) toolCache.set(key, m = new Map()); m.set(slot, shown); }
  return shown;
}
function renderTool(name: string, id: string, args: unknown, result: { content: unknown; details?: unknown; isError?: boolean } | undefined, cwd: string): ShownTool {
  const th = theme(), r = th && safe(() => store().tools.get(name)?.());
  if (!r) return {};
  const ctx = (expanded: boolean) => ({ args, toolCallId: id, invalidate() {}, lastComponent: undefined, state: {}, cwd, executionStarted: true, argsComplete: true,
    isPartial: !result, expanded, showImages: false, isError: !!result?.isError, outputPad: 0, keyText: () => "ctrl+o", keyHint: (_k: string, d: string) => `ctrl+o ${d}` });
  const call = r.renderCall && safe(() => plain(r.renderCall(args, th, ctx(false))));
  if (!result || !r.renderResult) return { call };
  const res = (expanded: boolean) => safe(() => plain(r.renderResult({ content: result.content, details: result.details, isError: result.isError }, { expanded, isPartial: false }, th, ctx(expanded))));
  return { call, preview: res(false), full: res(true) };
}

/** A custom message as Pi draws it on the Mac, collapsed and expanded: Pi's own CustomMessageComponent with the type's
 *  renderer, or Pi's default box ("[type]" then the content) when the type has none. Undefined only before a theme exists. */
export function shownMessage(message: any): { preview?: string; full: string } | undefined {
  const key = keyOf(message);
  if (key && messageCache.has(key)) return messageCache.get(key) as { preview?: string; full: string } | undefined;
  const shown = renderMessage(message);
  if (key && shown) messageCache.set(key, shown);
  return shown;
}
function renderMessage(message: any): { preview?: string; full: string } | undefined {
  const Box = store().box;
  if (!theme() || !Box) return undefined;
  const at = (expanded: boolean) => safe(() => { const c = new Box(message, store().messages.get(message?.customType) as never, undefined, 0); c.setExpanded(expanded); return plain(c); });
  const full = at(true);
  return full === undefined ? undefined : { preview: at(false), full };
}
