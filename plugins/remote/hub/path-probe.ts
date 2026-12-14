// Path probe (brook 12-04): "measure Cloudflare relay vs Tailscale from the real phone, speed and stability, over a day".
// The phone page pings the hub over every enabled transport's path (transports/index.ts probePaths) every 30 s and posts the results here; rows go to phi.db table path_probe.
// GET /api/ping needs no token and returns only the Mac time; scripts/path-report.mjs summarizes the table.
import type { DatabaseSync } from "node:sqlite";
import { open } from "../../core/phidb.ts";

const made = new Set<DatabaseSync>();
function probeDb(h?: string): DatabaseSync {
  const db = open(h);
  if (!made.has(db)) {
    db.exec(`CREATE TABLE IF NOT EXISTS path_probe(ts INTEGER, device TEXT, path TEXT, network TEXT, origin TEXT, ok INTEGER, ms INTEGER);
    CREATE INDEX IF NOT EXISTS path_probe_ts ON path_probe(ts);`);
    made.add(db);
  }
  return db;
}

const str = (v: unknown, n: number) => typeof v === "string" && v ? v.slice(0, n) : null;
const num = (v: unknown) => v == null || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.round(Number(v)));
function row(r: any, input: any) {
  const path = str(r?.path, 20), ts = num(r?.ts);
  if (!path || !/^[a-z]+$/.test(path) || !ts) return;
  return [ts, str(input?.device, 20) ?? "?", path, str(r?.network ?? input?.network, 20), str(input?.origin, 200), r?.ok ? 1 : 0, num(r?.ms)] as const;
}
/** Stores a batch from the page ({device, origin, network?, rows: [{ts, path, ok, ms, network?}]}); returns how many were kept. */
export function recordProbes(input: any, h?: string): number {
  const rows = Array.isArray(input?.rows) ? input.rows.slice(0, 500) : [];
  const insert = probeDb(h).prepare("INSERT INTO path_probe(ts,device,path,network,origin,ok,ms) VALUES(?,?,?,?,?,?,?)");
  let n = 0;
  for (const r of rows) { const v = row(r, input); if (v) { insert.run(...v); n++; } }
  return n;
}
