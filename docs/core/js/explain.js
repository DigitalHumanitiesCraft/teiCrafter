// How a value the editor proposes or computes comes about, behind an (i)
// beside what it explains: a button that opens a short text on click, Enter or
// touch, and closes on Escape, a click elsewhere or when the focus leaves it.
// The text is a popover of the platform, so it lies above a dialog without
// being a dialog in the dialog, and it is placed inside the window. The texts
// of the core stand here in one place, so that they can later move to labels;
// those of a register or an authority come from the edition, which alone knows
// its source.

import { icon } from "./ui.js";

/** Distance of the text from its button and from the edge of the window, in pixels. */
const GAP = 6;
const EDGE = 8;
let count = 0;

/**
 * An (i) button with its text. The text is read when it opens, so a text
 * built from the current state of the edition or the document is current.
 * @param {string} topic what it explains, in the accessible name of the button
 * @param {string | (() => string)} text at most three short sentences
 * @returns {HTMLElement} the button and its text in one element, to place beside what it explains
 */
export function explanation(topic, text) {
  const id = `explain-${++count}`;
  const box = Object.assign(document.createElement("span"), { className: "explain" });
  const button = Object.assign(document.createElement("button"), { type: "button", className: "explain-button" });
  button.setAttribute("aria-label", `${WORDS.how} ${topic}`);
  button.setAttribute("popovertarget", id);
  button.append(icon("info"));
  const pop = Object.assign(document.createElement("div"), { id, className: "explain-text", popover: "auto" });
  pop.setAttribute("role", "note");
  // A text whose button goes out of sight, as when the menu or card it stands in closes, closes with it.
  const watch = new IntersectionObserver((seen) => {
    if (!seen.at(-1)?.isIntersecting && pop.matches(":popover-open")) pop.hidePopover();
  });
  // The text is set before it opens, and it shows once placed, since the toggle event comes after a paint.
  pop.addEventListener("beforetoggle", (/** @type {any} */ e) => {
    if (e.newState === "open") {
      pop.textContent = typeof text === "function" ? text() : text;
      window.addEventListener("keydown", escape, true);
    } else {
      delete pop.dataset.placed;
      window.removeEventListener("keydown", escape, true);
    }
  });
  pop.addEventListener("toggle", (/** @type {any} */ e) => {
    if (e.newState !== "open") {
      watch.disconnect();
      return;
    }
    watch.observe(button);
    const at = button.getBoundingClientRect();
    const size = pop.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const below = at.bottom + GAP;
    pop.style.top = `${below + size.height <= window.innerHeight - EDGE ? below : Math.max(EDGE, at.top - size.height - GAP)}px`;
    pop.style.left = `${Math.max(EDGE, Math.min(at.left, width - size.width - EDGE))}px`;
    pop.dataset.placed = "";
  });
  // Escape closes the open text and nothing beneath it, such as the menu or
  // the dialog it stands in, wherever the focus is: a click in the menu keeps
  // the focus in the editor.
  const escape = (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    pop.hidePopover();
  };
  box.addEventListener("focusout", (e) => {
    if (!box.contains(/** @type {Node | null} */ (e.relatedTarget)) && pop.matches(":popover-open")) pop.hidePopover();
  });
  box.append(button, pop);
  return box;
}

/** The words of the explanations the core gives. */
export const WORDS = {
  how: "So kommt das zustande:",
  date: {
    topic: "Datum",
    /** @param {{ months: boolean, documentDate: boolean, certainty: boolean }} facts what the edition adds and the action records */
    text: ({ months, documentDate, certainty }) =>
      [
        `Der Vorschlag kommt aus festen Regeln für deutsche, englische und französische Schreibweisen${months ? " und für die Monatsnamen, die die Edition ergänzt" : ""}.`,
        documentDate
          ? `Fehlt ein Teil, etwa bei „am 10.“, wird er aus dem Datum des Dokuments ergänzt${certainty ? ", und die Sicherheit steht dann auf „low“" : ""}.`
          : "Ein Datum ohne Jahr bleibt ohne Vorschlag, weil die Edition kein Datum des Dokuments nennt. Nur ein Tag allein, etwa „30“, nimmt Monat und Jahr vom nächsten Datum davor im Dokument, dessen @when sie nennt.",
        "Prüfe den Wert, bevor du auszeichnest.",
      ].join(" "),
  },
  suggestion: {
    topic: "Vorschlag im Menü",
    text: "Hervorgehoben ist die Aktion, deren Muster aus der Aktionsliste der Edition auf die Markierung passt: zuerst die Marker der Transkription, dann die Vorschlagsmuster. Ist die Markierung eine offene Stelle, nennt diese ihre Aktion. Es entscheidet kein Sprachmodell, und geschrieben wird erst, wenn du die Aktion wählst.",
  },
  openWork: {
    topic: "offene Stellen",
    /** @param {string[]} labels the kinds of open work of the edition */
    text: (labels) =>
      labels.length
        ? `Offen ist, was nach den Regeln der Edition noch eine Entscheidung braucht: ${labels.join(", ")}. Gesucht wird im Haupttext, Platzhalter einer Vorlage auch im Kopf. F8 springt zur nächsten Stelle.`
        : "Die Edition legt keine Regeln für offene Stellen fest, daher ist hier nichts offen.",
  },
  check: {
    topic: "Prüfen",
    /** @param {string} schema the label of the schema @param {boolean} fallback whether it is the fallback that allows almost everything */
    text: (schema, fallback) =>
      `Ob das XML wohlgeformt ist, prüft libxml2 nach jeder Tipppause im Hintergrund. „Prüfen“ validiert zusätzlich gegen ${schema}${fallback ? ", das fast alles erlaubt, was TEI kennt" : ""}. Abnehmen lässt sich ein Dokument erst, wenn es gültig ist und nichts mehr offen ist.`,
  },
  proposals: {
    topic: "KI-Vorschläge",
    text: "Die Vorschläge stehen in einer Datei, die du lädst; erzeugt hat sie ein Programm außerhalb des Editors, etwa ein Sprachmodell. Der Editor schickt dafür nichts an einen Dienst. Ein Vorschlag gilt erst, wenn du ihn annimmst.",
  },
  reference: { topic: "Suche" },
};
