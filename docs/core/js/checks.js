// The checks of the open text off the main thread and what they show: the
// well-formedness, conflict markers and reference scan in the check worker,
// the open spots the patterns of the action registry find in a second instance
// of that worker (only spawned when open-work detectors exist), the validation
// against the schema with the automatic phase of the project rules of the
// edition after it, the check and work buttons, and the findings in the status
// area. Document text is kept in the workers via an O(edit) delta protocol and
// compared on the main thread via CodeMirror Text references (.eq()).

import { conflictMarkers } from "./diff.js";
import { createDocSync } from "./docsync.js";
import { createOpenedFaults } from "./faults.js";
import { locate } from "./includes.js";
import { t } from "./labels.js";
import { proposalField } from "./proposals.js";
import { openSpotsIn, setOpenSpots } from "./spots.js";
import { parseXml, referenceProblems, resolveReferences } from "./tei.js";
import { $, sameDoc } from "./ui.js";

/**
 * @typedef {{
 *   key: () => unknown,
 *   inPlace: (text: string) => { text: string, origin: (line: number) => { file: string, line: number } },
 *   problems: () => { message: string, line: number, column: number, urgent?: boolean, inherited?: boolean }[],
 *   edited?: () => boolean,
 *   files?: () => readonly { doc: any }[],
 *   readable?: (files: readonly any[]) => boolean | null,
 *   faults?: (texts: import("./faults.js").Texts) => import("./faults.js").Fault[],
 * }} Companions the companion documents as the checks see them: `key` is the
 *   same value for as long as their texts stay the same, `inPlace` gives the
 *   document as it is validated and where each of its lines comes from, and
 *   `problems` what their own checks found, `urgent` where the file cannot be
 *   read and `inherited` where it is settled whether the finding is known, and
 *   `edited` whether one was edited since opening. `files` are the companions,
 *   `readable` whether some of them are all well-formed, null before their
 *   checks answered, and `faults` what the files say about each other
 */
/** A document without companions. @type {Companions} */
const ALONE = { key: () => null, inPlace: (text) => ({ text, origin: (line) => ({ file: "", line }) }), problems: () => [] };

/** How long the button of a running check keeps the outcome of the earlier text before it says that a check runs. */
const BUSY_AFTER = 400;

/**
 * Why a check has no result, as a sentence with the check as its subject.
 * @param {string} what @param {import("./lib/worker-client.js").Unchecked} r
 */
export function whyUnchecked(what, r) {
  if (r.cause === "timeout") return t("check.timeout", { what, seconds: r.limit / 1000 });
  if (r.cause === "superseded") return t("check.superseded", { what });
  if (r.cause === "crash") return r.detail ? t("check.crashedWith", { what, detail: r.detail }) : t("check.crashed", { what });
  return r.detail ? t("check.failedWith", { what, detail: r.detail }) : t("check.failed", { what });
}
/** The pattern check as the subject of that sentence: the pattern the worker was running when it was ended, where it named one. @param {import("./lib/worker-client.js").Unchecked} r */
export const patternCheck = (r) => (r.cause === "timeout" && r.step ? t("check.patternOf", { action: r.step }) : t("check.patterns"));

/**
 * The label of the check button shows at least its first three characters and
 * the ellipsis, or none of it: a cut that leaves part of a glyph names
 * nothing. CSS cannot ask how much room a button leaves its label, so the
 * label is measured whenever the toolbar or the label changes. A label that
 * gives way stays in the tooltip and for assistive technology.
 */
export function fitCheckLabels() {
  const toolbar = /** @type {HTMLElement} */ (document.querySelector(".pane-text > .toolbar"));
  const fit = () => {
    const buttons = [$("check-button")];
    for (const b of buttons) delete b.dataset.short;
    const ruler = document.body.appendChild(document.createElement("span"));
    ruler.style.cssText = "position: absolute; visibility: hidden; white-space: nowrap;";
    const cut = (/** @type {HTMLElement} */ b) => {
      const label = /** @type {HTMLElement} */ (b.querySelector(".label"));
      const style = getComputedStyle(label);
      // Hidden by the toolbar's own width already, or not shown at all.
      if (style.position === "absolute" || !label.checkVisibility()) return false;
      ruler.style.font = style.font;
      ruler.style.letterSpacing = style.letterSpacing;
      ruler.textContent = `${[...(label.textContent ?? "")].slice(0, 3).join("")}…`;
      // A single word stands whole or gives way: „Prüf…“ names no action.
      const word = !/\s/.test(label.textContent ?? "") && label.scrollWidth > label.clientWidth;
      return word || label.getBoundingClientRect().width < ruler.getBoundingClientRect().width - 0.5;
    };
    for (const b of buttons) {
      if (!buttons.some(cut)) break;
      b.dataset.short = "";
    }
    ruler.remove();
  };
  new ResizeObserver(fit).observe(toolbar);
  new MutationObserver(fit).observe(toolbar, {
    subtree: true,
    characterData: true,
    childList: true,
    // A control that appears or goes takes or gives room while the toolbar keeps its width.
    attributeFilter: ["hidden"],
  });
}

/**
 * @typedef {{ title: string, idnos: Record<string, string>, pageCount: number, status: string }} HeaderFacts
 * @typedef {{
 *   doc: any,
 *   readonly text: string,
 *   state: "ok" | "error" | "unchecked" | "conflicts",
 *   facts?: HeaderFacts,
 *   scopeStatus?: string,
 *   references?: ReturnType<typeof referenceProblems>,
 *   refScan?: ReturnType<typeof import("./tei.js").scanReferences>,
 *   conflicts?: { line: number, kind: "start" | "middle" | "end" }[],
 *   error?: import("./tei.js").XmlError,
 *   why?: string,
 *   again?: boolean,
 * }} Parsed
 */

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   parser: ReturnType<typeof import("./lib/worker-client.js").createWorkerClient>,
 *   patterns: ReturnType<typeof import("./lib/worker-client.js").createWorkerClient>,
 *   validator: ReturnType<typeof import("./validate.js").createValidator>,
 *   schemaReady: ReturnType<typeof import("./validate.js").chooseSchema>,
 *   limits: { wellFormed: number, patterns: number, validation: number },
 *   registry: { data: any[], openWork: import("./state.js").Detector[] },
 *   rules: any,
 *   references: (texts?: import("./faults.js").Texts) => import("./tei.js").ReferenceOptions,
 *   hasExternal?: boolean,
 *   wanted?: () => { key: string, label: string, places: { from: number, to: number }[] } | null,
 *   acceptanceSlot?: any,
 *   companions?: Companions,
 *   opened: () => number,
 *   name?: () => string,
 *   status: {
 *     showMessages: (items: { message: string, line: number, column: number, severity?: string, place?: string }[], summary?: string) => void,
 *     refusalStands?: () => boolean,
 *     clearRefusal?: () => void,
 *     mark?: () => number,
 *   },
 *   after: { updateDocState: () => unknown, updateViewSwitch: () => void, showMeta: () => void, showFacts: (facts: HeaderFacts) => void },
 *   projectRules?: { slot: { url: string, label: string, automatic?: { phase: string, label: string }, blocksAcceptance?: boolean }, checker: ReturnType<typeof import("./validate.js").createRulesChecker> } | null,
 *   storedStatus?: (text: string, facts: HeaderFacts) => string,
 *   manuscript?: import("./manuscript.js").ManuscriptView | null the slot textView of an edition that numbers the lines of its manuscript, whose findings are named by their place in it
 * }} options
 */
export function createChecks({
  editor,
  parser,
  patterns,
  validator,
  schemaReady,
  limits,
  registry,
  rules,
  references: referenceOptions = () => ({}),
  hasExternal = false,
  wanted = () => null,
  acceptanceSlot = null,
  companions = ALONE,
  opened,
  name = () => "",
  status,
  after,
  projectRules = null,
  storedStatus = (_text, facts) => facts.status,
  manuscript = null,
}) {
  /** The phase that runs after a result without schema findings, with its label, or null. */
  const automatic = projectRules?.slot.automatic ?? null;
  /** Whether the automatic phase decides the acceptance. */
  const blocking = projectRules?.slot.blocksAcceptance !== false;
  const checkButton = $("check-button");
  const workButton = $("work-button");

  const parserSync = createDocSync();
  const patternSync = createDocSync();

  /** Wraps a worker answer with the Text reference it describes and a lazy `text` getter for compatibility. @param {any} doc @param {string} sep @param {any} data @returns {Parsed} */
  function makeParsed(doc, sep, data) {
    /** @type {string | null} */
    let cachedText = null;
    return {
      ...data,
      doc,
      get text() {
        return (cachedText ??= doc.sliceString(0, doc.length, sep));
      },
    };
  }

  /** What a valid result says about the schema it was checked against. @param {Awaited<typeof schemaReady>} schema */
  function schemaNote(schema) {
    if (!schema.fallback) return t("check.validAgainst", { schema: schema.label });
    const missing = schema.skipped.length ? t("check.notLoaded", { schemas: schema.skipped.join(", ") }) : t("check.noProjectSchema");
    return `${t("check.validFallback", { schema: schema.label })} ${missing}`;
  }

  /** @type {{ doc: any, actions: any[] | null, ok: boolean, why: string, document: number }} */
  let spotCheck = { doc: null, actions: null, ok: false, why: "", document: -1 };
  /** @typedef {{ doc: any, actions: any[] | null, document: number, answer: Promise<import("./lib/worker-client.js").Answer<any> | null> }} SpotRequest */
  /** @type {SpotRequest} */
  let askingSpots = { doc: null, actions: null, document: -1, answer: Promise.resolve(null) };
  /** Whether the status area names open spots that were not checked, so an answer that changes this shows the messages again. */
  let spotMessageShown = false;

  /** @type {Parsed | null} */
  let parsed = null;
  /** The running or answered request for the well-formedness of a document; `told` settles once the worker said that it is well-formed, before the references are read. @type {{ doc: any, promise: Promise<Parsed | null>, told?: Promise<void> }} */
  let asking = { doc: null, promise: Promise.resolve(null) };
  /**
   * What the interface shows as the outcome of the last check, with the Text
   * reference it holds for: well-formed, not well-formed (a Git conflict
   * included), or null for a check without a result.
   * @type {{ doc: any, wellFormed: boolean | null }}
   */
  let checked = { doc: null, wellFormed: null };
  /** Whether the text in the editor is well-formed: true or false as checked for exactly this doc, else null. */
  const wellFormedNow = () => (checked.doc && sameDoc(checked.doc, editor.state.doc) ? checked.wellFormed : null);
  /** The error of the last check that found one, for the jump to it and the refusal of the text view. @type {import("./tei.js").XmlError | null} */
  let xmlError = null;
  /** @type {{ doc: any, key?: unknown, problems: ReturnType<typeof referenceProblems> }} */
  let referenceCheck = { doc: null, problems: [] };
  /** The Text reference of the document as opened. @type {any} */
  let openingDoc = null;
  /** The answer of the check about the opened document, undefined until it came and null where it was dropped. @type {Parsed | null | undefined} */
  let openingAnswer;
  /** Whether the opened document was asked about once more, after its check ended without a result. */
  let askedAgain = false;
  /** What opening found about the file, such as mixed line endings, with the opened doc it holds for. */
  let openingNotice = { doc: /** @type {any} */ (null), message: "", calm: false };
  let checkTimer = 0;
  /**
   * The doc a save reported on; the outcome of a check of the same doc does
   * not replace that report. The first change of the text ends the hold for
   * good, so undoing back to the saved text shows what holds for it.
   * @type {any}
   */
  let heldForDoc = null;

  /**
   * The last schema validation with the Text reference it ran on, and the
   * answer of the automatic phase of the project rules for that text.
   * @typedef {{ ok: true, findings: import("./schematron.js").Finding[] } | { ok: false, why: string } | null} RulesAnswer
   * @type {{ doc: any, key?: unknown, problems: { message: string, line: number, column: number }[], rules: RulesAnswer } | null}
   */
  let validation = null;
  /** How many validations run; while one does, the other checks leave its button alone. */
  let validating = 0;
  /** The sentence a valid result shows, set once the schema is chosen. */
  let validSummary = t("check.validSentence");
  schemaReady.then((schema) => (validSummary = schemaNote(schema))).catch(() => {});
  /** revisionDesc/@status (or scope status) of the last well-formed parse, or header status on open. */
  let docStatus = "";
  /** Whether a check has read the status of the open document, so `docStatus` is an answer and not the reset of opening. */
  let statusRead = false;
  /** The status of the last well-formed parse with the doc it was read from. */
  let statusOf = {
    doc: /** @type {any} */ (null),
    status: "",
    get text() {
      return this.doc ? this.doc.sliceString(0, this.doc.length, editor.state.lineBreak) : null;
    },
  };

  /** Whether open-work detectors exist for the current edition and action registry. */
  const hasDetectors = () => registry.openWork.length > 0;

  /**
   * What is known about the open spots of the text in the editor: "ok" when
   * no open-work detectors exist or the worker answered for exactly this doc,
   * "unchecked" when its check ended without a result, else "running".
   */
  function spotState() {
    if (!hasDetectors()) return "ok";
    if (spotCheck.doc && spotCheck.doc.eq(editor.state.doc) && spotCheck.actions === registry.data) return spotCheck.ok ? "ok" : "unchecked";
    return "running";
  }

  /**
   * Sends a spots request to the pattern worker via the delta protocol,
   * retrying once with a full open if the worker restarted and lost state.
   * @param {any} doc @param {any[]} sent @param {boolean} [retried]
   * @returns {Promise<import("./lib/worker-client.js").Answer<any> | null>}
   */
  function requestSpots(doc, sent, retried = false) {
    /** @type {Promise<import("./lib/worker-client.js").Answer<any>>} */
    let req;
    if (!patternSync.synced) {
      const version = patternSync.takeOpen();
      req = patterns.request({ kind: "open", version, text: doc.toString(), spots: true, actions: sent, rules }, { limit: limits.patterns, key: "spots" });
    } else {
      const { fromVersion, version, changes } = patternSync.takeEdit();
      if (changes) patterns.request({ kind: "edit", fromVersion, version, changes }, { limit: limits.patterns, key: "" });
      req = patterns.request({ kind: "spots", version, actions: sent, rules }, { limit: limits.patterns, key: "spots" });
    }
    return req.then((r) => {
      if (!r.ok) {
        if (r.cause === "superseded") return null;
        patternSync.invalidate();
        return r;
      }
      if (!Array.isArray(r.value) && r.value?.stale) {
        patternSync.invalidate();
        if (!retried && editor.state.doc.eq(doc)) return requestSpots(doc, sent, true);
        return null;
      }
      return r;
    });
  }

  /**
   * Asks the pattern worker for the open spots of a doc, unless no detectors
   * exist or exactly this doc is asked or answered in this document.
   * @param {any} [doc]
   * @returns {Promise<void>}
   */
  function checkSpots(doc = editor.state.doc) {
    if (!hasDetectors()) {
      spotCheck = { doc, actions: registry.data, ok: true, why: "", document: opened() };
      if (openSpotsIn(editor.state).length) editor.dispatch({ effects: setOpenSpots.of([]) });
      updateOpenWork();
      return Promise.resolve();
    }
    if (!askingSpots.doc?.eq(doc) || askingSpots.actions !== registry.data || askingSpots.document !== opened()) {
      const sent = registry.data;
      /** @type {SpotRequest} */
      const request = {
        doc,
        actions: sent,
        document: opened(),
        answer: Promise.resolve(null),
      };
      request.answer = requestSpots(doc, sent).then((r) => {
        if (r === null && askingSpots === request) {
          askingSpots = { doc: null, actions: null, document: -1, answer: Promise.resolve(null) };
        }
        return r;
      });
      askingSpots = request;
      setTimeout(() => {
        if (askingSpots !== request || !editor.state.doc.eq(doc) || spotState() !== "running") return;
        updateOpenWork();
        after.updateDocState();
      }, BUSY_AFTER);
    }
    const request = askingSpots;
    return request.answer.then((r) => applySpots(request, r));
  }

  /**
   * Shows the answer of a request for the open spots, only while the editor
   * holds the doc, registry and document it was asked for.
   * @param {SpotRequest} request @param {import("./lib/worker-client.js").Answer<any> | null} r
   */
  function applySpots(request, r) {
    if (!r || request.document !== opened() || request.actions !== registry.data || !editor.state.doc.eq(request.doc)) return;
    spotCheck = { doc: request.doc, actions: request.actions, ok: r.ok, why: r.ok ? "" : whyUnchecked(patternCheck(r), r), document: request.document };
    if (r.ok) {
      const now = openSpotsIn(editor.state);
      /** @type {import("./spots.js").Spot[]} */
      const found = r.value;
      // The text view is built again only when the spots are others than the ones that followed the edits.
      if (found.length !== now.length || found.some((s, i) => s.from !== now[i].from || s.to !== now[i].to || s.key !== now[i].key)) editor.dispatch({ effects: setOpenSpots.of(found) });
    }
    updateOpenWork();
    if (!parsed?.doc.eq(editor.state.doc)) {
      after.updateDocState();
      return;
    }
    if (!r.ok || spotMessageShown) render();
    else after.updateDocState();
  }

  /** Open spots of the document, pending proposals and the entries that lack a wanted text among them, in document order. */
  function currentSpots() {
    const own = openSpotsIn(editor.state);
    const entries = wanted();
    const spots = entries?.places.length ? [...own, ...entries.places.map(({ from, to }) => ({ from, to, key: entries.key }))].sort((a, b) => a.from - b.from || b.to - a.to) : own;
    const pending = editor.state.field(proposalField, false) ?? [];
    if (!pending.length) return spots;
    // A proposal on an open spot comes before it, since it offers an answer to it.
    return [...pending.map((p) => ({ from: p.from, to: p.to, key: "proposal", id: p.id })), ...spots].sort((a, b) => a.from - b.from || b.to - a.to);
  }

  /**
   * The open spots a document of the list counts: those in its text, without
   * the pending proposals, which no file holds, and without the entries that
   * lack a wanted text, which are known only for the open document. Null when the check ended
   * without a result, "checking" while it runs.
   * @returns {number | null | "checking"}
   */
  function spotsInText() {
    if (!hasDetectors()) return 0;
    const state = spotState();
    return state === "unchecked" ? null : state === "running" ? "checking" : openSpotsIn(editor.state).length;
  }

  /**
   * What the two checks of the text say. They answer apart, and one button shows
   * them: what stands in the way first, since a text that is not well-formed
   * cannot be validated.
   * @typedef {{ state: "ok" | "error" | "unchecked" | "stale" | "busy", label: string }} Facet
   * @type {{ wf: Facet, valid: Facet }}
   */
  const facets = { wf: { state: "busy", label: "" }, valid: { state: "stale", label: "" } };

  /** A running validation holds its button, which stays focusable, since a disabled button drops the focus of the person who pressed it. */
  function holdCheckButton() {
    if (validating > 0 && facets.wf.state === "ok") checkButton.setAttribute("aria-disabled", "true");
    else checkButton.removeAttribute("aria-disabled");
  }

  /** @param {"wf" | "valid"} check @param {Facet["state"]} state @param {string} label */
  function setCheck(check, state, label) {
    facets[check] = { state, label };
    $(`${check}-label`).textContent = label;
    const { wf, valid } = facets;
    const shown = wf.state === "ok" ? valid : wf;
    const { words, tip } = checkWords(wf, valid);
    checkButton.dataset.state = shown.state;
    checkButton.toggleAttribute("data-was-checked", wf.state === "ok" && valid.state === "stale" && !!validation);
    // A running validation keeps its button, unless an edit meanwhile left an error to go to.
    holdCheckButton();
    if ($("check-label").textContent !== words) $("check-label").textContent = words;
    // Before a result the icon says enough, and its tooltip names it; a result stands in words.
    checkButton.toggleAttribute("data-quiet", wf.state === "busy" || (wf.state === "ok" && valid.state === "stale"));
    checkButton.dataset.tip = tip;
    // Not checked has a mark of its own shape, so an icon alone does not show it as an error.
    const icon = shown.state === "ok" ? "#i-ok" : shown.state === "error" ? "#i-error" : shown.state === "unchecked" ? "#i-unchecked" : "#i-validate";
    checkButton.querySelector("use").setAttribute("href", icon);
  }

  /**
   * The label of the check button and its tooltip, which begins with the label
   * because a narrow toolbar may cut it.
   * @param {Facet} wf @param {Facet} valid
   */
  function checkWords(wf, valid) {
    if (wf.state === "busy") return { words: wf.label, tip: `${wf.label}\n${t("check.wellFormedness")}` };
    if (wf.state === "unchecked") return { words: wf.label, tip: `${wf.label}\n${t("check.tryAgain")}` };
    if (wf.state !== "ok") return { words: wf.label, tip: `${wf.label}\n${t("check.goToSpot")}` };
    if (valid.state === "ok") return { words: t("check.valid"), tip: t("check.validTip") };
    if (valid.state === "busy") return { words: valid.label, tip: `${valid.label}\n${t("check.schema")}` };
    if (valid.state === "stale") {
      return validation
        ? { words: t("check.again"), tip: t("check.againTip") }
        : { words: t("check.button"), tip: t("check.buttonTip") };
    }
    return { words: valid.label, tip: `${valid.label}\n${t("check.checkAgain")}` };
  }

  /**
   * Shows the open spots beside the title: how many, and in the tooltip of which kinds.
   * @param {Facet["state"]} state @param {string} label @param {string} [count] @param {string} [kinds]
   */
  function setOpenWork(state, label, count = "", kinds = "") {
    workButton.dataset.state = state;
    $("work-label").textContent = label;
    $("work-count").textContent = count;
    workButton.dataset.tip = `${t("work.next")}\n${kinds || label}`;
    workButton.querySelector("use").setAttribute("href", state === "ok" ? "#i-ok" : state === "unchecked" ? "#i-unchecked" : "#i-task");
  }

  function updateOpenWork() {
    const state = spotState();
    if (state === "unchecked") {
      setOpenWork("unchecked", t("work.unchecked"));
      return;
    }
    if (state === "running") {
      setOpenWork("busy", t("work.checking"));
      return;
    }
    const spots = currentSpots();
    if (!spots.length) {
      setOpenWork("ok", t("work.none"));
      return;
    }
    const entries = wanted();
    const kinds = [...registry.openWork, ...(entries ? [entries] : []), { key: "proposal", label: t("work.proposal") }]
      .map(({ key, label }) => ({ label, count: spots.filter((s) => s.key === key).length }))
      .filter((k) => k.count)
      .map((k) => t("work.kind", { kind: k.label, count: k.count }));
    setOpenWork("stale", t("work.count", { count: spots.length }), t("work.number", { count: spots.length }), kinds.join(", "));
  }

  /** Whether the last validation ran on exactly the doc in the editor and its companions. */
  const validated = () => validation !== null && validation.doc.eq(editor.state.doc) && validation.key === companions.key();
  /**
   * What the automatic phase of the project rules says about the text in the
   * editor, once the schema found nothing: "failed" with an error among its
   * findings, "unchecked" where it gave no answer, else "".
   * @returns {"" | "failed" | "unchecked"}
   */
  function rulesState() {
    if (!automatic || !validated() || validation?.problems.length) return "";
    const answer = validation?.rules;
    if (!answer || !answer.ok) return "unchecked";
    return answer.findings.some((f) => f.severity === "error") ? "failed" : "";
  }
  /** The findings of the automatic phase that are errors, counting the places a finding stands for. */
  function ruleErrors() {
    const answer = validated() ? validation?.rules : null;
    return answer?.ok ? answer.findings.filter((f) => f.severity === "error").reduce((sum, f) => sum + (f.more ?? 1), 0) : 0;
  }
  /**
   * The findings of the automatic phase as messages of the status area, each
   * with its severity, and why it has none: an error where the edition makes
   * the phase decide the acceptance, else a warning.
   * @returns {{ message: string, line: number, column: number, severity: "error" | "warning" }[]}
   */
  function ruleMessages() {
    const answer = validated() ? validation?.rules : null;
    if (!projectRules || !answer) return [];
    if (!answer.ok) return [{ message: t(blocking ? "rules.notChecked" : "rules.notCheckedOpen", { rules: projectRules.slot.label, reason: answer.why }), line: 0, column: 0, severity: blocking ? "error" : "warning" }];
    return answer.findings.map((f) => ({ message: t(f.severity === "error" ? "rules.error" : "rules.warning", { rule: f.rule, message: f.message }), line: f.line, column: 1, severity: f.severity }));
  }
  /** Whether the text in the editor passed every check an acceptance requires: the schema and, where the edition lets it decide, the automatic phase. */
  const passed = () => validated() && !validation?.problems.length && (!blocking || rulesState() === "");

  /**
   * Sends a check request to the parser worker via the delta protocol,
   * retrying once with a full open if the worker restarted and lost state.
   * @param {any} doc @param {string} sep @param {string} key @param {() => void} part @param {boolean} [retried]
   * @returns {Promise<Parsed | null>}
   */
  function requestCheck(doc, sep, key, part, retried = false) {
    /** @type {Promise<import("./lib/worker-client.js").Answer<any>>} */
    let req;
    if (!parserSync.synced) {
      const version = parserSync.takeOpen();
      req = parser.request(
        { kind: "open", version, text: doc.toString(), check: true, hasExternal, acceptance: acceptanceSlot },
        { limit: limits.wellFormed, key, part },
      );
    } else {
      const { fromVersion, version, changes } = parserSync.takeEdit();
      if (changes) parser.request({ kind: "edit", fromVersion, version, changes }, { limit: limits.wellFormed, key: "" });
      req = parser.request(
        { kind: "check", version, hasExternal, acceptance: acceptanceSlot },
        { limit: limits.wellFormed, key, part },
      );
    }
    return req.then((r) => {
      if (!r.ok) {
        if (r.cause === "superseded") return null;
        parserSync.invalidate();
        return makeParsed(doc, sep, { state: "unchecked", why: whyUnchecked(t("check.theCheck"), r), again: true });
      }
      if (r.value?.stale) {
        parserSync.invalidate();
        if (!retried && sameDoc(editor.state.doc, doc)) return requestCheck(doc, sep, key, part, true);
        return null;
      }
      const data = r.value.state === "unchecked" ? { ...r.value, again: false } : r.value;
      return makeParsed(doc, sep, data);
    });
  }

  /**
   * Asks the check worker about the well-formedness, conflicts and references
   * of a document, unless exactly this doc is already asked or answered.
   * @param {any} [doc] CodeMirror Text (or string for legacy callers)
   * @param {string} [key] empty for a request no newer text may take the place of
   * @returns {Promise<Parsed | null>} null when a newer text took its place before it was sent
   */
  function askParser(doc = editor.state.doc, key = "text") {
    if (typeof doc === "string") {
      const text = doc;
      return parser.request({ kind: "wellformed", text }, { limit: limits.wellFormed, key }).then((r) => {
        if (r.ok) return /** @type {Parsed} */ ({ doc: null, text, ...(r.value.state === "unchecked" ? { ...r.value, again: false } : r.value) });
        return r.cause === "superseded" ? null : /** @type {Parsed} */ ({ doc: null, text, state: "unchecked", why: whyUnchecked(t("check.theCheck"), r), again: true });
      });
    }
    if (asking.doc && sameDoc(asking.doc, doc)) return asking.promise;
    const sep = editor.state.lineBreak;
    /** @type {() => void} */
    let tell = () => {};
    const told = new Promise((/** @type {(value: void) => void} */ resolve) => (tell = resolve));
    const promise = requestCheck(doc, sep, key, () => {
      if (sameDoc(editor.state.doc, doc) && !sameDoc(checked.doc, doc)) {
        checked = { doc, wellFormed: true };
        xmlError = null;
      }
      tell();
    }).then((result) => {
      if (doc === openingDoc) openingAnswer = result;
      if (result === null && asking.promise === promise) {
        asking = { doc: null, promise: Promise.resolve(null) };
      }
      return result;
    });
    asking = { doc, promise, told };
    return promise;
  }

  /**
   * The places of the manuscript named so far for a text, by line and column,
   * and the request that still runs for it.
   * @type {{ doc: any, places: Map<string, string>, running: Promise<void> | null }}
   */
  let named = { doc: null, places: new Map(), running: null };
  /** @param {{ line: number, column: number }} point */
  const pointKey = ({ line, column }) => `${line}:${column}`;

  /**
   * Asks the check worker about its copy of the text in the editor, brought
   * up to date first, and once more with the whole text where the copy was lost.
   * @param {any} doc @param {string} kind @param {object} ask @param {boolean} [retried]
   * @returns {Promise<any[] | null>} null without an answer
   */
  async function askCopy(doc, kind, ask, retried = false) {
    /** @type {import("./lib/worker-client.js").Answer<any>} */
    let r;
    if (!parserSync.synced) {
      r = await parser.request({ kind: "open", version: parserSync.takeOpen(), text: doc.toString(), ...ask }, { limit: limits.wellFormed });
    } else {
      const { fromVersion, version, changes } = parserSync.takeEdit();
      if (changes) parser.request({ kind: "edit", fromVersion, version, changes }, { limit: limits.wellFormed });
      r = await parser.request({ kind, version, ...ask }, { limit: limits.wellFormed });
    }
    if (r.ok && Array.isArray(r.value)) return r.value;
    parserSync.invalidate();
    return r.ok && !retried && sameDoc(editor.state.doc, doc) ? askCopy(doc, kind, ask, true) : null;
  }

  /**
   * The places of points, in one request. A request without an answer leaves
   * the points without a place, so the line of the file names them.
   * @param {any} doc @param {{ line: number, column: number }[]} points
   * @returns {Promise<string[]>}
   */
  const requestPlaces = async (doc, points) => (await askCopy(doc, "places", { places: true, view: manuscript, points })) ?? [];

  /**
   * Names the places of points in the text of the editor, asking only for
   * those not yet asked.
   * @param {{ line: number, column: number }[]} points
   * @returns {Promise<void> | null} null where nothing is waited for
   */
  function namePlaces(points) {
    if (!manuscript) return null;
    const doc = editor.state.doc;
    if (!sameDoc(named.doc, doc)) named = { doc, places: new Map(), running: null };
    const known = named;
    const missing = points.filter((p) => p.line > 0 && !known.places.has(pointKey(p))).map(({ line, column }) => ({ line, column }));
    if (missing.length) {
      for (const p of missing) known.places.set(pointKey(p), "");
      const running = Promise.all([known.running, requestPlaces(doc, missing)]).then(([, answer]) => {
        missing.forEach((p, i) => known.places.set(pointKey(p), answer[i] ?? ""));
        if (known.running === running) known.running = null;
      });
      known.running = running;
    }
    return known.running;
  }

  /** The place of a point in the text of the editor as far as it is named, else "". @param {{ line: number, column: number }} point */
  const placeOf = (point) => (manuscript && point.line > 0 && sameDoc(named.doc, editor.state.doc) ? (named.places.get(pointKey(point)) ?? "") : "");

  /** Counts the outcomes shown, so a list that waits for its places gives way to a later one, also to one without a list. */
  let listing = 0;

  /**
   * Shows findings with their places in the manuscript. The list waits for
   * places not yet known, at most for as long as a running check keeps the
   * earlier outcome, and stands with the lines of the file until they come.
   * A report written meanwhile stays.
   * @param {{ message: string, line: number, column: number, severity?: string }[]} items @param {(items: { message: string, line: number, column: number, severity?: string, place?: string }[]) => void} show
   */
  function showPlaced(items, show) {
    const mine = ++listing;
    const list = () => show(manuscript ? items.map((item) => ({ ...item, place: placeOf(item) })) : items);
    const running = namePlaces(items);
    if (!running) {
      list();
      return;
    }
    const doc = editor.state.doc;
    let mark = status.mark?.();
    const step = () => {
      if (mine !== listing || status.mark?.() !== mark || !sameDoc(editor.state.doc, doc)) return;
      list();
      mark = status.mark?.();
    };
    const late = setTimeout(step, BUSY_AFTER);
    running.then(() => {
      clearTimeout(late);
      step();
    });
  }

  /**
   * Checks the text in the editor after an edit, in the workers, and shows the
   * outcome when they have answered and the doc is still the same. Always
   * starts the parser worker before the patterns worker so single-worker
   * interception hits the parser first.
   * @returns {Promise<void>}
   */
  function check() {
    clearTimeout(checkTimer);
    const doc = editor.state.doc;
    const finishWf = startWellFormed(doc);
    const spots = checkSpots(doc);
    return Promise.all([finishWf(spots), spots]).then(() => {});
  }

  /**
   * Checks the text as `check` does and settles as soon as it is known
   * whether it is well-formed, for a step that needs only that: the switch to
   * the text view does not wait for the references of a large text.
   * @returns {Promise<void>}
   */
  async function verdict() {
    const doc = editor.state.doc;
    const done = check();
    if (asking.told && sameDoc(asking.doc, doc)) await Promise.race([asking.told, done]);
    if (wellFormedNow() !== true) await done;
  }

  /** Checks the text after the typing pause, in place of a check an earlier edit scheduled. */
  function schedule() {
    clearTimeout(checkTimer);
    checkTimer = window.setTimeout(check, 300);
  }

  /**
   * Synchronously starts the parser request for `doc` and returns an async
   * function that awaits it alongside `spots` and renders the result.
   * @param {any} doc
   */
  function startWellFormed(doc) {
    if (sameDoc(parsed?.doc, doc)) {
      return async () => {
        render();
      };
    }
    const busy = setTimeout(() => {
      if (!sameDoc(editor.state.doc, doc) || sameDoc(parsed?.doc, doc)) return;
      setCheck("wf", "busy", t("check.running"));
      after.updateDocState();
    }, BUSY_AFTER);
    const pending = askParser(doc);
    return async (/** @type {Promise<void>} */ spots) => {
      const answer = await pending;
      clearTimeout(busy);
      if (!answer || !sameDoc(editor.state.doc, doc) || sameDoc(parsed?.doc, doc)) return;
      parsed = answer;
      // The open spots usually answer in the same moment; one picture of both is shown, unless the patterns take longer.
      await Promise.race([spots, new Promise((resolve) => setTimeout(resolve, BUSY_AFTER))]);
      if (sameDoc(editor.state.doc, doc) && parsed === answer) render();
    };
  }

  /**
   * Whether a step that cannot wait for the worker, the save and the acceptance
   * of a proposal, may take the text in the editor as well-formed: the verdict
   * shown where the worker gave one for exactly this doc, else what the parser
   * of the browser reads.
   * @returns {{ wellFormed: boolean, byBrowser: boolean, ended: boolean }}
   */
  function guardWellFormed() {
    check();
    const shown = wellFormedNow();
    if (shown !== null) return { wellFormed: shown, byBrowser: false, ended: false };
    return {
      wellFormed: !!parseXml(editor.text).doc,
      byBrowser: true,
      ended: !!parsed?.doc.eq(editor.state.doc) && parsed.state === "unchecked",
    };
  }

  /** The message for open spots that were not checked, if that is so for the text in the editor. */
  function spotMessages() {
    spotMessageShown = spotState() === "unchecked";
    return spotMessageShown ? [{ message: t("work.uncheckedWhy", { reason: spotCheck.why }), line: 0, column: 0 }] : [];
  }

  /** The notice of opening, for as long as the doc is the opened one. @param {any} doc */
  const noticeMessages = (doc) => (openingNotice.doc && sameDoc(openingNotice.doc, doc) && !openingNotice.calm ? [{ message: openingNotice.message, line: 0, column: 0 }] : []);

  /**
   * Resolves reference problems from the worker result without parsing the
   * document again on the main thread.
   * @param {Parsed} known @param {import("./faults.js").Texts} texts
   */
  function resolveRefProblems(known, texts) {
    if (known.state !== "ok") return [];
    if (known.references) return known.references;
    if (known.refScan) return resolveReferences(known.refScan, referenceOptions(texts));
    return referenceProblems(texts.doc.toString(), referenceOptions(texts));
  }

  /**
   * Asks about the opened document once more where its check ended without a
   * result, such as by its time limit, once a later text was answered. What
   * was typed since would otherwise pass for a fault of the opened file.
   */
  function askOpenedAgain() {
    if (askedAgain || openingAnswer?.state !== "unchecked" || parsed?.state !== "ok" || sameDoc(parsed.doc, openingDoc)) return;
    askedAgain = true;
    openingAnswer = undefined;
    const doc = openingDoc;
    askParser(doc.toString(), "").then((answer) => {
      if (doc !== openingDoc) return;
      openingAnswer = answer;
      render();
    });
  }

  const texts = () => ({ doc: editor.state.doc, files: companions.files?.() ?? [] });
  /** What the check said about a text, the one in the editor or the opened one; undefined before it answered. @param {any} doc */
  const answerOn = (doc) => (sameDoc(parsed?.doc, doc) ? parsed : doc === openingDoc ? openingAnswer : undefined);
  const faults = createOpenedFaults({
    now: texts,
    readable({ doc, files }) {
      const answer = answerOn(doc);
      if (answer === undefined || (answer?.state === "unchecked" && !askedAgain)) return null;
      if (answer?.state !== "ok" || answer.conflicts?.length) return false;
      // Null while a companion is not answered for, so it is no default.
      return companions.readable ? companions.readable(files) : true;
    },
    read(found) {
      const all = { ...found, opened: true };
      return [...resolveRefProblems(/** @type {Parsed} */ (answerOn(found.doc)), all).filter((problem) => problem.severity !== "info"), ...(companions.faults?.(all) ?? [])];
    },
  });
  /** How often each finding about the companions stood when the document opened, by its message without the numbers, since an edit moves the lines. @type {Map<string, number>} */
  let brought = new Map();
  /** The findings about the companions, marked where the document brought them with it, unless js/faults.js has settled that. */
  function companionFindings() {
    const items = companions.problems();
    const keyOf = (/** @type {{ message: string }} */ item) => item.message.replace(/\d+/g, "#");
    if (sameDoc(openingDoc, editor.state.doc) && !companions.edited?.()) {
      brought = new Map();
      for (const item of items) if (item.inherited === undefined) brought.set(keyOf(item), (brought.get(keyOf(item)) ?? 0) + 1);
    }
    const left = new Map(brought);
    return items.map((item) => {
      if (item.inherited !== undefined) return item;
    const count = left.get(keyOf(item)) ?? 0;
      if (item.urgent || !count) return item;
      left.set(keyOf(item), count - 1);
      return { ...item, inherited: true };
    });
  }

  /**
   * Shows what is known about the text in the editor, which `parsed` describes;
   * facts update only while well-formed.
   */
  function render() {
    const doc = editor.state.doc;
    if (!parsed || !sameDoc(parsed.doc, doc)) return;
    askOpenedAgain();
    faults.settle();
    listing++;
    const isHeld = heldForDoc ? sameDoc(doc, heldForDoc) : false;
    const showStatus = (/** @type {Parameters<typeof status.showMessages>[0]} */ items, summary = "") => {
      const calm = openingNotice.doc && sameDoc(openingNotice.doc, doc) && openingNotice.calm ? openingNotice.message : "";
      if (!isHeld) status.showMessages(items, [calm, summary].filter(Boolean).join(" "));
    };
    // The first edit makes the damage of an opened file one of the text.
    const damaged = sameDoc(openingDoc, doc) ? t("check.openedDamaged", { file: name() }) : "";
    const known = parsed;
    if (!sameDoc(referenceCheck.doc, doc) || referenceCheck.key !== companions.key()) {
      referenceCheck = { doc, key: companions.key(), problems: resolveRefProblems(known, texts()) };
    }
    // A running validation keeps its button.
    if (!validating) {
      if (validation && validated()) {
        const count = validation.problems.length;
        const ruled = rulesState();
        if (count) setCheck("valid", "error", t("check.schemaErrors", { count }));
        else if (ruled === "failed") setCheck("valid", "error", t("check.ruleErrors", { count: ruleErrors() }));
        else if (ruled === "unchecked") setCheck("valid", "unchecked", t("check.notChecked"));
        else setCheck("valid", "ok", t("check.conformant"));
      } else {
        setCheck("valid", "stale", validation ? t("check.validateAgain") : t("check.validate"));
      }
    }
    updateOpenWork();
    after.showMeta();
    const conflicts = known.conflicts ?? [];
    if (known.state === "conflicts" || conflicts.length) {
      checked = { doc, wellFormed: false };
      showConflicts(conflicts, isHeld, damaged);
      after.updateDocState();
      after.updateViewSwitch();
      return;
    }
    if (known.state === "unchecked") {
      // Not checked is neither well-formed nor malformed: no error is marked in the text.
      checked = { doc, wellFormed: null };
      xmlError = null;
      setCheck("wf", "unchecked", t("check.notChecked"));
      const again = known.again ? ` ${t("check.againNote")}` : "";
      showStatus([
        ...noticeMessages(doc),
        { message: `${t("check.wellFormedUnchecked", { reason: known.why ?? "" })}${again}`, line: 0, column: 0 },
        ...spotMessages(),
      ]);
      editor.setProblems([]);
      after.updateDocState();
      after.updateViewSwitch();
      return;
    }
    if (known.state === "error") {
      const error = /** @type {import("./tei.js").XmlError} */ (known.error);
      checked = { doc, wellFormed: false };
      xmlError = error;
      setCheck("wf", "error", error.line ? t("check.errorLine", { line: error.line }) : t("check.notWellFormed"));
      const problem = { message: t("check.notWellFormedWhy", { reason: error.message }), line: error.line, column: error.column };
      showStatus([...noticeMessages(doc), problem, ...companionFindings(), ...spotMessages()], damaged);
      editor.setProblems([problem]);
      after.updateDocState();
      after.updateViewSwitch();
      return;
    }
    const facts = /** @type {HeaderFacts} */ (known.facts);
    checked = { doc, wellFormed: true };
    xmlError = null;
    setCheck("wf", "ok", t("check.wellFormed"));
    const ruleItems = ruleMessages();
    const schemaProblems = validated() ? [...(validation?.problems ?? []), ...ruleItems] : [];
    // Pointers that were not checked are no fault of the text, so their sentence stands in the summary.
    const unchecked = referenceCheck.problems.filter((problem) => problem.severity === "info").map((problem) => problem.message);
    const references = labelledReferences();
    const problems = [...references.filter((problem) => !problem.inherited), ...schemaProblems, ...references.filter((problem) => problem.inherited), ...companionFindings()];
    const schemaValid = validated() && !validation?.problems.length && (!blocking || !ruleItems.some((m) => m.severity === "error"));
    const rulesNote = !automatic || !schemaValid ? "" : !ruleItems.length ? t("rules.passed", { rules: projectRules?.slot.label ?? "" }) : rulesState() === "failed" ? t("rules.foundOpen", { rules: projectRules?.slot.label ?? "" }) : "";
    const passedNote = schemaValid ? [validSummary, rulesNote].filter(Boolean).join(" ") : "";
    const statusItems = [...noticeMessages(doc), ...problems, ...spotMessages()];
    const statusSummary = [passedNote, ...unchecked].filter(Boolean).join(" ");
    // When the check is clean and a refusal message still stands, keep the refusal visible in #xml-status.
    if (!statusItems.length && !passedNote && status.refusalStands?.()) {
      // Check indicator, diagnostics and facts still update below.
    } else {
      showPlaced(statusItems, (items) => showStatus(items, statusSummary));
    }
    editor.setProblems(problems);
    docStatus = known.scopeStatus !== undefined ? known.scopeStatus : storedStatus(known.text, facts);
    statusRead = true;
    statusOf = {
      doc,
      status: docStatus,
      get text() {
        return doc.sliceString(0, doc.length, editor.state.lineBreak);
      },
    };
    after.showFacts(facts);
    after.updateDocState();
    after.updateViewSwitch();
  }

  /** The pointers without a target, each with whether it lacked one in the opened text. */
  const labelledReferences = () => faults.label(referenceCheck.problems.filter((problem) => problem.severity !== "info"));

  /** The key of the text of each conflict marker line. */
  const CONFLICT_PARTS = { start: "conflict.start", middle: "conflict.middle", end: "conflict.end" };

  /**
   * Git conflict markers make the document malformed, but the parser would name
   * them as a cryptic syntax error, so they are explained as two versions instead.
   * @param {{ line: number, kind: "start" | "middle" | "end" }[]} conflicts @param {boolean} isHeld @param {string} damaged the note of a file that opened so, or ""
   */
  function showConflicts(conflicts, isHeld, damaged) {
    const first = conflicts[0].line;
    xmlError = { message: t("conflict.name"), line: first, column: 1 };
    setCheck("wf", "error", t("conflict.line", { line: first }));
    const problems = conflicts.map((c) => ({ message: t(CONFLICT_PARTS[c.kind]), line: c.line, column: 1 }));
    // The report of a save of this text stays and already names the conflict.
    if (!isHeld) status.showMessages(problems, [conflictNote(first), damaged].filter(Boolean).join(" "));
    editor.setProblems(problems);
  }

  /** @param {number} first the line of the first conflict marker */
  const conflictNote = (first) => t("conflict.note", { line: first });

  checkButton.addEventListener("click", async () => {
    if (checkButton.getAttribute("aria-disabled") === "true") return;
    if (facets.wf.state === "ok") {
      runValidation();
      return;
    }
    heldForDoc = null;
    // A check that ended without a result is asked again; a result is shown again.
    if (parsed?.doc.eq(editor.state.doc) && parsed.state === "unchecked") {
      parsed = null;
      asking = { doc: null, promise: Promise.resolve(null) };
      setCheck("wf", "busy", t("check.running"));
    }
    await check();
    if (wellFormedNow() === false && xmlError?.line) editor.jumpTo(xmlError.line, xmlError.column);
  });

  /**
   * Validates the text against the schema of the source and records the result
   * with the exact doc it ran on, so render can show it for as long as the doc is that.
   * @returns {Promise<boolean>} whether the editor text is now known to be valid
   */
  async function runValidation() {
    heldForDoc = null;
    status.clearRefusal?.();
    validating++;
    setCheck("valid", "busy", t("check.running"));
    try {
      // Only a text known to be well-formed is validated.
      await check();
      if (wellFormedNow() !== true) {
        setCheck("valid", "error", t("check.notCheckable"));
        return false;
      }
      const doc = editor.state.doc;
      const text = editor.text;
      const key = companions.key();
      const openedAt = opened();
      const started = performance.now();
      const schema = await schemaReady;
      // The document is validated with its companions in place, and a finding in a companion names its file.
      const placed = companions.inPlace(text);
      const r = await validator.validate(placed.text, schema.url);
      if (!r.ok) {
        setCheck("valid", "unchecked", t("check.notChecked"));
        const waited = Math.round((performance.now() - started) / 100) / 10;
        const what = t("check.against", { schema: schema.label });
        const why = r.cause === "timeout" ? t("check.waited", { what, seconds: waited }) : whyUnchecked(what, r);
        status.showMessages([{ message: t("check.notValidated", { reason: why }), line: 0, column: 0 }]);
        return false;
      }
      /** @type {RulesAnswer} */
      let rulesAnswer = null;
      if (projectRules && automatic && !r.value.length) {
        const answer = await projectRules.checker.run(placed.text, new URL(projectRules.slot.url, document.baseURI).href, automatic.phase);
        rulesAnswer = answer.ok
          ? { ok: true, findings: answer.value.map((f) => locate(f, placed.origin)) }
          : { ok: false, why: whyUnchecked(t("rules.phase", { rules: projectRules.slot.label, phase: automatic.label }), answer) };
      }
      // A result for a document opened meanwhile would only coincide by text.
      if (openedAt === opened()) {
        validation = {
          doc,
          key,
          problems: r.value.map((/** @type {{ message: string, line: number, column: number }} */ p) => locate(p, placed.origin)),
          rules: rulesAnswer,
        };
      }
    } catch (err) {
      setCheck("valid", "error", t("check.checkFailed"));
      status.showMessages([{ message: err instanceof Error ? err.message : String(err), line: 0, column: 0 }]);
      return false;
    } finally {
      validating--;
      holdCheckButton();
    }
    // Shows the result where the doc is still the one validated; another doc is checked first.
    check();
    return passed();
  }

  return {
    check,
    verdict,
    schedule,
    askParser,
    checkSpots,
    guardWellFormed,
    wellFormedNow,
    runValidation,
    setCheck,
    updateOpenWork,
    spotState,
    currentSpots,
    spotsInText,
    /** The places of points of the text in the editor in the manuscript, "" where only the line of the file names one. @param {{ line: number, column: number }[]} points */
    async places(points) {
      await namePlaces(points);
      return points.map(placeOf);
    },
    /**
     * The elements of the text in the editor that may be links (js/linkhistory.js), null without an answer or where the text has changed meanwhile.
     * @param {import("./linkhistory.js").Question} question
     */
    async links(question) {
      const doc = editor.state.doc;
      const found = await askCopy(doc, "links", { question });
      return sameDoc(editor.state.doc, doc) ? found : null;
    },
    /** Records a CodeMirror ChangeSet edit for the worker delta protocol in O(edit). @param {any} changes @param {any} [_beforeDoc] */
    onEdit(changes, _beforeDoc) {
      if (!changes) return;
      parserSync.edit(changes);
      patternSync.edit(changes);
    },
    /** Whether the last validation ran on exactly the doc in the editor and found nothing that blocks an acceptance. */
    valid: passed,
    /** What the automatic phase of the project rules says about the text in the editor, for the working state. */
    rulesState,
    /** Whether the text in the editor is well-formed for the working state: as checked, null where its check ended without a result, else "checking". */
    wellFormedFact: () => {
      const doc = editor.state.doc;
      return sameDoc(checked.doc, doc) ? checked.wellFormed : sameDoc(parsed?.doc, doc) && parsed.state === "unchecked" ? null : "checking";
    },
    /** Why the open spots of the text in the editor were not checked. */
    get spotWhy() {
      return spotCheck.why;
    },
    get parsed() {
      return parsed;
    },
    get xmlError() {
      return xmlError;
    },
    labelledReferences,
    /** Takes what is said about the companions now as brought by the document just opened, before a program around the editor sets unfinished work in. */
    seeBrought: () => void companionFindings(),
    /** Marks what the files say about each other as known or new (js/faults.js). */
    labelFaults: faults.label,
    get docStatus() {
      return docStatus;
    },
    get statusRead() {
      return statusRead;
    },
    get statusOf() {
      return statusOf;
    },
    /** The first change of the text ends the hold of a save's report. */
    release() {
      heldForDoc = null;
    },
    /**
     * Holds the report of a save for the text it is about.
     * @param {string} text @returns {string} the note on conflict markers, or ""
     */
    holdStatus(text) {
      const same = editor.text === text;
      heldForDoc = same ? editor.state.doc : null;
      const conflicts = !same ? [] : parsed?.doc.eq(editor.state.doc) && parsed.conflicts ? parsed.conflicts : conflictMarkers(text);
      return conflicts.length ? conflictNote(conflicts[0].line) : "";
    },
    /**
     * Forgets what the checks knew of the previous document.
     * @param {string} notice what opening found about the file, shown above the findings of its checks until the text changes
     * @param {"ok" | "error"} [level] "ok" for a notice that reports and warns of nothing
     * @param {string} [initialStatus] stored status read from the opened document header before the worker answers
     */
    opening(notice, level = "error", initialStatus = "") {
      parserSync.reset();
      patternSync.reset();
      const doc = editor.state.doc;
      openingDoc = doc;
      openingAnswer = undefined;
      askedAgain = false;
      faults.opening();
      openingNotice = { doc: notice ? doc : null, message: notice, calm: level === "ok" };
      heldForDoc = null;
      status.clearRefusal?.();
      clearTimeout(checkTimer);
      validation = null;
      parsed = null;
      asking = { doc: null, promise: Promise.resolve(null) };
      checked = { doc: null, wellFormed: null };
      xmlError = null;
      docStatus = initialStatus;
      statusRead = false;
      statusOf = { doc: null, status: "", get text() { return null; } };
      referenceCheck = { doc: null, problems: [] };
      spotCheck = { doc: null, actions: null, ok: false, why: "", document: -1 };
      askingSpots = { doc: null, actions: null, document: -1, answer: Promise.resolve(null) };
    },
  };
}
