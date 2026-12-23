// The palette of signs at the caret (insertions): the signs of the edition in
// groups with their names, those used last before them, and a line for text
// that is written together with its element. It opens by its key, by the
// button beside the text, and by a typed sign that has several meanings,
// then with these alone. A plain sign goes into the text as if typed; one
// with a form is written by the text view (js/insert.js). The panel is a
// popover, so Escape and a press elsewhere close it and the focus returns to
// the text.

import { askedKey, entriesOf, fits, formOf, PLAIN_SIGN } from "./insert.js";
import { t } from "./labels.js";

/** How many of the signs used last stand first. */
const RECENT = 6;
/** A combining mark needs a letter to stand on, which the dotted circle is. @param {string} sign */
const shown = (sign) => (/^\p{M}/u.test(sign) ? `◌${sign}` : sign);
/** @param {string} tag @param {Record<string, any>} [props] @param {(Node | string)[]} [children] */
function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/**
 * @typedef {{ sign: string, label: string, form: string }} Shown a sign with its name and the form it is written in, "" for a plain one
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   slot: import("./insert.js").Insertions,
 *   prefs: { get: (key: string) => string | null, set: (key: string, value: string) => void },
 *   textView: () => { insertSpec: Function, spotAt: Function } | null,
 *   ready: () => boolean, mount: (button: HTMLElement) => void, key: string, report: (message: string) => void,
 * }} options `textView` gives the text view while it is shown, in which alone
 * the forms are written, `ready` whether the document can be edited now,
 * `mount` puts the button in its place, `key` the key as the system names it,
 * `report` says why the palette stays closed
 */
export function createPalette({ editor, slot, prefs, textView, ready, mount, key, report }) {
  const button = el("button", { type: "button", id: "palette-button", className: "icon-button palette-button", textContent: "Ω" });
  button.setAttribute("aria-label", t("palette.label"));
  button.dataset.tip = t("palette.tip");
  button.dataset.key = key;
  button.setAttribute("aria-haspopup", "dialog");
  mount(button);
  const panel = el("div", { id: "palette", className: "palette", popover: "auto" });
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", t("palette.label"));
  document.body.append(panel);

  const forms = slot.forms ?? {};
  const all = entriesOf(slot);
  const nameOf = (/** @type {Shown} */ s) => `${s.sign} ${s.form}`;
  /** The signs used last that the edition still names, the latest first. */
  const recent = () => {
    const names = (prefs.get("signs") ?? "").split("\n");
    return names.flatMap((n) => all.find((s) => nameOf(s) === n) ?? []);
  };
  const caret = () => editor.state.selection.main.to;

  /** Where the caret stands in the window, or the top of the text where it is scrolled out of view. */
  function caretLine() {
    const { view } = editor;
    const box = view.scrollDOM.getBoundingClientRect();
    const at = view.coordsAtPos(caret());
    return at && at.bottom > Math.max(box.top, 0) && at.top < Math.min(box.bottom, window.innerHeight) ? at : { left: box.left, top: box.top, bottom: box.top };
  }

  /**
   * Places the panel below the line of the caret, or above it where more room
   * is and the panel needs it, and never higher than that room, so the line it
   * writes into stays in view. Above, it grows upwards.
   * @param {{ left: number, top: number, bottom: number }} line
   */
  function place(line) {
    const gap = 6;
    const edge = 8;
    panel.style.maxBlockSize = "";
    const [above, below] = [line.top - gap - edge, window.innerHeight - line.bottom - gap - edge];
    const under = panel.offsetHeight <= below || below >= above;
    panel.style.maxBlockSize = `min(28rem, ${Math.max(under ? below : above, 0)}px)`;
    panel.style.top = under ? `${line.bottom + gap}px` : "auto";
    panel.style.bottom = under ? "auto" : `${window.innerHeight - line.top + gap}px`;
    panel.style.left = `${Math.max(edge, Math.min(line.left, window.innerWidth - panel.offsetWidth - edge))}px`;
  }

  /** Says in the panel why nothing was written, or closes it. @param {string} refused */
  function finish(refused) {
    const note = panel.querySelector(".palette-note");
    if (refused && note) {
      note.textContent = refused;
      return;
    }
    panel.hidePopover();
    editor.focus();
  }

  /** Writes a text in a form at the caret. @param {string} form @param {string} text @param {Record<string, string>} [attrs] @returns {string} why not, or "" */
  function write(form, text, attrs) {
    const spec = textView()?.insertSpec(editor.state, caret(), forms[form], text, attrs);
    if (!spec || typeof spec === "string") return spec ?? "";
    editor.dispatch(spec);
    return "";
  }

  /** @param {Shown} s */
  function choose(s) {
    if (s.form) {
      const refused = write(s.form, s.sign);
      if (refused) return finish(refused);
    } else editor.dispatch({ ...editor.state.replaceSelection(s.sign), userEvent: PLAIN_SIGN, scrollIntoView: true });
    prefs.set("signs", [...new Set([s, ...recent()].map(nameOf))].slice(0, RECENT).join("\n"));
    finish("");
  }

  /** A group of signs under its heading. @param {string} heading @param {Shown[]} signs @param {(s: Shown) => string} name @param {(form: string) => boolean} here */
  function group(heading, signs, name, here) {
    const title = el("h3", { textContent: heading, id: `palette-${panel.childElementCount}` });
    const box = el("div", { className: "palette-signs" }, signs.map((s) => {
      const b = el("button", { type: "button", disabled: !!s.form && !here(s.form) }, [el("span", { className: "palette-sign", textContent: shown(s.sign) }), el("span", { textContent: name(s) })]);
      if (b.disabled) b.title = t("palette.notHere");
      b.addEventListener("click", () => choose(s));
      return b;
    }));
    box.setAttribute("role", "group");
    box.setAttribute("aria-labelledby", title.id);
    panel.append(title, box);
  }

  /** The line for text a person types: what it is, the text and what its form asks. @param {(form: string) => boolean} here */
  function textLine(here) {
    const offered = Object.entries(forms).filter(([, f]) => f.text);
    if (!offered.length) return;
    const kind = el("select", {}, offered.map(([value, f]) => el("option", { value, textContent: f.label, disabled: !here(value) })));
    kind.setAttribute("aria-label", t("palette.text"));
    kind.value = offered.find(([value]) => here(value))?.[0] ?? "";
    const input = el("input", { type: "text", autocomplete: "off", spellcheck: false });
    input.setAttribute("aria-label", t("palette.text"));
    const asked = el("span", { className: "palette-asked" });
    const ask = () =>
      asked.replaceChildren(
        ...(forms[kind.value]?.elements ?? []).flatMap((e, i) => (e.ask ?? []).map((a) => ({ ...a, key: askedKey(i, a.name) }))).map((a) => {
          const select = el("select", { name: a.key }, [el("option", { value: "", textContent: a.label }), ...a.values.map((v) => el("option", { value: v.value, textContent: v.label }))]);
          select.setAttribute("aria-label", a.label);
          return select;
        }),
      );
    kind.addEventListener("change", ask);
    ask();
    const form = el("form", { className: "palette-text" }, [kind, input, asked, el("button", { type: "submit", textContent: t("palette.insert") })]);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!kind.value) return finish(t("palette.notHere"));
      finish(write(kind.value, input.value, Object.fromEntries([...asked.querySelectorAll("select")].map((s) => [s.name, s.value]))));
    });
    panel.append(el("h3", { textContent: t("palette.text") }), form);
  }

  /**
   * Opens the palette at the caret, with the signs of a choice alone where a
   * typed sign has several meanings.
   * @param {import("./insert.js").Entry[]} [choice]
   */
  function open(choice) {
    if (!ready()) return report(t("palette.notReady"));
    const view = textView();
    const spot = view?.spotAt(editor.state, caret()) ?? null;
    // A form is written at the caret and replaces no selection, as when it is typed.
    const here = (/** @type {string} */ form) => !!spot && editor.state.selection.main.empty && fits(forms[form], spot);
    panel.replaceChildren();
    if (choice) group(t("palette.which", { sign: choice[0].sign }), choice, (s) => (s.form ? formOf(slot, /** @type {any} */ (s)).label : s.label), here);
    else {
      // Outside the text view the forms are not written, so their signs are left out.
      const offered = all.filter((s) => view || !s.form);
      const used = recent().filter((s) => offered.includes(/** @type {any} */ (s)));
      if (used.length) group(t("palette.recent"), used, (s) => s.label, here);
      for (const g of slot.groups ?? []) {
        const signs = offered.filter((s) => s.group === g.label);
        if (signs.length) group(g.label, signs, (s) => s.label, here);
      }
      if (view) textLine(here);
    }
    const note = el("p", { className: "palette-note" });
    note.setAttribute("role", "status");
    if (!panel.childElementCount) note.textContent = t("palette.notHere");
    panel.append(note);
    panel.showPopover();
    place(caretLine());
    /** @type {HTMLElement | null} */ (panel.querySelector("button:enabled, select, input"))?.focus();
  }

  // The press closes an open panel before the click, which must not open it again.
  let wasOpen = false;
  button.addEventListener("pointerdown", () => (wasOpen = panel.matches(":popover-open")));
  // The focus stays in the text, so it returns there.
  button.addEventListener("mousedown", (e) => e.preventDefault());
  button.addEventListener("click", () => {
    if (!wasOpen) open();
    wasOpen = false;
  });

  panel.addEventListener("keydown", (e) => {
    const at = /** @type {HTMLElement} */ (e.target).closest(".palette-signs button");
    if (!at || !e.key.startsWith("Arrow")) return;
    e.preventDefault();
    const buttons = /** @type {HTMLElement[]} */ ([...panel.querySelectorAll(".palette-signs button:enabled")]);
    const i = buttons.indexOf(/** @type {HTMLElement} */ (at));
    const step = ["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : -1;
    let next = i + step;
    // Up and down keep the column.
    if (["ArrowUp", "ArrowDown"].includes(e.key)) {
      const left = (/** @type {HTMLElement} */ b) => b.getBoundingClientRect().left;
      while (buttons[next] && Math.abs(left(buttons[next]) - left(buttons[i])) > 1) next += step;
    }
    buttons[next]?.focus();
  });

  return { open };
}
