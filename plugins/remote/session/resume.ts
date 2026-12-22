import { quiet, quietly } from "../../core/stale.ts";

const RETRY_DELAY_MS = 250;

/** Keep the old row through one deferred retry, without blocking Pi's reload. */
export function remoteResume<T>(connect: (ctx: T, phase: (name: string) => void) => Promise<void>, disconnect: (keep: boolean, pending: boolean) => Promise<void>, log: (message: string) => void, warn: (ctx: T, phase: string) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let work: Promise<void> | undefined;
  let cancelled = false;
  const attempt = async (ctx: T, retry: boolean) => {
    let phase = "setup";
    try { await connect(ctx, name => { phase = name; }); }
    catch {
      log(`resume ${retry ? "retry" : "initial"} failed: ${phase}`);
      try { await disconnect(cancelled || !retry, retry); }
      catch { log("resume cleanup failed"); }
      if (cancelled) return;
      if (retry) warn(ctx, phase);
      else timer = setTimeout(quietly(() => {
        timer = undefined;
        void quiet(() => run(ctx, true));
      }), RETRY_DELAY_MS);
    }
  };
  const run = (ctx: T, retry: boolean) => {
    work = attempt(ctx, retry).finally(() => { work = undefined; });
    return work;
  };
  const cancel = async () => {
    const pending = timer !== undefined || work !== undefined;
    cancelled = true;
    clearTimeout(timer); timer = undefined;
    if (work) await work;
    return pending;
  };
  return { start: (ctx: T) => { cancelled = false; return run(ctx, false); }, cancel };
}
