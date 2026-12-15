/**
 * brook 11-12: a Pi session died with "pi exiting due to uncaughtException: This extension ctx is stale after session
 * replacement or reload". After /reload (or a new/forked/switched session) Pi invalidates the old plugin instance: any
 * use of its `pi` or `ctx` throws. Handlers Pi calls are fine (it stops calling them), but a callback the plugin itself
 * armed (a timer, a socket or child-process callback, a promise) still fires on the old instance, and an error thrown
 * there has no caller to catch it, so the whole process exits.
 *
 * brook 12-10: the same death from "database is locked" in the proc-usage timer. Rule: a callback a plugin armed itself
 * never crashes Pi. Wrap it with quietly() (or its body with quiet()): the stale error is dropped, any other error is
 * logged (phi.db log kind "health", {timerError}, at most once per message per 10 min) and dropped. ESLint bans a raw
 * setTimeout/setInterval in plugins whose callback is not wrapped (eslint.config.mjs).
 */
import { logAdd } from "./phidb.ts";

export const isStale = (error: unknown): boolean =>
	/stale after session replacement or reload|failed to load and its API is no longer active/.test(String((error as Error)?.message ?? error));

const REPORT_EVERY_MS = 10 * 60_000;
const g = globalThis as typeof globalThis & { __phiTimerErrors?: Map<string, number> };
const reported = (): Map<string, number> => (g.__phiTimerErrors ??= new Map());
/** Log an error no caller can catch: one health row per message per 10 min; never throws (the db may be the problem). */
export function reportCallbackError(error: unknown, now = Date.now()): void {
	if (isStale(error)) return;
	const message = String((error as Error)?.message ?? error).slice(0, 300), seen = reported();
	if (now - (seen.get(message) ?? -Infinity) < REPORT_EVERY_MS) return;
	seen.set(message, now);
	const stack = String((error as Error)?.stack ?? "").split("\n").slice(0, 6).join("\n");
	try { logAdd("health", { at: new Date(now).toISOString(), timerError: message, stack }); } catch { try { console.error(`[phi] callback error: ${message}`); } catch {} }
}

/** Run fn; any error (or a rejection, when fn returns a promise) is reported and returns undefined instead of throwing. */
export function quiet<T>(fn: () => T): T | undefined {
	try {
		const r = fn();
		if (r instanceof Promise) return r.then(undefined, (e: unknown) => { reportCallbackError(e); return undefined; }) as T;
		return r;
	} catch (error) { reportCallbackError(error); return undefined; }
}

/** fn, quiet: for timers, sockets, child-process and event callbacks that outlive a reload. */
export const quietly = <A extends unknown[], T>(fn: (...args: A) => T) => (...args: A): T | undefined => quiet(() => fn(...args));

/** quietly for an async callback handed to an API that wants a void return (a server handler, a listener, a timer): the
 *  promise is caught and dropped, so no-misused-promises holds (brook 2026-12-15, code audit item 5). */
export const quietlyVoid = <A extends unknown[]>(fn: (...args: A) => Promise<unknown>) => (...args: A): void => { void quiet(() => fn(...args)); };

/** The same for async work: a rejection resolves to undefined. */
export async function quietAsync<T>(fn: () => Promise<T>): Promise<T | undefined> {
	try { return await fn(); } catch (error) { reportCallbackError(error); return undefined; }
}
