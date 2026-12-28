// Small interface helpers shared by the dialogs and the composition root.

export const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));

/**
 * An icon of the sprite in index.html. With a name it stands for that name,
 * without one it is decoration beside words.
 * @param {string} id @param {string} [name]
 */
export function icon(id, name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  if (name) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", name);
  } else svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${id}`);
  svg.append(use);
  return svg;
}

/**
 * Per-browser conveniences under the storage key of the edition; blocked
 * storage only loses the preference.
 * @param {string} prefix
 */
export function preferences(prefix) {
  return {
    get: (/** @type {string} */ key) => {
      try {
        return localStorage.getItem(`${prefix}:${key}`);
      } catch {
        return null;
      }
    },
    set: (/** @type {string} */ key, /** @type {string} */ value) => {
      try {
        localStorage.setItem(`${prefix}:${key}`, value);
        return true;
      } catch {
        // Not persisted; the choice holds for this session.
        return false;
      }
    },
  };
}

/** @param {HTMLElement} el @param {"ok" | "error" | ""} state @param {string} message */
/**
 * Places a floating element below a place of the text, or above it where
 * there is no room below, inside the window with a margin of 8 pixels.
 * @param {HTMLElement} el @param {{ left: number, top: number, bottom: number }} at
 * @param {number} width the width to assume while the element has none yet @param {number} gap
 */
export function placeAt(el, at, width, gap) {
  el.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - (el.offsetWidth || width) - 8))}px`;
  const below = at.bottom + gap;
  el.style.top = `${below + el.offsetHeight < window.innerHeight - 8 ? below : Math.max(8, at.top - el.offsetHeight - gap)}px`;
}

export function setStatus(el, state, message) {
  el.dataset.state = state;
  el.textContent = message;
}

/**
 * Arrow keys move through the items of a result list, and up from the first
 * item returns to the search field above it.
 * @param {HTMLElement} container @param {string} itemSelector @param {HTMLElement} field
 */
export function arrowNavigation(container, itemSelector, field) {
  field.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "ArrowDown") return;
    e.preventDefault();
    /** @type {HTMLElement | null} */ (container.querySelector(itemSelector))?.focus();
  });
  container.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    const current = /** @type {HTMLElement} */ (e.target);
    if (!current.matches?.(itemSelector) || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    const all = /** @type {HTMLElement[]} */ ([...container.querySelectorAll(itemSelector)]);
    const i = all.indexOf(current);
    if (e.key === "ArrowUp" && i === 0) field.focus();
    else all[Math.min(Math.max(i + (e.key === "ArrowDown" ? 1 : -1), 0), all.length - 1)].focus();
  });
}

/**
 * Asks a question in a modal dialog and resolves to the value of the chosen
 * button, or "" when it is dismissed with Escape or while another question is
 * open. The first choice is the safe one and receives the focus. `items` are
 * listed below the text, all of them, since the answer speaks of each.
 * @param {{ title: string, text: string, items?: string[], choices: { value: string, label: string, primary?: boolean }[] }} question
 * @returns {Promise<string>}
 */
export function ask({ title, text, items = [], choices }) {
  const box = /** @type {HTMLDialogElement} */ ($("ask-dialog"));
  // One question at a time: a second one while the first is open would replace
  // its buttons, so it is answered as dismissed, the safe answer.
  if (box.open) return Promise.resolve("");
  $("ask-title").textContent = title;
  $("ask-text").textContent = text;
  box.querySelector("ul")?.remove();
  if (items.length) {
    const list = document.createElement("ul");
    list.append(...items.map((item) => Object.assign(document.createElement("li"), { textContent: item })));
    $("ask-text").after(list);
  }
  $("ask-actions").replaceChildren(
    ...choices.map((c) => Object.assign(document.createElement("button"), { type: "submit", value: c.value, textContent: c.label, className: c.primary ? "primary" : "" })),
  );
  box.returnValue = "";
  box.showModal();
  /** @type {HTMLElement} */ (box.querySelector("button")).focus();
  return new Promise((resolve) => box.addEventListener("close", () => resolve(box.returnValue), { once: true }));
}

/**
 * What tells one entry of a register or an authority from another, whole and
 * with the dates of the entry shortened to years, which are enough to choose
 * by. An identifier that holds a date is no date and stays whole.
 * @param {(string | undefined | null | false)[]} parts @param {string} [dates] the dates of the entry
 */
export function factsOf(parts, dates) {
  const said = parts.filter(Boolean);
  return { meta: said.join(", "), brief: said.map((x) => (x === dates ? dates.replace(/\b(\d{4})-\d\d-\d\d\b/g, "$1") : x)).join(", ") };
}

/**
 * Fills a result list with one button per item; choosing one marks it as
 * pressed, unmarks earlier choices within `scope`, and hands its id on with
 * the item, which may carry more than the list shows. `brief` stands in place of
 * `meta`, whose whole text then shows on hover.
 * @template {{ id: string, title: string, meta: string, brief?: string }} Item
 * @param {HTMLElement} list @param {HTMLElement} scope
 * @param {Item[]} items
 * @param {(id: string, item: Item) => void} onPick
 */
export function renderResults(list, scope, items, onPick) {
  list.replaceChildren();
  for (const item of items) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "result" });
    b.dataset.id = item.id;
    b.append(Object.assign(document.createElement("strong"), { textContent: item.title }), Object.assign(document.createElement("span"), { textContent: item.brief ?? item.meta, title: item.meta }));
    b.addEventListener("click", () => {
      for (const other of scope.querySelectorAll(".result")) other.removeAttribute("aria-pressed");
      b.setAttribute("aria-pressed", "true");
      onPick(item.id, item);
    });
    const li = document.createElement("li");
    li.append(b);
    list.append(li);
  }
}

/** @type {WeakMap<object, WeakMap<object, boolean>>} */
const docEqCache = new WeakMap();

/**
 * Equality of two immutable CodeMirror Text snapshots, memoized per pair so
 * repeated checks after an edit that restores the original length scan the
 * changed leaf at most once across all modules.
 * @param {any} a @param {any} b
 */
export function sameDoc(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  let map = docEqCache.get(a);
  if (map?.has(b)) return /** @type {boolean} */ (map.get(b));
  const equal = typeof a.eq === "function" ? a.eq(b) : false;
  if (!map) docEqCache.set(a, (map = new WeakMap()));
  map.set(b, equal);
  let rev = docEqCache.get(b);
  if (!rev) docEqCache.set(b, (rev = new WeakMap()));
  rev.set(a, equal);
  return equal;
}
