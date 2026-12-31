// The phone-page pieces of the installed plugins (each plugin folder's web.ts in every package Pi loads; core/installed.ts).
// The relay Worker has no file system: scripts/deploy-relay.mjs writes the same list as static imports and bundles that
// file in place of this one (package.json imports `#installed-web`, wrangler --alias).
import type { WebPieces } from "../../core/hub-plugin.ts";
import { installed } from "../../core/installed.ts";

export const installedWeb: WebPieces[] = installed<WebPieces>("web.ts", "web").filter(p => !p.css.some(c => c.feature === "board"));
