// Working state and acceptance of the open document: the badge that names the
// state and the button that accepts a document ready for it. Saving stays
// possible in every state. Who accepted is left to the editorial rules of the
// edition.

import { declarationEdits } from "./proposals.js";
import { t } from "./labels.js";
import { applyChecked, localDate } from "./savepath.js";
import { WHOLE } from "./scope.js";
import { workingState } from "./state.js";
import { $, sameDoc } from "./ui.js";

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   checks: ReturnType<typeof import("./checks.js").createChecks>,
 *   pseudonym: ReturnType<typeof import("./pseudonym.js").createPseudonym>,
 *   editorRecord: any,
 *   product: string,
 *   rulesLabel: string,
 *   schemaReady: ReturnType<typeof import("./validate.js").chooseSchema>,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 *   onState: () => void,
 *   others?: () => string,
 *   othersDocs?: () => readonly { name: string, doc: any }[],
 *   othersOpen?: () => number,
 *   scope?: import("./scope.js").Scope,
 * }} options `editorRecord` declares the editor an acceptance names,
 *   `rulesLabel` the project rules, `onState` hears of every answer of a
 *   check, which passes the working state, `others` gives the texts of the
 *   companion documents as one string, `othersDocs` their persistent Text
 *   references for O(1) comparison, `othersOpen` counts the findings in them
 *   that stand against an acceptance, and `scope` is that of the working state,
 *   the whole document or each of its divisions
 */
export function createAcceptance({ editor, checks, pseudonym, editorRecord, product, rulesLabel, schemaReady, report, onState, others = () => "", othersDocs = () => [], othersOpen = () => 0, scope = WHOLE }) {
  /** Persistent Text reference at acceptance, for O(1) dirty/acceptance checks. @type {any} */
  let acceptedDoc = null;
  /** Fallback accepted text when set via acceptedText string directly. @type {string | null} */
  let acceptedTextFallback = null;
  /** Companion Text references at acceptance. @type {readonly { name: string, doc: any }[]} */
  let acceptedOthersDocs = [];
  /** Fallback companions string when othersDocs is unused. */
  let acceptedOthers = "";
  /** Cached withdrawalBlocked check for an edited approved doc. */
  let withdrawalMemo = { doc: /** @type {any} */ (null), blocked: false };

  /** Whether two companion doc lists hold the same documents. @param {readonly { name: string, doc: any }[]} a @param {readonly { name: string, doc: any }[]} b */
  const sameOthers = (a, b) => a.length === b.length && a.every((c, i) => c.name === b[i].name && sameDoc(c.doc, b[i].doc));

  const acceptance = {
    /** Persistent Text reference at acceptance, for O(1) checks; setting it snapshots companions. */
    get acceptedDoc() {
      return acceptedDoc;
    },
    set acceptedDoc(doc) {
      acceptedDoc = doc;
      acceptedTextFallback = null;
      acceptedOthersDocs = othersDocs();
      acceptedOthers = acceptedOthersDocs.length ? "" : others();
    },
    /** The text at acceptance, so a later edit shows as a change after acceptance; setting it records the companions with it. */
    get acceptedText() {
      if (acceptedDoc) return acceptedDoc.sliceString(0, acceptedDoc.length, editor.state.lineBreak);
      return acceptedTextFallback;
    },
    set acceptedText(text) {
      acceptedDoc = null;
      acceptedTextFallback = text;
      acceptedOthersDocs = othersDocs();
      acceptedOthers = acceptedOthersDocs.length ? "" : others();
    },
    /** Whether the document and its companions are the texts accepted; O(1) via Text.eq(). */
    covers: () => {
      const docMatch = acceptedDoc ? sameDoc(editor.state.doc, acceptedDoc) : acceptedTextFallback !== null && editor.text === acceptedTextFallback;
      if (!docMatch) return false;
      const nowDocs = othersDocs();
      return nowDocs.length || acceptedOthersDocs.length ? sameOthers(nowDocs, acceptedOthersDocs) : others() === acceptedOthers;
    },
    /**
     * Whether the last save could not write the withdrawal of an acceptance, so
     * the file keeps it; the working state shows this until a save writes the
     * withdrawal, an acceptance is given or another document is opened.
     */
    withdrawalRefused: false,
    /** The opened doc/text and the status its file records as the header reads it, which the badge shows until the first check of that doc answers. */
    openedState: { doc: /** @type {any} */ (null), text: /** @type {string | null} */ (null), status: "" },
    updateDocState,
  };

  function updateDocState() {
    // Every answer of a check passes here.
    onState();
    // A text that claims an acceptance and is not exactly the text accepted counts as changed since, as after an undo past a withdrawal.
    const changedSinceAcceptance = checks.docStatus === "approved" && !acceptance.covers();
    // A check that runs is named as running, and a check that ended without a result as not checked; neither has a count.
    const spots = checks.spotState();
    const doc = editor.state.doc;
    const sameOpened = acceptance.openedState.doc
      ? sameDoc(doc, acceptance.openedState.doc)
      : acceptance.openedState.text !== null && editor.text === acceptance.openedState.text;
    const parsedCurrent = checks.parsed?.doc ? sameDoc(doc, checks.parsed.doc) : false;
    let withdrawalBlocked = false;
    if (changedSinceAcceptance) {
      if (acceptance.withdrawalRefused) withdrawalBlocked = true;
      else {
        if (withdrawalMemo.doc !== doc) withdrawalMemo = { doc, blocked: !!scope.withdrawal(editor.docText(), { date: localDate(), note: "" }).reason };
        withdrawalBlocked = withdrawalMemo.blocked;
      }
    }
    const facts = workingState({
      wellFormed: checks.wellFormedFact(),
      valid: checks.valid(),
      rules: checks.rulesState(),
      open: spots === "ok" ? checks.currentSpots().length + checks.referenceProblems.filter((problem) => problem.severity === "error").length + othersOpen() : spots === "running" ? "checking" : null,
      status: checks.docStatus,
      // The opened file, unedited, keeps the state it records while its first check runs.
      recorded: sameOpened && !parsedCurrent ? acceptance.openedState.status : "",
      changedSinceAcceptance,
      // Saving would keep the acceptance, or a save already kept it, so the state shows what the file says.
      withdrawalBlocked,
    });
    $("doc-state").dataset.state = facts.state;
    $("doc-state-label").textContent = facts.label;
    $("doc-state-detail").textContent = facts.detail;
    $("accept").hidden = facts.state !== "ready";
    return facts;
  }

  $("accept").addEventListener("click", async () => {
    // An acceptance records its editor, so the first one without a code asks for it.
    if (!(await pseudonym.codeSettled("accept"))) return;
    // The pending check runs first: an edit inside the debounce interval must
    // not be accepted on the strength of a validation of the earlier text.
    await checks.check();
    const before = updateDocState();
    if (before.state !== "ready") {
      report("error", t("accept.notAccepted", { reason: before.detail ? `${before.label}, ${before.detail}` : before.label }));
      return;
    }
    const text = editor.docText();
    const who = pseudonym.code ? editorRecord.id(pseudonym.code) : undefined;
    const { edits, reason, targets } = scope.acceptance(text, { date: localDate(), note: t("accept.note", { product }), who });
    if (!edits.length) {
      report("error", t("accept.notAccepted", { reason: reason || t("accept.noPlace") }));
      return;
    }
    // The record names its editor, so the editor is declared in the same step.
    const declared = who ? declarationEdits(text, [{ id: who, xml: editorRecord.xml(pseudonym.code) }]) : { edits: [], reason: "" };
    if (declared.reason) {
      report("error", t("accept.whoRefused", { who, reason: declared.reason }));
      return;
    }
    // One transaction, so one undo takes the whole acceptance back, and only once a parser confirms it.
    const problem = applyChecked(editor, [...edits, ...declared.edits], { wasWellFormed: true, pointers: [...(who ? [who] : []), ...targets], status: "approved", scope });
    if (problem) {
      report("error", t("accept.checkFailed", { problem }));
      return;
    }
    checks.check();
    acceptance.acceptedDoc = editor.state.doc;
    acceptance.withdrawalRefused = false;
    updateDocState();
    report("ok", t("accept.done"));
    // Only the header changed; validating again shows the accepted text as valid.
    // An edition may accept a text its project rules find something in; the report then says so.
    if (!(await checks.runValidation())) report("error", t("accept.doneInvalid"));
    else if (checks.rulesState()) report("ok", t("accept.doneRules", { schema: (await schemaReady).label, rules: rulesLabel }));
    else report("ok", t("accept.doneValid", { schema: (await schemaReady).label }));
  });

  return acceptance;
}
