// Import boundaries (docs/code_quality.md), run by tests/flow-depcruise.test.mjs.
// brook 11-10: a plugin imports only itself and core/. Personal plugins live in their own repo (phi-personal).
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
	forbidden: [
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
