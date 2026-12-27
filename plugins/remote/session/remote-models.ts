import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { AUTO_KEY, isAuto } from "../../core/model-auto.ts";

export const modelKey = (model: { provider: string; id: string }) => `${model.provider}/${model.id}`;

export function modelCatalog(ctx: Pick<ExtensionContext, "modelRegistry" | "scopedModels">, autoName: string) {
  const item = (m: { id: string; provider: string; name?: string }) => ({ id: modelKey(m), name: isAuto(m) ? autoName : m.name || m.id });
  const available = ctx.modelRegistry.getAvailable(), auto = available.find(isAuto);
  return {
    // missing: no Auto provider is registered in this Pi, so a new chat must not ask for it (`pi --model` would end at once).
    models: [auto ? { id: modelKey(auto), name: autoName } : { id: AUTO_KEY, name: autoName, missing: true }, ...available.filter(m => !isAuto(m)).map(item)],
    scopedModels: ctx.scopedModels.map(({ model }) => item(model)),
  };
}

export const REMOTE_HEARTBEAT_MS = 8_000;
/** The hub gets the whole snapshot this long after the last one, changed or not: with the heartbeat's step, within a minute. */
export const REMOTE_FULL_MS = 60_000 - REMOTE_HEARTBEAT_MS;

// Pi doesn't expose AgentSession.cycleModel to extensions. Follow its scope, auth filter and wraparound.
function nextModel(ctx: ExtensionContext, direction: "forward" | "backward") {
  const available = ctx.modelRegistry.getAvailable();
  const keys = new Set(available.map(modelKey));
  const list = ctx.scopedModels.length
    ? ctx.scopedModels.filter(entry => keys.has(modelKey(entry.model)))
    : available.map(model => ({ model, thinkingLevel: undefined }));
  const current = ctx.model && modelKey(ctx.model);
  const index = list.findIndex(entry => modelKey(entry.model) === current);
  if (!list.length || (index >= 0 && list.length === 1)) return;
  if (index < 0) return direction === "forward" ? list[0] : list.at(-1);
  return list[(index + (direction === "forward" ? 1 : -1) + list.length) % list.length];
}

export async function cycleScopedModel(pi: ExtensionAPI, ctx: ExtensionContext, direction: "forward" | "backward") {
  const next = nextModel(ctx, direction);
  if (!next || !await pi.setModel(next.model)) return false;
  if (next.thinkingLevel) pi.setThinkingLevel(next.thinkingLevel);
  return true;
}
