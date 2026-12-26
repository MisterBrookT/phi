import { matchPageRoute } from "../api/session-routes.ts";
// Chat detail (brook 12-27, "a config that make it look like pi roam"): one value for all devices, config/settings.json `chat.detail`.
// POST /api/chat-detail {detail} saves it; the `chat-detail` event tells every open page, a page that connects, and also follows
// an edit of the file by hand.
import { singleInterval } from "../../core/single-timer.ts";
import type { HubPlugin } from "../../core/hub-plugin.ts";
import { readConfig, writeChatDetail } from "../../core/config.ts";

export const settingsRelayAllowed = (path: string, method: string) => path === "/api/chat-detail" && method === "POST";

export const settingsHub = (o: { tickMs?: number } = {}): HubPlugin => ctx => {
	const now = () => ({ detail: readConfig().chat.detail });
	let told = now().detail;
	const tell = () => { const s = now(); if (s.detail !== told) { told = s.detail; ctx.publish("chat-detail", s); } return s; };
	const timer = singleInterval("chat-detail", tell, o.tickMs ?? 2000);
	return {
		initial: () => [["chat-detail", now()]],
		close: () => clearInterval(timer),
		route(method, path, body) {
			if (!matchPageRoute("postChatDetail", method, path)) return undefined;
			return (async () => {
				const b = await body();
				try { writeChatDetail(b?.detail); } catch (e) { return { status: 400, body: { error: (e as Error).message } }; }
				return { status: 200, body: tell() };
			})();
		},
	};
};
