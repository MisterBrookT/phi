// @area relay/pins @speed commit
// Regression (11-03): the page grew a second <script> tag and only the first got the CSP nonce, so the
// browser blocked the app script and neither phone nor iPad could connect.
// 71db7cb port: the keep-open shim is tagged <script data-keep-open>; tags with attributes get the nonce too.
import assert from "node:assert/strict";
import test from "node:test";
import worker from "../../../../../../plugins/remote/transports/cloudflare/worker/src/index.ts";

test("every script tag on the relay page carries the CSP nonce", async () => {
	const res = await worker.fetch(new Request("https://rc.test/"), {});
	const nonce = res.headers.get("content-security-policy").match(/'nonce-([^']+)'/)[1];
	const html = await res.text();
	const tags = html.match(/<script\b[^>]*>/g);
	assert.ok(tags.length >= 2);
	for (const tag of tags) assert.ok(tag.startsWith(`<script nonce="${nonce}"`), tag);
});
