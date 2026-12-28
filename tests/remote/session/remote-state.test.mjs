// @area ui-phone @speed commit
// brook 11-03 (loud fan): idle sessions burned 10-25% CPU. Profile of an idle session: imageRef took 2.3 s of every 20 s,
// re-validating and sha256-hashing every image in the whole history (MBs of base64) on every snapshot, several times per message.
// The same image part must be checked and hashed once; the result stays exact.
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { imageRef, remoteMessages } from "../../../plugins/remote/session/remote-state.ts";

const data = Buffer.alloc(800_000, 7).toString("base64").slice(0, 1_000_000);
const part = { type: "image", mimeType: "image/png", data };
const history = Array.from({ length: 40 }, (_, i) => [
  { role: "assistant", timestamp: i, content: [{ type: "toolCall", id: "t" + i, name: "read", arguments: { path: "x.png" } }] },
  { role: "toolResult", toolCallId: "t" + i, content: [{ type: "text", text: "ok" }, { ...part }] },
]).flat();

test("imageRef is exact: same id as a fresh sha256, unsupported parts still rejected", () => {
  const want = createHash("sha256").update("image/png").update(data).digest("hex");
  assert.equal(imageRef(part).id, want);
  assert.equal(imageRef({ ...part }).id, want, "a copy with the same bytes gets the same id");
  assert.equal(imageRef({ ...part, data: data.slice(0, -4) + "AAAA" }).id === want, false, "different bytes, different id");
  assert.equal(imageRef({ ...part, mimeType: "image/tiff" }), undefined);
  assert.equal(imageRef({ ...part, data: "not base64!" }), undefined);
  // Regression: a rejected type for the same bytes must not poison the cache for a valid one (and back).
  const small = Buffer.from("same bytes").toString("base64");
  assert.equal(imageRef({ type: "image", mimeType: "image/svg+xml", data: small }), undefined);
  assert.ok(imageRef({ type: "image", mimeType: "image/png", data: small }));
  assert.equal(imageRef({ type: "image", mimeType: "image/jpeg", data: small }).id, createHash("sha256").update("image/jpeg").update(small).digest("hex"));
  assert.equal(imageRef({ type: "image", mimeType: "image/png", data: small }).id, createHash("sha256").update("image/png").update(small).digest("hex"));
});

test("re-rendering an idle history (40 tool images) is cheap: images are not re-hashed per snapshot", () => {
  remoteMessages(history); // first render pays once
  const t = performance.now();
  for (let i = 0; i < 20; i++) remoteMessages(history);
  const per = (performance.now() - t) / 20;
  assert.ok(per < 15, `one snapshot of the history took ${per.toFixed(1)} ms`);
});

// 2026-12-28: a state note (core/inject.ts `passive`) is a step of the run on the page, any other message a card; the mark must reach it.
test("a state note carries its short text; new input does not", () => {
	const say = passive => remoteMessages([{ role: "custom", customType: "phi-todo-state", content: "Job 7 failed: update step 2", timestamp: 1, details: { inject: { kind: "todo reminder", summary: "job 7 failed, update step 2", ...(passive ? { passive } : {}) } } }])[0];
	assert.equal(say(true).note, "job 7 failed, update step 2"); assert.ok(say(true).block);
	assert.equal("note" in say(false), false);
});
