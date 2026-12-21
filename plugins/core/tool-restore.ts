/**
 * `/tool restore <name...>`: turn named default tools back on for this session only.
 *
 * A resumed session replays its own record of which tools were declared, so a tool that was missing
 * when the record was written stays missing after a release adds or renames it. This puts the named
 * ones back without touching anything else:
 *   - session only: it calls `pi.setActiveTools`, never writes shared settings or the session;
 *   - additive: every other active tool stays as it is;
 *   - a tool the user turned off or set to auto in /tool is not restored;
 *   - a tool that is not on by default (on demand, optional built-ins) is not restored;
 *   - a role's allowlist still limits it, and when the role cannot be checked nothing is enabled.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { sessionRole } from "./session-parent.ts";
import { defaultToolMode, toolChoice } from "./tool-panel.ts";
import type { Overrides } from "./tool-overrides.ts";

/**
 * Event a roles extension answers, synchronously, with the role it has applied to this session:
 * `role` (its name, "pi" for none) and `tools` (the allowlist, or `null` when the role limits nothing).
 * Unanswered, or answered for another role than the session's, means the limits are unknown.
 */
export const ROLE_TOOLS_QUERY = "phi:role-tools:query";

interface RoleQuery { role?: string; tools?: string[] | null }
type Entries = Parameters<typeof sessionRole>[0];

export interface RestoreInput {
	pi: Pick<ExtensionAPI, "events" | "getAllTools" | "getActiveTools" | "setActiveTools">;
	entries: Entries;
	names: string[];
	overrides: Overrides;
	env?: NodeJS.ProcessEnv;
}
export interface RestoreResult {
	/** Set when nothing was enabled because the role's limits cannot be checked. */
	stopped?: string;
	restored: string[];
	skipped: { name: string; why: string }[];
	role?: string;
}

/** The role's allowlist: undefined = no limit, an array = limited; throws when it cannot be checked. */
function roleLimit(pi: RestoreInput["pi"], role: string | undefined, env: NodeJS.ProcessEnv): string[] | undefined {
	const plain = !role || role === "pi";
	// A subagent child or a session that still carries an unconsumed PHI_AGENT has a role this process did not resolve.
	const unresolved = !!env.PHI_AGENT?.trim() || env.PI_SUBAGENT_CHILD === "1" || !!env.PHI_RUN?.trim();
	if (plain && !unresolved) return undefined;
	const query: RoleQuery = {};
	pi.events.emit(ROLE_TOOLS_QUERY, query);
	if (query.tools === undefined || (query.role ?? "pi") !== (role ?? "pi")) throw new Error(`the limits of ${role ? `role ${role}` : "this session"} cannot be checked (no roles extension reported it), so nothing was restored`);
	return query.tools ?? undefined;
}

export function restoreTools({ pi, entries, names, overrides, env = process.env }: RestoreInput): RestoreResult {
	const role = sessionRole(entries, undefined);
	const result: RestoreResult = { restored: [], skipped: [], role };
	let limit: string[] | undefined;
	try {
		limit = roleLimit(pi, role, env);
	} catch (error) {
		return { ...result, stopped: (error as Error).message };
	}
	const known = new Set(pi.getAllTools().map(tool => tool.name));
	const active = new Set(pi.getActiveTools());
	for (const name of new Set(names)) {
		const choice = toolChoice(name, overrides);
		const why = !known.has(name) ? "not registered"
			: choice === false ? "turned off in /tool"
			: choice === "auto" ? "set to auto in /tool"
			: limit && !limit.includes(name) ? `not allowed by role ${role}`
			: choice !== true && defaultToolMode(name) !== "on" ? "not on by default"
			: undefined;
		if (why) result.skipped.push({ name, why });
		else if (!active.has(name)) result.restored.push(name);
	}
	if (result.restored.length) pi.setActiveTools([...pi.getActiveTools(), ...result.restored]);
	return result;
}
