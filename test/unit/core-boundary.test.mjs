// The core as one versioned unit: its files are the ones MANIFEST.sha256
// lists, only js/boot.js imports the edition, and no file of it names an
// edition or the services of one. Each check is also shown to fail on a
// planted fault, since a check that cannot fail proves nothing.

import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CORE, manifestProblems } from "../../tools/core-manifest.mjs";
import { structureProblems } from "../../tools/check-structure.mjs";

test("the core matches its MANIFEST.sha256", () => {
  assert.deepEqual(manifestProblems(), []);
});

test("VERSION.json names the version of the core", () => {
  assert.equal(JSON.parse(readFileSync(join(CORE, "VERSION.json"), "utf8")).version, "0.2.0");
});

test("only js/boot.js imports the edition, and no file of the core names an edition or its services", () => {
  assert.deepEqual(structureProblems(), []);
});

test("both checks fail on a planted fault in a copy of the core", () => {
  const copy = mkdtempSync(join(tmpdir(), "teicrafter-core-"));
  try {
    cpSync(CORE, copy, { recursive: true });
    appendFileSync(join(copy, "js", "app.js"), 'const plant = await import("../../edition/edition.js");\n');
    writeFileSync(join(copy, "js", "plant.js"), "// Briefe von Zweig\n");
    assert.deepEqual(structureProblems(copy).sort(), ["js/app.js imports ../../edition/edition.js", "js/plant.js names Zweig"]);
    assert.deepEqual(manifestProblems(copy).sort(), ["changed: js/app.js", "not listed: js/plant.js"]);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
