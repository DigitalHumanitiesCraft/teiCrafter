// The core as one versioned unit: its files are the ones MANIFEST.sha256
// lists, only js/boot.js imports the edition and only js/app.js reads it,
// and no file of it names an edition or the services of one. Each check is
// also shown to fail on a planted fault, since a check that cannot fail
// proves nothing.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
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
    // Variants a narrower check let through: a name inside a word, other ways of reaching the edition, files of any ending, the schema folder.
    writeFileSync(join(copy, "js", "hidden.js"), "const szdObject = 1;\nawait import(`../../edition/edition.js`);\nnew Worker(new URL('../../edition/w.js', import.meta.url));\nimport { edition } from './slots.js';\n");
    writeFileSync(join(copy, "css", "logo.svg"), "<svg><title>Stefanzweig</title></svg>\n");
    writeFileSync(join(copy, "schemas", "plant.rng"), "<grammar><!-- gams --></grammar>\n");
    assert.deepEqual(structureProblems(copy).sort(), [
      "css/logo.svg names zweig",
      "js/app.js reaches ../../edition/edition.js",
      "js/hidden.js names szd",
      "js/hidden.js reaches ../../edition/edition.js",
      "js/hidden.js reaches ../../edition/w.js",
      "js/hidden.js reaches ./slots.js",
      "js/plant.js names Zweig",
      "schemas/plant.rng names gams",
    ]);
    assert.deepEqual(manifestProblems(copy).sort(), ["changed: js/app.js", "not listed: css/logo.svg", "not listed: js/hidden.js", "not listed: js/plant.js", "not listed: schemas/plant.rng"]);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("Git converts no line ending in the core or in the documents of an edition, and a converted list is named as the cause", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const attributes = execFileSync("git", ["check-attr", "text", "--", "docs/core/js/app.js", "docs/core/MANIFEST.sha256", "docs/data/wordsworth-song.tei.xml"], { cwd: root, encoding: "utf8" });
  assert.equal(attributes.match(/: text: unset$/gm)?.length, 3, attributes);
  // The core carries the rule itself, so it holds in an edition repository without this repository's root rules.
  assert.equal(readFileSync(join(CORE, ".gitattributes"), "utf8"), "* -text\n");
  assert.match(readFileSync(join(CORE, "MANIFEST.sha256"), "utf8"), /  \.gitattributes\n/);
  const copy = mkdtempSync(join(tmpdir(), "teicrafter-core-"));
  try {
    cpSync(CORE, copy, { recursive: true });
    writeFileSync(join(copy, "MANIFEST.sha256"), readFileSync(join(CORE, "MANIFEST.sha256"), "utf8").replaceAll("\n", "\r\n"));
    assert.deepEqual(manifestProblems(copy).length, 1);
    assert.match(manifestProblems(copy)[0], /CRLF.*\.gitattributes/);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("the hash list is written for this repository's core only, never for a copy", () => {
  const copy = mkdtempSync(join(tmpdir(), "teicrafter-core-"));
  try {
    cpSync(CORE, copy, { recursive: true });
    appendFileSync(join(copy, "js", "app.js"), "// changed\n");
    const run = spawnSync(process.execPath, [fileURLToPath(new URL("../../tools/core-manifest.mjs", import.meta.url)), copy, "--write"], { encoding: "utf8" });
    assert.equal(run.status, 1, run.stdout);
    assert.deepEqual(manifestProblems(copy), ["changed: js/app.js"]);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
