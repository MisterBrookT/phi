// The one resolver for the phi home: PHI_HOME, else ~/.phi (tests get a temp HOME and PHI_HOME from tests/helpers/hermetic.mjs).
import { homedir } from "node:os";
import { join } from "node:path";

export function phiHome(env: NodeJS.ProcessEnv = process.env): string {
	if (env.PHI_HOME) return env.PHI_HOME;
	return join(homedir(), ".phi");
}
