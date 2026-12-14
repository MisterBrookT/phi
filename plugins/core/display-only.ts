/**
 * brook 11-10: custom message types only brook sees. They stay on screen (Mac, iPad, iPhone, styled "only you")
 * and are dropped from every model request. Add a type here only if it truly never reaches the model.
 * @public */
export const DISPLAY_ONLY: readonly string[] = ["phi-health", "phi-time"];
export const displayOnly = (customType: unknown) => typeof customType === "string" && DISPLAY_ONLY.includes(customType);
/** Context-hook body: messages without display-only ones, or undefined when nothing changed. */
export function dropDisplayOnly(messages: readonly any[]) {
  const kept = messages.filter((m) => !displayOnly(m?.customType));
  return kept.length === messages.length ? undefined : { messages: kept };
}
export const ONLY_YOU = "only you";
