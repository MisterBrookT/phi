// @area ui-phone @speed commit
// brook 2026-12-08: "a large empty band (about 250pt) under the footer line, between the footer and the home indicator",
// in the iPhone Home Screen app after re-adding it. iOS 26 standalone (viewport-fit=cover + black-translucent) can start
// with a viewport shorter than the screen (WebKit 301108/301994); the root must be as tall as the large viewport in
// standalone so iOS gives the app the whole screen. Browser tabs keep height:100%.
// 2026-12-28: only for an icon of that style (it has a top inset). A new install starts below the status bar, and 100lvh counts the bar
// too (WebKit 316008), so there the root is as tall as the page.
import test from "node:test";
import assert from "node:assert/strict";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";

test("standalone (iPhone Home Screen app): the root fills the large viewport, so no band under the footer", () => {
	const m = remoteAppHtml.match(/@media\s*\(\s*display-mode:\s*standalone\s*\)\s*\{\s*html,body\{height:min\(100lvh,100% \+ 99\*var\(--safe-inset\)\)\}\s*\}/);
	assert.ok(m, "standalone rule for html,body missing");
	assert.match(remoteAppHtml, /html,body\{height:100%;/, "browser tabs keep height:100%");
});
