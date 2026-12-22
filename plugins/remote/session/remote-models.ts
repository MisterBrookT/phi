import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { AUTO_KEY } from "../../core/model-auto.ts";
import { sessionContextUsage } from "../../core/session-cache.ts";

export const modelKey = (model: { provider: string; id: string }) => `${model.provider}/${model.id}`;

export function modelCatalog(ctx: Pick<ExtensionContext, "modelRegistry" | "scopedModels">, autoName: string) {
  const item = (m: { id: string; provider: string; name?: string }) => ({ id: modelKey(m), name: modelKey(m) === AUTO_KEY ? autoName : m.name || m.id });
  return {
    models: [{ id: AUTO_KEY, name: autoName }, ...ctx.modelRegistry.getAvailable().filter(m => modelKey(m) !== AUTO_KEY).map(item)],
    scopedModels: ctx.scopedModels.map(({ model }) => item(model)),
  };
}

export const REMOTE_HEARTBEAT_MS = 8_000;
export function remoteContextUsage(ctx: Pick<ExtensionContext, "sessionManager" | "model" | "getContextUsage">, now = Date.now()) {
  // Pi computes usage against physical limits, which can change without changing the virtual model or leaf.
  return sessionContextUsage(ctx, ctx.model && modelKey(ctx.model) === AUTO_KEY ? { now, maxAge: REMOTE_HEARTBEAT_MS } : undefined);
}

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
