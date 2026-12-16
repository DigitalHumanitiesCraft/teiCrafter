// The two blocks of the former single browser script that need no browser: the line
// comparison itself, and the document list being in step with the files, since
// a stale data/index.json would show wrong titles, pages or states. Each check
// keeps its name from that script. The conflict-marker unit test of text.test.mjs
// asserts other inputs, and no unit test compared an exact diff or the index.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { conflictMarkers, lineDiff } from "../../docs/core/js/diff.js";
import { buildIndex, DOCS, indexFileOf } from "../../tools/build-document-index.mjs";
import { SZD } from "../serve.mjs";

/** @param {string} name @param {() => boolean | Promise<boolean>} holds */
const check = (name, holds) => test(name, async () => assert.ok(await holds()));

const marks = (/** @type {{ kind: string, text: string }[]} */ d) => d.map((l) => `${l.kind === "same" ? " " : l.kind === "del" ? "-" : "+"}${l.text}`).join(",");

check("line diff finds replaced, removed and added lines", () => marks(lineDiff("a\nb\nc\nd\ne", "a\nB\nc\ne\nf")) === " a,-b,+B, c,-d, e,+f");
check("line diff of equal texts has no changes", () => lineDiff("x\r\ny", "x\r\ny").every((l) => l.kind === "same"));
check("conflict markers found with their lines", () => JSON.stringify(conflictMarkers("a\n<<<<<<< HEAD\nb\n=======\nc\n>>>>>>> x\n")) === '[{"line":2,"kind":"start"},{"line":4,"kind":"middle"},{"line":6,"kind":"end"}]');

check(
  "data/index.json is in step with the files (node tools/build-document-index.mjs test/editions/szd --list test/editions/szd/tools/working-set.json)",
  async () => (await buildIndex(SZD, { list: join(SZD, "tools", "working-set.json") })) === readFileSync(await indexFileOf(SZD), "utf8").replace(/\r\n/g, "\n"),
);

test("the document index is built for any edition folder, the poem edition with its files and without collections", async () => {
  const { collections } = JSON.parse(await buildIndex(DOCS));
  assert.deepEqual(
    collections.map((/** @type {any} */ c) => [c.key, c.label, c.documents.map((/** @type {any} */ d) => [d.path, d.objectId, d.status])]),
    [["documents", "Beispieledition", [["data/wordsworth-song.tei.xml", "wordsworth-song", "draft"]]]],
  );
  assert.equal(await indexFileOf(DOCS), join(DOCS, "data", "index.json"));
});

/** An edition folder of the given files under data/, removed after the body. @param {string} edition @param {Record<string, string>} files @param {(dir: string) => Promise<void>} body */
async function withEdition(edition, files, body) {
  const dir = mkdtempSync(join(tmpdir(), "teicrafter-index-"));
  try {
    mkdirSync(join(dir, "edition"));
    writeFileSync(join(dir, "edition", "edition.js"), edition);
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir, path, ".."), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const tei = (/** @type {string} */ title) => `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc><titleStmt><title>${title}</title></titleStmt></fileDesc></teiHeader><text><body><p/></body></text></TEI>`;

test("the document index takes file names with spaces and letters beyond ASCII", async () => {
  await withEdition('export default { name: "Briefe" };\n', { "data/Brief an Ödön.tei.xml": tei("An Ödön"), "data/Gedicht über Linz.xml": tei("Linz") }, async (dir) => {
    const { collections } = JSON.parse(await buildIndex(dir));
    assert.deepEqual(
      collections[0].documents.map((/** @type {any} */ d) => [d.path, d.objectId, d.title]),
      [
        ["data/Brief an Ödön.tei.xml", "Brief an Ödön", "An Ödön"],
        ["data/Gedicht über Linz.xml", "Gedicht über Linz", "Linz"],
      ],
    );
  });
});

test("the document index refuses an object id that stands twice, naming both files", async () => {
  const edition = 'export default { name: "Briefe", collections: [{ key: "a", label: "A", description: "" }, { key: "b", label: "B", description: "" }] };\n';
  await withEdition(edition, { "data/a/brief.tei.xml": tei("A"), "data/b/brief.tei.xml": tei("B") }, async (dir) => {
    await assert.rejects(buildIndex(dir), /objectId brief stands twice, for data\/a\/brief\.tei\.xml and data\/b\/brief\.tei\.xml/);
  });
});
