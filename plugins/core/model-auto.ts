import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { emitBoth } from "./both-names.ts";
export const AUTO_KEY = "phi-auto/auto";
/** Auto under either provider name: pi-x renames phi-auto to pi-auto (2026-12-25), and phi and pi-x update apart. */
export const isAuto = (m: { provider?: string; id?: string } | undefined): boolean => m?.id === "auto" && (m.provider === "phi-auto" || m.provider === "pi-auto");
export function effectiveAutoModel(pi: ExtensionAPI, ctx: ExtensionContext) {
 const q: { model?: typeof ctx.model } = {};
 emitBoth(pi.events, "phi:auto-model:query", q);
 return q.model ?? ctx.model;
}
/** The one model label (brook 11-04): "Auto: GPT-6.1 Sol, low" when Auto is selected, else "<model> low". Mac footer and phone both use it. */
export function modelLabel(selected: { provider: string; id: string; name?: string } | undefined, effective: { id: string; name?: string } | undefined, thinking?: string): string {
 if (!selected) return "no-model";
 const t = thinking && thinking !== "off" ? thinking : "";
 if (isAuto(selected)) {
  const real = effective && !isAuto(effective) ? effective.name || effective.id : "";
  return ["Auto" + (real ? `: ${real}` : ""), t].filter(Boolean).join(", ");
 }
 return [selected.id, t].filter(Boolean).join(" ");
}
