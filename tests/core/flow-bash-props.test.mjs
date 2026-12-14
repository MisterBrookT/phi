// @area tools @speed commit
// @passes-on-base property over behaviour already fixed (ca76a159, a7c19a3a); it guards the class, not a new rule
// brook 2026-12-09 (refactor phase 4): bug class "a tool call hangs or loads the Mac": grep -D skip -r hung 22 h on a FIFO
// (ca76a159), find / held the Mac at load 13 (a7c19a3a). Properties over generated shell commands.
import assert from "node:assert/strict";
import test from "node:test";
import { check, fc } from "../helpers/props.mjs";
import { skipDevicesInGrep, wideSearch } from "../../plugins/core/bash-timeout.ts";

const word = fc.constantFrom("grep", "egrep", "-r", "-R", "-rn", "--recursive", "-n", "-i", "--devices=skip", "foo", "~/.phi", "|", ";", "&&", "git", "cat x", "echo");
const cmd = fc.array(word, { minLength: 1, maxLength: 9 }).map(w => w.join(" "));

test("grep device skip: idempotent, and every recursive grep ends up with a device choice", () => {
	check(fc.property(cmd, c => {
		const once = skipDevicesInGrep(c);
		assert.equal(skipDevicesInGrep(once), once, "a second pass adds nothing");
		for (const seg of once.split(/[;&|\n]/)) {
			const w = seg.trim().split(/\s+/);
			const g = w.findIndex(x => /^(e|f)?grep$/.test(x));
			if (g < 0 || w[g - 1] === "git") continue;
			// macOS (BSD) grep reads options only before the first operand.
			const flags = []; for (const x of w.slice(g + 1)) { if (!x.startsWith("-") && flags.at(-1) !== "-D") break; flags.push(x); }
			if (flags.some(x => /^(-[A-Za-z]*[rR][A-Za-z]*|--recursive)$/.test(x))) assert.match(w.slice(g + 1).join(" "), /-D\s*\S|--devices/, `${c} -> ${once}`);
		}
	}), 1000);
});

const root = fc.constantFrom("/", "~", "$HOME", "/Users");
const tool = fc.constantFrom("find", "fd", "rg foo", "du -sh");
test("wide search: a root walk is blocked, a depth limit or quoting lets it through", () => {
	check(fc.property(tool, root, fc.constantFrom("", "nice ", "sudo "), (t, r, pre) => {
		const [bin, ...args] = t.split(" ");
		assert.equal(wideSearch(`${pre}${bin} ${r} ${args.join(" ")}`), true);
		const depth = bin === "find" ? "-maxdepth 2" : bin === "du" ? "-d 1" : "--max-depth=2";
		assert.equal(wideSearch(`${bin} ${r} ${depth} ${args.join(" ")}`), false);
		assert.equal(wideSearch(`echo '${bin} ${r}'`), false, "quoted text is not looked at");
	}));
});
