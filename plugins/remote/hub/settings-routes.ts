import { matchPageRoute } from "../api/session-routes.ts";
// Density (brook 12-27, "a config that make it look like pi roam"): one value for all devices, config/settings.json `density`.
// POST /api/density {density} saves it; the `density` event tells every open page, a page that connects, and also follows
// an edit of the file by hand.
import { singleInterval } from "../../core/single-timer.ts";
import type { HubPlugin } from "../../core/hub-plugin.ts";
import { readConfig, writeDensity } from "../../core/config.ts";

export const settingsRelayAllowed = (path: string, method: string) => path === "/api/density" && method === "POST";

export const settingsHub = (o: { tickMs?: number } = {}): HubPlugin => ctx => {
	const now = () => ({ density: readConfig().density });
	let told = now().density;
	const tell = () => { const s = now(); if (s.density !== told) { told = s.density; ctx.publish("density", s); } return s; };
	const timer = singleInterval("density", tell, o.tickMs ?? 2000);
	return {
		initial: () => [["density", now()]],
		close: () => clearInterval(timer),
		route(method, path, body) {
			if (!matchPageRoute("postDensity", method, path)) return undefined;
			return (async () => {
				const b = await body();
				try { writeDensity(b?.density); } catch (e) { return { status: 400, body: { error: (e as Error).message } }; }
				return { status: 200, body: tell() };
			})();
		},
	};
};
