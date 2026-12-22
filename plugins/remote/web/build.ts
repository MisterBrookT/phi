import { sessionRouteScript, pageRouteScript } from "../api/session-routes.ts";
// The phone page html: core shell + feature pieces (features.json).
import { body, foot, head } from "./core/shell.ts";
import * as v2 from "./term/shell.ts";
import features from "./features.json" with { type: "json" };
import { cssPieces, jsPieces, v2CssPieces, v2JsPieces } from "./pieces.ts";
import type { WebPiece } from "../../core/hub-plugin.ts";
import { installedWeb } from "#installed-web";

// Joins the phone page pieces into the one HTML string the hub and relay serve. Order matters (CSS cascade, globals).
// Core is always in; a feature (features/<name>/) is in unless features.json sets it to false. Experiments are features/exp-*.
export type Switches = Record<string, boolean>;
const on = (feature: string, sw: Switches = features) => feature === "core" || sw[feature] !== false;
// What core and other features call into an experiment. When it is off these quiet stand-ins take its place (only then, so the default page is unchanged).
const offStubs: Record<string, string> = {
	"exp-doodle": "const waitDoodle=()=>'';\n",
};
type Piece = [string, string, string];
/** The base pieces with each plugin piece placed right after the base piece it names; an unknown `after` is an error. */
export function withPlugins(base: Piece[], extra: WebPiece[]): Piece[] {
	const out = [...base];
	for (const p of extra) {
		let at = out.findIndex(x => x[1] === p.after);
		if (at < 0) throw new Error(`web piece ${p.file}: no base piece ${p.after}`);
		while (at + 1 < out.length && extra.some(e => e.file === out[at + 1][1])) at++;
		out.splice(at + 1, 0, [p.feature, p.file, p.text]);
	}
	return out;
}
/** The plugin pieces for today's page: all but those naming a piece only the new page has (term/script/*); an unknown
 *  `after` stays, so withPlugins still reports it. */
export const v1Pieces = (extra: WebPiece[], v1: Piece[], v2: Piece[]) => extra.filter(p => v1.some(b => b[1] === p.after) || !v2.some(b => b[1] === p.after));
export const allCss = withPlugins(cssPieces, v1Pieces(installedWeb.flatMap(w => w.css), cssPieces, v2CssPieces));
export const allJs = withPlugins(jsPieces, v1Pieces(installedWeb.flatMap(w => w.js), jsPieces, v2JsPieces));
export const buildPage = (sw: Switches = features) => {
	const join = (list: [string, string, string][]) => list.filter(([f]) => on(f, sw)).map(p => p[2]).join("");
	const stubs = Object.keys(offStubs).filter(f => !on(f, sw)).map(f => offStubs[f]).join("");
	return head + join(allCss) + body + pageRouteScript + "\n" + sessionRouteScript + "\n" + stubs + join(allJs) + foot;
};
export const remoteAppHtml = buildPage();
// The new page (brook 12-12, docs/page-plugins.md): the frame and its tab kinds, served at /v2/ and at / when the device's
// "New page" switch (or config knobs.page.v2) is on. Installed plugin pieces join it through the same `after` names.
const v2Css = withPlugins(v2CssPieces, installedWeb.flatMap(w => w.css).filter(p => v2CssPieces.some(b => b[1] === p.after)));
const v2Js = withPlugins(v2JsPieces, installedWeb.flatMap(w => w.js).filter(p => v2JsPieces.some(b => b[1] === p.after)));
const join = (list: Piece[], sw: Switches) => list.filter(([f]) => on(f, sw)).map(p => p[2]).join("");
export const remoteV2Html = v2.head.replace('<html lang="en">', '<html lang="en" data-page="v2">') + join(v2Css, features) + v2.body + pageRouteScript + "\n" + sessionRouteScript + "\n" + join(v2Js, features) + v2.foot;
/** Which page a request for / gets: the device's cookie phiPage (v1|v2) wins, else the config default. */
export function pageFor(cookie: string | undefined, v2Default: boolean): "v1" | "v2" {
	const c = /(?:^|;\s*)phiPage=(v1|v2)\b/.exec(cookie ?? "")?.[1];
	return c === "v1" || c === "v2" ? c : v2Default ? "v2" : "v1";
}
