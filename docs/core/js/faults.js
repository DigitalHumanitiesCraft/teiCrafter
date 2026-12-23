// Which faults of the files were there when they opened. A fault is one
// missing target, one include or one declaration too many, known by a key.
// The key names neither the line, which an edit moves, nor the file it
// stands in, which a save under new names changes, nor the other targets
// of the same attribute, which may be repaired one by one.

import { t } from "./labels.js";

/** @param {string[]} parts @returns {string} */
export const faultKey = (...parts) => JSON.stringify(parts);

/** @typedef {{ doc: any, files: readonly { doc: any }[], opened?: boolean }} Texts the document and its companions as the editor holds them, `opened` where the faults they opened with are read */
/** @typedef {{ keys: string[], message: string }} Fault a finding with the key of each fault it names */

const sameTexts = (/** @type {Texts} */ a, /** @type {Texts} */ b) => a.doc === b.doc && a.files.length === b.files.length && a.files.every((f, i) => f.doc === b.files[i].doc);

/**
 * Remembers the faults of the opened files and tells them from later ones.
 * They are read from the opened texts, whatever was typed before a check
 * answered. Files that opened damaged cannot be read, so the first state
 * that can takes their place. Nobody can tell the origin of its faults, so
 * they count as known and say that their origin is not known.
 * @param {{ now: () => Texts, readable: (texts: Texts) => boolean | null, read: (texts: Texts) => Fault[] }} options
 *   `now` gives the texts in the editor, `readable` whether every one of
 *   some texts is well-formed, null while a check has not answered, and
 *   `read` the faults of readable texts
 */
export function createOpenedFaults({ now, readable, read }) {
  /** @type {Texts | null} */
  let opened = null;
  /** How often each fault was there, once it is read. @type {Map<string, number> | null} */
  let known = null;
  let damaged = false;
  return {
    opening() {
      opened = now();
      known = null;
      damaged = false;
    },
    /** Reads the faults of the opened files as soon as the answers of the checks allow it. */
    settle() {
      if (known || !opened) return;
      if (!damaged) {
        const answer = readable(opened);
        if (answer === null) return;
        damaged = !answer;
      }
      const texts = damaged ? now() : opened;
      if (damaged && readable(texts) !== true) return;
      known = new Map();
      for (const { keys } of read(texts)) for (const key of keys) known.set(key, (known.get(key) ?? 0) + 1);
      opened = null;
    },
    /**
     * Marks each finding as `inherited` where every fault it names was there,
     * and says so in its message; the new ones stand first.
     * @template {Fault} P @param {P[]} problems @returns {(P & { inherited: boolean })[]}
     */
    label(problems) {
      const left = new Map(known);
      // Nothing was typed yet, so whatever is found was there.
      const untouched = !known && !!opened && sameTexts(opened, now());
      return problems
        .map((problem) => {
          const fresh = untouched ? [] : problem.keys.filter((key) => {
            const count = left.get(key) ?? 0;
            if (count) left.set(key, count - 1);
            return !count;
          });
          const inherited = !fresh.length;
          const origin = !known && !untouched ? "references.unknownSince"
            : inherited ? (damaged ? "references.unknownSince" : "references.inherited")
            // What is new of an identifier declared too often is the file, not the identifier.
            : fresh.length < problem.keys.length && JSON.parse(fresh[0])[0] === "id" ? "references.addedFile"
            : fresh.length < problem.keys.length ? "references.addedPart" : "references.added";
          return { ...problem, inherited, message: `${problem.message} ${t(origin, { names: fresh.map((key) => JSON.parse(key).at(-1)).join(", ") })}` };
        })
        .sort((a, b) => Number(a.inherited) - Number(b.inherited));
    },
  };
}
