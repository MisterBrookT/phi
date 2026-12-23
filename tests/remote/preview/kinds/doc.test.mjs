// @area relay/pins @speed pr @mac
import assert from "node:assert/strict";
import { access, copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { previewRemoteDocument, previewSheet } from "../../../../plugins/remote/preview/kinds/doc.ts";

async function home(t) {
  const path = await mkdtemp(join(tmpdir(), "phi-preview-test-"));
  t.after(() => rm(path, { recursive: true, force: true, maxRetries: 5 }));
  return path;
}

test("PDF metadata and distinct real rendered pages, with strict page validation", async t => {
  const dir = await home(t), pdf = join(dir, "document.pdf");
  await copyFile(resolve("scripts/fixtures/document-multipage.pdf"), pdf);
  const roots = { home: dir, hubRoot: dir };
  const meta = await previewRemoteDocument(pdf, null, roots);
  assert.equal(meta.status, 200);
  assert.equal(meta.kind, "pages");
  assert.ok(meta.pages >= 2);
  const first = await previewRemoteDocument(pdf, "1", roots);
  const second = await previewRemoteDocument(pdf, "2", roots);
  assert.equal(first.mimeType, "image/jpeg");
  assert.equal(first.page, 1);
  assert.ok(first.data.length < 1_000_000);
  assert.notEqual(first.data, second.data);
  for (const bad of ["0", "1;echo hacked", "-1", "1.2", "999999"]) assert.equal((await previewRemoteDocument(pdf, bad, roots)).status, 400);
  assert.equal((await previewRemoteDocument(pdf, String(meta.pages + 1), roots)).status, 400);
  assert.equal((await previewRemoteDocument("/etc/passwd", null, roots)).status, 404);
});

test("corrupt and oversized sources fail explicitly; runner receives argv not shell", async t => {
  const dir = await home(t), pdf = join(dir, "a;touch hacked.pdf");
  await writeFile(pdf, "broken");
  const roots = { home: dir, hubRoot: dir };
  let args;
  const runner = async (command, argv) => {
    args = [command, argv];
    throw Error("Command failed: encrypted password");
  };
  const result = await previewRemoteDocument(pdf, null, roots, runner);
  assert.match(result.error, /password-protected/);
  assert.deepEqual(args, ["pdfinfo", [await realpath(pdf)]]);
  await writeFile(pdf, Buffer.alloc(20 * 1024 * 1024 + 1));
  assert.equal((await previewRemoteDocument(pdf, null, roots, runner)).status, 413);
});

test("PPT and PPTX conversion operates on a private copy and rejects excessive page counts", async t => {
  const dir = await home(t);
  for (const extension of ['ppt', 'pptx']) {
    const source = join(dir, 'original.' + extension);
    await writeFile(source, 'synthetic presentation');
    let copiedSource;
    const runner = async (command, args, options) => {
      if (command.includes('soffice')) {
        assert.equal(options.timeout, 90_000);
        assert.deepEqual(args.slice(1, 5), ['--headless', '--convert-to', 'pdf', '--outdir']);
        copiedSource = args.at(-1);
        assert.notEqual(copiedSource, source);
        assert.match(copiedSource, /phi-document-preview-/);
        assert.equal(await readFile(copiedSource, 'utf8'), 'synthetic presentation');
        assert.equal(args[5], join(copiedSource, '..'));
        assert.equal(args[0], `-env:UserInstallation=${new URL(`file://${join(args[5], 'profile')}`).href}`);
        await writeFile(join(args[5], 'source.pdf'), '%PDF-mock');
        return { stdout: '' };
      }
      assert.equal(command, 'pdfinfo');
      return { stdout: 'Pages: 201\nEncrypted: no\n' };
    };
    const result = await previewRemoteDocument(source, null, { home: dir, hubRoot: dir }, runner);
    assert.equal(result.status, 415);
    assert.match(result.error, /too many pages/);
    await assert.rejects(access(copiedSource), /ENOENT/, 'failed conversion cleans its temporary source');
  }
});

test('missing converter, timeout and missing output fail explicitly without leaking private copies', async t => {
  const dir = await home(t), source = join(dir, 'slides; echo unsafe.pptx');
  await writeFile(source, 'slides');
  for (const scenario of ['missing', 'timeout', 'output']) {
    let copiedSource;
    const runner = async (command, args) => {
      assert.match(command, /soffice$/);
      copiedSource = args.at(-1);
      assert.equal(await readFile(copiedSource, 'utf8'), 'slides');
      if (scenario === 'missing') throw Object.assign(Error('spawn failed'), { code: 'ENOENT' });
      if (scenario === 'timeout') throw Object.assign(Error('process stopped'), { killed: true, signal: 'SIGTERM' });
      return { stdout: 'conversion success', stderr: '' };
    };
    const result = await previewRemoteDocument(source, null, { home: dir, hubRoot: dir }, runner);
    assert.equal(result.status, 415);
    assert.match(result.error, scenario === 'missing' ? /install Poppler or LibreOffice/ : scenario === 'timeout' ? /timed out/ : /conversion failed/);
    await assert.rejects(access(copiedSource), /ENOENT/);
  }
});

test("real PPTX conversion through LibreOffice when requested", async t => {
  if (process.env.PHI_TEST_LIBREOFFICE !== '1') return t.skip('LibreOffice integration requires PHI_TEST_LIBREOFFICE=1');
  const dir = await home(t), path = join(dir, "slides.pptx");
  await copyFile(resolve("scripts/fixtures/document-slides.pptx"), path);
  const result = await previewRemoteDocument(path, null, { home: dir, hubRoot: dir });
  assert.equal(result.status, 200, result.error);
  assert.ok(result.pages >= 2);
});

// brook 2026-05 (iPad): "slow and not sharp". Rule: a page is rendered at the width the phone asks for (its width x devicePixelRatio),
// clamped to 400..1600px; no width keeps the old 1100. Width is the page's width, not its longer side.
test("page renders at the requested pixel width, clamped", async t => {
  const dir = await home(t), pdf = join(dir, "document.pdf");
  await copyFile(resolve("scripts/fixtures/document-multipage.pdf"), pdf);
  const roots = { home: dir, hubRoot: dir };
  const widthOf = b64 => { const b = Buffer.from(b64, "base64"); for (let i = 2; i < b.length;) { const m = b[i + 1], len = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc2) return b.readUInt16BE(i + 7); i += 2 + len; } };
  for (const [asked, want] of [["1206", 1206], ["2360", 1600], ["50", 400], [null, 1100], ["abc", 1100]])
    assert.equal(widthOf((await previewRemoteDocument(pdf, "1", roots, undefined, asked)).data), want, `width ${asked}`);
});

// tools 2026-12-24 (nightly-1224): sample.xlsx timed out three nights running, its LibreOffice conversion took 93 s of 90 on a
// Mac short of memory. Rule: an Excel file is shown from Quick Look alone; LibreOffice only runs when Quick Look has no table
// or stopped at its limit (4,096 rows or 256 columns, silently), so no cell goes missing.
test("an Excel file is shown by Quick Look without starting LibreOffice", async t => {
  const dir = await home(t), file = join(dir, "sample.xlsx"), used = [];
  await copyFile(resolve("tests/remote/files/fixtures/sample.xlsx"), file);
  const real = (await import("node:util")).promisify((await import("node:child_process")).execFile);
  const r = await previewSheet(file, { home: dir, hubRoot: dir }, (command, args, options) => { used.push(command); return real(command, args, options); });
  assert.equal(r.status, 200, r.error);
  assert.match(r.html, /<td>Sea Wren<\/td><td>310<\/td>/);
  assert.deepEqual(used, ["qlmanage"]);
});

test("every sheet is shown under its name; a sheet Quick Look cut or could not read goes to LibreOffice", async t => {
  const dir = await home(t), file = join(dir, "book.xlsx");
  await writeFile(file, "synthetic workbook");
  const table = (rows, columns = 1) => `<html><style>x</style><body><table>${"<col>".repeat(columns)}${"<tr><td>cell</td></tr>".repeat(rows)}</table></body></html>`;
  const preview = async pages => {
    let office = false;
    const r = await previewSheet(file, { home: dir, hubRoot: dir }, async (command, args) => {
      if (command === "qlmanage") {
        const out = join(args[2], "source.xlsx.qlpreview"); await mkdir(out);
        for (const [name, html] of Object.entries(pages)) await writeFile(join(out, name), html);
      } else { office = true; await writeFile(join(args.at(-1), "..", "source.html"), "<table><tr><td>from office</td></tr></table>"); }
      return { stdout: "" };
    });
    assert.equal(r.status, 200, r.error);
    return { office, html: r.html };
  };
  const tab = (name, href) => `<div class="TabViewItem"><div class="TabHeader">${name}</div><a href="${href}"></a></div>`;
  const two = await preview({ "Preview.html": tab("Alpha", "A1.html") + tab("Beta", "A2.html"), "A1.html": table(1), "A2.html": table(2) });
  assert.equal(two.office, false);
  assert.match(two.html, /<h3>Alpha<\/h3>[\s\S]*<h3>Beta<\/h3>/);
  assert.equal(two.html.match(/<td>cell<\/td>/g).length, 3);
  for (const [why, pages] of [["rows", { "Preview.html": table(4096) }], ["columns", { "Preview.html": table(1, 256) }], ["no table", { "Preview.html": "<html></html>" }], ["nothing", {}],
    ["second sheet cut", { "Preview.html": tab("Alpha", "A1.html") + tab("Beta", "A2.html"), "A1.html": table(1), "A2.html": table(4096) }]]) {
    const r = await preview(pages);
    assert.ok(r.office && /from office/.test(r.html), why);
  }
});
