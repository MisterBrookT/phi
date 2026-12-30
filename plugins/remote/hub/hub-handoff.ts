// brook 11-17 ("my iphone now says reconnecting.. i mean switch without any feeling such as within 1 s"): the hub restarted
// on every plugins/ change (68 times that day), and each restart dropped the phone link 5-60 s. Two fixes:
// - hubCodeVersion: only code the hub process loads counts (its import graph), not phone-page or session-only files.
// - the handoff itself (a new worker loads, takes the port, its relay sockets replace the old ones, then the old stops) is
//   the supervisor's, apps/phi-hub (Rust, phi-perf 12-20).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { packageRoots, pluginFiles } from "../../core/installed.ts";

const importRe = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g;

/** Every local file reachable from entry through static and literal dynamic imports, minus those skip() drops. */
export function hubModules(entry: string, skip: (path: string) => boolean = () => false): string[] {
	// The hub service also loads every plugins/<name>/hub.ts it finds (hub-service.ts hubEntries), here and in the
	// installed packages (core/installed.ts).
	const root = join(dirname(resolve(entry)), "../../..");
	// and calls their api.ts (core/addon-api.ts).
	const roots = [root, ...packageRoots().slice(1)], found = [...pluginFiles("hub.ts", roots), ...pluginFiles("api.ts", roots)];
	const seen = new Set<string>(), todo = [resolve(entry), ...found];
	while (todo.length) {
		const f = todo.pop()!;
		if (seen.has(f) || skip(f)) continue;
		seen.add(f);
		let src = "";
		try { src = readFileSync(f, "utf8"); } catch { continue; }
		for (const m of src.matchAll(importRe)) todo.push(resolve(dirname(f), m[1]));
	}
	return [...seen].sort();
}

/** Content hash of the hub's own modules. plugins/remote/web/ (the phone page, served by the relay Worker) is left out. */
export function hubCodeVersion(root: string, entry = join(root, "plugins/remote/hub/hub-service.ts")): string {
	const web = join(root, "plugins/remote/web") + sep, h = createHash("sha256");
	for (const f of hubModules(entry, p => p.startsWith(web))) {
		h.update(relative(root, f) + "\0");
		try { h.update(readFileSync(f)); } catch { h.update("missing"); }
	}
	return h.digest("hex");
}
