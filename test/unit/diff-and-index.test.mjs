// The two blocks of the former single browser script that need no browser: the line
// comparison itself, and the document list being in step with the files, since
// a stale data/index.json would show wrong titles, pages or states. Each check
// keeps its name from that script. The conflict-marker unit test of text.test.mjs
// asserts other inputs, and no unit test compared an exact diff or the index.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { conflictMarkers, lineDiff } from "../../docs/core/js/diff.js";
import { buildIndex, INDEX_FILE } from "../../tools/build-document-index.mjs";

/** @param {string} name @param {() => boolean | Promise<boolean>} holds */
const check = (name, holds) => test(name, async () => assert.ok(await holds()));

const marks = (/** @type {{ kind: string, text: string }[]} */ d) => d.map((l) => `${l.kind === "same" ? " " : l.kind === "del" ? "-" : "+"}${l.text}`).join(",");

check("line diff finds replaced, removed and added lines", () => marks(lineDiff("a\nb\nc\nd\ne", "a\nB\nc\ne\nf")) === " a,-b,+B, c,-d, e,+f");
check("line diff of equal texts has no changes", () => lineDiff("x\r\ny", "x\r\ny").every((l) => l.kind === "same"));
check("conflict markers found with their lines", () => JSON.stringify(conflictMarkers("a\n<<<<<<< HEAD\nb\n=======\nc\n>>>>>>> x\n")) === '[{"line":2,"kind":"start"},{"line":4,"kind":"middle"},{"line":6,"kind":"end"}]');

check("data/index.json is in step with the files (node tools/build-document-index.mjs)", async () => (await buildIndex()) === readFileSync(INDEX_FILE, "utf8").replace(/\r\n/g, "\n"));
