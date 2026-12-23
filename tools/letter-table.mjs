// Learns the table of letters for words.normalised from a document whose
// words already carry the value, and measures it. Each part of the document
// is predicted by the table learnt on the other parts, so no word helps to
// predict itself. The proposals come from the module the editor uses. The
// document is only read, and the result goes to the console.
//
//   node tools/letter-table.mjs FILE EDITION_JS [--part div] [--examples N]
//
// --part names the element whose outermost occurrences are the parts.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decodeValue } from "../docs/core/js/lib/escape.js";
import { readAttribute, scan } from "../docs/core/js/lib/xmlscan.js";
import { lettersOf, replaceLetters } from "../docs/core/js/lib/letters.js";
import { plainReading } from "../docs/core/js/wordproposal.js";
import { elementText } from "../docs/core/js/words.js";

/** A letter enters the table when it was seen this often and became the same in this share of cases. */
const SEEN = 5;
const SHARE = 0.9;

/**
 * @typedef {{ part: string, reading: string, plain: string | null, value: string }} Word
 *   `plain` is the reading a proposal is made from, null where the word is left to a person
 */

/**
 * The words of a document that carry the attribute.
 * @param {string} text @param {any} words the slot words @param {string} attribute @param {string} partElement @param {string[]} except
 * @returns {Word[]}
 */
export function wordsOf(text, words, attribute, partElement, except) {
  const { tokens } = scan(text);
  const read = (/** @type {number} */ at, /** @type {string} */ name) => {
    const { attribute: a } = readAttribute(text, at, name);
    return a ? decodeValue(text.slice(a.valueFrom, a.valueTo)) : null;
  };
  /** @type {Word[]} */
  const out = [];
  let part = "";
  let parts = 0;
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.name === partElement && tok.kind === "start" && !depth++) part = read(tok.from, "xml:id") ?? `${partElement} ${++parts}`;
    if (tok.name === partElement && tok.kind === "end") depth--;
    if (tok.name !== words.element || tok.kind !== "start") continue;
    let open = 1;
    let j = i;
    while (open && ++j < tokens.length) if (tokens[j].name === words.element) open += tokens[j].kind === "start" ? 1 : tokens[j].kind === "end" ? -1 : 0;
    if (open) break;
    const value = read(tok.from, attribute);
    if (value !== null) out.push({ part, reading: elementText(text, tokens, i, j, words).reading, plain: plainReading(text.slice(tok.from, tokens[j].to), words, except), value });
    i = j;
  }
  return out;
}

/** The table of letters learnt from words, without the plain letters that stay. @param {Word[]} words @returns {Record<string, string>} */
export function learn(words) {
  /** @type {Map<string, Map<string, number>>} */
  const became = new Map();
  for (const w of words) {
    const from = lettersOf((w.plain ?? "").normalize("NFC"));
    const to = lettersOf(w.value.normalize("NFC"));
    if (from.length !== to.length) continue;
    from.forEach((letter, i) => {
      const counts = became.get(letter) ?? became.set(letter, new Map()).get(letter);
      counts?.set(to[i], (counts.get(to[i]) ?? 0) + 1);
    });
  }
  /** @type {Record<string, string>} */
  const table = {};
  for (const [letter, counts] of became) {
    const all = [...counts.values()].reduce((a, b) => a + b, 0);
    const [to, n] = [...counts].sort((a, b) => b[1] - a[1])[0];
    if (all >= SEEN && n / all >= SHARE && !(to === letter && replaceLetters(letter, {}) === letter) && /^\P{M}\p{M}*$/u.test(letter)) table[letter] = to;
  }
  return table;
}

/** How a table does on words. @param {Word[]} words @param {Record<string, string>} table */
export function measure(words, table) {
  const same = (/** @type {string} */ a, /** @type {string} */ b) => a.normalize("NFC") === b.normalize("NFC");
  const result = { words: words.length, unchanged: 0, right: 0, none: 0, wrong: /** @type {string[]} */ ([]) };
  for (const w of words) {
    if (same(w.reading, w.value)) result.unchanged++;
    const proposed = replaceLetters(w.plain ?? "", table);
    if (!proposed) result.none++;
    else if (same(proposed, w.value)) result.right++;
    else result.wrong.push(`${w.reading}: ${proposed}, recorded ${w.value || "(empty)"}`);
  }
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (/** @type {string} */ name, /** @type {string} */ otherwise) => {
    const at = args.indexOf(name);
    return at < 0 ? otherwise : args.splice(at, 2)[1];
  };
  const partElement = option("--part", "div");
  const examples = Number(option("--examples", "20"));
  const [file, editionFile] = args;
  if (!file || !editionFile) {
    console.error("node tools/letter-table.mjs FILE EDITION_JS [--part div] [--examples N]");
    process.exit(2);
  }
  const { words } = (await import(pathToFileURL(resolve(editionFile)).href)).default;
  const all = wordsOf(readFileSync(file, "utf8"), words, words.normalised.attribute, partElement, words.normalised.except ?? []);
  const share = (/** @type {number} */ n, /** @type {number} */ of) => `${((100 * n) / of).toFixed(2)} %`;
  /** @type {Map<string, number>} */
  const wrong = new Map();
  const total = { words: 0, unchanged: 0, right: 0, none: 0, wrong: 0 };
  const say = (/** @type {string} */ name, /** @type {{ words: number, unchanged: number, right: number, none: number }} */ r, /** @type {number} */ bad) =>
    console.log(`${name}: ${r.words} words, value equals the word ${share(r.unchanged, r.words)}, proposal right ${share(r.right, r.words)}, wrong ${share(bad, r.words)}, none ${share(r.none, r.words)}, right where proposed ${share(r.right, r.right + bad)}`);
  for (const part of new Set(all.map((w) => w.part))) {
    const tested = all.filter((w) => w.part === part);
    const given = words.normalised.letters;
    const r = measure(tested, given ?? learn(all.filter((w) => w.part !== part)));
    if (tested.length >= 1000) say(part, r, r.wrong.length);
    for (const key of /** @type {const} */ (["words", "unchanged", "right", "none"])) total[key] += r[key];
    total.wrong += r.wrong.length;
    for (const w of r.wrong) wrong.set(w, (wrong.get(w) ?? 0) + 1);
  }
  say("All parts", total, total.wrong);
  console.log(words.normalised.letters ? "Measured with the table of the edition." : "Each part measured with the table learnt on the others.");
  console.log(`Table learnt on everything: ${JSON.stringify(learn(all))}`);
  console.log(`Most frequent wrong proposals:\n${[...wrong].sort((a, b) => b[1] - a[1]).slice(0, examples).map(([w, n]) => `  ${n} x ${w}`).join("\n")}`);
}
