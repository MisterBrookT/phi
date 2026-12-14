#!/usr/bin/env node
// move-dir <from> <to>: the one way a script moves a data dir (brook 12-06: during the rename a plain mv put the
// old data dir INSIDE an existing ~/.phi). Refuses when the target exists, and when run from inside the dir it moves.
import { existsSync, realpathSync, renameSync } from "node:fs";
import { resolve, sep } from "node:path";

/** Why the move is refused, or undefined when it may go ahead. */
export function refuseMove(from, to, cwd = process.cwd()) {
	const src = resolve(from), dst = resolve(to);
	if (!existsSync(src)) return `${src} does not exist`;
	if (existsSync(dst)) return `${dst} exists; move or remove it first (mv would put ${src} inside it)`;
	const real = realpathSync(src), here = existsSync(cwd) ? realpathSync(cwd) : resolve(cwd);
	if (here === real || here.startsWith(real + sep)) return `run from outside ${src}: this process is inside the dir it moves`;
	if (dst.startsWith(src + sep)) return `${dst} is inside ${src}`;
	return undefined;
}
export function moveDir(from, to, cwd = process.cwd()) {
	const why = refuseMove(from, to, cwd);
	if (why) throw new Error(`move-dir refused: ${why}`);
	renameSync(resolve(from), resolve(to));
}
if (import.meta.url === `file://${process.argv[1]}`) {
	const [from, to] = process.argv.slice(2);
	if (!from || !to) { console.error("usage: move-dir <from> <to>"); process.exit(2); }
	try { moveDir(from, to); console.log(`moved ${from} -> ${to}`); } catch (e) { console.error(e.message); process.exit(1); }
}
