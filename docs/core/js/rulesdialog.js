// The dialog of the project rules: a person runs a phase the edition offers on
// request over the text in the editor, in the validation worker within its
// time limit, and goes from a finding to its line. The findings hold for the
// text they were asked for; the dialog is modal, and opening it again or
// choosing another phase asks anew.

import { whyUnchecked } from "./checks.js";
import { locate } from "./includes.js";
import { t } from "./labels.js";
import { $ } from "./ui.js";

/**
 * @param {{
 *   slot: { url: string, label: string, onRequest: { phase: string, label: string }[] },
 *   checker: ReturnType<typeof import("./validate.js").createRulesChecker>,
 *   text: () => { text: string, origin: (line: number) => { file: string, line: number } },
 *   wellFormed: () => Promise<boolean | null>,
 *   jumpTo: (line: number) => void,
 *   places?: (findings: { line: number, column: number }[]) => Promise<string[]>,
 * }} options `text` gives the text in the editor with its companions in place
 *   and where each of its lines comes from, `wellFormed` checks the text in
 *   the editor and answers whether it is well-formed, and `places` names the
 *   place of each finding in the manuscript, "" where only the line of the file does
 */
export function createRulesDialog({ slot, checker, text, wellFormed, jumpTo, places = async () => [] }) {
  const dialog = /** @type {HTMLDialogElement} */ ($("rules-dialog"));
  const phase = /** @type {HTMLSelectElement} */ ($("rules-phase"));
  const summary = $("rules-summary");
  const list = $("rules-results");
  const button = $("rules-button");
  $("rules-title").textContent = slot.label;
  button.querySelector("span").textContent = slot.label;
  phase.replaceChildren(...slot.onRequest.map((p) => Object.assign(document.createElement("option"), { value: p.phase, textContent: p.label })));
  $("rules-phase-row").hidden = slot.onRequest.length < 2;
  button.hidden = false;
  /** Counts the runs, so an answer for an earlier run is dropped. */
  let run = 0;
  /** Whether a run waits for its answer, which a newer question ends. */
  let busy = false;
  const stop = () => {
    run++;
    if (busy) checker.cancel();
    busy = false;
  };

  async function check() {
    stop();
    const mine = run;
    const chosen = slot.onRequest.find((p) => p.phase === phase.value) ?? slot.onRequest[0];
    list.replaceChildren();
    summary.dataset.state = "";
    summary.textContent = t("rules.running", { phase: chosen.label });
    const wf = await wellFormed();
    if (mine !== run) return;
    if (wf !== true) {
      // Not checked is not malformed.
      summary.dataset.state = wf === false ? "error" : "";
      summary.textContent = t(wf === false ? "rules.notWellFormed" : "rules.wellFormedUnchecked");
      return;
    }
    busy = true;
    const asked = text();
    const answer = await checker.run(asked.text, new URL(slot.url, document.baseURI).href, chosen.phase);
    if (mine !== run) return;
    busy = false;
    if (!answer.ok) {
      summary.dataset.state = "error";
      summary.textContent = whyUnchecked(t("rules.phase", { rules: slot.label, phase: chosen.label }), answer);
      return;
    }
    const located = answer.value.map((f) => locate(f, asked.origin));
    const named = await places(located.map((f) => ({ line: f.line, column: 0 })));
    if (mine !== run) return;
    /** @type {(import("./schematron.js").Finding & { place: string })[]} */
    const findings = located.map((f, i) => ({ ...f, place: named[i] ?? "" }));
    const count = (/** @type {string} */ severity) => findings.filter((f) => f.severity === severity).reduce((sum, f) => sum + (f.more ?? 1), 0);
    const errors = count("error");
    const warnings = count("warning");
    summary.dataset.state = errors ? "error" : "ok";
    summary.textContent = errors || warnings ? t("rules.summary", { phase: chosen.label, errors: t("rules.errors", { count: errors }), warnings: t("rules.warnings", { count: warnings }) }) : t("rules.clean", { phase: chosen.label });
    // Errors before warnings, each in the order of the rules.
    for (const f of [...findings.filter((f) => f.severity === "error"), ...findings.filter((f) => f.severity === "warning")]) {
      const row = document.createElement("li");
      row.dataset.severity = f.severity;
      const what = Object.assign(document.createElement("strong"), { textContent: t(f.severity === "error" ? "rules.errorWord" : "rules.warningWord") });
      row.append(what, " ", Object.assign(document.createElement("code"), { textContent: f.rule }), " ");
      if (f.line) {
        const jump = Object.assign(document.createElement("button"), { type: "button", className: "link", textContent: f.place || t("common.line", { line: f.line }) });
        jump.addEventListener("click", () => {
          dialog.close();
          jumpTo(f.line);
        });
        row.append(jump, " ");
      }
      row.append(f.message, f.place ? ` ${t("common.sourceLine", { line: f.line })}` : "");
      list.append(row);
    }
  }

  // The editor keeps its selection while the button is pressed, as for the comparison of changes.
  button.addEventListener("mousedown", (e) => e.preventDefault());
  button.addEventListener("click", () => {
    dialog.showModal();
    check();
  });
  phase.addEventListener("change", check);
  // Closing ends a run that still works, so a later run does not wait behind it.
  dialog.addEventListener("close", stop);
}
