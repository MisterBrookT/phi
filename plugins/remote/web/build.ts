import { sessionRouteScript, pageRouteScript } from "../api/session-routes.ts";
// The phone page html: core shell + feature pieces (features.json).
import { body, foot, head } from "./core/shell.ts";
import contract from "./page-contract.json" with { type: "json" };
import features from "./features.json" with { type: "json" };
import { cssPieces, jsPieces } from "./pieces.ts";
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
const PLACES: Record<string, string> = contract.places;
/** The base pieces with each plugin piece placed right after the place (page-contract.json) or the base piece it names; an unknown `after` is an error. */
export function withPlugins(base: Piece[], extra: WebPiece[]): Piece[] {
	const out = [...base];
	for (const p of extra) {
		const after = PLACES[p.after] ?? p.after; let at = out.findIndex(x => x[1] === after);
		if (at < 0) throw new Error(`web piece ${p.file}: no base piece ${p.after}`);
		while (at + 1 < out.length && extra.some(e => e.file === out[at + 1][1])) at++;
		out.splice(at + 1, 0, [p.feature, p.file, p.text]);
	}
	return out;
}
export const allCss = withPlugins(cssPieces, installedWeb.flatMap(w => w.css));
export const allJs = withPlugins(jsPieces, installedWeb.flatMap(w => w.js));
export const buildPage = (sw: Switches = features) => {
	const join = (list: [string, string, string][]) => list.filter(([f]) => on(f, sw)).map(p => p[2]).join("");
	const stubs = Object.keys(offStubs).filter(f => !on(f, sw)).map(f => offStubs[f]).join("");
	return head + join(allCss) + body + pageRouteScript + "\n" + sessionRouteScript + "\n" + stubs + join(allJs) + foot;
};
export const remoteAppHtml = buildPage();
