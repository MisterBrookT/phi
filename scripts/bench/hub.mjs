// The hub worker with 20 sessions and one page connected, then busy (every session works and streams its answer).
import { snapshot } from "./data.mjs";
import { ask, pids, scratch, sleep, startHub, TOKEN } from "./rig.mjs";

const SESSIONS = 20, PUTS = 300, STREAMS = 600;

/** 20 sessions as live: each waits in its long poll, one page listens. -> their snapshots. */
export async function connectSessions(s, hub) {
	const stop = new AbortController(), all = pids(s, SESSIONS).map((pid, i) => snapshot(i, pid));
	s.after(() => stop.abort());
	for (const x of all) await hub.call("PUT", `/agent/${x.id}`, x);
	for (const x of all) void (async () => { for (;;) await hub.call("GET", `/agent/${x.id}/next`, undefined, stop.signal); })().catch(() => {});
	const events = await fetch(`${hub.base}/api/events`, { headers: { authorization: `Bearer ${TOKEN}` }, signal: stop.signal });
	void (async () => { for await (const _ of events.body); })().catch(() => {});
	return all;
}

export async function hubPart({ nodeArgs } = {}) {
	const s = scratch();
	try {
		const hub = await startHub(s, { nodeArgs }), empty = await ask(hub.sock), all = await connectSessions(s, hub);
		await sleep(1000);
		const idle0 = await ask(hub.sock), idle1 = await ask(hub.sock, "cpu");
		for (let i = 0; i < PUTS; i++) { const x = all[i % SESSIONS]; await hub.call("PUT", `/agent/${x.id}`, { ...x, busy: true, progress: `step ${i}` }); }
		const put = await ask(hub.sock, "cpu");
		for (let i = 0; i < STREAMS; i++) { const text = "some words ".repeat(i % 100 * 5); await hub.call("PUT", `/agent/${all[i % SESSIONS].id}/stream`, { streaming: text, streamingHtml: `<p>${text}</p>` }); }
		const stream = await ask(hub.sock, "cpu"), end = await ask(hub.sock);
		return {
			"hub.startCpu": empty.cpuMs,
			"hub.putCpu": (put.cpuMs - idle1.cpuMs) / PUTS, "hub.streamCpu": (stream.cpuMs - put.cpuMs) / STREAMS,
			"hub.putProcesses": (put.spawns - idle1.spawns) / PUTS,
			"hub.heap": idle0.heapMb, "hub.memory": idle0.ownMb, "hub.busyGrowth": end.heapMb - idle0.heapMb, "hub.peak": end.peakMb,
		};
	} finally { await s.stop(); }
}
