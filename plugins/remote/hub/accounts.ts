// Settings > Accounts (web/features/settings/js/26-accounts.ts): the one interface to every account (brook 2026-12-28). OpenCode Go is phi's own
// (opencode-go.ts). Of the others phi has the rows (account-rows.ts), the sign-in (account-signin.ts), adding and removing (account-list.ts). pi-x
// reads what is left and is the only one that renews or uses a login; the hub runs its command (package-command.ts). While the installed pi-x has no
// `facts`, and for a provider that is not in MINE, all of it passes through to pi-x's list and routes: this plugin is asked first (hub-service.ts).
//   GET  /api/accounts                    {accounts: [row], providers: [line], add: [{provider, name, window?}], notes?: [{provider, text}]}
//   GET  /api/accounts/run/:item          the answer of a command still running
//   POST /api/accounts/add                {provider, name}: the new list and `added`, its id; no sign-in yet
//   POST /api/accounts/remove             {id, confirm: "unregister-only"}: off the list; the login and its files stay
//   POST /api/accounts/signin             {id}: starts a sign-in or joins the open one
//   GET  /api/accounts/signin/:id         {step, paste, url?, code?, email?, signedInAs?, error?, window?}
//   POST /api/accounts/signin/:id/input   {text}: the code he pasted; POST …/cancel ends it
import type { HubContext, HubJob, HubPlugin, HubPush, HubRouteResult } from "../../core/hub-plugin.ts";
import { singleInterval, stopSingle } from "../../core/single-timer.ts";
import { quiet, quietly } from "../../core/stale.ts";
import { matchPageRoute } from "../api/session-routes.ts";
import { addAccount, findAccount, pinEmail, providerOf, removeAccount, withOwnFolder } from "./account-list.ts";
import { accountNotice } from "./account-notices.ts";
import { accountRow, providerLine, type Fact, type Row } from "./account-rows.ts";
import { accountSignin, type Checked, type Login, type SigninOptions } from "./account-signin.ts";
import { GO, openCodeGo } from "./opencode-go.ts";
import { packageCommand, type CommandOptions } from "./package-command.ts";

/** The providers phi has taken over from pi-x. Google's login is agy's own: one, not in the list, and only agy removes it. */
const MINE: Record<string, string> = { claude: "Claude", codex: "Codex", google: "Google" }, GOOGLE = "google-agy";
const ROUTES = ["getAccounts", "getAccountsRun", "postAccountsAdd", "postAccountsRemove"] as const;
const SIGNIN = "/api/accounts/signin";
const ONE = [["GET", "status", /^\/api\/accounts\/signin\/([A-Za-z0-9_-]{1,64})$/], ["POST", "input", /^\/api\/accounts\/signin\/([A-Za-z0-9_-]{1,64})\/input$/], ["POST", "cancel", /^\/api\/accounts\/signin\/([A-Za-z0-9_-]{1,64})\/cancel$/]] as const;
/** Which sign-in a request is about: `id` is in the body of a start. */
const signinPath = (path: string, method: string): { id?: string; op: "start" | "status" | "input" | "cancel" } | undefined => {
	if (path === SIGNIN) return method === "POST" ? { op: "start" } : undefined;
	for (const [m, op, re] of ONE) { const id = m === method && re.exec(path)?.[1]; if (id) return { id, op }; }
	return undefined;
};
export const accountsRelayAllowed = (path: string, method: string) => ROUTES.some(r => matchPageRoute(r, method, path)) || !!signinPath(path, method);

const NOT_CONFIRMED = "Confirm local unregistration; provider login and credentials will be kept.";
const NONE: HubRouteResult = { status: 200, body: { accounts: [], providers: [], add: [] } }, NOT_INSTALLED: HubRouteResult = { status: 404, body: { error: "Accounts are not installed" } };
const refused = (error: string, status = 400): HubRouteResult => ({ status, body: { error } });
/** The command's arguments for a change, or what is wrong with it. */
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
type Input = { id?: unknown; confirm?: unknown; provider?: unknown; name?: unknown; text?: unknown } | undefined;
const addArgs = (i: Input) => text(i?.provider) && text(i.name) ? ["add", "--provider", i.provider, "--name", i.name] : "An account needs a provider and a name";
const removeArgs = (i: Input) => i?.confirm !== "unregister-only" ? NOT_CONFIRMED : text(i.id) ? ["remove", "--id", i.id] : "id must be an account id";

/** pi-x's call may take a minute, and Node has to start. The notices: once the first readings are in, then as often as the usage is read. */
const CHECK_MS = 90_000, NOTICES_FIRST_MS = 90_000, NOTICES_MS = 5 * 60_000;
type Facts = Record<string, Fact>;
type List = Record<string, unknown> & { accounts: Row[]; providers?: { provider: string }[] };
const isList = (r: HubRouteResult) => r.status === 200 && Array.isArray((r.body as Partial<List>).accounts);

/** `go`: false = without it, as on another computer than a Mac. `signin`: how it talks to tmux, for tests. */
export interface AccountsOptions extends Partial<CommandOptions> { go?: ReturnType<typeof openCodeGo> | false; signin?: Pick<SigninOptions, "tmux" | "ensure" | "now"> }
/** The plugin and its job, which share one state. */
export function accounts({ go: ownGo, signin: tmuxOptions, ...o }: AccountsOptions = {}) {
	const go = ownGo ?? (process.platform === "darwin" && openCodeGo());
	/** Does the installed pi-x have `facts`? It answers once; a new pi-x comes with a new hub. */
	let takes: boolean | undefined, facts: Facts = {};
	// 2 s: several pages share one run, and a Terminal sign-in, read every 3 s, still sees each change.
	const command = packageCommand({ script: "accounts.mjs", label: "Accounts", freshMs: 2_000, ...o, async finish(r, call) {
		if (takes === false || !isList(r)) return r;
		const f = await call(["facts"]), said = f.body as { accounts?: Facts; error?: string };
		if (f.status === 200 && said.accounts) { takes = true; facts = said.accounts; } else if (/^unknown command/.test(said.error ?? "")) takes = false;
		return r; // facts that did not come this time: the last ones hold
	} });
	const login = accountSignin({ ...tmuxOptions,
		async check(id) {
			const file = command.file(), r = file ? await command.once(file, ["check", "--id", id], CHECK_MS) : NOT_INSTALLED, said = r.body as Partial<Checked> & { error?: string };
			return r.status === 200 && typeof said.ok === "boolean" ? said as Checked : { ok: false, reason: said.error };
		},
		passed: (id, email) => { void quiet(() => command.change(() => { pinEmail(id, email); })); } });
	const isMine = (provider: string) => takes === true && !!MINE[provider];

	function withMine(list: List): List {
		if (!takes) return list;
		const rows = list.accounts.map(r => MINE[r.provider] && facts[r.id] ? accountRow(r.id, r.label, facts[r.id]!, login.open(r.id)) : r);
		return { ...list, accounts: rows, providers: (list.providers ?? []).map(p => MINE[p.provider] ? providerLine(p.provider, MINE[p.provider]!, rows.filter(r => r.provider === p.provider)) : p) };
	}
	/** A list gets phi's rows; an error, or an answer still to come, is passed on as it is. */
	const whole = async (r: HubRouteResult | Promise<HubRouteResult>): Promise<HubRouteResult> => {
		const { status, body } = await r;
		if (!isList({ status, body })) return { status, body };
		const list = withMine(body as List);
		return { status, body: go ? await go.with(list) : list };
	};
	const list = () => { const file = command.file(); return whole(file ? command.read(file, ["list"]) : NONE); };
	const listWith = async (added: string) => { const r = await list(); return r.status === 200 ? { status: 200, body: { ...r.body as object, added } } : r; };

	async function goSignin(on: Exclude<typeof go, false>, op: string): Promise<HubRouteResult> {
		if (op === "start") return { status: 200, body: on.start() };
		if (op === "status") return { status: 200, body: on.status() };
		if (op === "input") return refused("The key goes into the window on the Mac");
		on.cancel(); return { status: 200, body: { cancelled: true } };
	}
	const loginOf = (id: string): (Login & { email?: string }) | undefined => id === GOOGLE ? { id, provider: "google" } : findAccount(id);
	/** Undefined: pi-x's routes answer. */
	async function signin(at: NonNullable<ReturnType<typeof signinPath>>, body: () => Promise<Input>): Promise<HubRouteResult | undefined> {
		const input = at.op === "start" || at.op === "input" ? await body().catch(() => undefined) : undefined, id = at.id ?? input?.id;
		if (go && id === GO) return goSignin(go, at.op);
		const a = command.file() ? loginOf(String(id)) : undefined;
		if (!a || !MINE[providerOf(a)]) return undefined;
		if (takes === undefined) await list();
		// Never both: two programs that each end and check one login would trip over each other.
		if (takes === undefined) return refused("The Mac is busy. Try again.", 503);
		return takes ? mySignin(at.op, a, input) : undefined;
	}
	async function mySignin(op: string, a: Login & { email?: string }, input: Input): Promise<HubRouteResult> {
		if (op === "start") return login.start(await command.change(() => withOwnFolder(a)));
		if (op === "status") return login.status(a, a.email ?? facts[a.id]?.email);
		if (op === "input") return login.input(a.id, input?.text);
		await login.cancel(a.id); return { status: 200, body: { cancelled: true } };
	}
	/** Go's own part of a change; undefined: not about Go. */
	async function changeGo(on: Exclude<typeof go, false>, adds: boolean, i: Input): Promise<HubRouteResult | undefined> {
		if (adds ? i?.provider !== on.provider : i?.id !== GO) return undefined;
		const wrong = adds ? undefined : i?.confirm !== "unregister-only" ? NOT_CONFIRMED : await on.remove();
		if (wrong) return refused(wrong);
		return adds ? listWith(GO) : list();
	}
	/** A change to an account phi manages; undefined: pi-x's command does it. */
	async function changeMine(adds: boolean, i: Input): Promise<HubRouteResult | undefined> {
		if (takes === undefined) await list();
		try {
			if (adds) {
				const provider = (["claude", "codex"] as const).find(p => p === i?.provider);
				if (!provider || !isMine(provider)) return undefined;
				const r = await command.change(() => addAccount(provider, String(i?.name)));
				return "error" in r ? refused(r.error) : await listWith(r.id);
			}
			const id = String(i?.id), a = findAccount(id);
			if (id === GOOGLE && isMine("google")) return refused("This login belongs to agy. Sign out there.");
			if (!a || !isMine(providerOf(a))) return undefined;
			await command.change(() => { removeAccount(id); });
			await login.cancel(id);
			return await list();
		} catch (e) { return refused((e as Error).message); } // config.json cannot be read: nothing was changed
	}
	async function change(adds: boolean, body: () => Promise<Input>): Promise<HubRouteResult> {
		const input = await body().catch(() => undefined), own = go && await changeGo(go, adds, input);
		if (own) return own;
		const file = command.file(), args = (adds ? addArgs : removeArgs)(input);
		if (!file) return NOT_INSTALLED;
		if (typeof args === "string") return refused(args);
		return await changeMine(adds, input) ?? whole(command.write(file, args));
	}

	let push: HubContext["notify"] | undefined;
	const hub: HubPlugin = ctx => {
		push = (m: HubPush) => { ctx.notify(m); };
		return {
			route(method, path, body) {
				const at = signinPath(path, method);
				if (at) return signin(at, body).catch((e: unknown) => refused((e as Error).message));
				const run = matchPageRoute("getAccountsRun", method, path);
				if (run) return whole(command.later(run[1]));
				if (matchPageRoute("getAccounts", method, path)) return command.file() || go ? list() : NOT_INSTALLED;
				const adds = !!matchPageRoute("postAccountsAdd", method, path);
				return adds || matchPageRoute("postAccountsRemove", method, path) ? change(adds, body) : undefined;
			},
		};
	};
	async function notices(): Promise<void> {
		let r = await list();
		for (let run; (run = (r.body as { pending?: string }).pending);) r = await whole(command.later(run));
		const n = takes && isList(r) ? accountNotice((r.body as List).accounts) : undefined;
		if (n) push?.(n);
	}
	/** Sign-ins left open by the hub before this one, and the notices. */
	const job: HubJob = () => {
		login.follow();
		const first = setTimeout(quietly(() => void quiet(notices)), NOTICES_FIRST_MS), timer = singleInterval("account-notices", () => void quiet(notices), NOTICES_MS);
		first.unref();
		return () => { clearTimeout(first); stopSingle("account-notices", timer); login.stop(); };
	};
	return { hub, job, notices, look: login.look };
}
export const accountsHub = (o?: AccountsOptions): HubPlugin => accounts(o).hub;
