// Whether an edit keeps the document as valid as it was, asked before the edit
// is written: for an element the registry does not describe, and for a part
// that takes the place of a paragraph, where the schema rather than the
// registry says whether it may stand there. The document is validated before
// and after the edit in the validation worker, under its time limit, and the
// edit passes when it adds no finding. What the person reads about a refusal
// is built here, in one place, so that the texts can later move to labels.

import { scan } from "./lib/xmlscan.js";

/**
 * @typedef {import("./validate.js").Diagnostic} Diagnostic
 * @typedef {{ state: "ok" } | { state: "refused", added: Diagnostic[] } | { state: "unchecked", reason: string }} Verdict
 *   "refused" names the findings the edit adds; "unchecked" says why no answer came
 */

/** The findings of a validation as a count per line and message, which an edit that adds no line break leaves in place. @param {Diagnostic[]} list */
function counted(list) {
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const d of list) {
    const key = `${d.line}\u0000${d.message}`;
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

/**
 * The findings of `after` that `before` does not have.
 * @param {Diagnostic[]} before @param {Diagnostic[]} after
 */
export function addedFindings(before, after) {
  const left = counted(before);
  return after.filter((d) => {
    const key = `${d.line}\u0000${d.message}`;
    const n = left.get(key) ?? 0;
    if (n > 0) {
      left.set(key, n - 1);
      return false;
    }
    return true;
  });
}

/**
 * The names of the elements open at a position, outermost first, as the
 * scanner reads the text; an unreadable text gives what was read before it.
 * @param {string} text @param {number} pos
 */
export function openElementsAt(text, pos) {
  /** @type {string[]} */
  const stack = [];
  for (const t of scan(text).tokens) {
    if (t.from >= pos) break;
    if (t.kind === "start") stack.push(t.name);
    else if (t.kind === "end") {
      const i = stack.lastIndexOf(t.name);
      if (i >= 0) stack.length = i;
    }
  }
  return stack;
}

/**
 * Asks the validation worker whether an edit adds a finding.
 * @param {{
 *   validator: ReturnType<typeof import("./validate.js").createValidator>,
 *   schemaReady: ReturnType<typeof import("./validate.js").chooseSchema>,
 * }} options
 */
export function createPlacementCheck({ validator, schemaReady }) {
  /** The findings of the last text checked as the one before an edit, which the next edit usually starts from. */
  let last = { text: /** @type {string | null} */ (null), findings: /** @type {Diagnostic[]} */ ([]) };

  /** @param {string} text @returns {Promise<{ findings: Diagnostic[] } | { reason: string }>} */
  async function findings(text) {
    const schema = await schemaReady;
    const r = await validator.validate(text, schema.url);
    if (!r.ok) return { reason: r.cause === "timeout" ? TEXT.timeout(schema.label, r.limit) : TEXT.failed(schema.label, r.detail ?? "") };
    return { findings: /** @type {Diagnostic[]} */ (r.value) };
  }

  return {
    /**
     * @param {string} before the text as it stands @param {string} after the text the edit would leave
     * @returns {Promise<Verdict>}
     */
    async check(before, after) {
      try {
        const old = last.text === before ? { findings: last.findings } : await findings(before);
        if ("reason" in old) return { state: "unchecked", reason: old.reason };
        last = { text: before, findings: old.findings };
        const now = await findings(after);
        if ("reason" in now) return { state: "unchecked", reason: now.reason };
        const added = addedFindings(old.findings, now.findings);
        return added.length ? { state: "refused", added } : { state: "ok" };
      } catch (err) {
        return { state: "unchecked", reason: TEXT.failed("das Schema", err instanceof Error ? err.message : String(err)) };
      }
    },
  };
}

/** How many places a refusal names where an element may stand. */
const PLACES = 6;

/** The texts of this module in the words of the interface. */
export const TEXT = {
  /** @param {string} label @param {number} limit */
  timeout: (label, limit) => `Die Prüfung gegen ${label} hat nicht innerhalb von ${(limit / 1000).toLocaleString("de-AT")} s geantwortet.`,
  /** @param {string} label @param {string} detail */
  failed: (label, detail) => `Die Prüfung gegen ${label} ist fehlgeschlagen${detail ? `: ${detail}` : ""}.`,
  /**
   * Why an element was not written: TEI does not allow it where it would
   * stand, inside its parent, and where the schema lets it stand at all.
   * @param {string} element @param {string} parent @param {string[]} places
   */
  refused(element, parent, places) {
    const where = places.length ? ` Stehen kann <${element}> etwa in ${places.slice(0, PLACES).map((p) => `<${p}>`).join(", ")}${places.length > PLACES ? ` und ${places.length - PLACES} weiteren Elementen` : ""}.` : "";
    return `Nicht ausgezeichnet: TEI erlaubt <${element}> an dieser Stelle nicht, hier in <${parent}>.${where}`;
  },
  /** The finding of the schema itself, for the one who wants it. @param {Diagnostic} d */
  finding: (d) => `Das Schema meldet in Zeile ${d.line}: ${d.message}`,
  /** @param {string} reason */
  unchecked: (reason) => `${reason} Ob TEI das Element hier erlaubt, ist daher nicht geprüft. „Ohne Prüfung schreiben“ schreibt es trotzdem.`,
  writeUnchecked: "Ohne Prüfung schreiben",
};
