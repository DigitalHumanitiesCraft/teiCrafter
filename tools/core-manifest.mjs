// The hash list of the core: MANIFEST.sha256 in docs/core names the SHA-256
// of every other file of that folder, in the format of sha256sum, so a file
// changed since the list was written is found. A changed, missing or added
// file fails the check. The list is written for this repository's own core
// only: written for a copy, it would declare any change of that copy correct.
// docs/core/.gitattributes keeps Git from converting line endings in the core,
// so an edition repository holds its bytes whatever its settings.
//
//   node tools/core-manifest.mjs            checks docs/core against its list
//   node tools/core-manifest.mjs --write    writes the list after a change of docs/core
//   node tools/core-manifest.mjs DIR        checks the core folder DIR, such as docs/core of an edition repository

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The core folder of this repository. */
export const CORE = fileURLToPath(new URL("../docs/core/", import.meta.url));
const NAME = "MANIFEST.sha256";

/** Every file below `dir` as a path relative to it with forward slashes, sorted. @param {string} dir */
export function files(dir) {
  /** @param {string} at @returns {string[]} */
  const walk = (at) => readdirSync(at, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(at, d.name)) : [join(at, d.name)]));
  return walk(dir)
    .map((f) => relative(dir, f).split(sep).join("/"))
    .filter((f) => f !== NAME)
    .sort();
}

/** The hash list of a core folder as it is now. @param {string} [dir] */
export function manifestOf(dir = CORE) {
  return files(dir)
    .map((f) => `${createHash("sha256").update(readFileSync(join(dir, f))).digest("hex")}  ${f}\n`)
    .join("");
}

/**
 * What differs between a core folder and its recorded hash list, one line per
 * file; empty when the folder is the one the list describes.
 * @param {string} [dir]
 * @returns {string[]}
 */
export function manifestProblems(dir = CORE) {
  let recorded;
  try {
    recorded = readFileSync(join(dir, NAME), "utf8");
  } catch {
    return [`${NAME} is missing; write it with node tools/core-manifest.mjs --write`];
  }
  // A list with CRLF was converted on checkout, and so probably was every text file of the core.
  if (recorded.includes("\r\n")) return [`${NAME} has CRLF line endings: Git converted the core on checkout. docs/core/.gitattributes must be committed with it`];
  return differences(dir, recorded);
}

/** @param {string} text the text of a MANIFEST.sha256 */
export function manifestHashes(text) {
  return new Map(text.split("\n").filter(Boolean).map((line) => [line.slice(66), line.slice(0, 64)]));
}

/**
 * What differs between a core folder and a hash list given as text, one line
 * per file: a file the list names that is missing or changed, and a file the
 * list does not name. The list of the folder itself is never compared.
 * @param {string} dir @param {string} recorded the text of a MANIFEST.sha256
 * @returns {string[]}
 */
export function differences(dir, recorded) {
  const want = manifestHashes(recorded);
  const have = manifestHashes(manifestOf(dir));
  const problems = [];
  for (const [file, hash] of want) {
    if (!have.has(file)) problems.push(`missing: ${file}`);
    else if (have.get(file) !== hash) problems.push(`changed: ${file}`);
  }
  for (const file of have.keys()) if (!want.has(file)) problems.push(`not listed: ${file}`);
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const dir = resolve(args.find((a) => !a.startsWith("--")) ?? CORE);
  if (args.includes("--write")) {
    if (relative(dir, CORE) !== "") {
      console.log(`--write writes the list of this repository's core (${resolve(CORE)}) only, not of ${dir}`);
      process.exitCode = 1;
    } else {
      writeFileSync(join(dir, NAME), manifestOf(dir));
      console.log(`${NAME} written for ${files(dir).length} files`);
    }
  } else {
    const problems = manifestProblems(dir);
    for (const p of problems) console.log(p);
    if (problems.length) {
      console.log(`${dir} differs from its ${NAME}`);
      process.exitCode = 1;
    } else console.log(`${dir} matches its ${NAME}`);
  }
}
