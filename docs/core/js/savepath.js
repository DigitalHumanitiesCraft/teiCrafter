// What a save writes beyond the text of the person: the programmatic edits
// (editor record, role declaration, withdrawal of an acceptance) planned on
// the text and checked before they are written, and the state the
// confirmation names. js/files.js writes the planned text.

import { declarationEdits } from "./proposals.js";
import { mayClaim, WHOLE } from "./scope.js";
import { scannedFacts, workChangeEdits, writeProblem } from "./state.js";
import { parseXml } from "./tei.js";
import { t } from "./labels.js";

const XML_NS = "http://www.w3.org/XML/1998/namespace";

/** @typedef {ReturnType<typeof import("./editor.js").createEditor>} Editor */

/**
 * What a reader that did not plan the programmatic edits finds in a text: the
 * parser of the browser where it accepts the text, else the scanner with
 * decoded values, so a check does not depend on the person's text being
 * well-formed. The stored state is read in the scope of the edition.
 * @param {string} text @param {import("./scope.js").Scope} scope
 * @returns {import("./state.js").Facts}
 */
function factsOf(text, scope) {
  const { doc } = parseXml(text);
  const divisions = scope.divided(text);
  if (!doc) return { ...scannedFacts(text), status: scope.status(text), divisions };
  /** @type {Map<string, number>} */
  const ids = new Map();
  for (const el of doc.getElementsByTagName("*")) {
    const id = el.getAttributeNS(XML_NS, "id");
    if (id !== null) ids.set(id, (ids.get(id) ?? 0) + 1);
  }
  return { wellFormed: true, ids, status: scope.domStatus(doc), divisions };
}

/**
 * Plans programmatic edits on the current state, without applying them, and
 * checks the planned text.
 * @param {Editor} editor
 * @param {{ from: number, to: number, insert: string }[]} edits
 * @param {{ wasWellFormed: boolean, pointers?: string[], status?: string, scope?: import("./scope.js").Scope }} expected
 *   `scope` is that of the working state, which `status` is read in
 * @param {any[]} [effects] state effects the transaction carries
 * @returns {{ plan: ReturnType<Editor["plan"]>, problem: string }} the plan and why it must not be applied, or ""
 */
export function checkedPlan(editor, edits, expected, effects = []) {
  const plan = editor.plan([...edits].sort((a, b) => a.from - b.from), effects);
  return { plan, problem: writeProblem(factsOf(plan.text, expected.scope ?? WHOLE), expected) };
}

/**
 * Applies programmatic edits as one undo step only when the planned text
 * passes the check; otherwise nothing is applied.
 * @param {Editor} editor
 * @param {{ from: number, to: number, insert: string }[]} edits
 * @param {{ wasWellFormed: boolean, pointers?: string[], status?: string, scope?: import("./scope.js").Scope }} expected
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
 *   scope?: import("./scope.js").Scope,
 * }} options `editorRecord` declares the pseudonymous editor and the work it records,
 *   `scope` the scope of the working state
 */
export function createSavePath({ editor, checks, acceptance, pseudonym, editorRecord, scope = WHOLE }) {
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
      /** The withdrawal written without the editor, where the one naming them waits for a record this save did not write. @type {(() => void) | null} */
      let withoutEditor = null;
      if (edited && !acceptance.covers()) {
        const divided = scope.divided(text);
        const change = { date: localDate(), note: scope.withdrawalNote ?? t("scope.withdrawalNote") };
        // Where the edition says so the withdrawal names the editor, who the text declares already or the record of this save declares.
        const who = scope.withdrawalWho && editorRecord && pseudonym.code ? editorRecord.id(pseudonym.code) : "";
        // Declared as the record declares the editor, so another element that carries the identifier does not count.
        const declaration = who ? declarationEdits(text, [{ id: who, xml: editorRecord.xml(pseudonym.code) }]) : null;
        const declared = !!declaration && !declaration.edits.length && !declaration.reason;
        const named = !!who && (declared || wasWellFormed);
        const withdrawal = scope.withdrawal(text, named ? { ...change, who } : change);
        // Checked on its own first, so a failure of the record cannot keep a false acceptance, nor the reverse drop the record.
        const checked = withdrawal.edits.length ? checkedPlan(editor, withdrawal.edits, { wasWellFormed, status: "draft", scope, pointers: declared && wasWellFormed ? [who] : [] }) : null;
        // Kept per division, a document in progress may record accepted divisions, which a withdrawal that cannot be written leaves standing; its reason is told then too.
        const reason = checked ? checked.problem : (divided ? mayClaim(text) : checks.docStatus === "approved") ? withdrawal.reason : "";
        // An acceptance this editor neither gave nor read on opening was typed or pasted, which the person is told; of divisions, the record may come from another file.
        const why = acceptance.acceptedText !== null ? t("save.whyChanged") : t(divided ? "save.whyForeignDivisions" : "save.whyForeignAcceptance");
        if (checked && !checked.problem) {
          edits = withdrawal.edits;
          plan = checked.plan;
          acceptance.withdrawalRefused = false;
          const told = t("save.withdrawn", { why });
          notes.push(told);
          if (named && !declared) {
            withoutEditor = () => {
              const plain = scope.withdrawal(text, change);
              const again = plain.edits.length ? checkedPlan(editor, plain.edits, { wasWellFormed, status: "draft", scope }) : null;
              if (again && !again.problem) {
                edits = plain.edits;
                plan = again.plan;
              } else {
                // Without the record the withdrawal would point to nobody, so it is not written and the person is told.
                edits = [];
                plan = editor.plan([]);
                complete = false;
                acceptance.withdrawalRefused = true;
                notes.splice(notes.indexOf(told), 1);
                notes.push(t(divided ? "save.notWithdrawnDivisions" : "save.notWithdrawn", { why, reason: again ? again.problem : plain.reason }));
              }
            };
          }
        } else if (reason) {
          complete = false;
          acceptance.withdrawalRefused = true;
          notes.push(t(divided ? "save.notWithdrawnDivisions" : "save.notWithdrawn", { why, reason }));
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
        const checked = checkedPlan(editor, [...edits, ...record.edits], { wasWellFormed, pointers: [id], status: edits.length ? "draft" : undefined, scope });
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
      // A withdrawal naming an editor whom no record of this save declared would point nowhere.
      if (withoutEditor && !edits.some((e) => record.edits.includes(e))) withoutEditor();
      // What the file brought with it stands behind the known findings and is no news of a save.
      const references = checks.labelledReferences().filter((problem) => !problem.inherited).length;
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
    // The confirmation names the state the file was saved in. The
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
