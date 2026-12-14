import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const DISCOVERY_STATE = "phi:discovered-tools";

/** Pi gives each extension its own API wrapper; share state through its bus. */
export function discoveredTools(pi: ExtensionAPI): Set<string> {
  const state: { tools?: Set<string> } = {};
  pi.events.emit(DISCOVERY_STATE, state);
  return state.tools ?? new Set();
}

// brook 05-13: web search and fetching are direct (on by default) everywhere, subagents too.
export const EVERYDAY_WEB = ["web_search", "fetch_content"];
/**
 * Phi specialists: registered with `deferred` exposure so Pi's native
 * tool_search can load them. MCP server tools belong to Pi's built-in MCP,
 * whose exposure setting decides how they are reached.
 */
const SPECIALISTS = [
  "computer",
  "lsp_diagnostics",
  "lsp_fix",
  "subagent_supervisor",
  "source_check",
  "video_content",
  // brook 11-15: found through tool_search, not in the default list.
  "generate_image",
  "history_search",
  "history_read",
];
export const isDiscoverable = (name: string): boolean => SPECIALISTS.includes(name);

type Tool = Parameters<ExtensionAPI["registerTool"]>[0];
/** Registration-time exposure; activation and explicit off choices stay with capabilities/tool. */
export const withSpecialistExposure = (tool: Tool): Tool =>
  isDiscoverable(tool.name) ? { ...tool, exposure: "deferred", namespace: tool.namespace ?? SPECIALIST_NAMESPACE } : tool;
/** tool_search lists searchable sources by namespace; unnamespaced tools would go unmentioned. */
export const SPECIALIST_NAMESPACE = { name: "phi", description: "Phi specialists: desktop/browser automation, LSP diagnostics and fixes, subagent supervisor communication, image generation, and search over past conversation (history_search, history_read)" };
