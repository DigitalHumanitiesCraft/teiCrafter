// A trial edition for a book cut from the middle of a codex: its page images
// come from an IIIF image service named by the file name in graphic/@url,
// and the zones of its lines lie in a facsimile file of their own, which the
// document points to with @facs. A book file names that facsimile and an
// apparatus as companion files, and the zones of the lines are drawn over
// their page. The address of the service is invented and
// answered by a stand-in in the browser cases.

export default {
  /** The language of the interface: its cases test the German texts. */
  language: "de",
  name: "Kodex mit Bilddienst",
  storageKey: "teicrafter-codex",

  /**
   * The image service of the codex names an image by the eight digits of its
   * scan, as the facsimile writes them in graphic/@url.
   * @param {string} url
   * @returns {string | null}
   */
  imageService(url) {
    const stem = /^(\d{8})\.jpg$/.exec(url)?.[1];
    return stem ? `https://iiif.example.org/images/${stem}.jp2/info.json` : null;
  },

  /**
   * The zones of the lines stand in the facsimile file of the codex, not in
   * the book, and so do the surfaces of a book file with companions.
   * @param {string} pointer @param {{ element: string, attribute: string }} where
   */
  externalTargets: (pointer, { element }) => (element === "lb" && /^#line_/.test(pointer)) || (element === "pb" && /^#page_/.test(pointer)),

  /**
   * The zones of the lines are drawn over the image of their page, and the
   * zone of the caret's line is marked, through lb/@facs.
   */
  facsimileZones: { lineBreak: "lb", attribute: "facs" },

  /**
   * Project rules (rules.sch) that read a book with its companions in place:
   * the zones its line breaks name stand in the facsimile, and every zone has
   * its points.
   */
  projectRules: {
    url: "edition/rules.sch",
    label: "Projektregeln",
    automatic: { phase: "editing", label: "Bearbeitung" },
    onRequest: [{ phase: "editing", label: "Bearbeitung" }],
  },

  /** The pseudonymous editor a save records, so the record of a book saved for a companion is tested. */
  editorRecord: {
    /** @param {string} code */
    id: (code) => `editor-${code}`,
    /** @param {string} code */
    xml: (code) => `<respStmt xml:id="editor-${code}"><resp>Bearbeitet unter einem Pseudonym</resp><name>${code}</name></respStmt>`,
    note: "Bearbeitet im Kodex-Editor.",
  },

  /** A reading marked as uncertain with [?] is open work, so the next open spot is tested. */
  openWork: {
    patterns: [{ key: "unsure", label: "Unsicher", pattern: "\\[\\?\\]", flags: "g" }],
  },

  /** A book file names its facsimile and its apparatus as companion files. */
  companions: { roles: { facsimile: "Faksimile", standOff: "Apparat" } },

  /**
   * The comments of a book stand in its apparatus file as app entries of a
   * listApp, which point with @from and @to to anchors in the book and carry
   * a German and an English note.
   */
  apparatus: {
    label: "Kommentare",
    in: "standOff",
    container: "listApp",
    entry: "app",
    from: "from",
    to: "to",
    sameAs: "sameAs",
    anchor: "anchor",
    anchorForm: "pair",
    indent: "      ",
    ids: { start: "start_{key}", end: "end_{key}" },
    type: {
      attribute: "type",
      values: [
        { value: "textual", label: "Edition", offered: true },
        { value: "explanatory", label: "Verständnis", offered: true },
        { value: "translation", label: "Übersetzung" },
      ],
    },
    texts: [
      { label: "Deutsch", element: "note", attribute: "xml:lang", value: "de", required: true },
      { label: "Englisch", element: "note", attribute: "xml:lang", value: "en", always: true },
    ],
  },
};
