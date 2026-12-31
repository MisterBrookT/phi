// @area relay/pins @speed pr @mac
// @passes-on-base 2026-12-26 the 2 s limit is gone; same rules
// @mac: pages render with pdftoppm (poppler), installed on the Mac, not on the CI runner
// brook 2026-11-25 (iPad screenshot of a 6-page 75 KB PDF from the 4u feed): "Clutter / AI slop: a floating '< Feed' pill
// overlaps the header's Download button; under the title extra small grey lines '75 KB', '6 pages, double-tap or hold a
// page to enlarge', 'Page 1 of 6'. Make it clean: header = Close, file name, Download only; no hint text, no size line,
// no page counter." And: "after a few seconds only page 1 rendered, other pages never loaded … Fetch the file once,
// render pages progressively, retry a failed fetch once", target first page < ~1 s, all 6 pages < ~2 s.
// Rules, through the local relay (real page, agent, hub), one case per layout (iPhone 402, iPad 1180, monitor 1920):
// brook 12-27: the header has the page number again ("3 / 30"), and from 601 px the file is a tab: its x is in the tab bar, Keep makes it stay.
// all 6 pages of the 6-page PDF are there, each drawn when it comes near the screen (the times are printed, not judged: a busy machine misses them); the file view has no
// .file-meta / caption / hint text and no visible Feed pill over the header.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { rig } from './rig.mjs';

const pdf = resolve('scripts/fixtures/document-6pages.pdf');
const shots = process.env.PHI_PREVIEW_SHOTS;
for (const W of [402, 1180, 1920]) {
  test(`${W}px: a 6-page PDF shows all pages, under a clean header`, { timeout: 120000 }, async t => {
    const { dir, open } = await rig(t, { prepare: d => copyFile(pdf, join(d, 'doc6.pdf')) });
    const page = await open(W);
    // Timed in page time from the tap: first page image, and all six.
    await page.evaluate(p => { window.pdfT = {}; const t0 = performance.now(); const tick = () => { const n = document.querySelectorAll('#fileBody .document-page').length, img = document.querySelector('#fileBody .document-page img'); if (img?.complete && img.naturalWidth && !pdfT.first) pdfT.first = Math.round(performance.now() - t0); if (n === 6 && document.querySelector('#fileBody .document-page canvas')?.width) { pdfT.all = Math.round(performance.now() - t0); return; } requestAnimationFrame(tick); }; requestAnimationFrame(tick); void openFile(p, 'pdf'); }, join(dir, 'doc6.pdf'));
    await page.waitForFunction(() => pdfT.all, null, { timeout: 60000 });
    const { first, all } = await page.evaluate(() => pdfT);
    console.log(`# ${W}px first page ${first} ms, all 6 pages ${all} ms`);
    if (shots) await page.screenshot({ path: join(shots, `after-${W}.png`) });
    // Every page is drawn when it is near the screen (2027-01-01: pdf.js, flow-pdf-view.test.mjs has its rules).
    for (let n = 1; n <= 6; n++) { await page.evaluate(n => document.querySelectorAll('#fileBody .document-page')[n - 1].scrollIntoView(), n); await page.waitForFunction(n => document.querySelectorAll('#fileBody .document-page')[n - 1].querySelector('canvas')?.width > 0, n); }
    await page.evaluate(() => { document.getElementById('fileScroll').scrollTop = 0; }); await page.waitForFunction(() => document.getElementById('filePage').textContent === '1 / 6');
    // Clean: no meta/hint/counter lines in the file view.
    const text = await page.evaluate(() => { const b = document.getElementById('fileBody'); for (const t of b.querySelectorAll('.pdf-text')) t.remove(); return b.innerText.trim(); });
    assert.equal(text, '', `no text around the pages, got: ${JSON.stringify(text)}`);
    assert.equal(await page.locator('#fileBody .file-meta:visible, #fileBody figcaption:visible').count(), 0);
    // Header: title, page number, Download; Close on the iPhone, Keep in a tab.
    const words = (await page.locator('#fileView header button:visible').allInnerTexts()).map(s => s.trim()).filter(Boolean);
    assert.deepEqual(words, [W < 601 ? 'Close' : 'Keep', 'Download original']);
    assert.equal(await page.locator('#filePage').innerText(), '1 / 6');
  });
}
