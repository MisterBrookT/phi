// A stand-in for pi-x with only the health command (hub/health.ts runs it): `health.mjs [view] [argument]`. mode.json in the
// package folder makes one view slow, or the command crash. Every call is a line in calls.log.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const COMMAND = `import { appendFileSync, readFileSync } from "node:fs";
const dir = new URL("..", import.meta.url).pathname, args = process.argv.slice(2), [view = "", arg = ""] = args;
appendFileSync(dir + "calls.log", JSON.stringify(args) + "\\n");
const mode = JSON.parse(readFileSync(dir + "mode.json", "utf8")), repos = ["phi", "pi-x", "agent-config", "mactools", "kestrel", "mlinfra", "studio", "docapp"];
if (mode.crash) process.exit(1);
if (args.length > 2) { console.log(JSON.stringify({ error: "Too many arguments" })); process.exit(2); }
if (mode.slow === view) await new Promise(r => setTimeout(r, mode.ms));
const sections = view === "" ? [{ title: "Health", red: true, lines: ["✗ dev: phi main red", "<b>not bold</b>"] }]
	: view === "dev" ? [{ title: "Dev", table: { head: ["repo", "main", "last run", "open PRs", "failed in 7 days", "median time"], rows: repos.map(r => [r, "green", "4.0m ago", "2", "1 of 38", "6.4 min"]), link: repos } }]
	: [{ title: view + " detail", lines: [arg || "no argument"] }];
console.log(JSON.stringify({ view, views: ["", "dev", "agents", "mac", "rhythm"], repos, sections }));
`;
export function fakeHealth(dir) {
	mkdirSync(join(dir, "scripts"), { recursive: true });
	writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "fake-pi-x", type: "module" }));
	writeFileSync(join(dir, "scripts/health.mjs"), COMMAND);
	const api = {
		mode: m => writeFileSync(join(dir, "mode.json"), JSON.stringify(m)),
		calls: () => readFileSync(join(dir, "calls.log"), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)),
		reset() { writeFileSync(join(dir, "calls.log"), ""); api.mode({}); },
	};
	api.reset();
	return api;
}
