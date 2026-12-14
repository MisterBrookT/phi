/**
 * brook 11-15: "add learn session, very specially, in ipad, just below the 4u. Use the book icon."
 * One fixed session: id "phi-learn", named "learn", in the home folder, with the learn skill loaded. It starts idle
 * (no first prompt, no automatic messages). Every list (Mac, iPad, iPhone) shows it right below 4u.
 */
import { homedir } from "node:os";
import { join } from "node:path";
export const LEARN_ID = "phi-learn";
export const learnSession = (home = homedir()) => ({ id: LEARN_ID, name: "learn", cwd: home, skill: join(home, ".pi/agent/skills/learn") });
