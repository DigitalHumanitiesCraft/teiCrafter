// The status area below the editor: every report and every list of messages
// passes here, and an error that no caller handles reaches it with its cause.

import { $, setStatus } from "./ui.js";
import { t } from "./labels.js";

/**
 * @param {HTMLElement} area the status area
 * @param {(line: number, column: number) => void} jump goes to a line and column of the source
 * @param {() => HTMLElement | null} [instead] the place a report goes while the status area is not shown, as on the start page
 */
export function createStatus(area, jump, instead = () => null) {
  /** Counts the reports the status area was given, so a save can tell whether its report is still the one shown. */
  let shown = 0;
  /** Whether the status area currently holds a standing refusal of the text view. */
  let refusalStanding = false;
  /**
   * Every write into the status area passes here, and each replaces what is
   * shown and moves the mark. Nothing is appended to a report once it is
   * written: what belongs to it, such as the note on Git conflict markers of a
   * saved text, is part of its message.
   * @param {() => void} write
   */
  function writeStatus(write) {
    shown++;
    refusalStanding = false;
    write();
  }
  /** Writes one report into the status area. @param {"ok" | "error" | ""} state @param {string} message */
  const report = (state, message) => writeStatus(() => setStatus(instead() ?? area, state, message));

  /** Writes a standing refusal into the status area until an accepted edit or another report replaces it. @param {string} message */
  function setRefusal(message) {
    writeStatus(() => setStatus(instead() ?? area, "", message));
    refusalStanding = true;
  }

  /** Clears the status area if it still holds the standing refusal. */
  function clearRefusal() {
    if (!refusalStanding) return;
    report("", "");
  }

  /**
   * Lists messages below the editor; each one with a position jumps there. A
   * message of severity warning leaves the area in the state its summary or
   * its other messages give.
   * @param {{ message: string, line: number, column: number, severity?: string }[]} items
   * @param {string} [summary]
   */
  function showMessages(items, summary = "") {
    writeStatus(() => listMessages(items, summary));
  }

  /** @param {{ message: string, line: number, column: number, severity?: string }[]} items @param {string} summary */
  function listMessages(items, summary) {
    area.replaceChildren();
    area.dataset.state = items.some((item) => item.severity !== "warning") ? "error" : summary ? "ok" : "";
    if (summary) area.append(Object.assign(document.createElement("p"), { textContent: summary }));
    if (!items.length) return;
    const list = document.createElement("ul");
    for (const item of items.slice(0, 20)) {
      const li = document.createElement("li");
      if (item.line) {
        const b = Object.assign(document.createElement("button"), { type: "button", className: "link", textContent: t("common.line", { line: item.line }) });
        b.addEventListener("click", () => jump(item.line, item.column));
        li.append(b, ` ${item.message}`);
      } else {
        li.textContent = item.message;
      }
      list.append(li);
    }
    if (items.length > 20) list.append(Object.assign(document.createElement("li"), { textContent: t("status.more", { count: items.length - 20 }) }));
    area.append(list);
  }

  return { report, showMessages, setRefusal, clearRefusal, refusalStands: () => refusalStanding, mark: () => shown };
}

/**
 * An error that no caller handles still reaches the person, with its cause.
 * The mark of unsaved work is kept up to date by every edit, so it tells
 * whether the text in the editor is saved.
 * @param {(state: "error", message: string) => void} report
 */
export function reportUnhandled(report) {
  const unhandled = (/** @type {unknown} */ cause) =>
    report(
      "error",
      t($("save-state").textContent ? "status.unexpectedUnsaved" : "status.unexpectedSaved", { error: cause instanceof Error ? cause.message : String(cause) }),
    );
  // Only an event that carries an error is one; a browser also fires error events without one, such as for a resize loop.
  window.addEventListener("error", (e) => {
    if (e.error) unhandled(e.error);
  });
  window.addEventListener("unhandledrejection", (e) => unhandled(e.reason));
}
