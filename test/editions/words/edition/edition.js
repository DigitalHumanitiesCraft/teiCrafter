// A test edition for texts whose every word is an element (TC-EDT-03,
// TC-FID-04, TC-EDT-18): a name or a date across several w elements is
// wrapped as one passage, the XML view writes exactly the typed characters,
// without completing an end tag, and the text view edits by the word model,
// with @lemma as the reading kept in step, since TEI All admits it on w.
// Its documents are made up for the cases.

export default {
  /** The language of the interface: its cases test the German texts. */
  language: "de",
  name: "Wörter",
  storageKey: "teicrafter-words",
  actions: "edition/actions.json",
  newDocument: false,
  xmlView: { completeEndTags: false, fold: ["xml:id", "facs"] },
  textView: { writeEmpty: "as-file" },
  words: {
    element: "w",
    punctuation: "pc",
    readings: ["lemma"],
    firstChild: ["choice"],
    keep: ["lb", "anchor"],
    join: true,
    // A divided word takes the next free number of the identifiers w1, w2, … of the document, from the number
    // reserved.json beside the document reserves where it was read.
    newId: ({ ids, reserved }) => {
      const floor = typeof reserved?.w === "number" ? reserved.w : 0;
      return `w${ids.reduce((next, id) => Math.max(next, Number(/^w(\d+)$/.exec(id)?.[1] ?? 0) + 1), Math.max(floor, 1))}`;
    },
    reserved: { file: "reserved.json", path: ["tokens"] },
    breakInside: { attribute: "break", value: "no" },
  },
  schemas: [{ url: "core/schemas/tei-p5-4.11.0/tei_all.rng", label: "TEI All (P5 4.11.0)", fallback: true }],
};
