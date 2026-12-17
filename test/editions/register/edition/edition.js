// A trial edition for a register the person writes (TC-REG-03, TC-REG-04):
// one register file of persons and places in the data the person works on,
// which the editor reads from the computer once it is opened there and
// writes new entries into with the next save. Its document points into the
// register by bare identifiers, in the form rs/@ref and in the form of a
// handbook, ref/@target, and the right column shows the register with the
// references of the document. The file of the site serves where none of the
// computer is open, and a folder the person opens for its documents supplies
// the register file at its top.

export default {
  /** The language of the interface: its cases test the German texts. */
  language: "de",
  name: "Brief mit Register",
  storageKey: "teicrafter-register",
  actions: "edition/actions.json",
  otherElements: false,
  newDocument: false,
  /** A clone of the data is opened as a folder, whose register file at its top is then read and written. */
  folder: {},
  schemas: [{ url: "core/schemas/tei-p5-4.11.0/tei_all.rng", label: "TEI All (P5 4.11.0)", fallback: true }],

  registers: {
    names: {
      label: "Register",
      explain: "Beim Tippen wird im Register der Edition gesucht, über Personen und Orte zugleich.",
      file: "data/register.json",
      local: "register.json",
      fields: { id: "target", name: "label" },
      kinds: {
        field: "type",
        attribute: "type",
        values: [
          { value: "person", label: "Person" },
          { value: "place", label: "Ort" },
        ],
      },
      newEntry: [
        { field: "type", label: "Art" },
        { field: "target", label: "Kennung", pattern: "[\\p{L}\\p{N}_.-]+" },
        { field: "label", label: "Bezeichnung" },
        { field: "gnd", label: "GND", pattern: "[0-9X-]+", required: false },
      ],
      panel: true,
    },
  },
};
