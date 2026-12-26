// Where the local hub lives and how to reach it: shared by every plugin that talks to the hub.
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { lstatSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { agentHome, userAgent } from "./phi-home.ts";

export const remoteHost = "127.0.0.1";
export const remoteDefaultPort = 8787;
export const remoteTokenPath = join(userAgent(), "phi-remote/token");
/** Bookmarks shown in the phone sidebar: [{ "label": "Book", "url": "https://..." }]. Local only, never in Git. */
export const remoteUploadsDir = join(userAgent(), "phi-remote/uploads");
const remoteLinksPath = join(userAgent(), "phi-remote/links.json");
export async function readRemoteLinks(path = remoteLinksPath): Promise<{ label: string; url: string }[]> {
  try {
    const raw = JSON.parse(await readFile(path, "utf8"));
    return (Array.isArray(raw) ? raw : []).flatMap((l: any) => {
      const label = String(l?.label ?? "").trim().slice(0, 60), url = String(l?.url ?? "").trim();
      return label && /^https?:\/\//.test(url) ? [{ label, url: url.slice(0, 2000) }] : [];
    }).slice(0, 20);
  } catch { return []; }
}

/** The hub token: read it, or make one (owner-only) on first use. */
export async function readRemoteToken(path = remoteTokenPath): Promise<string> {
  try {
    const token = (await readFile(path, "utf8")).trim();
    if (token.length >= 32) return token;
  } catch {}
  const token = randomBytes(24).toString("base64url");
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${token}\n`, { mode: 0o600 });
  await chmod(path, 0o600);
  return token;
}

export function remoteMemoryRoot({ home = homedir(), env = process.env } = {}): string | undefined {
  if (env.PHI_REMOTE_MEMORY_ROOT) return isAbsolute(env.PHI_REMOTE_MEMORY_ROOT) ? env.PHI_REMOTE_MEMORY_ROOT : undefined;
  const agent = agentHome(env, home);
  if (!isAbsolute(agent)) return undefined;
  const link = join(agent, "AGENTS.md");
  try {
    if (!lstatSync(link).isSymbolicLink()) return undefined;
    const target = realpathSync(link), root = dirname(target);
    if (basename(target) === "AGENTS.md" && statSync(target).isFile() && lstatSync(join(root, "skills")).isDirectory()) return root;
  } catch { /* A broken or incomplete install must not expose an unrelated cwd. */ }
  return undefined;
}
