// Taking a session off the hub's list (/rc off, quit). The hub closes idle connections, so a sign-off can be lost on one it
// just closed: it is sent once more, within the same second. After /rc off nothing else removes the row (Pi keeps running).
export function hubSignOff(request: (path: string, init: RequestInit) => Promise<Response>) {
  let running: Promise<void> | undefined;
  const send = async (id: string) => {
    const signal = AbortSignal.timeout(1_000);
    for (let i = 0; i < 2; i++) try { await request(`/agent/${encodeURIComponent(id)}`, { method: "DELETE", signal }); return; } catch {}
  };
  return {
    send: (id: string) => (running = send(id)),
    /** connect() waits for this, so a late sign-off never removes the new row. */
    settled: () => running,
  };
}
