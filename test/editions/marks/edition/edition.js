// A test edition for marks of any element (TC-EDT-06, TC-EDT-07): a number
// and a list whose kind and values come from TEI All, a word whose lemma is
// set after a wrap without asking, two entries for seg told apart by a fixed
// value, and nested marks. Its document also holds an element and an
// attribute the registry does not name.

export default {
  /** The language of the interface: its cases test the German texts. */
  language: "de",
  name: "Auszeichnungen",
  storageKey: "teicrafter-marks",
  actions: "edition/actions.json",
  otherElements: false,
  newDocument: false,
  schemas: [{ url: "core/schemas/tei-p5-4.11.0/tei_all.rng", label: "TEI All (P5 4.11.0)", fallback: true }],
};
