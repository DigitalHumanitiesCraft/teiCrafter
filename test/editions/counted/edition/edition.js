// A trial edition for counted passages (slot numbering, TC-EDT-20): a book in
// chapters and verses, whose words are elements, and a book from a
// transcription in which nothing is counted yet. The comments point into the
// text by start and end anchors, and a running head stands at each page break.

export default {
  /** The language of the interface: its cases test the German texts. */
  language: "de",
  name: "Gezählte Abschnitte",
  storageKey: "teicrafter-counted",
  newDocument: false,
  textView: { columnBreak: "cb" },
  words: { element: "w", punctuation: "pc", keep: ["lb", "anchor"] },
  numbering: {
    label: "Verse",
    within: { element: "div", attribute: "type", values: ["book"] },
    levels: [
      { element: "div", label: "Kapitel" },
      { element: "l", label: "Vers" },
    ],
    leads: ["lb", { element: "anchor", attribute: "xml:id", pattern: "^start_" }],
    between: ["pb", "cb", "fw"],
    counts: { Bach: [5, 3], Berg: [3, 2] },
    likelyAfter: ".:",
  },
};
