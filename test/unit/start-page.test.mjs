// The start page of the public address: every file it names exists, it loads
// nothing from another host, and its prompt is the one of the guide.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const DOCS = new URL("../../docs/", import.meta.url);
const page = readFileSync(new URL("index.html", DOCS), "utf8");
const values = (/** @type {RegExp} */ re) => [...page.matchAll(re)].map((m) => m[1]);

test("every local file the start page names exists", () => {
  const local = values(/(?:href|src|srcset)="([^"]+)"/g).filter((v) => !/^(https:|#)/.test(v));
  const named = local.map((v) => new URL(v, DOCS));
  assert.ok(named.length > 0);
  for (const url of named) {
    assert.ok(existsSync(fileURLToPath(url)), url.pathname);
  }
});

test("the start page loads nothing from another host", () => {
  const loaded = [...values(/(?:src|srcset)="([^"]+)"/g), ...values(/<link [^>]*href="([^"]+)"/g)];
  assert.deepEqual(loaded.filter((v) => /^(https?:)?\/\//.test(v)), []);
});

test("the prompt on the start page is the prompt of the guide and states the core boundary", () => {
  const shown = /<pre id="prompt"[^>]*>([^]*?)<\/pre>/.exec(page)?.[1];
  const guide = readFileSync(new URL("../../guide.md", import.meta.url), "utf8");
  assert.ok(shown);
  const prompt = shown.replaceAll("\r\n", "\n").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
  assert.equal(prompt, /```text\r?\n([^]*?)\r?\n```/.exec(guide)?.[1].replaceAll("\r\n", "\n"));
  assert.match(prompt, /build my edition in a separate repository following the guide\./);
  assert.match(prompt, /Leave the clone and docs\/core unchanged\./);
  assert.match(prompt, /ask before publishing anything\./);
});
