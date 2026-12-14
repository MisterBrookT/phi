import { remoteAppHtml, remoteV2Html, pageFor } from "../web/build.ts";
import { readConfig } from "../../core/config.ts";

// Which page the hub serves at / (brook 12-12, docs/page-plugins.md): the device's "New page" switch (cookie phiPage), else
// config knobs.page.v2; /v1/ and /v2/ always serve one page. A visitor a transport vouched for (Tailscale identity) gets the
// page that skips the token prompt.
const trust = (html: string) => html.replace("<head>", "<head><script>window.phiTrusted=1</script>");
const pages = { v1: [remoteAppHtml, trust(remoteAppHtml)], v2: [remoteV2Html, trust(remoteV2Html)] };
const v2Default = () => { try { return readConfig().knobs.page.v2; } catch { return false; } };
export function pageHtml(path: string, cookie: string | undefined, trusted: boolean): string {
	const v = path.startsWith("/v2") ? "v2" : path.startsWith("/v1") ? "v1" : pageFor(cookie, v2Default());
	return pages[v][trusted ? 1 : 0];
}
