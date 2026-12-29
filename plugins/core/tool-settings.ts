import { kvGet, kvSet } from "./phidb.ts";
import { defaultToolMode, toolChoice } from "./tool-panel.ts";
import { isDiscoverable } from "./tool-discovery.ts";
import type { Overrides } from "./tool-overrides.ts";

export interface ToolSettings {
  read(): Overrides;
  /** undefined restores the default by removing the explicit choice. */
  update(changes: Record<string, boolean | "auto" | undefined>): Overrides;
}

/** Shared across sessions. Old conversation entries deliberately have no authority.
 * brook 11-20: set from the tool panel (code-written), so phi.db kv "tools" (was ~/.pi/agent/phi-tools.json). `home` = the Phi home. */
export function toolSettings(home?: string): ToolSettings {
  const read = (): Overrides => {
    let parsed = kvGet<any>("tools", undefined, home);
    if (parsed === undefined) return {};
    // Leave shared storage unchanged until an explicit update, including for the old wrapper.
    if (parsed?.version === 1 && parsed.overrides) parsed = parsed.overrides;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || Object.values(parsed).some(v => typeof v !== "boolean" && v !== "auto")) {
      throw new Error(`Invalid tool settings in phi.db kv "tools". Fix them before changing tools.`);
    }
    return parsed;
  };
  return {
    read,
    update(changes) {
      if (Object.values(changes).some(v => v !== undefined && typeof v !== "boolean" && v !== "auto")) throw new Error("Tool choices must be booleans or auto");
      const merged = { ...read() };
      for (const [name, value] of Object.entries(changes)) {
        if (value === undefined) delete merged[name]; else merged[name] = value;
      }
      kvSet("tools", merged, home);
      return merged;
    },
  };
}

/** Apply explicit choices and opt-in defaults to the current runtime set. */
export function selectedTools(known: Iterable<string>, current: Iterable<string>, overrides: Overrides, discovered: Iterable<string> = []): string[] {
  const available = new Set(known);
  const loaded = new Set(discovered);
  const active = new Set([...current, ...[...loaded].filter(name => available.has(name))]);
  for (const name of active) {
    const choice = toolChoice(name, overrides);
    if (choice === false || (choice !== true && !loaded.has(name) && ((choice === "auto" && isDiscoverable(name)) || defaultToolMode(name) !== "on"))) active.delete(name);
  }
  for (const [name, on] of Object.entries(overrides)) if (on === true && available.has(name)) active.add(name);
  // The system text lists the tools in this order. Specialists come in the order they were loaded, which another start of the
  // same chat (a side chat, a reload) does not repeat; one fixed order keeps the model's cache.
  return [...[...active].filter(name => !isDiscoverable(name)), ...[...active].filter(isDiscoverable).sort()];
}
