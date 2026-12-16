// The boundary of the core in its files: only js/boot.js imports the edition,
// and no file of the core names an edition, a holding or an authority service
// of one project. The vendored libraries and the TEI schema are third-party
// files and stay out of the search.
//
//   node tools/check-structure.mjs [DIR]   checks docs/core, or the core folder DIR

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const CORE = fileURLToPath(new URL("../docs/core/", import.meta.url));
const THIRD_PARTY = new Set(["vendor", "schemas"]);
const TEXT = /\.(?:js|mjs|html|css|json|md)$/;
/** Names of editions, their holdings and services that a file of the core must not carry. */
const PROJECTS = /\b(?:szd|gams|zweig|lobid|wenzelsbibel|hersch)\b/i;
/** A module specifier in a static or dynamic import or an export from. */
const SPECIFIER = /\b(?:import|export)\b[^;'"]*?(?:from\s*)?\(?\s*["']([^"']+)["']/g;

/** @param {string} dir @returns {string[]} */
function textFiles(dir) {
  /** @param {string} at @returns {string[]} */
  const walk = (at) =>
    readdirSync(at, { withFileTypes: true }).flatMap((d) => {
      if (d.isDirectory()) return at === dir && THIRD_PARTY.has(d.name) ? [] : walk(join(at, d.name));
      return TEXT.test(d.name) ? [join(at, d.name)] : [];
    });
  return walk(dir).map((f) => relative(dir, f).split(sep).join("/"));
}

/**
 * Every offence against the boundary, one line per file and kind.
 * @param {string} [dir] a core folder
 * @returns {string[]}
 */
export function structureProblems(dir = CORE) {
  const problems = [];
  for (const file of textFiles(dir)) {
    const text = readFileSync(join(dir, file), "utf8");
    const named = PROJECTS.exec(text);
    if (named) problems.push(`${file} names ${named[0]}`);
    if (!/\.m?js$/.test(file) || file === "js/boot.js") continue;
    for (const [, specifier] of text.matchAll(SPECIFIER)) {
      if (/(?:^|\/)edition\//.test(specifier) || /(?:^|\/)boot\.js$/.test(specifier)) problems.push(`${file} imports ${specifier}`);
    }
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
