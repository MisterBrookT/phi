// The events phi shares with an add-on inside one Pi session (that package's docs/interface.md, "Session hooks") have two
// names for a while: `pix:x`, the add-on's, and `phi:x`, from before it had its own. The sender emits the SAME object under both,
// the add-on's first; a listener hears both and handles each object once. So any mix of old and new versions works, and
// nothing is answered twice. Every shared event is sent and heard through here. Tests: tests/core/both-names.test.mjs.
type Emits = { emit(name: string, data: unknown): void };
type Listens = { on(name: string, handler: (data: unknown) => void): () => void };

export const addonName = (name: string): string => name.replace(/^phi:/, "pix:");

export function emitBoth(events: Emits, name: string, data: object): void {
	events.emit(addonName(name), data);
	events.emit(name, data);
}
/** Returns the unsubscribe. What is no object cannot be told apart, so it is handled each time. */
export function onBoth(events: Listens, name: string, handler: (data: unknown) => void): () => void {
	const seen = new WeakSet<object>();
	const once = (data: unknown) => {
		if (typeof data === "object" && data !== null) { if (seen.has(data)) return; seen.add(data); }
		handler(data);
	};
	const off = [events.on(addonName(name), once), events.on(name, once)];
	return () => { for (const f of off) f?.(); };
}
