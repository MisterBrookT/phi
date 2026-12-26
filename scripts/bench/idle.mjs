// CPU while nothing happens: the hub with 20 sessions, a Pi with phi, a plain Pi, side by side.
import { join } from "node:path";
import { writeSessionFile } from "./data.mjs";
import { connectSessions } from "./hub.mjs";
import { openPi, warm } from "./pi.mjs";
import { ask, scratch, sleep, startHub } from "./rig.mjs";

// V8 cleans up its heap once, some seconds after a load (100 to 200 ms): the window starts after that. It is a minute long,
// because phi's Pi builds a whole snapshot once a minute.
const SETTLE = 30_000, WINDOW = 60_000;

export async function idlePart({ nodeArgs } = {}) {
	const s = scratch(), own = scratch(); // the Pi's hub is not the measured one
	try {
		const hub = await startHub(own, { nodeArgs }), piHub = await startHub(s);
		await connectSessions(own, hub);
		const file = join(s.home, "s.jsonl"), file2 = join(s.home, "p.jsonl");
		for (const f of [file, file2]) writeSessionFile(f, s.home, 2);
		await warm(s, piHub, file);
		const plain = await openPi(s, piHub, file2, false), phi = await openPi(s, piHub, file, true, { nodeArgs });
		await sleep(SETTLE);
		const read = () => Promise.all([hub, phi, plain].map(async x => (await ask(x.sock, "cpu")).cpuMs)), before = await read();
		await sleep(WINDOW);
		const [hubMs, phiMs, plainMs] = (await read()).map((x, i) => (x - before[i]) * 60_000 / WINDOW);
		return { "hub.idleCpu": hubMs, "pi.phi.idleCpu": phiMs, "pi.plain.idleCpu": plainMs };
	} finally { await s.stop(); await own.stop(); }
}
