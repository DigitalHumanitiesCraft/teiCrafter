// Handing in (TC-COL-05): fetch the newest state, put the own changes on top,
// write everything as one commit. Where somebody else was faster the steps
// are repeated, and where two persons changed the same place nothing is
// written and the places are named. Where a connection breaks, the history
// says what arrived.

import { t } from "./labels.js";
import { mergeFiles, namesAside, renameIn } from "./merge.js";
import { StoreError } from "./store.js";
import { mergeWork, readWork, sectionAt, sectionSpans, writeWork } from "./workfile.js";

/** How often the steps are repeated when others keep handing in. Repairs of the shared state get as many turns again. */
const ATTEMPTS = 6;

/**
 * @typedef {import("./store.js").State} State
 * @typedef {{ kind: "takenOver" | "worksOn" | "sectionTaken" | "changedByOthers", section: string, label: string, person: string }} Notice
 *   what a person is told about a section, since nothing is locked. takenOver, worksOn: own changes of the text went
 *   into a section `person` has taken meanwhile, or had already; sectionTaken: `person` was the first to hand in with
 *   a section both took; changedByOthers: others changed the text in a section of one's own
 * @typedef {import("./merge.js").Stop | import("./workfile.js").WorkStop} AnyStop
 * @typedef {{
 *   words?: any, apparatus?: any, pageBreak?: string, lineBreak?: string, reserved?: any, elsewhere?: (id: string) => boolean, given?: (id: string) => boolean,
 * }} Slots what the merge needs to know of the edition
 */

/**
 * Puts the own state on top of a newer one, the work file included.
 * @param {{
 *   document: string, workPath?: string, base: Record<string, string | null>, mine: Record<string, string | null>, latest: Record<string, string | null>,
 *   person: string, slots?: Slots, decisions?: Record<string, "mine" | "latest">,
 * }} request the paths of `mine` are merged; `document` is the path of the text, `workPath` that of its work file. With
 *   an empty `person` there are no notices.
 * @returns {{ ok: true, files: Record<string, string | null>, renamed: Record<string, string>, reviews: any[], placeless: string[], notices: Notice[] } | { ok: false, stops: AnyStop[] }}
 */
export function mergeState({ document, workPath = "", base, mine, latest, person, slots = {}, decisions = {} }) {
  const paths = [document, ...Object.keys(mine).filter((p) => p !== document && p !== workPath)];
  const files = paths.map((name) => ({ name, base: base[name] ?? null, mine: mine[name] ?? null, latest: latest[name] ?? null }));
  const read = workPath ? [base, mine, latest].map((s) => readWork(s[workPath] ?? null, document)) : null;
  const unread = read?.find((r) => !r.work || r.readOnly);
  if (unread) return { ok: false, stops: [{ key: `${workPath}|unreadable`, kind: "unreadable", file: workPath, id: "", by: "both", base: null, mine: null, latest: null, mineAt: null, latestAt: null, entry: "", choice: false, detail: unread.problem || "version" }] };
  const [b, m, l] = (read ?? []).map((r) => /** @type {import("./workfile.js").Work} */ (r.work));
  const fresh = (/** @type {import("./workfile.js").Work} */ w) => w.notes.filter((n) => n.state !== "settled" && !b.notes.some((x) => x.id === n.id && x.from === n.from && x.to === n.to));
  const merged = mergeFiles({ files, words: slots.words, apparatus: slots.apparatus, notes: read ? { mine: fresh(m), latest: fresh(l) } : {}, decisions, elsewhere: slots.elsewhere, given: slots.given, reserved: slots.reserved, lineBreak: slots.lineBreak });
  /** @type {AnyStop[]} */
  const stops = merged.ok ? [] : [...merged.stops];
  if (!read) return merged.ok ? { ok: true, files: merged.texts, renamed: merged.renamed, reviews: merged.reviews, placeless: [], notices: [] } : { ok: false, stops };

  const names = merged.ok ? merged.renamed : {};
  const renamed = (/** @type {any} */ r) => ({ ...r, from: names[r.from] ?? r.from, to: names[r.to] ?? r.to, ...("entry" in r ? { entry: names[r.entry] ?? r.entry } : {}) });
  const own = (/** @type {"notes" | "places"} */ list) => /** @type {any[]} */ (m[list]).map((r) => (/** @type {any[]} */ (b[list]).some((x) => x.id === r.id && x.from === r.from && x.to === r.to) ? r : renamed(r)));
  const work = mergeWork({ base: b, mine: { ...m, notes: own("notes"), places: own("places") }, latest: l, decisions, follow: merged.ok ? merged.follow : undefined });
  if (!work.ok) stops.push(...work.stops);
  if (stops.length || !merged.ok || !work.ok) return { ok: false, stops };
  // A work file whose content is the newest one keeps its writing, and one that holds nothing is not begun.
  const before = latest[workPath] ?? null;
  const next = writeWork(work.work);
  const same = next === writeWork(l);
  const together = { ...merged.texts, [workPath]: same ? before : next };
  return { ok: true, files: together, renamed: merged.renamed, reviews: merged.reviews, placeless: work.placeless, notices: person ? noticesOf() : [] };

  /** What this merge has to tell the person about the sections. @returns {Notice[]} */
  function noticesOf() {
    if (!merged.ok || !work.ok) return [];
    const spans = sectionSpans(base[document] ?? "", { ...b, sections: work.work.sections }, slots.pageBreak);
    const held = (/** @type {import("./merge.js").Change[]} */ changes) =>
      new Set(changes.flatMap((c) => (c.file === document && c.kind === "text" ? (sectionAt(spans, c.from) ?? []) : [])));
    const say = (/** @type {Notice["kind"]} */ kind, /** @type {import("./workfile.js").Section} */ s) => ({ kind, section: s.id, label: s.label ?? "", person: s.person ?? "" });
    /** Whether something of the own changes is left in the section, which a decision for the other version may have taken away. Comments are open to everybody, so their anchors do not count, nor does white space. */
    const aside = new RegExp(`${slots.apparatus ? `</?${slots.apparatus.anchor}(?=[\\s/>])[^>]*>|` : ""}\\s+`, "g");
    const added = (/** @type {import("./workfile.js").Section} */ s) => {
      const [now, theirs] = [together[document], latest[document] ?? null].map((text) => {
        const span = text === null ? undefined : sectionSpans(text, { ...b, sections: [s] }, slots.pageBreak)[0];
        return span && text?.slice(span.from, span.to).replace(aside, "");
      });
      return now !== theirs;
    };
    const had = new Map(b.sections.map((s) => [s.id, s.person]));
    return [
      ...[...held(merged.changed)].filter((s) => s.person && s.person !== person && added(s)).map((s) => say(had.get(s.id) === s.person ? "worksOn" : "takenOver", s)),
      ...work.work.sections.filter((s) => work.taken.some((x) => x.id === s.id)).map((s) => say("sectionTaken", s)),
      ...[...held(merged.theirs)].filter((s) => s.person === person).map((s) => say("changedByOthers", s)),
    ];
  }
}

/**
 * What a hand-in writes below the message of its commit, so that whoever
 * comes next can tell from the history alone what arrived. `own` is the work
 * of a draft: `name` is the draft, `sum` the checksum of the texts as the
 * person had them. `mends` and `undoes` repair the commit `name`, see below.
 * `on` is the commit it was made for. `document`, `work` and `paths` name the
 * files that belong together, so somebody with other files can repair it.
 * @typedef {{ document: string, work: string, paths: string[] }} Whose
 * @typedef {Whose & { kind: "own" | "mends" | "undoes", name: string, sum: string, on: string }} Mark
 * @typedef {Mark & { commit: string, parent: string, line: string }} Handed
 */
const MARK = /^teiCrafter-Hand-In: (\{.*\})$/gm;
const lineOf = (/** @type {Mark} */ { kind, name, sum, on, document, work, paths }) => `teiCrafter-Hand-In: ${JSON.stringify({ kind, name, sum, on, document, work, paths })}`;
/** The line of a hand-in, null where it is none. A message can come from any program. @param {string} text @returns {Mark | null} */
function markOf(text) {
  try {
    const m = JSON.parse(text);
    const strings = [m.name, m.sum, m.on, m.document, m.work, ...m.paths];
    return ["own", "mends", "undoes"].includes(m.kind) && Array.isArray(m.paths) && strings.every((x) => typeof x === "string") ? m : null;
  } catch {
    return null;
  }
}
/** The hand-ins among some commits. @param {import("./store.js").Entry[]} log @returns {Handed[]} */
const handed = (log) =>
  log.flatMap(({ commit, parent, message }) => {
    const line = [...message.matchAll(MARK)].at(-1);
    const m = line && markOf(line[1]);
    return m ? [{ ...m, commit, parent, line: line[0] }] : [];
  });

/** @param {Record<string, string | null>} files */
async function sumOf(files) {
  const bytes = new TextEncoder().encode(JSON.stringify(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** @param {Record<string, string | null>} a @param {Record<string, string | null>} b @param {string[]} paths */
const equalIn = (a, b, paths) => paths.every((p) => (a[p] ?? null) === (b[p] ?? null));

/**
 * Hands in. The answer holds the state the person works on from here, which
 * becomes the base of the next draft. A refusal of the store is thrown as a
 * StoreError, and the work stays with the person.
 *
 * Whether a write arrived is never guessed. Every commit names the draft and
 * the texts it holds and the state it was made for, and each turn first reads
 * the commits since the state fetched, and before it as far as nobody has
 * looked at them yet. Three things are seen there. An own
 * hand-in whose answer was lost counts as done, and what others did to it
 * since stays. A commit that a server built on another state than the one it
 * was made for overwrote what lay between, and is repaired: the work in
 * between is brought back in, or, where both changed the same place, restored
 * while the overwriting work is taken out again and stays with its person.
 * This does not depend on who left it so, on the files the person works on or
 * on the state fetched: every hand-in looks at what came before it, so the
 * search ends at the newest one that lies on the state it was made for. And
 * where the person worked on after a lost answer, only what is new since goes
 * on top.
 *
 * Where later work keeps an overwritten state from being brought back, the
 * error "overtaken" names the commit that holds it. A person who has looked at
 * it goes on with the decision `latest` for the key `overtaken|` and that
 * commit, and the hand-in then leaves the newest state as it is there.
 * @param {{
 *   store: import("./store.js").Store, base: State, files: Record<string, string | null>, document: string, workPath?: string,
 *   person: string, draft: string, message: string, slots?: Slots, decisions?: Record<string, "mine" | "latest">,
 *   merge?: (request: Parameters<typeof mergeState>[0]) => ReturnType<typeof mergeState> | Promise<ReturnType<typeof mergeState>>,
 * }} request `files` are the texts as the person has them; `draft` is the identifier of the draft (draft.js), the same
 *   in every attempt to hand it in and never that of another draft; `merge` lets the caller run the merge in a worker
 * @returns {Promise<
 *   { done: true, state: State, renamed: Record<string, string>, reviews: any[], placeless: string[], notices: Notice[] } |
 *   { done: false, stops: AnyStop[], latest: State, base: State, files: Record<string, string | null> }
 * >} where it stopped, `base` and `files` are what to pass when handing in again with decisions
 */
export async function handIn({ store, base, files, document, workPath, person, draft, message, slots, decisions, merge = mergeState }) {
  if (!/^[\w-]+$/.test(draft ?? "")) throw new TypeError("handIn: no draft");
  const mine = { ...base.files, ...files };
  const paths = Object.keys(mine);
  const sum = await sumOf(mine);
  /** @type {Whose} */
  const whose = { document, work: workPath ?? "", paths };
  const combine = async (/** @type {Record<string, string | null>} */ from, /** @type {Record<string, string | null>} */ own, /** @type {Record<string, string | null>} */ onto, who = "", choices = decisions, /** @type {Whose} */ of = whose) =>
    merge({ document: of.document, workPath: of.work, base: from, mine: own, latest: onto, person: who, slots, decisions: choices });

  /** What the answer tells the person. */
  let facts = none();
  const take = (/** @type {Extract<ReturnType<typeof mergeState>, { ok: true }>} */ r) => {
    facts.renamed = { ...Object.fromEntries(Object.entries(facts.renamed).map(([a, b]) => [a, r.renamed[b] ?? b])), ...r.renamed };
    facts.reviews = r.reviews;
    facts.placeless = r.placeless;
    // Where the own changes lie is said by the newest merge.
    for (const [k, n] of facts.notices) if (n.kind === "takenOver" || n.kind === "worksOn") facts.notices.delete(k);
    for (const n of r.notices) facts.notices.set(`${n.kind} ${n.section}`, n);
  };
  const done = (/** @type {State} */ state) => ({ done: /** @type {const} */ (true), state, ...facts, notices: [...facts.notices.values()] });
  const stopped = (/** @type {AnyStop[]} */ stops, /** @type {State} */ latest) => ({ done: /** @type {const} */ (false), stops, latest, base, files: mine });

  /** @type {Map<string, { on: State, under: State, at: State, texts: Record<string, string | null> }>} */
  const read = new Map();
  const isOwn = (/** @type {Handed} */ e) => e.kind === "own" && e.name === draft;
  /** The files a hand-in is looked at with. An own draft may have got further ones since. @param {Handed} e */
  const pathsOf = (e) => (isOwn(e) ? [...new Set([...paths, ...e.paths])] : e.paths);
  /** A hand-in with the state it was made for, the one it lies on, and its own texts on the first of them. @param {Handed} e */
  const statesOf = async (e) => {
    const known = read.get(e.commit);
    if (known) return known;
    const list = pathsOf(e);
    const at = await store.read(list, e.commit);
    const on = await store.read(list, e.on);
    const under = e.parent === e.on ? on : await store.read(list, e.parent);
    // A file it did not write stands as the state below it has it.
    const states = { on, under, at, texts: Object.fromEntries(list.map((p) => [p, at.files[p] === under.files[p] ? on.files[p] : at.files[p]])) };
    read.set(e.commit, states);
    return states;
  };

  /** A write whose answer did not say that it arrived. @type {{ error: unknown, line: string } | null} */
  let doubt = null;
  /** Writes what differs from the newest state. The commit, or null where the history has to say what became of it. @param {State} latest @param {Record<string, string | null>} texts @param {Mark} mark */
  const write = async (latest, texts, mark) => {
    const changed = Object.fromEntries(Object.entries(texts).filter(([path, text]) => text !== (latest.files[path] ?? null)));
    const line = lineOf(mark);
    try {
      const { commit, overtaken } = await store.write({ expected: latest.commit, files: changed, message: `${message}\n\n${line}`, watch: Object.keys(texts) });
      return overtaken ? null : commit;
    } catch (error) {
      if (!(error instanceof StoreError && error.kind === "changed")) doubt = { error, line };
      return null;
    }
  };

  /** Repairs that changed nothing, so no commit says that they were made, and those a person decided against. @type {Set<string>} */
  const settled = new Set();
  const letGo = (/** @type {Handed} */ e) => decisions?.[`overtaken|${e.parent}`] === "latest";
  /** Whether a hand-in looked at everything before it, repaired what was overwritten there, and overwrote nothing itself. @param {Handed} e */
  const sound = (e) => e.kind === "own" && e.parent === e.on;
  /** The hand-ins up to the state fetched that nobody has looked at yet. @type {Handed[] | null} */
  let earlier = null;
  /** Hand-ins whose merge has been told to the person. @type {Set<string>} */
  const told = new Set();
  /** What each write of this call would tell, by the line it left. @type {Map<string, typeof facts>} */
  const sent = new Map();
  /** The state whose work is missing from the newest one. */
  let missing = "";
  for (let attempt = 0; attempt < 2 * ATTEMPTS; attempt++) {
    /** @type {State} */
    let latest;
    /** @type {Handed[]} */
    let log;
    try {
      latest = await store.read(paths);
      log = latest.commit === base.commit ? [] : handed(await store.history(base.commit, latest.commit));
      if (!log.some(sound)) earlier ??= handed(await store.back(base.commit, (entry) => handed([entry]).some(sound)));
    } catch (error) {
      throw doubt ? doubt.error : error;
    }
    const lost = /** @type {{ error: unknown, line: string } | null} */ (doubt);
    if (lost && !log.some((e) => e.line === lost.line)) throw lost.error;
    doubt = null;

    /** @type {(e: Handed) => boolean} */
    const stands = (e) => ![...(earlier ?? []), ...log].some((u) => u.kind === "undoes" && u.name === e.commit && stands(u));
    const repaired = (/** @type {Handed} */ e) => [...(earlier ?? []), ...log].some((r) => r.kind === "mends" && r.name === e.commit && stands(r));
    const own = log.filter((e) => isOwn(e) && stands(e));
    const last = own.at(-1);
    const arrived = last?.sum === sum;

    // What the lost answer would have told. A call made anew has to work it out, and leaves it out where the result differs. Where another call repaired it since, new identifiers may have moved on unseen.
    if (last && arrived && !told.has(last.commit)) {
      told.add(last.commit);
      const known = sent.get(last.line);
      if (known) facts = known;
      else if (!repaired(last)) {
        const { on, texts } = await statesOf(last);
        const r = await combine(base.files, mine, on.files, person);
        if (r.ok && equalIn(r.files, texts, paths)) take(r);
      }
    }

    /** @type {Handed | undefined} */
    let hurt;
    const all = [...(earlier ?? []), ...log];
    // The newest first, since a repair may itself have overwritten something.
    for (const e of all.slice(all.findLastIndex(sound) + 1).reverse()) {
      if (e.parent === e.on || settled.has(e.commit) || !stands(e) || repaired(e)) continue;
      try {
        const { on, under, at } = await statesOf(e);
        const list = pathsOf(e);
        if (equalIn(on.files, under.files, list) || equalIn(at.files, under.files, list)) continue;
      } catch (error) {
        // A state that is gone from the server says nothing about what was overwritten.
        if (!(error instanceof StoreError && error.kind === "missing")) throw error;
        if (letGo(e)) continue;
        throw new StoreError("overtaken", e.parent);
      }
      hurt = e;
      break;
    }
    missing = hurt?.parent ?? "";
    if (hurt) {
      const { on, under, at, texts } = await statesOf(hurt);
      const mineToo = isOwn(hurt) && arrived;
      const of = { document: hurt.document, work: hurt.work, paths: pathsOf(hurt) };
      const now = isOwn(hurt) && of.paths.length === paths.length ? latest : await store.read(of.paths, latest.commit);
      const together = await combine(on.files, texts, under.files, mineToo ? person : "", decisions, of);
      const want = together.ok ? together.files : under.files;
      // The commit holds the texts of one person beside the work file of another, so on top of it alone nothing is adapted.
      const onto = latest.commit === hurt.commit ? { ok: /** @type {const} */ (true), files: want, renamed: {} } : await combine(at.files, want, now.files, "", decisions, of);
      if (!onto.ok) {
        if (letGo(hurt)) {
          settled.add(hurt.commit);
          continue;
        }
        if (together.ok && onto.stops.every((s) => s.choice)) return stopped(onto.stops, latest);
        throw new StoreError("overtaken", hurt.parent);
      }
      if (mineToo && !together.ok) facts = none();
      if (mineToo && together.ok && !told.has(`${hurt.commit} repaired`)) {
        told.add(`${hurt.commit} repaired`);
        take(together);
        facts.renamed = Object.fromEntries(Object.entries(facts.renamed).map(([a, b]) => [a, onto.renamed[b] ?? b]));
      }
      if (equalIn(onto.files, now.files, of.paths)) settled.add(hurt.commit);
      else await write(now, onto.files, { ...of, kind: together.ok ? "mends" : "undoes", name: hurt.commit, sum: "-", on: latest.commit });
      continue;
    }
    if (arrived) return done(latest);
    if (attempt >= ATTEMPTS) break;

    let from = base.files;
    let work = mine;
    if (last) {
      // An earlier version of this draft arrived. What it held is worked out as the person had it, so that only what is new since goes on top, and what was taken back since is gone.
      let then = base.files;
      for (const e of own) {
        const { on, texts } = await statesOf(e);
        const r = equalIn(on.files, then, paths) ? { ok: /** @type {const} */ (true), files: texts } : await ownOf(on.files, texts, then);
        if (!r.ok) return stopped(r.stops.map((s) => /** @type {AnyStop} */ ({ ...s, choice: false })), latest);
        then = r.files;
      }
      from = (await statesOf(last)).texts;
      const r = await combine(then, mine, from);
      if (!r.ok) return stopped(r.stops, latest);
      facts = none();
      take(r);
      work = r.files;
    } else facts = none();
    const merged = await combine(from, work, latest.files, person);
    if (!merged.ok) return stopped(merged.stops, latest);
    take(merged);
    if (equalIn(merged.files, latest.files, paths)) return done(latest);
    /** @type {Mark} */
    const mark = { ...whose, kind: "own", name: draft, sum, on: latest.commit };
    sent.set(lineOf(mark), facts);
    const commit = await write(latest, merged.files, mark);
    if (commit) return done({ commit, files: merged.files });
  }
  // Repeating finds and repairs it, and until then somebody has to know.
  if (missing) throw new StoreError("overtaken", missing);
  throw new StoreError("busy", "", 10);

  /** What a hand-in changed, on top of an older state. Its own version holds where the others changed the same place, which it had already settled. @param {Record<string, string | null>} on @param {Record<string, string | null>} texts @param {Record<string, string | null>} then */
  async function ownOf(on, texts, then) {
    const r = await combine(on, texts, then, "", {});
    if (r.ok || !r.stops.every((s) => s.choice)) return r;
    return combine(on, texts, then, "", Object.fromEntries(r.stops.map((s) => [s.key, /** @type {const} */ ("mine")])));
  }
}

/** Nothing to tell yet. @returns {{ renamed: Record<string, string>, reviews: any[], placeless: string[], notices: Map<string, Notice> }} */
const none = () => ({ renamed: {}, reviews: [], placeless: [], notices: new Map() });

/**
 * What a person typed while a hand-in was under way, on top of what it gave.
 * Typing goes on during a hand-in, and the draft keeps its old base until the
 * answer is there. The result is the text in the editor and the draft on
 * `state`, and it is handed in the next time. Where it stops, the draft stays
 * as it is until the person has decided.
 * @param {{
 *   document: string, workPath?: string, sent: Record<string, string | null>, now: Record<string, string | null>,
 *   state: State, renamed: Record<string, string>, slots?: Slots, decisions?: Record<string, "mine" | "latest">,
 * }} request `sent` are the texts as they were handed in, `now` as they are; `state` and `renamed` come from the answer of handIn
 */
export function carryOn({ document, workPath = "", sent, now, state, renamed, slots = {}, decisions }) {
  const given = new Map(Object.entries(renamed));
  const texts = (/** @type {Record<string, string | null>} */ files) => Object.entries(files).flatMap(([path, text]) => (path === workPath || text === null ? [] : [text]));
  // What was typed since can carry the very identifier the hand-in gave to something else, and would then be taken for it.
  const aside = namesAside({ sent: texts(sent), now: texts(now), state: texts(state.files), kept: new Set(given.values()), slots });
  /** The texts with the identifiers the hand-in gave to own new things. @param {Record<string, string | null>} files @param {Map<string, string>} names */
  const moved = (files, names) => {
    if (!names.size) return files;
    return Object.fromEntries(Object.entries(files).map(([path, text]) => {
      if (text === null || path !== workPath) return [path, text === null ? null : renameIn(text, names)];
      const { work } = readWork(text, document);
      if (!work) return [path, text];
      const at = (/** @type {any} */ r) => ({ ...r, from: names.get(r.from) ?? r.from, to: names.get(r.to) ?? r.to, ...("entry" in r ? { entry: names.get(r.entry) ?? r.entry } : {}) });
      return [path, writeWork({ ...work, notes: work.notes.map(at), places: work.places.map(at) })];
    }));
  };
  const r = mergeState({ document, workPath, base: moved(sent, given), mine: moved(now, new Map([...given, ...aside])), latest: state.files, person: "", slots, decisions });
  return r.ok ? { ...r, renamed: { ...r.renamed, ...Object.fromEntries(aside) } } : r;
}

/** What a place says to the person who has to look at it. @param {AnyStop} stop */
export function stopText(stop) {
  if (stop.kind === "removedUnder") return stop.detail === "mark" ? t("handin.removedUnderMark") : t("handin.removedUnder");
  return t(`handin.${stop.kind}`);
}

/** What a notice says. @param {Notice} notice */
export const noticeText = (notice) => t(`handin.${notice.kind}`, { section: notice.label || notice.section, person: notice.person });

/** What a refusal of the store says. @param {StoreError} error */
export const problemText = (error) => t(`store.${error.kind}`, { detail: error.detail, wait: String(error.wait) });
