// brook 12-10 (outbox model, tests/remote/hub/flow-outbox-restart-model): a phone retry after a lost reply plus a hub restart
// was queued twice, because the hub kept its sent-message ids in memory only. They live in phi.db kv `remote-cids`:
// the last 200 per session, for the 50 most recent sessions. Without a phiHome (a test hub) they stay in memory only.
// brook 12-19 (v2 audit, "a message sometimes doesn't arrive and nothing says so"): the phone's messages the session has not
// taken yet live in kv `remote-queue` too, so a hub handoff or restart between "queued" and the session's next poll
// keeps them (relay.log 12-19: 132 "hub not reachable" lines at 04h, 77 at 06h, each a window where this was lost).
import { randomUUID } from "node:crypto";
import { kvGet, kvSet, logAdd } from "../../core/phidb.ts";
import { imageRef, maxImageBase64 } from "../session/remote-state.ts";
import type { Body } from "./hub-input.ts";
import type { RemotePrompt } from "./types/remote.ts";

const KEY = "remote-cids", PER_SESSION = 200, SESSIONS = 50;

const loadSentIds = (id: string, phiHome?: string): string[] => phiHome ? kvGet<Record<string, string[]>>(KEY, {}, phiHome)?.[id] ?? [] : [];

function saveSentIds(id: string, seen: string[], phiHome?: string): void {
	while (seen.length > PER_SESSION) seen.shift();
	if (!phiHome) return;
	try {
		const all = kvGet<Record<string, string[]>>(KEY, {}, phiHome) ?? {};
		delete all[id]; all[id] = seen;
		const keys = Object.keys(all);
		for (const k of keys.slice(0, Math.max(0, keys.length - SESSIONS))) delete all[k];
		kvSet(KEY, all, phiHome);
	} catch {}
}

const QUEUE = "remote-queue";
/** A queued message older than this is not delivered any more (the page has long shown it as not sent). */
const QUEUE_KEEP_MS = 30 * 60_000;
type Queued = { at: number; prompts: unknown[] };

/** The session's untaken phone messages saved by an earlier hub process (fresh ones only). */
function loadQueue<T>(id: string, phiHome?: string, now = Date.now()): T[] {
	if (!phiHome) return [];
	const q = kvGet<Record<string, Queued>>(QUEUE, {}, phiHome)?.[id];
	return q && now - q.at < QUEUE_KEEP_MS && Array.isArray(q.prompts) ? q.prompts as T[] : [];
}

function saveQueue(id: string, prompts: unknown[], phiHome?: string, now = Date.now()): void {
	if (!phiHome) return;
	try {
		const all = kvGet<Record<string, Queued>>(QUEUE, {}, phiHome) ?? {};
		if (!prompts.length && !(id in all)) return;
		if (prompts.length) all[id] = { at: now, prompts }; else delete all[id];
		for (const [k, v] of Object.entries(all)) if (now - v.at >= QUEUE_KEEP_MS) delete all[k];
		kvSet(QUEUE, all, phiHome);
	} catch {}
}

// ---- The phone's send queue: what the hub does between a phone POST and the session's poll (brook 12-19). ----

export const queuedCids = (prompts: readonly unknown[]): string[] => prompts.flatMap(p => p && typeof p === "object" && "cid" in p && typeof (p as RemotePrompt).cid === "string" && (p as RemotePrompt).cid ? [(p as RemotePrompt).cid!] : []);
const phoneOnly = <T>(prompts: readonly T[]): T[] => prompts.filter(p => queuedCids([p]).length > 0);
/** The phone's message checked: text, images (each a supported image, 9 at most, size-capped) and mode. */
function phoneMessage(input: Body): { error: string } | { text: string; images: RemotePrompt["images"]; mode?: "followUp" | "steer" } {
	const text = String(input.text ?? "").trim().slice(0, 100_000);
	const imagesIn = input.images ?? [];
	if (!Array.isArray(imagesIn) || imagesIn.length > 9 || (imagesIn as object[]).some(image => !imageRef({ type: "image", ...image }))) return { error: "invalid or oversized image" };
	// imageRef passed: each is an object with a supported mimeType and base64 data.
	const images = imagesIn as RemotePrompt["images"];
	if (images.reduce((sum, image) => sum + image.data.length, 0) > maxImageBase64) return { error: "invalid or oversized image" };
	if (!text && !images.length) return { error: "empty prompt" };
	const mode = input.mode === "followUp" ? "followUp" : input.mode === "steer" ? "steer" : undefined;
	return { text, images, ...(mode ? { mode } : {}) };
}
type Target<P> = { id: string; prompts: P[]; handed?: P[]; cids?: string[]; got?: string[] };
/** Messages per answer: fewer than the ids a Pi remembers (session/taken-ids.ts), so it can always confirm what it was handed. */
const PER_ANSWER = 50;
const cidOf = (p: unknown): string => queuedCids([p])[0] ?? "";

/** One hub's send queue. Untaken phone messages are saved (kv `remote-queue`) and held while their session is away. */
export function sendQueue<P>(phiHome?: string) {
	const held = new Map<string, { at: number; prompts: P[] }>();
	// "Was a message lost?" (tools 12-26): phi.db log `phone-message`, one line per step, never the text.
	const log = (session: string, step: "accepted" | "handed out" | "handed out again" | "confirmed", ids: string[]) => { if (phiHome) for (const id of ids) try { logAdd("phone-message", { id, session, step }, Date.now(), phiHome); } catch {} };
	/** Everything not confirmed yet, oldest first. */
	const open = (t: Target<P>): P[] => [...t.handed ?? [], ...t.prompts];
	const again = new Set<string>();
	/** Still here for the session, or its Pi says it took it. */
	const holds = (t: Target<P>, cid: string) => queuedCids(open(t)).includes(cid) || (t.got ?? []).includes(cid);
	return {
		open,
		/** A poll began. `got` = the ids this Pi has taken: those are done, and what it was handed but does not have goes first
		 *  again (its answer was lost). undefined = a Pi on older code, which reports nothing: handed out once, as before. */
		confirm(t: Target<P>, got: readonly string[] | undefined) {
			if (!got) { t.handed = []; return; }
			const has = new Set(got), all = open(t), left = all.filter(p => !has.has(cidOf(p)));
			for (const id of queuedCids(t.handed ?? [])) if (!has.has(id)) again.add(id);
			log(t.id, "confirmed", queuedCids(all).filter(id => has.has(id)));
			t.prompts.splice(0, t.prompts.length, ...left); t.handed = [];
			saveQueue(t.id, phoneOnly(t.prompts), phiHome);
		},
		/** What the next answer carries. */
		next: (t: Target<P>): P[] => t.prompts.splice(0, PER_ANSWER),
		/** The answer was written. It may still not arrive, so a Pi that confirms has its messages kept until then. */
		handedOut(t: Target<P>, prompts: P[], confirms: boolean) {
			for (const id of queuedCids(prompts)) log(t.id, again.delete(id) ? "handed out again" : "handed out", [id]);
			if (confirms) t.handed = [...t.handed ?? [], ...phoneOnly(prompts)];
			saveQueue(t.id, phoneOnly(open(t)), phiHome);
		},
		/** The queue a (re)registering session starts with: its own, else what was held or saved for it. */
		restore: (id: string, own?: P[]): P[] => { const h = held.get(id); held.delete(id); return own ?? h?.prompts ?? loadQueue<P>(id, phiHome); },
		/** A session dropped (stale, closed): keep its phone messages for its return. */
		hold: (t: Target<P>) => { const id = t.id, keep = phoneOnly(open(t)); if (keep.length) held.set(id, { at: Date.now(), prompts: keep }); },
		away: (id: string) => held.get(id),
		sweep: () => { for (const [id, h] of held) if (Date.now() - h.at > QUEUE_KEEP_MS) held.delete(id); },
		/** The queue changed (pushed, taken, put back): save what is left. */
		save: (t: Target<P>) => saveQueue(t.id, phoneOnly(open(t)), phiHome),
		/** A plugin's own message (an alert). With an id, like the phone's: saved until its Pi says it took it, so a hub restart in between loses nothing. */
		tell(t: Target<P>, text: string, busy: boolean) {
			t.prompts.push({ text, images: [], ...(busy ? { mode: "followUp" } : {}), cid: randomUUID() } as P);
			saveQueue(t.id, phoneOnly(open(t)), phiHome);
		},
		/** Validate one phone message and queue it once by its cid. live = the target is a registered session. */
		add(target: Target<P>, input: Body, live: boolean): [number, Record<string, unknown>] {
			const msg = phoneMessage(input);
			if ("error" in msg) return [400, msg];
			const { text, images } = msg;
			// Idempotent send: the phone tags each message with an id and retries with the same id until it gets an answer,
			// so a retry after a lost reply (timeout, reconnect) is acknowledged without queueing the message twice.
			const cid = typeof input.cid === "string" && /^[\w-]{8,64}$/.test(input.cid) ? input.cid : "";
			const seen = target.cids ??= loadSentIds(target.id, phiHome);
			if (cid && seen.includes(cid)) {
				// brook 12-19: Retry on a message the page showed as not sent. Still queued here, or Pi says it took it: nothing
				// to do. Otherwise the earlier copy was lost (an old hub's queue, a Pi reload): queue it again; Pi drops a cid it has.
				if (!input.retry || holds(target, cid)) return [202, { queued: true, duplicate: true }];
			} else if (cid) { seen.push(cid); saveSentIds(target.id, seen, phiHome); }
			// The id travels on to Pi too: the hub's memory of ids is lost when it hands over to a newer process, Pi's is not.
			target.prompts.push({ text, images, ...(msg.mode ? { mode: msg.mode } : {}), ...(cid ? { cid } : {}), brook: true } as P);
			saveQueue(target.id, phoneOnly(open(target)), phiHome);
			if (cid) log(target.id, "accepted", [cid]);
			return [202, { queued: true, ...(live ? {} : { away: true }) }];
		},
	};
}
