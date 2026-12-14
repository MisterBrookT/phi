/** Shared-bus events so Phi Remote can show and answer a pending question from the phone. */
export const QUESTION_OPEN = "phi:question:open";
/** { id, answer? }: answer is what brook chose; none when he cancelled. */
export const QUESTION_CLOSE = "phi:question:close";
export const QUESTION_ANSWER = "phi:question:answer";
/**
 * brook 11-17: "it rendered. But just after some action like quit and reopen or reconnects. It's gone." The open
 * pickers live here, once per Pi process (globalThis survives an extension /reload, which drops bus listeners and the
 * remote plugin's own state while the picker stays on screen). The remote plugin reads it on every snapshot, so the
 * phone card is there for as long as the picker is; answer/cancel reach the picker directly, not through the bus.
 */
export interface OpenQuestion {
	id: string; session?: string; question: string; context?: string;
	options: { label: string; description?: string }[];
	questions?: { header: string; question: string; context?: string; options: { label: string; description?: string }[] }[];
	answer: (text: string) => void; cancel: () => void;
}
const openRegistry: Map<string, OpenQuestion> = ((globalThis as any).__phiOpenQuestions ??= new Map());
/** Register an open picker; returns the remove. */
export function trackQuestion(q: OpenQuestion): () => void { openRegistry.set(q.id, q); return () => { if (openRegistry.get(q.id) === q) openRegistry.delete(q.id); }; }
/** Open pickers of this session (all when session is empty), oldest first. */
export function openQuestions(session?: string): OpenQuestion[] { return [...openRegistry.values()].filter(q => !session || !q.session || q.session === session); }
/** Like Esc on each open picker of this session (phone Stop). Returns how many were cancelled. */
export function cancelQuestions(session?: string): number { const qs = openQuestions(session); for (const q of qs) { try { q.cancel(); } catch {} } return qs.length; }

/**
 * brook 11-17: "one owner per fact, every screen shows it." A plugin (4u) shows a pointer to another session's open question, never
 * a copy: one line per asking session, read from the hub's session list (`asks` is that session's pending question), so
 * it goes away by itself once answered or cancelled anywhere.
 */
export function askPointers(sessions: { id: string; name?: string; asks?: unknown }[], self: string): string[] {
	return sessions.filter(s => s.id !== self && typeof s.asks === "string").map(s => `${s.name || s.id} asks: ${s.asks}`);
}
