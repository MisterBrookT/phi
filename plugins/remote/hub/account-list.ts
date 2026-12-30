// phi's side of the account list (hub/accounts.ts): the add-on's when it has the functions, else ~/.phi/config.json `accounts`. Only the list and a new, empty folder: a login, its Keychain
// item and its folder are never copied, moved or deleted. Each change reads the file again and writes it in one go.
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { addonApi } from "../../core/addon-api.ts";
import { readConfig, writeAccounts, type AccountEntry } from "../../core/config.ts";
import type { Login } from "./account-signin.ts";

interface Api { accountList(): AccountEntry[]; updateAccountList(fn: (now: AccountEntry[]) => AccountEntry[] | undefined): unknown }
const api = () => addonApi<Api>("account", ["accountList", "updateAccountList"]);
const accountList = (): AccountEntry[] => api()?.accountList() ?? readConfig().accounts;
/** `fn` only computes, from what is stored now: the new list, or undefined for no change. */
function update(fn: (now: AccountEntry[]) => AccountEntry[] | undefined): void {
	const theirs = api();
	if (theirs) { theirs.updateAccountList(fn); return; }
	const next = fn(readConfig().accounts);
	if (next) writeAccounts(next);
}

/** Ids of logins that are not in the list: Google's and OpenCode Go. */
const RESERVED = ["google-agy", "opencode-go"];
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
type Provider = NonNullable<AccountEntry["provider"]>;
const folder = (provider: Provider, id: string) => join(homedir(), `.${provider}-${id}`);

export const providerOf = (a: Login): string => a.provider ?? "claude";
export const findAccount = (id: string): AccountEntry | undefined => accountList().find(a => a.id === id);

/** A folder that exists is not taken: it may hold a login that something else uses. */
function freeId(provider: Provider, name: string, list: AccountEntry[]): string {
	const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || provider;
	for (let n = 1; ; n++) { const id = n === 1 ? base : `${base}-${n}`; if (!list.some(a => same(a.id, id)) && !RESERVED.includes(id) && !existsSync(folder(provider, id))) return id; }
}
/** A new account, signed out: its id, or why not (then nothing changed). */
export function addAccount(provider: Provider, name: string): { id: string } | { error: string } {
	const label = name.trim().replace(/\s+/g, " "), list = accountList();
	if (!label) return { error: "Give the account a name" };
	if (label.length > 40 || /\p{Cc}/u.test(label)) return { error: "Use a name of at most 40 characters" };
	if (list.some(a => same(a.label, label) || same(a.id, label))) return { error: `There is already an account named ${label}` };
	const id = freeId(provider, label, list), dir = folder(provider, id);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	update(now => [...now, { id, label, provider, ...(provider === "claude" ? { configDir: dir } : { dir }) }]);
	return { id };
}
/** ~/.codex is the ChatGPT app's too, and signing in there would change its login: a Codex account that has no folder of its own gets a new, empty
 *  one before it signs in (brook 12-19: the app had put another account into ours). */
export function withOwnFolder(a: Login): Login {
	if (a.provider !== "codex" || a.dir && resolve(a.dir) !== resolve(homedir(), ".codex")) return a;
	const own = { ...a, dir: folder("codex", a.id) };
	mkdirSync(own.dir, { recursive: true, mode: 0o700 });
	update(now => now.map(x => x.id === a.id ? { ...x, dir: own.dir } : x));
	return own;
}
export const removeAccount = (id: string): void => { update(now => now.filter(a => a.id !== id)); };
/** The first sign-in that passed says which email the account needs from then on. */
export function pinEmail(id: string, email: string | undefined): void {
	if (email) update(now => now.some(a => a.id === id && !a.email) ? now.map(a => a.id === id ? { ...a, email } : a) : undefined);
}
