// The pairing link for any transport, shown as text (brook 12-08: a desktop pastes it) and as a QR for a phone camera:
// a 0600 PNG in a 0700 temp folder, opened on the Mac, removed on cleanup. The link is a password.
import { execFile } from "node:child_process";
import { mkdtemp, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
type Command = (name: string, args: string[]) => Promise<string>;
const run: Command = async (name, args) => (await exec(name, args, { timeout: 4_000, maxBuffer: 1024 * 1024 })).stdout;

export async function openPairingQR(link: string, command: Command = run): Promise<{ message: string; cleanup?: () => Promise<void> }> {
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), "phi-remote-pair-"));
    await chmod(directory, 0o700);
    const image = join(directory, "pair.png");
    await command("qrencode", ["-t", "PNG", "-s", "8", "-m", "4", "-o", image, link]);
    await chmod(image, 0o600);
    await command(process.platform === "darwin" ? "open" : "xdg-open", [image]);
    return { message: `Pairing link (treat it as a password): ${link}  Or scan the QR with your phone camera.`, cleanup: () => rm(directory!, { recursive: true, force: true }) };
  } catch {
    if (directory) await rm(directory, { recursive: true, force: true });
    return { message: `Pairing link (treat it as a password): ${link}` };
  }
}
