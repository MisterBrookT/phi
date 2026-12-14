// @area ui-phone @speed commit
// brook 2026-12-08: "a large empty band (about 250pt) under the footer line, between the footer and the home indicator",
// in the iPhone Home Screen app after re-adding it. iOS 26 standalone (viewport-fit=cover + black-translucent) can start
// with a viewport shorter than the screen (WebKit 301108/301994); the root must be as tall as the large viewport in
// standalone so iOS gives the app the whole screen. Browser tabs keep height:100%.
import test from "node:test";
import assert from "node:assert/strict";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";

test("standalone (iPhone Home Screen app): the root fills the large viewport, so no band under the footer", () => {
	const m = remoteAppHtml.match(/@media\s*\(\s*display-mode:\s*standalone\s*\)\s*\{\s*html,body\{height:100lvh\}\s*\}/);
	assert.ok(m, "standalone rule html,body{height:100lvh} missing");
	assert.match(remoteAppHtml, /html,body\{height:100%;/, "browser tabs keep height:100%");
});
