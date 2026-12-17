// A trial edition of a manuscript in columns: the text view numbers the
// manuscript lines, restarting at every page and column break, labels header
// lines instead of counting them, and names each page and column as a place.

export default {
  /** The language of the interface: its cases test the German texts. */
  language: "de",
  name: "Kodex in Spalten",
  storageKey: "teicrafter-manuscript",
  textView: {
    columnBreak: "cb",
    lineNumbers: { restartAt: ["page", "column"] },
    headerLine: { element: "fw", attribute: "ana", value: "header", label: "Kopfzeile" },
    placeLabels: { page: "fol. {n}", column: "fol. {page} {column}" },
  },
};
