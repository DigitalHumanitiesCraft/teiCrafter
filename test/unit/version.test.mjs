// One number names one state of the core: the version stands in several files,
// and a person who cites, reports or takes over a core has to find the same
// one everywhere. Between two releases the core carries the next number with
// the ending -dev, and README and CITATION.cff keep naming the released one.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (/** @type {string} */ path) => readFileSync(`${ROOT}${path}`, "utf8");

/** Every place that contradicts the version of the core, one line each. @param {(path: string) => string} text */
function versionProblems(text) {
  const problems = [];
  const version = JSON.parse(text("docs/core/VERSION.json")).version;
  const dev = version.endsWith("-dev");
  const released = /^## (\d+\.\d+\.\d+)$/m.exec(text("CHANGELOG.md"))?.[1];
  if (!/^\d+\.\d+\.\d+(-dev)?$/.test(version)) problems.push(`VERSION.json holds ${version}`);
  if (dev !== /^## Unreleased$/m.test(text("CHANGELOG.md"))) problems.push("the section Unreleased stands exactly while the version ends in -dev");
  const newer = version.localeCompare(String(released), "en", { numeric: true }) > 0 && !version.startsWith(`${released}-`);
  if (dev ? !newer : version !== released) problems.push(`CHANGELOG.md: the newest version is ${released}`);
  const named = JSON.parse(text("package.json")).version;
  if (named !== version) problems.push(`package.json: ${named}`);
  for (const [place, pattern] of /** @type {[string, RegExp][]} */ ([
    ["README.md", /\bVersion (\d+\.\d+\.\d+)/g],
    ["CITATION.cff", /^version: "(.*)"$/gm],
  ])) {
    const found = [...text(place).matchAll(pattern)].map((m) => m[1]);
    if (!found.length || found.some((f) => f !== released)) problems.push(`${place}: ${found.join(", ") || "no version"}`);
  }
  return problems;
}

test("every place that names the version agrees with VERSION.json and the changelog", () => {
  assert.deepEqual(versionProblems(read), []);
});

test("a version raised in one place alone is found in every other", () => {
  const raised = (/** @type {string} */ path) => (path === "docs/core/VERSION.json" ? '{ "version": "99.0.0" }' : read(path));
  assert.equal(versionProblems(raised).some((p) => p.startsWith("CHANGELOG.md")), true);
  assert.equal(versionProblems(raised).some((p) => p.startsWith("package.json")), true);
  const older = (/** @type {string} */ path) => (path.endsWith(".json") ? '{ "version": "0.1.0-dev" }' : path === "CHANGELOG.md" ? `## Unreleased\n\n${read(path)}` : read(path));
  assert.equal(versionProblems(older).some((p) => p.startsWith("CHANGELOG.md")), true, "a -dev number below the released one passes");
  const cited = (/** @type {string} */ path) => (path === "CITATION.cff" ? 'version: "99.0.0"\n' : read(path));
  assert.deepEqual(versionProblems(cited), ["CITATION.cff: 99.0.0"]);
});

test("the core of a tagged version is the core of its tag", (t) => {
  const { version } = JSON.parse(read("docs/core/VERSION.json"));
  const list = spawnSync("git", ["show", `v${version}:docs/core/MANIFEST.sha256`], { cwd: ROOT, encoding: "utf8" });
  if (list.status !== 0) return t.skip(`no tag v${version} in this checkout`);
  assert.equal(read("docs/core/MANIFEST.sha256"), list.stdout, "the core changed after its release and needs the next number with -dev");
});
