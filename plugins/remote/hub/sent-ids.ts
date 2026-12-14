// brook 12-10 (outbox model, tests/remote/hub/flow-outbox-restart-model): a phone retry after a lost reply plus a hub restart
// was queued twice, because the hub kept its sent-message ids in memory only. They live in phi.db kv `remote-cids`:
// the last 200 per session, for the 50 most recent sessions. Without a phiHome (a test hub) they stay in memory only.
import { kvGet, kvSet } from "../../core/phidb.ts";

const KEY = "remote-cids", PER_SESSION = 200, SESSIONS = 50;

export const loadSentIds = (id: string, phiHome?: string): string[] => phiHome ? kvGet<Record<string, string[]>>(KEY, {}, phiHome)?.[id] ?? [] : [];

export function saveSentIds(id: string, seen: string[], phiHome?: string): void {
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
