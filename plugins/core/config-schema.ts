// brook 12-06 (handoff "routing + config", PR 2): one schema for ~/.phi/config.json. Every key, its type, its fixed value
// set and a plain description live here; plugins add theirs through config parts (plugins/core/installed-config.ts). The
// base defaults live in config-defaults.json (checked against this schema by
// tests/core/config-schema.test.mjs); the docs table in docs/data-model.md is printed from it (scripts/config-docs.mjs).
// Rule: a wrong value, or an unknown key inside a known one, is refused with its path named; a missing key takes the default.
// Where plugins add keys (top level, knobs, models) an unknown key is kept and reported: its plugin may not be installed.

import { list, obj, open, oneOf, num, bool, str, want, type Node } from "./config-nodes.ts";
import { installedConfig } from "./installed-config.ts";

export const PLACES = ["talk", "waits", "health", "jobs"] as const;
/** Model roles: each installed part names its own (with its default). */
export const ROLES: string[] = installedConfig.flatMap(p => Object.keys(p.roles ?? {}));
const model = (role: string) => obj({
	provider: str(/^[a-z][a-z0-9-]*$/, "provider name", "the Pi provider that serves it"),
	family: str(/^[a-z]+$/, "family", "the model family (opus, sonnet, haiku, sol, luna, ...)"),
	version: str(/^(newest|[a-z0-9][a-z0-9.-]*)$/, "\"newest\" or a model id", "\"newest\" = the highest version of the family in Pi's catalog, or one model id"),
}, `the model for ${role}`, true);
const unit = (n: Node): Node => ({ ...n, unit: true } as Node);

export const SCHEMA = open({
	knobs: open({
		ui: obj({
			aboveInput: list(oneOf(PLACES, "a status item"), "shown in the row above the input, where Thinking shows", { unique: true }),
			footer: list(oneOf(PLACES, "a status item"), "shown on the footer line", { unique: true }),
		}),
		reload: obj({ afterDeploy: oneOf(["idle", "now", "off"], "after new Phi code: idle = each session reloads when its turn ends, now = right away even mid-turn, off = only by hand") }),
		...Object.fromEntries(installedConfig.flatMap(p => Object.entries(p.knobs ?? {}))),
	}),
	models: open(Object.fromEntries(ROLES.map(r => [r, unit(model(r))]))),
	accounts: list(obj({
		id: str(/^[a-z0-9][a-z0-9_-]{0,39}$/i, "id", "the account id"),
		label: str(/^.{1,80}$/, "text", "the name shown (absent = the id)"),
		email: str(/^[^@\s]+@[^@\s]+$/, "email", "the login it must be signed in as"),
		provider: oneOf(["claude", "codex"], "which login family (absent = claude)"),
		configDir: str(/^\S/, "path", "Claude Code config dir (CLAUDE_CONFIG_DIR)"),
		dir: str(/^\S/, "path", "Codex home (CODEX_HOME)"),
		disabled: bool("true = not routed"),
	}), "the logins Phi routes across; one left out is not routed (Settings > Accounts and pi-x's accounts-cli edit it)"),
	remote: obj({
		transports: list(oneOf(["cloudflare", "tailscale"], "a phone transport"), "the enabled phone transports in order, the first is the primary (docs/method/remote.md)", { unique: true }),
		cloudflare: obj({ origin: str(/^https:\/\/[^/?#\s]+\/?$/, "https://host", "the relay Worker origin; absent = cloudflare cannot start or pair") }),
		tailscale: obj({
			socket: str(/^\//, "absolute path", "the tailscale CLI socket (absent = $TAILSCALE_SOCKET, else ~/.local/share/tailscaled/sock)"),
			owner: str(/^[^@\s]+@[^@\s]+$/, "login", "the Tailscale login trusted without the token (absent = the Self user)"),
		}),
		theme: obj({
			light: str(/^[a-z0-9-]+$/, "theme name", "the theme Auto uses on a light device (plugins/remote/web/themes/*.ottytheme)"),
			dark: str(/^[a-z0-9-]+$/, "theme name", "the theme Auto uses on a dark device"),
		}),
	}),
	sleep: obj({
		on: bool("true = a session unused for a while ends its process, stays in the list, and wakes when needed (docs/architecture.md)"),
		minutes: num(5, 1440, "unused for this long, a session may sleep", true),
		only: list(str(/^.{1,100}$/, "session name or id", "a session"), "only these may sleep (empty = every session)", { unique: true }),
	}),
	sessions: obj({ perFolder: num(0, 100, "sessions a folder may have before a new one there is refused (0 = no limit); subagents do not count", true) }),
	density: oneOf(["concise", "verbose"], "the chat on all devices: concise = the steps between two texts are one line, verbose = every step with its output"),
	lightHistory: bool("true = a Pi the hub starts keeps the long texts of its session on disk and reads them when asked (plugins/core/light-history.ts)"),
	lightHistoryOnly: list(str(/^.{1,100}$/, "session name or id", "a session"), "these have light history from their next start, also while lightHistory is false", { unique: true }),
	// brook 12-13 (inspector PR 3): the inspector's tabs, each an ordered list of section keys (sections are code; a key no
	// installed plugin draws is skipped on the page).
	inspector: obj({
		cron: obj({
			running: bool("show running cron jobs in the inspector"),
			finished: bool("show finished cron jobs in the inspector"),
		}),
		tabs: list(obj({
			name: str(/^.{1,40}$/, "text", "the tab name shown in the picker"),
			icon: str(/^[a-z][a-z0-9-]{0,30}$/, "icon name", "the tab icon (info, folder, list, bolt, star, bell, doc, check)"),
			sections: list(str(/^[a-z][a-z0-9-]{0,40}$/, "section key", "a section key (info, helpers, cron, todo, files, or a plugin's)"), "the sections shown, in order"),
		}), "the inspector tabs in order; the first is the default", { min: 1 }),
	}),
	// open: a config written for an older release may still hold its waits (everyMin, night, ...).
	release: open({
		packages: list(obj({
			name: str(/^[a-z][a-z0-9-]{0,39}$/, "folder name", "the folder in the release (~/.phi/live/<name>)"),
			repo: str(/^\S+$/, "git url", "the package's git repo; its main is released with the base"),
		}), "Pi packages released with the base at their main's sha, each checked in the same chain check (scripts/release.mjs)"),
		comparePackage: bool("after each release, download GitHub's package of the same tree and compare it with the Mac's own build (scripts/release-compare.mjs)"),
		follow: oneOf(["main", "live"], "what this Mac runs: main = every merge, live = only published versions (scripts/publish.mjs)"),
		publishers: list(str(/^.{1,100}$/, "session name", "a session"), "the sessions that may publish a version (empty = none)", { unique: true }),
		pairCheck: list(str(/^.{1,300}$/, "text", "a command or one argument"), "the command that tests a phi version together with the live add-on; it gets the version's folder as its last argument (scripts/pair-check.mjs; empty = off)"),
		alerts: obj({
			on: bool("phi tells you when a release or its nightly goes wrong (plugins/remote/hub/release-alerts.ts)"),
			session: str(/^.{0,100}$/, "session name or id", "the session that is told; empty, or not running = the phones"),
		}),
		loadPerCpu: num(0.5, 20, "no flip, and the watch does not judge, while the 1-min load average is over this x the CPU count"),
	}),
	...Object.fromEntries(installedConfig.flatMap(p => Object.entries(p.fields ?? {}))),
});

/** Every leaf path with its node, in schema order (list items count as their list). */
export function leaves(n: Node = SCHEMA, path = ""): { path: string; node: Node }[] {
	if (n.t !== "obj" || n.unit) return [{ path, node: n }];
	return Object.entries(n.fields).flatMap(([k, f]) => leaves(f, path ? `${path}.${k}` : k));
}

/** The markdown table of every key: path, value set, default, what it does. */
export function docsTable(defaults: unknown): string {
	const get = (p: string) => p.split(".").reduce<any>((o, k) => o?.[k], defaults);
	const rows = leaves().flatMap(({ path, node }) => {
		if (node.t === "list" && node.of.t === "obj") return leaves(node.of).map(l => ({ path: `${path}[].${l.path}`, node: l.node, def: undefined, what: l.node.t === "obj" ? "" : (l.node as any).what }));
		const def = get(path);
		return [{ path, node, def, what: node.t === "obj" && node.unit ? `${node.what}: ${Object.entries(node.fields).map(([k, f]) => `${k} = ${(f as any).what}`).join("; ")}` : (node as any).what }];
	});
	const cell = (s: string) => s.replace(/\|/g, "\\|");
	return ["| key | value | default | what |", "|---|---|---|---|",
		...rows.map(r => `| \`${r.path}\` | ${cell(want(r.node))} | ${r.def === undefined ? "absent" : `\`${cell(JSON.stringify(r.def))}\``} | ${cell(r.what ?? "")} |`)].join("\n");
}
