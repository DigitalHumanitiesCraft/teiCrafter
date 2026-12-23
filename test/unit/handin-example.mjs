// The example texts of the core for the simulation of several persons and for
// the trial of a store: the word text with sections, its apparatus and its
// work file.

import { readFileSync } from "node:fs";
import { emptyWork, writeWork } from "../../docs/core/js/workfile.js";
import codexEdition from "../editions/codex/edition/edition.js";
import wordsEdition from "../editions/words/edition/edition.js";
import { wellFormed } from "./parsers.mjs";

const read = (/** @type {string} */ path) => readFileSync(new URL(`../editions/${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
let n = 0;
const TEXT = read("words/data/words.tei.xml").replace(/<p><lb/g, () => `<p xml:id="part${++n}"><lb`);

export const DOCUMENT = "words.tei.xml";
export const APPARATUS = "words.app.xml";
export const WORK = "words.work.json";
export const slots = { words: wordsEdition.words, apparatus: codexEdition.apparatus };

/** The files of the example. @returns {Record<string, string>} */
export const exampleFiles = () => ({
  [DOCUMENT]: TEXT,
  [APPARATUS]: read("codex/data/kodex-kommentar.app.xml"),
  [WORK]: writeWork({ ...emptyWork(DOCUMENT), sections: [1, 2, 3].map((i) => ({ id: `s${i}`, place: { element: `part${i}` }, label: `Teil ${i}` })) }),
});

/** A run of the simulation on the example. @param {number} seed @param {number} rounds @param {string[]} [persons] */
export const exampleRun = (seed, rounds, persons = seed % 2 ? ["anna", "berta"] : ["anna", "berta", "clara"]) => ({
  files: exampleFiles(),
  document: DOCUMENT,
  app: APPARATUS,
  work: WORK,
  words: slots.words,
  // The anchors of a comment stand around whole words or inside them, as the slot says.
  apparatus: { ...slots.apparatus, ...(seed % 3 ? { word: "w" } : {}) },
  view: { lineBreak: "lb", blocks: ["div", "p", "head"] },
  links: ["persName", "placeName"],
  anchors: /^(start|end)_/,
  persons,
  rounds,
  seed,
  wellFormed,
  reserved: (/** @type {number} */ highest) => ({ w: highest + 1 }),
});
