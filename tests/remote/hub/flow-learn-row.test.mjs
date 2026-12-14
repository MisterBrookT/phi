// @area ui-phone @speed pr
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 11-15: "add learn session ... Use the book icon." brook 11-23 (sidebar v2): "4u and learn should not be special
// ad-hoc rows." "4u and learn are not special. Each is just a Pi session running a different agent." The phone has no learn
// entry; a running learn session is an ordinary row (flow-sidebar-v2.test.mjs). The hub keeps POST /api/learn: one idle start in ~.
import test from "node:test";
import assert from "node:assert/strict";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

test("launch command carries --skill and no prompt for learn", async () => {
	const { launchCommand } = await import("../../../plugins/core/launch.ts");
	const l = launchCommand("/Users/x", "1", false, { sessionId: "phi-learn", name: "learn", skill: "/Users/x/.pi/agent/skills/learn" });
	assert.match(l.args.at(-1), /--session-id 'phi-learn' --name 'learn' --skill '\/Users\/x\/\.pi\/agent\/skills\/learn'$/);
});