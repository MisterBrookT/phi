import { remoteAppHtml, remoteV2Html } from "../../../../web/build.ts";
import { remoteRelayWebScript } from "../../../../web/remote-relay-web.ts";

// The page the relay serves and its build id (FNV-1a of the page). One function for the Worker (/version) and for
// scripts/release.mjs --follow, which compares it with the served build to know whether the relay needs a deploy.
export const relayPage = (html = remoteAppHtml): string => html.replace("<script>", `<script>\n${remoteRelayWebScript}\n`);
/** The new page (brook 12-12), served at /v2/ and at / for a device whose "New page" switch is on. */
export const relayV2Page = (): string => relayPage(remoteV2Html);
export function pageBuildId(page: string): string { let h = 2166136261; for (let i = 0; i < page.length; i++) h = Math.imul(h ^ page.charCodeAt(i), 16777619); return (h >>> 0).toString(36); }

