/**
 * Which tools a session starts with, and which stay off until asked for.
 *
 * Active schemas occupy model context. Phi specialists are registered with
 * `deferred` exposure, so Pi's native tool_search loads them for this session
 * or /tool explicitly enables them; loads last for the session, including
 * reloads. Loading never writes preferences or overrides a saved off choice:
 * an off tool is dropped from the active set and its calls are blocked, also
 * when a codemode script issues them.
 *
 * Explicit choices live in shared agent settings. Every session rereads them
 * before a turn; navigating a branch never rewinds them.
 */

import type { ExtensionAPI, ExtensionContext, SessionEntry } from "@earendil-works/pi-coding-agent";
import { selectedTools, toolSettings, type ToolSettings } from "./tool-settings.ts";
import { readConfig } from "./config.ts";
import { CAPABILITIES, defaultToolMode, isMcpServerTool, toolChoice } from "./tool-panel.ts";
import { DISCOVERY_STATE, isDiscoverable } from "./tool-discovery.ts";
import { quietly } from "./stale.ts";
import { applyBashDefaultTimeout, applyGrepDeviceSkip, blockWideSearch, phiBashTool } from "./bash-timeout.ts";

const TOOL_SEARCH = "tool_search";

/** Tools phi enables for a new session, beyond Pi's own defaults. */
const defaultPhiTools = [
  "update_plan",
  "question",
  TOOL_SEARCH,
  ...CAPABILITIES.filter((capability) => capability.defaultOn).flatMap((capability) => capability.primary).filter(name => defaultToolMode(name) === "on"),
];

const loadedBy = (details: unknown): string[] => {
  const loaded = (details as { loaded?: unknown } | undefined)?.loaded;
  return Array.isArray(loaded) ? loaded.filter((name): name is string => typeof name === "string") : [];
};

/** The tools a chat still declares to the model, from its system messages. */
const declaredTools = (entries: readonly SessionEntry[]): string[] => {
  const declared = new Set<string>();
  for (const m of entries.flatMap(e => e?.type === "message" && e.message?.role === "system" ? [e.message] : [])) {
    for (const tool of m.toolsRemoved ?? []) declared.delete(tool.name);
    for (const tool of m.toolsAdded ?? []) declared.add(tool.name);
  }
  return [...declared];
};

/** Longest wait for MCP servers before the first turn; a server that is down must not hold it up. */
const MCP_WAIT_MS = 3000;

export default function (pi: ExtensionAPI, settings: ToolSettings = toolSettings()) {
  readConfig(); // brook 12-06: an unreadable or bad ~/.phi/config.json refuses to start, naming the problem (Pi shows the load error)
  const loaded = new Set<string>();
  pi.registerTool(phiBashTool(process.cwd()));
  pi.events.on(DISCOVERY_STATE, (data: unknown) => {
    if (data && typeof data === "object") (data as { tools?: Set<string> }).tools = loaded;
  });
  const apply = (seed = false) => {
    const known = pi.getAllTools().map(tool => tool.name);
    const current = new Set(pi.getActiveTools());
    if (seed) for (const name of defaultPhiTools) if (known.includes(name)) current.add(name);
    const overrides = settings.read();
    for (const name of loaded) if (overrides[name] === false) loaded.delete(name);
    const selected = selectedTools(known, current, overrides, loaded);
    pi.setActiveTools(selected.filter(name => process.platform === "win32" || name !== "powershell"));
  };
  // A reload of the same session must keep what tool_search already loaded in this session,
  // so the tool results on the current branch are the record, not module memory. A side chat's file has no results from
  // before a compaction; there the declared tools in its system messages are the record.
  const restore = (ctx: any) => {
    loaded.clear();
    let entries: any[] = [];
    try { entries = ctx?.sessionManager?.getBranch?.() ?? []; } catch { return; }
    for (const entry of entries) {
      const m = entry?.type === "message" ? entry.message : undefined;
      if (m?.role === "toolResult" && m.toolName === TOOL_SEARCH) for (const name of loadedBy(m.details)) loaded.add(name);
    }
    for (const name of declaredTools(entries)) if (isDiscoverable(name)) loaded.add(name);
  };
  // Restored before the first apply: switching a loaded tool off, even for a moment, makes Pi forget the MCP tools it waits for.
  pi.on("session_start", (_event, ctx) => { restore(ctx); apply(true); });
  pi.on("session_tree", () => apply());
  // The system text lists the tools in the order they were first switched on, and Pi keeps that order. It differs between a chat
  // and its side chat, or the same chat after a restart, and then the model reads the whole chat again without its cache. So
  // the order is always by name. Off and on again is the only way to change it; the model sees only the result.
  const ready = () => {
    apply();
    const active = pi.getActiveTools(), sorted = [...active].sort();
    if (active.every((name, i) => name === sorted[i])) return;
    pi.setActiveTools([]);
    pi.setActiveTools(sorted);
  };
  // After a reload a turn can start before the MCP servers are connected. Pi then drops their loaded tools and adds them back a
  // turn later, and each change makes the model read the whole chat again without its cache. Pi itself only waits for servers
  // whose tools are always declared.
  let waited = false;
  const mcpMissing = (ctx: ExtensionContext): (() => boolean) => {
    const overrides = settings.read();
    const wanted = declaredTools(ctx.sessionManager.getBranch()).filter(name => isMcpServerTool(name) && toolChoice(name, overrides) !== false);
    return () => { const known = new Set(pi.getAllTools().map(tool => tool.name)); return wanted.some(name => !known.has(name)); };
  };
  pi.on("before_agent_start", (_event, ctx) => {
    const missing = waited ? () => false : mcpMissing(ctx);
    waited = true;
    if (!missing()) return ready();
    return (async () => {
      for (const end = Date.now() + MCP_WAIT_MS; missing() && Date.now() < end;) await new Promise<void>(done => setTimeout(quietly(done), 25));
      ready();
    })();
  });

  // Deferred tools stay callable from codemode whether active or not; an explicit off must hold there too.
  pi.on("tool_call", (event) => {
    applyBashDefaultTimeout(event);
    applyGrepDeviceSkip(event);
    const wide = blockWideSearch(event);
    if (wide) return wide;
    if (toolChoice(event.toolName, settings.read()) !== false) return;
    return { block: true, reason: `${event.toolName} is disabled by the user. Only the user may enable it through /tool.` };
  });
  pi.on("tool_result", (event) => {
    if (event.toolName !== TOOL_SEARCH || event.isError) return;
    const overrides = settings.read();
    const found = loadedBy(event.details);
    const blocked = found.filter(name => toolChoice(name, overrides) === false);
    for (const name of found) if (!blocked.includes(name)) loaded.add(name);
    apply();
    if (!blocked.length) return;
    return {
      content: [...event.content, { type: "text", text: `Disabled by user: ${blocked.join(", ")}. Only the user may enable them through /tool.` }],
      details: { ...(event.details as object), loaded: found.filter(name => !blocked.includes(name)), blocked },
    };
  });

  // A call to a tool that exists but is hidden (deferred) fails in Pi as "Tool X not found".
  // Say it is hidden, load it (unless the user turned it off), so the agent's retry works.
  pi.on("message_end", (event) => {
    const m = event.message as any;
    if (m?.role !== "toolResult" || !m.isError) return;
    const text = (m.content ?? []).map((c: any) => c?.text ?? "").join("");
    if (text !== `Tool ${m.toolName} not found`) return;
    if (!pi.getAllTools().some(tool => tool.name === m.toolName)) return;
    const off = toolChoice(m.toolName, settings.read()) === false;
    if (!off) { loaded.add(m.toolName); apply(); }
    const note = off
      ? `${m.toolName} exists but is hidden and disabled by the user. Only the user may enable it through /tool.`
      : `${m.toolName} exists but was hidden (deferred). Phi loaded it now: call it again. Next time load hidden tools with tool_search first.`;
    return { message: { ...m, content: [{ type: "text", text: note }] } };
  });
}
