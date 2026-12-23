// What the links that already stand in the documents say about the next one:
// the entries a spelling was linked to before, the entries whose names or
// linked spellings are close to a new one, and the entries linked last. The
// links are read by the check worker (js/check-worker.js, "links"), once for
// each document of an opened folder and again for the open document after a
// pause in the work; between two readings the editor carries the edits over,
// so a link just made counts at once. Nothing here writes: the annotation
// dialog shows the proposals, and the person takes one over.

import { decodeValue } from "./lib/escape.js";
import { scan } from "./lib/xmlscan.js";
import { canonicalKind, elementsNamed, entryKey, fold, referenceKeys } from "./register.js";

/** How long the work rests before the open document is read again, in milliseconds. */
const PAUSE = 1500;
/** The longest changed part that is read at once; a longer one waits for the worker. */
const AT_ONCE = 65536;
/** How many proposals a list shows at most. */
const SHOWN = 5;
/** From which likeness on an entry is proposed for a new spelling (knowledge/journal.md, measurement of the proposals). */
const CLOSE = 0.6;

/** In an element with two readings, the child that says what is meant. */
const RESOLVED = ["expan", "reg", "corr"];

/**
 * The text of a part of a document: notes left out, of a `choice` the reading
 * that says what is meant (an expansion, a regularised or a corrected form)
 * and otherwise its last child. Line breaks of the file count as nothing
 * inside the element `word` and as a space elsewhere. A part that begins or
 * ends inside an element is read as far as it goes.
 * @param {string} source @param {string} [word] the element of a word, which stands apart from the next
 */
export function plainText(source, word = "") {
  const { tokens } = scan(source);
  let out = "";
  let at = 0;
  let hidden = 0;
  let inWord = 0;
  /** @type {{ name: string, hides: boolean, keep: number }[]} */
  const open = [];
  const take = (/** @type {number} */ to) => {
    if (!hidden) out += decodeValue(source.slice(at, to).replace(/\s*\n\s*/g, inWord ? "" : " "));
  };
  tokens.forEach((token, i) => {
    take(token.from);
    at = token.to;
    if (token.kind === "cdata" && !hidden) out += source.slice(token.from + 9, token.to - 3);
    if (token.kind === "start") {
      const parent = open.at(-1);
      const hides = token.name === "note" || (!!parent && parent.keep >= 0 && parent.keep !== i);
      open.push({ name: token.name, hides, keep: token.name === "choice" ? keptChild(tokens, i) : -1 });
      if (hides) hidden++;
      if (token.name === word) inWord++;
    } else if (token.kind === "end" && open.length) {
      const closed = /** @type {{ name: string, hides: boolean }} */ (open.pop());
      if (closed.hides) hidden--;
      if (closed.name === word) {
        inWord--;
        if (!hidden) out += " ";
      }
    }
  });
  take(source.length);
  return out.replace(/\s+/g, " ").trim();
}

/** The index of the child of the `choice` at token `i` that is read. @param {{ kind: string, name: string }[]} tokens @param {number} i */
export function keptChild(tokens, i) {
  let depth = 0;
  let last = -1;
  for (let k = i + 1; k < tokens.length && depth >= 0; k++) {
    if (tokens[k].kind === "end") depth--;
    else if (tokens[k].kind === "start") {
      if (depth++ === 0) {
        last = k;
        if (RESOLVED.includes(tokens[k].name)) break;
      }
    }
  }
  return last;
}

/** A text as spellings are compared: letters and digits alone, without case, marks, spaces and the older forms of s and r. @param {string} text */
export const spellingOf = (text) =>
  fold(text.normalize("NFKC"))
    .normalize("NFKD")
    .replace(/ꝛ/g, "r")
    .replace(/[^\p{L}\p{N}]/gu, "");

/** A spelling with the letters made equal that older texts and names write for one sound. @param {string} spelling */
const soundOf = (spelling) =>
  spelling
    .replace(/ph/g, "f")
    .replace(/ck|[cq]/g, "k")
    .replace(/[yj]/g, "i")
    .replace(/[vw]/g, "u")
    .replace(/(?<=.)h/g, "")
    .replace(/(.)\1/g, "$1");

/**
 * How close two spellings are, from 0 to 1: the share of letters that need no
 * change, after letters for the same sound are made equal.
 * @param {string} a @param {string} b both as `spellingOf` gives them
 */
export function likeness(a, b) {
  const x = soundOf(a);
  const y = soundOf(b);
  const longer = Math.max(x.length, y.length);
  if (!longer || Math.abs(x.length - y.length) > longer * (1 - CLOSE)) return 0;
  let row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(x[i - 1] !== y[j - 1]));
    row = next;
  }
  return 1 - row[y.length] / longer;
}

/**
 * @typedef {{ names: string[], attributes: string[] }} Question the elements that may be links, and the attributes that say so
 * @typedef {{ name: string, values: Record<string, string>, at: number, from: number, to: number, text: string }} LinkElement
 *   such an element: the attributes asked for, where its start tag begins, where its content begins and ends, and its text
 * @typedef {{ register: string, key: string, from: number, text: string, spelling: string }} Use one reference to an entry, its spelling "" where it holds no letter, which counts and proposes nothing
 * @typedef {{
 *   register: string, entry: import("./register.js").RegisterPerson, here: number, elsewhere: number,
 *   nearest: number, documents: string[], written: string,
 * }} Proposal an entry with the number of its links in the open document and
 *   in the others, the nearest one in the open document (-1 for none), the
 *   titles of the others, and the linked spelling it was found by, "" for its name
 */

/**
 * The elements of a document that may be links, for the worker and for a changed part.
 * @param {string} text @param {Question} question
 * @returns {LinkElement[]}
 */
export function linkElements(text, { names, attributes }) {
  return elementsNamed(text, new Set(names)).map(({ name, value, at, from, to }) => ({
    name,
    values: Object.fromEntries(attributes.flatMap((a) => (value(a) === null ? [] : [[a, /** @type {string} */ (value(a))]]))),
    at,
    from,
    to,
    text: plainText(text.slice(from, to)),
  }));
}

/**
 * @param {{
 *   registers: Record<string, import("./register.js").RegisterSource>,
 *   forms: (register: string) => import("./register.js").ReferenceForm[],
 *   doc: () => { length: number, sliceString: (from: number, to: number) => string },
 *   ask: (question: Question) => Promise<LinkElement[] | null>,
 *   ready?: () => void,
 * }} options `forms` gives where the actions point into a register, `ask` the
 *   links of the open document from the worker, null where there is no answer
 *   or the text has changed meanwhile, and `ready` hears of each new reading
 */
export function createLinkHistory({ registers, forms, doc, ask, ready = () => {} }) {
  /** The links of the open document. @type {Use[]} */
  let uses = [];
  /** The links of the other documents, by path. @type {Map<string, { title: string, uses: Use[] }>} */
  const others = new Map();
  /** The path of the open document among the others, which is not counted twice. */
  let own = "";
  /** The entries linked in this session, the last one first, as register and key. @type {string[]} */
  let last = [];
  let timer = 0;

  /** The registers the actions point into, with where. */
  const linked = () => Object.keys(registers).map((key) => ({ key, r: registers[key], forms: forms(key) })).filter((x) => x.forms.length);
  /** What the worker looks for, or null where no action links to a register. @returns {Question | null} */
  function question() {
    const all = linked();
    if (!all.length) return null;
    return {
      names: [...new Set(all.flatMap((x) => x.forms.map((f) => f.element)))],
      attributes: [...new Set(all.flatMap((x) => [...x.forms.flatMap((f) => [f.attribute, ...Object.keys(f.fixed)]), ...(x.r.kinds ? [x.r.kinds.attribute] : [])]))],
    };
  }

  /** @param {LinkElement[]} elements @param {number} [offset] @returns {Use[]} */
  function usesOf(elements, offset = 0) {
    const all = linked();
    return elements.flatMap((e) => {
      const spelling = spellingOf(e.text);
      return all.flatMap(({ key: register, r, forms: where }) => referenceKeys(r, where, e.name, (n) => e.values[n] ?? null).map((key) => ({ register, key, from: e.from + offset, text: e.text, spelling })));
    });
  }

  async function refresh() {
    clearTimeout(timer);
    const q = question();
    const found = q ? await ask(q) : [];
    if (!found) return;
    uses = usesOf(found);
    ready();
  }
  function later() {
    clearTimeout(timer);
    timer = /** @type {any} */ (setTimeout(refresh, PAUSE));
  }

  /** The uses of the other documents with the title of each. */
  const elsewhere = () => [...others].filter(([path]) => path !== own).flatMap(([, d]) => d.uses.map((u) => ({ ...u, title: d.title })));

  return {
    /** A document was opened; its links are read after what comes first. @param {Promise<any>} [first] */
    async opened(first) {
      clearTimeout(timer);
      uses = [];
      own = "";
      await first;
      await refresh();
    },
    /** The question for the links of a document, null where no action links to a register. */
    question,
    /** Takes the links of another document. @param {string} path @param {string} title @param {LinkElement[]} elements */
    other(path, title, elements) {
      others.set(path, { title, uses: usesOf(elements) });
    },
    /** The open document was saved, so its links are those of its file, which count on once another document is open. */
    saved() {
      const known = others.get(own);
      if (known) known.uses = uses.map((u) => ({ ...u }));
    },
    /** How many links lead to each entry of a register, by its key, in the open document and the others. @param {string} register @returns {Map<string, number>} */
    counts(register) {
      /** @type {Map<string, number>} */
      const out = new Map();
      for (const u of [...uses, ...elsewhere()]) if (u.register === register) out.set(u.key, (out.get(u.key) ?? 0) + 1);
      return out;
    },
    /** Another folder was opened, so the documents of the earlier one no longer count. */
    clearOthers: () => others.clear(),
    /** Sets which of the other documents is the open one. @param {string} path */
    setOwn: (path) => (own = path),
    /**
     * Carries an edit over: links move with the text, a link whose tag was
     * taken out is gone, and one written now counts at once.
     * @param {any} changes a CodeMirror ChangeSet
     */
    changed(changes) {
      const q = question();
      if (!q) return;
      let from = Infinity;
      let to = -1;
      /** @type {[number, number][]} */
      const cut = [];
      changes.iterChanges((/** @type {number} */ fromA, /** @type {number} */ toA, /** @type {number} */ fromB, /** @type {number} */ toB) => {
        cut.push([fromA, toA]);
        from = Math.min(from, fromB);
        to = Math.max(to, toB);
      });
      if (to < 0) return;
      uses = uses.filter((u) => !cut.some(([a, b]) => a < u.from && u.from <= b));
      for (const u of uses) u.from = changes.mapPos(u.from, 1);
      if (to - from <= AT_ONCE) {
        const part = doc().sliceString(from, to);
        if (part.includes("<")) {
          const made = usesOf(linkElements(part, q), from);
          const news = made.filter((m) => m.spelling && !uses.some((u) => u.from === m.from && u.key === m.key && u.register === m.register)).map((m) => `${m.register}\n${m.key}`);
          last = [...new Set([...news, ...last])].slice(0, SHOWN);
          uses = [...uses.filter((u) => u.from <= from || u.from > to), ...made];
        }
      }
      later();
    },
    /** The linked spellings of the entries of a register, by the key of the entry. @param {string} register @returns {Map<string, Map<string, string>>} each spelling as compared, with one as written */
    spellings(register) {
      /** @type {Map<string, Map<string, string>>} */
      const out = new Map();
      for (const u of [...uses, ...elsewhere()]) {
        if (u.register !== register || !u.spelling) continue;
        const of = out.get(u.key) ?? new Map();
        if (!of.has(u.spelling)) of.set(u.spelling, u.text);
        out.set(u.key, of);
      }
      return out;
    },
    /**
     * The entries to propose for a selection. `same` holds those linked to
     * its spelling before, the nearest use first and then the most frequent
     * in the other documents; only where it is empty, `similar` holds those
     * with a close name or linked spelling, and only where that is empty too,
     * `recent` the ones linked last.
     * @param {{ key: string, entries: import("./register.js").RegisterPerson[] }[]} sources the registers of the field with their entries
     * @param {{ from: number, to: number, text: string }} sel
     * @returns {{ same: Proposal[], similar: Proposal[], recent: Proposal[] }}
     */
    proposals(sources, sel) {
      const none = { same: [], similar: [], recent: [] };
      const spelling = spellingOf(plainText(sel.text));
      if (!spelling) return none;
      /** @type {Map<string, Proposal & { spellings: Map<string, string> }>} */
      const all = new Map();
      for (const { key, entries } of sources)
        for (const entry of entries) all.set(`${key}\n${entryKey(canonicalKind(registers[key], entry.kind), entry.id)}`, { register: key, entry, here: 0, elsewhere: 0, nearest: -1, documents: [], written: "", spellings: new Map() });
      const far = (/** @type {number} */ at) => (at < 0 ? Infinity : Math.abs(at - sel.from));
      // The link the selection stands in is the one being changed and proposes nothing.
      const here = uses.filter((u) => u.spelling && (u.from < sel.from || u.from > sel.to));
      const there = elsewhere().filter((u) => u.spelling);
      const count = (/** @type {(u: Use) => boolean} */ counts) => {
        for (const p of all.values()) Object.assign(p, { here: 0, elsewhere: 0, nearest: -1, documents: [] });
        for (const u of here) {
          const p = counts(u) && all.get(`${u.register}\n${u.key}`);
          if (!p) continue;
          p.here++;
          if (far(u.from) < far(p.nearest)) p.nearest = u.from;
        }
        for (const u of there) {
          const p = counts(u) && all.get(`${u.register}\n${u.key}`);
          if (!p) continue;
          p.elsewhere++;
          if (!p.documents.includes(u.title)) p.documents.push(u.title);
        }
      };
      const plain = (/** @type {(Proposal & { spellings?: any })[]} */ list) => list.slice(0, SHOWN).map(({ spellings: _, ...p }) => p);
      const near = (/** @type {Proposal} */ a, /** @type {Proposal} */ b) => (far(a.nearest) === far(b.nearest) ? b.elsewhere - a.elsewhere : far(a.nearest) - far(b.nearest));

      count((u) => u.spelling === spelling);
      const same = [...all.values()].filter((p) => p.here + p.elsewhere).sort(near);
      if (same.length) return { ...none, same: plain(same) };

      count(() => true);
      for (const u of [...here, ...there]) all.get(`${u.register}\n${u.key}`)?.spellings.set(u.spelling, u.text);
      const close = [...all.values()]
        .map((p) => {
          // A name of several words is compared as a whole and by each of its words; a number that tells namesakes apart says nothing about the spelling.
          const words = p.entry.name.split(/[\s,;()/]+/).filter((w) => w.length > 2);
          let value = Math.max(...[p.entry.name, ...words].map((w) => likeness(spelling, spellingOf(w).replace(/\d+$/, ""))));
          let written = "";
          for (const [s, text] of p.spellings) {
            const v = likeness(spelling, s);
            if (v > value) [value, written] = [v, text];
          }
          return { ...p, value, written };
        })
        .filter((p) => p.value >= CLOSE)
        .sort((a, b) => b.value - a.value || near(a, b));
      if (close.length) return { ...none, similar: plain(close).map(({ value: _, .../** @type {any} */ p }) => p) };

      const recent = [...last.map((k) => all.get(k)), ...[...all.values()].filter((p) => p.nearest >= 0).sort(near)];
      return { ...none, recent: plain(/** @type {any} */ ([...new Set(recent.filter(Boolean))])) };
    },
  };
}
