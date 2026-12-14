// Static mobile web app served by the remote-control hub. Kept dependency-free so the hub has no build step.

import { remoteIconPngBase64, remoteIconSvg } from "./icon.ts";

export { remoteIconSvg };
/** The 180px opaque PNG apple-touch-icon (iOS ignores SVG and blackens transparency). */
export const remoteIconPng = Uint8Array.from(atob(remoteIconPngBase64), c => c.charCodeAt(0));

export const remoteManifest = JSON.stringify({
  name: "phi",
  short_name: "phi",
  display: "standalone",
  background_color: "#f5f5f7",
  theme_color: "#f5f5f7",
  start_url: "/",
  icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }, { src: "/icon.png", sizes: "180x180", type: "image/png", purpose: "any" }],
});

