// The Pi's half of hub/controls.ts: before it runs a Stop, a command or an action, it tells the hub "I have it", and learns
// which ones the page was already told did not arrive. Those are left out.
type Request = (path: string, init: RequestInit) => Promise<Response>;
const ctlOf = (prompt: unknown) => (prompt as { ctl?: string } | null)?.ctl;

/** The prompts to run, in order. No answer from the hub: run them all; the page then says it was not confirmed. None when this
 *  instance ended meanwhile (a reload): the hub hands the messages out again to the next one. */
export async function confirmed<P>(prompts: P[], sessionId: string, request: Request, ended: AbortSignal): Promise<P[]> {
  const ids = prompts.map(ctlOf).filter(Boolean);
  if (!ids.length) return prompts;
  try {
    const res = await request(`/agent/${encodeURIComponent(sessionId)}/taken`, { method: "POST", body: JSON.stringify({ ids }), signal: AbortSignal.timeout(2_000) });
    const { run } = (await res.json()) as { run?: string[] };
    if (ended.aborted) return [];
    return run ? prompts.filter(p => { const ctl = ctlOf(p); return !ctl || run.includes(ctl); }) : prompts;
  } catch { return ended.aborted ? [] : prompts; }
}
