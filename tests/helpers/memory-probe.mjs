// Run in its own process with --expose-gc: what phi's server and a session still hold after a clean-up, in MB of JS heap and buffers.
// Not the process size: that depends on the machine and on when it last cleaned up. LEAK=1 adds a made-up leak.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [part] = process.argv.slice(2), leak = process.env.LEAK === "1", out = {};
const held = async () => {
	for (let i = 0; i < 4; i++) { await new Promise(done => setImmediate(done)); globalThis.gc(); }
	const m = process.memoryUsage(); return (m.heapUsed + m.external) / 1e6;
};
const text = (s, i) => `${s} ${i} some words `.repeat(150); // ~3 KB
const start = await held();

if (part === "server") {
	const { startRemoteHub } = await import("../../plugins/remote/hub/remote-hub.ts"), { changedBody } = await import("../../plugins/remote/session/changes.ts");
	const token = "m".repeat(32), hoard = [], leaky = x => { if (leak) hoard.push(structuredClone(x.messages)); };
	const hub = await startRemoteHub({ token, port: 0, home: mkdtempSync(join(tmpdir(), "phi-mem-")), plugins: [] });
	out.empty = await held() - start;
	const headers = { authorization: `Bearer ${token}` }, base = `http://127.0.0.1:${hub.port}`;
	const all = Array.from({ length: 20 }, (_, s) => ({ id: `s${s}`, body: changedBody(), messages: Array.from({ length: 200 }, (_, i) => ({ id: `${s}-${i}`, role: i % 2 ? "assistant" : "user", text: text(s, i) })) }));
	const put = async (x, busy) => {
		const got = await x.body.next({ name: x.id, named: true, cwd: "/tmp", busy, messages: x.messages }).send(json => fetch(`${base}/agent/${x.id}`, { method: "PUT", headers, body: json }));
		if (typeof got.rev !== "string") throw new Error(`the server did not take ${x.id} whole`);
	};
	const own = await held(); for (const x of all) await put(x, false);
	out.sessions = await held() - own;
	const round = async (from, to) => { for (let r = from; r < to; r++) for (const x of all) { x.messages = [...x.messages.slice(1), { id: `${x.id}n${r}`, role: "assistant", text: text(x.id, 1000 + r) }]; await put(x, true); leaky(x); } };
	await round(0, 10); const warm = await held(); await round(10, 50);
	out.grew = await held() - warm;
	await hub.close();
} else {
	const { startRecordedPi } = await import("./tui-recorder.mjs"), { fauxAssistantMessage, fauxToolCall } = await import("@earendil-works/pi-ai"), hoard = [];
	const r = await startRecordedPi({ tools: null }), s = r.runtime.session;
	s.agent.state.model = r.faux.getModel(); r.screen.write = () => {}; // the test's screen keeps every line it was ever sent
	out.empty = await held() - start;
	const turns = async (from, to) => { for (let i = from; i < to; i++) { r.faux.setResponses([fauxAssistantMessage(fauxToolCall("bash", { command: `echo ${i}` }), { stopReason: "toolUse" }), fauxAssistantMessage(text("answer", i))]); await s.prompt(text("question", i)); if (leak) hoard.push(structuredClone(s.messages)); r.writes.length = 0; } };
	await turns(0, 10); const warm = await held(); await turns(10, 60);
	out.grew = await held() - warm; out.wrote = 50 * (text("answer", 30).length + text("question", 30).length) / 1e6;
	await r.stop();
}
process.stdout.write(`\nHELD ${JSON.stringify(out)}\n`, () => process.exit(0));
