// Which phone messages this session has taken, by the id the phone gave them (cid). Two lifetimes, because a message that
// was taken can still wait in Pi's memory (a steer) before it is in the chat:
// - a reload keeps the process, and Pi's queue with it: every taken id is kept (globalThis survives, module state does not);
// - a restart loses that queue: only an id whose message reached the chat file is still taken, so the rest can be sent again.
// The id is written just before Pi writes the message, with the message's timestamp; alone, without its message, it does not count.
import { sessionEntries } from "../../core/session-cache.ts";

const ENTRY = "phi-remote-taken", TAKEN = 200, SETTLED = 60;
interface Taken { ids: string[]; settled: Map<string, number | "">; waiting: { cid: string; text: string }[] }
type Session = Parameters<typeof sessionEntries>[0] & { sessionManager: { getSessionId(): string } };
type Save = (customType: string, data: { cid: string; at: number | "" }) => void;

const sessions: Map<string, Taken> = ((globalThis as { __phiRemoteTaken?: Map<string, Taken> }).__phiRemoteTaken ??= new Map());

function fromChat(ctx: Session): Taken {
  const taken: Taken = { ids: [], settled: new Map(), waiting: [] };
  const entries = sessionEntries(ctx), saved = new Set<unknown>();
  for (const e of entries) if (e.type === "message" && e.message?.role === "user") saved.add(e.message.timestamp);
  for (const e of entries) if (e.type === "custom" && e.customType === ENTRY && typeof e.data?.cid === "string" && (e.data.at === "" || saved.has(e.data.at))) settle(taken, e.data.cid, e.data.at);
  return taken;
}
function add(taken: Taken, cid: string): void { taken.ids.push(cid); if (taken.ids.length > TAKEN) taken.ids.shift(); }
function settle(taken: Taken, cid: string, at: number | ""): void {
  if (!taken.ids.includes(cid)) add(taken, cid);
  taken.settled.delete(cid); taken.settled.set(cid, at);
  while (taken.settled.size > SETTLED) taken.settled.delete(taken.settled.keys().next().value!);
}

export function takenIds(ctx: Session, save: Save) {
  const id = ctx.sessionManager.getSessionId();
  const taken = sessions.get(id) ?? fromChat(ctx);
  sessions.set(id, taken);
  const done = (cid: string, at: number | "") => { settle(taken, cid, at); save(ENTRY, { cid, at }); };
  return {
    /** False when this message was taken before: a retry, or handed out again after a lost answer. */
    take: (cid: string): boolean => { if (taken.ids.includes(cid)) return false; add(taken, cid); return true; },
    /** A chat message: it settles when Pi writes it. */
    wait: (cid: string, text: string) => { taken.waiting.push({ cid, text }); },
    /** Anything that makes no chat message of its own (a command, an answer) settles at once. */
    settle: (cid: string) => { const i = taken.waiting.findIndex(w => w.cid === cid); if (i >= 0) taken.waiting.splice(i, 1); done(cid, ""); },
    /** Pi is about to write this user message. True when it was one of the phone's. */
    wrote: (text: string, at: number | ""): boolean => {
      const i = taken.waiting.findIndex(w => w.text === text || text.includes(w.text));
      if (i < 0) return false;
      done(taken.waiting.splice(i, 1)[0].cid, at); return true;
    },
    /** Every id still remembered: what a poll reports. The page needs only the newest (snapshot). */
    all: (): readonly string[] => taken.ids,
    snapshot: () => ({ delivered: Object.fromEntries(taken.settled), got: taken.ids.slice(-60) }),
  };
}
