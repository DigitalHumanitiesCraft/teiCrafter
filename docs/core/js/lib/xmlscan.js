// One scanner over the raw XML string for every function that decides where
// the editor writes (TC-SEC-02). It reads the markup and skips the text
// between. It never repairs: a construct it cannot read ends the scan with
// its offset and reason, and every helper answers with that reason instead
// of a guess. Offsets are UTF-16 code units of the string. Every function is
// linear in the length of the text and uses no regular expression, so a
// hostile document cannot make it backtrack. The module imports nothing,
// because other editors copy it unchanged.

/**
 * @typedef {"start" | "end" | "empty" | "comment" | "cdata" | "pi" | "doctype"} Kind
 * @typedef {{ kind: Kind, from: number, to: number, name: string }} Token name is
 *   the element name of a tag as written, with its prefix, the target of a
 *   processing instruction, and "" otherwise
 * @typedef {{ at: number, reason: string }} ScanError
 * @typedef {{ text: string, tokens: Token[], error: ScanError | null }} Scan the
 *   tokens before the first construct that cannot be read, and that construct
 * @typedef {{ name: string, nameFrom: number, nameTo: number, valueFrom: number, valueTo: number, quote: '"' | "'" }} Attribute
 *   valueFrom and valueTo bound the value as written, inside its quotes
 * @typedef {{ from: number, to: number, name: string, empty: boolean, attributes: Attribute[] }} Tag
 * @typedef {{ start: Token, end: Token | null, index: number }} Element end is
 *   the start token itself for an empty tag, and null when no end was found
 * @typedef {{ from: number, to: number, insert: string }} Change
 */

const QUIET = new Set(["comment", "cdata", "pi", "doctype"]);

/** XML white space, which is narrower than the \s of a regular expression. @param {number} c */
const isSpace = (c) => c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;
// Names follow XML 1.0, fifth edition, range by range, on code points:
// [4] NameStartChar ::= ":" | [A-Z] | "_" | [a-z] | [#xC0-#xD6] | [#xD8-#xF6]
//   | [#xF8-#x2FF] | [#x370-#x37D] | [#x37F-#x1FFF] | [#x200C-#x200D]
//   | [#x2070-#x218F] | [#x2C00-#x2FEF] | [#x3001-#xD7FF] | [#xF900-#xFDCF]
//   | [#xFDF0-#xFFFD] | [#x10000-#xEFFFF]
// [4a] NameChar ::= NameStartChar | "-" | "." | [0-9] | #xB7
//   | [#x0300-#x036F] | [#x203F-#x2040]
// A lone surrogate is no code point of these ranges, so it ends a name.
/** @param {number} c a code point */
const isNameStart = (c) =>
  c === 0x3a || (c >= 0x41 && c <= 0x5a) || c === 0x5f || (c >= 0x61 && c <= 0x7a) ||
  (c >= 0xc0 && c <= 0xd6) || (c >= 0xd8 && c <= 0xf6) || (c >= 0xf8 && c <= 0x2ff) ||
  (c >= 0x370 && c <= 0x37d) || (c >= 0x37f && c <= 0x1fff) || (c >= 0x200c && c <= 0x200d) ||
  (c >= 0x2070 && c <= 0x218f) || (c >= 0x2c00 && c <= 0x2fef) || (c >= 0x3001 && c <= 0xd7ff) ||
  (c >= 0xf900 && c <= 0xfdcf) || (c >= 0xfdf0 && c <= 0xfffd) || (c >= 0x10000 && c <= 0xeffff);
/** @param {number} c a code point */
const isNameChar = (c) =>
  isNameStart(c) || c === 0x2d || c === 0x2e || (c >= 0x30 && c <= 0x39) || c === 0xb7 || (c >= 0x300 && c <= 0x36f) || (c >= 0x203f && c <= 0x2040);

/** The offset after the name that begins at `at`, or `at` when none does; a character beyond the Basic Multilingual Plane counts as its pair of code units. @param {string} text @param {number} at */
function nameEnd(text, at) {
  let c = text.codePointAt(at);
  if (c === undefined || !isNameStart(c)) return at;
  let i = at + (c > 0xffff ? 2 : 1);
  while ((c = text.codePointAt(i)) !== undefined && isNameChar(c)) i += c > 0xffff ? 2 : 1;
  return i;
}

/** @param {string} text @param {number} at */
function skipSpace(text, at) {
  let i = at;
  while (i < text.length && isSpace(text.charCodeAt(i))) i++;
  return i;
}

/** @param {number} c */
const isDigit = (c) => c >= 0x30 && c <= 0x39;
/** @param {number} c */
const isHexDigit = (c) => isDigit(c) || (c >= 0x61 && c <= 0x66) || (c >= 0x41 && c <= 0x46);

/**
 * The end of the entity or character reference that begins with the "&" at
 * `at`: "&" and a name, "&#" and decimal digits, or "&#x" and hexadecimal
 * digits, each closed by ";". Names follow the same rules as element names.
 * Whether a character reference names a character XML allows, and whether an
 * entity is declared, is left to the parsers.
 * @param {string} text @param {number} at
 * @returns {{ to: number, reason: string }} to is the offset after the ";",
 *   or -1 with the reason when no complete reference begins at `at`
 */
export function referenceEnd(text, at) {
  if (text.charCodeAt(at) !== 0x26) return { to: -1, reason: `no "&" at offset ${at}` };
  let i = at + 1;
  if (text.charCodeAt(i) === 0x23) {
    const hex = text.charCodeAt(i + 1) === 0x78;
    i += hex ? 2 : 1;
    const digits = i;
    while (i < text.length && (hex ? isHexDigit(text.charCodeAt(i)) : isDigit(text.charCodeAt(i)))) i++;
    if (i === digits) return { to: -1, reason: `the character reference at offset ${at} has no digits` };
  } else {
    const end = nameEnd(text, i);
    if (end === i) return { to: -1, reason: `the "&" at offset ${at} starts no name` };
    // Namespaces in XML 1.0 forbids a colon in an entity name, and a parser that reads namespaces refuses one.
    for (let k = i; k < end; k++) if (text.charCodeAt(k) === 0x3a) return { to: -1, reason: `the entity name at offset ${at} holds a colon` };
    i = end;
  }
  if (text.charCodeAt(i) !== 0x3b) return { to: -1, reason: `the reference at offset ${at} is not closed by ";"` };
  return { to: i + 1, reason: "" };
}

/** @param {number} at @param {string} reason @returns {{ tag: null, error: ScanError }} */
const refuse = (at, reason) => ({ tag: null, error: { at, reason } });

/**
 * Reads the start tag or empty tag that begins at `at`, attribute by
 * attribute in order, so the text name="…" inside another attribute's value
 * is never taken for an attribute.
 * @param {string} text @param {number} at offset of its "<"
 * @returns {{ tag: Tag, error: null } | { tag: null, error: ScanError }}
 */
export function readTag(text, at) {
  const nameTo = nameEnd(text, at + 1);
  if (text.charCodeAt(at) !== 0x3c || nameTo === at + 1) return refuse(at, `a "<" at offset ${at} starts no tag`);
  const name = text.slice(at + 1, nameTo);
  /** @type {Attribute[]} */
  const attributes = [];
  const seen = new Set();
  for (let i = nameTo; ; ) {
    const gap = i;
    i = skipSpace(text, i);
    if (i >= text.length) return refuse(at, `the tag <${name}> at offset ${at} is not closed`);
    const c = text.charCodeAt(i);
    if (c === 0x3e) return { tag: { from: at, to: i + 1, name, empty: false, attributes }, error: null };
    if (c === 0x2f) {
      if (text.charCodeAt(i + 1) === 0x3e) return { tag: { from: at, to: i + 2, name, empty: true, attributes }, error: null };
      return refuse(i, `a "/" inside the tag <${name}> at offset ${i}`);
    }
    if (i === gap) return refuse(i, `no space before offset ${i} in the tag <${name}>`);
    const nameFrom = i;
    i = nameEnd(text, i);
    if (i === nameFrom) return refuse(nameFrom, `no attribute name at offset ${nameFrom} in the tag <${name}>`);
    const attribute = text.slice(nameFrom, i);
    const attributeTo = i;
    i = skipSpace(text, i);
    if (text.charCodeAt(i) !== 0x3d) return refuse(nameFrom, `no "=" after the attribute ${attribute} at offset ${nameFrom}`);
    i = skipSpace(text, i + 1);
    const quote = text.charCodeAt(i);
    if (quote !== 0x22 && quote !== 0x27) return refuse(nameFrom, `the value of the attribute ${attribute} at offset ${nameFrom} has no quote`);
    const valueFrom = ++i;
    for (; i < text.length && text.charCodeAt(i) !== quote; i++) {
      if (text.charCodeAt(i) === 0x3c) return refuse(i, `a "<" at offset ${i} inside the value of the attribute ${attribute}`);
    }
    if (i >= text.length) return refuse(nameFrom, `the value of the attribute ${attribute} at offset ${nameFrom} is not closed`);
    if (seen.has(attribute)) return refuse(nameFrom, `the attribute ${attribute} occurs twice in the tag <${name}> at offset ${at}`);
    seen.add(attribute);
    attributes.push({ name: attribute, nameFrom, nameTo: attributeTo, valueFrom, valueTo: i, quote: quote === 0x22 ? '"' : "'" });
    i++;
  }
}

/**
 * The end of a document type declaration, quoted literals and the comments
 * and processing instructions of its internal subset included, or -1.
 * @param {string} text @param {number} at offset of its "<"
 */
export function doctypeEnd(text, at) {
  let subset = false;
  for (let i = at + "<!DOCTYPE".length; i < text.length; ) {
    const c = text.charCodeAt(i);
    if (subset && text.startsWith("<!--", i)) {
      const close = text.indexOf("-->", i + 4);
      if (close < 0) return -1;
      i = close + 3;
    } else if (subset && text.startsWith("<?", i)) {
      const close = text.indexOf("?>", i + 2);
      if (close < 0) return -1;
      i = close + 2;
    } else if (c === 0x22 || c === 0x27) {
      const close = text.indexOf(text[i], i + 1);
      if (close < 0) return -1;
      i = close + 1;
    } else {
      if (!subset && c === 0x3e) return i + 1;
      if (!subset && c === 0x3c) return -1;
      if (c === 0x5b) subset = true;
      else if (c === 0x5d) subset = false;
      i++;
    }
  }
  return -1;
}

/**
 * Every piece of markup of a text in document order, up to the first
 * construct that cannot be read.
 * @param {string} text
 * @returns {Scan}
 */
export function scan(text) {
  /** @type {Token[]} */
  const tokens = [];
  const stop = (/** @type {number} */ at, /** @type {string} */ reason) => ({ text, tokens, error: { at, reason } });
  for (let i = text.indexOf("<"); i >= 0; i = text.indexOf("<", i)) {
    const c = text.charCodeAt(i + 1);
    /** @type {Kind} */
    let kind;
    let name = "";
    let to;
    if (c === 0x21) {
      if (text.startsWith("<!--", i)) {
        const close = text.indexOf("-->", i + 4);
        if (close < 0) return stop(i, `the comment at offset ${i} is not closed`);
        if (text.indexOf("--", i + 4) < close) return stop(i, `the comment at offset ${i} holds "--"`);
        kind = "comment";
        to = close + 3;
      } else if (text.startsWith("<![CDATA[", i)) {
        const close = text.indexOf("]]>", i + 9);
        if (close < 0) return stop(i, `the CDATA section at offset ${i} is not closed`);
        kind = "cdata";
        to = close + 3;
      } else if (text.startsWith("<!DOCTYPE", i) && isSpace(text.charCodeAt(i + 9))) {
        to = doctypeEnd(text, i);
        if (to < 0) return stop(i, `the document type declaration at offset ${i} is not closed`);
        kind = "doctype";
      } else {
        return stop(i, `a "<!" at offset ${i} starts no comment, CDATA section or document type declaration`);
      }
    } else if (c === 0x3f) {
      const targetTo = nameEnd(text, i + 2);
      if (targetTo === i + 2) return stop(i, `the processing instruction at offset ${i} has no target`);
      const close = text.indexOf("?>", targetTo);
      if (close < 0) return stop(i, `the processing instruction at offset ${i} is not closed`);
      kind = "pi";
      name = text.slice(i + 2, targetTo);
      to = close + 2;
    } else if (c === 0x2f) {
      const nameTo = nameEnd(text, i + 2);
      const close = skipSpace(text, nameTo);
      if (nameTo === i + 2 || text.charCodeAt(close) !== 0x3e) return stop(i, `the end tag at offset ${i} is not closed`);
      kind = "end";
      name = text.slice(i + 2, nameTo);
      to = close + 1;
    } else {
      const { tag, error } = readTag(text, i);
      if (!tag) return { text, tokens, error };
      kind = tag.empty ? "empty" : "start";
      name = tag.name;
      to = tag.to;
    }
    tokens.push({ kind, from: i, to, name });
    i = to;
  }
  return { text, tokens, error: null };
}

/** @param {string | Scan} source */
const asScan = (source) => (typeof source === "string" ? scan(source) : source);

/** @param {ScanError} error */
const unread = (error) => `the text cannot be read from offset ${error.at}: ${error.reason}`;

/**
 * The ranges that hold no markup for a search: comments, CDATA sections,
 * processing instructions and the document type declaration. From a
 * construct that cannot be read on, the rest of the text is one range of the
 * kind "unread", because what follows it may be inside a comment or a value.
 * @param {string | Scan} source
 * @returns {{ ranges: { kind: Kind | "unread", from: number, to: number }[], error: ScanError | null }}
 */
export function quietRanges(source) {
  const s = asScan(source);
  /** @type {{ kind: Kind | "unread", from: number, to: number }[]} */
  const ranges = s.tokens.filter((t) => QUIET.has(t.kind)).map(({ kind, from, to }) => ({ kind, from, to }));
  if (s.error) ranges.push({ kind: "unread", from: s.error.at, to: s.text.length });
  return { ranges, error: s.error };
}

/**
 * The end tag that closes the start tag at a token index, the token itself
 * for an empty tag. An end tag that closes another element than the open one
 * stops the search with its reason; `at` is the offset where reading stopped,
 * -1 without a reason.
 * @param {string | Scan} source @param {number} index
 * @returns {{ end: Token | null, reason: string, at: number }}
 */
export function elementEnd(source, index) {
  const s = asScan(source);
  const start = s.tokens[index];
  if (start?.kind === "empty") return { end: start, reason: "", at: -1 };
  if (start?.kind !== "start") return { end: null, reason: `token ${index} is no start tag`, at: start?.from ?? -1 };
  const open = [start.name];
  for (let i = index + 1; i < s.tokens.length; i++) {
    const t = s.tokens[i];
    if (t.kind === "start") open.push(t.name);
    else if (t.kind === "end") {
      const name = open.pop();
      if (t.name !== name) return { end: null, reason: `the end tag </${t.name}> at offset ${t.from} does not close <${name}>`, at: t.from };
      if (!open.length) return { end: t, reason: "", at: -1 };
    }
  }
  if (s.error) return { end: null, reason: unread(s.error), at: s.error.at };
  return { end: null, reason: `the element <${start.name}> at offset ${start.from} is not closed`, at: start.from };
}

/**
 * The first element in document order whose name and the names of its
 * enclosing elements end with `path`, so ["teiHeader", "revisionDesc"]
 * finds a revisionDesc that is a child of a teiHeader. Names compare as
 * written, prefix included. No element and a reason means that the text
 * could not be read far enough to decide; no element without a reason means
 * that there is none. `at` is the offset where reading stopped, -1 without a
 * reason.
 * @param {string | Scan} source @param {string[]} path
 * @returns {{ element: Element | null, reason: string, at: number }}
 */
export function findElement(source, path) {
  const s = asScan(source);
  const last = path.length - 1;
  /** @type {string[]} */
  const open = [];
  for (let i = 0; i < s.tokens.length; i++) {
    const t = s.tokens[i];
    if (t.kind === "end") {
      const name = open.pop();
      if (t.name !== name) return { element: null, reason: `the end tag </${t.name}> at offset ${t.from} does not close ${name ? `<${name}>` : "an element"}`, at: t.from };
      continue;
    }
    if (t.kind !== "start" && t.kind !== "empty") continue;
    let match = t.name === path[last] && open.length >= last;
    for (let k = 0; match && k < last; k++) match = open[open.length - last + k] === path[k];
    if (match) {
      const { end, reason, at } = elementEnd(s, i);
      return { element: { start: t, end, index: i }, reason, at };
    }
    if (t.kind === "start") open.push(t.name);
  }
  return s.error ? { element: null, reason: unread(s.error), at: s.error.at } : { element: null, reason: "", at: -1 };
}

/**
 * One attribute of the tag at `at`, null when the tag has none of that name.
 * @param {string} text @param {number} at @param {string} name
 * @returns {{ attribute: Attribute | null, reason: string }}
 */
export function readAttribute(text, at, name) {
  const { tag, error } = readTag(text, at);
  if (!tag) return { attribute: null, reason: error.reason };
  return { attribute: tag.attributes.find((a) => a.name === name) ?? null, reason: "" };
}

/**
 * The change that sets or removes one attribute of the tag at `at`. An
 * existing value is replaced inside its quotes, a new attribute follows the
 * last one, and a removed attribute takes the white space before it along.
 * The module escapes nothing: `encode` returns the value as it is to be
 * written in the given quote, and null removes the attribute. No change and
 * no reason means that there is nothing to remove.
 * @param {string} text @param {number} at @param {string} name
 * @param {((quote: '"' | "'") => string) | null} encode
 * @returns {{ change: Change | null, reason: string }}
 */
export function attributeChange(text, at, name, encode) {
  const { tag, error } = readTag(text, at);
  if (!tag) return { change: null, reason: error.reason };
  const list = tag.attributes;
  const k = list.findIndex((a) => a.name === name);
  const after = (/** @type {number} */ i) => (i < 0 ? tag.from + 1 + tag.name.length : list[i].valueTo + 1);
  if (encode === null) {
    if (k < 0) return { change: null, reason: "" };
    return { change: { from: after(k - 1), to: after(k), insert: "" }, reason: "" };
  }
  if (k >= 0) return { change: { from: list[k].valueFrom, to: list[k].valueTo, insert: encode(list[k].quote) }, reason: "" };
  const end = after(list.length - 1);
  return { change: { from: end, to: end, insert: ` ${name}="${encode('"')}"` }, reason: "" };
}

/**
 * The passage a range [from, to) stands for: a range in which every element
 * is complete, so two tags around it keep the text well-formed. A boundary
 * with nothing but tags between it and the text moves over the tags of each
 * element the range would otherwise cut: first inward over a tag of such an
 * element that stands right at the boundary inside the range, as the start
 * tag of the next word at its end, then outward over the start tag (or end
 * tag) of each element still cut, innermost first, also over the line breaks
 * and indentation of tags on lines of their own; no boundary moves over
 * text, and white space between a boundary moved inward and the next element
 * or text stays outside. `cut` names the outermost element the passage still cuts,
 * `reason` says why no passage can be read, as for a boundary inside markup
 * or inside a character or entity reference, `kind` the kind of that reason
 * ("unread", "boundary", "reference" or "mismatch" for an end tag that does
 * not close the element opened before it in the range), `text` whether the passage holds
 * character data other than white space, the text of a CDATA section
 * counting, and `tokens` are the markup inside the passage.
 * @param {string | Scan} source @param {number} from @param {number} to
 * @returns {{ from: number, to: number, reason: string, kind: string, cut: string, text: boolean, tokens: Token[] }}
 */
export function passageRange(source, from, to) {
  const s = asScan(source);
  const none = (/** @type {string} */ reason, /** @type {string} */ kind) => ({ from, to, reason, kind, cut: "", text: false, tokens: /** @type {Token[]} */ ([]) });
  // What follows a construct that cannot be read is unknown, also right at the end of the range.
  if (s.error && to >= s.error.at) return none(unread(s.error), "unread");
  const { tokens } = s;
  let lo = 0;
  let hi = tokens.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tokens[mid].to <= from) lo = mid + 1;
    else hi = mid;
  }
  if (tokens[lo] && tokens[lo].from < from) return none(`offset ${from} lies inside markup at offset ${tokens[lo].from}`, "boundary");
  /** End tags of elements opened before the range, innermost first. @type {Token[]} */
  const closedInside = [];
  /** Start tags of elements still open at the end of the range, innermost last. @type {Token[]} */
  const open = [];
  let k = lo;
  for (; k < tokens.length && tokens[k].from < to; k++) {
    const t = tokens[k];
    if (t.to > to) return none(`offset ${to} lies inside markup at offset ${t.from}`, "boundary");
    if (t.kind === "start") open.push(t);
    else if (t.kind === "end") {
      const start = open.pop();
      if (!start) closedInside.push(t);
      else if (start.name !== t.name) return none(`the end tag </${t.name}> at offset ${t.from} does not close <${start.name}>`, "mismatch");
    }
  }
  for (const [pos, runFrom] of [[from, lo > 0 ? tokens[lo - 1].to : 0], [to, k > 0 ? tokens[k - 1].to : 0]]) {
    if (insideReference(s.text, pos, runFrom)) return none(`offset ${pos} lies inside a reference`, "reference");
  }
  let first = lo;
  let start = from;
  let m = 0;
  for (; m < closedInside.length && tokens[first] === closedInside[m] && tokens[first].from === start; m++) {
    start = tokens[first].to;
    first++;
  }
  if (m > 0) while (start < to && isSpace(s.text.charCodeAt(start))) start++;
  let end = to;
  let inward = false;
  while (open.length && tokens[k - 1] === open[open.length - 1] && tokens[k - 1].to === end) {
    end = /** @type {Token} */ (open.pop()).from;
    k--;
    inward = true;
  }
  if (inward) while (end > start && isSpace(s.text.charCodeAt(end - 1))) end--;
  for (; m < closedInside.length; m++) {
    const t = tokens[first - 1];
    if (!t || !isLayout(s.text, t.to, start) || t.kind !== "start" || t.name !== closedInside[m].name) break;
    start = t.from;
    first--;
  }
  while (open.length) {
    const t = tokens[k];
    if (!t || !isLayout(s.text, end, t.from) || t.kind !== "end" || t.name !== open[open.length - 1].name) break;
    open.pop();
    end = t.to;
    k++;
  }
  // The outermost of the elements still cut, since the inner ones are whole once it is selected whole.
  const cut = m < closedInside.length ? closedInside[closedInside.length - 1].name : (open[0]?.name ?? "");
  const inside = tokens.slice(first, k);
  return { from: start, to: end, reason: "", kind: "", cut, text: holdsText(s.text, start, end, inside), tokens: inside };
}

/** Whether nothing stands between two positions, or only white space with a line break, the indentation of tags on lines of their own. @param {string} text @param {number} from @param {number} to */
function isLayout(text, from, to) {
  let broken = from === to;
  for (let i = from; i < to; i++) {
    const c = text.charCodeAt(i);
    if (!isSpace(c)) return false;
    if (c === 0x0a || c === 0x0d) broken = true;
  }
  return broken;
}

/** Whether a position lies inside a character or entity reference of the run of character data that begins at `runFrom`. @param {string} text @param {number} pos @param {number} runFrom */
function insideReference(text, pos, runFrom) {
  const amp = pos > runFrom ? text.lastIndexOf("&", pos - 1) : -1;
  return amp >= runFrom && referenceEnd(text, amp).to > pos;
}

/** Whether [from, to) holds character data other than white space outside its markup, the text of a CDATA section counting. @param {string} text @param {number} from @param {number} to @param {Token[]} inside */
function holdsText(text, from, to, inside) {
  const some = (/** @type {number} */ a, /** @type {number} */ b) => {
    for (let i = a; i < b; i++) if (!isSpace(text.charCodeAt(i))) return true;
    return false;
  };
  let at = from;
  for (const t of inside) {
    if (some(at, t.from) || (t.kind === "cdata" && some(t.from + 9, t.to - 3))) return true;
    at = t.to;
  }
  return some(at, to);
}

/**
 * Why [from, to) is not a range of character data between markup, or "" when
 * it is. Markup must not overlap it, except empty tags named `crossable` that
 * lie wholly inside it, as a line break inside an annotated name.
 * @param {string | Scan} source @param {number} from @param {number} to @param {string} [crossable]
 */
export function textProblem(source, from, to, crossable = "") {
  const s = asScan(source);
  if (s.error && (from === to ? from > s.error.at : to > s.error.at)) return unread(s.error);
  const { tokens } = s;
  let lo = 0;
  let hi = tokens.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tokens[mid].to <= from) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.from >= to) break;
    if (t.from >= from && t.to <= to && t.kind === "empty" && t.name === crossable) continue;
    return `offset ${from} to ${to} meets markup at offset ${t.from}`;
  }
  return "";
}

/** Comment, CDATA, DOCTYPE and processing-instruction delimiters that can hide or reveal markup. */
export const QUIET_DELIMITERS = /<!--|-->|<!\[CDATA\[|\]\]>|<!DOCTYPE|<\?|\?>/;

/**
 * Whether `head` (starting with "<" or "</") opens or closes the exact element
 * `name`, followed by tag whitespace, "/", ">" or end of string.
 * @param {string} head @param {string} name
 */
export function startsTagName(head, name) {
  if (!name) return false;
  const start = head.startsWith("</") ? 2 : 1;
  if (!head.startsWith(name, start)) return false;
  const next = head[start + name.length];
  return next === undefined || next === " " || next === "\t" || next === "\n" || next === "\r" || next === "/" || next === ">";
}

/**
 * The unclosed start or end tag slice leading up to `pos` in `doc` (starting
 * at its "<"), or "" when `pos` lies outside any tag. Probes 256 characters
 * first and falls back to `limit` when no "<" appears or a quote remains open.
 * @param {{ sliceString(from: number, to: number): string }} doc
 * @param {number} pos @param {number} [limit]
 */
export function openTagAt(doc, pos, limit = 4096) {
  const scanLead = (/** @type {string} */ lead, /** @type {number} */ from) => {
    let quote = "";
    let openLt = -1;
    for (let i = from; i < lead.length; i++) {
      const ch = lead[i];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (openLt >= 0) {
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === ">") openLt = -1;
      } else if (ch === "<") {
        openLt = i;
      }
    }
    return { openLt, quote };
  };
  const probe = Math.min(256, limit);
  let leadFrom = Math.max(0, pos - probe);
  let lead = doc.sliceString(leadFrom, pos);
  const firstLt = lead.lastIndexOf("<");
  let res = firstLt >= 0 ? scanLead(lead, firstLt) : { openLt: -1, quote: "" };
  if (leadFrom > 0 && probe < limit && (firstLt < 0 || res.quote)) {
    leadFrom = Math.max(0, pos - limit);
    lead = doc.sliceString(leadFrom, pos);
    res = scanLead(lead, 0);
  }
  return res.openLt < 0 ? "" : lead.slice(res.openLt);
}

/**
 * Whether an edit that leaves or puts `from` to `to` in `doc` changes no
 * identifier, pointer or include: it lies in text, or in the value of an
 * attribute that holds none of them. Asked of the document before and after
 * the edit. In doubt the answer is no.
 * @param {{ length: number, sliceString(from: number, to: number): string }} doc @param {number} from @param {number} to
 */
export function keepsReferences(doc, from, to) {
  if (to - from > 4096 || /[<>&#"'=]/.test(doc.sliceString(from, to))) return false;
  const margin = 10;
  if (QUIET_DELIMITERS.test(doc.sliceString(Math.max(0, from - margin), Math.min(doc.length, to + margin)))) return false;
  const open = openTagAt(doc, from);
  if (!open) return /[<>]/.test(doc.sliceString(Math.max(0, from - 4096), from));
  const value = /\s([^\s"'=]+)\s*=\s*(["'])([^"']*)$/.exec(open.replace(/"[^"]*"|'[^']*'/g, ""));
  if (!value || /^xml:id$|^xmlns|^href$/.test(value[1]) || /^<(?:[^\s:>]+:)?include\b/.test(open)) return false;
  const rest = doc.sliceString(to, Math.min(doc.length, to + 4096));
  const end = rest.indexOf(value[2]);
  return end >= 0 && !(value[3] + rest.slice(0, end)).includes("#");
}
