// The proposed value of the word field (words.normalised.letters): what a table of
// letters makes of the reading of a word, such as a normalised spelling from
// the letters of a manuscript, and the words that were changed or written
// since the document was opened, which alone receive a proposal. Nothing here
// writes. Where the table does not know a sign, or the word holds an
// abbreviation or an element the edition leaves to a person, there is no
// proposal. Free of the DOM, so the unit tests run it as the page does.

import { decodeValue } from "./lib/escape.js";
import { replaceLetters } from "./lib/letters.js";
import { readAttribute, scan } from "./lib/xmlscan.js";
import { elementText, unitsAround } from "./words.js";

/**
 * @typedef {{ letters: Record<string, string>, except?: string[] }} Propose
 *   of the slot words.normalised: what a letter with its marks becomes, and
 *   the elements inside a word that leave its value to the person
 * @typedef {{ from: number, reading: string | null, value: string }} Changed
 *   a word changed since the document was opened: where it starts, its
 *   reading before, null for a new word, and the value it was left with
 */

/** More words than this in one change are a pasted or replaced passage, not the work on a word. */
const AT_ONCE = 40;

/**
 * The reading of a word written as a whole, as a proposal reads it, without
 * the punctuation inside the word, such as the hyphen at the end of a line,
 * or null where the value is a person's to give: the word holds an element
 * named by `except`, or an element of which only the first child counts, as
 * an abbreviation beside its expansion.
 * @param {string} source @param {import("./words.js").WordsConfig} config @param {string[]} [except]
 */
export function plainReading(source, config, except = []) {
  let text = source;
  let { tokens } = scan(text);
  if (tokens.length < 2 || tokens.some((tok, i) => i && tok.kind !== "end" && (except.includes(tok.name) || config.firstChild?.includes(tok.name)))) return null;
  if (config.punctuation && tokens.some((tok) => tok.name === config.punctuation)) {
    let kept = "";
    let at = 0;
    let depth = 0;
    for (const tok of tokens) {
      if (tok.name !== config.punctuation || tok.kind === "empty") continue;
      if (tok.kind === "start" && !depth++) kept += text.slice(at, tok.from);
      else if (tok.kind === "end" && !--depth) at = tok.to;
    }
    text = kept + text.slice(at);
    ({ tokens } = scan(text));
  }
  return elementText(text, tokens, 0, tokens.length - 1, config).reading;
}

/** The table a field proposes from: that of the normalised reading, where the field edits its attribute, else null. @param {{ field?: { attribute: string }, normalised?: { attribute: string, letters?: Record<string, string>, except?: string[] } } | undefined} words @returns {Propose | null} */
export const proposing = (words) => {
  const { attribute, letters, except } = words?.normalised ?? {};
  return letters && words?.field?.attribute === attribute ? { letters, except } : null;
};

/**
 * The value proposed for a word written as a whole, or "" for none.
 * @param {string} source @param {import("./words.js").WordsConfig} config @param {Propose} propose
 */
export const proposedValue = (source, config, propose) => replaceLetters(plainReading(source, config, propose.except) ?? "", propose.letters);

/**
 * Follows the words that are changed or written while a document is open.
 * @param {{ config: import("./words.js").WordsConfig, attribute: string, view: import("./words.js").WordView }} options
 */
export function createChangedWords({ config, attribute, view }) {
  /** @type {Changed[]} */
  let changed = [];

  /** The words a range touches, each with its reading and the value of the attribute. @param {import("./words.js").TextLike} doc @param {number} from @param {number} to */
  function wordsAt(doc, from, to) {
    return unitsAround(doc, Math.max(0, from - 1), Math.min(doc.length, to + 1), config, view)
      .filter((u) => u.word)
      .map((u) => {
        const source = doc.sliceString(u.from, u.to);
        const { tokens } = scan(source);
        const { attribute: found } = readAttribute(source, 0, attribute);
        return { from: u.from, to: u.to, reading: tokens.length > 1 ? elementText(source, tokens, 0, tokens.length - 1, config).reading : "", value: found ? decodeValue(source.slice(found.valueFrom, found.valueTo)) : "" };
      });
  }

  return {
    /** Forgets every word, since another document is open. */
    clear() {
      changed = [];
    },
    /**
     * Notes the words whose reading a change alters and the words it writes.
     * A change of the attribute alone notes nothing, so a value a person has
     * set stays without a proposal until the word itself changes again.
     * @param {any} changes a CodeMirror ChangeSet
     * @param {any} before @param {any} after the document before and after it
     */
    note(changes, before, after) {
      // Where the start of a word has moved to, or -1 where the change deleted it.
      const moved = (/** @type {number} */ from) => {
        const to = changes.mapPos(from, 1);
        return changes.mapPos(from + 1, -1) === to + 1 ? to : -1;
      };
      changed = changed.map((c) => ({ ...c, from: moved(c.from) })).filter((c) => c.from >= 0);
      /** @type {ReturnType<typeof wordsAt>} */
      const was = [];
      /** @type {(ReturnType<typeof wordsAt>[number] & { written: boolean })[]} */
      const is = [];
      let many = false;
      changes.iterChangedRanges((/** @type {number} */ fromA, /** @type {number} */ toA, /** @type {number} */ fromB, /** @type {number} */ toB) => {
        if (many || toA - fromA > 65536 || toB - fromB > 65536) return void (many = true);
        was.push(...wordsAt(like(before), fromA, toA));
        is.push(...wordsAt(like(after), fromB, toB).map((w) => ({ ...w, written: fromB <= w.from && w.from < toB })));
      });
      if (many || is.length > AT_ONCE) return;
      for (const word of is) {
        const known = changed.find((c) => c.from === word.from);
        /** @type {string | null} */
        let reading = null;
        if (word.written) {
          // A word that arrives with a value of its own, as one an undo brings back, keeps it unasked.
          if (word.value && word.value !== word.reading) continue;
        } else {
          const old = was.find((w) => moved(w.from) === word.from);
          if (!old || old.reading === word.reading) continue;
          // While the value stays as the editor left it, the reading before the first change counts, so an undo ends the proposal.
          reading = known && known.value === old.value ? known.reading : old.reading;
        }
        changed = [...changed.filter((c) => c !== known), { from: word.from, reading, value: word.value }];
      }
    },
    /**
     * Whether a word waits for a value: its reading was changed or it is new,
     * and nobody has given it a value since.
     * @param {number} from @param {string} reading @param {string} value
     */
    waits(from, reading, value) {
      const c = changed.find((x) => x.from === from);
      return !!c && c.value === value && c.reading !== reading;
    },
  };
}

/** A document of the editor as the word model reads it. @param {any} doc @returns {import("./words.js").TextLike} */
const like = (doc) => ({ length: doc.length, sliceString: (a, b) => doc.sliceString(a, b) });
