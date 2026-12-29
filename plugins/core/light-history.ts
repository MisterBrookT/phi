// Light history (brook 2026-12-28, "keep a light index of every entry in memory, read a body from disk only when asked"): a
// preload (`node --import`) for a Pi that opens a long session. Pi keeps every entry in memory; here each entry stays a real
// object with all its fields, but a string over MIN characters is a getter that reads it from disk when asked.
// - Only strings are lazy: ids, roles, usage, block types and small data stay in memory, so a loop over all entries (footer,
//   plugin restore) reads nothing from disk, a change to an entry stays, and nothing that was read is kept.
// - The bodies come from a private snapshot (an APFS clone: 4 ms, no space; a copy elsewhere) already unlinked and held open,
//   so whatever later happens to the session file, the history is what Pi read at the open, as in plain Pi.
// - Pi's own code writes the file; this one never does, but for the newline Pi adds to an unfinished last line.
// - Fail safe: another Pi version or code, an old session format or any error = plain Pi.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, constants, copyFileSync, fstatSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, rmSync, statSync } from "node:fs";
import { enableCompileCache } from "node:module";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { isMainThread } from "node:worker_threads";

/** The one Pi this is known to fit: its version, and the bundle chunk with SessionManager by its sha256. */
const PI = { version: "1.12.0", chunk: "chunk-I52WLI6L.js", sha256: "b09a8ea00185618da5f1327528d330c9db9a18f73eb6dcbb15d94bf26f8cbbcb" };
/** A getter costs about as much memory as a string of this many characters. */
const MIN = 512;
const CHUNK = 1 << 20;

type Bag = Record<string, unknown>;
interface Line { at: number; size: number }
interface Manager { _setSessionFile(file: string, loaded?: unknown[]): void; buildSessionProjection(): { entries: { sourceEntry: object }[] } }
export interface ManagerClass { prototype: Manager }

/** Every long string under `node`, always in the same order. */
function longStrings(node: Bag, found: (node: Bag, key: string, value: string) => void) {
	for (const key of Object.keys(node)) {
		const v = node[key];
		if (typeof v === "string") { if (v.length > MIN) found(node, key, v); }
		else if (v && typeof v === "object") longStrings(v as Bag, found);
	}
}

const closing = new FinalizationRegistry<number>(fd => closeSync(fd));
/** The session file as it was at the open: still readable after the file is changed, cut or deleted. */
class Snapshot {
	readonly fd: number;
	private last?: { line: Line; strings: string[] };
	constructor(file: string) {
		const dir = mkdtempSync(join(tmpdir(), "phi-light-")), copy = join(dir, "s");
		try {
			// Node's copyFile does not clone on macOS (a real copy: 0.3 s and the file's size on disk); cp -c does.
			if (process.platform === "darwin") execFileSync("/bin/cp", ["-c", file, copy], { stdio: "ignore" });
			else copyFileSync(file, copy, constants.COPYFILE_FICLONE);
			this.fd = openSync(copy, "r");
		} finally { rmSync(dir, { recursive: true, force: true }); }
		closing.register(this, this.fd);
	}
	/** The long strings of one line. The last line read is kept for a moment: its strings are usually asked for together. */
	strings(line: Line): string[] {
		if (this.last?.line !== line) {
			const buffer = Buffer.allocUnsafeSlow(line.size), strings: string[] = [];
			for (let n = 0; n < line.size;) {
				const got = readSync(this.fd, buffer, n, line.size - n, line.at + n);
				if (!got) throw new Error("light history: the session snapshot is short");
				n += got;
			}
			longStrings(JSON.parse(buffer.toString("utf8")) as Bag, (_node, _key, v) => strings.push(v));
			// eslint-disable-next-line no-restricted-syntax -- it cannot throw, and stale.ts brings phi.db: 20 MB and 0.2 s at every start
			if (!this.last) setTimeout(() => { this.last = undefined; }, 1000).unref();
			this.last = { line, strings };
		}
		return this.last.strings;
	}
}

const put = (node: object, key: string, value: unknown) => Object.defineProperty(node, key, { value, writable: true, enumerable: true, configurable: true });
/** Replace string `n` of `line` by a getter. An assignment replaces the getter, as on a plain property. */
const defer = (node: object, key: string, snapshot: Snapshot, line: Line, n: number) => Object.defineProperty(node, key, {
	get: () => snapshot.strings(line)[n], set(this: object, v: unknown) { put(this, key, v); }, enumerable: true, configurable: true,
});

const whole = new WeakSet<object>();
/** Read an entry's strings back for good: the active context is asked for on every turn. */
function hydrate(entry: object) {
	if (whole.has(entry)) return;
	whole.add(entry);
	const seen = new Set<object>(), walk = (node: object) => {
		if (seen.has(node)) return;
		seen.add(node);
		for (const key of Object.keys(node)) {
			const v = (node as Bag)[key];
			if (typeof v === "string") { if (Object.getOwnPropertyDescriptor(node, key)!.get) put(node, key, v); }
			else if (v && typeof v === "object") walk(v);
		}
	};
	walk(entry);
}

/** Pi's loadEntriesFromFile with light entries, or undefined when plain Pi must load the file itself. */
function loadLight(file: string): unknown[] | undefined {
	if (!isAbsolute(file) || !statSync(file).size) return;
	const snapshot = new Snapshot(file), entries: unknown[] = [], buffer = Buffer.allocUnsafeSlow(CHUNK);
	let parts: Buffer[] = [], at = 0, pos = 0;
	const add = (end: number) => {
		const bytes = parts.length === 1 ? parts[0]! : Buffer.concat(parts), line = { at, size: end - at };
		parts = []; at = end + 1;
		const text = bytes.toString("utf8");
		let entry: unknown;
		try { entry = JSON.parse(text); } catch { return; } // a bad or blank line is skipped, as in Pi
		if (!entry) return;
		entries.push(entry);
		if (text.length <= MIN || typeof entry !== "object") return;
		let n = 0;
		longStrings(entry as Bag, (node, key) => defer(node, key, snapshot, line, n++));
	};
	for (let got; (got = readSync(snapshot.fd, buffer, 0, CHUNK, pos)); pos += got) {
		let from = 0;
		for (let nl; (nl = buffer.indexOf(10, from)) >= 0 && nl < got; from = nl + 1) {
			parts.push(buffer.subarray(from, nl));
			add(pos + nl);
		}
		if (from < got) parts.push(Buffer.from(buffer.subarray(from, got)));
	}
	const unfinished = at < pos;
	if (unfinished) add(pos);
	const header = entries[0] as Bag | undefined;
	// Not a session, or an old format Pi migrates by rewriting the whole file: plain Pi's work.
	if (header?.type !== "session" || typeof header.id !== "string" || !(Number(header.version) >= 3)) return;
	if (unfinished) {
		if (statSync(file).size !== fstatSync(snapshot.fd).size) return; // someone is still writing that line
		appendFileSync(file, "\n");
	}
	return entries;
}

/** Make a SessionManager class light. */
export function makeLight({ prototype }: ManagerClass) {
	const { _setSessionFile, buildSessionProjection } = prototype;
	if (typeof _setSessionFile !== "function" || typeof buildSessionProjection !== "function") return;
	prototype._setSessionFile = function (file, loaded) {
		if (!loaded) try { loaded = loadLight(file); } catch { /* plain Pi loads it, or reports the error */ }
		_setSessionFile.call(this, file, loaded);
	};
	prototype.buildSessionProjection = function () {
		const projection = buildSessionProjection.call(this);
		for (const { sourceEntry } of projection.entries) hydrate(sourceEntry);
		return projection;
	};
}

/** The URL of the chunk with SessionManager for Pi's script `cli`, or undefined when it is not exactly the known Pi. */
export function knownPi(cli: string): string | undefined {
	try {
		const bundle = dirname(realpathSync(cli)), chunk = join(bundle, "chunks", PI.chunk);
		if ((JSON.parse(readFileSync(join(bundle, "../../package.json"), "utf8")) as Bag).version !== PI.version) return;
		if (createHash("sha256").update(readFileSync(chunk)).digest("hex") === PI.sha256) return pathToFileURL(chunk).href;
	} catch { /* not Pi */ }
	return undefined;
}

const chunk = isMainThread && process.argv[1] ? knownPi(process.argv[1]) : undefined;
if (chunk) try {
	enableCompileCache(); // as Pi's cli.js does before it loads the same chunk
	makeLight((await import(chunk) as { SessionManager: ManagerClass }).SessionManager);
} catch { /* plain Pi */ }
