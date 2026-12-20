import { remoteAppHtml, remoteV2Html, pageFor } from "../web/build.ts";
import { readConfig } from "../../core/config.ts";
import { pageUpdateScript } from "../web/remote-relay-web.ts";
import { pageRecycleScript } from "../web/page-recycle.ts";
import { pageBuildId } from "../transports/cloudflare/worker/src/build-id.ts";

// Which page the hub serves at / (brook 12-12, docs/page-plugins.md): the device's "New page" switch (cookie phiPage), else
// config knobs.page.v2; /v1/ and /v2/ always serve one page. A visitor a transport vouched for (Tailscale identity) gets the
// page that skips the token prompt.
// brook 12-18 (Mac app kept an old page after a release): the hub's page checks /version like the relay's page and reloads
// itself when idle. PHI_BUILD is a hash of the pages this hub serves; /version answers only that id.
export const localBuild = pageBuildId(remoteAppHtml + remoteV2Html);
export const withLocalBuild = (html: string, build = localBuild): string => html.replace("<script>", `<script>\nconst PHI_BUILD=${JSON.stringify(build)};\n${pageUpdateScript}\n${pageRecycleScript}\n`);
const trust = (html: string) => html.replace("<head>", "<head><script>window.phiTrusted=1</script>");
const v1 = withLocalBuild(remoteAppHtml), v2 = withLocalBuild(remoteV2Html);
const pages = { v1: [v1, trust(v1)], v2: [v2, trust(v2)] };
const v2Default = () => { try { return readConfig().knobs.page.v2; } catch { return false; } };
export function pageHtml(path: string, cookie: string | undefined, trusted: boolean): string {
	const v = path.startsWith("/v2") ? "v2" : path.startsWith("/v1") ? "v1" : pageFor(cookie, v2Default());
	return pages[v][trusted ? 1 : 0];
}
