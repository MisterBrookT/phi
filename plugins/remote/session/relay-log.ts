import { appendFileSync, existsSync, renameSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

/** One line per relay state change, so "Mac is not connected" on the phone can be checked later. */
export const relayLog = (tokenPath: string) => (state: string) => {
  try {
    const file = join(dirname(tokenPath), "relay.log");
    if (existsSync(file) && statSync(file).size > 200_000) renameSync(file, file + ".1");
    appendFileSync(file, `${new Date().toISOString()} pid=${process.pid} ${state}\n`);
  } catch {}
};
