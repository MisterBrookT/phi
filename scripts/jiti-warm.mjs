#!/usr/bin/env node
// brook 2026-12-21 (reload-cache, via tools): a session reloading onto a new release recompiled every extension: Pi loads
// extensions through jiti, whose transpile cache ($TMPDIR/jiti) is keyed by the file's full path, and each release is a
// new folder (measured at load ~15: 234 of 584 modules missed, 19 s cold vs 7-11 s warm; 84 s in one release at load 30).
// release.mjs runs this on the candidate before the flip, so no session pays it; then it prunes the cache.
//   node scripts/jiti-warm.mjs <release dir> [--keep <release dir>...]
//   warm: import every extension of the release and its packages through the release's own jiti, as Pi's loader does
//   prune: drop cache files older than PRUNE_DAYS (a release that is gone is never read again; a live one is touched),
//          except those of the installed packages' releases that still exist: pi-x releases on its own and may go days without one
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { packageRoots } from "../plugins/core/installed.ts";

export const PRUNE_DAYS = 1; // each release's warm touches what it uses; a rollback to an older one recompiles
const LOADER = "node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/loader.js";

/** The extension entry files of a release: its own package.json pi.extensions and those of its packages (subfolders with one). */
export function extensionFiles(rel) {
	const out = [], add = dir => { try { for (const e of JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).pi?.extensions ?? []) out.push(realpathSync(join(dir, e))); } catch { /* no package.json or no extensions */ } };
	add(rel);
	for (const d of readdirSync(rel, { withFileTypes: true })) if (d.isDirectory() && d.name !== "node_modules" && !d.name.startsWith(".") && existsSync(join(rel, d.name, "package.json"))) {
		try { if (JSON.parse(readFileSync(join(rel, d.name, "package.json"), "utf8")).pi) add(join(rel, d.name)); } catch { /* not a package */ }
	}
	return [...new Set(out)];
}

/** Import every extension through the release's jiti (fs cache on, as Pi's loader has it). -> {ms, files, hit, miss, used, cacheDir};
 *  `used` = the cache files read or written (from jiti's debug lines "[cache] [hit|store] <src> ~> <cache file>"). */
export async function warm(rel) {
	rel = realpathSync(rel);
	const loader = join(rel, LOADER), { createJiti } = createRequire(loader)("jiti");
	let hit = 0, miss = 0; const used = new Set();
	// jiti's debug lines go to console.log; only its [cache] lines count, the rest (transpile, native) is dropped.
	const log = console.log; console.log = (...a) => { const s = stripVTControlCharacters(a.join(" ")); if (!s.includes("[cache]")) return; if (s.includes("[hit]")) hit++; else if (s.includes("[miss]")) miss++; const m = / ~> (\S+)/.exec(s); if (m) used.add(m[1]); };
	const jiti = createJiti(loader, { moduleCache: false, debug: true }), files = extensionFiles(rel), t0 = Date.now();
	try { for (const f of files) { try { await jiti.import(f, { default: true }); } catch { /* an extension that fails here fails in Pi too; the release check says so */ } } }
	finally { console.log = log; }
	return { ms: Date.now() - t0, files: files.length, hit, miss, used: [...used], cacheDir: jiti.options?.fsCache };
}

/** The path hashes jiti puts in the cache file names (md5 of the full path, 8 characters) for every source file of the
 *  local packages Pi loads besides phi (warm() marks phi's own). A package in a `releases` folder counts with all releases there: each package deletes its old
 *  ones itself, so a folder that exists is live, running or a recent one. */
export function pathHashes(packages = packageRoots().slice(1)) {
	const out = new Set(), seen = new Set();
	const walk = d => {
		let real, entries; try { real = realpathSync(d); if (seen.has(real)) return; seen.add(real); entries = readdirSync(real, { withFileTypes: true }); } catch { return; }
		for (const e of entries) {
			const p = join(real, e.name);
			if (e.isDirectory() || e.name === "node_modules") walk(p); // node_modules is a link to a folder the releases share
			else if (/\.[mc]?[jt]sx?$/.test(e.name)) out.add(createHash("md5").update(p).digest("hex").slice(0, 8));
		}
	};
	for (const p of packages) {
		let dir; try { dir = realpathSync(p); } catch { continue; }
		walk(basename(dirname(dir)) === "releases" ? dirname(dir) : dir);
	}
	return out;
}

/** Delete cache files not used for `days` (jiti reads a hit, it does not touch it: warm() touches what it used),
 *  unless their path hash is in `keep`. -> removed count. */
export function prune(dir = join(tmpdir(), "jiti"), { days = PRUNE_DAYS, now = Date.now(), keep = new Set() } = {}) {
	let n = 0;
	let names = []; try { names = readdirSync(dir); } catch { return 0; }
	for (const f of names) { const p = join(dir, f); if (keep.has(/\.([0-9a-f]{8})\.[mc]jsx?$/.exec(f)?.[1])) continue; try { if (now - statSync(p).mtimeMs > days * 86_400_000) { rmSync(p, { force: true }); n++; } } catch { /* gone meanwhile */ } }
	return n;
}

/** Mark cache files as used now, so prune keeps the cache of a live release. */
export function touch(paths) { const t = new Date(); for (const p of paths) try { utimesSync(p, t, t); } catch { /* not there */ } }

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const rel = process.argv[2];
	if (!rel) { console.error("usage: jiti-warm.mjs <release dir>"); process.exit(2); }
	const r = await warm(rel);
	touch(r.used); // jiti does not touch a hit
	const removed = prune(r.cacheDir ?? join(tmpdir(), "jiti"), { keep: pathHashes() });
	console.log(`[jiti-warm] ${r.files} extensions in ${(r.ms / 1000).toFixed(1)} s: ${r.miss} compiled, ${r.hit} from cache; pruned ${removed} cache files older than ${PRUNE_DAYS} days`);
	process.exit(0);
}
