// A stand-in for pi-x with only the model roles command (hub/model-roles.ts runs it). Its state is roles.json in the
// package folder; mode.json there makes it slow, crash, or stop right after it saved. Every call is a line in calls.log.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const COMMAND = `import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
const dir = new URL("..", import.meta.url).pathname, json = f => JSON.parse(readFileSync(dir + f, "utf8"));
const [verb, ...rest] = process.argv.slice(2), arg = n => { const i = rest.indexOf(n); return i < 0 ? undefined : rest[i + 1]; };
appendFileSync(dir + "calls.log", JSON.stringify({ verb, role: arg("--role"), list: arg("--list"), session: arg("--session") }) + "\\n");
const mode = existsSync(dir + "mode.json") ? json("mode.json") : {}, wait = ms => new Promise(r => setTimeout(r, ms));
if (mode.crash) process.exit(1);
const state = json("roles.json");
if (verb === "read" && mode.readMs) await wait(mode.readMs);
if (verb === "set") {
	const list = JSON.parse(arg("--list"));
	if (list?.some(m => m.provider === "refused")) { console.log(JSON.stringify({ error: "refused/x is outside the available Pi model scope" })); process.exit(2); }
	if (!mode.dropSave) { state.roles[arg("--role")] = list ?? []; state.auto = state.auto.filter(r => r !== arg("--role")).concat(list ? [] : arg("--role")); writeFileSync(dir + "roles.json", JSON.stringify(state)); }
	if (mode.hangAfterSave) await wait(60_000);
}
const signed = m => state.models.some(x => x.provider === m.provider && x.id === m.id && x.signedIn);
console.log(JSON.stringify({ ...state, roles: Object.fromEntries(Object.entries(state.roles).map(([r, l]) => [r, l.map(m => ({ ...m, signedIn: signed(m) }))])) }));
`;
export const MODELS = [["phi-anthropic", "claude-opus-5-5", "Claude Opus 5.5", true], ["phi-codex", "gpt-6.3-astra", "GPT 6.3 Astra", true], ["antigravity-acp", "gemini-4-neon", "Gemini 4 Neon", false], ["phi-anthropic", "claude-sonnet-5-5", "Claude Sonnet 5.5", true]]
	.map(([provider, id, name, signedIn]) => ({ provider, id, name, signedIn, eligible: true }));

export function fakeModelRoles(dir) {
	mkdirSync(join(dir, "scripts"), { recursive: true });
	writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "fake-pi-x", type: "module" }));
	writeFileSync(join(dir, "scripts/model-roles.mjs"), COMMAND);
	const file = f => join(dir, f), entry = (i, thinking) => ({ provider: MODELS[i].provider, id: MODELS[i].id, thinking });
	const api = {
		reset() {
			writeFileSync(file("roles.json"), JSON.stringify({ roles: { worker: [entry(0, "low"), entry(1, "medium"), entry(2, "low")], scout: [] }, auto: ["scout"], defaults: {}, families: {}, models: MODELS, thinking: ["off", "minimal", "low", "medium", "high"] }));
			writeFileSync(file("calls.log"), ""); api.mode({});
		},
		mode: m => writeFileSync(file("mode.json"), JSON.stringify(m)),
		roles: () => JSON.parse(readFileSync(file("roles.json"), "utf8")).roles,
		calls: () => readFileSync(file("calls.log"), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)),
	};
	api.reset();
	return api;
}
