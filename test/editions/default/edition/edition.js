// The default edition of the browser cases (TC-EDN-03): it fills only name,
// product, storage key and schema, so every other feature of the core stays
// off except the two that are on when absent, otherElements and newDocument. The editor opens any TEI file of the computer, validates it against
// TEI All of the core and saves it back, with no action, no register and no
// request to another host. docs/edition holds the example edition instead.

export default {
  /** The language of the interface: its cases test the German texts. */
  language: "de",
  name: "TEI",
  product: "teiCrafter",
  storageKey: "teicrafter",
  schemas: [{ url: "core/schemas/tei-p5-4.11.0/tei_all.rng", label: "TEI All (P5 4.11.0)", fallback: true }],
};
