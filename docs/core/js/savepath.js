// What a save writes beyond the text of the person: the programmatic edits
// (editor record, role declaration, withdrawal of an acceptance) planned on
// the text and checked before they are written, and the state the
// confirmation names. js/files.js writes the planned text.

import { declarationEdits } from "./proposals.js";
import { scannedFacts, withdrawalEdits, workChangeEdits, writeProblem } from "./state.js";
import { parseXml } from "./tei.js";
import { t } from "./labels.js";

const XML_NS = "http://www.w3.org/XML/1998/namespace";
const TEI_NS = "http://www.tei-c.org/ns/1.0";

/** @typedef {ReturnType<typeof import("./editor.js").createEditor>} Editor */

/**
 * What a reader that did not plan the programmatic edits finds in a text: the
 * parser of the browser where it accepts the text, else the scanner with
 * decoded values, so a check does not depend on the person's text being
 * well-formed.
 * @param {string} text
 * @returns {import("./state.js").Facts}
 */
function factsOf(text) {
  const { doc } = parseXml(text);
  if (!doc) return scannedFacts(text);
  /** @type {Map<string, number>} */
  const ids = new Map();
  for (const el of doc.getElementsByTagName("*")) {
    const id = el.getAttributeNS(XML_NS, "id");
    if (id !== null) ids.set(id, (ids.get(id) ?? 0) + 1);
  }
  const header = doc.getElementsByTagNameNS(TEI_NS, "teiHeader")[0];
  const desc = header ? [...header.children].find((el) => el.localName === "revisionDesc" && el.namespaceURI === TEI_NS) : null;
  return { wellFormed: true, ids, status: desc?.getAttribute("status") ?? "" };
}

/**
 * Plans programmatic edits on the current state, without applying them, and
 * checks the planned text.
 * @param {Editor} editor
 * @param {{ from: number, to: number, insert: string }[]} edits
 * @param {{ wasWellFormed: boolean, pointers?: string[], status?: string }} expected
 * @param {any[]} [effects] state effects the transaction carries
 * @returns {{ plan: ReturnType<Editor["plan"]>, problem: string }} the plan and why it must not be applied, or ""
 */
export function checkedPlan(editor, edits, expected, effects = []) {
  const plan = editor.plan([...edits].sort((a, b) => a.from - b.from), effects);
  return { plan, problem: writeProblem(factsOf(plan.text), expected) };
}

/**
 * Applies programmatic edits as one undo step only when the planned text
 * passes the check; otherwise nothing is applied.
 * @param {Editor} editor
 * @param {{ from: number, to: number, insert: string }[]} edits
 * @param {{ wasWellFormed: boolean, pointers?: string[], status?: string }} expected
 * @param {any[]} [effects] state effects the transaction carries, such as the proposal it decides
 * @returns {string} why nothing was applied, or ""
 */
export function applyChecked(editor, edits, expected, effects = []) {
  const { plan, problem } = checkedPlan(editor, edits, expected, effects);
  if (!problem) plan.apply();
  return problem;
}

/** Today in the local calendar, so an acceptance after midnight is not dated the day before. */
export function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * @param {{
 *   editor: Editor,
 *   checks: ReturnType<typeof import("./checks.js").createChecks>,
 *   acceptance: ReturnType<typeof import("./acceptance.js").createAcceptance>,
 *   pseudonym: ReturnType<typeof import("./pseudonym.js").createPseudonym>,
 *   editorRecord: any,
 * }} options `editorRecord` declares the pseudonymous editor and the work it records
 */
export function createSavePath({ editor, checks, acceptance, pseudonym, editorRecord }) {
  /**
   * Edits that declare the pseudonymous editor and record today's work, none
   * without a code. Both or neither: a record pointing to an undeclared editor
   * is not written.
   * @returns {import("./state.js").Edits}
   */
  function workRecordEdits(/** @type {string} */ text) {
    if (!pseudonym.code) return { edits: [], reason: "" };
    const { id, xml, note } = editorRecord;
    const declared = declarationEdits(text, [{ id: id(pseudonym.code), xml: xml(pseudonym.code) }]);
    const work = workChangeEdits(text, { date: localDate(), who: id(pseudonym.code), note });
    const reason = declared.reason || work.reason;
    if (reason) return { edits: [], reason };
    return { edits: [...declared.edits, ...work.edits].sort((a, b) => a.from - b.from), reason: "" };
  }

  return {
    // A text that claims an acceptance and is not the text accepted is saved
    // as in progress, so the file never claims an acceptance of a text nobody
    // accepted. What could not be written is named, and the confirmation then
    // reads as an error. Every note says what was the case when the text was
    // saved, in the past tense, so it stays true when a later save of the same
    // text repeats it or the state of the saved text is added after it.
    /** @param {boolean} edited */
    planSave(edited) {
      const known = checks.guardWellFormed();
      const wasWellFormed = known.wellFormed;
      const text = editor.docText();
      const notes = [];
      let complete = true;
      /** Whether a note names something the person need not act on, so the confirmation is no error. */
      let notice = false;
      /** The edits that passed their check so far, and the plan of the text with them. */
      let edits = /** @type {{ from: number, to: number, insert: string }[]} */ ([]);
      let plan = editor.plan([]);
      if (edited && editor.text !== acceptance.acceptedText) {
        const withdrawal = withdrawalEdits(text);
        // Checked on its own first, so a failure of the record cannot keep a false acceptance, nor the reverse drop the record.
        const checked = withdrawal.edits.length ? checkedPlan(editor, withdrawal.edits, { wasWellFormed, status: "draft" }) : null;
        const reason = checked ? checked.problem : checks.docStatus === "approved" ? withdrawal.reason : "";
        // An acceptance this editor neither gave nor read on opening was typed or pasted, which the person is told.
        const why = acceptance.acceptedText === null ? t("save.whyForeignAcceptance") : t("save.whyChanged");
        if (checked && !checked.problem) {
          edits = withdrawal.edits;
          plan = checked.plan;
          acceptance.withdrawalRefused = false;
          notes.push(t("save.withdrawn", { why }));
        } else if (reason) {
          complete = false;
          acceptance.withdrawalRefused = true;
          notes.push(t("save.notWithdrawn", { why, reason }));
        }
      }
      // The editor's pseudonym and today's work go into the file it is saved to.
      const record = edited ? workRecordEdits(text) : { edits: [], reason: "" };
      // Only the parser counts every identifier of a text; the scanner stops at
      // the first construct it cannot read, so on a text the parser refuses the
      // record waits for a save of a well-formed text, and nothing is wrong.
      if (record.edits.length && !wasWellFormed) {
        notice = true;
        const why = !known.byBrowser ? t("save.whyNotWellFormed") : t(known.ended ? "save.whyUnconfirmedEnded" : "save.whyUnconfirmed");
        notes.push(t("save.recordWaits", { code: pseudonym.code, why }));
      } else if (record.edits.length) {
        const id = editorRecord.id(pseudonym.code);
        const checked = checkedPlan(editor, [...edits, ...record.edits], { wasWellFormed, pointers: [id], status: edits.length ? "draft" : undefined });
        if (checked.problem) {
          complete = false;
          notes.push(t("save.recordRefused", { code: pseudonym.code, id, problem: checked.problem }));
        } else {
          edits = [...edits, ...record.edits];
          plan = checked.plan;
          notes.push(t("save.recorded", { code: pseudonym.code }));
        }
      } else if (record.reason) {
        complete = false;
        notes.push(t("save.recordFailed", { code: pseudonym.code, reason: record.reason }));
      }
      const references = checks.referenceProblems.length;
      if (references) notes.push(t("save.referencesOpen", { count: references }));
      return {
        text: plan.text,
        note: notes.join(" "),
        complete,
        notice,
        // One undo step takes the edits of the save back; the accepted text stays remembered, so undoing to it restores the acceptance.
        commit() {
          if (!edits.length) return "";
          try {
            plan.apply();
          } catch {
            return t("save.entriesNotTaken");
          }
          // The saved text is checked now; the confirmation waits for that check, so its outcome cannot replace the confirmation.
          checks.check();
          return "";
        },
      };
    },
    // The confirmation names the state the file was saved in (ADR-008). The
    // open spots of the saved text are counted in the worker, so the
    // confirmation waits for that answer, at most for its time limit.
    /** @param {string} saved */
    async stateNote(saved) {
      // The state belongs to the saved text; a text edited while the file was written or the patterns ran is another one.
      if (editor.text !== saved) return "";
      await checks.check();
      if (editor.text !== saved) return "";
      const facts = acceptance.updateDocState();
      return t(facts.detail ? "save.stateWith" : "save.state", { state: facts.label, detail: facts.detail ?? "" });
    },
  };
}
