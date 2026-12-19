// @area ui-phone @speed commit
// brook 12-20 (outputs, overnight via desk): "an Outputs section in the inspector, like ChatGPT's Summary > Outputs: what the
// session made, filled in automatically from its activity, zero manual steps." sessionOutputs reads the transcript: files
// written or edited (absolute, deduped, latest first, kind image/doc/file) and deliverable links (PRs, Feishu/Lark docs, gists).
import assert from "node:assert/strict";
import test from "node:test";
import { sessionOutputs } from "../../../plugins/remote/session/outputs.ts";

const call = (name, args, ts) => ({ role: "assistant", timestamp: ts, content: [{ type: "toolCall", id: `c${ts}`, name, arguments: args }] });
const said = (text, ts, role = "assistant") => ({ role, timestamp: ts, content: [{ type: "text", text }] });
const result = (text, ts) => ({ role: "toolResult", timestamp: ts, toolName: "bash", content: [{ type: "text", text }] });

test("files written or edited: absolute, deduped, latest first, with kinds", () => {
	const out = sessionOutputs([
		call("write", { path: "/w/a/fig.png" }, 1),
		call("edit", { path: "src/x.ts", edits: [] }, 2),
		call("write", { path: "/w/a/paper.pdf" }, 3),
		call("write", { path: "/w/a/page.html" }, 4),
		call("write", { path: "/w/a/notes.md" }, 5),
		call("write", { path: "/w/a/logo.svg" }, 6),
		call("edit", { path: "/w/a/fig.png" }, 7),
		call("bash", { command: "ls" }, 8),
	], "/w/a");
	assert.deepEqual(out.map(o => [o.kind, o.path, o.title]), [
		["image", "/w/a/fig.png", "fig.png"],
		["image", "/w/a/logo.svg", "logo.svg"],
		["doc", "/w/a/notes.md", "notes.md"],
		["doc", "/w/a/page.html", "page.html"],
		["doc", "/w/a/paper.pdf", "paper.pdf"],
		["file", "/w/a/src/x.ts", "x.ts"],
	]);
	assert.equal(out[0].at, 7);
});

test("links: PRs and docs from tool results and assistant text; ordinary links and user text are skipped", () => {
	const out = sessionOutputs([
		result("Created https://github.com/MisterBrookT/phi/pull/120 ok", 1),
		said("Doc: https://acme.feishu.cn/docx/AbC123, see also https://example.com/x and https://gist.github.com/u/abc123.", 2),
		said("https://github.com/o/r/pull/9", 3, "user"),
		said("again https://github.com/MisterBrookT/phi/pull/120.", 4),
		said("https://foo.larksuite.com/wiki/Zz9", 5),
	], "/w");
	assert.deepEqual(out.map(o => [o.kind, o.url, o.title]), [
		["link", "https://foo.larksuite.com/wiki/Zz9", "Lark doc"],
		["pr", "https://github.com/MisterBrookT/phi/pull/120", "PR #120"],
		["link", "https://gist.github.com/u/abc123", "Gist"],
		["link", "https://acme.feishu.cn/docx/AbC123", "Feishu doc"],
	]);
});

test("capped at 40, newest kept; entries wrapped as session entries are read too", () => {
	const msgs = Array.from({ length: 50 }, (_, i) => ({ type: "message", message: call("write", { path: `/w/f${i}.ts` }, i) }));
	const out = sessionOutputs(msgs, "/w");
	assert.equal(out.length, 40);
	assert.equal(out[0].path, "/w/f49.ts");
	assert.equal(out.at(-1).path, "/w/f10.ts");
});
