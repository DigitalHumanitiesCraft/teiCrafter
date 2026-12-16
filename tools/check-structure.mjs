// The boundary of the core in its files: only js/boot.js reaches the
// edition, no markup or stylesheet names a file of it, only js/app.js, the composition root, reads it from js/slots.js,
// and no file of the core names an edition, a holding or an authority
// service of one project. Every file is searched, whatever its ending, the
// TEI schema included; only the vendored libraries, which are third-party
// files, and the hash list stay out.
//
//   node tools/check-structure.mjs [DIR]   checks docs/core, or the core folder DIR

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const CORE = fileURLToPath(new URL("../docs/core/", import.meta.url));
/**
 * Names of editions, their holdings and services that a file of the core must
 * not carry. A name that no ordinary word contains is found also as part of a
 * word, so szdObject or SZDPER are found. A name that is also an ordinary word
 * or a part of one, as Zweig (branch, Verzweigung), Gams (chamois) and Hersch
 * (Herschel), is found only in the forms a project writes: the full name, or
 * the name standing alone or opening an identifier, an address or a path.
 */
const PROJECTS = [/szd/i, /lobid/i, /wenzelsbibel/i, /stefan[\s_-]*zweig/i, /\bGAMS\b|\bgams(?![a-z])/, /\b[Hh]ersch(?![a-z])/, /\bzweig(?![a-z])/];
/**
 * A string or template literal with an edition/ path segment, however it is
 * used: a static or dynamic import, a worker, a fetch, an attribute of the
 * markup or an import of a stylesheet.
 */
const EDITION = /["'`](?:[^"'`\n]*\/)?edition\/[^"'`\n]*["'`]/g;
/** An address in a stylesheet without quotes, url(../../edition/logo.png). */
const CSS_URL = /url\(\s*((?:[^)"'\s]*\/)?edition\/[^)"'\s]*)\s*\)/g;
/** A module specifier that names boot.js, which no other module imports. */
const BOOT = /["'`](?:[^"'`\n]*\/)?boot\.js["'`]/g;
/** A module specifier that names slots.js, which holds the edition boot.js set. */
const SLOTS = /["'`](?:[^"'`\n]*\/)?slots\.js["'`]/g;
/** The modules that may read the edition from slots.js: boot.js sets it, app.js reads it. */
const READERS = new Set(["js/boot.js", "js/app.js"]);

/** @param {string} dir @returns {string[]} */
function coreFiles(dir) {
  /** @param {string} at @returns {string[]} */
  const walk = (at) => readdirSync(at, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? (at === dir && d.name === "vendor" ? [] : walk(join(at, d.name))) : [join(at, d.name)]));
  return walk(dir)
    .map((f) => relative(dir, f).split(sep).join("/"))
    .filter((f) => f !== "MANIFEST.sha256");
}

/**
 * Every offence against the boundary, one line per file and kind.
 * @param {string} [dir] a core folder
 * @returns {string[]}
 */
export function structureProblems(dir = CORE) {
  const problems = [];
  for (const file of coreFiles(dir)) {
    const text = readFileSync(join(dir, file), "utf8");
    const named = PROJECTS.map((p) => p.exec(text)).find(Boolean);
    if (named) problems.push(`${file} names ${named[0]}`);
    // The markup and the stylesheets reach the edition through an attribute or an address.
    if (/\.(?:html|css)$/.test(file)) {
      for (const [literal] of text.matchAll(EDITION)) problems.push(`${file} reaches ${literal.slice(1, -1)}`);
      for (const [, path] of text.matchAll(CSS_URL)) problems.push(`${file} reaches ${path}`);
    }
    if (!/\.m?js$/.test(file) || file === "js/boot.js") continue;
    const reached = [...text.matchAll(EDITION), ...text.matchAll(BOOT), ...(READERS.has(file) ? [] : text.matchAll(SLOTS))];
    for (const [literal] of reached) problems.push(`${file} reaches ${literal.slice(1, -1)}`);
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = resolve(process.argv[2] ?? CORE);
  const problems = structureProblems(dir);
  for (const p of problems) console.log(p);
  if (problems.length) process.exitCode = 1;
  else console.log(`${dir} keeps the boundary of the core`);
}
