// The line endings of a text. The module imports nothing, so a worker reads
// a text with the line breaks the editor counts.

/**
 * Line endings of a text: the separator the editor uses is the majority, and
 * the counts tell whether the file mixes them.
 * @param {string} text
 */
export function lineEndings(text) {
  const crlf = text.match(/\r\n/g)?.length ?? 0;
  const lf = (text.match(/\n/g)?.length ?? 0) - crlf;
  const cr = text.match(/\r(?!\n)/g)?.length ?? 0;
  // A file whose lines end in CR alone (classic Mac OS) keeps CR; CodeMirror accepts it as separator.
  const separator = cr > crlf && cr > lf ? "\r" : crlf > lf ? "\r\n" : "\n";
  return { separator, crlf, lf, cr, mixed: [crlf, lf, cr].filter(Boolean).length > 1 };
}

/**
 * A text as the editor counts it: every line break of the majority kind one
 * LF, any other a character of its line, as `docText` of js/editor.js gives it.
 * @param {string} text
 */
export function asEditorText(text) {
  const { separator } = lineEndings(text);
  return separator === "\n" ? text : text.split(separator).join("\n");
}
