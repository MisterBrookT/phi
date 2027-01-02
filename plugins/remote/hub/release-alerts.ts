// phi watches its own releases (2026-12-30: until then only another package did, and phi without it broke in silence). Off
// unless config release.alerts.on. It reads the rows scripts/release*.mjs write (phi.db kv) and phi's nightly on GitHub.
// One message when a problem starts or its text changes, one when it is over; what could not be told is tried again.
// It goes to the session named in release.alerts.session, else (none named, or it does not run) to the phones.
import { execFile, execFileSync } from "node:child_process";
import type { HubContext } from "../../core/hub-plugin.ts";
import { kvGet, kvSet } from "../../core/phidb.ts";
import { quietAsync, quietly } from "../../core/stale.ts";
import { singleInterval, stopSingle } from "../../core/single-timer.ts";

const FETCH_FAILS = 5, DEPLOY_TRIES = 3, CHECKS_STOPPED_MS = 30 * 60_000;
// GitHub starts a schedule up to some hours late, so two good nights can be 28 h apart.
const NIGHT_LATE_MS = 32 * 3_600_000;
const KEY = "release-alerts", LOG = "see ~/.phi/logs/release.log";

/** `text` = a problem, "" = fine, undefined = not known now (what was said stays said). */
export type Findings = Record<string, string | undefined>;
export interface Night { conclusion: string; url: string; scheduledAt?: number }
type Read = (key: string) => unknown;
const row = <T>(v: unknown) => (v && typeof v === "object" ? v as Partial<T> : undefined);

/** The checks have stopped: none ended for 30 min. Not known for the first 30 min after the Mac woke, or while fetches fail (that has its own line). */
function stopped(last: unknown, fetchFails: number, now: number, wokeAt: number): string | undefined {
	const at = row<{ at: number }>(last)?.at;
	if (typeof at !== "number") return undefined;
	if (now - at <= CHECKS_STOPPED_MS) return "";
	if (fetchFails >= FETCH_FAILS || now - wokeAt <= CHECKS_STOPPED_MS) return undefined;
	return `no release check has finished since ${new Date(at).toTimeString().slice(0, 5)}, so nothing new goes live; ${LOG}`;
}

const refused = (r?: { sha?: string; why?: string; late?: boolean }) => r?.sha ? `release ${r.sha} ${r.late ? "is waiting, not refused" : "was refused"}: ${r.why ?? "no reason given"}` : "";
const rolledBack = (r?: { release?: string; to?: string; why?: string }) => r?.release ? `${r.release} was rolled back to ${r.to ?? "the release before"}: ${r.why || "no reason given"}` : "";
const relay = (r?: { sha?: string; tries?: number }) => (r?.tries ?? 0) >= DEPLOY_TRIES ? `the phone page did not deploy for ${r!.sha} after ${r!.tries} tries; phones get an older one (node scripts/deploy-relay.mjs)` : "";
const upgrade = (r?: { sha?: string; why?: string }) => r?.sha ? `the upgrade check is broken (${r.why ?? "no reason given"}); ${r.sha} went live without it` : "";
/** The check of a version with the live add-on, as scripts/publish.mjs left it. Bad is not here: the one who publishes sees it. */
const pair = (r?: { sha?: string; result?: string; why?: string }) => r?.result === "broken" ? `the pair check is broken, not the commit; ${r.sha} was not published: ${r.why || "no reason given"}`
	: r?.result === "busy" ? `${r.sha} waits to be published: other heavy tests have kept the Mac for 30 minutes; it keeps trying` : "";
/** A newer Pi that did not go in, from the last nightly's row (scripts/nightly.mjs). */
const piUpdate = (n?: { bump?: { kept?: boolean; from?: string; to?: string; why?: string; url?: string } }) => n?.bump && !n.bump.kept ? `Pi ${n.bump.to} did not go in, staying on ${n.bump.from}: ${n.bump.why ?? "no reason given"} ${n.bump.url ?? ""}`.trim() : "";

export function releaseFindings(read: Read, now: number, wokeAt: number): Findings {
	const fetchFails = Number(read("release-fetch-fails")) || 0;
	return {
		refused: refused(row(read("release-refusal"))),
		"rolled back": rolledBack(row(read("release-rolled-back"))),
		fetch: fetchFails >= FETCH_FAILS ? `git fetch failed ${FETCH_FAILS} or more times in a row, so nothing new goes live; ${LOG}` : "",
		checks: stopped(read("release-checked"), fetchFails, now, wokeAt),
		relay: relay(row(read("relay-deploy-failed"))),
		upgrade: upgrade(row(read("release-upgrade-broken"))),
		"pair check": pair(row(read("release-pair"))),
		"pi update": piUpdate(row(read("nightly"))),
	};
}

export function nightFindings(night: Night | undefined, now: number): Findings {
	if (!night) return {};
	return {
		nightly: ["success", "cancelled"].includes(night.conclusion) ? "" : `the nightly is red: ${night.url}`,
		"nightly schedule": night.scheduledAt === undefined ? undefined : now - night.scheduledAt > NIGHT_LATE_MS ? `no nightly has started since ${new Date(night.scheduledAt).toISOString()}` : "",
	};
}

/** Tell what is new, remember what was told. `tell` false = nobody got it. */
export function tellFindings(found: Findings, told: Record<string, string>, tell: (text: string) => boolean): Record<string, string> {
	const next = { ...told };
	for (const [id, text] of Object.entries(found)) {
		if (text === undefined || text === (told[id] ?? "")) continue;
		if (!tell(text ? `phi (${id}): ${text}` : `phi (${id}): over, it is fine again`)) continue;
		if (text) next[id] = text; else delete next[id];
	}
	return next;
}

/** To the named session if it takes the message, else to the phones. */
export function sender(ctx: Pick<HubContext, "liveSessions" | "queue" | "notify">, session: string): (text: string) => boolean {
	return text => {
		const to = session && ctx.liveSessions().find(s => s.name === session || s.id === session);
		if (!to || !ctx.queue(to.id, text)) ctx.notify({ title: "phi", body: text, session: "", tag: "phi-release" });
		return true;
	};
}

const gh = (args: string[]) => new Promise<string>((ok, no) => execFile("gh", args, { encoding: "utf8", timeout: 60_000 }, quietly((e: Error | null, out: string) => { if (e) no(e); else ok(out); })));
/** phi's last finished nightly on main and when the schedule last started one; undefined when GitHub cannot be asked. */
export async function readNight(ask = gh, repo = "MisterBrookT/phi"): Promise<Night | undefined> {
	const list = async (...more: string[]) => JSON.parse(await ask(["run", "list", "-R", repo, "--workflow", "nightly.yml", "-a", "--branch", "main", "-L", "1", ...more, "--json", "conclusion,url,createdAt"])) as { conclusion: string; url: string; createdAt: string }[];
	try {
		const [[last], [scheduled]] = await Promise.all([list("--status", "completed"), list("--event", "schedule")]);
		return last && { conclusion: last.conclusion, url: last.url, ...(scheduled ? { scheduledAt: Date.parse(scheduled.createdAt) } : {}) };
	} catch { return undefined; }
}

/** When the Mac last woke (its start when it has not slept), 0 where that is not known. */
function wokeAt(): number {
	const at = (name: string) => { try { return 1000 * Number(/sec = (\d+)/.exec(execFileSync("/usr/sbin/sysctl", ["-n", name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }))?.[1] ?? 0); } catch { return 0; } };
	return at("kern.waketime") || at("kern.boottime");
}

export interface AlertOptions {
	/** Read at every look, so a config edit needs no restart. */
	config: () => { on: boolean; session: string };
	ctx: () => HubContext | undefined;
	everyMs?: number; nightEveryMs?: number; night?: () => Promise<Night | undefined>; woke?: () => number; now?: () => number;
}
export function startReleaseAlerts(o: AlertOptions) {
	const now = o.now ?? Date.now, name = "release-alerts";
	let nightAt = 0, busy = false;
	const look = async () => {
		const ctx = o.ctx(), { on, session } = o.config();
		if (!on || !ctx || busy) return;
		busy = true;
		try {
			const found: Findings = { watch: "on: phi tells you here when a release or a nightly goes wrong", ...releaseFindings(k => kvGet(k), now(), (o.woke ?? wokeAt)()) };
			if (now() - nightAt >= (o.nightEveryMs ?? 30 * 60_000)) { nightAt = now(); Object.assign(found, nightFindings(await (o.night ?? readNight)(), now())); }
			const told = kvGet<Record<string, string>>(KEY, {}), next = tellFindings(found, told, sender(ctx, session));
			if (JSON.stringify(next) !== JSON.stringify(told)) kvSet(KEY, next);
		} finally { busy = false; }
	};
	const t = singleInterval(name, () => void quietAsync(look), o.everyMs ?? 60_000); t.unref?.();
	return { look, stop: () => stopSingle(name, t) };
}
