// Made-up accounts and a made-up sign-in for the accounts page: the routes pi-x answers (GET /api/accounts, /api/accounts/signin*),
// with no login behind them. A test moves a sign-in along with set(id, {step, url, code, paste, ...}). The provider's page is
// provider.url, a local page; nothing here can reach a real one.
import { createServer } from "node:http";
import { registerHubPlugin } from "../../plugins/core/hub-plugin.ts";

const HOUR = 3_600_000;
export const row = (id, label, provider, more = {}) => ({ id, label, provider, status: "ok", text: "80% left", act: false, left: 80, windows: [{ name: "5h", left: 80, resetsAt: Date.now() + 3 * HOUR }, { name: "week", left: 91, resetsAt: Date.now() + 90 * HOUR }], email: `${id}@example.test`, plan: "Max", readAt: Date.now() - 5 * 60_000, signingIn: false, ...more });
export const out = { status: "signedOut", text: "Signed out", act: true, left: undefined, windows: [] };
export const someAccounts = () => [
	row("one", "Work", "claude"), row("two", "Home", "claude", out), row("three", "Spare", "claude", { status: "used", text: "Used up", left: 0, backAt: Date.now() + 5 * HOUR, windows: [{ name: "week", left: 0, resetsAt: Date.now() + 5 * HOUR }] }),
	row("cx", "Team", "codex", out), row("cy", "Own", "codex", { status: "low", text: "12% left", left: 12, endsAt: Date.now() + 70 * HOUR, endsSoon: true }), row("g", "Google", "google", { status: "unknown", text: "No reading yet", left: undefined, windows: [], plan: undefined }),
];
const NAMES = { claude: "Claude", codex: "Codex", google: "Google", opencode: "OpenCode Go" };
/** One line per provider, as pi-x makes it: the account with the most left; all out: "Sign in". */
const linesOf = rows => Object.entries(NAMES).flatMap(([provider, name]) => {
	const mine = rows.filter(r => r.provider === provider), out = mine.filter(r => r.act).length, best = mine.filter(r => !r.act).sort((a, b) => (b.left ?? -1) - (a.left ?? -1))[0];
	return !mine.length ? [] : [{ provider, name, act: out > 0, out, ...(best ? { status: best.status, text: best.text, left: best.left, backAt: best.backAt } : { status: "signedOut", text: "Sign in" }) }];
});
export function fakeSignin() {
	const state = new Map(), calls = [];
	const fake = {
		calls, rows: someAccounts(), startError: "", more: {}, // more: other fields of the list, such as notes
		reset() { state.clear(); calls.length = 0; fake.rows = someAccounts(); fake.startError = ""; fake.more = {}; },
		set: (id, s) => state.set(id, { paste: false, email: `${id}@example.test`, ...s }),
		/** The login passed: the row is as good as any. */
		passed(id) { fake.set(id, { step: "done" }); fake.rows = fake.rows.map(r => r.id === id ? row(id, r.label, r.provider) : r); },
		asked: what => calls.filter(c => c[0] === what).map(c => c[1]),
	};
	const answer = more => ({ status: 200, body: { accounts: fake.rows.map(r => ({ ...r, signingIn: ["starting", "open", "checking"].includes(state.get(r.id)?.step) })), providers: linesOf(fake.rows), add: [{ provider: "claude", name: "Claude" }, { provider: "codex", name: "Codex" }], ...fake.more, ...more } });
	const plugin = () => ({ async route(method, path, body) {
		if (path === "/api/accounts" && method === "GET") return answer();
		if (path === "/api/accounts/add") {
			const { provider, name } = await body(); calls.push(["add", `${provider} ${name}`]);
			if (provider === "opencode") return answer({ added: "opencode-go" }); // no row until the key is saved
			if (fake.rows.some(r => r.label === name)) return { status: 400, body: { error: `There is already an account named ${name}` } };
			fake.rows = [...fake.rows, row("new", name, provider, { ...out, email: undefined, plan: undefined, readAt: undefined })]; return answer({ added: "new" });
		}
		if (path === "/api/accounts/remove") { const b = await body(); calls.push(["remove", b.id]); fake.rows = fake.rows.filter(r => r.id !== b.id); return answer(); }
		if (path === "/api/accounts/signin" && method === "POST") {
			const { id } = await body(); calls.push(["start", id]);
			if (fake.startError) return { status: 500, body: { error: fake.startError } };
			if (!["open", "checking"].includes(state.get(id)?.step)) fake.set(id, { step: "starting" });
			return { status: 200, body: { created: true } };
		}
		const m = path.match(/^\/api\/accounts\/signin\/([\w-]+)(?:\/(input|cancel))?$/); if (!m) return undefined;
		if (m[2] === "input") { calls.push(["input", (await body()).text]); return { status: 200, body: { sent: true } }; }
		if (m[2] === "cancel") { calls.push(["cancel", m[1]]); state.delete(m[1]); return { status: 200, body: {} }; }
		calls.push(["read", m[1]]); return { status: 200, body: state.get(m[1]) ?? { step: "none", paste: false } };
	} });
	registerHubPlugin("fake-signin", plugin, path => path.startsWith("/api/accounts"));
	return { fake, plugin };
}
/** A local page in the provider's place. */
export async function providerPage() {
	const srv = createServer((_req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end("<title>Provider</title><h1>The provider's page</h1>"); });
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	return { url: `http://127.0.0.1:${srv.address().port}/authorize?state=made-up`, close: () => srv.close() };
}
