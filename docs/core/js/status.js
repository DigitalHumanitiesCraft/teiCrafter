// The status area below the editor: every report and every list of messages
// passes here, and an error that no caller handles reaches it with its cause.

import { $, icon, setStatus } from "./ui.js";
import { t } from "./labels.js";

/**
 * @param {HTMLElement} area the status area
 * @param {(line: number, column: number) => void} jump goes to a line and column of the source
 * @param {() => HTMLElement | null} [instead] the place a report goes while the status area is not shown, as on the start page
 * @param {() => void} [leave] gives the focus back once a note is closed by its button
 */
export function createStatus(area, jump, instead = () => null, leave = () => {}) {
  /** Counts the reports the status area was given, so a save can tell whether its report is still the one shown. */
  let shown = 0;
  /** Whether the status area currently holds a standing refusal of the text view. */
  let refusalStanding = false;
  /** The standing note, which the lists of the checks leave in place. @type {HTMLElement | null} */
  let note = null;
  /** Whether the area shows a list of the checks, which a note leaves in place, and no report. */
  let listed = false;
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
  const report = (state, message) => {
    clearNote();
    listed = false;
    writeStatus(() => setStatus(instead() ?? area, state, message));
  };

  /**
   * Writes a note on an edit, which stays until clearNote, its button or
   * another report. It stands beside the findings in one line of the height
   * the area has, so the text above does not move while a person types; a
   * button shows a longer note in full.
   * @param {string} message
   */
  function setNote(message) {
    if (!listed) report("", "");
    const height = area.offsetHeight;
    const text = Object.assign(document.createElement("p"), { textContent: message });
    const next = Object.assign(document.createElement("div"), { className: "status-note" });
    const more = noteButton("down", "status.wholeNote", () => {
      const whole = more.getAttribute("aria-expanded") !== "true";
      more.setAttribute("aria-expanded", String(whole));
      area.toggleAttribute("data-whole", whole);
      area.style.blockSize = "";
    });
    more.setAttribute("aria-expanded", "false");
    next.append(text, more, noteButton("close", "status.closeNote", () => {
      clearNote();
      leave();
    }));
    writeStatus(() => {
      clearNote();
      note = next;
      area.prepend(next);
      if (height) area.style.blockSize = `${height}px`;
      more.hidden = text.scrollWidth <= text.clientWidth;
    });
  }

  /** @param {string} id @param {string} label @param {() => void} press */
  function noteButton(id, label, press) {
    const button = Object.assign(document.createElement("button"), { type: "button", className: "icon-button" });
    button.setAttribute("aria-label", t(label));
    button.append(icon(id));
    button.addEventListener("click", press);
    return button;
  }

  function clearNote() {
    if (!note) return;
    note.remove();
    note = null;
    area.removeAttribute("data-whole");
    area.style.blockSize = "";
  }

  /** Writes a standing refusal into the status area until an accepted edit or another report replaces it. @param {string} message */
  function setRefusal(message) {
    report("", message);
    refusalStanding = true;
  }

  /** Clears the status area if it still holds the standing refusal. */
  function clearRefusal() {
    if (!refusalStanding) return;
    report("", "");
  }

  /** Whether each of the two lists stands open, as the person or a new finding last left it. */
  const open = { fresh: true, inherited: false };
  /** How often each finding was listed last, without the numbers in it, since an edit above a finding moves its line. @type {Map<string, number>} */
  let known = new Map();

  /** Opens the list of findings where one is among them that the last list did not have. @param {Item[]} fresh */
  function openForNew(fresh) {
    /** @type {Map<string, number>} */
    const now = new Map();
    for (const { message } of fresh) {
      const key = message.replace(/\d+/g, "#");
      now.set(key, (now.get(key) ?? 0) + 1);
    }
    if ([...now].some(([key, count]) => count > (known.get(key) ?? 0))) open.fresh = true;
    known = now;
  }

  /**
   * Lists messages below the editor; each one with a position jumps there,
   * named by its place in the manuscript where it has one, with the line of
   * the file after the message. A message of severity warning leaves the area
   * in the state its summary or its other messages give. What the document
   * brought with it (`inherited`) stands behind one line with its number, so
   * it takes no room from the text until it is asked for; several other
   * messages can be folded, and a new one unfolds them.
   * @typedef {{ message: string, line: number, column: number, severity?: string, place?: string, inherited?: boolean }} Item
   * @param {Item[]} items
   * @param {string} [summary]
   */
  function showMessages(items, summary = "") {
    listed = true;
    writeStatus(() => listMessages(items, summary));
  }

  /** @param {Item[]} items @param {string} summary */
  function listMessages(items, summary) {
    const fresh = items.filter((item) => !item.inherited);
    const inherited = items.filter((item) => item.inherited);
    openForNew(fresh);
    for (const child of [...area.childNodes]) if (child !== note) child.remove();
    area.dataset.state = fresh.some((item) => item.severity !== "warning") ? "error" : summary ? "ok" : "";
    if (summary) area.append(Object.assign(document.createElement("p"), { textContent: summary }));
    if (fresh.length === 1) area.append(listOf(fresh));
    else if (fresh.length) area.append(folded(fresh, "fresh", t("status.findings", { count: fresh.length })));
    if (inherited.length) area.append(folded(inherited, "inherited", t("status.inherited", { count: inherited.length })));
  }

  /** @param {Item[]} items @param {"fresh" | "inherited"} kind @param {string} name */
  function folded(items, kind, name) {
    const box = Object.assign(document.createElement("details"), { open: open[kind] });
    box.dataset.findings = kind;
    box.append(Object.assign(document.createElement("summary"), { textContent: name }), listOf(items));
    box.addEventListener("toggle", () => (open[kind] = box.open));
    // A person who opens or closes a list wants its height, whatever a note holds.
    box.querySelector("summary")?.addEventListener("click", () => (area.style.blockSize = ""));
    return box;
  }

  /** @param {Item[]} items */
  function listOf(items) {
    const list = document.createElement("ul");
    for (const item of items.slice(0, 20)) {
      const li = document.createElement("li");
      if (item.line) {
        const b = Object.assign(document.createElement("button"), { type: "button", className: "link", textContent: item.place || t("common.line", { line: item.line }) });
        b.addEventListener("click", () => jump(item.line, item.column));
        li.append(b, ` ${item.message}`, item.place ? ` ${t("common.sourceLine", { line: item.line })}` : "");
      } else {
        li.textContent = item.message;
      }
      list.append(li);
    }
    if (items.length > 20) list.append(Object.assign(document.createElement("li"), { textContent: t("status.more", { count: items.length - 20 }) }));
    return list;
  }

  /** Forgets the findings of the document before. */
  function reset() {
    clearNote();
    known = new Map();
    Object.assign(open, { fresh: true, inherited: false });
  }

  return { report, reset, showMessages, setNote, clearNote, noted: () => note?.firstChild?.textContent ?? "", setRefusal, clearRefusal, refusalStands: () => refusalStanding, mark: () => shown };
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
