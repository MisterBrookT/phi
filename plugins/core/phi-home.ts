// brook 2026-12-15: under `node --test` a missing PHI_HOME fails loudly instead of falling back to this Mac's real ~/.phi.
// The one resolver for the phi home: PHI_HOME, else (outside tests) ~/.phi.
import { homedir } from "node:os";
import { join } from "node:path";

export function phiHome(env: NodeJS.ProcessEnv = process.env): string {
	if (env.PHI_HOME) return env.PHI_HOME;
	if (env.NODE_TEST_CONTEXT) throw new Error("PHI_HOME is not set under node --test: load tests/helpers/hermetic.mjs (node --import) or set PHI_HOME");
	return join(homedir(), ".phi");
}
