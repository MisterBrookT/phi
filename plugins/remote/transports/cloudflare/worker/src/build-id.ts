import { remoteAppHtml } from "../../../../web/build.ts";
import { remoteRelayWebScript } from "../../../../web/remote-relay-web.ts";

// The page the relay serves and its build id (FNV-1a of the page). One function for the Worker (/version) and for
// scripts/release.mjs --follow, which compares it with the served build to know whether the relay needs a deploy.
export const relayPage = (): string => remoteAppHtml.replace("<script>", `<script>\n${remoteRelayWebScript}\n`);
export function pageBuildId(page: string): string { let h = 2166136261; for (let i = 0; i < page.length; i++) h = Math.imul(h ^ page.charCodeAt(i), 16777619); return (h >>> 0).toString(36); }

