// brook 11-17 ("my iphone now says reconnecting.. i mean switch without any feeling such as within 1 s"): the hub restarted
// on every plugins/ change (68 times that day), and each restart dropped the phone link 5-60 s. Two fixes live here:
// - hubCodeVersion: only code the hub process loads counts (its import graph), not phone-page or session-only files.
// - superviseHub: svkit runs one small supervisor; it runs the hub in a worker process and, on new code, starts the next
//   worker, moves the port over, lets the new worker's relay sockets replace the old ones, and only then stops the old one.
import { quiet, quietly } from "../../core/stale.ts"; import { singleInterval, singleTimeout } from "../../core/single-timer.ts";
import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { packageRoots, pluginFiles } from "../../core/installed.ts";

const importRe = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g;

/** Every local file reachable from entry through static and literal dynamic imports, minus those skip() drops. */
export function hubModules(entry: string, skip: (path: string) => boolean = () => false): string[] {
	// The hub service also loads every plugins/<name>/hub.ts it finds (hub-service.ts hubEntries), here and in the
	// installed packages (core/installed.ts).
	const root = join(dirname(resolve(entry)), "../../..");
	const found = pluginFiles("hub.ts", [root, ...packageRoots().slice(1)]);
	const seen = new Set<string>(), todo = [resolve(entry), ...found];
	while (todo.length) {
		const f = todo.pop()!;
		if (seen.has(f) || skip(f)) continue;
		seen.add(f);
		let src = "";
		try { src = readFileSync(f, "utf8"); } catch { continue; }
		for (const m of src.matchAll(importRe)) todo.push(resolve(dirname(f), m[1]));
	}
	return [...seen].sort();
}

/** Content hash of the hub's own modules. plugins/remote/web/ (the phone page, served by the relay Worker) is left out. */
export function hubCodeVersion(root: string, entry = join(root, "plugins/remote/hub/hub-service.ts")): string {
	const web = join(root, "plugins/remote/web") + sep, h = createHash("sha256");
	for (const f of hubModules(entry, p => p.startsWith(web))) {
		h.update(relative(root, f) + "\0");
		try { h.update(readFileSync(f)); } catch { h.update("missing"); }
	}
	return h.digest("hex");
}

type Msg = { type: string; [k: string]: unknown };
const waitFor = (w: ChildProcess, type: string, ms: number) => new Promise<Msg>((res, rej) => {
	const on = quietly((m: any) => { if (m?.type === type) { done(); res(m); } });
	const exit = quietly(() => { done(); rej(new Error(`worker exited before ${type}`)); });
	const t = setTimeout(quietly(() => { done(); rej(new Error(`no ${type} within ${ms} ms`)); }), ms);
	const done = () => { w.off("message", on); w.off("exit", exit); clearTimeout(t); };
	// eslint-disable-next-line no-restricted-syntax -- on/exit are quietly() above (named so done() can remove them)
	w.on("message", on); w.once("exit", exit);
});

export interface SuperviseOptions {
	spawn: () => ChildProcess;
	/** Hub code fingerprint (hubCodeVersion). */
	version: () => string;
	/** The supervisor's own code; when it changes (rare), exit() runs and svkit starts a fresh supervisor. */
	self?: () => string;
	exit?: () => void;
	log: (line: string) => void;
	/** Passed to every worker in its start message (test seams). */
	options?: Record<string, unknown>;
	checkMs?: number;
	/** Restart only once the code has been quiet this long (several workers commit in bursts). */
	quietMs?: number;
	/** How long a handoff waits for the new worker's "loaded". The old worker serves meanwhile, so waiting costs nothing. */
	loadedMs?: number;
	/** After a failed handoff that kept the old worker: retry after this long, doubling each failure up to retryMaxMs. */
	retryMs?: number;
	retryMaxMs?: number;
}

/**
 * Worker protocol (IPC): supervisor -> {type:"start", options, handoff}; a handoff worker answers "loaded" once its
 * modules and hub plugins load, then waits for "listen" (sent with "release"; it retries the port every 50 ms). Old worker: "release" -> closes its HTTP port but keeps its
 * relay sockets (they now reach the new hub on the same port) -> "released". New worker listens, opens its relay
 * sockets (the relay Room swaps agent sockets, so the phone never sees agent-offline) -> "up". Old worker: "stop".
 */
export function superviseHub(o: SuperviseOptions) {
	let current: ChildProcess | undefined, stopped = false, handing = false;
	let base = o.version(), seen = base, changedAt = 0;
	const selfBase = o.self?.();
	let selfSeen = selfBase, selfAt = 0;
	// brook 12-14 (relay.log): at load 30-36 with swap thrash a new worker missed the 60 s "loaded" wait; base already
	// named the new code, so the hub stayed on the old code until the next change. A failed handoff now retries.
	const retryMin = o.retryMs ?? 60_000, retryMax = o.retryMaxMs ?? 15 * 60_000;
	let backoff = retryMin, retry: ReturnType<typeof setTimeout> | undefined;
	const launch = (handoff: boolean) => {
		const w = o.spawn();
		w.send({ type: "start", options: o.options ?? {}, handoff });
		w.on("exit", quietly(code => {
			if (w !== current || stopped) return;
			current = undefined;
			o.log(`hub worker ${w.pid} exited (${code}); starting a new one`);
			singleTimeout("hub-restart", quietly(() => { if (!stopped && !current) void quiet(start); }), 1_000).unref?.();
		}));
		return w;
	};
	const start = async () => {
		const w = current = launch(false);
		try { await waitFor(w, "up", 60_000); o.log(`hub worker ${w.pid} up`); } catch (e) { o.log(`hub worker ${w.pid}: ${(e as Error).message}`); }
	};
	const ready = start();
	const handoff = async () => {
		const old = current, t0 = Date.now();
		if (!old) return start();
		clearTimeout(retry); retry = undefined;
		handing = true;
		const next = launch(true);
		let released = false;
		try {
			await waitFor(next, "loaded", o.loadedMs ?? 180_000);
			// Both at once: the new worker retries its listen every 50 ms until the old one has let the port go.
			old.send({ type: "release" });
			released = true;
			next.send({ type: "listen" });
			await waitFor(next, "up", 30_000);
			current = next;
			old.send({ type: "stop" });
			setTimeout(quietly(() => { try { old.kill("SIGKILL"); } catch {} }), 10_000).unref?.();
			o.log(`hub handoff ${old.pid} -> ${next.pid} in ${Date.now() - t0} ms`);
			backoff = retryMin;
		} catch (e) {
			try { next.kill("SIGKILL"); } catch {}
			// The old worker gave up its port: replace it the plain way (a fresh worker runs the new code).
			if (released) { o.log(`hub handoff failed: ${(e as Error).message}`); current = undefined; try { old.kill("SIGKILL"); } catch {} if (!stopped) await start(); }
			// Otherwise it keeps serving the old code: try again later.
			else if (!stopped) {
				o.log(`hub handoff failed: ${(e as Error).message}; old worker keeps serving, retrying in ${Math.round(backoff / 1000)} s`);
				retry = singleTimeout("hub-retry", quietly(() => { retry = undefined; if (!stopped && !handing) void quiet(handoff); }), backoff);
				retry.unref?.();
				backoff = Math.min(backoff * 2, retryMax);
			}
		} finally { handing = false; }
	};
	const tick = () => {
		if (stopped || handing) return;
		const now = Date.now();
		if (o.self && o.exit) {
			const s = o.self();
			if (s !== selfBase) {
				if (s !== selfSeen) { selfSeen = s; selfAt = now; }
				else if (now - selfAt >= (o.quietMs ?? 90_000)) { o.log("hub supervisor code changed, restarting"); stop(); o.exit(); return; }
			}
		}
		const h = o.version();
		if (h === base) return;
		if (h !== seen) { seen = h; changedAt = now; return; }
		if (now - changedAt < (o.quietMs ?? 90_000)) return;
		base = h;
		o.log("hub code changed, handing over to a new worker");
		void quiet(handoff);
	};
	const timer = singleInterval("hub-handoff", tick, o.checkMs ?? 10_000);
	timer.unref?.();
	const stop = () => { stopped = true; clearInterval(timer); clearTimeout(retry); try { current?.kill("SIGTERM"); } catch {} };
	return { ready, worker: () => current, handoff, stop };
}
