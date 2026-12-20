import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { EventEmitter } from "node:events";
import { watch, type WatchListener } from "node:fs";
import { quietly } from "./stale.ts";

// Module copies change on reload. State that must outlive a reload goes on globalThis by name.
// Owners use stable names; include the instance id when several instances may run together.
type Handle = ReturnType<typeof setInterval>;
type Resource = { stop: () => void; handle?: Handle };
const table = (): Map<string, Resource> => ((globalThis as any).__phiReloadResources ??= new Map());

export function stopSingle(name: string, handle?: Handle) {
	const current = table().get(name);
	if (current && (!handle || current.handle === handle)) {
		table().delete(name);
		current.stop();
	}
	if (handle) clearInterval(handle);
}

export default function bindResources(pi: ExtensionAPI) {
	pi.on("session_shutdown", () => {
		for (const name of table().keys()) stopSingle(name);
	});
}

export function singleInterval(name: string, fn: () => void, ms: number): Handle {
	stopSingle(name);
	const handle = setInterval(quietly(fn), ms);
	handle.unref?.();
	table().set(name, { handle, stop: () => clearInterval(handle) });
	return handle;
}

export function singleTimeout(name: string, fn: () => void, ms: number): Handle {
	stopSingle(name);
	const handle = setTimeout(quietly(() => {
		if (table().get(name)?.handle !== handle) return;
		table().delete(name);
		fn();
	}), ms);
	handle.unref?.();
	table().set(name, { handle, stop: () => clearTimeout(handle) });
	return handle;
}

export function singleWatch(name: string, path: string, fn: WatchListener<string>) {
	stopSingle(name);
	const watcher = watch(path, quietly(fn));
	watcher.unref();
	const resource = { stop: () => watcher.close() };
	table().set(name, resource);
	watcher.once("close", quietly(() => { if (table().get(name) === resource) table().delete(name); }));
	return watcher;
}

export function singleListener(name: string, emitter: EventEmitter, event: string | symbol, fn: Parameters<EventEmitter["on"]>[1]) {
	stopSingle(name);
	const listener = quietly(fn);
	emitter.on(event, listener);
	const resource = { stop: () => { emitter.off(event, listener); } };
	table().set(name, resource);
	return () => { if (table().get(name) === resource) stopSingle(name); };
}
