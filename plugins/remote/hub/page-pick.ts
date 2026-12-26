import { remoteAppHtml, remoteV2Html } from "../web/build.ts";
import { pageUpdateScript } from "../web/remote-relay-web.ts";
import { pageBuildId } from "../transports/cloudflare/worker/src/build-id.ts";

// Which page the hub serves (docs/page-plugins.md): / and /v1/ are today's page for every device (tools 12-26), /v2/ is the
// terminal page. A visitor a transport vouched for (Tailscale identity) gets the
// page that skips the token prompt.
// brook 12-18 (Mac app kept an old page after a release): the hub's page checks /version like the relay's page and reloads
// itself when idle. PHI_BUILD is a hash of the pages this hub serves; /version answers only that id.
export const localBuild = pageBuildId(remoteAppHtml + remoteV2Html);
export const withLocalBuild = (html: string, build = localBuild): string => html.replace("<script>", `<script>\nconst PHI_BUILD=${JSON.stringify(build)};\n${pageUpdateScript}\n`);
const trust = (html: string) => html.replace("<head>", "<head><script>window.phiTrusted=1</script>");
const v1 = withLocalBuild(remoteAppHtml), v2 = withLocalBuild(remoteV2Html);
const pages = { v1: [v1, trust(v1)], v2: [v2, trust(v2)] };
export const pageHtml = (path: string, trusted: boolean): string => pages[path.startsWith("/v2") ? "v2" : "v1"][trusted ? 1 : 0];
