// The two tools an edition repository runs from a teiCrafter checkout:
// tools/check-edition.mjs, which passes the example edition and reports each
// planted fault with its reason, and tools/update-core.mjs, which replaces an
// unchanged core and stops on a changed, missing or added core file, also
// when the copy rewrote its own hash list. Each case works on a copy in the
// temporary folder.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkEditionFolder, compareAnnotation, readAnnotation } from "../../tools/check-edition.mjs";
import { checkProposals } from "../../tools/check-proposals.mjs";
import { CORE, manifestOf, manifestProblems } from "../../tools/core-manifest.mjs";
import { catFiles, knownLists, updateCore } from "../../tools/update-core.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const ANNOTATION = join(REPO, "template", "example", "knowledge", "annotation.md");
const POEM_ANNOTATION = readFileSync(ANNOTATION, "utf8");
const REGISTRY = JSON.parse(readFileSync(join(REPO, "docs", "edition", "actions.json"), "utf8"));

/** A copy of the example edition as an edition repository: docs/ with core, edition and data, and its knowledge. @param {(dir: string) => Promise<void> | void} body */
async function withRepository(body) {
  const dir = mkdtempSync(join(tmpdir(), "teicrafter-edition-"));
  try {
    for (const part of ["core", "edition", "data"]) cpSync(join(REPO, "docs", part), join(dir, "docs", part), { recursive: true });
    mkdirSync(join(dir, "knowledge"));
    writeFileSync(join(dir, "knowledge", "annotation.md"), POEM_ANNOTATION);
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The problems of every check, as "check: problem". @param {Awaited<ReturnType<typeof checkEditionFolder>>} results */
const problemsOf = (results) => results.flatMap((r) => r.problems.map((p) => `${r.check}: ${p}`));

test("check-edition: the example edition passes, and so does the SZD test edition, which has no annotation document and says so", async () => {
  assert.deepEqual(problemsOf(await checkEditionFolder(REPO, { annotation: ANNOTATION, requireAnnotation: true })), []);
  const szd = await checkEditionFolder(join(REPO, "test", "editions", "szd"));
  assert.deepEqual(problemsOf(szd), []);
  const annotation = /** @type {any} */ (szd.find((r) => r.check === "annotation"));
  assert.ok(annotation.skipped);
  assert.match(annotation.notes[0], /no annotation document/);
  assert.match(problemsOf(await checkEditionFolder(join(REPO, "test", "editions", "szd"), { requireAnnotation: true })).join("\n"), /annotation: there is no annotation document/);
});

test("check-edition: a template with a place no field fills and one that is not well-formed are problems", async () => {
  const dir = mkdtempSync(join(tmpdir(), "teicrafter-template-"));
  try {
    for (const part of ["edition", "data"]) cpSync(join(REPO, "test", "editions", "szd", part), join(dir, part), { recursive: true });
    const file = join(dir, "edition", "template.tei.xml");
    const template = readFileSync(file, "utf8");
    const templateProblemsNow = async () => problemsOf(await checkEditionFolder(dir)).filter((p) => p.startsWith("template:"));
    assert.deepEqual(await templateProblemsNow(), []);
    writeFileSync(file, template.replace("{{shelfmark}}", "{{signature}}"));
    assert.match((await templateProblemsNow()).join("\n"), /signature/);
    writeFileSync(file, template.replace("</teiHeader>", "</header>"));
    assert.match((await templateProblemsNow()).join("\n"), /not well-formed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("check-proposals: it accepts the proposals in the order of the editor and names each one that needs attention", async () => {
  const letter = readFileSync(join(REPO, "test", "editions", "szd", "data", "korrespondenzen", "o_szd.1207.tei.xml"), "utf8");
  const proposals = [
    { id: "salute", text: "Liebe Frau Meingast!", element: "salute", within: "opener" },
    { id: "date", text: "11 Portland Place London, den 30.Juni 1934.", element: "dateline" },
    { id: "anna", text: "Meingast", context: { before: "Liebe Frau " }, element: "persName" },
    { id: "greeting", text: "Mit den besten Grüssen Ihr", element: "salute", within: "closer" },
    { id: "signed", text: "Stefan Zweig", element: "signed" },
    { id: "gone", text: "Dieser Satz steht nicht im Brief", element: "persName" },
    { id: "middle", text: "wird auch bald Ihre Mühe sein.", element: "signed" },
  ];
  const results = await checkProposals(join(REPO, "test", "editions", "szd"), letter, { document: "o_szd.1207", proposals });
  assert.deepEqual(results.filter((r) => !r.problem).map((r) => r.id), ["date", "salute", "anna", "signed", "greeting"]);
  assert.deepEqual(results.filter((r) => r.problem).map((r) => r.id), ["middle", "gone"]);
  const alone = await checkProposals(join(REPO, "test", "editions", "szd"), letter, { proposals: proposals.slice(0, 1) });
  assert.match(alone[0].problem, /the schema refuses <salute> in <opener>/, "the salutation cannot stand before a date line that stays a paragraph");
});

test("check-edition: the command reports in sentences and exits with 1 on a problem", async () => {
  const run = (/** @type {string[]} */ args) => spawnSync(process.execPath, [join(REPO, "tools", "check-edition.mjs"), ...args], { encoding: "utf8" });
  const good = run([REPO, "--annotation", ANNOTATION, "--require-annotation"]);
  assert.equal(good.status, 0, good.stdout);
  assert.match(good.stdout, /the edition passes every check/);
  await withRepository((dir) => {
    appendFileSync(join(dir, "docs", "core", "js", "app.js"), "// changed\n");
    const bad = run([dir]);
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /^problem {2}core: changed: js\/app\.js$/m);
    assert.doesNotMatch(bad.stdout, /^ok +core:/m, "a changed core is not also reported as matching its list");
    assert.match(bad.stdout, /1 problem in /);
  });
});

test("check-edition: a registry entry without an annotation entry, and the reverse, are both reported", () => {
  const { entries, problems } = readAnnotation(POEM_ANNOTATION);
  assert.deepEqual(problems, []);
  assert.deepEqual(compareAnnotation(REGISTRY.actions, entries), []);
  const withPlace = [...REGISTRY.actions, { element: "placeName", attributes: [] }];
  assert.deepEqual(compareAnnotation(withPlace, entries), ["`placeName` stands in the registry without an entry in the annotation document"]);
  const withoutStanza = REGISTRY.actions.filter((/** @type {any} */ a) => a.element !== "lg");
  assert.deepEqual(compareAnnotation(withoutStanza, entries), ['`lg[@type="stanza"]` has an entry in the annotation document and no action in the registry']);
});

test("check-edition: attributes, allowed values and registers are compared in both directions", () => {
  const { entries } = readAnnotation(POEM_ANNOTATION);
  const changed = structuredClone(REGISTRY.actions);
  const line = changed.find((/** @type {any} */ a) => a.element === "l");
  line.attributes.push({ name: "met" });
  line.attributes[0].values = ["1", "2"];
  const person = changed.find((/** @type {any} */ a) => a.element === "persName");
  delete person.attributes[0].registers;
  assert.deepEqual(compareAnnotation(changed, entries), [
    "`l`: the registry edits @met, which the annotation document does not describe",
    "`l` @n: the registry allows the value 1, which the annotation document does not list",
    "`l` @n: the registry allows the value 2, which the annotation document does not list",
    "`persName` @ref: the annotation document names a register, and the registry points into none",
  ]);
  const listed = readAnnotation(POEM_ANNOTATION.replace("- Attribute `n`: numbers", "- Attribute `n`: numbers\n  - Value `1`: the first line\n- Attribute `rend`: how the print sets the line"));
  assert.deepEqual(compareAnnotation(REGISTRY.actions, listed.entries), [
    "`l`: the annotation document describes @rend, which the registry does not edit",
    "`l` @n: the annotation document lists the value 1, which the registry does not allow",
  ]);
});

test("check-edition: an annotation document without any entry leaves every action of the registry without one", async () => {
  await withRepository(async (dir) => {
    const empty = join(dir, "empty.md");
    writeFileSync(empty, "# Annotation\n\nNothing described yet.\n");
    assert.match(problemsOf(await checkEditionFolder(dir, { annotation: empty })).join("\n"), /`persName` stands in the registry without an entry/);
  });
});

test("check-edition: an entry outside the form of the annotation document is named with its line", () => {
  const text = POEM_ANNOTATION.replace("### `l`\n", "### l without backticks\n\n### `l`\n").replace(/- Example: `Lucy` \(line 10\).*\n/, "");
  const { problems } = readAnnotation(text);
  assert.equal(problems.length, 2, problems.join("\n"));
  assert.match(problems[0], /^line \d+: the heading l without backticks is no key in backticks/);
  assert.match(problems[1], /^line \d+: the entry `persName` lacks Example$/);
  assert.deepEqual(readAnnotation("# Annotation\n").problems, ['has no section "## Entries", so it is not in the form a check can read']);
});

test("check-edition: an unknown slot, an action the schema refuses, and a stale document index each fail their check", async () => {
  await withRepository(async (dir) => {
    const registry = structuredClone(REGISTRY);
    registry.actions[1].attributes[0].kind = "date";
    writeFileSync(join(dir, "docs", "edition", "actions.json"), JSON.stringify(registry, null, 2));
    writeFileSync(join(dir, "docs", "data", "wordsworth-song.tei.xml"), readFileSync(join(dir, "docs", "data", "wordsworth-song.tei.xml"), "utf8").replace("<persName ref=\"#lucy\">Lucy</persName>", "<persName>Lucy</persName>"));
    const problems = problemsOf(await checkEditionFolder(dir));
    assert.equal(problems.length, 2, problems.join("\n"));
    assert.match(problems[0], /^registry: line: In the schema @n is text, but the action treats it as a date./);
    assert.match(problems[1], /^documents: the document index data\/index\.json is not in step with its documents/);
    writeFileSync(join(dir, "docs", "edition", "edition.js"), `${readFileSync(join(dir, "docs", "edition", "edition.js"), "utf8").replace("export default {", "export default {\n  actoins: 1,")}`);
    assert.match(problemsOf(await checkEditionFolder(dir)).join("\n"), /^slots: actoins: /m);
  });
});

test("check-edition: a form of new text the schema refuses fails its check", async () => {
  for (const [attribute, expected] of /** @type {const} */ ([["reason", /^$/], ["bogus", /^insertions: sign: .*bogus/]])) {
    await withRepository(async (dir) => {
      const file = join(dir, "docs", "edition", "edition.js");
      const form = { label: "Sign", place: "beside", elements: [{ element: "supplied", attributes: { [attribute]: "x" } }, { element: "pc" }] };
      writeFileSync(file, readFileSync(file, "utf8").replace("export default {", `export default {\n  insertions: ${JSON.stringify({ forms: { sign: form } })},`));
      assert.match(problemsOf(await checkEditionFolder(dir)).join("\n"), expected);
    });
  }
});

/** An edition repository with a copy of the core of this checkout, or of the core folder `core`. @param {(dir: string) => void} body @param {string} [core] */
function withCore(body, core = CORE) {
  const dir = mkdtempSync(join(tmpdir(), "teicrafter-update-"));
  try {
    cpSync(core, join(dir, "docs", "core"), { recursive: true });
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("update-core: an identical core and its list are left untouched", () => {
  withCore((dir) => {
    const files = ["js/ui.js", "MANIFEST.sha256"].map((file) => join(dir, "docs", "core", file));
    const times = () => files.map((file) => statSync(file).mtimeMs);
    for (const file of files) utimesSync(file, 1000000000, 1000000000);
    const before = times();
    const result = updateCore(dir, { known: new Map() });
    assert.ok(result.ok, result.lines.join("\n"));
    assert.deepEqual(times(), before);
    assert.match(result.lines.at(-1), /already matches/);
  });
});

test("update-core: an unchanged copy is replaced, a file of the older core is removed, and the result matches the list", () => {
  withCore((dir) => {
    const target = join(dir, "docs", "core");
    // An older state of the same version: one more file and one other byte, recorded in its list.
    writeFileSync(join(target, "js", "retired.js"), "// a module the newer core no longer has\n");
    mkdirSync(join(target, "old"));
    writeFileSync(join(target, "old", "gone.txt"), "x\n");
    appendFileSync(join(target, "js", "ui.js"), "// older\n");
    const older = manifestOf(target);
    writeFileSync(join(target, "MANIFEST.sha256"), older);
    const known = new Map([[JSON.parse(readFileSync(join(CORE, "VERSION.json"), "utf8")).version, new Set([older])]]);
    const { ok, lines } = updateCore(dir, { known });
    assert.ok(ok, lines.join("\n"));
    assert.match(lines.join("\n"), /2 removed/);
    assert.match(lines.join("\n"), /1 changed/);
    assert.deepEqual(manifestProblems(target), []);
    assert.ok(!existsSync(join(target, "js", "retired.js")) && !existsSync(join(target, "old")), "the files of the older core and their emptied folder are gone");
  });
});

test("update-core: a changed, a missing and an added core file stop the tool before anything is written, also when the copy rewrote its own list", () => {
  withCore((dir) => {
    const target = join(dir, "docs", "core");
    appendFileSync(join(target, "js", "app.js"), "// changed by the project\n");
    unlinkSync(join(target, "js", "tooltip.js"));
    writeFileSync(join(target, "js", "own.js"), "// added by the project\n");
    writeFileSync(join(target, "MANIFEST.sha256"), manifestOf(target));
    assert.deepEqual(manifestProblems(target), [], "the rewritten list hides the change from the copy's own check");
    const before = manifestOf(target);
    const { ok, lines } = updateCore(dir, { known: new Map() });
    assert.equal(ok, false);
    assert.deepEqual(lines.slice(-3).sort(), ["  changed: js/app.js", "  missing: js/tooltip.js", "  not listed: js/own.js"]);
    assert.match(lines[0], /recorded state/);
    assert.equal(manifestOf(target), before, "nothing was written");
  });
});

test("update-core: without a history the copy is compared with its own list, and the report says that this is weaker", () => {
  withCore((dir) => {
    const { ok, lines } = updateCore(dir, { known: null, dryRun: true });
    assert.ok(ok);
    assert.match(lines[0], /its own MANIFEST\.sha256, because this checkout has no Git history; a changed copy can rewrite its own list/);
    assert.match(lines.at(-1) ?? "", /Dry run/);
  });
});

test("update-core: the lists of a version are read from the Git history of the checkout, so a committed older core is recognised", () => {
  const known = knownLists();
  if (!known) return; // A checkout without Git has no history to read; the case above covers it.
  const commit = spawnSync("git", ["log", "-2", "--format=%H", "--", "docs/core/MANIFEST.sha256"], { cwd: REPO, encoding: "utf8" }).stdout.split("\n")[1];
  assert.ok(commit, "an earlier commit changed the core");
  const old = mkdtempSync(join(tmpdir(), "teicrafter-old-"));
  try {
    // The core of that commit, read from Git without touching the checkout.
    const tree = spawnSync("git", ["ls-tree", "-r", "--format=%(objectname) %(path)", commit, "docs/core"], { cwd: REPO, encoding: "utf8" }).stdout.split("\n").filter(Boolean);
    const blobs = /** @type {Buffer[]} */ (catFiles(REPO, tree.map((l) => l.slice(0, 40))));
    tree.forEach((l, i) => {
      const file = join(old, l.slice(41));
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, blobs[i]);
    });
    withCore((dir) => {
      const { ok, lines } = updateCore(dir, { known });
      assert.ok(ok, lines.join("\n"));
      const version = JSON.parse(readFileSync(join(old, "docs", "core", "VERSION.json"), "utf8")).version;
      // One state or several, because a released version can stand in the history once.
      assert.match(lines[0].replace("recorded states", "recorded state"), new RegExp(`recorded state of version ${version.replaceAll(".", "\\.")} in the history`));
      assert.deepEqual(manifestProblems(join(dir, "docs", "core")), []);
    }, join(old, "docs", "core"));
  } finally {
    rmSync(old, { recursive: true, force: true });
  }
});

test("the test server answers at the root with the edition's own index.html where it starts the editor, and otherwise with the editor of the core", async () => {
  const { DEFAULT, DOCS, serve } = await import("../serve.mjs");
  const editor = readFileSync(join(DOCS, "editor.html"), "utf8");
  const dir = mkdtempSync(join(tmpdir(), "tc-serve-"));
  try {
    const own = editor.replace("</head>", '  <link rel="stylesheet" href="edition/look.css">\n</head>');
    writeFileSync(join(dir, "index.html"), own);
    for (const [edition, want] of [[dir, own], [DEFAULT, editor], [DOCS, editor]]) {
      const server = await serve({ edition });
      try {
        for (const path of ["/", "/index.html"]) assert.equal(await (await fetch(server.origin + path)).text(), want, `${edition} ${path}`);
        assert.equal(await (await fetch(`${server.origin}/editor.html`)).text(), editor);
        // A malformed escape is refused, and the server answers the next request.
        assert.equal((await fetch(`${server.origin}/data/%E0%A4%A`)).status, 400);
        assert.equal((await fetch(`${server.origin}/editor.html`)).status, 200);
      } finally {
        await server.close();
      }
    }
  } finally {
    unlinkSync(join(dir, "index.html"));
    rmdirSync(dir);
  }
});
