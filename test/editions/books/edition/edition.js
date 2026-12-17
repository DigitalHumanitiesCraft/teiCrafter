// A trial edition for the books of a codex: the codex and the book files cut
// from it hold each book as an outermost div with an xml:id, and the working
// state is kept per book, so two book files accepted apart can be brought
// back into the codex. Each line carries an xml:id of book, chapter and line,
// to which the field „Vers aufrufen“ goes from a citation such as „Anf 2,1“.

export default {
  /** The language of the interface: its cases test the German texts. */
  language: "de",
  name: "Bücher eines Kodex",
  storageKey: "teicrafter-books",

  /** Each book is an outermost div, and an acceptance names the books of the document. */
  acceptance: { divisions: "div" },

  /**
   * The list offers to open a folder: opened at the edition, its index lists
   * the codex and one book file and names a file the folder lacks; opened at
   * data, the three XML files stand there by themselves.
   */
  folder: { index: "data/index.json" },

  /** A line is found by its xml:id, typed as such or cited as book, chapter and line. */
  goTo: {
    element: "l",
    attribute: "xml:id",
    label: "Vers",
    identifier(typed) {
      const cited = /^\s*([A-Za-z]+)\s+(\d+)\s*,\s*(\d+)\s*$/.exec(typed);
      return cited ? `${cited[1]}.${cited[2]}.${cited[3]}` : null;
    },
  },
};
