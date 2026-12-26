import { remoteAppHtml } from "../web/build.ts";
import { pageUpdateScript } from "../web/remote-relay-web.ts";
import { pageBuildId } from "../transports/cloudflare/worker/src/build-id.ts";

// The page the hub serves at / and /v1/. A visitor a transport vouched for (Tailscale identity) gets the
// page that skips the token prompt.
// brook 12-18 (Mac app kept an old page after a release): the hub's page checks /version like the relay's page and reloads
// itself when idle. PHI_BUILD is a hash of the page this hub serves; /version answers only that id.
export const localBuild = pageBuildId(remoteAppHtml);
export const withLocalBuild = (html: string, build = localBuild): string => html.replace("<script>", `<script>\nconst PHI_BUILD=${JSON.stringify(build)};\n${pageUpdateScript}\n`);
const page = withLocalBuild(remoteAppHtml), trustedPage = page.replace("<head>", "<head><script>window.phiTrusted=1</script>");
export const pageHtml = (trusted: boolean): string => trusted ? trustedPage : page;
/** Where the terminal page was until 2026-12-26: a bookmark or an app that opens it goes to /; the browser keeps the #token. */
export const oldPagePath = /^\/v2\/?$/;
export const oldPageHeaders = { location: "/", "cache-control": "no-store" };
