// A stand-in for pi-x with only the accounts command (hub/accounts.ts runs it). Its state is accounts.json in the package
// folder; mode.json there makes it slow or crash. Every call is a line in calls.log. It is an old pi-x without `facts` unless mode.facts has
// them; `check` then answers mode.check.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const COMMAND = `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const dir = new URL("..", import.meta.url).pathname, json = f => JSON.parse(readFileSync(dir + f, "utf8")), args = process.argv.slice(2);
appendFileSync(dir + "calls.log", JSON.stringify(args) + "\\n");
const mode = json("mode.json"), wait = ms => new Promise(r => setTimeout(r, ms));
let accounts = json(mode.config ?? "accounts.json"); if (mode.config) accounts = accounts.accounts.map(a => ({ provider: "claude", ...a }));
const say = (body, code = 0) => { console.log(JSON.stringify(body)); process.exit(code); };
if (args[0] === "facts" || args[0] === "check") { if (!mode.facts) say({ error: "unknown command " + args[0] }, 2); if (args[0] === "check") say(mode.check); if (mode.factsFail) process.exit(1); say({ accounts: mode.facts }); }
if (mode.crash) process.exit(1);
if (args[0] === "list" && mode.listMs) await wait(mode.listMs);
if (args[0] === "remove") {
	if (!accounts.some(a => a.id === args[2])) { console.log(JSON.stringify({ error: "Unknown account" })); process.exit(2); }
	accounts = accounts.filter(a => a.id !== args[2]); writeFileSync(dir + "accounts.json", JSON.stringify(accounts));
	if (mode.hangAfterRemove) await wait(60_000);
}
let added;
if (args[0] === "add") {
	if (accounts.some(a => a.label === args[4])) { console.log(JSON.stringify({ error: "That name is taken" })); process.exit(2); }
	added = "new"; accounts.push({ id: added, label: args[4], provider: args[2], status: "signedOut", text: "Signed out", act: true }); writeFileSync(dir + "accounts.json", JSON.stringify(accounts));
}
console.log(JSON.stringify({ accounts, ...(added ? { added } : {}) }));
`;
export function fakeAccounts(dir) {
	mkdirSync(join(dir, "scripts"), { recursive: true });
	writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "fake-pi-x", type: "module" }));
	writeFileSync(join(dir, "scripts/accounts.mjs"), COMMAND);
	const file = f => join(dir, f), api = {
		reset() {
			api.set([{ id: "cc", label: "claude one", provider: "claude", status: "ok", text: "80% left", act: false, left: 80 }, { id: "slow-key", label: "claude two", provider: "claude", status: "unknown", text: "No reading yet", act: false }, { id: "cx", label: "codex one", provider: "codex", status: "signedOut", text: "Signed out", act: true }]);
			writeFileSync(file("calls.log"), ""); api.mode({});
		},
		set: rows => writeFileSync(file("accounts.json"), JSON.stringify(rows)),
		mode: m => writeFileSync(file("mode.json"), JSON.stringify(m)),
		ids: () => JSON.parse(readFileSync(file("accounts.json"), "utf8")).map(a => a.id),
		calls: () => readFileSync(file("calls.log"), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)).filter(c => c[0] !== "facts"),
		/** How often it was asked for facts. */
		factCalls: () => readFileSync(file("calls.log"), "utf8").split("\n").filter(l => l.includes('"facts"')).length,
	};
	api.reset();
	return api;
}
