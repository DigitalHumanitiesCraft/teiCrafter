// The card of a marked passage in the text view: what the passage is, the
// values of the attributes its registry entry knows, which required one is
// missing, and the actions „Ändern“ and „Entfernen“. A mark inside another
// offers the way to the enclosing one. A mark no entry describes names its
// element and attributes and stays as it is. The card appears on hover and,
// with the focus, on Enter; Escape returns to the text.

import { attributesOf, missing } from "./actions.js";
import { $, placeAt } from "./ui.js";
import { list, t } from "./labels.js";

const DATE_NAMES = ["when", "from", "to", "notBefore", "notAfter"];

/**
 * A date in words from its attributes, or "".
 * @param {Record<string, string>} v
 */
function dateLine(v) {
  if (v.when) return v.when;
  if (v.from || v.to) return v.from && v.to ? t("date.fromTo", { from: v.from, to: v.to }) : v.from ? t("date.from", { from: v.from }) : t("date.to", { to: v.to });
  if (v.notBefore || v.notAfter) return v.notBefore && v.notAfter ? t("date.between", { from: v.notBefore, to: v.notAfter }) : v.notBefore ? t("date.notBefore", { from: v.notBefore }) : t("date.notAfter", { to: v.notAfter });
  return "";
}

/**
 * @typedef {{ label: string, value: string, missing: boolean }} Line
 * @typedef {{ title: string, lines: Line[], note: string, unlinked: boolean, changeable: boolean, removable: boolean }} Facts
 */

/**
 * What the card says about a marked passage, from the registry entry it belongs to.
 * @param {import("./textview.js").Mark} mark
 * @param {import("./actions.js").LoadedAction | undefined} entry
 * @param {{ fallbackTitle: string, identify: (field: import("./actions.js").Field, value: string, attrs: Record<string, string>) => Promise<string>, other?: boolean, pointedAt?: (id: string) => boolean, pair?: { title: string, lines: { label: string, value: string }[], ids: string[] } | null }} options
 *   `other` when the card changes and removes a mark of an element the
 *   registry does not describe, with the attributes the schema gives it;
 *   `pointedAt` whether the document points to an xml:id; `pair` what the
 *   card of either reading of a pair says, with the identifiers its removal
 *   takes away
 * @returns {Promise<Facts>}
 */
export async function describeMark(mark, entry, { fallbackTitle, identify, other = false, pointedAt = () => false, pair = null }) {
  if (pair) {
    const id = pair.ids.find(pointedAt);
    return { title: pair.title, lines: pair.lines.map((l) => ({ ...l, missing: false })), note: id ? t("card.pointedAt", { id }) : "", unlinked: false, changeable: true, removable: !id };
  }
  const values = attributesOf(`<${mark.name}${mark.attrs}>`);
  // Without its element an xml:id other places point to would leave them pointing nowhere.
  const held = !!values["xml:id"] && pointedAt(values["xml:id"]);
  const heldNote = held ? t("card.pointedAt", { id: values["xml:id"] }) : "";
  if (!entry) {
    return {
      title: fallbackTitle,
      lines: Object.entries(values).map(([n, v]) => ({ label: `@${n}`, value: v, missing: false })),
      note: [t(other ? "card.otherNote" : "card.noActionNote", { element: mark.name }), other && heldNote].filter(Boolean).join(" "),
      unlinked: false,
      changeable: other,
      removable: other && !held,
    };
  }
  const gaps = missing(entry, values).flat();
  /** @type {Line[]} */
  const lines = [];
  const dates = entry.fields.filter((f) => f.kind === "date" && DATE_NAMES.includes(f.name));
  for (const f of entry.fields) {
    if (dates.includes(f)) {
      if (f !== dates[0]) continue;
      const line = dateLine(values);
      const lacking = dates.some((d) => gaps.includes(d.name));
      if (line || lacking) lines.push({ label: t("card.date"), value: line || t("card.noDate"), missing: !line });
      continue;
    }
    const v = values[f.name]?.trim() ?? "";
    if (v) lines.push({ label: f.label, value: f.kind === "reference" ? await identify(f, v, values) : (f.values.find((x) => x.value === v)?.label ?? v), missing: false });
    else if (gaps.includes(f.name)) lines.push({ label: f.label, value: f.kind === "reference" ? t("card.notLinked") : t("card.fieldMissing", { field: f.label }), missing: true });
  }
  const known = new Set([...entry.fields.map((f) => f.name), ...Object.keys(entry.fixed ?? {})]);
  const extra = Object.keys(values).filter((n) => !known.has(n));
  return {
    title: entry.label || fallbackTitle,
    lines,
    note: [extra.length && t("card.moreAttributes", { count: extra.length, attributes: list(extra.map((n) => `@${n}`)) }), heldNote].filter(Boolean).join(" "),
    unlinked: lines.some((l) => l.missing),
    changeable: entry.fields.length > 0,
    removable: !held,
  };
}

/**
 * @typedef {import("./textview.js").Mark} Mark
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   markAt: (pos: number) => Mark | null,
 *   describe: (mark: Mark) => Promise<Facts>,
 *   outerOf: (mark: Mark) => Mark | null,
 *   titleOf: (mark: Mark) => string,
 *   onChange: (mark: Mark) => void,
 *   blocked?: () => boolean,
 *   unwrap?: (removal: { from: number, to: number, insert: string }[], mark: Mark) => { from: number, to: number, insert: string }[],
 * }} options `outerOf` gives the mark that encloses one, `titleOf` the name of a mark,
 * `blocked` whether something the card must not cover is open, `unwrap` what goes
 * with the two tags: their lines where the edition gives them lines of their
 * own, and the rest of a pair with either of its readings
 */
export function createMarkCard({ editor, markAt, describe, outerOf, titleOf, onChange, blocked = () => false, unwrap = (removal) => removal }) {
  const card = $("mark-card");
  /** @type {Mark | null} */
  let shown = null;
  /** The mark around the one shown, which the card offers to open. @type {Mark | null} */
  let outer = null;
  let hideTimer = 0;
  let generation = 0;

  /** @param {Mark} mark @param {boolean} withFocus @param {{ left: number, top: number, bottom: number } | null} [near] the line of the mark under the pointer, which the card leaves free; without it the card stands at the start of the mark */
  async function open(mark, withFocus, near = null) {
    clearTimeout(hideTimer);
    const asked = ++generation;
    const facts = await describe(mark);
    if (asked !== generation) return;
    // An open action menu keeps the card closed, so the card never covers its entries.
    if (blocked()) return;
    shown = mark;
    $("mark-card-title").textContent = facts.title;
    // One value stands alone, as the identity of a person does; several carry their labels.
    $("mark-card-detail").replaceChildren(
      ...facts.lines.map((l) => {
        const line = Object.assign(document.createElement("span"), { className: "mark-card-line" });
        if (facts.lines.length > 1) line.append(Object.assign(document.createElement("span"), { className: "mark-card-label", textContent: `${l.label}: ` }));
        line.append(l.value);
        line.toggleAttribute("data-unlinked", l.missing);
        return line;
      }),
    );
    $("mark-card-detail").hidden = !facts.lines.length;
    $("mark-card-detail").toggleAttribute("data-unlinked", facts.unlinked);
    $("mark-card-note").textContent = facts.note;
    $("mark-card-note").hidden = !facts.note;
    $("mark-card-change").hidden = !facts.changeable;
    $("mark-card-remove").hidden = !facts.removable;
    outer = outerOf(mark);
    $("mark-card-outer").hidden = !outer;
    $("mark-card-outer").textContent = outer ? t("card.outer", { title: titleOf(outer) }) : "";
    card.hidden = false;
    const at = near ?? editor.coordsAt(mark.openTo);
    if (!at) {
      card.hidden = true;
      return;
    }
    placeAt(card, at, 280, 8);
    if (withFocus) /** @type {HTMLElement} */ (card.querySelector("button:not([hidden])"))?.focus();
  }

  function close(refocus = false) {
    generation++;
    shown = null;
    card.hidden = true;
    if (refocus) editor.focus();
  }

  const content = editor.view.contentDOM;
  content.addEventListener("mouseover", (/** @type {MouseEvent} */ e) => {
    const el = /** @type {HTMLElement} */ (e.target).closest?.(".tv-mark");
    if (!el || card.contains(document.activeElement)) return;
    const mark = markAt(editor.view.posAtDOM(el, 0));
    if (!mark || mark.openFrom === shown?.openFrom) return;
    const line = [...el.getClientRects()].find((r) => r.top <= e.clientY && e.clientY <= r.bottom);
    open(mark, false, line ?? null);
  });
  const later = () => {
    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      if (!card.matches(":hover") && !card.contains(document.activeElement)) close();
    }, 350);
  };
  content.addEventListener("mouseout", (/** @type {MouseEvent} */ e) => {
    if (/** @type {HTMLElement} */ (e.target).closest?.(".tv-mark")) later();
  });
  card.addEventListener("mouseleave", later);
  card.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    }
  });
  card.addEventListener("focusout", (/** @type {FocusEvent} */ e) => {
    if (!card.contains(/** @type {Node | null} */ (e.relatedTarget))) later();
  });

  $("mark-card-outer").addEventListener("click", () => {
    if (outer) open(outer, true);
  });
  $("mark-card-change").addEventListener("click", () => {
    const mark = shown;
    close();
    if (mark) onChange(mark);
  });
  $("mark-card-remove").addEventListener("click", () => {
    const mark = shown;
    close(true);
    if (!mark) return;
    // The positions are those of the moment the card opened; a mark that is
    // no longer where it was is left alone rather than cut.
    const now = markAt(mark.openTo);
    if (!now || now.name !== mark.name || now.openFrom !== mark.openFrom || now.closeTo !== mark.closeTo) return;
    // Unwrapping removes both tags in one step, so one undo restores them.
    editor.dispatch({
      changes: unwrap([
        { from: mark.closeFrom, to: mark.closeTo, insert: "" },
        { from: mark.openFrom, to: mark.openTo, insert: "" },
      ], mark),
    });
  });

  return {
    /** Opens the card of a mark with the focus on its first action. @param {Mark} mark */
    openWithFocus: (mark) => open(mark, true),
    describe,
    close,
  };
}
