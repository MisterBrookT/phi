import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
export const AUTO_KEY = "phi-auto/auto";
export function effectiveAutoModel(pi: ExtensionAPI, ctx: ExtensionContext) {
 const q: { model?: typeof ctx.model } = {};
 pi.events.emit("phi:auto-model:query", q);
 return q.model ?? ctx.model;
}
/** The one model label (brook 11-04): "Auto: GPT-6.1 Sol, low" when Auto is selected, else "<model> low". Mac footer and phone both use it. */
export function modelLabel(selected: { provider: string; id: string; name?: string } | undefined, effective: { id: string; name?: string } | undefined, thinking?: string): string {
 if (!selected) return "no-model";
 const t = thinking && thinking !== "off" ? thinking : "";
 if (`${selected.provider}/${selected.id}` === AUTO_KEY) {
  const real = effective && `${(effective as any).provider}/${effective.id}` !== AUTO_KEY ? effective.name || effective.id : "";
  return ["Auto" + (real ? `: ${real}` : ""), t].filter(Boolean).join(", ");
 }
 return [selected.id, t].filter(Boolean).join(" ");
}
