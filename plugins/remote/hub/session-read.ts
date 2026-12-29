// What a phone reads of a session: GET /api/sessions/<id>, one cursor per session, messages by number.
import { lightMessage, type RemoteMessage } from "../session/remote-state.ts";

/** A fresh open shows the last 5 whole turns; earlier ones come as he scrolls up, whole turns of at least `olderStep` messages at a time. */
const relayTurns = 5, olderStep = 30;
/**
 * Only the last `turns` turns (0 = all): from the `turns`-th last user message on. Tool calls and results
 * are messages too, so counting messages would cut a single turn. `older` counts what was left out.
 */
export function tailSession<T extends { messages: unknown[] }>(session: T, turns: number): T & { older?: number } {
  if (!(turns > 0)) return session;
  let start = session.messages.length, seen = 0;
  while (start > 0 && seen < turns) if ((session.messages[--start] as { role?: string })?.role === "user") seen++;
  if (seen < turns) start = 0;
  if (start === 0) return session;
  return { ...session, messages: session.messages.slice(start), older: start };
}
/** For the phone's first view: a tool (or a block message) carries Pi's collapsed preview; long input and full output are
 *  left out and load when Ctrl+O (or a tap on iPhone) expands every block. */
const toolPreviewChars = 240;
const light = (messages: RemoteMessage[]) => messages.map(m => lightMessage(m, toolPreviewChars));

type Track = { cursor: number; resetAt: number; metaAt: number; first: number; meta: string; seen: RemoteMessage[]; at: number[] };
/** The phone cannot be brought up to date from its cursor. In a chat whose oldest messages left, that is also when all of it is newer: some between may have left. */
const startsOver = (t: Track, after: number) => !(after > 0) || after < t.resetAt || after > t.cursor || (t.first > 0 && t.at.every(c => c > after));
/** The whole turns that end just before message `before`: [start, end). */
function turnsBefore(messages: RemoteMessage[], before: number): [number, number] {
  const end = Math.max(0, Math.min(messages.length, before || 0));
  let start = Math.max(0, end - olderStep);
  while (start > 0 && messages[start].role !== "user") start--;
  return [start, end];
}
/** Where a fresh open begins: its last turns, or the message being read when that is earlier; all of them when it is older than what is held here. */
function openAt(messages: RemoteMessage[], reading: string | null): number {
  const tail = messages.length - tailSession({ messages }, relayTurns).messages.length, at = messages.findIndex(m => m.id === reading);
  return Math.min(reading ? Math.max(0, at) : tail, tail);
}

/** `look`: a session as phones see it. `moved`: tell them it has a new cursor. */
export function sessionReads(look: (id: string) => ({ messages: RemoteMessage[]; updatedAt?: unknown } & object) | undefined, moved: (id: string, cursor: number) => void) {
  // brook 11-25 (one-cursor protocol): every change to a session moves a hub-wide clock; the phone asks "after N".
  // The clock starts at wall time, so a cursor from an earlier hub is older than any session registered here (=> fresh open).
  let clock = Date.now();
  const tick = () => (clock = Math.max(clock + 1, Date.now()));
  const tracks = new Map<string, Track>();
  /** Record what a session looks like now; returns true when it moved (and nudges phones). */
  const advance = (id: string) => {
    const s = look(id);
    if (!s) return false;
    const { messages, updatedAt: _u, ...meta } = s;
    const metaJson = JSON.stringify(meta), old = tracks.get(id);
    // Pi sends its newest 200 messages: in a long chat the oldest leaves with each new one. A message keeps its number then (`first` = how many left).
    // An unchanged one is the same object (reuse, session/changes.ts): no second copy of the chat is kept to compare with.
    const slid = old?.seen.length && messages.length ? old.seen.findIndex(m => m.id === messages[0].id) : 0;
    if (!old || slid < 0) {
      const c = tick();
      tracks.set(id, { cursor: c, resetAt: c, metaAt: c, first: 0, meta: metaJson, seen: messages, at: messages.map(() => c) });
      if (old) moved(id, c);
      return true;
    }
    let c = 0;
    const now = () => (c ||= tick());
    const at = messages.map((m, i) => (old.seen[slid + i] === m ? old.at[slid + i] : now()));
    const shrunk = slid + messages.length < old.seen.length;
    if (shrunk || slid) now();
    const metaAt = metaJson === old.meta ? old.metaAt : now();
    if (!c) return false;
    tracks.set(id, { cursor: c, resetAt: shrunk ? c : old.resetAt, metaAt, first: old.first + slid, meta: metaJson, seen: messages, at });
    moved(id, c);
    return true;
  };
  /** The one read: what changed after cursor N. after=0 (or a cursor this hub cannot answer) is a fresh open of the last 5 turns,
   long tool text cut to Pi's preview; from=<message id> starts that open at a message the phone is reading; all=1 is every message, whole (scripts).
   before=N is the turns just before message N. Numbers count from the session's start here; `first` is the oldest one still held. */
  const since = (id: string, q: URLSearchParams) => {
    const t = tracks.get(id)!, { messages, updatedAt: _u, ...meta } = look(id)!, after = Number(q.get("after")) || 0;
    const numbered = (from: number, list: RemoteMessage[]) => list.map((m, i): [number, RemoteMessage] => [t.first + from + i, m]);
    const head = { cursor: t.cursor, first: t.first, n: t.first + messages.length };
    const again = startsOver(t, after);
    if (q.has("before")) {
      if (again) return { ...head, reset: true, changed: [] };
      const [start, end] = turnsBefore(messages, Number(q.get("before")) - t.first);
      return { ...head, changed: numbered(start, light(messages.slice(start, end))) };
    }
    if (q.get("all") === "1") return { ...head, reset: true, meta, changed: numbered(0, messages) };
    if (again) {
      const start = openAt(messages, q.get("from"));
      return { ...head, reset: true, meta, changed: numbered(start, light(messages.slice(start))) };
    }
    const changed = numbered(0, messages).filter((_, i) => t.at[i] > after).map(([i, m]) => [i, light([m])[0]]);
    return { ...head, ...(t.metaAt > after ? { meta } : {}), changed };
  };
  return { advance, since, drop: (id: string) => { tracks.delete(id); } };
}
