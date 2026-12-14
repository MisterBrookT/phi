import { quietly } from "./stale.ts";
// One timer per name per process. A /reload loads fresh plugin modules but cannot reach timers the old copy started;
// they kept running beside the new ones and each reload added more (brook 11-03: idle sessions at 10-20% CPU).
// Starting a named timer stops the previous one with that name, whichever module copy started it.
type Handle = ReturnType<typeof setInterval>;
const table = (): Map<string, Handle> => ((globalThis as any).__phiTimers ??= new Map());

export function singleInterval(name: string, fn: () => void, ms: number): Handle {
	const t = table();
	const old = t.get(name);
	if (old) clearInterval(old);
	// brook 11-12: after /reload the old instance's pi and ctx throw; its tick goes quiet instead of crashing Pi.
	const h = setInterval(quietly(fn), ms);
	h.unref?.();
	t.set(name, h);
	return h;
}

export function stopSingle(name: string, handle?: Handle) {
	const t = table(), h = t.get(name);
	if (h && (!handle || h === handle)) { clearInterval(h); t.delete(name); }
	if (handle) clearInterval(handle);
}
