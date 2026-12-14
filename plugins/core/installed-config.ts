// The config parts of the installed plugins (each plugin folder's config.ts in every package Pi loads; core/installed.ts).
// core/config-schema.ts and core/config.ts merge their keys, knobs, model roles and defaults over the base ones;
// core/models.ts and core/fast-mode.ts read their catalogs and fast-mode providers.
import type { ConfigPart } from "./config-nodes.ts";
import { installed } from "./installed.ts";

export const installedConfig: ConfigPart[] = installed<ConfigPart>("config.ts", "config");
