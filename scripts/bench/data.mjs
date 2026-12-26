// The fixed, made-up sessions of the bench. Same bytes every run: no random, no clock, nothing of brook's.
import { closeSync, openSync, writeSync } from "node:fs";
import { remoteMessages } from "../../plugins/remote/session/remote-state.ts";

const T0 = Date.UTC(2026, 0, 1), usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const prose = i => `Step ${i}: I read the **hub** and found \`file-${i}.ts\`.\n\n- first point about case ${i}\n- second point\n\n\`\`\`ts\nconst x${i} = ${i};\n\`\`\`\n`;
const lines = (i, chars) => `line ${i} of the output with some ordinary words in it\n`.repeat(Math.ceil(chars / 50)).slice(0, chars);

/** Pi messages of `turns` turns: a question, three tool calls with output, an answer. */
export function piMessages(turns, outputChars = 3000) {
	const out = [], at = () => T0 + out.length * 1000, who = { api: "openai-completions", provider: "faux", model: "m", usage };
	for (let i = 0; i < turns; i++) {
		out.push({ role: "user", content: `Question ${i}: please look at case ${i}`, timestamp: at() });
		for (let k = 0; k < 3; k++) {
			const id = `call_${i}_${k}`;
			out.push({ role: "assistant", content: [{ type: "text", text: prose(i * 3 + k) }, { type: "toolCall", id, name: "bash", arguments: { command: `grep -D skip -rn case${i} src | head -${k + 5}` } }], ...who, stopReason: "toolUse", timestamp: at() });
			out.push({ role: "toolResult", toolCallId: id, toolName: "bash", content: [{ type: "text", text: lines(i * 3 + k, outputChars) }], isError: false, timestamp: at() });
		}
		out.push({ role: "assistant", content: [{ type: "text", text: prose(i).repeat(4) }], ...who, stopReason: "stop", timestamp: at() });
	}
	return out;
}

/** What a Pi sends the hub for a session with a long history: the last 200 rows, as plugins/remote/index.ts builds them. */
export function snapshot(n, pid, { turns = 50, outputChars = 3000 } = {}) {
	return { id: `bench-${n}`, name: `session ${n}`, named: true, pid, cwd: process.cwd(), busy: false, waiting: 0, messages: remoteMessages(piMessages(turns, outputChars)).slice(-200) };
}

const COMPACT_MB = 5, KEPT = 40;
/** A Pi session file of about `mb` MB on one branch. Every 5 MB it is compacted, as a real one that long always is: the
 *  model's window is far smaller than the file. */
export function writeSessionFile(file, cwd, mb) {
	const fd = openSync(file, "w"), msgs = piMessages(100, 12_000);
	const put = o => writeSync(fd, `${JSON.stringify(o)}\n`);
	let size = put({ type: "session", version: 3, id: "bench-long", timestamp: new Date(T0).toISOString(), cwd }), parentId = null, n = 0, compactAt = COMPACT_MB * 1e6;
	const ids = [], stamp = () => ({ id: (++n).toString(16).padStart(8, "0"), parentId, timestamp: new Date(T0 + n * 1000).toISOString() });
	for (let round = 0; size < mb * 1e6; round++) for (const m of msgs) {
		// Call ids stay unique over the file: the rounds repeat the same messages.
		const e = stamp();
		size += put({ type: "message", ...e, message: JSON.parse(JSON.stringify(m).replaceAll("call_", `call_${round}_`)) });
		ids.push(parentId = e.id);
		if (size < compactAt || m.stopReason !== "stop") continue;
		const c = stamp(); compactAt += COMPACT_MB * 1e6;
		size += put({ type: "compaction", ...c, summary: prose(n).repeat(20), firstKeptEntryId: ids.at(-KEPT), tokensBefore: 150_000 }); parentId = c.id;
	}
	closeSync(fd);
	return { size, entries: n };
}
