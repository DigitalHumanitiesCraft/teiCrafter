// The checks of the open text off the main thread and what they show: the
// well-formedness libxml2 reads in the check worker, the open spots the
// patterns of the action registry find in a second instance of that worker,
// the validation against the schema with the automatic phase of the project
// rules of the edition after it, the check and work buttons, and the
// findings in the status area.

import { conflictMarkers } from "./diff.js";
import { proposalField } from "./proposals.js";
import { openSpotsIn, setOpenSpots } from "./spots.js";
import { labelReferenceProblems, parseXml, referenceProblems } from "./tei.js";
import { $ } from "./ui.js";
import { t } from "./labels.js";
import { locate } from "./includes.js";

/**
 * @typedef {{
 *   key: () => unknown,
 *   inPlace: (text: string) => { text: string, origin: (line: number) => { file: string, line: number } },
 *   problems: () => { message: string, line: number, column: number }[],
 * }} Companions the companion documents as the checks see them: `key` is the
 *   same value for as long as their texts stay the same, `inPlace` gives the
 *   document as it is validated and where each of its lines comes from, and
 *   `problems` what their own checks found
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
 * @typedef {{ text: string, state: "ok", facts: HeaderFacts } | { text: string, state: "error", error: import("./tei.js").XmlError } | { text: string, state: "unchecked", why: string, again: boolean }} Parsed
 *   What libxml2 in the check worker said about a text, with the exact text it
 *   was asked for. "unchecked" is a check that ended without a result or a text
 *   beyond what libxml2 reads, with the sentence that says why, and whether
 *   asking again may help; such a text is neither well-formed nor malformed.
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
 *   references: () => import("./tei.js").ReferenceOptions,
 *   companions?: Companions,
 *   opened: () => number,
 *   status: { showMessages: (items: { message: string, line: number, column: number, severity?: string }[], summary?: string) => void },
 *   after: { updateDocState: () => unknown, updateViewSwitch: () => void, showMeta: () => void, showFacts: (facts: HeaderFacts) => void },
 *   projectRules?: { slot: { url: string, label: string, automatic?: { phase: string, label: string }, blocksAcceptance?: boolean }, checker: ReturnType<typeof import("./validate.js").createRulesChecker> } | null,
 *   storedStatus?: (text: string, facts: HeaderFacts) => string,
 * }} options `registry` is the action registry as the composition root keeps
 *   it, `rules` the open work of the edition as the pattern worker receives
 *   it, `references` what the reference check knows of pointers into other
 *   documents, `companions` the companion documents of the open one, `opened`
 *   counts the opened documents, `after` shows what follows from an answer
 *   elsewhere in the interface, `projectRules` the slot of the edition
 *   with the worker that evaluates it, null without one, and `storedStatus`
 *   the stored working state of a well-formed text in the scope of the
 *   edition, by default revisionDesc/@status as the worker read it
 */
export function createChecks({ editor, parser, patterns, validator, schemaReady, limits, registry, rules, references: referenceOptions = () => ({}), companions = ALONE, opened, status, after, projectRules = null, storedStatus = (_text, facts) => facts.status }) {
  /** The phase that runs after a result without schema findings, with its label, or null. */
  const automatic = projectRules?.slot.automatic ?? null;
  /** Whether the automatic phase decides the acceptance. */
  const blocking = projectRules?.slot.blocksAcceptance !== false;
  const checkButton = $("check-button");
  const workButton = $("work-button");

  /** What a valid result says about the schema it was checked against. @param {Awaited<typeof schemaReady>} schema */
  function schemaNote(schema) {
    if (!schema.fallback) return t("check.validAgainst", { schema: schema.label });
    const missing = schema.skipped.length ? t("check.notLoaded", { schemas: schema.skipped.join(", ") }) : t("check.noProjectSchema");
    return `${t("check.validFallback", { schema: schema.label })} ${missing}`;
  }

  /**
   * The last answer of the pattern worker about the open spots, with the exact
   * text and registry it was asked for and the document that was open. The
   * spots themselves are in the editor state (js/spots.js), where they follow
   * the edits until the next answer.
   * @type {{ text: string | null, actions: any[] | null, ok: boolean, why: string, document: number }}
   */
  let spotCheck = { text: null, actions: null, ok: false, why: "", document: -1 };
  /**
   * The request for the open spots of a text, one per text, registry and
   * document, with the answer it ends in: null when a newer text took its place
   * before it was sent. The answer is kept, so a text that returns to the one
   * asked, as after typing and deleting a letter, takes it up then.
   * @typedef {{ text: string | null, actions: any[] | null, document: number, answer: Promise<import("./lib/worker-client.js").Answer<any> | null> }} SpotRequest
   * @type {SpotRequest}
   */
  let askingSpots = { text: null, actions: null, document: -1, answer: Promise.resolve(null) };
  /** Whether the status area names open spots that were not checked, so an answer that changes this shows the messages again. */
  let spotMessageShown = false;

  /** @type {Parsed | null} */
  let parsed = null;
  /** The running or answered request for the well-formedness of a text, one per text. @type {{ text: string | null, promise: Promise<Parsed | null> }} */
  let asking = { text: null, promise: Promise.resolve(null) };
  /**
   * What the interface shows as the outcome of the last check, with the exact
   * text it holds for: well-formed, not well-formed (a Git conflict included),
   * or null for a check without a result. Any other text is not checked.
   * @type {{ text: string | null, wellFormed: boolean | null }}
   */
  let checked = { text: null, wellFormed: null };
  /** Whether the text in the editor is well-formed: true or false as checked for exactly this text, else null. */
  const wellFormedNow = () => (checked.text === editor.text ? checked.wellFormed : null);
  /** The error of the last check that found one, for the jump to it and the refusal of the text view. @type {import("./tei.js").XmlError | null} */
  let xmlError = null;
  /** @type {{ text: string | null, key?: unknown, problems: ReturnType<typeof referenceProblems> }} */
  let referenceCheck = { text: null, problems: [] };
  /** @type {ReturnType<typeof referenceProblems>} */
  let openingReferenceProblems = [];
  /** What opening found about the file, such as mixed line endings, with the opened text it holds for. @type {{ text: string | null, message: string }} */
  let openingNotice = { text: /** @type {string | null} */ (null), message: "", calm: false };
  let checkTimer = 0;
  /**
   * The text a save reported on; the outcome of a check of the same text does
   * not replace that report. The first change of the text ends the hold for
   * good, so undoing back to the saved text shows what holds for it.
   * @type {string | null}
   */
  let heldFor = null;

  /**
   * The last schema validation with the exact text it ran on, and the answer
   * of the automatic phase of the project rules for that text: null where the
   * phase did not run, because the edition has none or the schema found
   * something, else its findings or why it has none.
   * @typedef {{ ok: true, findings: import("./schematron.js").Finding[] } | { ok: false, why: string } | null} RulesAnswer
   * @type {{ text: string, key?: unknown, problems: { message: string, line: number, column: number }[], rules: RulesAnswer } | null}
   */
  let validation = null;
  /** How many validations run; while one does, the other checks leave its button alone. An acceptance validates on its own, also beside one the person started. */
  let validating = 0;
  /** The sentence a valid result shows, set once the schema is chosen. */
  let validSummary = t("check.validSentence");
  schemaReady.then((schema) => (validSummary = schemaNote(schema))).catch(() => {});
  /** revisionDesc/@status of the last well-formed parse. */
  let docStatus = "";
  /** Whether a check has read the status of the open document, so `docStatus` is an answer and not the reset of opening. */
  let statusRead = false;
  /** The status of the last well-formed parse with the text it was read from. */
  let statusOf = { text: /** @type {string | null} */ (null), status: "" };

  /**
   * What is known about the open spots of the text in the editor: "ok" when
   * the worker answered for exactly this text, "unchecked" when its check
   * ended without a result, else "running", since every text is checked after
   * the typing pause. The spots of an earlier text that followed the edits are
   * no count of this one.
   */
  function spotState() {
    if (spotCheck.text === editor.docText() && spotCheck.actions === registry.data) return spotCheck.ok ? "ok" : "unchecked";
    return "running";
  }

  /**
   * Asks the pattern worker for the open spots of a text, unless exactly this
   * text is asked or answered in this document, and applies the answer when
   * the text in the editor is the one asked, also when it returns to it later.
   * @param {string} text the text as the editor addresses it, since the spots are positions in it
   * @returns {Promise<void>}
   */
  function checkSpots(text) {
    if (askingSpots.text !== text || askingSpots.actions !== registry.data || askingSpots.document !== opened()) {
      const sent = registry.data;
      /** @type {SpotRequest} */
      const request = {
        text,
        actions: sent,
        document: opened(),
        answer: patterns.request({ kind: "spots", text, actions: sent, rules }, { limit: limits.patterns, key: "spots" }).then((r) => (!r.ok && r.cause === "superseded" ? null : r)),
      };
      // A request is superseded only by a newer one, which has taken its place here by then, so a text that returns is asked again.
      askingSpots = request;
      // The button keeps the outcome of the earlier text through a short check, as the one of well-formedness does.
      setTimeout(() => {
        if (askingSpots !== request || editor.docText() !== text || spotState() !== "running") return;
        updateOpenWork();
        after.updateDocState();
      }, BUSY_AFTER);
    }
    const request = askingSpots;
    return request.answer.then((r) => applySpots(request, r));
  }

  /**
   * Shows the answer of a request for the open spots, only while the editor
   * holds the text, registry and document it was asked for: the spots are
   * positions in that text and would land elsewhere in another.
   * @param {SpotRequest} request @param {import("./lib/worker-client.js").Answer<any> | null} r
   */
  function applySpots(request, r) {
    if (!r || request.document !== opened() || request.actions !== registry.data || editor.docText() !== request.text) return;
    spotCheck = { text: request.text, actions: request.actions, ok: r.ok, why: r.ok ? "" : whyUnchecked(patternCheck(r), r), document: request.document };
    if (r.ok) {
      const now = openSpotsIn(editor.state);
      /** @type {import("./spots.js").Spot[]} */
      const found = r.value;
      // The text view is built again only when the spots are others than the ones that followed the edits.
      if (found.length !== now.length || found.some((s, i) => s.from !== now[i].from || s.to !== now[i].to || s.key !== now[i].key)) editor.dispatch({ effects: setOpenSpots.of(found) });
    }
    updateOpenWork();
    if (parsed?.text !== editor.text) {
      after.updateDocState();
      return;
    }
    if (!r.ok || spotMessageShown) render();
    else after.updateDocState();
  }

  /** Open spots of the document, pending proposals among them, in document order. */
  function currentSpots() {
    const spots = openSpotsIn(editor.state);
    const pending = editor.state.field(proposalField, false) ?? [];
    if (!pending.length) return spots;
    return [...spots, ...pending.map((p) => ({ from: p.from, to: p.to, key: "proposal" }))].sort((a, b) => a.from - b.from || b.to - a.to);
  }

  /**
   * The open spots a document of the list counts: those in its text, without
   * the pending proposals, which no file holds. Null when the check ended
   * without a result, "checking" while it runs.
   * @returns {number | null | "checking"}
   */
  function spotsInText() {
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
    checkButton.disabled = validating > 0 && wf.state === "ok";
    if ($("check-label").textContent !== words) $("check-label").textContent = words;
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
    const kinds = [...registry.openWork, { key: "proposal", label: t("work.proposal") }]
      .map(({ key, label }) => ({ label, count: spots.filter((s) => s.key === key).length }))
      .filter((k) => k.count)
      .map((k) => t("work.kind", { kind: k.label, count: k.count }));
    setOpenWork("stale", t("work.count", { count: spots.length }), t("work.number", { count: spots.length }), kinds.join(", "));
  }

  /** Whether the last validation ran on exactly the text in the editor. */
  const validated = () => validation !== null && validation.text === editor.text && validation.key === companions.key();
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
   * Asks the check worker about the well-formedness of a text, unless exactly
   * this text is asked or answered.
   * @param {string} text @param {string} [key] empty for a request no newer text may take the place of
   * @returns {Promise<Parsed | null>} null when a newer text took its place before it was sent
   */
  function askParser(text, key = "text") {
    if (asking.text === text) return asking.promise;
    const promise = parser.request({ kind: "wellformed", text }, { limit: limits.wellFormed, key }).then((r) => {
      // js/wellformed.js decides from the codes of libxml2 which answers are a limit of the check rather than a fault of the text.
      if (r.ok) return /** @type {Parsed} */ (r.value.state === "unchecked" ? { text, ...r.value, again: false } : { text, ...r.value });
      return r.cause === "superseded" ? null : /** @type {Parsed} */ ({ text, state: "unchecked", why: whyUnchecked(t("check.theCheck"), r), again: true });
    });
    asking = { text, promise };
    return promise;
  }

  /**
   * Checks the text in the editor after an edit, in the workers, and shows the
   * outcome when they have answered and the text is still the same. Until then
   * the interface shows the outcome of the earlier text, as during the typing
   * pause, and decides nothing on it.
   * @returns {Promise<void>} settled when the outcome for this text is shown, a
   *   newer text has taken its place, or the time limits have passed
   */
  function check() {
    clearTimeout(checkTimer);
    const text = editor.text;
    const spots = checkSpots(editor.docText());
    return Promise.all([checkWellFormed(text, spots), spots]).then(() => {});
  }

  /** Checks the text after the typing pause, in place of a check an earlier edit scheduled. */
  function schedule() {
    clearTimeout(checkTimer);
    checkTimer = window.setTimeout(check, 300);
  }

  /** @param {string} text @param {Promise<void>} spots the request for the open spots of the same text */
  async function checkWellFormed(text, spots) {
    // A text already read is shown again, as after an undo back to it.
    if (parsed?.text === text) {
      render();
      return;
    }
    const busy = setTimeout(() => {
      if (editor.text !== text || parsed?.text === text) return;
      setCheck("wf", "busy", t("check.running"));
      after.updateDocState();
    }, BUSY_AFTER);
    const answer = await askParser(text);
    clearTimeout(busy);
    // Another request for this text, such as the one of opening, answered first; what it showed stays.
    if (!answer || editor.text !== text || parsed?.text === text) return;
    parsed = answer;
    // The open spots usually answer in the same moment; one picture of both is shown, unless the patterns take longer.
    await Promise.race([spots, new Promise((resolve) => setTimeout(resolve, BUSY_AFTER))]);
    if (editor.text === text && parsed === answer) render();
  }

  /**
   * Whether a step that cannot wait for the worker, the save and the acceptance
   * of a proposal, may take the text in the editor as well-formed: the verdict
   * shown where the worker gave one for exactly this text, else what the parser
   * of the browser reads. That reading guards this step alone. It is never
   * shown, never opens the text view and never makes a document acceptable,
   * since only libxml2 in the worker decides what is shown. The check of this
   * text starts now, without waiting for the typing pause. `ended` says that
   * the worker's check of this text ended without a result, rather than that it
   * has not answered yet.
   * @returns {{ wellFormed: boolean, byBrowser: boolean, ended: boolean }}
   */
  function guardWellFormed() {
    check();
    const shown = wellFormedNow();
    if (shown !== null) return { wellFormed: shown, byBrowser: false, ended: false };
    return { wellFormed: !!parseXml(editor.text).doc, byBrowser: true, ended: parsed?.text === editor.text && parsed.state === "unchecked" };
  }

  /** The message for open spots that were not checked, if that is so for the text in the editor. */
  function spotMessages() {
    spotMessageShown = spotState() === "unchecked";
    return spotMessageShown ? [{ message: t("work.uncheckedWhy", { reason: spotCheck.why }), line: 0, column: 0 }] : [];
  }

  /** The notice of opening, for as long as the text is the opened one. @param {string} text */
  const noticeMessages = (text) => (openingNotice.text === text && !openingNotice.calm ? [{ message: openingNotice.message, line: 0, column: 0 }] : []);

  /**
   * Shows what is known about the text in the editor, which `parsed` describes;
   * facts update only while well-formed. A validation result applies to the
   * exact text it ran on: an edit makes it stale, and undoing back to that text
   * brings it back.
   */
  function render() {
    const text = editor.text;
    if (parsed?.text !== text) return;
    // What a save reported about this text stays until the text changes or the person asks a check again.
    // A calm notice, such as what making a new document found, leads the summary instead of the list of problems.
    const showStatus = (/** @type {Parameters<typeof status.showMessages>[0]} */ items, summary = "") => {
      const calm = openingNotice.text === text && openingNotice.calm ? openingNotice.message : "";
      if (heldFor !== text) status.showMessages(items, [calm, summary].filter(Boolean).join(" "));
    };
    const known = parsed;
    if (referenceCheck.text !== text || referenceCheck.key !== companions.key()) referenceCheck = { text, key: companions.key(), problems: known.state === "ok" ? referenceProblems(text, referenceOptions()) : [] };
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
    const conflicts = conflictMarkers(text);
    if (conflicts.length) {
      checked = { text, wellFormed: false };
      showConflicts(conflicts);
      after.updateDocState();
      after.updateViewSwitch();
      return;
    }
    if (known.state === "unchecked") {
      // Not checked is neither well-formed nor malformed: no error is marked in the text.
      checked = { text, wellFormed: null };
      xmlError = null;
      setCheck("wf", "unchecked", t("check.notChecked"));
      const again = known.again ? ` ${t("check.againNote")}` : "";
      showStatus([
        ...noticeMessages(text),
        { message: `${t("check.wellFormedUnchecked", { reason: known.why })}${again}`, line: 0, column: 0 },
        ...spotMessages(),
      ]);
      editor.setProblems([]);
      after.updateDocState();
      after.updateViewSwitch();
      return;
    }
    if (known.state === "error") {
      const { error } = known;
      checked = { text, wellFormed: false };
      xmlError = error;
      setCheck("wf", "error", error.line ? t("check.errorLine", { line: error.line }) : t("check.notWellFormed"));
      const problem = { message: t("check.notWellFormedWhy", { reason: error.message }), line: error.line, column: error.column };
      showStatus([...noticeMessages(text), problem, ...companions.problems(), ...spotMessages()]);
      editor.setProblems([problem]);
      after.updateDocState();
      after.updateViewSwitch();
      return;
    }
    checked = { text, wellFormed: true };
    xmlError = null;
    setCheck("wf", "ok", t("check.wellFormed"));
    const ruleItems = ruleMessages();
    const schemaProblems = validated() ? [...(validation?.problems ?? []), ...ruleItems] : [];
    // Pointers that were not checked are no fault of the text, so their sentence stands in the summary.
    const unchecked = referenceCheck.problems.filter((problem) => problem.severity === "info").map((problem) => problem.message);
    const references = labelReferenceProblems(referenceCheck.problems.filter((problem) => problem.severity !== "info"), openingReferenceProblems);
    const problems = [...references.filter((problem) => !problem.inherited), ...schemaProblems, ...references.filter((problem) => problem.inherited), ...companions.problems()];
    // A text the schema finds nothing in keeps its sentence beside warnings of the rules and beside findings the edition does not require for acceptance.
    const schemaValid = validated() && !validation?.problems.length && (!blocking || !ruleItems.some((m) => m.severity === "error"));
    const rulesNote = !automatic || !schemaValid ? "" : !ruleItems.length ? t("rules.passed", { rules: projectRules?.slot.label ?? "" }) : rulesState() === "failed" ? t("rules.foundOpen", { rules: projectRules?.slot.label ?? "" }) : "";
    const passed = schemaValid ? [validSummary, rulesNote].filter(Boolean).join(" ") : "";
    showStatus([...noticeMessages(text), ...problems, ...spotMessages()], [passed, ...unchecked].filter(Boolean).join(" "));
    editor.setProblems(problems);
    docStatus = storedStatus(text, known.facts);
    statusRead = true;
    statusOf = { text, status: docStatus };
    after.showFacts(known.facts);
    after.updateDocState();
    after.updateViewSwitch();
  }

  /** The key of the text of each conflict marker line. */
  const CONFLICT_PARTS = { start: "conflict.start", middle: "conflict.middle", end: "conflict.end" };

  /**
   * Git conflict markers make the document malformed, but the parser would name
   * them as a cryptic syntax error, so they are explained as two versions instead.
   * @param {{ line: number, kind: "start" | "middle" | "end" }[]} conflicts
   */
  function showConflicts(conflicts) {
    const first = conflicts[0].line;
    xmlError = { message: t("conflict.name"), line: first, column: 1 };
    setCheck("wf", "error", t("conflict.line", { line: first }));
    const problems = conflicts.map((c) => ({ message: t(CONFLICT_PARTS[c.kind]), line: c.line, column: 1 }));
    // The report of a save of this text stays and already names the conflict.
    if (heldFor !== editor.text) status.showMessages(problems, conflictNote(first));
    editor.setProblems(problems);
  }

  /** @param {number} first the line of the first conflict marker */
  const conflictNote = (first) =>
    t("conflict.note", { line: first });

  checkButton.addEventListener("click", async () => {
    if (facets.wf.state === "ok") {
      runValidation();
      return;
    }
    heldFor = null;
    // A check that ended without a result is asked again; a result is shown again.
    if (parsed?.text === editor.text && parsed.state === "unchecked") {
      parsed = null;
      asking = { text: null, promise: Promise.resolve(null) };
      setCheck("wf", "busy", t("check.running"));
    }
    await check();
    if (wellFormedNow() === false && xmlError?.line) editor.jumpTo(xmlError.line, xmlError.column);
  });

  /**
   * Validates the text against the schema of the source and records the result with the exact
   * text it ran on, so render can show it for as long as the text is that.
   * @returns {Promise<boolean>} whether the editor text is now known to be valid
   */
  async function runValidation() {
    heldFor = null;
    validating++;
    setCheck("valid", "busy", t("check.running"));
    try {
      // Only a text known to be well-formed is validated.
      await check();
      if (wellFormedNow() !== true) {
        setCheck("valid", "error", t("check.notCheckable"));
        return false;
      }
      const text = editor.text;
      const key = companions.key();
      const openedAt = opened();
      const started = performance.now();
      const schema = await schemaReady;
      // The document is validated with its companions in place, and a finding in a companion names its file.
      const placed = companions.inPlace(text);
      const r = await validator.validate(placed.text, schema.url);
      if (!r.ok) {
        // Not validated is not invalid: the document keeps counting as not validated.
        setCheck("valid", "unchecked", t("check.notChecked"));
        // The validation may have waited behind the preparation of the schema in the same worker, each step under its own limit, so the time named is the one that passed.
        const waited = Math.round((performance.now() - started) / 100) / 10;
        const what = t("check.against", { schema: schema.label });
        const why = r.cause === "timeout" ? t("check.waited", { what, seconds: waited }) : whyUnchecked(what, r);
        status.showMessages([{ message: t("check.notValidated", { reason: why }), line: 0, column: 0 }]);
        return false;
      }
      // The automatic phase of the project rules belongs to the same text and runs only where the schema found nothing.
      /** @type {RulesAnswer} */
      let rules = null;
      if (projectRules && automatic && !r.value.length) {
        // The rules read the document with its companions in place, as the schema does, so a rule can relate the files.
        const answer = await projectRules.checker.run(placed.text, new URL(projectRules.slot.url, document.baseURI).href, automatic.phase);
        rules = answer.ok ? { ok: true, findings: answer.value.map((f) => locate(f, placed.origin)) } : { ok: false, why: whyUnchecked(t("rules.phase", { rules: projectRules.slot.label, phase: automatic.label }), answer) };
      }
      // A result for a document opened meanwhile would only coincide by text.
      if (openedAt === opened()) validation = { text, key, problems: r.value.map((/** @type {{ message: string, line: number, column: number }} */ p) => locate(p, placed.origin)), rules };
    } catch (err) {
      setCheck("valid", "error", t("check.checkFailed"));
      status.showMessages([{ message: err instanceof Error ? err.message : String(err), line: 0, column: 0 }]);
      return false;
    } finally {
      validating--;
      checkButton.disabled = validating > 0 && facets.wf.state === "ok";
    }
    // Shows the result where the text is still the one validated; another text is checked first.
    check();
    return passed();
  }

  return {
    check,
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
    /** Whether the last validation ran on exactly the text in the editor and found nothing that blocks an acceptance. */
    valid: passed,
    /** What the automatic phase of the project rules says about the text in the editor, for the working state. */
    rulesState,
    /** Whether the text in the editor is well-formed for the working state: as checked, null where its check ended without a result, else "checking". */
    wellFormedFact: () => {
      const text = editor.text;
      return checked.text === text ? checked.wellFormed : parsed?.text === text && parsed.state === "unchecked" ? null : "checking";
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
    /** The reference findings of the last text the checks read. */
    get referenceProblems() {
      return referenceCheck.problems;
    },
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
      heldFor = null;
    },
    /**
     * Holds the report of a save for the text it is about. A report about a
     * text the editor no longer holds is never held, also not when an undo
     * returns to that text. Git conflict markers hold for the saved text as
     * well, so the report of its save names them, as part of its message.
     * @param {string} text @returns {string} the note on conflict markers, or ""
     */
    holdStatus(text) {
      heldFor = editor.text === text ? text : null;
      const conflicts = heldFor === null ? [] : conflictMarkers(text);
      return conflicts.length ? conflictNote(conflicts[0].line) : "";
    },
    /**
     * Forgets what the checks knew of the previous document.
     * @param {string} notice what opening found about the file, shown above the findings of its checks until the text changes
     * @param {"ok" | "error"} [level] "ok" for a notice that reports and warns of nothing
     */
    opening(notice, level = "error") {
      openingNotice = { text: notice ? editor.text : null, message: notice, calm: level === "ok" };
      heldFor = null;
      // The check of the new text follows; the one the edit scheduled is redundant.
      clearTimeout(checkTimer);
      validation = null;
      // Title and state of the previous document must not survive a new one that
      // is not well-formed; the parse below sets them when it can.
      docStatus = "";
      statusRead = false;
      openingReferenceProblems = [];
      // Nothing is known about this text yet, and the buttons say so. The open
      // spots of an earlier document are positions in another text, also where
      // the two texts are equal.
      spotCheck = { text: null, actions: null, ok: false, why: "", document: -1 };
    },
    /** Reads the references of the opened text, which later findings are compared with. @param {string} text */
    openedReferences(text) {
      referenceCheck = { text, key: companions.key(), problems: referenceProblems(text, referenceOptions()) };
      openingReferenceProblems = referenceCheck.problems;
    },
  };
}
