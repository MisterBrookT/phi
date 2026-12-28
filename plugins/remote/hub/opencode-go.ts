// OpenCode Go in Settings > Accounts, the first account phi manages itself (brook 2026-12-28; hub/accounts.ts puts it in the list). It is one API key,
// so its sign-in is a window on the Mac (opencode-go-key.ts) and no page ever has a field for it. The one record of it is Pi's own auth.json: a
// command that reads the key from the Keychain, for the provider opencode-go alone. OPENCODE_API_KEY is never set: it would also switch on
// OpenCode's pay-as-you-go provider. The Keychain keeps the key out of files and logs; it does not keep it from other programs of the same user.
import { execFile } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { kvGet, kvSet } from "../../core/phidb.ts";
import { agentHome } from "../../core/phi-home.ts";
import { quiet, quietly } from "../../core/stale.ts";
import { FIND, hasGo, LOOKUP } from "./opencode-go-key.ts";

export const GO = "opencode-go";
const PROVIDER = "opencode", NAME = "OpenCode Go", NOT_THERE = 44;
/** The window closes itself after 10 min. */
const WINDOW_MS = 13 * 60_000, SHORT_MS = 30_000;
type Run = (cmd: string, args: string[], o: { timeout: number; signal?: AbortSignal }) => Promise<number>;
const runCommand: Run = (cmd, args, o) => new Promise(done => { execFile(cmd, args, o, quietly(e => done(!e ? 0 : typeof e.code === "number" ? e.code : 1))); });
const WHY: Record<number, string> = { 1: "No key was given.", 4: "The Keychain did not take the key. Nothing was changed.", 5: "The key is saved, but Pi could not be set up to use it. Try again." };

/** Port 8318 keeps its own copy of the key in its config, which phi never changes. `old`: another key was saved here since;
 *  `kept`: Pi stopped using it. It holds until that file changes. */
const GATEWAY = { old: "The gateway on port 8318 still has another key. Put the new one in its config too.", kept: "The gateway on port 8318 still has its own copy of the OpenCode Go key." };
type Warned = { what: keyof typeof GATEWAY; mtime: number };
const WARNED = "opencode-go-gateway";

export interface GoOptions { run?: Run; gatewayFile?: string }
export function openCodeGo(o: GoOptions = {}) {
	const run = o.run ?? runCommand, gatewayFile = o.gatewayFile ?? join(homedir(), ".cliproxy/config.yaml"), authPath = () => join(agentHome(), "auth.json");
	const program = (op: string, timeout: number, signal?: AbortSignal) => run(process.execPath, [fileURLToPath(new URL("./opencode-go-key.ts", import.meta.url)), authPath(), op], { timeout, signal });
	const entry = () => { try { return (JSON.parse(readFileSync(authPath(), "utf8")) as Record<string, { key?: unknown } | undefined>)[GO]; } catch { return undefined; } };
	const changedAt = () => { try { return statSync(gatewayFile).mtimeMs; } catch { return 0; } };
	const gatewayHasGo = () => { try { return hasGo(readFileSync(gatewayFile, "utf8")); } catch { return false; } };
	const warn = (what?: Warned["what"]) => { kvSet(WARNED, what ? { what, mtime: changedAt() } : null); };
	const notes = () => { const w = kvGet<Warned | null>(WARNED, null); return w && w.mtime === changedAt() && GATEWAY[w.what] ? [{ provider: PROVIDER, text: GATEWAY[w.what] }] : []; };

	let signin: { step: "open" | "done" | "failed"; error?: string; stop: AbortController } | undefined;
	/** Pi's entry, and whether the key it reads is there (without -w: the key itself is not read). */
	async function row() {
		const e = entry(), signingIn = signin?.step === "open", base = { id: GO, label: NAME, provider: PROVIDER, signingIn };
		if (!e) return undefined;
		if (e.key !== LOOKUP) return { ...base, status: "unknown", text: "Set up in Pi, not here", act: false };
		return await run("/usr/bin/security", FIND, { timeout: 3_000 }) === NOT_THERE ? { ...base, status: "signedOut", text: "The key is gone from the Keychain", act: true } : { ...base, status: "unknown", text: "Key saved", act: false };
	}
	return {
		/** The list of the other accounts with Go's row, its place under Add account, and what 8318 still has. */
		async with(list: Record<string, unknown>): Promise<Record<string, unknown>> {
			const own = await row(), of = (k: string) => Array.isArray(list[k]) ? list[k] as unknown[] : [], said = notes();
			return { ...list, accounts: [...of("accounts"), ...(own ? [own] : [])],
				providers: [...of("providers"), ...(own?.act ? [{ provider: PROVIDER, name: NAME, status: "signedOut", text: "No key", act: true, out: 1 }] : [])],
				// `window`: no name to give, a window on the Mac asks for the key
				add: [...of("add"), ...(own ? [] : [{ provider: PROVIDER, name: NAME, window: true }])], ...(said.length ? { notes: said } : {}) };
		},
		provider: PROVIDER,
		/** Pi stops using it; the key stays in the Keychain. What went wrong, or undefined. */
		async remove(): Promise<string | undefined> {
			this.cancel();
			if (entry() && await program("disconnect", SHORT_MS) !== 0) return "Pi could not remove it. Try again.";
			signin = undefined; warn(gatewayHasGo() ? "kept" : undefined);
			return undefined;
		},
		/** Opens the window; a second click or a second device joins it. */
		start(): { created: boolean } {
			if (signin?.step === "open") return { created: false };
			const mine = signin = { step: "open", stop: new AbortController() } as NonNullable<typeof signin>;
			void quiet(async () => {
				const code = await program("connect", WINDOW_MS, mine.stop.signal).catch(() => 1);
				if (mine.stop.signal.aborted) return;
				const ok = code === 0 || code === 3;
				if (ok) warn(code === 3 ? "old" : undefined);
				mine.step = ok ? "done" : "failed"; if (!ok) mine.error = WHY[code] ?? "The window could not be opened.";
			});
			return { created: true };
		},
		status: () => ({ step: signin?.step ?? "none", paste: false, ...(signin?.step === "open" ? { window: true } : {}), ...(signin?.error ? { error: signin.error } : {}) }),
		/** Closes the window; whatever Pi had before stays. */
		cancel(): void { if (signin?.step === "open") { signin.stop.abort(); signin = undefined; } },
	};
}
