// Working state and acceptance of the open document: the badge that names the
// state and the button that accepts a document ready for it. Saving stays
// possible in every state (ADR-008). Who accepted is left to the editorial
// rules of S4.

import { declarationEdits } from "./proposals.js";
import { applyChecked, localDate } from "./savepath.js";
import { acceptanceEdits, withdrawalEdits, workingState } from "./state.js";
import { $ } from "./ui.js";

/**
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   checks: ReturnType<typeof import("./checks.js").createChecks>,
 *   pseudonym: ReturnType<typeof import("./pseudonym.js").createPseudonym>,
 *   editorRecord: any,
 *   product: string,
 *   schemaReady: ReturnType<typeof import("./validate.js").chooseSchema>,
 *   report: (state: "ok" | "error" | "", message: string) => void,
 *   onState: () => void,
 * }} options `editorRecord` declares the editor an acceptance names, and
 *   `onState` hears of every answer of a check, which passes the working state
 */
export function createAcceptance({ editor, checks, pseudonym, editorRecord, product, schemaReady, report, onState }) {
  const acceptance = {
    /** The text at acceptance, so a later edit shows as a change after acceptance. @type {string | null} */
    acceptedText: null,
    /**
     * Whether the last save could not write the withdrawal of an acceptance, so
     * the file keeps it; the working state shows this until a save writes the
     * withdrawal, an acceptance is given or another document is opened.
     */
    withdrawalRefused: false,
    /** The opened text and the status its file records as the scanner reads it, which the badge shows until the first check of that text answers. */
    openedState: { text: /** @type {string | null} */ (null), status: "" },
    updateDocState,
  };

  function updateDocState() {
    // Every answer of a check passes here.
    onState();
    // A text that claims an acceptance and is not exactly the text accepted counts as changed since, as after an undo past a withdrawal.
    const changedSinceAcceptance = checks.docStatus === "approved" && editor.text !== acceptance.acceptedText;
    // A check that runs is named as running, and a check that ended without a result as not checked; neither has a count.
    const spots = checks.spotState();
    const text = editor.text;
    const facts = workingState({
      wellFormed: checks.wellFormedFact(),
      valid: checks.valid(),
      open: spots === "ok" ? checks.currentSpots().length + checks.referenceProblems.filter((problem) => problem.severity === "error").length : spots === "running" ? "checking" : null,
      status: checks.docStatus,
      // The opened file, unedited, keeps the state it records while its first check runs.
      recorded: text === acceptance.openedState.text && checks.parsed?.text !== text ? acceptance.openedState.status : "",
      changedSinceAcceptance,
      // Saving would keep the acceptance, or a save already kept it, so the state shows what the file says.
      withdrawalBlocked: changedSinceAcceptance && (acceptance.withdrawalRefused || !!withdrawalEdits(editor.docText()).reason),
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
      report("error", `Nicht abgenommen: ${before.label}${before.detail ? `, ${before.detail}` : ""}.`);
      return;
    }
    const text = editor.docText();
    const who = pseudonym.code ? editorRecord.id(pseudonym.code) : undefined;
    const { edits, reason } = acceptanceEdits(text, { date: localDate(), note: `Abgenommen im ${product}.`, who });
    if (!edits.length) {
      report("error", `Nicht abgenommen: ${reason || "Die Abnahme hat im teiHeader keinen Platz"}.`);
      return;
    }
    // The record names its editor, so the editor is declared in the same step.
    const declared = who ? declarationEdits(text, [{ id: who, xml: editorRecord.xml(pseudonym.code) }]) : { edits: [], reason: "" };
    if (declared.reason) {
      report("error", `Nicht abgenommen: Der Eintrag der Abnahme verweist auf ${who}, das sich nicht eintragen lässt: ${declared.reason}.`);
      return;
    }
    // One transaction, so one undo takes the whole acceptance back, and only once a parser confirms it.
    const problem = applyChecked(editor, [...edits, ...declared.edits], { wasWellFormed: true, pointers: who ? [who] : [], status: "approved" });
    if (problem) {
      report("error", `Nicht abgenommen: Der Eintrag der Abnahme besteht die Prüfung vor dem Schreiben nicht, ${problem}. Der Text ist unverändert.`);
      return;
    }
    checks.check();
    acceptance.acceptedText = editor.text;
    acceptance.withdrawalRefused = false;
    updateDocState();
    report("ok", "Abgenommen. Speichern hält die Abnahme in der Datei fest.");
    // Only the header changed; validating again shows the accepted text as valid.
    if (await checks.runValidation()) report("ok", `Abgenommen und gültig gegen ${(await schemaReady).label}. Speichern hält die Abnahme in der Datei fest.`);
    else report("error", "Abgenommen, aber der Text mit der Abnahme ist nicht gültig. Strg+Z nimmt die Abnahme zurück; die Fehler stehen unten.");
  });

  return acceptance;
}
