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
