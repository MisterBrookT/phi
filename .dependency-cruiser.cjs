// Import boundaries (docs/code_quality.md), run by tests/flow-depcruise.test.mjs.
// brook 11-10: a plugin imports only itself and core/. Personal plugins live in their own repo (phi-personal).
// tools 2026-12-21: nothing inside plugins/remote was checked, so its folders grew imports both ways (session -> hub,
// transports -> hub). REMOTE lists, per folder, the other remote folders it may import; index.ts (the plugin's entry) may
// import all of them. Anything else is `remote-direction`. A new folder starts with none.
// `no-circular`: no import cycle between files. Today's findings of both are in tests/boundary-baseline.json, which only
// shrinks (scripts/checks.mjs, check `boundaries`).
const REMOTE = {
	hub: ["api", "session", "mac", "web", "transports", "preview", "files", "push"], // the hub wires the others together
	transports: ["web"], // the relay Worker serves the same page as the hub
	preview: ["files"],
	session: ["files", "api"], // api: what the page and a session both need to know; it imports nothing
	files: [], mac: ["api"], push: [], web: ["api"], api: [],
};
const inRemote = names => `^plugins/remote/(${names.join("|")})/`;
const remoteDirection = [
	...Object.entries(REMOTE).map(([from, to]) => ({ from: { path: inRemote([from]) }, to: { path: "^plugins/remote/", pathNot: inRemote([from, ...to]) } })),
	{ from: { path: "^plugins/remote/([^/]+)/", pathNot: inRemote(Object.keys(REMOTE)) }, to: { path: "^plugins/remote/", pathNot: "^plugins/remote/$1/" } },
].map(r => ({ name: "remote-direction", comment: "A folder of plugins/remote imports only the folders REMOTE allows it (.dependency-cruiser.cjs).", severity: "error", ...r }));

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
	forbidden: [
		...remoteDirection,
		{ name: "no-circular", comment: "No import cycle between files.", severity: "error", from: {}, to: { circular: true } },
		{
			name: "plugin-imports-plugin",
			comment: "A plugin imports only itself and core/; shared code lives in core (158ec69a).",
			// A lazy import() is allowed: the importer still loads alone and skips the feature when the other plugin is off.
			severity: "error",
			from: { path: "^plugins/([^/]+)/" },
			to: { path: "^plugins/([^/]+)/", pathNot: ["^plugins/core/", "^plugins/$1/"], dependencyTypesNot: ["dynamic-import"] },
		},
	],
	options: {
		includeOnly: "^(plugins|state)/",
		tsPreCompilationDeps: true,
		exclude: { path: "\\.d\\.ts$" },
	},
};
