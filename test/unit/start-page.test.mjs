// The start page of the public address: every file it names exists, it loads
// nothing from another host, and its buttons reach the editor and the poem.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const DOCS = new URL("../../docs/", import.meta.url);
const page = readFileSync(new URL("index.html", DOCS), "utf8");
const values = (/** @type {RegExp} */ re) => [...page.matchAll(re)].map((m) => m[1]);

test("every local file the start page names exists", () => {
  const local = values(/(?:href|src|srcset)="([^"]+)"/g).filter((v) => !/^(https:|#)/.test(v));
  const named = local.flatMap((v) => {
    const url = new URL(v, DOCS);
    const doc = url.searchParams.get("doc");
    return doc ? [url, new URL(doc, DOCS)] : [url];
  });
  assert.ok(named.some((u) => u.pathname.endsWith("/editor.html")));
  assert.ok(named.some((u) => u.pathname.endsWith(".tei.xml")));
  for (const url of named) {
    url.search = "";
    assert.ok(existsSync(fileURLToPath(url)), url.pathname);
  }
});

test("the start page loads nothing from another host", () => {
  const loaded = [...values(/(?:src|srcset)="([^"]+)"/g), ...values(/<link [^>]*href="([^"]+)"/g)];
  assert.deepEqual(loaded.filter((v) => /^(https?:)?\/\//.test(v)), []);
});
