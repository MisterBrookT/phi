// Part of the relay deploy: wait until the relay (config remote.cloudflare.origin) serves this checkout's page (exit 0), else exit 1 so the gate
// rolls back. ~40 s, enough for Cloudflare to roll out.
import { realChecks } from "./deploy-gate.mjs";

const { remoteAppHtml } = await import("../plugins/remote/web/build.ts");
const marker = remoteAppHtml.match(/<form class="composer"[\s\S]{0,400}/)[0];
const page = realChecks({ marker }).find(c => c.name === "relay page");
if (!page) { console.log("[relay deploy] no relay origin configured"); process.exit(0); }
for (let i = 0; i < 20; i++) {
  try { await page.run(); console.log("[relay deploy] this version is live"); process.exit(0); } catch (e) { if (i === 19) { console.log(`[relay deploy] ${e.message}`); process.exit(1); } }
  await new Promise(r => setTimeout(r, 2000));
}
