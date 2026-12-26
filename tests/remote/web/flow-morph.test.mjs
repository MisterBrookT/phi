// @area ui-phone @speed pr
// Unit tests for the chat patcher (brook 11-02 iPad jumps): rows are matched by data-key, so a sliding message window
// (oldest dropped, newest added) keeps every unchanged row as the same DOM node.
// Runs the page's own morph() on linkedom, no browser (brook 11-27, test audit step 6).
import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";

const src = remoteAppHtml.match(/const drawnAs=[\s\S]*?\nfunction morph\(el,html\)\{[^\n]*/)[0];

// The page's morph() source, run against a linkedom document: `fn` sees `document` and `morph` as globals, as in the page.
async function run(fn) {
  const { document, window } = parseHTML('<html><body><div id="m"></div></body></html>');
  const morph = new Function("document", "window", src + ";return morph")(document, window);
  return new Function("document", "morph", `return (${fn})()`)(document, morph);
}

test("sliding window: drop the oldest, add the newest, every other row is the same node", async () => {
  const r = await run(() => {
    const row = k => `<div data-key="${k}">${k}</div>`, el = document.getElementById("m");
    morph(el, ["a", "b", "c", "d"].map(row).join("")); const before = [...el.children];
    morph(el, ["b", "c", "d", "e"].map(row).join("")); const after = [...el.children];
    return { text: after.map(e => e.textContent).join(""), same: before.slice(1).every((e, i) => e === after[i]) };
  });
  assert.equal(r.text, "bcde"); assert.ok(r.same);
});

test("a changed row is replaced, unchanged neighbours stay, rows without a key still patch by position", async () => {
  const r = await run(() => {
    const el = document.getElementById("m");
    morph(el, '<div data-key="a">a</div><div data-key="b">b</div><p>x</p>'); const [a, b, x] = el.children;
    morph(el, '<div data-key="a">a</div><div data-key="b">B</div><p>x</p><p>y</p>'); const c = [...el.children];
    return { html: el.innerHTML, aSame: c[0] === a, bNew: c[1] !== b, xSame: c[2] === x };
  });
  assert.equal(r.html, '<div data-key="a">a</div><div data-key="b">B</div><p>x</p><p>y</p>');
  assert.ok(r.aSame && r.bNew && r.xSame);
});

test("reorder and duplicates end in the exact new HTML", async () => {
  const r = await run(() => {
    const el = document.getElementById("m");
    morph(el, '<i data-key="a">1</i><i data-key="b">2</i><i data-key="c">3</i>');
    morph(el, '<i data-key="c">3</i>text<i data-key="a">1</i><i data-key="a">1</i>');
    const one = el.innerHTML; morph(el, ""); return [one, el.innerHTML];
  });
  assert.deepEqual(r, ['<i data-key="c">3</i>text<i data-key="a">1</i><i data-key="a">1</i>', ""]);
});

// tools 12-26 ("text selection must not change"): a node that stays is never moved, as a move drops its selection; and in a
// run of steps where one step changed, the box and the other steps stay.
test("a new row or a changed step leaves the other nodes untouched in the page", async () => {
  const r = await run(() => {
    const el = document.getElementById("m"), run = (...t) => '<div class="tools" data-key="g">' + t.map((x, i) => `<details data-tool="t${i}">${x}</details>`).join("") + "</div>";
    morph(el, '<p data-key="a">a</p><p data-key="b">b</p>' + run("one", "two"));
    const [, b, box] = el.children, first = box.children[0], moved = [], insert = el.insertBefore;
    el.insertBefore = function (n, at) { moved.push(n.textContent); return insert.call(this, n, at); };
    morph(el, '<p data-key="b">b</p><p data-key="c">c</p>' + run("one", "TWO", "three"));
    return { text: el.textContent, moved, b: el.children[0] === b, box: el.children[2] === box, first: box.children[0] === first };
  });
  assert.deepEqual(r, { text: "bconeTWOthree", moved: ["c"], b: true, box: true, first: true });
});
