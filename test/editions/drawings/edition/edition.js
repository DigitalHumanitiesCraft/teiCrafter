// A trial edition for drawings beside the text: the regions of the drawings
// lie in the facsimile of the document, and a second file describes them and
// names the words each belongs to (slot attached). The interface is English.

const text = { label: "Description", element: "note", attributes: { type: "description", "xml:lang": "en", subtype: null }, long: true };
const passage = { element: "note", attributes: { type: "relation" }, attribute: "n", form: "#from({first}) #to({last})" };

export default {
  name: "Garden notebook",
  storageKey: "teicrafter-drawings",
  documents: "data/index.json",
  folder: { index: "index.json" },
  collections: [{ key: "garden", label: "Garden notebook", description: "Two parts, invented." }],
  textView: { placeLabels: { page: "p. {n}" }, lineNumbers: { restartAt: ["page"] } },
  words: { element: "w" },

  facsimileZones: {
    lineBreak: "lb",
    type: ["Line"],
    kinds: [
      { type: "Drawing", subtype: ["plant"], label: "Plants", style: "dash-dot" },
      { type: "Drawing", subtype: ["margin"], label: "Marks in the margin", style: "long-dash" },
    ],
  },

  attached: {
    label: "Drawings",
    file: "drawings.xml",
    entry: "object",
    zone: "corresp",
    sameAs: "sameAs",
    word: "w",
    kinds: [
      {
        name: "Plant",
        label: "Plants",
        list: { element: "listObject", attributes: { type: "plants" } },
        zones: { type: "Drawing", subtype: "plant" },
        id: "plant_{number}",
        digits: 2,
        template: [
          '<object corresp="#{zone}" xml:id="{id}">',
          "  <head></head>",
          '  <note type="description" xml:lang="en"></note>',
          '  <note type="description" xml:lang="de"></note>',
          "  <material></material>",
          '  <note n="#from() #to()" type="relation"></note>',
          '  <ref type="page">{page}</ref>',
          "</object>",
        ],
        fields: [
          { label: "Title", element: "head" },
          text,
          { label: "Description in German", element: "note", attributes: { type: "description", "xml:lang": "de" }, long: true },
          { label: "Drawn with", element: "material", attribute: "function", values: [{ value: "ink", label: "Ink" }, { value: "chalk", label: "Red chalk" }] },
        ],
        passage,
      },
      {
        name: "Mark in the margin",
        label: "Marks in the margin",
        list: { element: "listObject", attributes: { type: "margins" } },
        zones: { type: "Drawing", subtype: "margin" },
        id: "margin_{number}",
        template: ['<object corresp="#{zone}" xml:id="{id}">', "  <head></head>", "  <objectType></objectType>", '  <note type="relation"></note>', "</object>"],
        fields: [
          { label: "Title", element: "head" },
          { label: "Shows", element: "objectType", many: true, values: [{ value: "hand", label: "Hand" }, { value: "letter", label: "Letter" }, { value: "animal", label: "Animal" }] },
        ],
        passage: { ...passage, optional: true, none: "Examined, no relation to the text." },
      },
    ],
  },
};
