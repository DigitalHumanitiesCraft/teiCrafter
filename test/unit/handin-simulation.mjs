// Several persons who work in one document at the same time and hand in in
// random order (TC-COL-05). Each edits with the functions of the editor. What
// has to come out is worked out apart from the merge: the texts are read by
// a small reader of their own into words, links, comments and notes, and the
// expected result is put together from the identifiers and from the record
// of what each person did. A result that differs, and a stop that had to
// come and did not, is a failure; a stop nobody expected is counted.

import { deleteEdits, newEntryEdits, readApparatus, textEdit } from "../../docs/core/js/apparatus.js";
import { handIn } from "../../docs/core/js/handin.js";
import { StoreError } from "../../docs/core/js/store.js";
import { asTextLike, unitAround, windowedJoin, windowedRemove, windowedSplit } from "../../docs/core/js/words.js";
import { emptyWork, passSection, readWork, sectionAt, sectionSpans, takeSection, writeWork } from "../../docs/core/js/workfile.js";

/** @param {number} seed */
function randomFrom(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const below = (/** @type {number} */ n) => Math.floor(next() * n);
  return { next, below, pick: (/** @type {any[]} */ list) => list[below(list.length)] };
}

/** @param {string} text @param {{ from: number, to: number, insert: string }[]} changes in any order */
const apply = (text, changes) => [...changes].sort((a, b) => b.from - a.from || b.to - a.to).reduce((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to), text);

const attr = (/** @type {string} */ tag, /** @type {string} */ name) => new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag)?.slice(2).find((x) => x !== undefined) ?? "";

/**
 * The texts as words in order, the links and comments over them and the rest
 * of the markup. Shares no code with the core.
 * @param {any} files @param {any} c
 */
export function project(files, c) {
  const doc = files[c.document];
  /** @type {any[]} */
  const words = [];
  /** @type {any[]} */
  const links = [];
  /** @type {any[]} */
  const holders = [];
  const anchors = new Map();
  const rest = [];
  // What stays when a word goes and moves into a word when two are joined, such as a line break, wherever it stands.
  const kept = [];
  const stack = [];
  const ids = new Map();
  let depth = 0;
  let gap = true;
  for (const m of doc.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]*>|[^<]+/g)) {
    const x = m[0];
    if (x[0] !== "<") {
      if (depth) words[words.length - 1].letters += x.replace(/\s+/g, "");
      else {
        if (/\s/.test(x)) gap = true;
        const letters = x.replace(/\s+/g, "");
        if (letters) {
          rest.push(letters);
          gap = /\s$/.test(x);
        }
      }
      continue;
    }
    if (/^<[!?]/.test(x)) {
      rest.push(x);
      continue;
    }
    const name = /^<\/?([^\s/>]+)/.exec(x)?.[1];
    const id = x[1] === "/" ? "" : attr(x, "xml:id");
    if (id) ids.set(id, (ids.get(id) ?? 0) + 1);
    if (x[1] === "/") {
      const top = stack.pop();
      if (name === c.words.element && depth && --depth === 0) {
        const w = words[words.length - 1];
        w.raw = doc.slice(w.at, m.index).replace(/\s+/g, "");
        continue;
      }
      if (top?.link || name === c.apparatus.anchor) continue;
      (c.words.keep?.includes(name) ? kept : depth ? words[words.length - 1].inner : rest).push(x);
      continue;
    }
    const empty = x.endsWith("/>");
    if (name === c.apparatus.anchor && id.match(c.anchors)) {
      anchors.set(id, { open: depth ? words.length - 1 : words.length, close: words.length });
      if (!empty) stack.push({});
      continue;
    }
    // A word without an identifier cannot be followed, so nobody edits it here and it has to stay as it is.
    if (name === c.words.element && (depth || id)) {
      if (!depth) {
        words.push({ id, letters: "", raw: "", inner: [], readings: c.words.readings.map((/** @type {string} */ r) => attr(x, r)).join("|"), gap, at: m.index, from: m.index });
        for (const s of stack) s.words?.push(words.length - 1);
        gap = false;
      }
      if (empty) continue;
      depth++;
      stack.push({});
      continue;
    }
    const link = c.links.includes(name) && attr(x, "key");
    if (link) {
      const l = { key: link, name, words: [] };
      links.push(l);
      stack.push({ link: true, words: l.words });
      continue;
    }
    (c.words.keep?.includes(name) ? kept : depth ? words[words.length - 1].inner : rest).push(x);
    if (!empty) {
      const h = { words: [] };
      if (!depth) holders.push(h);
      stack.push(h);
    }
  }
  // Entries that share their passage or name none are told apart by nothing here, so nobody edits them and they have to stay as they are.
  const apps = [...files[c.app].matchAll(/<app\s([^>]*)>([\s\S]*?)<\/app>/g)];
  const starts = apps.map((m) => attr(` ${m[1]}`, "from"));
  const seen = new Map();
  for (const x of starts) seen.set(x, (seen.get(x) ?? 0) + 1);
  const own = apps.filter((m, i) => (starts[i] && seen.get(starts[i]) === 1 ? true : (rest.push(m[0]), false)));
  const entries = own.map((m) => {
    const [start, end] = [attr(` ${m[1]}`, "from").slice(1), attr(` ${m[1]}`, "to").slice(1)];
    const [a, b] = [anchors.get(start), anchors.get(end)];
    return { start, end, text: m[2].replace(/\s+/g, " "), covered: a && b ? words.slice(a.open, b.close).map((w) => w.id) : null };
  });
  const work = readWork(files[c.work], c.document).work ?? emptyWork("");
  const at = new Map(words.map((w, i) => [w.id, i]));
  const notes = work.notes.map((n) => ({ id: n.id, text: n.text, state: n.state, from: n.from, to: n.to, covered: at.has(n.from) && at.has(n.to) ? words.slice(at.get(n.from), at.get(n.to) + 1).map((w) => w.id) : null }));
  return { words, at, links: links.map((l) => ({ ...l, covered: l.words.map((/** @type {number} */ i) => words[i].id) })), holders: holders.map((h) => h.words.map((/** @type {number} */ i) => words[i].id)), entries, notes, rest, kept, ids, sections: work.sections, work };
}

/** What a person or the shared state did since a common state: which word a part was split from and which word one was joined to. @typedef {{ split: Map<string, string>, joined: string[][][] }} Record a joined word with the words it had been split from, and the one it went into */
const newRecord = () => /** @type {Record} */ ({ split: new Map(), joined: [] });

/**
 * What has to come out when M goes on top of L, both made from B: the stops
 * that have to come, or the content of the result.
 * @param {any} B @param {any} M @param {any} L @param {Record} doneM @param {Record} doneL @param {{ person: string, words: Map<string, string>, entries: Map<string, string>, records: Map<string, string>, spans: any }} how
 */
function expected(B, M, L, doneM, doneL, { person, words: chosen, entries: chosenEntries, records: chosenRecords, spans }) {
  /** @type {Set<string>} */
  const stops = new Set();
  const root = (/** @type {Record} */ done, /** @type {string} */ id) => {
    let at = id;
    while (!B.at.has(at) && done.split.has(at)) at = /** @type {string} */ (done.split.get(at));
    return at;
  };
  /** The word of the common state among a word and those it was split from. @param {Record} done @param {string[]} ids */
  const origin = (done, ids) => ids.find((id) => B.at.has(id)) ?? root(done, ids[ids.length - 1]);
  // Words joined by either side are looked at together.
  const parent = new Map();
  const find = (/** @type {string} */ id) => {
    let at = id;
    while (parent.has(at)) at = parent.get(at);
    return at;
  };
  for (const done of [doneM, doneL]) {
    for (const pair of done.joined) {
      const [gone, into] = pair.map((ids) => find(origin(done, ids)));
      if (gone === into) continue;
      const [first, second] = B.at.get(gone) < B.at.get(into) ? [gone, into] : [into, gone];
      parent.set(second, first);
    }
  }
  const groups = (/** @type {any} */ X, /** @type {Record} */ done) => {
    const out = new Map();
    for (const w of X.words) {
      const k = find(root(done, w.id));
      if (!out.has(k)) out.set(k, []);
      out.get(k).push(w);
    }
    return out;
  };
  const [gB, gM, gL] = [groups(B, newRecord()), groups(M, doneM), groups(L, doneL)];
  const value = (/** @type {any[]} */ g, ids = true) => JSON.stringify((g ?? []).map((w) => [ids && B.at.has(w.id) ? w.id : "", w.letters, w.readings]));
  /** @type {{ w: any, side: "B" | "M" | "L" | "ML", root: string }[]} */
  const out = [];
  const same = new Map();
  /** Words that may lie in or beside a passage, since a decision brought them back or one side joined and split them again. */
  const loose = new Set();
  const changedText = [];
  for (const [k, g] of gB) {
    const [m, l] = [gM.get(k) ?? [], gL.get(k) ?? []];
    let changedM = value(m) !== value(g);
    let changedL = value(l) !== value(g);
    // Of joined words that one side removed altogether each can be decided by itself.
    const picks = g.map((w) => chosen.get(w.id)).filter(Boolean);
    // A decision counts as long as the other side still differs, if only in a comment that began inside the word.
    const choice = g.some((w) => w.raw !== L.words.find((/** @type {any} */ x) => x.id === w.id)?.raw) || changedL ? (picks.find((x) => x === (m.length ? l.length ? x : "mine" : "latest")) ?? picks[0]) : undefined;
    // Where one side removed all of joined words and the other some, both removals hold.
    const part = (/** @type {any[]} */ x) => x.every((w) => g.some((b) => value([b]) === value([w])));
    if (!choice && changedM && changedL) {
      if (!m.length && part(l)) changedL = false;
      else if (!l.length && part(m)) changedM = false;
    }
    // One side joined and split so that every word the other changed is as before: both hold.
    const of = (/** @type {any[]} */ x, /** @type {string} */ id) => value(x.filter((w) => w.id === id));
    const news = !choice && changedM && changedL ? g.filter((w) => of(m, w.id) !== of(g, w.id)) : [];
    if (news.length && m.length === g.length && news.every((w) => of(l, w.id) === of(g, w.id))) {
      changedText.push(k);
      for (const w of l) out.push({ w: news.some((x) => x.id === w.id) ? m.find((x) => x.id === w.id) : w, side: "L", root: k });
      loose.add(k);
      continue;
    }
    // Both only took something away from joined words, each from another one or both the same.
    const less = (/** @type {any[]} */ x) => x.every((w) => g.some((b) => b.id === w.id && w.letters.length <= b.letters.length));
    if (!choice && g.length > 1 && changedM && changedL && value(m) !== value(l) && less(m) && less(l) && g.every((w) => [of(m, w.id), of(l, w.id)].includes(of(g, w.id)) || of(m, w.id) === of(l, w.id))) {
      changedText.push(k);
      for (const w of g) {
        const [x, y] = [m, l].map((list) => list.find((/** @type {any} */ v) => v.id === w.id));
        const take = of(m, w.id) === of(g, w.id) ? y : x;
        if (take) out.push({ w: take, side: take === y ? "L" : "M", root: k });
      }
      loose.add(k);
      continue;
    }
    if (choice || (changedM && changedL && value(m) !== value(l))) {
      if (!choice) stops.add("word");
      else if (choice === "mine") changedL = false;
      else changedM = false;
    }
    if (changedM && value(m) !== value(l)) changedText.push(k);
    const side = changedM && changedL ? "ML" : changedM ? "M" : changedL ? "L" : "B";
    let from = side === "M" || (side === "B" && choice === "mine") ? m : l;
    // A person who joined words and removed them all removed each of them, and a decision for one word brings back that one.
    if (choice && g.length > 1 && !(choice === "mine" ? l : m).length) {
      from = from.filter((w) => chosen.get(w.id) === choice || !B.at.has(w.id));
      if (choice === "latest" && from.length !== l.length) changedText.push(k);
    }
    const both = [doneM, doneL].some((d) => d.joined.some((pair) => pair.some((ids) => find(origin(d, ids)) === k)) && [...d.split.keys()].some((id) => find(root(d, id)) === k));
    if (both || (choice && !(choice === "mine" ? l : m).length)) loose.add(k);
    if (side === "ML") m.forEach((w, i) => same.set(w.id, l[i]?.id));
    for (const w of from) out.push({ w, side, root: k });
  }
  // A word the common state does not hold came back by a decision of others after it had been removed.
  L.words.forEach((/** @type {any} */ w, /** @type {number} */ i) => {
    const r = root(doneL, w.id);
    if (B.at.has(r) || out.some((o) => o.side !== "M" && o.w.id === w.id)) return;
    let at = out.length ? 0 : -1;
    for (let k = i - 1; k >= 0; k--) {
      const there = out.findLastIndex((o) => (o.side !== "M" && o.w.id === L.words[k].id) || o.root === find(root(doneL, L.words[k].id)));
      if (there >= 0) {
        at = there + 1;
        break;
      }
    }
    out.splice(Math.max(at, 0), 0, { w, side: "L", root: r });
  });
  const filled = (/** @type {number[]} */ list) => (list.length ? Array.from({ length: list[list.length - 1] - list[0] + 1 }, (_, k) => list[0] + k) : list);
  const members = (/** @type {any} */ cover, /** @type {"M" | "L"} */ side, /** @type {any} */ base = null, /** @type {any} */ other = null) => {
    const own = new Set(cover);
    const done = side === "M" ? doneM : doneL;
    const roots = new Set(cover.map((/** @type {string} */ id) => find(root(done, id))));
    const theirs = new Set(other ?? []);
    const before = new Set(base ?? []);
    // What stands between two covered words is covered as well, also a word a decision brought back.
    return filled(out.flatMap((o, i) => {
      const here = o.side === "ML" ? own.has(o.w.id) || [...same].some(([a, b]) => b === o.w.id && own.has(a)) : o.side === side ? own.has(o.w.id) : o.side === "B" ? (base ? before.has(o.w.id) : own.has(o.w.id)) : other ? theirs.has(o.w.id) : roots.has(o.root);
      return here ? [i] : [];
    }));
  };
  /** Whether the other side removed a word a new thing covers. @param {string[]} cover @param {"M" | "L"} side */
  const lost = (cover, side) => {
    const [done, other, otherDone] = side === "M" ? [doneM, gL, doneL] : [doneL, gM, doneM];
    const kept = side === "M" ? "mine" : "latest";
    return cover.some((id) => {
      const r = root(done, id);
      if (chosen.get(find(r)) === kept || !B.at.has(r)) return false;
      const there = other.get(find(r)) ?? [];
      const into = otherDone.joined.find(([gone]) => origin(otherDone, gone) === r);
      if (into && !(side === "M" ? L : M).at.has(r)) return !cover.some((c) => find(root(done, c)) === find(r) && c !== id && there.some((/** @type {any} */ w) => w.id === root(done, c)));
      return !there.length;
    });
  };

  // Links, by their key.
  const byKey = (/** @type {any[]} */ list, /** @type {string} */ key) => new Map(list.map((x) => [x[key], x]));
  const [lB, lM, lL] = [B, M, L].map((x) => byKey(x.links, "key"));
  const links = [];
  const range = (/** @type {number[]} */ r) => [r[0], r[r.length - 1]];
  const fresh = [];
  for (const [key, l] of new Map([...lL, ...lM])) {
    const [b, m, t] = [lB.get(key), lM.get(key), lL.get(key)];
    if (b && (!m || !t)) continue;
    const cover = b ? members(m.covered, "M", b.covered, t.covered) : members(l.covered, m ? "M" : "L");
    if (!b && lost(l.covered, m ? "M" : "L")) stops.add("removedUnder");
    if (b && b.covered.length && !cover.length && m.covered.length && t.covered.length) stops.add("emptied");
    if (!b) fresh.push({ name: l.name, mine: !!m, cover: new Set(l.covered.map((/** @type {string} */ id) => B.at.get(find(root(m ? doneM : doneL, id))))) });
    links.push({ key, name: l.name, cover });
  }
  for (const a of fresh.filter((x) => x.mine)) {
    for (const b of fresh.filter((x) => !x.mine)) {
      const [x, y] = [range([...a.cover].sort((p, q) => p - q)), range([...b.cover].sort((p, q) => p - q))];
      if (x[0] > y[1] || y[0] > x[1]) continue;
      const crossed = (x[0] < y[0] && x[1] < y[1]) || (y[0] < x[0] && y[1] < x[1]);
      if (crossed || a.name === b.name) stops.add("mark");
    }
  }
  B.holders.forEach((/** @type {string[]} */ h, /** @type {number} */ i) => {
    if (h.length && M.holders[i]?.length && L.holders[i]?.length && !members(M.holders[i], "M", h, L.holders[i]).length) stops.add("emptied");
  });

  // Comments, by their first anchor. An own new one may have to move to another identifier.
  const [eB, eM, eL] = [B, M, L].map((x) => byKey(x.entries, "start"));
  const comments = [];
  for (const e of L.entries) if (!eB.has(e.start)) {
    if (e.covered && lost(e.covered, "L")) stops.add("removedUnder");
    comments.push({ start: e.start, text: e.text, cover: e.covered && members(e.covered, "L"), mine: false });
  }
  for (const e of M.entries) if (!eB.has(e.start)) {
    if (e.covered && lost(e.covered, "M")) stops.add("removedUnder");
    comments.push({ start: e.start, text: e.text, cover: e.covered && members(e.covered, "M"), mine: true });
  }
  for (const [start, b] of eB) {
    const [m, l] = [eM.get(start), eL.get(start)];
    let take = m?.text === b.text ? l : m;
    if (m?.text !== b.text && l?.text !== b.text && m?.text !== l?.text) {
      const choice = chosenEntries.get(start);
      if (!choice) stops.add("entry");
      take = choice === "mine" ? m : l;
    }
    if (!take) continue;
    const cover = b.covered && m?.covered && l?.covered ? members(m.covered, "M", b.covered, l.covered) : null;
    if (b.covered?.length && m?.covered?.length && l?.covered?.length && !cover?.length) stops.add("emptied");
    comments.push({ start, text: take.text, cover, mine: false });
  }

  // Notes and sections.
  const [nB, nM, nL] = [B, M, L].map((x) => byKey(x.notes, "id"));
  const notes = [];
  for (const [id] of new Map([...nL, ...nM])) {
    const [b, m, l] = [nB.get(id), nM.get(id), nL.get(id)];
    const field = (/** @type {string} */ k) => {
      if (m[k] === b[k] || m[k] === l[k]) return l[k];
      if (l[k] === b[k]) return m[k];
      const choice = chosenRecords.get(`${id} ${k}`);
      if (!choice) stops.add("record");
      return choice === "mine" ? m[k] : l[k];
    };
    const x = b ? { text: field("text"), state: field("state") } : (m ?? l);
    if (!b && (m ?? l).covered && lost((m ?? l).covered, m ? "M" : "L")) stops.add("removedUnder");
    const own = b?.covered ? null : (m ?? l).covered;
    // A note moved off a word that a decision then brought back stays where it is, and a state brought back can hold it over more words.
    const moved = b?.covered && l.covered && (l.from !== b.from || l.to !== b.to) ? l.covered.map((/** @type {string} */ w) => root(doneL, w)) : null;
    const roots = new Set((moved ?? b?.covered ?? []).map((/** @type {string} */ w) => (B.at.has(w) ? find(w) : w)));
    const cover = own ? members(own, m ? "M" : "L") : b?.covered ? filled(out.flatMap((o, i) => (roots.has(o.root) ? [i] : []))) : null;
    notes.push({ id, text: x.text, state: x.state, cover: cover?.length ? cover : null });
  }
  const sections = L.sections.map((/** @type {any} */ l) => {
    const b = B.sections.find((/** @type {any} */ s) => s.id === l.id);
    const m = M.sections.find((/** @type {any} */ s) => s.id === l.id);
    if ((m.person ?? "") === (b.person ?? "")) return l.person ?? "";
    // Of two who took it the first to hand in has it.
    return (l.person ?? "") !== (b.person ?? "") ? (l.person ?? "") : (m.person ?? "");
  });
  const foreign = (/** @type {number} */ i) => {
    const s = sectionAt(spans, B.words[i].at);
    const now = s ? sections[L.sections.findIndex((/** @type {any} */ x) => x.id === s.id)] : "";
    return !!now && now !== person;
  };
  const told = changedText.some((k) => foreign(B.at.get(k))) || M.links.some((/** @type {any} */ l) => !lB.has(l.key) && l.covered.length && foreign(B.at.get(find(root(doneM, l.covered[0]))))) || [...lB].some(([key, l]) => !lM.has(key) && lL.has(key) && l.covered.length && foreign(B.at.get(l.covered[0])));
  return { told, stops, loose, words: out, links, comments, notes, sections };
}

/** Compares a result with what was expected; "" where they agree. @param {any} E @param {any} R @param {any} B @param {Record<string, string>} renamed @param {any} c @param {any} files */
function compare(E, R, B, renamed, c, files) {
  if (E.words.length !== R.words.length) return `words ${R.words.length} instead of ${E.words.length}`;
  for (let i = 0; i < E.words.length; i++) {
    const [e, r] = [E.words[i], R.words[i]];
    const id = e.side === "M" ? (renamed[e.w.id] ?? e.w.id) : e.w.id;
    if (id !== r.id || e.w.letters !== r.letters || e.w.readings !== r.readings) return `word ${JSON.stringify(r)} instead of ${JSON.stringify(e)}`;
  }
  // The markup inside a word comes along with its letters.
  for (const [i, e] of E.words.entries()) if (JSON.stringify(e.w.inner) !== JSON.stringify(R.words[i].inner)) return `markup inside ${R.words[i].id}: ${firstDifference(R.words[i].inner, e.w.inner)}`;
  // A space between two words that were neighbours before stays.
  for (let i = 1; i < R.words.length; i++) {
    const [a, b] = [B.at.get(R.words[i - 1].id), B.at.get(R.words[i].id)];
    if (a !== undefined && b === a + 1 && E.words[i].side === "B" && E.words[i - 1].side === "B" && B.words[b].gap !== R.words[i].gap) return `space before ${R.words[i].id}`;
    if (!R.words[i].gap && (a === undefined || b === undefined || b !== a + 1)) if (!(b !== undefined && !B.words[b].gap)) return `no space before ${R.words[i].id}`;
  }
  for (const [id, n] of R.ids) if (n > 1 && n > (B.ids.get(id) ?? 0)) return `identifier ${id} twice`;
  if (JSON.stringify(R.kept) !== JSON.stringify(B.kept)) return `what words keep differs: ${firstDifference(R.kept, B.kept)}`;
  if (JSON.stringify(R.rest) !== JSON.stringify(B.rest)) return `other markup differs: ${firstDifference(R.rest, B.rest)}`;
  const free = new Set(E.words.flatMap((/** @type {any} */ o, /** @type {number} */ i) => (E.loose.has(o.root) ? [R.words[i].id] : [])));
  const covered = (/** @type {number[] | null} */ cover) => JSON.stringify(cover && cover.map((i) => R.words[i].id).filter((id) => !free.has(id)));
  const covers = (/** @type {string[] | null | undefined} */ ids) => JSON.stringify(ids && ids.filter((id) => !free.has(id)));
  const links = new Map(R.links.map((/** @type {any} */ l) => [l.key, l]));
  if (links.size !== E.links.length) return "number of links";
  for (const l of E.links) if (covers(links.get(l.key)?.covered) !== covered(l.cover)) return `link ${l.key}: ${JSON.stringify(links.get(l.key)?.covered)} instead of ${covered(l.cover)}`;
  if (R.entries.length !== E.comments.length) return `comments ${R.entries.length} instead of ${E.comments.length}`;
  for (const e of E.comments) {
    const start = e.mine ? (renamed[e.start] ?? e.start) : e.start;
    const r = R.entries.find((/** @type {any} */ x) => x.start === start);
    if (!r || r.text !== e.text || covers(r.covered) !== covered(e.cover)) return `comment ${start}: ${JSON.stringify(r)} instead of ${JSON.stringify(e.text)} ${covered(e.cover)}`;
  }
  if (R.notes.length !== E.notes.length) return "number of notes";
  for (const n of E.notes) {
    const r = R.notes.find((/** @type {any} */ x) => x.id === n.id);
    if (!r || r.text !== n.text || r.state !== n.state || (n.cover && covers(r.covered) !== covered(n.cover))) return `note ${n.id}: ${JSON.stringify(r)} instead of ${covered(n.cover)}`;
  }
  if (JSON.stringify(R.sections.map((/** @type {any} */ s) => s.person ?? "")) !== JSON.stringify(E.sections)) return "sections";
  return c.wellFormed && !(c.wellFormed(files[c.document]) && c.wellFormed(files[c.app])) ? "not well-formed" : "";
}
const firstDifference = (/** @type {string[]} */ a, /** @type {string[]} */ b) => {
  const i = a.findIndex((x, k) => x !== b[k]);
  return `${a.slice(i, i + 3).join(" ")} / ${b.slice(i, i + 3).join(" ")}`;
};

/** A store in memory. `overtake` lets a write pass although somebody handed in just before, as a server may that looks at each file alone. @param {any} files */
export function memoryStore(files) {
  let n = 0;
  /** @type {Map<string, { files: any, done: Record, parent: string, message: string }>} */
  const states = new Map([["c0", { files, done: newRecord(), parent: "", message: "" }]]);
  let head = "c0";
  const store = {
    states,
    head: () => head,
    /** Sets the newest state, as another program may. @param {string} commit */
    jump: (commit) => void (head = commit),
    before: async () => {},
    overtake: () => false,
    done: newRecord(),
    read: async (/** @type {string[]} */ paths, /** @type {string} */ commit = head) => {
      const state = states.get(commit);
      if (!state) throw new StoreError("missing", commit);
      return { commit, files: Object.fromEntries(paths.map((p) => [p, state.files[p] ?? null])) };
    },
    async history(/** @type {string} */ from, /** @type {string} */ to) {
      const out = [];
      for (let at = to; at !== from; ) {
        const s = states.get(at);
        if (!s) throw new StoreError("missing", from);
        out.unshift({ commit: at, parent: s.parent, message: s.message });
        at = s.parent;
      }
      return out;
    },
    async back(/** @type {string} */ commit, /** @type {(entry: any) => boolean} */ enough) {
      const out = [];
      for (let at = commit; at; at = out[0].parent) {
        const s = states.get(at);
        if (!s) throw new StoreError("missing", at);
        out.unshift({ commit: at, parent: s.parent, message: s.message });
        if (enough(out[0])) break;
      }
      return out;
    },
    async write(/** @type {any} */ { expected: want, files: changed, message, watch }) {
      await store.before();
      const parent = head;
      if (parent !== want) {
        const [now, then] = [states.get(parent)?.files, states.get(want)?.files];
        if (!store.overtake()) throw new StoreError("changed");
        head = `c${++n}`;
        states.set(head, { files: { ...now, ...changed }, done: newRecord(), parent, message });
        return watch.some((/** @type {string} */ p) => now[p] !== then[p]) ? { commit: head, overtaken: { commit: parent, files: now } } : { commit: head };
      }
      head = `c${++n}`;
      states.set(head, { files: { ...states.get(parent)?.files, ...changed }, done: newRecord(), parent, message });
      return { commit: head };
    },
  };
  return store;
}

/**
 * Runs a simulation.
 * @param {{
 *   files: Record<string, string>, document: string, app: string, work: string, words: any, view: any, apparatus: any, links: string[], anchors: RegExp,
 *   persons: string[], rounds: number, seed: number, near?: number, edits?: number, pageBreak?: string, reserved?: (highest: number) => any, body?: (text: string) => { from: number, to: number },
 *   wellFormed?: ((text: string) => boolean) | null, until?: number, races?: number, look?: (what: { base: any, mine: any, latest: any, result: any }) => void,
 * }} c `near` keeps the edits of all persons within so many words, so they meet
 */
export async function simulate(c) {
  const { below, pick, next } = randomFrom(c.seed);
  const store = memoryStore(c.files);
  /** @type {Record<string, number>} */
  const counts = {};
  const count = (/** @type {string} */ k, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
  /** @type {string[]} */
  const failures = [];
  /** @type {any[]} */
  const needless = [];
  const persons = c.persons.map((name) => ({ name, base: { commit: "c0", files: { ...c.files } }, files: { ...c.files }, done: newRecord(), made: 0, ids: 0, keys: 0 }));
  /** @type {string[]} */
  let area = [];
  const slots = { words: c.words, apparatus: c.apparatus, pageBreak: c.pageBreak, lineBreak: c.view.lineBreak};

  /** The highest numbers a person has met, since an identifier is never given again. @param {{ ids: number, keys: number }} p @param {string} text */
  function see(p, text) {
    for (const m of text.matchAll(/"#?start_(\d+)"|xml:id="w(\d+)"/g)) {
      if (m[1]) p.keys = Math.max(p.keys, Number(m[1]));
      else p.ids = Math.max(p.ids, Number(m[2]));
    }
  }
  const met = { ids: 0, keys: 0 };
  const idsOf = (/** @type {string} */ text) => new Set([...text.matchAll(/xml:id="([^"]+)"/g)].map((m) => m[1]));
  /** The parts still there, each with the word of the common state it came from. @param {Record} done @param {Set<string>} there @param {Record<string, string>} renamed */
  const splitsOf = (done, there, renamed) =>
    new Map([...done.split.keys()].filter((id) => there.has(id)).map((id) => {
      let at = id;
      while (done.split.has(at)) at = /** @type {string} */ (done.split.get(at));
      return /** @type {[string, string]} */ ([renamed[id] ?? id, at]);
      // A part a decision took back is the word itself again.
    }).filter(([id, at]) => id !== at));
  /** Every identifier the shared text ever held, with the hand-in that brought it. @type {Map<string, string>} */
  const given = new Map([...idsOf(c.files[c.document])].map((id) => [id, ""]));
  let spent = false;

  /** One random edit of a person with the functions of the editor. @param {typeof persons[number]} p */
  function edit(p) {
    const doc = p.files[c.document];
    const app = p.files[c.app];
    const P = project(p.files, c);
    const here = P.words.filter((w) => area.includes(w.id) || p.done.split.has(w.id));
    if (!here.length) return;
    const w = pick(here);
    const i = P.at.get(w.id);
    const like = asTextLike(doc);
    see(p, doc + app);
    const unit = () => unitAround(like, doc.indexOf(">", w.at) + 1, c.words, c.view, { includeTags: true });
    const work = P.work;
    const section = sectionAt(sectionSpans(doc, work, c.pageBreak), w.at);
    const kinds = ["letters", "letters", "reading", "remove", "split", "split", "join", "link", "unlink", "comment", "comment", "rewrite", "delete", "note", "settle", "take", "pass"];
    const kind = pick(kinds);
    const change = (/** @type {any} */ outcome) => {
      if (!outcome || "refused" in outcome) return false;
      const next = apply(doc, outcome.changes);
      // An edit that reached a word without an identifier, which nobody can follow here, is left out.
      if (JSON.stringify(project({ ...p.files, [c.document]: next }, c).rest) !== JSON.stringify(P.rest)) return false;
      p.files[c.document] = next;
      return true;
    };
    const setWork = (/** @type {any} */ next) => {
      if (next) p.files[c.work] = writeWork(next);
      return !!next;
    };
    const last = Math.min(P.words.length - 1, i + below(3));
    let ok = false;
    if (kind === "letters") {
      const u = unit();
      const at = u && [...doc.slice(u.startTo, u.endFrom).matchAll(/<[^>]*>|[a-zA-ZÀ-ɏ]/g)].filter((m) => m[0][0] !== "<").map((m) => u.startTo + m.index);
      if (at?.length) {
        const from = pick(at);
        p.files[c.document] = apply(doc, [{ from, to: from + 1, insert: pick(["a", "e", "ů", "ſ"]) }]);
        ok = true;
      }
    } else if (kind === "reading") {
      const tag = doc.slice(w.at, doc.indexOf(">", w.at) + 1);
      const name = pick([...c.words.readings]);
      const now = new RegExp(`(\\s${name}\\s*=\\s*)("[^"]*"|'[^']*')`).exec(tag);
      if (now) {
        p.files[c.document] = doc.slice(0, w.at) + tag.replace(now[0], () => `${now[1]}"${pick(["alfa", "beta", "gamma"])}"`) + doc.slice(w.at + tag.length);
        ok = true;
      }
    } else if (kind === "remove") {
      const u = unit();
      const before = P.words.length;
      ok = !!u && change(windowedRemove(like, u.from, u.to, c.words, c.view));
      if (ok && project(p.files, c).words.length !== before - 1) failures.push("the removal of one word changed more");
    } else if (kind === "split") {
      const u = unit();
      const inner = u ? doc.slice(u.startTo, u.endFrom) : "";
      if (u && inner.length > 2 && !inner.includes("<") && !inner.includes("&")) {
        ok = change(windowedSplit(like, u.startTo + 1 + below(inner.length - 1), " ", c.words, c.view, { value: c.reserved?.(p.ids) ?? null, why: "" }));
        const after = ok && project(p.files, c);
        if (after) p.done.split.set(after.words[i + 1].id, w.id);
      }
    } else if (kind === "join") {
      const u = unit();
      ok = !!u && change(windowedJoin(like, u, false, c.words, c.view));
      const after = ok && project(p.files, c);
      if (after) {
        const [gone, into] = after.at.has(w.id) ? [P.words[i + 1].id, w.id] : [w.id, P.words[i + 1].id];
        // A part this person split off before counts as the word it came from.
        const chain = (/** @type {string} */ id) => (p.done.split.has(id) ? [id, ...chain(/** @type {string} */ (p.done.split.get(id)))] : [id]);
        const from = p.done.split.get(gone);
        p.done.joined.push([chain(gone), chain(into)]);
        if (from) {
          p.done.split.delete(gone);
          for (const [a, b] of p.done.split) if (b === gone) p.done.split.set(a, from);
        }
      }
    } else if (kind === "link") {
      const from = w.at;
      const u = unitAround(like, doc.indexOf(">", P.words[last].at) + 1, c.words, c.view, { includeTags: true });
      const name = pick(c.links);
      if (u) {
        const inner = doc.slice(from, u.to);
        // Only a passage whose markup is complete in itself can be wrapped, and no mark of the same kind lies in another.
        if (balanced(inner) && !c.links.some((l) => inner.includes(`<${l} `)) && !P.links.some((l) => l.covered.includes(w.id))) {
          p.files[c.document] = `${doc.slice(0, from)}<${name} key="${p.name}${++p.made}">${inner}</${name}>${doc.slice(u.to)}`;
          ok = true;
        }
      }
    } else if (kind === "unlink") {
      const l = P.links.find((x) => x.covered.includes(w.id));
      const at = l ? doc.indexOf(`<${l.name} key="${l.key}">`) : -1;
      if (l && at >= 0) {
        const close = doc.indexOf(`</${l.name}>`, at);
        p.files[c.document] = apply(doc, [{ from: at, to: doc.indexOf(">", at) + 1, insert: "" }, { from: close, to: close + l.name.length + 3, insert: "" }]);
        ok = true;
      }
    } else if (kind === "comment") {
      const u = unitAround(like, doc.indexOf(">", P.words[last].at) + 1, c.words, c.view, { includeTags: true });
      const first = unit();
      if (u && first) {
        const e = newEntryEdits(readApparatus(c.apparatus, doc, app), c.apparatus, { from: first.startTo, to: u.endFrom, type: c.apparatus.type?.values[0].value ?? "", texts: [`${p.name} ${++p.made}`, ""], key: String(p.keys + 1), taken: () => false, shown: () => c.body?.(doc) ?? { from: 0, to: doc.length }, nl: "\n" });
        p.files[c.document] = apply(doc, e.text);
        p.files[c.app] = apply(app, e.entries);
        ok = true;
      }
    } else if (kind === "rewrite" || kind === "delete") {
      const model = readApparatus(c.apparatus, doc, app);
      const near = P.entries.filter((e) => e.covered?.some((id) => area.includes(id)) && P.entries.filter((x) => x.start === e.start).length === 1).map((e) => e.start);
      const entry = model.entries.find((e) => e.start === `#${near[0]}`);
      if (entry && kind === "rewrite") {
        const field = entry.texts?.[0];
        if (field?.span) {
          p.files[c.app] = apply(app, textEdit(model, field, `${p.name} schreibt ${++p.made}`, "\n"));
          ok = true;
        }
      } else if (entry) {
        const e = deleteEdits(model, c.apparatus, entry, [doc, app]);
        p.files[c.document] = apply(doc, e.text);
        p.files[c.app] = apply(app, e.entries);
        ok = true;
      }
    } else if (kind === "note") ok = setWork({ ...work, notes: [...work.notes, { id: `${p.name}-${++p.made}`, from: w.id, to: P.words[last].id, text: `Frage ${p.made}`, by: p.name, at: "2026-12-22", state: "open" }] });
    else if (kind === "settle") {
      const n = pick([null, ...work.notes]);
      ok = !!n && setWork({ ...work, notes: work.notes.map((x) => (x === n ? { ...x, text: `${p.name} antwortet ${++p.made}` } : x)) });
    } else if (kind === "take" && section) ok = setWork(takeSection(work, section.id, p.name, "2026-12-22"));
    else if (kind === "pass" && section) ok = setWork(passSection(work, section.id, p.name, "2026-12-22"));
    if (ok) count(`edit ${kind}`);
  }

  /** @param {typeof persons[number]} p @param {any} state */
  function restart(p, state) {
    p.base = { commit: state.commit, files: { ...state.files } };
    p.files = { ...state.files };
    p.done = newRecord();
  }

  /** What the shared state did since a commit. @param {string} from @param {string} to */
  function between(from, to) {
    const record = newRecord();
    /** @type {Record[]} */
    const chain = [];
    for (let at = to; at !== from; ) {
      const s = /** @type {any} */ (store.states.get(at));
      chain.unshift(s.done);
      at = s.parent;
    }
    for (const d of chain) {
      for (const [a, b] of d.split) record.split.set(a, b);
      record.joined.push(...d.joined);
    }
    return record;
  }

  /** @param {typeof persons[number]} p @param {boolean} interrupted */
  async function give(p, interrupted) {
    const { base, files, done } = p;
    // An identifier that was given before and is gone would name something else to whoever still has the older state. An edition prevents that by how it gives them.
    const [before, newest] = [idsOf(base.files[c.document]), idsOf(/** @type {any} */ (store.states.get(store.head())).files[c.document])];
    const reused = [...idsOf(files[c.document])].filter((id) => given.has(id) && !before.has(id) && !newest.has(id));
    if (reused.length) {
      count("not handed in: an identifier would be given again");
      restart(p, await store.read(Object.keys(c.files)));
      return;
    }
    count("hand-ins");
    see(met, files[c.document] + files[c.app]);
    const others = persons.filter((x) => x !== p);
    let open = interrupted;
    const message = `hand-in ${counts["hand-ins"]}`;
    const race = next() < (c.races ?? 0.5);
    store.before = async () => {
      if (!open) return;
      open = false;
      store.before = async () => {};
      count("handed in while another hand-in was under way");
      await give(pick(others), false);
    };
    store.overtake = () => race;
    /** @type {Record<string, "mine" | "latest">} */
    const decisions = {};
    const chosen = new Map();
    const chosenEntries = new Map();
    const chosenRecords = new Map();
    const B = project(base.files, c);
    const M = project(files, c);
    const spans = sectionSpans(base.files[c.document], B.work, c.pageBreak);
    let again = /** @type {any} */ ({ base, files });
    for (let turn = 0; turn < 40; turn++) {
      const r = await handIn({ store: /** @type {any} */ (store), ...again, document: c.document, workPath: c.work, person: p.name, draft: `${p.name}-${message.replace(" ", "-")}`, message, slots: { ...slots, reserved: c.reserved?.(met.ids), given: (/** @type {string} */ id) => given.has(id) }, decisions });
      if (r.done) {
        // The state the own changes went on top of: the parent of the first own commit, or where nothing was written the newest one.
        let L = r.state.commit;
        for (const s of mineOf(r.state.commit, message)) L = /** @type {any} */ (store.states.get(s)).parent;
        const E = expected(B, M, project(/** @type {any} */ (store.states.get(L)).files, c), done, between(base.commit, L), { person: p.name, words: chosen, entries: chosenEntries, records: chosenRecords, spans });
        // While this hand-in was under way others removed what an own new identifier named before, so from here on it names two things.
        const [held, there] = [idsOf(base.files[c.document]), idsOf(/** @type {any} */ (store.states.get(L)).files[c.document])];
        if ([...idsOf(files[c.document])].some((id) => !held.has(id) && !there.has(id) && (given.get(id) ?? message) !== message)) {
          count("ended: an identifier was given again");
          spent = true;
          return;
        }
        const before = failures.length;
        if (E.stops.size) failures.push(`no stop for ${[...E.stops]} (${p.name}, ${r.state.commit})`);
        else {
          const wrong = compare(E, project(r.state.files, c), B, r.renamed, c, r.state.files);
          // After a state had to be brought back, that state says who has the section.
          const once = [...written.values()].filter((m) => m === message).length < 2;
          if (once && E.told !== r.notices.some((n) => n.kind === "takenOver" || n.kind === "worksOn")) failures.push(`notice ${JSON.stringify(r.notices)} (${p.name}, ${r.state.commit})`);
          for (const n of r.notices) count(`notice ${n.kind}`);
          if (wrong) failures.push(`${wrong} (${p.name}, ${r.state.commit})`);
        }
        if (failures.length > before) c.look?.({ decisions, base: base.files, mine: files, latest: /** @type {any} */ (store.states.get(L)).files, result: r.state.files });
        // Later hand-ins may already lie on top of the own one.
        let at = r.state.commit;
        while (at && at !== base.commit && written.get(at) !== message) at = /** @type {any} */ (store.states.get(at)).parent;
        if (at && at !== base.commit) {
          // Others only know the words the state fetched held. A split of others that a decision took back joins its parts again.
          const [known, now, theirs] = [idsOf(base.files[c.document]), idsOf(r.state.files[c.document]), between(base.commit, L)];
          const back = [...splitsOf(theirs, new Set(theirs.split.keys()), {})].filter(([id, from]) => chosen.get(from) === "mine" && now.has(from) && !now.has(id)).map((pair) => pair.map((id) => [id]));
          /** @type {any} */ (store.states.get(at)).done = { split: splitsOf(done, idsOf(files[c.document]), r.renamed), joined: [...done.joined.map((pair) => pair.map((ids) => ids.filter((id) => known.has(id)))), ...back] };
        }
        count("came together");
        if (turn) count("came together after decisions");
        if (Object.keys(r.renamed).length) count("own identifiers moved on");
        restart(p, r.state);
        see(met, r.state.files[c.document] + r.state.files[c.app]);
        return;
      }
      const L = project(r.latest.files, c);
      const E = expected(B, M, L, done, between(base.commit, r.latest.commit), { person: p.name, words: chosen, entries: chosenEntries, records: chosenRecords, spans });
      if (!turn) count("stopped");
      for (const s of r.stops) count(`stop ${s.kind}`);
      if (!E.stops.size) {
        count("needless stop");
        needless.push(r.stops.map((s) => ({ kind: s.kind, id: s.id, base: s.base, mine: s.mine, latest: s.latest })));
      }
      if (r.stops.every((s) => "choice" in s && s.choice)) {
        for (const s of /** @type {any[]} */ (r.stops)) {
          decisions[s.key] = pick(["mine", "latest"]);
          if (s.kind === "word") chosen.set(s.id, decisions[s.key]);
          else if (s.kind === "record") chosenRecords.set(`${s.id} ${s.field}`, decisions[s.key]);
          else if (s.kind === "entry") chosenEntries.set(attr(s.base, "from").slice(1), decisions[s.key]);
        }
        again = { base: r.base, files: r.files };
        continue;
      }
      // What cannot be decided by a click a person does anew on the newest state. The own version stays with the person until then.
      count("done anew by hand");
      restart(p, await store.read(Object.keys(c.files)));
      return;
    }
    failures.push("the decisions never came to an end");
  }
  /** @type {Map<string, string>} the hand-in that wrote each commit */
  const written = new Map();
  /** The commits a hand-in wrote at the end of the history, newest first: more than one after a state had to be brought back in. @param {string} commit @param {string} message @returns {string[]} */
  const mineOf = (commit, message) => (written.get(commit) === message ? [commit, ...mineOf(/** @type {any} */ (store.states.get(commit)).parent, message)] : []);
  const write = store.write;
  store.write = async (request) => {
    const r = await write(request);
    // The line below the message is for the history alone.
    written.set(r.commit, request.message.split("\n")[0]);
    if (request.files[c.document]) for (const id of idsOf(request.files[c.document])) if (!given.has(id)) given.set(id, request.message.split("\n")[0]);
    if (r.overtaken) count("a state in between brought back in");
    return r;
  };

  const all = project(c.files, c).words.map((w) => w.id).filter(Boolean);
  let round = 0;
  for (; round < c.rounds && !spent && failures.length < 3 && !(c.until && Date.now() > c.until); round++) {
    const now = project(/** @type {any} */ (store.states.get(store.head())).files, c).words.map((w) => w.id);
    if (!c.near || round % 4 === 0) area = c.near ? now.slice(below(Math.max(1, now.length - c.near))).slice(0, c.near) : now.length ? now : all;
    for (const p of persons) for (let k = 1 + below(c.edits ?? 4); k > 0; k--) edit(p);
    const order = [...persons].sort(() => next() - 0.5);
    for (const p of order) if (next() < 0.7 && !spent) await give(p, next() < 0.25);
  }
  return { rounds: round, counts, failures, needless, files: /** @type {any} */ (store.states.get(store.head())).files };
}

/** Whether every element that opens in a stretch closes in it. @param {string} text */
function balanced(text) {
  /** @type {string[]} */
  const stack = [];
  for (const m of text.matchAll(/<(\/?)([^\s/>]+)[^>]*?(\/?)>/g)) {
    if (m[1]) {
      if (stack.pop() !== m[2]) return false;
    } else if (!m[3]) stack.push(m[2]);
  }
  return !stack.length;
}
