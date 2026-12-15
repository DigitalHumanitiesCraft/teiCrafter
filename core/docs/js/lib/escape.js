// Escaping of the values the editor inserts. Only the inserted value is
// escaped, so the character references of the text around an edit keep
// their bytes. The module imports nothing, because other editors copy it.

/** @type {Record<string, string>} */
const REFERENCE = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;", "\t": "&#9;", "\n": "&#10;", "\r": "&#13;" };
const reference = (/** @type {string} */ c) => REFERENCE[c];

/**
 * Character data. ">" is escaped, so the escaped value itself holds no "]]>";
 * one can still form with the text on either side of the place it goes, and
 * the caller that knows that text has to refuse it. A carriage return is
 * left alone: the editor's line-break filter turns a pasted CRLF into the
 * document's line break after this runs.
 * @param {string} value
 */
export const escapeText = (value) => value.replace(/[&<>]/g, reference);

/**
 * An attribute value for the given quote. Tab, line feed and carriage return
 * become references, because attribute-value normalisation turns literal
 * ones into spaces; the other quote stays as it is.
 * @param {string} value @param {'"' | "'"} [quote]
 */
export const escapeAttribute = (value, quote = '"') => value.replace(quote === "'" ? /[&<'\t\n\r]/g : /[&<"\t\n\r]/g, reference);

// XML 1.0 Char excludes these, literally and as a reference alike; \p{Cs}
// matches only a surrogate without its partner.
const FORBIDDEN = /[\0-\x08\x0B\x0C\x0E-\x1F￾￿\p{Cs}]/u;

/**
 * The first character of a value that XML 1.0 does not allow, as "U+XXXX", or
 * "" when the value can be written.
 * @param {string} value
 */
export function forbiddenCharacter(value) {
  const found = FORBIDDEN.exec(value);
  return found ? `U+${(found[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}` : "";
}

/**
 * The offset of that character in UTF-16 code units, or -1, so a refusal can
 * say where it stands.
 * @param {string} value
 */
export function forbiddenAt(value) {
  return FORBIDDEN.exec(value)?.index ?? -1;
}

const NAMED = /** @type {Record<string, string>} */ ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" });

/**
 * An attribute value as a parser reads it: the predefined entities and
 * numeric references resolved, a literal tab or line break as a space. A
 * reference to a character XML forbids, or to another entity, stays as
 * written, since no parser would accept it anyway.
 * @param {string} raw the value between its quotes
 */
export function decodeValue(raw) {
  return raw.replace(/\r\n?|[\t\n]|&(#x[0-9A-Fa-f]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (match, ref) => {
    if (!ref) return " ";
    if (ref[0] !== "#") return NAMED[ref];
    const code = ref[1] === "x" ? Number.parseInt(ref.slice(2), 16) : Number(ref.slice(1));
    const c = code <= 0x10ffff ? String.fromCodePoint(code) : "";
    return c && !forbiddenCharacter(c) ? c : match;
  });
}
