// One notice when an account signs out, and one before a login ends (brook 2026-12-27: a Claude account had been out for two days and nobody
// told him). phi.db kv "account-notices" = { [id]: { worked?, outSince?, ends? } }: the record pi-x's notices used, so what was said is not said
// again, also while an installed pi-x still looks at it too (both run in the hub).
import type { HubPush } from "../../core/hub-plugin.ts";
import { kvGet, kvSet } from "../../core/phidb.ts";
import type { Row } from "./account-rows.ts";

/** `worked`: it was usable since its last notice. `outSince`: it needs a sign-in since then. `ends`: the login end that was told. */
interface Told { worked?: boolean; outSince?: number; ends?: number }
type NoticeRow = Pick<Row, "id" | "label" | "provider" | "status" | "act" | "endsAt" | "endsSoon" | "signingIn">;
const KEY = "account-notices", DAY = 86_400_000, NAMES: Record<string, string> = { claude: "Claude", codex: "Codex", google: "Google" };
/** One refused reading may be the provider's or the network's fault: it counts when it still holds after this long. */
const SURE_MS = 10 * 60_000;
const inDays = (ms: number) => { const n = Math.ceil(ms / DAY); return n <= 1 ? "within a day" : `in ${n} days`; };

/** The end of one login can move by minutes when it is renewed; a new login ends weeks later. */
const endIsNews = (r: NoticeRow, was: Told) => !!r.endsSoon && r.endsAt !== undefined && Math.abs(r.endsAt - (was.ends ?? 0)) > DAY;
function next(r: NoticeRow, was: Told, now: number): { told: Told; out: boolean; ends: boolean } {
	if (r.signingIn) return { told: was, out: false, ends: false }; // he is at it
	const outSince = r.act ? was.outSince ?? now : undefined, out = !!was.worked && outSince !== undefined && now - outSince >= SURE_MS, ends = endIsNews(r, was);
	const worked = !out && (was.worked || ["ok", "low", "used"].includes(r.status)), end = ends ? r.endsAt : was.ends;
	return { out, ends, told: { ...(worked ? { worked } : {}), ...(outSince ? { outSince } : {}), ...(end ? { ends: end } : {}) } };
}
function noticeOf(out: NoticeRow[], ends: NoticeRow[], now: number): HubPush | undefined {
	const of = { session: "", tag: "accounts", view: "accounts" }, end = (r: NoticeRow) => inDays(r.endsAt! - now), [first] = [...out, ...ends];
	if (!first) return undefined;
	if (out.length + ends.length > 1) return { title: "Accounts need a sign-in", body: [...out.map(r => `${r.label} is signed out.`), ...ends.map(r => `${r.label} ends ${end(r)}.`)].join(" "), ...of };
	return out.length ? { title: `${NAMES[first.provider]} is signed out`, body: `${first.label} needs a new sign-in.`, ...of } : { title: `${NAMES[first.provider]} login ends ${end(first)}`, body: `${first.label}: sign in again before then.`, ...of };
}
/** What to say now, and remembers that it was said. An account that never worked here says nothing. */
export function accountNotice(rows: NoticeRow[], now = Date.now()): HubPush | undefined {
	const was = kvGet<Record<string, Told>>(KEY, {}), all = rows.filter(r => NAMES[r.provider]).map(r => ({ r, ...next(r, was[r.id] ?? {}, now) }));
	kvSet(KEY, Object.fromEntries(all.map(x => [x.r.id, x.told])));
	return noticeOf(all.filter(x => x.out).map(x => x.r), all.filter(x => x.ends).map(x => x.r), now);
}
