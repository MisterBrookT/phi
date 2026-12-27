// @area ui-phone @speed commit
// brook's browser tab, step 1, 2026-12-27 (webtab/BRIEF.md): "Address field: Enter opens. "example.com" becomes https. "3000", ":3000",
// "localhost:3000/x" mean the Mac. Words that are not an address: say so; no search engine now." "the address reads
// localhost:3000/path, never /pin/..."
import test from "node:test";
import assert from "node:assert/strict";
import { webAddress, webShown } from "../../../../../plugins/remote/web/features/web-pane/address.ts";

const urls = {
	// a name with an ending is https
	"example.com": "https://example.com/", " Example.com/a?b=c#d ": "https://example.com/a?b=c#d", "sub.example.co.uk": "https://sub.example.co.uk/", "example.com:8443/x": "https://example.com:8443/x", "bücher.example": "https://xn--bcher-kva.example/",
	// an address with http(s) stays as it is
	"http://example.com/a": "http://example.com/a", "HTTPS://example.com": "https://example.com/",
	// a port, or localhost with one, is the Mac
	"3000": "http://localhost:3000/", ":3000": "http://localhost:3000/", "3000/x?y=1": "http://localhost:3000/x?y=1", "localhost:3000/x": "http://localhost:3000/x", "http://localhost:3000": "http://localhost:3000/", "127.0.0.1:3000/x": "http://localhost:3000/x", "localhost:3000?q=1": "http://localhost:3000/?q=1",
	// machines at home have no certificate
	"192.0.2.7:8080/x": "http://192.0.2.7:8080/x", "printer.local": "http://printer.local/",
};
test("what he typed becomes an address", () => { for (const [text, url] of Object.entries(urls)) assert.deepEqual(webAddress(text), { url }, text); });

test("what is no address says why, and nothing is searched", () => {
	for (const text of ["how to bake bread", "hello", "3.14", "me@example.com", "note: buy milk", "v1.2", "...", "https://"]) assert.match(webAddress(text).say ?? "opened", /is not an address/, text);
	for (const text of ["file:///etc/hosts", "javascript:alert(1)", "data:text/html,x", "mailto:me@example.com"]) assert.match(webAddress(text).say ?? "opened", /http and https/, text);
	assert.match(webAddress("").say, /Type an address/);
	assert.match(webAddress("localhost").say, /Add the port/);
	assert.match(webAddress("80").say, /under 1024/);
	assert.match(webAddress("70000").say, /65535/);
});

test("an address is shown as he reads it", () => {
	const at = "https://phi.example";
	for (const [url, text] of [[`${at}/pin/3000/`, "localhost:3000"], [`${at}/pin/3000/a/b?c=1`, "localhost:3000/a/b?c=1"], [`${at}/pin/3000/a/`, "localhost:3000/a/"], ["http://localhost:3000/", "localhost:3000"], ["https://example.com/", "example.com"], ["https://example.com/a", "example.com/a"], ["http://example.com/a", "http://example.com/a"]]) assert.equal(webShown(url, at), text);
});
