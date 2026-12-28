// node opencode-go-key.ts <auth.json> connect|disconnect: OpenCode Go's one API key (brook 2026-12-28). A process of its own, so the hub never has the key.
// connect: a window on the Mac asks for the key, this program checks it and saves it in the Keychain, and Pi's own login writes the command that
// reads it into auth.json, under Pi's lock. disconnect: Pi's own logout; the key stays in the Keychain.
// The key travels in pipes only: never an argument, an environment variable, a file, a log or this program's output.
// Exit 0 = done; 3 = done, and the gateway on port 8318 still has another key; 1 = no key was given; 4 = the Keychain did not take it; 5 = saved, but Pi could not be set up.
import { execFile, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { quietly } from "../../core/stale.ts";

const VALID = /^[A-Za-z0-9_-]{20,200}$/, ITEM = ["-a", "opencode-go", "-s", "phi-opencode-go"], SECURITY = "/usr/bin/security";
export const FIND = ["find-generic-password", ...ITEM];
export const LOOKUP = `!${SECURITY} ${FIND.join(" ")} -w`;
/** The gateway's config has a route to Go (hub/opencode-go.ts asks too). */
export const hasGo = (text: string) => text.includes("opencode.ai/inference/go/");

let asking: ChildProcess | undefined;
type Ask = (cmd: string, args: string[], input?: string) => Promise<{ ok: boolean; out: string }>;
/** A program's answer on a pipe; its error text is dropped, it could repeat its input. */
const answerOf: Ask = (cmd, args, input) => new Promise(done => {
	const child = execFile(cmd, args, { timeout: input === undefined ? 0 : 20_000 }, quietly((e, out) => done({ ok: !e, out: String(out ?? "") })));
	if (cmd.endsWith("osascript")) asking = child;
	child.stdin?.on("error", () => {}); child.stdin?.end(input ?? "");
});

/** The window closes itself after 10 min. */
const WINDOW = (note: string) => `activate
set r to display dialog "${note}Paste your OpenCode Go key. It is saved in this Mac's Keychain." with title "OpenCode Go" default answer "" with hidden answer buttons {"Cancel", "Save"} default button "Save" cancel button "Cancel" giving up after 600
if gave up of r then error number -128
return text returned of r`;
export async function askKey(run: Ask = answerOf): Promise<string | undefined> {
	for (let note = ""; ; note = "That does not look like a key. ") {
		const { ok, out } = await run("/usr/bin/osascript", ["-e", WINDOW(note)]);
		if (!ok) return undefined;
		const key = out.trim();
		if (VALID.test(key)) return key;
	}
}
/** `security -i` exits 0 also when the save failed, so the item's own date says whether it was saved; the key is not read back.
 *  The key is only letters, digits, "-" and "_", so it cannot end the quoted word. */
export async function saveKey(key: string, { run = answerOf, item = ITEM, keychain = "" } = {}): Promise<boolean> {
	if (!VALID.test(key)) return false;
	const from = new Date().toISOString().replace(/[-:T]|\.\d+/g, ""); // 20261228101500Z, as the Keychain writes it
	await run(SECURITY, ["-i"], `add-generic-password -U ${item.join(" ")} -w "${key}"${keychain && ` ${keychain}`}\n`);
	const { ok, out } = await run(SECURITY, ["find-generic-password", ...item, ...(keychain ? [keychain] : [])], "");
	return ok && (/"mdat"<timedate>=\S+\s+"(\d{14}Z)/.exec(out)?.[1] ?? "") >= from;
}
type Op = "connect" | "disconnect";
async function piLogin(authPath: string, op: Op): Promise<void> {
	const { ModelRuntime } = await import("@earendil-works/pi-coding-agent"), pi = await ModelRuntime.create({ authPath, modelsPath: null, refreshOnCreate: false });
	if (op === "connect") await pi.login("opencode-go", "api_key", { prompt: async () => LOOKUP, notify: () => {} });
	else await pi.logout("opencode-go");
}
/** The exit code. Tests pass their own window, Keychain and login. */
export async function main(authPath: string, op: Op, o: { ask?: () => Promise<string | undefined>; save?: (key: string) => Promise<boolean>; login?: typeof piLogin; gatewayFile?: string } = {}): Promise<number> {
	const login = o.login ?? piLogin;
	if (op === "disconnect") { try { await login(authPath, op); return 0; } catch { return 5; } }
	const key = await (o.ask ?? askKey)();
	if (!key) return 1;
	if (!await (o.save ?? saveKey)(key)) return 4;
	try { await login(authPath, op); } catch { return 5; }
	let config = ""; try { config = readFileSync(o.gatewayFile ?? join(homedir(), ".cliproxy/config.yaml"), "utf8"); } catch { /* no gateway here */ }
	return hasGo(config) && !config.includes(key) ? 3 : 0;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	process.once("SIGTERM", () => { asking?.kill(); process.exit(1); }); // Cancel on the page closes the window too
	process.exitCode = await main(process.argv[2]!, process.argv[3] === "disconnect" ? "disconnect" : "connect");
}
