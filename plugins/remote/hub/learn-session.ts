/**
 * brook 11-15: "add learn session, very specially, in ipad, just below the 4u. Use the book icon."
 * One fixed session: id "phi-learn", named "learn", in the home folder, with the learn skill loaded. It starts idle
 * (no first prompt, no automatic messages). Every list (Mac, iPad, iPhone) shows it right below 4u.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
export const LEARN_ID = "phi-learn";
/** Undefined when this Mac has no learn skill. */
export function learnSession(home = homedir()) {
	const skill = join(home, ".pi/agent/skills/learn");
	return existsSync(skill) ? { id: LEARN_ID, name: "learn", cwd: home, skill } : undefined;
}
