// The example edition: the poem "Song" by William Wordsworth, printed in 1800,
// set up from template/example/knowledge/annotation.md. Its editor offers
// stanzas (lg), verse lines (l) and personal names (persName) and nothing
// else. Validation runs against TEI All, so a TEI file a visitor opens from
// the computer is checked as well, and every element of it stays shown in
// the text view and editable in the XML view. An edition repository replaces
// this folder and docs/data/ with its own.

export default {
  /** The interface speaks English, the default of the core. */
  language: "en",
  name: "Example edition",
  product: "teiCrafter",
  storageKey: "teicrafter",
  /** The links of the site that serves this editor; the logo is a file of the edition under its own rights (NOTICE.md). */
  footer: [
    { label: "Digital Humanities Craft", href: "https://dhcraft.org", image: "edition/dhcraft-logo.png" },
    { label: "GitHub", href: "https://github.com/DigitalHumanitiesCraft/teiCrafter", icon: "github" },
    { label: "Imprint", href: "https://dhcraft.org/imprint/" },
  ],
  /** The document list, built by node tools/build-document-index.mjs docs */
  documents: "data/index.json",
  /** One action per entry of annotation.md: lg[@type="stanza"], l and persName. */
  actions: "edition/actions.json",
  /** The poem needs no further element, so the action menu offers none (annotation.md, D2). */
  otherElements: false,
  /** The poem is the only document; a new one from the template of the core would start with a paragraph the edition does not use. */
  newDocument: false,
  /** TEI All, which allows the three elements where the poem has them and checks a file of a visitor as well. */
  schemas: [{ url: "core/schemas/tei-p5-4.11.0/tei_all.rng", label: "TEI All (P5 4.11.0)", fallback: true }],
  /** The persons a name points to: the person elements with xml:id in the document's own standOff (D4). */
  registers: {
    persons: {
      label: "Persons of the document",
      explain: "The search looks among the persons the open document lists in its listPerson. Nothing leaves the browser.",
      element: "person",
      name: "persName",
    },
  },
};
