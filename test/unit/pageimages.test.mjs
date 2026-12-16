// TC-FAC-01 and TC-FAC-02: the pages a document names in its own facsimile,
// tied to its page breaks, and where each image comes from: an address of
// the web, an address beside a document of the list, or a file of a folder
// the person opened, found by the longest ending of its path.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { leavesFolder, matchInFolder, placeOf, teiPages, viewerPages } from "../../docs/core/js/pageimages.js";
import { pageAtOffset } from "../../docs/core/js/tei.js";

const TEI = (/** @type {string} */ facsimile, /** @type {string} */ body) => `<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader><fileDesc><titleStmt><title>Heft</title></titleStmt></fileDesc></teiHeader>
  ${facsimile}
  <text><body>${body}</body></text>
</TEI>
`;
const SURFACES = `<facsimile>
    <surface xml:id="s1"><graphic url="bilder/seite-1.jpg"/></surface>
    <surface xml:id="s2" start="#p2"><graphic xml:id="g2" url="bilder/seite-2.jpg"/></surface>
  </facsimile>`;

test("TC-FAC-02 pb/@facs ties a page to a surface, to a graphic or to an address, and surface/@start ties a surface to its page", () => {
  const text = TEI(SURFACES.replace("</facsimile>", '<surface xml:id="s4"><graphic xml:id="g4" url="bilder/seite-4.jpg"/></surface></facsimile>'),
    '<pb n="1r" facs="#s1"/><p>a</p><pb xml:id="p2"/><p>b</p><pb facs="https://bilder.example.org/3.jpg"/><p>c</p><pb facs="#g4"/><p>d</p>');
  assert.deepEqual(teiPages(text), [
    { label: "1r", address: "bilder/seite-1.jpg", problem: "" },
    { label: "2", address: "bilder/seite-2.jpg", problem: "" },
    { label: "3", address: "https://bilder.example.org/3.jpg", problem: "" },
    { label: "4", address: "bilder/seite-4.jpg", problem: "" },
  ]);
});

test("TC-FAC-02 the pages are counted as the caret counts them, and a page without an image says why", () => {
  const body = '<pb facs="#s1"/><p>a</p><pb facs="#nichts"/><p>b</p><pb/><p>c</p>';
  const text = TEI(SURFACES, body);
  const pages = /** @type {any[]} */ (teiPages(text));
  assert.equal(pages.length, 3);
  const c = text.indexOf("c</p>");
  assert.equal(pageAtOffset(text, c), 2, "the third page break is page index 2 for the caret and the list");
  assert.match(pages[1].problem, /#nichts/);
  assert.match(pages[2].problem, /kein Bild zu/);
});

test("TC-FAC-02 without any tie the surfaces are the pages in their order, and a document without images has no TEI facsimile", () => {
  assert.deepEqual(/** @type {any[]} */ (teiPages(TEI(SURFACES.replace(' start="#p2"', ""), "<p>a</p>"))).map((p) => p.address), ["bilder/seite-1.jpg", "bilder/seite-2.jpg"]);
  assert.equal(teiPages(TEI("", "<pb/><p>a</p>")), null);
  // A graphic in a comment or an attribute value names nothing.
  assert.equal(teiPages(TEI('<!-- <facsimile><surface><graphic url="x.jpg"/></surface></facsimile> -->', '<p title="&lt;graphic url=&quot;y.jpg&quot;/>">a</p>')), null);
});

test("TC-FAC-02 the longest ending of the path that exists in the folder decides, an ambiguous or missing image is no match", () => {
  const files = ["scans/heft1/seite-2.jpg", "scans/heft2/seite-2.jpg", "scans/heft2/seite-3.jpg"].map((path) => ({ path, file: new Blob() }));
  assert.equal(/** @type {any} */ (matchInFolder("../heft2/seite-2.jpg", files)).file.path, "scans/heft2/seite-2.jpg");
  assert.equal(/** @type {any} */ (matchInFolder("C:\\Daten\\heft2\\seite-2.jpg", files)).file.path, "scans/heft2/seite-2.jpg");
  assert.equal(/** @type {any} */ (matchInFolder("file:///D:/x/seite-3.jpg", files)).file.path, "scans/heft2/seite-3.jpg");
  assert.deepEqual(/** @type {any} */ (matchInFolder("bilder/seite-2.jpg", files)).candidates.map((/** @type {any} */ f) => f.path), ["scans/heft1/seite-2.jpg", "scans/heft2/seite-2.jpg"]);
  assert.deepEqual(/** @type {any} */ (matchInFolder("seite-4.jpg", files)).candidates, []);
  assert.deepEqual(/** @type {any} */ (matchInFolder("Seite-3.jpg", files)).candidates, [], "letter case counts");
});

test("TC-SEC-03 an address of the document is loaded only over http or https, relative to the document of the list, else from the opened folder", () => {
  const base = "https://edition.example.org/data/heft.tei.xml";
  assert.deepEqual(placeOf("bilder/1.jpg", base), { url: "https://edition.example.org/data/bilder/1.jpg" });
  assert.deepEqual(placeOf("bilder/1.jpg", null), { path: "bilder/1.jpg" });
  assert.deepEqual(placeOf("C:\\scans\\1.jpg", null), { path: "C:\\scans\\1.jpg" });
  assert.deepEqual(placeOf("file:///C:/scans/1.jpg", null), { path: "file:///C:/scans/1.jpg" });
  for (const bad of ["javascript:alert(1)", "data:image/png;base64,AAAA", "blob:https://x/1", "file:///etc/passwd", "JaVaScRiPt:x"]) {
    assert.ok("scheme" in placeOf(bad, base), bad);
  }
  assert.ok("scheme" in placeOf("data:x", null));
});

test("TC-FAC-02 the viewer gets an object address for a matched file, which is returned for revoking, and a sentence for every page without one", () => {
  const pages = /** @type {any[]} */ (teiPages(TEI(SURFACES, '<pb facs="#s1"/><p>a</p><pb xml:id="p2"/><p>b</p>')));
  const none = viewerPages(pages, null, null);
  assert.equal(none.needsFolder, true);
  assert.ok(none.pages.every((p) => !p.tileSource && /Bildordner öffnen/.test(p.problem)));
  const folder = { name: "bilder", files: [{ path: "bilder/seite-2.jpg", file: new Blob(["x"], { type: "image/jpeg" }) }] };
  const local = viewerPages(pages, null, folder);
  assert.match(local.pages[0].problem, /liegt nicht im geöffneten Ordner bilder/);
  assert.equal(/** @type {any} */ (local.pages[1].tileSource).url, local.made[0]);
  assert.equal(local.pages[1].local, "bilder/seite-2.jpg", "the page knows the file it shows, to name it when it is no image");
  assert.match(local.made[0], /^blob:/);
  for (const url of local.made) URL.revokeObjectURL(url);
  // A file that differs in letter case alone is named, since the disk of the person may find it where a web server will not.
  const cased = viewerPages(pages, null, { name: "bilder", files: [{ path: "bilder/Seite-1.JPG", file: new Blob() }] });
  assert.equal(cased.pages[0].problem, "Seite 1: Das Bild bilder/seite-1.jpg liegt nicht im geöffneten Ordner bilder. Dort liegt bilder/Seite-1.JPG, das sich nur in Groß- und Kleinschreibung unterscheidet. Die meisten Webserver unterscheiden sie, daher schreibt @url den Namen am besten genau so.");
  assert.equal(cased.made.length, 0);
  const listed = viewerPages(pages, "http://127.0.0.1:8000/data/heft.tei.xml", null);
  assert.deepEqual(listed.pages.map((p) => /** @type {any} */ (p.tileSource).url), ["http://127.0.0.1:8000/data/bilder/seite-1.jpg", "http://127.0.0.1:8000/data/bilder/seite-2.jpg"]);
  assert.equal(listed.needsFolder, false);
});

test("TC-FAC-02 an image whose path leaves the folder of the document with „..“ loads from the opened folder, and its page says that a published site needs the folder above", () => {
  assert.deepEqual(["../bilder/a.jpg", "bilder/../../a.jpg", "..\\a.jpg", "bilder/a.jpg", "bilder/../a.jpg", "./a.jpg", "/a.jpg", "https://x.org/../a.jpg"].map(leavesFolder), [true, true, true, false, false, false, false, false]);
  const pages = /** @type {any[]} */ (teiPages(TEI('<facsimile><surface xml:id="s1"><graphic url="../bilder/seite-1.jpg"/></surface><surface xml:id="s2"><graphic url="bilder/seite-2.jpg"/></surface></facsimile>', '<pb facs="#s1"/><p>a</p><pb facs="#s2"/><p>b</p>')));
  const folder = { name: "bilder", files: [{ path: "bilder/seite-1.jpg", file: new Blob(["x"]) }, { path: "bilder/seite-2.jpg", file: new Blob(["x"]) }] };
  const local = viewerPages(pages, null, folder);
  for (const url of local.made) URL.revokeObjectURL(url);
  assert.ok(local.pages[0].tileSource);
  assert.equal(local.pages[0].note, "Seite 1: Der Pfad ../bilder/seite-1.jpg führt mit „..“ aus dem Ordner des Dokuments hinaus. Am Computer lädt das Bild aus dem geöffneten Ordner, auf einer veröffentlichten Website nur, wenn der Ordner darüber mit veröffentlicht ist.");
  assert.equal(local.pages[1].note, "");
});
