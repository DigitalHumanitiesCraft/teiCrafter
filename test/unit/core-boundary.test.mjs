// The core as one versioned unit: its files are the ones MANIFEST.sha256
// lists, only js/boot.js imports the edition and only js/app.js reads it,
// and no file of it names an edition or the services of one. Each check is
// also shown to fail on a planted fault, since a check that cannot fail
// proves nothing.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
    writeFileSync(join(copy, "js", "plant.js"), "// Briefe von Stefan Zweig\n");
    // Variants a narrower check let through: a name inside a word, other ways of reaching the edition, files of any ending, the schema folder.
    writeFileSync(join(copy, "js", "hidden.js"), "const szdObject = 1;\nawait import(`../../edition/edition.js`);\nnew Worker(new URL('../../edition/w.js', import.meta.url));\nimport { edition } from './slots.js';\n");
    writeFileSync(join(copy, "css", "logo.svg"), "<svg><title>Stefanzweig</title></svg>\n");
    writeFileSync(join(copy, "schemas", "plant.rng"), "<grammar><!-- gams.uni-graz.at --></grammar>\n");
    // The markup and the stylesheet reach a file of the edition, quoted and unquoted.
    writeFileSync(join(copy, "shell.html"), `${readFileSync(join(CORE, "shell.html"), "utf8")}<img src="../edition/logo.png" alt="">\n`);
    writeFileSync(join(copy, "css", "plant.css"), ".a { background: url(../../edition/a.png); }\n.b { background: url('../../edition/b.png'); }\n");
    // Ordinary words that contain a name stay allowed: a branch, a branching, the astronomer, the chamois, an identifier opened by another word.
    writeFileSync(join(copy, "js", "words.js"), "// Ein Zweig der Verzweigung, der Zweig des Baums; Herschel sah eine Gams. const branchZweig = 1;\n");
    assert.deepEqual(structureProblems(copy).sort(), [
      "css/logo.svg names Stefanzweig",
      "css/plant.css reaches ../../edition/a.png",
      "css/plant.css reaches ../../edition/b.png",
      "js/app.js reaches ../../edition/edition.js",
      "js/hidden.js names szd",
      "js/hidden.js reaches ../../edition/edition.js",
      "js/hidden.js reaches ../../edition/w.js",
      "js/hidden.js reaches ./slots.js",
      "js/plant.js names Stefan Zweig",
      "schemas/plant.rng names gams",
      "shell.html reaches ../edition/logo.png",
    ]);
    assert.deepEqual(manifestProblems(copy).sort(), [
      "changed: js/app.js",
      "changed: shell.html",
      "not listed: css/logo.svg",
      "not listed: css/plant.css",
      "not listed: js/hidden.js",
      "not listed: js/plant.js",
      "not listed: js/words.js",
      "not listed: schemas/plant.rng",
    ]);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("Git converts no line ending in the core or in the files of an edition, and a converted list is named as the cause", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  // The core, the edition and its documents carry the rule themselves, so it holds in an edition
  // repository that copies these folders without this repository's root rules, and the check needs
  // no Git: a copy of the repository outside a checkout runs it as well.
  for (const dir of ["docs/core", "docs/edition", "docs/data"]) assert.equal(readFileSync(join(root, dir, ".gitattributes"), "utf8"), "* -text\n", dir);
  assert.match(readFileSync(join(CORE, "MANIFEST.sha256"), "utf8"), /  \.gitattributes\n/);
  // Inside a Git checkout, Git itself confirms that no rule of the root overrides them.
  const files = ["docs/core/js/app.js", "docs/core/MANIFEST.sha256", "docs/edition/actions.json", "docs/data/wordsworth-song.tei.xml"];
  const git = spawnSync("git", ["check-attr", "text", "--", ...files], { cwd: root, encoding: "utf8" });
  if (git.status === 0 && spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: root, encoding: "utf8" }).stdout.trim() === "true") {
    assert.equal(git.stdout.match(/: text: unset$/gm)?.length, files.length, git.stdout);
  }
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
