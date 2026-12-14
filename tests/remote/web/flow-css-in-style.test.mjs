// @area ui-phone @speed commit
// brook 12-06 (via 4u): "get pi updated to 1.8.0 safely". The nightly blamed pi 1.8.0 for flow-ui-net-pixels (timeline),
// but the cause was on main: #131 left 22-job-cards.ts closing </style> mid-piece, so the 4u rules after it
// (.foryou .fy-head{display:none}, chips, warn line) were page text, not CSS. Rule: every CSS piece of the phone page
// lands inside a <style> element; nothing between </style> and the next <style> but whitespace.
import test from "node:test";
import assert from "node:assert/strict";

test("phone page: every CSS rule sits inside a <style> element", async () => {
	const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
	const headPart = remoteAppHtml.slice(0, remoteAppHtml.indexOf("<body"));
	const stray = [...headPart.matchAll(/<\/style>([\s\S]*?)(?=<style>|<\/head>|$)/g)].map(m => m[1].trim()).filter(Boolean);
	assert.deepEqual(stray.map(s => s.slice(0, 80)), []);
});
