// brook 11-09: a forced reload stops the busy turn; the reloaded session resumes it instead of going idle.
/** Session ids whose turn a reload interrupted. Survives module reload. */
const pending: Set<string> = ((globalThis as any).__phiTurnResume ??= new Set());
export const markTurnResume = (sessionId: string) => { pending.add(sessionId); };
export const takeTurnResume = (sessionId: string): boolean => pending.delete(sessionId);
export const TURN_RESUME_TEXT = "[Phi reloaded mid-turn] Your previous turn was interrupted by a code reload. Background jobs and subagents are still running and tracked. Continue the task where you left off.";
