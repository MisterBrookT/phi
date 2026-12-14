// @area tools @speed pr
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 2026-12-05 (4u alerts B v2, item 6): "Guard in the phi core's bash pre-tool hook: block find/fd/rg/du rooted at
// / or ~ without a depth limit; the message tells the session to use a scoped path or mdfind." A 4u worker ran
// `find / -name development.jsonl.gz -path *qwen4*` and held the Mac at load 13 for 10+ min.
import test from "node:test";
import assert from "node:assert/strict";
import { wideSearch, WIDE_SEARCH_REASON } from "../../plugins/core/bash-timeout.ts";

test("find/fd/rg/du rooted at / or ~ with no depth limit are blocked", () => {
	for (const c of ["find / -name development.jsonl.gz -path '*qwen4*' 2>/dev/null | head -3", "cd /tmp && find ~ -name x", "find $HOME -name x",
		"fd x /", "rg -l foo ~", "rg foo ~/", "du -sh ~", "du -sh /", "ls; find /  -type f", "find ~/ -name '*.md'", "find /System/Volumes/Data -name x"])
		assert.ok(wideSearch(c), c);
});

test("scoped paths, depth limits, remote commands and other tools pass", () => {
	for (const c of ["find / -maxdepth 3 -name x", "find ~ -maxdepth 2 -name x", "find ~/workspace -name x", "find /tmp -name x", "find . -name x",
		"fd -d 2 x ~", "fd --max-depth 2 x /", "rg foo ~/workspace", "rg --max-depth 2 foo ~", "du -sh ~/Library", "du -d 1 ~", "du -sh /tmp",
		"ssh dgx 'find / -name x'", "mk run --host g 'find / -name x'", "mdfind -name x", "grep -r x ~/workspace", "echo find /"])
		assert.equal(wideSearch(c), false, c);
});

test("the block names the fix: a scoped path or mdfind", () => {
	assert.match(WIDE_SEARCH_REASON, /scoped path/);
	assert.match(WIDE_SEARCH_REASON, /mdfind/);
});