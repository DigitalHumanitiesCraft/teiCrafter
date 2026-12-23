// A trial edition for the field of comments beside the text (TC-EDT-25): two
// documents of a folder, each with its comments in a file beside it, words
// with identifiers, so an open note knows its place, and a writer who stands
// at the end of each comment.

export default {
  /** The language of the interface: its cases test the German texts. */
  language: "de",
  name: "Gartenbuch",
  storageKey: "teicrafter-comments",
  newDocument: false,
  textView: { first: "text", lineNumbers: { restartAt: ["page"] } },
  words: { element: "w", punctuation: "pc", firstChild: ["choice"], keep: ["lb", "anchor"], join: true },
  companions: { roles: { standOff: "Kommentare" } },

  /** Opened at data, the two documents stand in the list; their comment files open with them. */
  folder: {},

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
    word: "w",
    indent: "      ",
    ids: { start: "start_{key}", end: "end_{key}" },
    writer: { label: "Kürzel", append: " ({writer})" },
    type: {
      attribute: "type",
      values: [
        { value: "sache", label: "Sache", offered: true },
        { value: "sprache", label: "Sprache", offered: true },
      ],
    },
    texts: [
      { label: "Deutsch", element: "note", attribute: "xml:lang", value: "de", required: true },
      { label: "Englisch", element: "note", attribute: "xml:lang", value: "en" },
    ],
  },
};
