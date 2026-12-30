import { matchPageRoute } from "../api/session-routes.ts";
// Open Quickly scopes (brook 12-18, Otty's Open Quickly): the switcher's Files, Folders and Text tabs. Sessions and
// Conversations need nothing new (the session list, GET /api/past, POST /api/resume).
// GET /api/open/files/<session>: every file and folder under the session's folder, through listRemoteFiles (the Files
// panel's own path rules), skipping dot names and build/dependency folders; capped, cached 20 s per folder.
// POST /api/open/text {q}: conversation text from ~/.phi/history.db, read-only. The history plugin (phi-personal) owns and
// writes that index (user and assistant text, compaction summaries, redacted); without it: 404, and the page drops the Text tab.
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { addonApi } from "../../core/addon-api.ts";
import type { HubPlugin } from "../../core/hub-plugin.ts";
import { phiHome } from "../../core/phi-home.ts";
import { checkRemotePath, listRemoteFiles, type RemoteFileKind } from "../files/remote-files.ts";

const SKIP = new Set(["node_modules", "dist", "build", "target", "coverage", "__pycache__", "venv", "Library"]);
const MAX_ENTRIES = 4000, MAX_DEPTH = 8, CACHE_MS = 20_000, HITS = 15;

interface OpenEntry { name: string; path: string; rel: string; dir: boolean; kind: RemoteFileKind }

/** Files and folders under `root`, breadth first (near ones first), within the caps. */
function folderTree(root: string, home?: string): OpenEntry[] {
	const roots = { home }, out: OpenEntry[] = [], queue: [string, number][] = [[root, 0]];
	while (queue.length && out.length < MAX_ENTRIES) {
		const [dir, depth] = queue.shift()!;
		const list = listRemoteFiles(dir, roots);
		for (const e of list?.entries ?? []) {
			if (SKIP.has(e.name) || out.length >= MAX_ENTRIES) continue;
			out.push({ name: e.name, path: e.path, rel: relative(root, e.path), dir: e.dir, kind: e.kind });
			if (e.dir && depth + 1 < MAX_DEPTH) queue.push([e.path, depth + 1]);
		}
	}
	return out;
}

interface Row { file: string; at: string; role: string; text: string; session: string | null; name: string | null }
interface TextHit { file: string; session: string; name: string; at: string; role: string; snippet: string }

/** Trigram FTS needs 3+ characters a word: each such word a quoted phrase, all of them first, any of them as the fallback. */
function searchText(db: string, q: string): TextHit[] {
	const words = q.split(/\s+/).map(w => w.replace(/"/g, "")).filter(w => [...w].length >= 3);
	if (!words.length) return [];
	const d = new DatabaseSync(db, { readOnly: true });
	try {
		const run = (match: string) => d.prepare(`SELECT docs.file, docs.at, docs.role, docs.text, files.session, files.name FROM fts JOIN docs ON docs.rowid=fts.rowid
			LEFT JOIN files ON files.path=docs.file WHERE fts MATCH ? ORDER BY bm25(fts), docs.at DESC LIMIT 60`).all(match) as unknown as Row[];
		const phrases = words.map(w => `"${w}"`);
		let rows = run(phrases.join(" AND "));
		if (!rows.length && words.length > 1) rows = run(phrases.join(" OR "));
		const seen = new Set<string>(), hits: TextHit[] = [];
		for (const r of rows) {
			if (seen.has(r.file) || hits.length >= HITS) continue;
			seen.add(r.file);
			hits.push({ file: r.file, session: r.session ?? "", name: r.name ?? r.session ?? "", at: r.at, role: r.role, snippet: snippet(r.text, words) });
		}
		return hits;
	} finally { d.close(); }
}

function snippet(text: string, words: string[], width = 140): string {
	const flat = text.replace(/\s+/g, " "), low = flat.toLowerCase();
	const at = Math.min(...words.map(w => low.indexOf(w.toLowerCase())).filter(i => i >= 0), flat.length);
	const start = at >= flat.length ? 0 : Math.max(0, at - 40);
	return (start > 0 ? "…" : "") + flat.slice(start, start + width) + (start + width < flat.length ? "…" : "");
}

export const openQuicklyRelayAllowed = (path: string, method: string) =>
	method === "GET" && /^\/api\/open\/files\/[a-zA-Z0-9_-]+$/.test(path) || method === "POST" && path === "/api/open/text";

export const openQuicklyHub = (opts: { home?: string; historyDb?: string } = {}): HubPlugin => ctx => {
	const trees = new Map<string, { at: number; entries: OpenEntry[] }>();
	const theirs = () => opts.historyDb ? undefined : addonApi<{ searchText(query: string): TextHit[] | undefined }>("history", ["searchText"]);
	const historyDb = () => opts.historyDb ?? process.env.PHI_HISTORY_DB ?? join(phiHome(), "history.db");
	return {
		route(method, path, body) {
			const m = matchPageRoute("getOpenFilesId", method, path);
			if (m) {
				let id: string;
				try { id = decodeURIComponent(m[1]); } catch { return { status: 400, body: { error: "bad session" } }; }
				const s = ctx.liveSessions().find(x => x.id === id);
				if (!s) return { status: 404, body: { error: "session is no longer connected" } };
				const root = checkRemotePath(s.cwd, { home: opts.home });
				if (!root?.dir) return { status: 200, body: { root: s.cwd, entries: [] } };
				let t = trees.get(root.path);
				if (!t || Date.now() - t.at > CACHE_MS) trees.set(root.path, t = { at: Date.now(), entries: folderTree(root.path, opts.home) });
				return { status: 200, body: { root: root.path, entries: t.entries } };
			}
			if (!matchPageRoute("postOpenText", method, path)) return undefined;
			return (async () => {
				const said = (await body())?.q, q = typeof said === "string" ? said.slice(0, 200) : "", api = theirs();
				const hits = api ? api.searchText(q) : existsSync(historyDb()) ? searchText(historyDb(), q) : undefined;
				return hits ? { status: 200, body: { hits } } : { status: 404, body: { error: "No conversation index" } };
			})();
		},
	};
};
