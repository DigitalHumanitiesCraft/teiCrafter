// How a value the editor proposes or computes comes about, behind an (i)
// beside what it explains: a button that opens a short text on click, Enter or
// touch, and closes on Escape, a click elsewhere or when the focus leaves it.
// The text is a popover of the platform, so it lies above a dialog without
// being a dialog in the dialog, and it is placed inside the window. The texts
// of the core come from its labels; those of a register or an authority come
// from the edition, which alone knows its source.

import { icon } from "./ui.js";
import { t } from "./labels.js";

/** Distance of the text from its button and from the edge of the window, in pixels. */
const GAP = 6;
const EDGE = 8;
let count = 0;

/**
 * An (i) button with its text. The text is read when it opens, so a text
 * built from the current state of the edition or the document is current.
 * @param {string} topic what it explains, in the accessible name of the button
 * @param {string | (() => string)} text at most three short sentences
 * @param {boolean} [named] whether the topic stands in words on the button, as in a row of a menu
 * @returns {HTMLElement} the button and its text in one element, to place beside what it explains
 */
export function explanation(topic, text, named = false) {
  const id = `explain-${++count}`;
  const box = Object.assign(document.createElement("span"), { className: "explain" });
  const button = Object.assign(document.createElement("button"), { type: "button", className: "explain-button" });
  button.setAttribute("aria-label", `${WORDS.how} ${topic}`);
  button.setAttribute("popovertarget", id);
  button.append(icon("info"));
  if (named) button.append(`${WORDS.how} ${topic}`);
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

/** The words of the explanations the core gives, read in the language of the interface when they are shown. */
export const WORDS = {
  get how() {
    return t("explain.how");
  },
  date: {
    get topic() {
      return t("card.date");
    },
    /** @param {{ months: boolean, documentDate: boolean, certainty: boolean }} facts what the edition adds and the action records */
    text: ({ months, documentDate, certainty }) =>
      [
        t(months ? "explain.dateRulesMonths" : "explain.dateRules"),
        documentDate ? t(certainty ? "explain.dateCompletedLow" : "explain.dateCompleted") : t("explain.dateWithoutDocument"),
        t("explain.dateCheck"),
      ].join(" "),
  },
  suggestion: {
    get topic() {
      return t("explain.suggestionTopic");
    },
    get text() {
      return t("explain.suggestion");
    },
  },
  openWork: {
    get topic() {
      return t("work.label");
    },
    /** @param {string[]} labels the kinds of open work of the edition */
    text: (labels) => (labels.length ? t("explain.openWork", { kinds: labels.join(", ") }) : t("explain.noOpenWork")),
  },
  check: {
    get topic() {
      return t("check.button");
    },
    /** @param {string} schema the label of the schema @param {boolean} fallback whether it is the fallback that allows almost everything */
    text: (schema, fallback) => t(fallback ? "explain.checkFallback" : "explain.check", { schema }),
  },
  proposals: {
    get topic() {
      return t("explain.proposalsTopic");
    },
    get text() {
      return t("explain.proposals");
    },
  },
  reference: {
    get topic() {
      return t("explain.search");
    },
  },
};
