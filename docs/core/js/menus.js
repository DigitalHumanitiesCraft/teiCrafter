// The menus of the bars: a button and the popover it opens, which the platform
// closes on Escape and on a press elsewhere. Here they get what it leaves out,
// the arrow keys, and closing after a control that leads somewhere else.

/** The controls of a panel the arrow keys reach, in their order. @param {HTMLElement} panel */
const controls = (panel) => /** @type {HTMLElement[]} */ ([...panel.querySelectorAll("button, input, select, a[href]")]).filter((el) => el.checkVisibility() && !(/** @type {any} */ (el).disabled));

export function attachMenus() {
  // A menu opened by pointer leaves the focus in the text; going on there by keyboard closes it, since it would cover what opens next.
  document.addEventListener("keydown", (e) => {
    const open = /** @type {HTMLElement | null} */ (document.querySelector(".menu-panel:popover-open"));
    const at = /** @type {Element} */ (e.target);
    if (open && !open.contains(at) && !at.closest(".menu-button") && !["Escape", "Control", "Shift", "Alt", "Meta"].includes(e.key)) open.hidePopover();
  }, true);
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(".menu-button[popovertarget]"))) {
    const panel = /** @type {HTMLElement} */ (document.getElementById(/** @type {string} */ (button.getAttribute("popovertarget"))));

    // A pointer leaves the focus where it was, so whoever works in the text goes on there.
    button.addEventListener("mousedown", (e) => e.preventDefault());
    panel.addEventListener("mousedown", (e) => {
      if (/** @type {Element} */ (e.target).closest("button")) e.preventDefault();
    });

    button.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown") return;
      e.preventDefault();
      if (!panel.matches(":popover-open")) button.click();
      controls(panel)[0]?.focus();
    });
    panel.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const all = controls(panel);
      const i = all.indexOf(/** @type {HTMLElement} */ (e.target));
      if (i < 0) return;
      e.preventDefault();
      if (e.key === "ArrowUp" && i === 0) button.focus();
      else all[Math.min(i + (e.key === "ArrowDown" ? 1 : -1), all.length - 1)].focus();
    });

    // Closed before the control acts, so a dialog it opens gives the focus back to the button and not to a hidden row.
    panel.addEventListener(
      "click",
      (e) => {
        if (/** @type {Element} */ (e.target).closest("[data-closes]")) panel.hidePopover();
      },
      true,
    );

    // Anchor positioning in css/app.css places the panel; a browser without it gets the same place from here.
    if (!CSS.supports("position-area: block-end")) {
      panel.addEventListener("toggle", (/** @type {any} */ e) => {
        if (e.newState !== "open") return;
        const at = button.getBoundingClientRect();
        panel.style.top = `${at.bottom}px`;
        panel.style.left = `${Math.max(0, Math.min(at.left, window.innerWidth - panel.offsetWidth))}px`;
      });
    }
  }
}
