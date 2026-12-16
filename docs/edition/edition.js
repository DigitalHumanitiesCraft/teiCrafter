// The default edition: any TEI file opened from the computer, validated
// against TEI All of the core and saved back. It fills only the slots it
// needs; every other feature of the core stays off, so the editor offers no
// actions, no registers and no request to another host. An edition
// repository replaces this folder and docs/data/ with its own.

export default {
  name: "TEI",
  product: "teiCrafter",
  storageKey: "teicrafter",
  schemas: [{ url: "core/schemas/tei-p5-4.11.0/tei_all.rng", label: "TEI All (P5 4.11.0)", fallback: true }],
};
