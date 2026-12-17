// A trial edition for a critical edition in one file: its notes stand in a
// noteGrp in the back of the text and point with @target and @targetEnd to
// pairs of anchors in the body, the apparatus slot reading them as entries
// whose text is their own content.

export default {
  name: "Critical notes",
  storageKey: "teicrafter-apparatus",
  newDocument: false,
  apparatus: {
    label: "Notes",
    container: "noteGrp",
    entry: "note",
    from: "target",
    to: "targetEnd",
    anchor: "anchor",
    ids: { start: "n{key}-s", end: "n{key}-e" },
    type: {
      attribute: "type",
      values: [
        { value: "textual", label: "Textual", offered: true },
        { value: "explanatory", label: "Explanatory", offered: true },
      ],
    },
    texts: [{ label: "Note", required: true }],
  },
};
