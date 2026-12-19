// A test's own tmux server: kill it and remove its socket file (kill-server leaves the file; ~400 piled up in
// /private/tmp/tmux-<uid> by 12-19).
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";

const socketDir = () => join(process.env.TMUX_TMPDIR || "/tmp", `tmux-${process.getuid?.() ?? 0}`);
export function killTmux(socket, tmux = "tmux") {
	try { execFileSync(tmux, ["-L", socket, "kill-server"], { stdio: "ignore" }); } catch { /* not running */ }
	rmSync(join(socketDir(), socket), { force: true });
}
