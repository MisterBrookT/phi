// brook 2026-11-30 (testing.md rule 3, tests are hermetic): preloaded by scripts/test-run.mjs (`node --import`) into every
// test file not tagged @nightly. A TCP connect to anything but loopback fails with code EHERMETIC; unix sockets pass.
import net from "node:net";

// brook 2026-12-10 (repo split): a test sees only the packages it names, never this Mac's Pi settings (core/installed.ts).
// Nor this Mac's ~/.phi/config.json: its personal keys are unknown to the base alone. A test that needs a home sets its own.
process.env.PHI_PACKAGES ??= "";
if (!process.env.PHI_HOME) { const { mkdtempSync } = await import("node:fs"); const { tmpdir } = await import("node:os"); process.env.PHI_HOME = mkdtempSync(`${tmpdir()}/phi-test-home-`); }

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+|0\.0\.0\.0)$/i;
const target = args => {
  const a = args[0];
  if (Array.isArray(a)) return target(a);
  if (a && typeof a === "object") return a.path ? null : { host: a.host ?? "localhost", port: a.port };
  if (typeof a === "string" && !/^\d+$/.test(a)) return null; // unix socket path
  return { host: typeof args[1] === "string" ? args[1] : "localhost", port: a };
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const t = target(args);
  if (t && !LOOPBACK.test(String(t.host).replace(/^\[|\]$/g, ""))) {
    const e = Object.assign(new Error(`EHERMETIC: tests may not reach ${t.host}:${t.port} (loopback only; tag the file @nightly for real network)`), { code: "EHERMETIC" });
    process.nextTick(() => this.destroy(e));
    return this;
  }
  return connect.apply(this, args);
};

// brook 2026-12-14 (orphaned tests): four `node --test` runs of a test whose read loop spun on a closed stream lived 14 h at
// ~50% CPU; a starved event loop never runs --test-timeout, and their caller had died. So each test process gets a tiny
// out-of-process watchdog (one `sh`, a few `ps` per tick) that kills it when its runner or the runner's caller is gone, or
// when it has run past PHI_TEST_MAX_MS (default 30 min, far above the 180 s hang timeout). Tick: PHI_TEST_WATCH_MS (5 s).
const ARMED = Symbol.for("phi.test.watchdog");
if (!globalThis[ARMED] && process.platform !== "win32") {
  globalThis[ARMED] = true;
  const { spawn } = await import("node:child_process");
  const step = Math.max(50, Number(process.env.PHI_TEST_WATCH_MS) || 5000), cap = Number(process.env.PHI_TEST_MAX_MS) || 30 * 60_000;
  // T = this test process, P = its parent (the node --test runner when NODE_TEST_CONTEXT is set), G = P's parent (the caller).
  // One `ps` per tick; a start time (lstart) pins each pid, so a reused pid is never killed.
  const script = `T=$1 P=$2 CAP=$3 STEP=$4 NAP=$5 RUNNER=$6 n=0 G=
look() { TP= TS= PP= PS=; while read -r pid ppid st; do [ "$pid" = "$T" ] && TP=$ppid TS=$st; [ "$pid" = "$P" ] && PP=$ppid PS=$st; done <<END
$(ps -o pid=,ppid=,lstart= -p "$T,$P" 2>/dev/null)
END
}
look; ST=$TS SP=$PS G=$PP
[ -n "$ST" ] || exit 0
while :; do
  sleep "$NAP"; n=$((n + STEP)); look
  [ "$TS" = "$ST" ] || exit 0
  if [ "$TP" != "$P" ]; then kill -9 "$T"; exit 0; fi
  if [ "$RUNNER" = 1 ] && [ "$PP" != "$G" ]; then kill -9 "$T"; [ "$PS" = "$SP" ] && kill -9 "$P"; exit 0; fi
  if [ "$n" -ge "$CAP" ]; then kill -9 "$T"; exit 0; fi
done`;
  try {
    spawn("sh", ["-c", script, "watchdog", String(process.pid), String(process.ppid), String(cap), String(step), String(step / 1000), process.env.NODE_TEST_CONTEXT ? "1" : "0"], { detached: true, stdio: "ignore" }).unref();
  } catch {}
}
