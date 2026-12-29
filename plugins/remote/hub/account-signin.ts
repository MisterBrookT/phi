// The sign-in of an account phi manages (hub/accounts.ts): the official login runs in `signin-<id>` on the hub's tmux, in the
// form that needs no browser on the Mac. The page gets the link, sends back the code (Claude, Google) or shows the one to type there (Codex), and sees one step at a time, never the login's output.
// After the login pi-x makes one real call with it (`check`), and that alone says whether it worked. phi never renews a login.
// phi.db kv "account-signins" = { [id]: { signinAt, sentAt?, sentBad?, at?, ok?, wrong?, signedInAs?, error? } }: a reload of the page or a new hub
// loses nothing. A typed code is kept nowhere.
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import type { HubRouteResult } from "../../core/hub-plugin.ts";
import { ensureTmuxServer } from "../../core/launch.ts";
import { kvGet, kvSet } from "../../core/phidb.ts";
import { quiet, quietly } from "../../core/stale.ts";
import { singleInterval, stopSingle } from "../../core/single-timer.ts";
import { PHI_TMUX, tmuxServer } from "../../core/tmux-server.ts";

/** What a sign-in needs of an account. Google's is not in the list: agy has one login, its own. */
export interface Login { id: string; provider?: "claude" | "codex" | "google"; configDir?: string; dir?: string }
export interface Checked { ok: boolean; state?: string; reason?: string; signedInAs?: string }
interface Attempt { signinAt: number; sentAt?: number; sentBad?: number; at?: number; ok?: boolean; wrong?: boolean; signedInAs?: string; error?: string }
export interface SigninOptions {
	/** pi-x's one call with the login. */
	check: (id: string) => Promise<Checked>;
	/** A check passed. */
	passed?: (id: string, email?: string) => void;
	tmux?: (args: string[]) => Promise<{ code: number; out: string }>;
	ensure?: (socket: string) => Promise<void>;
	now?: () => number;
}
type Step = "none" | "starting" | "open" | "checking" | "done" | "wrongEmail" | "failed";

const KEY = "account-signins", TIMER = "account-signins", DONE = "Done. This tab can close.";
/** A login waits for ever; after an hour nobody is at it. A typed code gets 30 s before the page may take another. The check takes up to a
 *  minute, but the relay gives up on an answer after 15 s. The login's end is looked for every 2 s, only while one is open. */
const ABANDONED_MS = 3_600_000, TYPED_MS = 30_000, ANSWER_MS = 5_000, LOOK_MS = 2_000;

const runTmux = (args: string[]) => new Promise<{ code: number; out: string }>(ok => execFile("tmux", args, { env: { ...process.env, SHELL: "/bin/sh" }, timeout: 10_000 }, quietly((e, out) => {
	const code: unknown = e?.code; ok({ code: !e ? 0 : typeof code === "number" ? code : 1, out: String(out ?? "") });
})));
const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const inFolder = (name: string, dir?: string) => dir ? `${name}=${quote(dir)} ` : "";
/** Fixed words and the account's own folder, never text from the page. BROWSER keeps Claude's from opening a tab on the Mac. A Claude account
 *  without a folder uses Claude Code's default one: naming that would be another login. */
const LOGIN = {
	claude: (a: Login) => `BROWSER=/usr/bin/true ${inFolder("CLAUDE_CONFIG_DIR", a.configDir)}claude auth login`,
	codex: (a: Login) => `${inFolder("CODEX_HOME", a.dir)}codex login --device-auth`,
	google: () => "agy login --no-browser",
};
/** The login's last words stay readable, longer when it failed. */
export const signinScript = (a: Login) => `${LOGIN[a.provider ?? "claude"](a)}; rc=$?; echo; echo "${DONE}"; if [ $rc -eq 0 ]; then sleep 2; else sleep 60; fi`;
/** Codex's one-time code: on the line that names it, or alone on one after it. */
function codeIn(pane: string): string | undefined {
	const lines = pane.split("\n").map(l => l.trim()), at = lines.findIndex(l => /(one-time|device|user|verification) code|enter (this|the) code/i.test(l));
	const near = at < 0 ? undefined : /\b([A-Z0-9]{4,}(?:-[A-Z0-9]{4,})+)\b/.exec(lines[at]!)?.[1] ?? lines.slice(at + 1).find(l => /^[A-Z0-9]{4,10}(-[A-Z0-9]{4,10})*$/.test(l));
	return near ?? /\b([A-Z0-9]{4}-[A-Z0-9]{4,5})\b/.exec(pane)?.[1];
}
const session = (id: string) => `signin-${id}`;
const refusals = (pane: string) => pane.split("Invalid code").length - 1;
function failedWords(pane: string, reason = ""): string {
	if (/code wasn.t accepted|invalid.{0,20}code/i.test(pane)) return "That code was not accepted. Try again to get a new one.";
	if (/expired|timed out/i.test(pane)) return "The code ran out. Try again to get a new one.";
	if (/fetch failed|timed? ?out|network|ECONN|ENOTFOUND|aborted/i.test(reason)) return "The Mac could not reach the provider. Try again.";
	return "The sign-in was not finished. Try again.";
}

export function accountSignin(o: SigninOptions) {
	const tmux = o.tmux ?? runTmux, now = o.now ?? Date.now;
	const all = () => kvGet<Record<string, Attempt>>(KEY, {}), put = (id: string, a: Attempt | undefined) => { const { [id]: _, ...rest } = all(); kvSet(KEY, a ? { ...rest, [id]: a } : rest); };
	const pending = (a?: Attempt): boolean => a?.at === undefined && !!a, isOpen = (a?: Attempt): boolean => !!a && pending(a) && now() - a.signinAt < ABANDONED_MS;
	const capture = (id: string) => tmux([...tmuxServer(), "capture-pane", "-p", "-J", "-t", `=${session(id)}:`]), kill = (id: string) => tmux([...tmuxServer(), "kill-session", "-t", `=${session(id)}`]);

	const checks = new Map<string, Promise<void>>();
	/** One check per login. Its answer counts only while that login is still the one on record: not after a cancel or a new start. */
	function check(id: string, a: Attempt, pane: string): Promise<void> {
		const key = `${id} ${a.signinAt}`, have = checks.get(key);
		if (have) return have;
		const work = (async () => {
			const r = await o.check(id).catch((e: unknown): Checked => ({ ok: false, reason: String((e as Error)?.message ?? e) })), is = all()[id];
			if (is?.signinAt !== a.signinAt) return;
			put(id, { signinAt: a.signinAt, at: now(), ok: r.ok, ...(r.state === "wrongLogin" ? { wrong: true } : {}), ...(r.signedInAs ? { signedInAs: r.signedInAs } : {}), ...(r.ok ? {} : { error: failedWords(pane, r.reason) }) });
			if (r.ok) o.passed?.(id, r.signedInAs);
		})().finally(() => checks.delete(key));
		checks.set(key, work);
		return work;
	}
	/** Checks every login that ended, also with no page open, and ends one nobody finished. */
	async function look(): Promise<void> {
		for (const [id, a] of Object.entries(all())) {
			if (!pending(a)) continue;
			const { code, out } = await capture(id);
			if (code !== 0 || out.includes(DONE)) void quiet(() => check(id, a, out));
			else if (!isOpen(a)) await cancel(id);
		}
	}
	let timer: ReturnType<typeof singleInterval> | undefined, looking = false;
	const stop = () => { if (timer) stopSingle(TIMER, timer); timer = undefined; };
	function follow(): void {
		if (timer || !Object.values(all()).some(pending)) return;
		timer = singleInterval(TIMER, () => void quiet(async () => {
			if (looking) return;
			looking = true;
			try { await look(); } finally { looking = false; }
			if (!Object.values(all()).some(pending)) stop();
		}), LOOK_MS);
	}
	/** Ends a sign-in; the login itself is as it was. */
	async function cancel(id: string): Promise<void> { put(id, undefined); await kill(id); }

	/** A second click or a second device joins the login that is open; one that ended or was left is replaced. */
	async function start(a: Login): Promise<HubRouteResult> {
		const { id } = a;
		await (o.ensure ?? ensureTmuxServer)(PHI_TMUX);
		const was = all()[id], pane = await capture(id), runs = pane.code === 0;
		if (runs && !pane.out.includes(DONE) && (!was || isOpen(was))) { if (!was) put(id, { signinAt: now() }); follow(); return { status: 200, body: { created: false } }; }
		if (runs) await kill(id);
		if ((await tmux([...tmuxServer(), "-f", "/dev/null", "new-session", "-d", "-s", session(id), "-c", homedir(), signinScript(a)])).code !== 0) return { status: 500, body: { error: "Could not start the sign-in on the Mac" } };
		put(id, { signinAt: now() }); follow();
		return { status: 200, body: { created: true } };
	}
	function running(a: Attempt | undefined, pane: string, ready: boolean): { step: Step; error?: string } {
		if (!ready) return { step: "starting" };
		if (a?.sentAt && refusals(pane) > (a.sentBad ?? 0)) return { step: "open", error: "That is not the whole code. Copy it again." };
		return { step: a?.sentAt && now() - a.sentAt < TYPED_MS ? "checking" : "open" };
	}
	function ended(a: Attempt | undefined): { step: Step; error?: string; signedInAs?: string } {
		if (!a) return { step: "none" };
		if (pending(a)) return { step: "checking" };
		if (a.ok) return { step: "done" };
		return a.wrong ? { step: "wrongEmail", ...(a.signedInAs ? { signedInAs: a.signedInAs } : {}) } : { step: "failed", error: a.error };
	}
	/** What the browser needs, from a login that still runs. */
	const needs = (pane: string, shows: boolean): { url?: string; code?: string } => { const url = /https:\/\/[^\s"'<>]+/.exec(pane)?.[0], code = shows ? codeIn(pane) : undefined; return { ...(url ? { url } : {}), ...(code ? { code } : {}) }; };
	async function status({ id, provider }: Login, email: string | undefined): Promise<HubRouteResult> {
		const { code, out } = await capture(id), a = all()[id], live = code === 0 && !out.includes(DONE), shows = provider === "codex", need = live ? needs(out, shows) : {};
		if (!live && a && pending(a)) await Promise.race([check(id, a, out), new Promise<void>(ok => { setTimeout(quietly(ok), ANSWER_MS).unref(); })]);
		const at = live ? running(a, out, !!need.url && (!shows || !!need.code)) : ended(all()[id]);
		return { status: 200, body: { ...at, paste: at.step === "open" && !shows, ...(email ? { email } : {}), ...need } };
	}
	async function input(id: string, text: unknown): Promise<HubRouteResult> {
		if (typeof text !== "string" || !text || Buffer.byteLength(text) > 4096 || /[\r\n]/.test(text)) return { status: 400, body: { error: "One line of text, at most 4 KB" } };
		const before = await capture(id), a = all()[id], to = [...tmuxServer(), "send-keys", "-t", `=${session(id)}:`];
		if (!a || !pending(a) || before.code !== 0 || (await tmux([...to, "-l", "--", text])).code !== 0) return { status: 404, body: { error: "No sign-in is running for this account" } };
		await tmux([...to, "Enter"]);
		if (all()[id]?.signinAt === a.signinAt) put(id, { ...a, sentAt: now(), sentBad: refusals(before.out) });
		return { status: 200, body: { sent: true } };
	}
	return { start, status, input, cancel, look, follow, stop, /** Started and not finished. */ open: (id: string): boolean => isOpen(all()[id]) };
}
