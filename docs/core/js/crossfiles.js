// What the document and its companions say about each other, kept over the
// edits that change nothing of it, so that a letter typed in a large
// document does not have the files read again.

import { companionText } from "./companions.js";
import { crossFileFindings, includesOf } from "./includes.js";
import { keepsReferences } from "./lib/xmlscan.js";
import { sameDoc } from "./ui.js";

/** @typedef {{ doc: any, files: readonly import("./companions.js").Companion[], opened?: boolean }} Texts */

/**
 * @param {{ outside?: Parameters<typeof crossFileFindings>[2], onRead?: (loaded: readonly import("./companions.js").Companion[]) => void }} options
 *   `outside` tells the pointers another check answers for, and `onRead` is
 *   told the companions whenever the files were read
 */
export function createCrossFiles({ outside, onRead = () => {} }) {
  /** @type {{ doc: any, loaded: any, result: readonly import("./companions.js").Companion[] | null }} */
  let complete = { doc: null, loaded: null, result: null };
  /** @type {{ doc: any, loaded: any, findings: ReturnType<typeof crossFileFindings> }} */
  let said = { doc: null, loaded: null, findings: [] };

  /**
   * The loaded companions once every companion the document names is loaded,
   * null before or without any. For the faults of the opened files (`opened`)
   * a missing one counts for nothing: what lacks its target because of it did
   * so on opening.
   * @param {Texts} texts
   */
  function companions({ doc, files: loaded, opened = false }) {
    if (!loaded.length) return null;
    if (opened) return loaded;
    if (complete.doc === doc && complete.loaded === loaded) return complete.result;
    const names = new Set(loaded.map((c) => c.name));
    const result = includesOf(doc.toString()).includes.every((i) => names.has(i.href)) ? loaded : null;
    complete = { doc, loaded, result };
    return result;
  }

  return {
    companions,
    /**
     * Leads what is known over an edit that changes no identifier, pointer or
     * include. After any other the files are read again when asked for.
     * @param {any} changes @param {any} before @param {any} doc
     */
    onChange(changes, before, doc) {
      if (!changes || (complete.doc !== before && said.doc !== before)) return;
      let kept = true;
      changes.iterChangedRanges((/** @type {number} */ fromA, /** @type {number} */ toA, /** @type {number} */ fromB, /** @type {number} */ toB) => (kept &&= keepsReferences(before, fromA, toA) && keepsReferences(doc, fromB, toB)));
      if (!kept) return;
      if (complete.doc === before) complete.doc = doc;
      if (said.doc === before) said.doc = doc;
    },
    /** The findings of crossFileFindings, once every companion is loaded. @param {Texts} texts */
    findings(texts) {
      const loaded = companions(texts);
      if (!loaded) return [];
      const { doc } = texts;
      if (said.loaded !== loaded || !sameDoc(said.doc, doc)) {
        said = { doc, loaded, findings: crossFileFindings(doc.toString(), loaded.map((c) => ({ name: c.name, text: companionText(c) })), outside) };
        onRead(loaded);
      }
      return said.findings;
    },
  };
}
