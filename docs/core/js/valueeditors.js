// The editors of attribute values in the annotation dialog, one per kind of
// value (js/actions.js, Field): a line of text, a list, a number, a date and a
// reference. The date attributes of one element form one editor, and so do
// the searches of a reference in its registers and authority lookups. Each
// editor reads what the person entered; the dialog checks it against the
// schema and writes it. Every text an editor shows is built here, in one
// place per editor, so that the interface texts can later move to labels.

import { askAuthority } from "./authority.js";
import { createAuthoritySearch, searchesOf } from "./authoritysearch.js";
import { dateContext, isBareDay, isIsoDate, parseDate, unreadPart } from "./dates.js";
import { explanation, WORDS } from "./explain.js";
import { canonicalKind, cleanQuery, documentEntries, idOfRef, isFileRegister, isIdOf, knownEntries, missingFile, referencesOf, refOf, registerEntries, registerEntry, searchEntries, searchRegister, withEntry } from "./register.js";
import { elementEnd, passageRange, readAttribute, scan } from "./lib/xmlscan.js";
import { isMac, keyLabel } from "./shortcuts.js";
import { arrowNavigation, factsOf, renderResults, setStatus } from "./ui.js";
import { romanNumber } from "./numeral.js";
import { PROPOSAL_KEY } from "./wordfield.js";
import { list, t } from "./labels.js";

/**
 * @typedef {import("./actions.js").Field} Field
 * @typedef {import("./register.js").RegisterSource & {
 *   label: string, ignore?: string[], idExample?: string, explain?: string, panel?: boolean,
 *   choiceOf?: (entry: any) => string, metaOf?: (entry: any) => string[],
 * }} Register a register of the edition: a file of entries, served or of the
 *   computer, or the elements with xml:id of the document that `element`
 *   selects, named by their child `name`
 * @typedef {{
 *   text: (name: string) => string | null, open: (r: Register) => Promise<string | null>, write: (name: string, text: string) => void,
 * }} RegisterFiles the register files of the computer: the text of one by its
 *   file name, null while it is not open, opening it from a click, and
 *   handing a changed text to the next save
 * @typedef {{
 *   label: string, where?: string, host?: string, idExample?: string, explain?: string,
 *   search?: (query: string, type: string, helpers: { fold: (s: string) => string, language: string, json: (url: string) => Promise<any> }) => Promise<any[] | { hits: any[], total: number }>,
 *   isId: (value: string) => boolean, ref: (id: string) => string, idOf: (ref: string) => string,
 *   choiceOf?: (hit: any) => string, metaOf?: (hit: any) => string[],
 * }} Authority an authority lookup of the edition; `where` names it after
 *   "suchen", as "in der Normdatei", by default "in" and its label
 * @typedef {{
 *   registers: Record<string, Register>, authorities: Record<string, Authority>,
 *   fold: (s: string) => string, searchText: (text: string) => string,
 *   docText: () => string, documentDate: () => string | null, months?: Record<string, number>, completes?: boolean,
 *   registerFiles?: RegisterFiles,
 *   links?: { proposals: ReturnType<typeof import("./linkhistory.js").createLinkHistory>["proposals"], place: (from: number) => string },
 * }} Sources what the editors read beyond the field: the registers and
 *   authorities of the edition, the folding of searches, the marked text as a
 *   query, the document and its date, the month names the edition adds to
 *   the reading of dates, whether it completes dates from the document date,
 *   and what earlier links propose, with the place of one
 * @typedef {{
 *   names: string[], element: HTMLElement,
 *   read: () => { attrs: Record<string, string>, error: string },
 *   focus: () => void,
 *   range?: () => { from: number, to: number } | null,
 *   requiredNote?: (names: string[]) => string,
 * }} ValueEditor one editor in the dialog: the attributes it writes, its
 *   element, what it holds now (each name with "" for none) or why it holds
 *   nothing that can be written, where the focus goes, for the date the part
 *   of the selection the mark is to cover, and what to say when a required
 *   value is missing
 * @typedef {{
 *   sel: { from: number, to: number, text: string }, current: Record<string, string> | null,
 *   sources: Sources, changed: () => void, chosen: () => void,
 *   quote?: (from: number, to: number) => string,
 *   setValue?: (name: string, value: string) => void,
 * }} Context the selection the dialog writes around, the values of the mark
 *   when it is changed, the calls back to the dialog, how a part of the
 *   document is named as the view draws it, and how one editor sets the
 *   value of another attribute, as a chosen register entry sets its kind
 */

/** Creates an element with properties and children. @param {string} tag @param {Record<string, any>} [props] @param {(Node | string)[]} [children] */
function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** The id of an input of an attribute; the attribute name may hold a colon, as xml:lang. @param {string} name @param {string} [part] */
export const fieldId = (name, part = "") => `mark-${name.replace(/[^\w-]/g, "_")}${part ? `-${part}` : ""}`;

/**
 * Gives the description of the schema to the caption of a field as its
 * tooltip, shown on hover, touch or keyboard focus of the caption, so that it
 * never stands over the fields while one of them is typed in.
 * @param {HTMLElement} caption @param {string} [description]
 */
function describe(caption, description) {
  if (!description) return;
  caption.dataset.tip = description;
  caption.tabIndex = 0;
}

/** A field with its label, the description of the schema at its caption, and a line for its message. @param {Field} f @param {HTMLElement} input */
function labelled(f, input) {
  const message = el("p", { className: "field-message", id: fieldId(f.name, "message") });
  message.setAttribute("role", "status");
  const name = el("code", { textContent: `@${f.name}` });
  const caption = el("span", { className: "field-label", textContent: f.label }, [" ", name]);
  const label = el("label", { className: "field" }, [caption, input]);
  describe(name, f.description);
  return { box: el("div", { className: "field-box" }, [label, message]), message };
}

/** Builds the editor for a field, or for a group of date fields. @param {Field[]} fields @param {Context} ctx @returns {ValueEditor} */
export function editorFor(fields, ctx) {
  const f = fields[0];
  if (fields.length > 1 || (f.kind === "date" && DATE_NAMES.includes(f.name))) return dateEditor(fields, ctx);
  if (f.kind === "reference") return referenceEditor(f, ctx);
  if (f.kind === "list") return listEditor(f, ctx);
  return lineEditor(f, ctx);
}

/**
 * A line of text, also for a number and a date outside the date group: the
 * value as typed, checked against the schema by the dialog, whose message
 * stands at the field. An empty field for a Roman numeral starts with the
 * number the marked text reads as, and says where it comes from until the
 * person changes it.
 * @param {Field} f @param {Context} ctx @returns {ValueEditor}
 */
function lineEditor(f, ctx) {
  const current = ctx.current?.[f.name] ?? "";
  const marked = f.roman && !current ? (ctx.quote?.(ctx.sel.from, ctx.sel.to) ?? ctx.sel.text) : "";
  const proposed = String((f.roman && marked && romanNumber(marked, f.roman)) ?? "");
  const input = el("input", { type: "text", id: fieldId(f.name), autocomplete: "off", value: current || proposed });
  if (f.kind === "number") input.inputMode = "decimal";
  if (f.kind === "date") input.placeholder = t("date.placeholderDay");
  if (f.several) input.placeholder = t("value.several");
  const { box } = labelled(f, input);
  if (f.roman && !current) {
    const hint = el("p", { className: "field-hint", id: fieldId(f.name, "proposal"), textContent: proposed ? t("value.romanRead", { text: marked, number: proposed }) : t("value.romanUnread", { text: marked }) });
    input.setAttribute("aria-describedby", hint.id);
    input.addEventListener("input", () => (hint.textContent = ""));
    box.append(hint);
  }
  input.addEventListener("input", ctx.changed);
  return { names: [f.name], element: box, read: () => ({ attrs: { [f.name]: input.value.trim() }, error: "" }), focus: () => input.focus() };
}

/**
 * A list: a choice of the allowed values where the list is closed, else a
 * line with the values as suggestions. Below it stands the meaning of the
 * value chosen, where the registry or the schema gives one.
 * @param {Field} f @param {Context} ctx @returns {ValueEditor}
 */
function listEditor(f, ctx) {
  const current = ctx.current?.[f.name] ?? "";
  const hint = el("p", { className: "field-hint", id: fieldId(f.name, "meaning") });
  /** @type {HTMLInputElement | HTMLSelectElement} */
  let input;
  /** @type {HTMLElement[]} */
  const extra = [];
  if (f.closed && !f.several) {
    const select = el("select", { id: fieldId(f.name) });
    select.append(el("option", { value: "", textContent: f.required ? t("value.choose") : t("value.none") }));
    for (const v of f.values) select.append(el("option", { value: v.value, textContent: v.label === v.value ? v.value : `${v.label} (${v.value})` }));
    // A value of the file outside the list stays visible and is kept unless changed.
    if (current && !f.values.some((v) => v.value === current)) select.append(el("option", { value: current, textContent: t("value.notInList", { value: current }) }));
    select.value = current;
    // A choice does not submit its form on Enter as a line of text does; where the list is open, Enter takes the value marked in it.
    select.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== "Enter" || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || listOpen(select)) return;
      e.preventDefault();
      select.form?.requestSubmit();
    });
    input = select;
  } else {
    const options = el("datalist", { id: fieldId(f.name, "values") });
    for (const v of f.values) options.append(el("option", { value: v.value, label: v.label === v.value ? v.meaning : v.label }));
    input = el("input", { type: "text", id: fieldId(f.name), autocomplete: "off", value: current });
    input.setAttribute("list", options.id);
    if (f.open && !f.closed) input.placeholder = t("value.open");
    extra.push(options);
  }
  const showMeaning = () => {
    const v = f.values.find((x) => x.value === input.value.trim());
    hint.textContent = v?.meaning ?? "";
    hint.hidden = !hint.textContent;
  };
  input.addEventListener("input", () => {
    showMeaning();
    ctx.changed();
  });
  input.addEventListener("change", showMeaning);
  const { box } = labelled(f, input);
  box.append(...extra, hint);
  showMeaning();
  return {
    names: [f.name], element: box, focus: () => input.focus(),
    read: () => {
      const { value, error } = listValue(f, input.value, current);
      return { attrs: { [f.name]: value }, error };
    },
  };
}

/** Whether the list of a choice is open, where the browser says so. @param {HTMLElement} select */
function listOpen(select) {
  try {
    return select.matches(":open");
  } catch {
    // A browser without :open hands the keys of an open list to the list.
    return false;
  }
}

/** The reason a value is not in a closed list. @param {Field} f @param {string} value */
const notAllowed = (f, value) => t("value.notAllowed", { value, name: f.name, allowed: f.values.map((x) => x.value).join(", ") });

/**
 * What a list field writes for what was typed. In a closed list that takes
 * several values the line is free text, so each word must be a value of the
 * list or the label of one, which becomes its value; the whole line may also
 * be a label. In a list that is open a label stands for its value as well,
 * and any other text is the value. A value the file already held is kept unless changed, as in
 * the choice of a single value. Anything else is the reason it is refused.
 * @param {Field} f @param {string} typed @param {string} [current] the value in the file
 * @returns {{ value: string, error: string }}
 */
export function listValue(f, typed, current = "") {
  const text = typed.trim();
  if (!text || (!f.closed && text === current.trim())) return { value: text, error: "" };
  const fold = (/** @type {string} */ s) => s.toLocaleLowerCase();
  const byLabel = (/** @type {string} */ t) => f.values.find((v) => fold(v.label) === fold(t))?.value;
  const whole = byLabel(text);
  if (whole !== undefined) return { value: whole, error: "" };
  if (!f.closed) return { value: text, error: "" };
  const kept = current.trim().split(/\s+/);
  const words = [];
  for (const t of text.split(/\s+/)) {
    const value = f.values.some((v) => v.value === t) || kept.includes(t) ? t : byLabel(t);
    if (value === undefined) return { value: text, error: notAllowed(f, t) };
    words.push(value);
  }
  return { value: words.join(" "), error: "" };
}

/** The date attributes that form the date editor, in the order of its forms. */
const DATE_NAMES = ["when", "from", "to", "notBefore", "notAfter"];
/** The forms of a date and the attributes each writes; the label, the captions of the attributes and the placeholder are texts of the interface. */
const FORMS = [
  { key: "when", names: ["when"], placeholder: "date.placeholderAny" },
  { key: "range", names: ["from", "to"], placeholder: "date.placeholderDay" },
  { key: "span", names: ["notBefore", "notAfter"], placeholder: "date.placeholderYear" },
];

/**
 * The nearest element before `pos` whose @when names a month of a year, with
 * the words it marks, from which a day the text names alone takes month and year.
 * @param {string} text @param {number} pos
 * @returns {{ when: string, words: string } | null}
 */
function precedingDate(text, pos) {
  const s = scan(text);
  for (let i = s.tokens.length - 1; i >= 0; i--) {
    const t = s.tokens[i];
    if (t.to > pos || (t.kind !== "start" && t.kind !== "empty")) continue;
    const a = readAttribute(text, t.from, "when").attribute;
    const when = a ? text.slice(a.valueFrom, a.valueTo).trim() : "";
    if (!/^\d{4}-\d{2}(?:-\d{2})?$/.test(when) || !isIsoDate(when)) continue;
    const end = t.kind === "start" ? elementEnd(s, i).end : null;
    const words = end ? text.slice(t.to, end.from).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "";
    return { when, words };
  }
  return null;
}

/**
 * The date: the reading of the marked words proposed in one of the forms the
 * entry allows (a day or part of one, a span, an earliest and latest date),
 * completed from the date of the document where the edition gives one; a day
 * named alone takes month and year from the nearest date before it otherwise,
 * and the dialog names that date. A selection with words around the date is
 * offered trimmed to the date part.
 * A date inferred rather than read sets a certainty attribute of the entry to
 * low, which the person can change.
 * @param {Field[]} fields @param {Context} ctx @returns {ValueEditor}
 */
function dateEditor(fields, ctx) {
  const names = fields.map((f) => f.name);
  const forms = FORMS.filter((form) => form.names.some((n) => names.includes(n)));
  const box = el("div", { className: "field-box date-editor" });
  const inputs = /** @type {Record<string, HTMLInputElement>} */ ({});
  const trimRow = el("label", { className: "check-row", id: "mark-date-trim-row" });
  const trim = el("input", { type: "checkbox", id: "mark-date-trim" });
  const partText = el("span", { id: "mark-date-part" });
  const [beforePart, afterPart] = t("date.onlyPart", { part: "\u0000" }).split("\u0000");
  trimRow.append(trim, el("span", {}, [beforePart, partText, afterPart]));
  const fieldset = el("fieldset", { className: "date-forms" }, [el("legend", { textContent: t("date.form") })]);
  const groups = forms.map((form) => {
    const radio = el("input", { type: "radio", name: "mark-date-form", value: form.key });
    fieldset.append(el("label", {}, [radio, ` ${t(`date.form.${form.key}`)}`]));
    const group = el("div", { className: "date-fields" });
    group.dataset.form = form.key;
    for (const n of form.names.filter((x) => names.includes(x))) {
      const f = /** @type {Field} */ (fields.find((x) => x.name === n));
      inputs[n] = el("input", { type: "text", id: fieldId(n), autocomplete: "off", placeholder: t(form.placeholder) });
      const name = el("code", { textContent: `@${n}` });
      const label = el("label", {}, [`${t(`date.caption.${n}`)} `, name, inputs[n]]);
      describe(name, f.description);
      group.append(label);
    }
    return { form, radio, group };
  });
  // A form only shows where there are several to choose from.
  fieldset.hidden = forms.length < 2;
  const message = el("p", { className: "field-message", id: "mark-date-message" });
  // A note that the date was read only in part stays while the values change.
  const note = el("p", { className: "field-hint", id: "mark-date-note" });
  // How the proposal comes about stands beside the date fields of every form.
  const reading = WORDS.date.text({ months: !!Object.keys(ctx.sources.months ?? {}).length, documentDate: !!ctx.sources.completes, certainty: false });
  const certain = WORDS.date.text({ months: !!Object.keys(ctx.sources.months ?? {}).length, documentDate: !!ctx.sources.completes, certainty: true });
  for (const g of groups) g.group.append(explanation(WORDS.date.topic, () => (box.closest("form")?.querySelector("#mark-cert") ? certain : reading)));
  box.append(trimRow, fieldset, ...groups.map((g) => g.group), note, message);

  const chosen = () => groups.find((g) => g.radio.checked) ?? groups[0];
  const showForm = () => {
    for (const g of groups) g.group.hidden = g !== chosen();
  };
  let part = { from: 0, to: ctx.sel.text.length };
  for (const n of names) if (inputs[n]) inputs[n].value = ctx.current?.[n] ?? "";
  let form = forms[0]?.key;
  if (ctx.current) {
    form = (ctx.current.from || ctx.current.to ? "range" : ctx.current.notBefore || ctx.current.notAfter ? "span" : "when");
    trimRow.hidden = true;
  } else {
    const own = dateContext(ctx.sources.documentDate());
    const before = !own && isBareDay(ctx.sel.text) ? precedingDate(ctx.sources.docText(), ctx.sel.from) : null;
    const parsed = parseDate(ctx.sel.text, own ?? dateContext(before?.when), ctx.sources.months);
    part = parsed ? parsed.at : part;
    // The date part is wrapped on its own only where it is a passage: its
    // boundaries move over the tags of elements it would cut, as those of a
    // word, and a part that still cuts one, or a reference, is not offered.
    if (parsed) {
      const p = passageRange(ctx.sel.text, part.from, part.to);
      part = p.reason || p.cut || !p.text ? { from: 0, to: ctx.sel.text.length } : { from: p.from, to: p.to };
    }
    /** The date part as the view draws it. */
    const shown = () => ctx.quote?.(ctx.sel.from + part.from, ctx.sel.from + part.to) ?? ctx.sel.text.slice(part.from, part.to);
    if (parsed?.form === "range" && inputs.from) {
      inputs.from.value = parsed.from;
      if (inputs.to) inputs.to.value = parsed.to;
      form = "range";
    } else if (parsed?.form === "span" && inputs.notBefore) {
      inputs.notBefore.value = parsed.notBefore;
      if (inputs.notAfter) inputs.notAfter.value = parsed.notAfter;
      form = "span";
    } else if (parsed?.form === "when" && inputs.when) inputs.when.value = parsed.when;
    if (parsed?.inferred) box.dataset.inferred = "";
    const around = !!parsed && (part.from > 0 || part.to < ctx.sel.text.length);
    // Words around the date, as in „Nizza, den 4.Januar 1935.“, stay outside
    // by default; digits or numerals left outside mean the date was read only
    // in part, as „1 4 СЕН 1928“ read as 1928, so nothing is trimmed unasked.
    const rest = ctx.sel.text.slice(0, part.from) + ctx.sel.text.slice(part.to);
    const partial = around && /\d|(?<![\p{L}])[IVX]{1,4}(?![\p{L}])/u.test(rest.replace(/<[^>]*>/g, ""));
    trimRow.hidden = !around;
    partText.textContent = parsed ? shown() : "";
    trim.checked = around && !partial;
    // Words or digits the rules did not read may change the date, as „um 1934“
    // or „Pfingsten 1934“ read as 1934: the proposal stays and says what it was read from.
    note.textContent = parsed && unreadPart(ctx.sel.text, part) ? t("date.onlyRead", { part: shown() }) : "";
    // A day named alone rests on the date before it, which the person sees and confirms.
    if (parsed && before) note.textContent = before.words ? t("date.fromBeforeWords", { words: before.words, when: before.when }) : t("date.fromBefore", { when: before.when });
  }
  for (const g of groups) g.radio.checked = g.form.key === form;
  if (!groups.some((g) => g.radio.checked) && groups[0]) groups[0].radio.checked = true;
  showForm();
  box.addEventListener("input", ctx.changed);
  box.addEventListener("change", () => {
    showForm();
    ctx.changed();
  });

  return {
    names,
    element: box,
    read() {
      /** @type {Record<string, string>} */
      const attrs = Object.fromEntries(names.map((n) => [n, ""]));
      const g = chosen();
      for (const n of g?.form.names ?? []) {
        if (!inputs[n]) continue;
        const value = inputs[n].value.trim();
        if (value && !isIsoDate(value)) return { attrs, error: t("date.notIso", { name: n, value }) };
        attrs[n] = value;
      }
      const [a, b] = (g?.form.names ?? []).map((n) => attrs[n]);
      // Compared at their common precision, so 1935-05 to 1935 counts as one year.
      const common = Math.min(a?.length ?? 0, b?.length ?? 0);
      if (a && b && a.slice(0, common) > b.slice(0, common)) return { attrs, error: t("date.endBeforeStart") };
      return { attrs, error: "" };
    },
    focus: () => inputs[chosen()?.form.names.find((n) => inputs[n]) ?? names[0]]?.focus(),
    range: () => (!trimRow.hidden && trim.checked ? part : null),
    requiredNote: () => t("date.required"),
  };
}

/** Whether a date editor proposed its value as inferred, not read. @param {ValueEditor} editor */
export const inferredDate = (editor) => "inferred" in editor.element.dataset;

/**
 * A reference: typing searches the registers the rule names at once; the
 * authority lookups of the edition are asked on request, since they are
 * network services and the registers cover the edition's names; an
 * identifier can also be typed. A chosen hit fills the identifier, and the
 * dialog writes the reference the identifier stands for.
 * @param {Field} f @param {Context} ctx @returns {ValueEditor & { refs: () => string[] | null }}
 */
function referenceEditor(f, ctx) {
  const registers = f.registers.map((key) => ({ key, ...ctx.sources.registers[key] })).filter((r) => r.label);
  const authorities = Object.entries(f.authorities)
    .map(([key, type]) => ({ key, type, ...ctx.sources.authorities[key] }))
    .filter((a) => a.label);
  const searching = authorities.filter((a) => a.search);
  const where = list(searching.map((a) => a.where ?? t("reference.in", { label: a.label })));
  const box = el("div", { className: "field-box reference-editor" });
  const ignore = registers.flatMap((r) => r.ignore ?? []);
  const name = ctx.sources.searchText(ctx.sel.text);
  const query = el("input", { type: "search", id: fieldId(f.name, "query"), autocomplete: "off", placeholder: t("reference.searchName"), value: cleanQuery(name, ignore) || name });
  const searchButton = el("button", { type: "button", id: fieldId(f.name, "search"), textContent: registers.length ? t("reference.searchAlso", { where }) : ((text) => text.charAt(0).toUpperCase() + text.slice(1))(t("reference.searchIn", { where })) });
  searchButton.hidden = !searching.length;
  const queryRow = el("div", { className: "toolbar" }, [el("label", { className: "grow" }, [el("span", { className: "visually-hidden", textContent: t("reference.searchName") }), query]), searchButton]);
  // Where the search looks and what it sends where is said by the edition, which alone knows its registers and services.
  const explained = [...registers, ...authorities].map((s) => s.explain).filter(Boolean).join(" ");
  if (explained) queryRow.append(explanation(WORDS.reference.topic, explained));
  queryRow.hidden = !registers.length && !searching.length;
  const status = el("p", { className: "status", id: fieldId(f.name, "status") });
  status.setAttribute("role", "status");
  const linkedList = el("div", { id: fieldId(f.name, "linked"), className: "linked-before" });
  const registerLists = el("div", { id: fieldId(f.name, "registers") });
  const authorityHeading = el("h3", { className: "results-heading", textContent: searching.map((a) => a.label).join(", ") });
  authorityHeading.hidden = true;
  const authorityList = el("ul", { className: "results", id: fieldId(f.name, "authority") });
  const examples = [...registers.map((r) => r.idExample), ...authorities.map((a) => a.idExample)].filter(Boolean);
  const manual = el("input", { type: "text", id: fieldId(f.name), autocomplete: "off", placeholder: examples.length ? t("reference.example", { examples: list(examples, "disjunction") }) : "" });
  const attribute = el("code", { textContent: `@${f.name}` });
  const manualLabel = el("label", { className: "manual" }, [el("span", { textContent: `${[...registers, ...authorities].length ? t("reference.idFrom", { sources: list([...registers, ...authorities].map((s) => s.label), "disjunction") }) : t("reference.id")} ` }, [attribute]), manual]);
  describe(attribute, f.description);
  box.append(queryRow, status, linkedList, registerLists, authorityHeading, authorityList, manualLabel);
  /** Counts the searches, so a late answer for an earlier query is dropped. */
  let asked = 0;

  /** Each source the dialog resolves an identifier through, registers first: each takes an identifier it holds, in the form of its references. */
  const resolvers = [
    ...registers.map((r) => ({ isId: (/** @type {string} */ v) => isIdOf(r, v, ctx.sources.docText), ref: (/** @type {string} */ id) => refOf(r, id) })),
    ...authorities.map((a) => ({ isId: a.isId, ref: a.ref })),
  ];
  /** The references the typed identifiers stand for; null when one stands for none. */
  function refs() {
    const tokens = referencesOf(manual.value, registers);
    const out = [];
    for (const token of tokens) {
      const r = resolvers.find((x) => x.isId(token));
      if (!r) return null;
      out.push(r.ref(token));
    }
    return out;
  }
  /** The identifiers of the current references, to prefill a change. */
  const idsOf = (/** @type {string} */ value) =>
    referencesOf(value, registers)
      .map((ref) => {
        for (const r of registers) {
          const id = idOfRef(r, ref);
          if (id) return id;
        }
        for (const a of authorities) {
          const id = a.idOf(ref);
          if (id) return id;
        }
        return ref;
      })
      .join(" ");
  manual.value = ctx.current?.[f.name] ? idsOf(ctx.current[f.name]) : "";

  /** Takes a hit: its identifier, and the kind of a register entry into the attribute of its kind. @param {string} id @param {{ kind?: string, attribute?: string }} [of] */
  const pick = (id, of = {}) => {
    manual.value = id;
    if (of.kind && of.attribute) ctx.setValue?.(of.attribute, of.kind);
    ctx.changed();
    ctx.chosen();
  };
  /** The label of a kind, which an entry of a register of several kinds names and choosing it sets. @param {any} r @param {string | undefined} kind */
  const kindLabel = (r, kind) => r.kinds?.values.find((/** @type {any} */ v) => v.value === kind)?.label ?? kind;
  async function searchRegisters() {
    const mine = ++asked;
    try {
      const sections = await Promise.all(
        registers.map(async (r) => {
          const hits = isFileRegister(r) ? await searchRegister(r, query.value, r.ignore) : searchEntries(documentEntries(ctx.sources.docText(), /** @type {any} */ (r)), query.value, r.ignore);
          return { r, hits, above: false };
        }),
      );
      if (mine !== asked) return;
      registerLists.style.minHeight = "";
      const first = query.value === opening ? orderByLinks(sections) : false;
      // Without any hit the status line says so in one sentence, in place of a heading per register.
      const none = !sections.some((x) => x.hits.length) && !!query.value.trim();
      const missing = none || !query.value.trim() ? registers.map(missingFile).filter(Boolean) : [];
      const elsewhere = none && searching.length ? ` ${t("reference.enterSearches", { where })}` : "";
      // The proposals answer the search the dialog opens with, so they are said in place of its outcome.
      const says = !!proposed && query.value === opening;
      // The key at the entry shows the proposal; the sentence is for the screen reader.
      status.classList.toggle("visually-hidden", says);
      if (says) setStatus(status, "", proposed);
      else if (missing.length) setStatus(status, "", `${t("register.fileMissing", { file: list(missing) })} ${t("reference.typeId")}${elsewhere}`);
      else setStatus(status, "", none ? `${t("reference.noHits", { query: query.value.trim(), registers: list(registers.map((r) => r.label)) })}${elsewhere}` : "");
      registerLists.replaceChildren(
        // A register whose hits all stand among the links above adds nothing.
        ...sections.filter((x) => !none && !(x.above && !x.hits.length)).flatMap(({ r, hits }) => {
          const results = el("ul", { className: "results", id: fieldId(f.name, `register-${r.key}`) });
          const heading = el("h3", { className: "results-heading", textContent: hits.length ? r.label : t("reference.registerNoHits", { label: r.label }) });
          renderResults(results, box, hits.map((h) => itemOf(r, h)), pick);
          return [heading, results];
        }),
      );
      // Drawing the lists again took the key away from the entry it stood at.
      if (says) markFirst((first ? registerLists : linkedList).querySelector(".result"));
    } catch (err) {
      setStatus(status, "error", err instanceof Error ? err.message : String(err));
    }
  }
  async function searchAuthorities() {
    const cleaned = cleanQuery(query.value, ignore);
    if (!searching.length) return;
    if (!cleaned) {
      setStatus(status, "", t("reference.nothingSearched", { where }));
      return;
    }
    authorityHeading.hidden = false;
    // Hits of an earlier query must not be chosen while this one runs.
    authorityList.replaceChildren();
    setStatus(status, "", t("reference.searching", { where }));
    const mine = ++asked;
    try {
      const all = await Promise.all(searching.map(async (a) => ({ a, hits: (await askAuthority(a, cleaned, a.type, { fold: ctx.sources.fold })).hits })));
      if (mine !== asked) return;
      const items = all.flatMap(({ a, hits }) => hits.map((h) => ({ id: a.choiceOf?.(h) ?? h.id, title: h.name, ...factsOf(a.metaOf?.(h) ?? [h.dates, h.info, `${a.label} ${h.id}`], h.dates) })));
      setStatus(status, "", items.length ? "" : t("reference.noHitsWhere", { where }));
      renderResults(authorityList, box, items, pick);
    } catch (err) {
      setStatus(status, "error", err instanceof Error ? err.message : String(err));
    }
  }
  /** The key that takes the first proposal, at that entry. @param {Element | null} result */
  const markFirst = (result) => {
    for (const k of box.querySelectorAll(".result kbd")) k.remove();
    result?.querySelector("strong")?.append(" ", el("kbd", { textContent: keyLabel(PROPOSAL_KEY, isMac()) }));
  };
  /**
   * Shows each entry once where links and registers both name it. Entries
   * linked before for this spelling stay above the registers. Similar ones are
   * a second guess, so what the register finds goes before them, the best of
   * the similar ones first. Says whether the first proposal stands in a register.
   * @param {{ r: any, hits: any[], above: boolean }[]} sections
   */
  function orderByLinks(sections) {
    if (!links.list.length) return false;
    const has = (/** @type {any} */ r, /** @type {any} */ h) => links.list.some((p) => p.register === r.key && p.entry.id === h.id && p.entry.kind === h.kind);
    if (links.kind === "same") {
      for (const s of sections) {
        s.above = s.hits.some((h) => has(s.r, h));
        s.hits = s.hits.filter((h) => !has(s.r, h));
      }
      return false;
    }
    // What was linked last says nothing about this name, so the hits of the search stand first and in their own order.
    const best = links.kind === "similar" ? links.list[0] : null;
    const found = best && sections.find((s) => s.r.key === best.register);
    const at = found ? found.hits.findIndex((h) => h.id === best.entry.id && h.kind === best.entry.kind) : -1;
    if (found && at > 0) found.hits.unshift(...found.hits.splice(at, 1));
    drawLinks(links.list.filter((p) => !sections.some((s) => s.r.key === p.register && s.hits.some((h) => h.id === p.entry.id && h.kind === p.entry.kind))));
    if (sections.some((s) => s.hits.length)) registerLists.after(linkedList);
    return at >= 0;
  }
  /** What earlier links propose for the marked text, and how it matched. @type {{ kind: string, list: import("./linkhistory.js").Proposal[] }} */
  let links = { kind: "", list: [] };
  /** The marked text as the dialog opens with it. */
  const opening = query.value;
  /** What the status line says about the first proposal, "" without one. */
  let proposed = "";
  /** An entry as the lists show it: what tells it apart, after its kind where the register holds several. @param {any} r @param {any} h @param {string[]} [more] */
  const itemOf = (r, h, more = []) => ({ id: r.choiceOf?.(h) ?? h.id, title: h.name, ...factsOf([...(r.metaOf?.(h) ?? [r.kinds ? kindLabel(r, h.kind) : "", h.dates, h.id]), ...more], h.dates), kind: h.kind, attribute: r.kinds?.attribute });
  /** Shows what earlier links propose for the marked text above the hits of the search. */
  async function propose() {
    const history = ctx.sources.links;
    if (!history || !registers.length) return;
    const of = await Promise.all(registers.map(async (r) => ({ key: r.key, entries: isFileRegister(r) ? await registerEntries(r).catch(() => []) : documentEntries(ctx.sources.docText(), /** @type {any} */ (r)) })));
    const found = history.proposals(of, ctx.sel);
    const [kind, list] = /** @type {[string, import("./linkhistory.js").Proposal[]]} */ (Object.entries(found).find(([, l]) => l.length) ?? ["", []]);
    if (!list.length) return;
    links = { kind, list };
    drawLinks(list);
    // The entries linked last say nothing about this name, so no key takes the first of them.
    if (kind === "recent") return;
    markFirst(linkedList.querySelector(".result"));
    proposed = t("linked.first", { name: list[0].entry.name, key: keyLabel(PROPOSAL_KEY, isMac()) });
  }
  /** Draws the entries of earlier links. @param {import("./linkhistory.js").Proposal[]} list */
  function drawLinks(list) {
    const { kind } = links;
    linkedList.hidden = !list.length;
    const results = el("ul", { className: "results", id: fieldId(f.name, "proposals") });
    const items = list.map((p) =>
      itemOf(registers.find((r) => r.key === p.register), p.entry, [
        p.written ? t("linked.written", { text: p.written }) : "",
        p.here ? t("linked.here", { count: p.here }) : "",
        p.elsewhere ? t("linked.elsewhere", { count: p.elsewhere, documents: p.documents.length > 1 ? t("linked.moreDocuments", { count: p.documents.length }) : p.documents[0] }) : "",
        // Where one spelling names several, the words beside the nearest link say which is meant.
        kind === "same" && list.length > 1 && p.nearest >= 0 ? (ctx.sources.links?.place(p.nearest) ?? "") : "",
      ]),
    );
    renderResults(results, box, items, pick);
    linkedList.replaceChildren(el("div", { className: "linked-head" }, [el("h3", { className: "results-heading", textContent: kind === "same" ? t("linked.same") : kind === "similar" ? t("linked.similar") : t("linked.recent") }), explanation(t("linked.topic"), t("linked.how"))]), results);
  }
  box.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Enter" || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (proposed && query.value === opening) /** @type {HTMLElement | null} */ (box.querySelector(".result:has(kbd)"))?.click();
  });
  let timer = 0;
  query.addEventListener("input", () => {
    clearTimeout(timer);
    // Hits of the query before must not be chosen for this one; the list keeps its height, so the dialog does not jump.
    registerLists.style.minHeight = `${registerLists.offsetHeight}px`;
    registerLists.replaceChildren();
    asked++;
    // The proposals belong to the marked text, so another query takes them out of the way of the arrow keys.
    if (query.value === opening) status.after(linkedList);
    else linkedList.remove();
    timer = window.setTimeout(searchRegisters, 150);
  });
  query.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Enter" || e.altKey) return;
    e.preventDefault();
    searchAuthorities();
  });
  searchButton.addEventListener("click", searchAuthorities);
  // All result lists are one list for the arrow keys.
  arrowNavigation(box, ".result", query);
  manual.addEventListener("input", ctx.changed);
  if (registers.length) propose().then(searchRegisters);
  // A register the person writes offers a new entry where the search finds none that fits.
  for (const r of registers) if (r.local && r.newEntry && ctx.sources.registerFiles) box.insertBefore(newEntryForm(r, f, ctx, { query, pick, done: searchRegisters, status }), manualLabel);

  return {
    names: [f.name],
    element: box,
    refs,
    read() {
      const r = refs();
      if (r === null) return { attrs: { [f.name]: "" }, error: [...registers, ...authorities].length ? t("reference.notIdFrom", { value: manual.value.trim(), sources: list([...registers, ...authorities].map((s) => s.label), "disjunction") }) : t("reference.notId", { value: manual.value.trim() }) };
      if (r.length > 1 && !f.several) return { attrs: { [f.name]: "" }, error: `${t("reference.one", { name: f.name })}.` };
      return { attrs: { [f.name]: r.join(" ") }, error: "" };
    },
    focus() {
      const field = queryRow.hidden ? manual : query;
      field.focus();
      // The marked text stands in the field, so typing replaces it.
      field.select();
    },
    requiredNote: () => (examples.length ? t("reference.requiredExample", { examples: list(examples, "disjunction") }) : t("reference.required")),
  };
}

/**
 * The form of a new entry of a register the person writes, behind a button
 * below the search: one field per field of the form the edition names, the
 * kind as a choice of the kinds of the register, the name taken from the
 * search. Adding opens the register file of the computer where it is not
 * open yet, adds the entry to the text the next save writes, and chooses it.
 * The entry is no edit of the document, so the undo of the document leaves it.
 * @param {Register} r @param {Field} f @param {Context} ctx
 * @param {{ query: HTMLInputElement, pick: (id: string, of?: { kind?: string, attribute?: string }) => void, done: () => Promise<void>, status: HTMLElement }} search
 */
function newEntryForm(r, f, ctx, { query, pick, done, status }) {
  const files = /** @type {RegisterFiles} */ (ctx.sources.registerFiles);
  const fields = r.newEntry ?? [];
  const nameField = r.fields?.name ?? "name";
  const open = el("button", { type: "button", className: "link", id: fieldId(f.name, "new"), textContent: t("register.newEntry", { label: r.label }) });
  /** @type {Record<string, HTMLInputElement | HTMLSelectElement>} */
  const inputs = {};
  const rows = fields.map((x) => {
    /** @type {HTMLInputElement | HTMLSelectElement} */
    let input;
    if (r.kinds && x.field === r.kinds.field) {
      input = el("select", { id: fieldId(f.name, `new-${x.field}`) }, [el("option", { value: "", textContent: t("value.choose") }), ...r.kinds.values.map((v) => el("option", { value: v.value, textContent: v.label }))]);
    } else input = el("input", { type: "text", id: fieldId(f.name, `new-${x.field}`), autocomplete: "off" });
    if (x.required === false) /** @type {HTMLInputElement} */ (input).placeholder = t("register.optional");
    inputs[x.field] = input;
    return el("label", { className: "field" }, [el("span", { className: "field-label", textContent: x.label }), input]);
  });
  // The identifier of an authority the register names can be searched for, on request.
  const searches = searchesOf(r, ctx.sources.authorities).filter((s) => inputs[s.field]);
  if (searches.length)
    rows.push(
      createAuthoritySearch({
        searches,
        fold: ctx.sources.fold,
        name: () => inputs[nameField]?.value.trim() ?? "",
        kind: () => (r.kinds ? inputs[r.kinds.field]?.value : ""),
        choose: (field, id) => (inputs[field].value = id),
        holder: (field, id) => knownEntries(r)?.find((e) => e[field] === id)?.name ?? "",
      }),
    );
  const message = el("p", { className: "field-message", id: fieldId(f.name, "new-message") });
  message.setAttribute("role", "status");
  const add = el("button", { type: "button", id: fieldId(f.name, "new-add"), textContent: t("register.add", { file: r.local }) });
  const cancel = el("button", { type: "button", textContent: t("common.cancel") });
  const form = el("div", { className: "new-entry", id: fieldId(f.name, "new-form") }, [...rows, message, el("div", { className: "toolbar" }, [add, cancel])]);
  form.setAttribute("role", "group");
  form.setAttribute("aria-label", t("register.newEntry", { label: r.label }));
  form.hidden = true;
  open.addEventListener("click", () => {
    form.hidden = false;
    open.hidden = true;
    message.textContent = "";
    // The name as searched, and the kind the mark has where it has one.
    if (inputs[nameField] && !inputs[nameField].value) inputs[nameField].value = query.value.trim();
    if (r.kinds && inputs[r.kinds.field] && !inputs[r.kinds.field].value) inputs[r.kinds.field].value = canonicalKind(r, ctx.current?.[r.kinds.attribute] ?? "");
    (fields.map((x) => inputs[x.field]).find((i) => !i.value) ?? inputs[fields[0].field])?.focus();
  });
  const close = () => {
    form.hidden = true;
    open.hidden = false;
    open.focus();
  };
  cancel.addEventListener("click", close);
  async function submit() {
    message.textContent = "";
    try {
      // Opened from this click where it is not open yet, since a file dialog needs one.
      const text = files.text(/** @type {string} */ (r.local)) ?? (await files.open(r));
      if (text === null) return;
      const values = Object.fromEntries(fields.map((x) => [x.field, inputs[x.field].value]));
      const { text: next, entry } = withEntry(r, text, values);
      files.write(/** @type {string} */ (r.local), next);
      for (const input of Object.values(inputs)) input.value = "";
      form.hidden = true;
      open.hidden = false;
      // The search runs again first, so it shows the new entry and its answer does not replace the confirmation.
      await done();
      setStatus(status, "", t("register.added", { id: entry.id, file: r.local }));
      pick(r.choiceOf?.(entry) ?? entry.id, { kind: entry.kind, attribute: r.kinds?.attribute });
    } catch (err) {
      message.textContent = err instanceof Error ? err.message : String(err);
    }
  }
  add.addEventListener("click", submit);
  // Enter adds the entry, where it would otherwise write the mark of the dialog.
  form.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  return el("div", { className: "new-entry-box" }, [open, form]);
}

/**
 * What a reference stands for, for the card: the register entry with its
 * dates, or the authority and its identifier, for each reference of the value.
 * In a register of several kinds the entry is the one of the kind the mark names.
 * @param {Field} f @param {string} value @param {Sources} sources @param {Record<string, string>} [attrs] the attributes of the mark
 */
export async function identify(f, value, sources, attrs = {}) {
  const refs = referencesOf(value, f.registers.map((key) => sources.registers[key]));
  // An identifier of a register may hold a space, so the whole value is looked up before its parts.
  const one = refs.length > 1 ? await naming({ ...f, authorities: {} }, value.trim(), sources, attrs) : null;
  if (one?.said && /\s/.test(one.id)) return one.said;
  const parts = [];
  for (const ref of refs) parts.push(await naming(f, ref, sources, attrs));
  // Where no part is known, the parts may be one name as well, so the value stands as written.
  return parts.some((p) => p.said) ? parts.map((p) => p.said || p.id).join("; ") : parts.map((p) => p.id).join(" ");
}

/** What one reference stands for, "" where no source knows it, and its identifier. @param {Field} f @param {string} ref @param {Sources} sources @param {Record<string, string>} attrs */
async function naming(f, ref, sources, attrs) {
  let lone = "";
  for (const key of f.registers) {
    const r = sources.registers[key];
    if (!r) continue;
    const id = idOfRef(r, ref);
    if (!id) continue;
    const entry = isFileRegister(r) ? await registerEntry(r, id, r.kinds ? attrs[r.kinds.attribute] ?? "" : undefined).catch(() => null) : (documentEntries(sources.docText(), /** @type {any} */ (r)).find((e) => e.id === id) ?? null);
    // Several registers of the document read the same form "#id", so the one that holds the entry answers.
    if (!entry) {
      lone ||= id;
      continue;
    }
    // A register may use the name itself as the identifier.
    const name = [entry.name, entry.dates].filter(Boolean).join(", ");
    return { said: entry.name === id ? name : t("reference.entry", { name, id }), id };
  }
  for (const key of Object.keys(f.authorities)) {
    const a = sources.authorities[key];
    const id = a?.idOf(ref);
    if (id) return { said: `${a.label} ${id}`, id };
  }
  return { said: "", id: lone || ref };
}

/**
 * Why a reference cannot be written as it stands, or "": each of its
 * pointers must be one the dialog writes, the reference form of an entry of
 * one of the registers or of an identifier of one of the lookups its rule
 * names. Values from outside the editor, such as proposals, pass here.
 * @param {Field} f @param {string} value @param {Pick<Sources, "registers" | "authorities" | "docText">} sources
 */
export function referenceProblem(f, value, sources) {
  const tokens = referencesOf(value, f.registers.map((key) => sources.registers[key]));
  if (tokens.length > 1 && !f.several) return t("reference.one", { name: f.name });
  for (const ref of tokens) {
    const known =
      f.registers.some((key) => {
        const r = sources.registers[key];
        if (!r) return false;
        const id = idOfRef(r, ref);
        return !!id && isIdOf(r, id, sources.docText) && refOf(r, id) === ref;
      }) ||
      Object.keys(f.authorities).some((key) => {
        const a = sources.authorities[key];
        const id = a?.idOf(ref) ?? "";
        return !!id && a.isId(id) && a.ref(id) === ref;
      });
    if (!known) {
      const named = [...f.registers.map((k) => sources.registers[k]?.label), ...Object.keys(f.authorities).map((k) => sources.authorities[k]?.label)].filter(Boolean);
      return named.length ? t("reference.unknownFrom", { ref, name: f.name, sources: list(named, "disjunction") }) : t("reference.unknown", { ref, name: f.name });
    }
  }
  return "";
}

/**
 * Why attribute values from outside the dialog cannot be written by an
 * action, or "": an attribute the action does not set, a value outside a
 * closed list, a value the schema refuses or a reference no register or
 * lookup of the rule stands behind. The same rules the editors hold to.
 * @param {import("./actions.js").LoadedAction} action
 * @param {Record<string, string>} attrs
 * @param {Pick<Sources, "registers" | "authorities" | "docText">} sources
 * @param {(name: string, value: string) => string} check the reason the schema refuses a value, or ""
 */
export function valuesProblem(action, attrs, sources, check) {
  for (const [name, value] of Object.entries(attrs)) {
    if (Object.hasOwn(action.fixed ?? {}, name)) {
      if (action.fixed?.[name] !== value) return t("value.mustBe", { name, value: action.fixed?.[name] ?? "" });
      continue;
    }
    const f = action.fields.find((x) => x.name === name);
    if (!f) return t("value.foreign", { name, action: action.label });
    if (typeof value !== "string") return t("proposals.notText", { name });
    if (!value.trim()) continue;
    if (f.closed) {
      const outside = (f.several ? value.trim().split(/\s+/) : [value.trim()]).find((v) => !f.values.some((x) => x.value === v));
      if (outside !== undefined) return notAllowed(f, outside);
    }
    const refused = check(name, value);
    if (refused) return refused.replace(/\.$/, "");
    if (f.kind === "reference") {
      const problem = referenceProblem(f, value, sources);
      if (problem) return problem;
    }
  }
  return "";
}
