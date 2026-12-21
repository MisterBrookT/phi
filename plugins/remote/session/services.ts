import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { brookOnline } from "../../core/ask-timeout.ts";
import { computerVerbs, nativeCallText } from "../../core/tool-summary.ts";
import { configDefaults, readConfig } from "../../core/config.ts";
import { injectionMessage, injector } from "../../core/inject.ts";
import { installedConfig } from "../../core/installed-config.ts";
import { AUTO_KEY } from "../../core/model-auto.ts";
import { nativeComponent, nativeLine } from "../../core/native-text.ts";
import { kvDel, kvGet, kvSet, logAdd, logRead } from "../../core/phidb.ts";
import { setScreenPart } from "../../core/screen-state.ts";
import { registerMessageRenderer } from "../../core/shown-renderers.ts";
import { singleInterval, stopSingle } from "../../core/single-timer.ts";
import { withSpecialistExposure } from "../../core/tool-discovery.ts";
import { isOrderedWidget, setOrderedWidget } from "../../core/widget-order.ts";
import { phiHome } from "../../core/phi-home.ts";
import { reportCallbackError } from "../../core/stale.ts";
import { talkSend, talkSender } from "../../core/talk.ts";
import { takeTurnResume, TURN_RESUME_TEXT } from "../../core/turn-resume.ts";

/** Extensions ask on their Pi session bus, so they need neither the host package nor a shared module cache. */
export function registerServices(pi: ExtensionAPI): void {
	pi.events.on("phi:services:query", bag => {
		if (bag && typeof bag === "object") Object.assign(bag, {
			talkSend, talkSender, reportCallbackError, readConfig, phiHome,
			injector, injectionMessage, registerMessageRenderer, nativeComponent, nativeLine,
			isOrderedWidget, setOrderedWidget, setScreenPart, withSpecialistExposure,
			brookOnline, computerVerbs, nativeCallText,
			configDefaults, installedConfig: installedConfig.slice(), AUTO_KEY,
			kvGet, kvSet, kvDel, logAdd, logRead, singleInterval, stopSingle,
		});
	});

	// The host that interrupted the turn is responsible for resuming it, even if no job extension is installed.
	pi.on("session_start", (_event, ctx) => {
		if (takeTurnResume(ctx.sessionManager.getSessionId())) {
			pi.sendMessage({ customType: "phi-reload-resume", content: TURN_RESUME_TEXT, display: true }, { triggerTurn: true, deliverAs: "followUp" });
		}
	});
}
