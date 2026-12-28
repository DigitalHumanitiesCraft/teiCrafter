// A new TEI document from a template of the edition, empty or made from a
// plain text file by fixed rules: a line becomes a line beginning, an empty
// line ends a paragraph, and a line that holds only a page marker or a form
// feed begins a page. No model and no guess about date, sender or place.
// Templates are data: an XML file with the places {{name}} of its fields and
// one line {{text}} where the text of the document goes. Free of the DOM, so
// the unit tests run it as the page does.

import { escapeAttribute, escapeText, forbiddenCharacter } from "./lib/escape.js";
import { t } from "./labels.js";

/** The line of a template where the text of the document goes. */
export const TEXT_PLACE = "{{text}}";
const PLACE = /\{\{([A-Za-z][\w-]*)\}\}/g;

/** The page marker of the core: a line holding only "[Seite 2]" or "[Page 2]", the number in its first group. */
export const PAGE_MARKER = { pattern: "^\\s*\\[(?:Seite|Page)\\s+([^\\]\\s]+)\\]\\s*$", flags: "i" };

/**
 * @typedef {{ name: string, label: string, pattern?: string, hint?: string, placeholder?: string }} Field
 *   a field of the form; `placeholder` is written where the field stays
 *   empty, and counts as open work until it is replaced
 * @typedef {{ template: string, fields: Field[], placeholders: string[], texts: Record<string, string>, text: { lineBreaks: boolean, pageMarker: { pattern: string, flags?: string } } }} NewDocument
 *   the slot newDocument with the values of the core filled in; `texts`
 *   fills places of the template with texts of the interface, as the core
 *   template takes them
 */

/** The field every new document has, whose value is the title. */
export const TITLE = {
  name: "title",
  get label() {
    return t("newdoc.titleField");
  },
};

/**
 * What is wrong with a template and its fields, in the language of the
 * interface, or an empty list: a place no field or text describes, a field
 * without its place, a missing or doubled text place, and a placeholder the
 * template does not hold once its texts are filled in.
 * @param {string} template @param {{ fields: Field[], placeholders: string[], texts?: Record<string, string> }} slot
 * @returns {string[]}
 */
export function templateProblems(template, { fields, placeholders, texts = {} }) {
  const problems = [];
  const names = [TITLE, ...fields].map((f) => f.name);
  for (const name of names.filter((n, i) => names.indexOf(n) !== i)) problems.push(t("template.fieldTwice", { name }));
  if (fields.some((f) => f.name === "text")) problems.push(t("template.fieldText"));
  const used = [...template.matchAll(PLACE)].map((m) => m[1]);
  for (const name of new Set(used)) if (name !== "text" && !names.includes(name) && !Object.hasOwn(texts, name)) problems.push(t("template.placeUnknown", { name }));
  for (const name of names) if (!used.includes(name)) problems.push(t("template.fieldNoPlace", { name }));
  const lines = template.split(/\r\n?|\n/);
  const textLines = lines.filter((l) => l.includes(TEXT_PLACE));
  if (textLines.length !== 1) problems.push(t("template.textLines", { place: TEXT_PLACE, count: textLines.length }));
  else if (textLines[0].trim() !== TEXT_PLACE) problems.push(t("template.textLineAlone", { place: TEXT_PLACE }));
  const shown = template.replace(PLACE, (whole, name) => (Object.hasOwn(texts, name) ? escapeText(texts[name]) : whole));
  for (const p of placeholders) if (!shown.includes(p)) problems.push(t("template.placeholderMissing", { placeholder: p }));
  return problems;
}

/**
 * The document: the template with LF line breaks, each place filled with its
 * value escaped for where it stands, and the text place replaced by the body
 * lines at its indentation. A template is checked by templateProblems first.
 * Field values hold no line break, so the body starts on the line of the
 * text place, and `bodyAt` is the offset of its first character.
 * @param {string} template @param {Record<string, string>} values by field name
 * @param {string[]} body lines of the text, indented relative to the text place
 * @returns {{ text: string, bodyAt: number }}
 */
export function fillTemplate(template, values, body) {
  const lines = template.replace(/\r\n?/g, "\n").split("\n");
  const row = lines.findIndex((line) => line.trim() === TEXT_PLACE);
  const indent = lines[row].slice(0, lines[row].indexOf(TEXT_PLACE));
  const filled = (/** @type {string} */ part) =>
    part.replace(PLACE, (whole, name, at) => {
      if (!Object.hasOwn(values, name) || /[\r\n]/.test(values[name])) return whole;
      // A place inside a tag is an attribute value, whatever quote surrounds it.
      const inTag = part.lastIndexOf("<", at) > part.lastIndexOf(">", at);
      return inTag ? escapeAttribute(values[name]).replace(/'/g, "&apos;") : escapeText(values[name]);
    });
  const before = filled(lines.slice(0, row).join("\n"));
  const after = filled(lines.slice(row + 1).join("\n"));
  const bodyAt = (row ? before.length + 1 : 0) + indent.length;
  return { text: [...(row ? [before] : []), ...body.map((b) => `${indent}${b}`), after].join("\n"), bodyAt };
}

/** The body of a new empty document: one paragraph for the first words. */
export const EMPTY_BODY = ["<p></p>"];

/**
 * The body of a document made from a plain text. Every line that holds more
 * than spaces and tabs stands in the result unchanged apart from escaping. A
 * marker without an empty line before it stays inside its paragraph, so a
 * paragraph running over a page is not split. A form feed is a marker too,
 * alone on its line or, as pdftotext writes it, before the first line of a
 * page. Where the text marks pages and does not begin with a marker, its
 * first page gets a page break too. A page counts once: the marker of page 1
 * below a title names the page that already began, and a marker behind a form
 * feed names the page the form feed began. Pages without a number of their own
 * count on from the last one.
 * @param {string} text the decoded file
 * @param {{ lineBreak: string, pageBreak: string, lineBreaks: boolean, pageMarker: { pattern: string, flags?: string } }} rules
 *   the element names of line and page break in the text view of the edition, whether each line gets a line break element, and the page marker
 * @returns {{ body: string[], pages: number, paragraphs: number, lines: number }}
 * @throws {Error} with a German reason for a text without words or with a character XML forbids
 */
export function bodyFromText(text, { lineBreak, pageBreak, lineBreaks, pageMarker }) {
  const marker = new RegExp(pageMarker.pattern, (pageMarker.flags ?? "").replace(/[gy]/g, ""));
  // Only spaces and tabs leave a line empty; a line of other white space, such as U+00A0, is text.
  const blank = (/** @type {string} */ line) => /^[ \t]*$/.test(line);
  const isMarker = (/** @type {string} */ line) => !blank(line) && marker.test(line);
  // The form feeds at the start of a line, each a page break before the rest of it.
  const all = text.split(/\r\n|\r|\n/).map((line) => {
    const lead = /^(?:[ \t]*\f)+/.exec(line)?.[0] ?? "";
    const rest = line.slice(lead.length);
    return { feeds: lead.split("\f").length - 1, line: lead && blank(rest) ? "" : rest };
  });
  const startsPage = (/** @type {{ feeds: number, line: string }} */ l) => l.feeds > 0 || isMarker(l.line);
  const words = all.filter((l) => !blank(l.line) && !isMarker(l.line));
  if (!words.length) throw new Error(t("template.noText"));
  /** @type {string[]} */
  const body = [];
  let open = false;
  let pages = 0;
  let paragraphs = 0;
  let lines = 0;
  const pb = (/** @type {string} */ n) => `${open ? "  " : ""}<${pageBreak} n="${escapeAttribute(n)}"/>`;
  const first = all.find((l) => startsPage(l) || !blank(l.line));
  let number = 0;
  /** Where the page break of a form feed stands that no line of text follows yet, -1 for none. */
  let fed = -1;
  const turn = (/** @type {string} */ n) => {
    pages++;
    number = /^\d+$/.test(n) ? Number(n) : number + 1;
    return body.push(pb(n)) - 1;
  };
  let titled = all.some(startsPage) && !!first && !startsPage(first);
  if (titled) turn("1");
  for (const [i, { feeds, line }] of all.entries()) {
    for (let k = 0; k < feeds; k++) {
      fed = turn(String(number + 1));
      titled = false;
    }
    if (isMarker(line)) {
      const n = marker.exec(line)?.[1];
      if (fed >= 0) {
        if (n) {
          body[fed] = body[fed].replace(/ n="[^"]*"/, () => ` n="${escapeAttribute(n)}"`);
          if (/^\d+$/.test(n)) number = Number(n);
        }
      } else if (!(titled && n === "1")) turn(n ?? String(number + 1));
      titled = false;
      fed = -1;
      continue;
    }
    if (blank(line)) {
      if (feeds) continue;
      if (open) body.push("</p>");
      open = false;
    } else {
      const bad = forbiddenCharacter(line);
      if (bad) throw new Error(t("template.lineCharacter", { line: i + 1, character: bad }));
      fed = -1;
      if (!open) {
        body.push("<p>");
        open = true;
        paragraphs++;
      }
      body.push(`  ${lineBreaks ? `<${lineBreak}/>` : ""}${escapeText(line)}`);
      lines++;
    }
  }
  if (open) body.push("</p>");
  return { body, pages, paragraphs, lines };
}

/** Characters a file system of Windows, macOS or Linux refuses in a name. */
const REFUSED = /[<>:"/\\|?*\u0000-\u001f]/;
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;

/**
 * Why a file name cannot be used for a new document, in the language of the interface, or "".
 * @param {string} name
 */
export function fileNameProblem(name) {
  if (!name.trim()) return t("file.missing");
  const bad = REFUSED.exec(name);
  if (bad) return /[\u0000-\u001f]/.test(bad[0]) ? t("file.control") : t("file.character", { character: bad[0] });
  if (/[. ]$/.test(name)) return t("file.end");
  if (RESERVED.test(name)) return t("file.reserved");
  if (!/\.xml$/i.test(name)) return t("file.extension");
  if (name.length > 200) return t("file.long", { limit: 200 });
  return "";
}

/**
 * The file name proposed for a title: the characters a file system refuses
 * left out, white space as hyphens, ending in .tei.xml.
 * @param {string} title
 */
export function proposedFileName(title) {
  const kept = title
    .normalize("NFC")
    .replace(new RegExp(REFUSED.source, "g"), "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  // Cut between characters, so a sign of two code units is never halved.
  const base = [...kept]
    .slice(0, 100)
    .join("")
    .replace(/[-.]+$/, "");
  const name = `${base || t("file.base")}.tei.xml`;
  return RESERVED.test(name) ? `${t("file.base")}-${name}` : name;
}

/**
 * Why the value of a field cannot be written, in the language of the interface, or "".
 * @param {Field} field @param {string} value
 */
export function fieldProblem(field, value) {
  if (!value.trim()) return field.placeholder !== undefined ? "" : t("field.missing", { label: field.label });
  const bad = forbiddenCharacter(value);
  if (bad) return t("field.character", { label: field.label, character: bad });
  if (field.pattern && !new RegExp(field.pattern, "u").test(value)) return field.hint ? t("field.formHint", { label: field.label, hint: field.hint }) : t("field.form", { label: field.label });
  return "";
}
