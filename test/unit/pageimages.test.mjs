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
    { label: "1r", address: "bilder/seite-1.jpg", problem: "", surface: { id: "s1", n: "" } },
    { label: "2", address: "bilder/seite-2.jpg", problem: "", surface: { id: "s2", n: "" } },
    { label: "3", address: "https://bilder.example.org/3.jpg", problem: "", surface: null },
    { label: "4", address: "bilder/seite-4.jpg", problem: "", surface: { id: "s4", n: "" } },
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

// TC-FAC-03: an image service the edition names for the graphics of the facsimile.
const CODEX = `<facsimile>
    <surface xml:id="page_9" n="1r"><graphic url="00000009.jpg"/></surface>
    <surface xml:id="page_10" n="1v"><graphic url="00000010.jpg"/></surface>
    <surface xml:id="page_11" n="2r"><graphic url="00000011.jpg"/></surface>
  </facsimile>`;
const service = (/** @type {string} */ url) => {
  const stem = /^(\d{8})\.jpg$/.exec(url)?.[1];
  return stem ? `https://iiif.example.org/images/${stem}.jp2/info.json` : null;
};

test("TC-FAC-03 a page break shows the image of the surface its @facs names, through the image service of the edition, never by its position", () => {
  // A book cut from the middle of a codex begins with the second surface.
  const pages = /** @type {any[]} */ (teiPages(TEI(CODEX, '<pb n="1v" facs="#page_10"/><p>a</p><pb n="2r" facs="#page_11"/><p>b</p>')));
  assert.deepEqual(pages.map((p) => [p.label, p.address, p.surface]), [["1v", "00000010.jpg", { id: "page_10", n: "1v" }], ["2r", "00000011.jpg", { id: "page_11", n: "2r" }]]);
  /** @type {unknown[]} */
  const asked = [];
  const built = viewerPages(pages, null, null, (url, surface) => (asked.push([url, surface]), service(url)));
  assert.deepEqual(built.pages.map((p) => p.tileSource), ["https://iiif.example.org/images/00000010.jp2/info.json", "https://iiif.example.org/images/00000011.jp2/info.json"]);
  assert.deepEqual(asked[0], ["00000010.jpg", { id: "page_10", n: "1v" }]);
  assert.equal(built.needsFolder, false, "a file of the computer needs no folder where the service shows its images");
  assert.equal(built.folderHelps, true, "but a folder may show them without a network connection");
  assert.ok(built.pages.every((p) => !p.problem));
  assert.equal(built.pages[0].name, "00000010.jpg", "the page names the image the document names");
});

test("TC-FAC-03 an address the service does not give is loaded as the document writes it, a chosen folder that holds the image comes first, and the service address is loaded only over http or https", () => {
  const pages = /** @type {any[]} */ (teiPages(TEI(CODEX.replace("00000011.jpg", "bilder/rest.png"), '<pb facs="#page_10"/><p>a</p><pb facs="#page_11"/><p>b</p>')));
  const listed = viewerPages(pages, "http://127.0.0.1:8000/data/buch.tei.xml", null, service);
  assert.deepEqual(listed.pages.map((p) => p.tileSource), ["https://iiif.example.org/images/00000010.jp2/info.json", { type: "image", url: "http://127.0.0.1:8000/data/bilder/rest.png" }]);
  const folder = { name: "scans", files: [{ path: "scans/00000010.jpg", file: new Blob(["x"], { type: "image/jpeg" }) }] };
  const local = viewerPages(pages, null, folder, service);
  assert.equal(local.pages[0].local, "scans/00000010.jpg");
  for (const url of local.made) URL.revokeObjectURL(url);
  assert.equal(listed.pages[0].address, "https://iiif.example.org/images/00000010.jp2/info.json", "an image that does not load is named by the address asked");
  assert.deepEqual(viewerPages(pages, "http://127.0.0.1:8000/data/buch.tei.xml", null, () => /** @type {any} */ (5)).pages[1].tileSource, { type: "image", url: "http://127.0.0.1:8000/data/bilder/rest.png" }, "an answer that is no string is none");
  const hostile = viewerPages(pages, null, null, () => "javascript:alert(1)");
  assert.match(hostile.pages[0].problem, /javascript/);
  assert.equal(hostile.pages[0].tileSource, null);
});
