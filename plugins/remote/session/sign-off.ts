// Taking a session off the hub's list (/rc off, quit). The hub closes idle connections, so a sign-off can be lost on one it
// just closed: it is sent once more, within the same second. After /rc off nothing else removes the row (Pi keeps running).
export function hubSignOff(request: (path: string, init: RequestInit) => Promise<Response>) {
  let running: Promise<void> | undefined;
  const send = async (id: string, how: string) => {
    const signal = AbortSignal.timeout(1_000);
    for (let i = 0; i < 2; i++) try { await request(`/agent/${encodeURIComponent(id)}${how && `?${how}`}`, { method: "DELETE", signal }); return; } catch {}
  };
  return {
    /** `asleep`: session/sleep.ts signOff(). */
    send: (id: string, quit = false, asleep?: string) => (running = send(id, asleep ?? (quit ? "quit=1" : ""))),
    /** connect() waits for this, so a late sign-off never removes the new row. */
    settled: () => running,
  };
}

const ENDING = Symbol.for("phi.ended-by-signal");
const shared = globalThis as unknown as Record<symbol, { signal: boolean; name?: string } | undefined>;
/** Pi reports a /quit and a signal (its terminal or the Mac going down) the same way; this tells them apart. One listener per
 *  process, for its whole life: a /reload keeps it, and a subagent that ends in this process does not take it away. It only
 *  notes the signal: where no other handler is left, the signal still ends the process. */
export function endedBySignal(): boolean {
  const known = shared[ENDING];
  if (known) return known.signal;
  const state: { signal: boolean; name?: string } = { signal: false };
  shared[ENDING] = state;
  for (const signal of ["SIGTERM", "SIGHUP"] as const) {
    const note = () => { state.signal = true; state.name = signal; if (process.listenerCount(signal) <= 1) { process.off(signal, note); process.kill(process.pid, signal); } };
    // eslint-disable-next-line no-restricted-syntax -- guarded by the global above, so a /reload adds no second one
    process.on(signal, note);
  }
  return false;
}
/** The signal that is ending this process, by name ("signal" from a listener of an older phi, kept over a /reload). */
export const endingSignal = (): string | undefined => endedBySignal() ? shared[ENDING]?.name ?? "signal" : undefined;
