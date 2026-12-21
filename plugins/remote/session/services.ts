import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readConfig } from "../../core/config.ts";
import { phiHome } from "../../core/phi-home.ts";
import { reportCallbackError } from "../../core/stale.ts";
import { talkSend, talkSender } from "../../core/talk.ts";
import { takeTurnResume, TURN_RESUME_TEXT } from "../../core/turn-resume.ts";

/** Extensions ask on their Pi session bus, so they need neither the host package nor a shared module cache. */
export function registerServices(pi: ExtensionAPI): void {
	pi.events.on("phi:services:query", bag => {
		if (bag && typeof bag === "object") Object.assign(bag, { talkSend, talkSender, reportCallbackError, readConfig, phiHome });
	});

	// The host that interrupted the turn is responsible for resuming it, even if no job extension is installed.
	pi.on("session_start", (_event, ctx) => {
		if (takeTurnResume(ctx.sessionManager.getSessionId())) {
			pi.sendMessage({ customType: "phi-reload-resume", content: TURN_RESUME_TEXT, display: true }, { triggerTurn: true, deliverAs: "followUp" });
		}
	});
}
