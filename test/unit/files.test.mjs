// Reading and writing bytes: only UTF-8 opens, and a byte order mark survives
// the round trip byte for byte.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { decodeXml, encodeXml, endingsOf, guardedWrite, hasEnding } from "../../docs/core/js/files.js";

const utf8 = (/** @type {string} */ s) => new TextEncoder().encode(s);
const XML = '<?xml version="1.0" encoding="UTF-8"?>\r\n<TEI>Grüße, Zweig</TEI>\n';

test("a file with a UTF-8 byte order mark is saved with it, byte-exact", () => {
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8(XML)]);
  const { text, bom } = decodeXml(bytes.buffer, "a.xml");
  assert.equal(bom, true);
  assert.equal(text, XML);
  assert.deepEqual(encodeXml(text, bom), bytes);
});

test("a file without a byte order mark gains none", () => {
  const bytes = utf8(XML);
  const { text, bom } = decodeXml(bytes, "a.xml");
  assert.equal(bom, false);
  assert.deepEqual(encodeXml(text, bom), bytes);
});

test("bytes that are not UTF-8 are refused, not replaced", () => {
  // "Grüße" in Windows-1252
  const latin = new Uint8Array([...utf8("<TEI>Gr"), 0xfc, 0xdf, ...utf8("e</TEI>")]);
  assert.throws(() => decodeXml(latin, "a.xml"), /kein gültiges UTF-8/);
});

test("an XML declaration naming another encoding is refused", () => {
  assert.throws(() => decodeXml(utf8('<?xml version="1.0" encoding="ISO-8859-1"?><TEI/>'), "a.xml"), /erklärt die Kodierung ISO-8859-1/);
  assert.equal(decodeXml(utf8("<?xml version='1.0' encoding='utf-8'?><TEI/>"), "a.xml").bom, false);
});

test("UTF-16 is refused", () => {
  assert.throws(() => decodeXml(new Uint8Array([0xff, 0xfe, 0x3c, 0x00]), "a.xml"), /UTF-16/);
});

/** A file handle whose state is a version number; `onCreate` may change it while the stream opens. */
function disk({ version = 1, failWrite = false, failAbort = false, onCreate = () => {} } = {}) {
  const log = [];
  const handle = {
    version,
    content: utf8("alt"),
    getFile: async () => new Blob([handle.content]),
    createWritable: async () => {
      log.push("create");
      onCreate(handle);
      return {
        write: async (/** @type {Uint8Array} */ data) => {
          if (failWrite) throw new Error("voll");
          handle.pending = data;
        },
        close: async () => {
          handle.content = handle.pending;
          handle.version++;
          log.push("close");
        },
        abort: async () => {
          log.push("abort");
          if (failAbort) throw new Error("Abbruch verweigert");
        },
      };
    },
  };
  return { handle, log, stamp: async (/** @type {any} */ h) => h.version };
}

test("an unchanged file is written without asking", async () => {
  const { handle, log, stamp } = disk();
  let asked = 0;
  const written = await guardedWrite(handle, utf8("neu"), { expected: 1, stamp, confirm: async () => (asked++, handle) });
  assert.equal(written?.handle, handle);
  assert.deepEqual(handle.content, utf8("neu"));
  assert.equal(asked, 0);
  assert.deepEqual(log, ["create", "close"]);
});

test("a file changed on disk is kept when the user cancels", async () => {
  const { handle, log, stamp } = disk({ version: 2 });
  const written = await guardedWrite(handle, utf8("neu"), { expected: 1, stamp, confirm: async () => null });
  assert.equal(written, null);
  assert.deepEqual(handle.content, utf8("alt"));
  assert.deepEqual(log, []);
});

test("a change while the stream opens aborts it and asks again", async () => {
  let changes = 1;
  const { handle, log, stamp } = disk({ onCreate: (h) => changes-- > 0 && h.version++ });
  let asked = 0;
  const written = await guardedWrite(handle, utf8("neu"), { expected: 1, stamp, confirm: async (h) => (asked++, h) });
  assert.equal(written?.handle, handle);
  assert.equal(asked, 1);
  assert.deepEqual(log, ["create", "abort", "create", "close"]);
});

test("an abort that fails after a change while the stream opens does not end the save, which asks again", async () => {
  let changes = 1;
  const { handle, log, stamp } = disk({ failAbort: true, onCreate: (h) => changes-- > 0 && h.version++ });
  let asked = 0;
  const written = await guardedWrite(handle, utf8("neu"), { expected: 1, stamp, confirm: async (h) => (asked++, h) });
  assert.equal(written?.handle, handle);
  assert.equal(asked, 1);
  assert.deepEqual(log, ["create", "abort", "create", "close"]);
});

test("a failed write aborts the stream and leaves the file as it was", async () => {
  const { handle, log, stamp } = disk({ failWrite: true });
  await assert.rejects(guardedWrite(handle, utf8("neu"), { expected: 1, stamp, confirm: async (h) => h }));
  assert.deepEqual(handle.content, utf8("alt"));
  assert.deepEqual(log, ["create", "abort"]);
});

test("a newly chosen file is written without comparison", async () => {
  const { handle, stamp } = disk({ version: 9 });
  const other = disk();
  const written = await guardedWrite(handle, utf8("neu"), { expected: 1, stamp, confirm: async () => other.handle });
  assert.equal(written?.handle, other.handle);
  assert.deepEqual(other.handle.content, utf8("neu"));
  assert.deepEqual(handle.content, utf8("alt"));
});

// TC-FID-03: a public document of the working set that holds ASCII characters
// only, so its UTF-16 bytes are valid UTF-8 and nothing but the encoding check
// can refuse them, and the example letter, whose UTF-16 bytes are not.
const ASCII_DOCUMENT = readFileSync(new URL("../editions/szd/data/korrespondenzen/o_szd.1481.tei.xml", import.meta.url));
const LETTER = readFileSync(new URL("../editions/szd/data/o_szd.1222.tei.xml", import.meta.url));
const utf16 = (/** @type {Buffer} */ file, /** @type {"le" | "be"} */ order) => {
  const le = Buffer.from(file.toString("utf8"), "utf16le");
  return new Uint8Array(order === "le" ? le : Buffer.from(le).swap16());
};

test("TC-FID-03 the document of ASCII characters used here is one, and its UTF-16 bytes are valid UTF-8", () => {
  assert.ok(ASCII_DOCUMENT.every((b) => b < 0x80));
  for (const order of /** @type {const} */ (["le", "be"])) {
    assert.doesNotThrow(() => new TextDecoder("utf-8", { fatal: true }).decode(utf16(ASCII_DOCUMENT, order)));
  }
  assert.ok(LETTER.some((b) => b >= 0x80));
});

test("TC-FID-03 a UTF-16 file without a byte order mark is refused as UTF-16 in its byte order, also when its bytes are valid UTF-8", () => {
  for (const order of /** @type {const} */ (["le", "be"])) {
    const named = `UTF-16${order.toUpperCase()}`;
    assert.throws(() => decodeXml(utf16(ASCII_DOCUMENT, order), "o_szd.1481.tei.xml"), new RegExp(`o_szd\\.1481\\.tei\\.xml ist in ${named} ohne Byte-Order-Mark kodiert`), `ASCII document, ${order}`);
    assert.throws(() => decodeXml(utf16(LETTER, order), "o_szd.1222.tei.xml"), new RegExp(`o_szd\\.1222\\.tei\\.xml ist in ${named} ohne Byte-Order-Mark kodiert`), `letter, ${order}`);
  }
});

/** The code points of a text as UTF-32 in one byte order, with or without a byte order mark. @param {string} text @param {boolean} little @param {boolean} bom */
const utf32 = (text, little, bom) => {
  const points = [...(bom ? "﻿" : "") + text].map((c) => /** @type {number} */ (c.codePointAt(0)));
  const bytes = new Uint8Array(points.length * 4);
  const view = new DataView(bytes.buffer);
  points.forEach((p, i) => view.setUint32(i * 4, p, little));
  return bytes;
};

test("TC-FID-03 UTF-16 and UTF-32 are each named with their byte order, with and without a byte order mark, and a UTF-32LE mark is not read as a UTF-16LE one", () => {
  const text = ASCII_DOCUMENT.toString("utf8");
  for (const order of /** @type {const} */ (["le", "be"])) {
    const marked = new Uint8Array([...utf16(Buffer.from("﻿" + text, "utf8"), order)]);
    assert.throws(() => decodeXml(marked, "a.xml"), new RegExp(`^Error: a\\.xml ist in UTF-16${order.toUpperCase()} mit Byte-Order-Mark kodiert\\.`), `UTF-16 ${order} with a mark`);
    for (const bom of [true, false]) {
      assert.throws(
        () => decodeXml(utf32(text, order === "le", bom), "a.xml"),
        new RegExp(`^Error: a\\.xml ist in UTF-32${order.toUpperCase()} ${bom ? "mit" : "ohne"} Byte-Order-Mark kodiert`),
        `UTF-32 ${order} ${bom ? "with" : "without"} a mark`,
      );
    }
  }
});

test("TC-FID-03 a file with a NUL byte anywhere is refused, also when its first bytes look like UTF-8", () => {
  // UTF-16LE of a start tag whose second character has bytes in the ASCII range: only the first unit shows the zero pattern.
  const wide = new Uint8Array(Buffer.from("<中 n='1'>abc</中>", "utf16le"));
  assert.doesNotThrow(() => new TextDecoder("utf-8", { fatal: true }).decode(wide));
  assert.throws(() => decodeXml(wide, "a.xml"), /^Error: a\.xml ist in UTF-16LE ohne Byte-Order-Mark kodiert/);
  // A NUL inside the text of an otherwise ordinary UTF-8 file.
  const letter = LETTER.toString("utf8");
  const at = letter.indexOf("Liebe Frau Meingast!");
  const nul = new Uint8Array(Buffer.from(`${letter.slice(0, at)}\u0000${letter.slice(at)}`, "utf8"));
  assert.throws(() => decodeXml(nul, "o_szd.1222.tei.xml"), /^Error: o_szd\.1222\.tei\.xml enthält in Zeile 39 ein Nullbyte\. XML erlaubt dieses Zeichen nicht, daher enthält eine XML-Datei in UTF-8 keines, vielleicht ist die Datei anders kodiert\. Der Editor öffnet nur UTF-8/);
});

test("TC-FID-03 the same documents in UTF-8 open, with and without a byte order mark", () => {
  for (const file of [ASCII_DOCUMENT, LETTER]) {
    assert.equal(decodeXml(new Uint8Array(file), "a.xml").text, file.toString("utf8"));
    assert.equal(decodeXml(new Uint8Array([0xef, 0xbb, 0xbf, ...file]), "a.xml").text, file.toString("utf8"));
  }
});

test("TC-FID-03 a UTF-32 file without a byte order mark is refused as UTF-32, although its bytes are valid UTF-8", () => {
  const points = [...ASCII_DOCUMENT.toString("utf8")].map((c) => /** @type {number} */ (c.codePointAt(0)));
  for (const little of [true, false]) {
    const bytes = new Uint8Array(points.length * 4);
    const view = new DataView(bytes.buffer);
    points.forEach((p, i) => view.setUint32(i * 4, p, little));
    assert.doesNotThrow(() => new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    assert.throws(() => decodeXml(bytes, "o_szd.1481.tei.xml"), /o_szd\.1481\.tei\.xml ist in UTF-32[LB]E ohne Byte-Order-Mark kodiert/, little ? "little endian" : "big endian");
  }
});

test("TC-FID-05 a dropped file opens by the ending the file input names, in any letter case, and never by a media type or without an ending", () => {
  const accept = readFileSync(new URL("../../docs/core/shell.html", import.meta.url), "utf8").match(/id="tei-file" type="file" accept="([^"]+)"/)?.[1] ?? "";
  const endings = endingsOf(accept);
  // A plain text opens too, as a new document (TC-NFR-03); an edition without new documents narrows the input to .xml.
  assert.deepEqual(endings, [".xml", ".txt"]);
  for (const name of ["o_szd.1222.xml", "o_szd.1222.XML", "o_szd.1222.tei.xml", "Brief.Xml", "brief.txt", "Brief.TXT"]) assert.equal(hasEnding(endings, name), true, name);
  for (const name of ["o_szd.1222", "o_szd.1222.xml.bak", "brief.text", "xml", "txt"]) assert.equal(hasEnding(endings, name), false, name);
});