// One tooltip for every control that carries data-tip. Its first line says what
// the control does, with the key from data-key beside it, an optional second
// line says how things stand. The words also reach assistive technology, as
// the description of the control while the tooltip shows. Nothing a task
// depends on stands only here.
//
// It is a popover, so it lies above modal dialogs and is never cut off by a
// pane. It stands above its control where there is room, because the text being
// worked on is below the toolbars.

const DELAY = 350;
/** How long a tooltip stays after a tap, so a touch screen names its icons too. */
const AFTER_TAP = 1800;
const GAP = 6;
const EDGE = 8;

export function attachTooltips() {
  const tip = Object.assign(document.createElement("div"), { id: "tooltip", className: "tooltip", role: "tooltip", popover: "manual" });
  const line = document.createElement("p");
  const action = document.createElement("span");
  const key = document.createElement("kbd");
  const state = Object.assign(document.createElement("p"), { className: "tooltip-state" });
  line.append(action, key);
  tip.append(line, state);
  document.body.append(tip);

  /** @type {HTMLElement | null} */
  let shownFor = null;
  /** @type {HTMLElement | null} */
  let wanted = null;
  let timer = 0;

  function write() {
    if (!shownFor) return;
    const [first, ...rest] = (shownFor.dataset.tip ?? "").split("\n");
    action.textContent = first;
    key.textContent = shownFor.dataset.key ?? "";
    key.hidden = !key.textContent;
    state.textContent = rest.join(" ");
    state.hidden = !state.textContent;
    const at = shownFor.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    const header = !shownFor.closest(".app-header, dialog") ? document.querySelector(".app-header") : null;
    const ceiling = header ? Math.max(2, header.getBoundingClientRect().bottom + GAP) : 2;
    const above = at.top - size.height - GAP;
    tip.style.top = `${above >= ceiling ? above : at.bottom + GAP}px`;
    tip.style.left = `${Math.max(EDGE, Math.min(at.left, document.documentElement.clientWidth - size.width - EDGE))}px`;
  }

  // A state that changes while its tooltip shows is shown changed.
  const changes = new MutationObserver(write);

  function hide() {
    clearTimeout(timer);
    wanted = null;
    if (!shownFor) return;
    changes.disconnect();
    const others = (shownFor.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((id) => id && id !== tip.id);
    if (others.length) shownFor.setAttribute("aria-describedby", others.join(" "));
    else shownFor.removeAttribute("aria-describedby");
    shownFor = null;
    tip.hidePopover();
  }

  /** @param {HTMLElement} el */
  function show(el) {
    hide();
    if (!el.dataset.tip || !el.checkVisibility()) return;
    // Focus that returns to the button of a popover while the popover closes
    // arrives inside that operation, where no popover may be shown; the
    // tooltip then follows in the next task, if its control still has the focus.
    try {
      tip.showPopover();
    } catch {
      setTimeout(() => {
        if (document.activeElement === el && !shownFor) show(el);
      });
      return;
    }
    shownFor = el;
    write();
    el.setAttribute("aria-describedby", [el.getAttribute("aria-describedby"), tip.id].filter(Boolean).join(" "));
    changes.observe(el, { attributes: true, attributeFilter: ["data-tip", "data-key"] });
  }

  const carrier = (/** @type {EventTarget | null} */ target) => (target instanceof Element ? /** @type {HTMLElement | null} */ (target.closest("[data-tip]")) : null);

  document.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    const el = carrier(e.target);
    if (el === (wanted ?? shownFor)) return;
    hide();
    if (!el) return;
    wanted = el;
    timer = setTimeout(() => show(el), DELAY);
  });
  document.documentElement.addEventListener("pointerleave", hide);
  document.addEventListener("focusin", (e) => {
    const el = carrier(e.target);
    if (el && /** @type {Element} */ (e.target).matches(":focus-visible")) show(el);
    else hide();
  });
  document.addEventListener("focusout", hide);
  document.addEventListener(
    "pointerdown",
    (e) => {
      hide();
      const el = e.pointerType === "touch" ? carrier(e.target) : null;
      if (!el) return;
      show(el);
      timer = setTimeout(hide, AFTER_TAP);
    },
    true,
  );
  // Escape takes the tooltip away and keeps its meaning for what lies below.
  document.addEventListener("keydown", (e) => e.key === "Escape" && hide(), true);
  document.addEventListener("scroll", hide, true);
}
