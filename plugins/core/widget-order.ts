/**
 * The one fixed order for everything above the input (brook 11-08, 11-09), top to bottom:
 *   messages, status row (waiting, jobs; where Pi's Thinking/Working loader sits), todo list, plugin strips, subagent lines, input, footer.
 * brook 11-09 (screenshot): the idle wait row sat under the 4u strip; it belongs right under the chat, above todo.
 * The subagent lines always sit directly above the input (brook 11-09).
 * A plugin adds its own row with registerWidgetSlot (brook 12-10, repo split: the base names no personal plugin); 4u puts
 * its strip after the todo list.
 * Pi keeps widgets in insertion order and every setWidget re-inserts its key at the end, so the order would follow
 * whichever widget updated last. Setting one of these keys re-sets every shown key after it, restoring the fixed order.
 */
/** A widget slot: its Pi widget key and the screen-state row kind it is (core/screen-state.ts). */
export interface WidgetSlot { key: string; kind: string }
const BASE: WidgetSlot[] = [{ key: "phi-status", kind: "status" }, { key: "phi-todo", kind: "todo" }, { key: "subagent-async", kind: "subagents" }];
// On globalThis: each plugin may load its own copy of this module, and they share one order.
const slots = (): WidgetSlot[] => ((globalThis as any).__phiWidgetSlots ??= BASE.map(s => ({ ...s })));
/** The keys in order, now (plugins may have added theirs). */
export const widgetOrder = (): string[] => slots().map(s => s.key);
/** The screen row kinds in the same order. */
export const slotKinds = (): string[] => slots().map(s => s.kind);
/** A plugin's own row, placed right after `after` (a key); registering again is a no-op. */
export function registerWidgetSlot(slot: WidgetSlot, after: string): void {
	const s = slots();
	if (s.some(x => x.key === slot.key)) return;
	const i = s.findIndex(x => x.key === after);
	s.splice(i < 0 ? s.length - 1 : i + 1, 0, slot);
}

type WidgetUi = { setWidget?: (key: string, content: any, options?: any) => void };
// Per ui (Pi gives every extension of a session the same one), on globalThis because each plugin may load its own copy.
const shownByUi: WeakMap<object, Map<string, unknown>> = ((globalThis as any).__phiWidgetOrder ??= new WeakMap());

export const isOrderedWidget = (key: string): boolean => widgetOrder().includes(key);

export function setOrderedWidget(ui: WidgetUi, key: string, content: unknown): void {
	let shown = shownByUi.get(ui);
	if (!shown) shownByUi.set(ui, shown = new Map());
	ui.setWidget?.(key, content);
	if (content === undefined) { shown.delete(key); return; }
	shown.set(key, content);
	const order = widgetOrder();
	for (const after of order.slice(order.indexOf(key) + 1)) if (shown.has(after)) ui.setWidget?.(after, shown.get(after));
}
