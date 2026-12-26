// @area ui-mac @speed commit
// brook 2026-12-11: "no separate app": Phi Proactive.app merges into Phi.app. Phi.app is signed with brook's stable
// certificate ('TapTalk Dev'), identifier dev.brook.phi, never ad hoc, so Full Disk Access survives rebuilds; the build
// fails if the signature would be ad hoc or the leaf certificate changed.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const app = new URL("../apps/phi-mac/", import.meta.url);
const build = readFileSync(new URL("build.sh", app), "utf8");

test("build.sh signs with TapTalk Dev as dev.brook.phi and runs the signature check", () => {
	assert.match(build, /codesign --force --sign "\$IDENTITY" --identifier "\$IDENT"/);
	assert.match(build, /check-sign\.sh "\$app" "\$IDENT" "\$LEAF"/);
});

// 2026-12-27: after an app swap launchd killed 4u and msgsync ("Launch Constraint Violation"): it keeps the code requirement of
// the old app, a kickstart does not help, and "spawn scheduled" looked fine. Rule: the install boots out and bootstraps every
// loaded agent that runs Phi.app and no other, and fails by name when one does not really run.
const plist = (label, program) => `<?xml version="1.0"?><plist version="1.0"><dict><key>Label</key><string>${label}</string><key>ProgramArguments</key><array><string>${program}</string><string>--run</string></array></dict></plist>`;
function restart(states) {
	const d = mkdtempSync(join(tmpdir(), "agents-")), exe = "/Applications/Phi.app/Contents/MacOS/phi-mac"; mkdirSync(join(d, "bin")); mkdirSync(join(d, "agents"));
	for (const [label, program] of [["t.daemon", exe], ["t.sync", exe], ["t.off", exe], ["t.other", "/bin/echo"]]) writeFileSync(join(d, "agents", `${label}.plist`), plist(label, program));
	for (const [label, text] of Object.entries(states)) writeFileSync(join(d, `${label}.state`), text.map(l => `\t${l}\n`).join(""));
	writeFileSync(join(d, "bin/launchctl"), `#!/bin/sh\necho "$*" >> "${d}/calls"\n[ "$1" = print ] || exit 0\ncat "${d}/\${2##*/}.state"\n`); chmodSync(join(d, "bin/launchctl"), 0o755);
	const r = spawnSync("python3", [fileURLToPath(new URL("install.py", app)), "--agents", "/Applications/Phi.app"], { encoding: "utf8", env: { ...process.env, PATH: `${join(d, "bin")}:${process.env.PATH}`, PHI_LAUNCH_AGENTS: join(d, "agents"), PHI_AGENT_SETTLE_S: "0" } });
	return { ...r, calls: readFileSync(join(d, "calls"), "utf8").split("\n").filter(l => l && !l.startsWith("print")).map(l => l.replace(/gui\/\d+\/?|\/\S*\//g, "").replace(/\s+/g, " ").trim()) };
}
const RUNS = ["state = running", "pid = 42"], ENDED = ["state = not running", "last exit code = 0"];

test("an install boots out and bootstraps each loaded agent that runs the app", () => {
	const r = restart({ "t.daemon": RUNS, "t.sync": ENDED, "t.other": RUNS });
	assert.equal(r.status, 0, r.stdout + r.stderr);
	assert.deepEqual(r.calls, ["t.daemon", "t.sync"].flatMap(l => [`bootout ${l}`, `bootstrap ${l}.plist`, `kickstart ${l}`]));
});

test("an agent that launchd only plans to start fails the install by name", () => {
	const r = restart({ "t.daemon": ["state = spawn scheduled", "last terminating signal = Killed: 9"], "t.sync": RUNS });
	assert.equal(r.status, 1);
	assert.match(r.stdout, /t\.daemon DOES NOT RUN: state spawn scheduled/); assert.match(r.stdout, /t\.sync restarted, runs/);
});
