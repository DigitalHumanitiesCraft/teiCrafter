// The search for the identifier of a register entry in the authorities the
// register names (js/authority.js), in the form of a new entry and in the
// register panel. Opening it asks nothing: it says which hosts a search
// asks and that only the name in its field goes there, and a click or Enter
// asks them. Each authority answers for itself, so one that fails hides no
// other, and choosing a hit puts its identifier into the field of the entry.

import { askAuthority } from "./authority.js";
import { list, t } from "./labels.js";
import { arrowNavigation, renderResults, setStatus } from "./ui.js";

/** After this time without an answer the person reads that it takes longer, in milliseconds. */
const SLOW = 4000;
let count = 0;

/** Creates an element with properties and children. @param {string} tag @param {Record<string, any>} [props] @param {(Node | string)[]} [children] */
function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/**
 * The searches of a register, with their authorities: those that have a search and a host.
 * @param {import("./register.js").RegisterSource} r @param {Record<string, import("./valueeditors.js").Authority>} authorities
 */
export const searchesOf = (r, authorities) => (r.authorities ?? []).map((x) => ({ ...x, a: authorities[x.authority] })).filter((x) => x.a?.search && x.a.host);

/**
 * @param {{
 *   searches: ReturnType<typeof searchesOf>, fold: (s: string) => string,
 *   name: () => string, kind: () => string,
 *   choose: (field: string, id: string) => void, holder: (field: string, id: string) => string,
 * }} options `name` and `kind` give those of the entry, `choose` takes an
 *   identifier into a field of it, and `holder` names another entry that has
 *   the identifier already, or gives ""
 * @returns {HTMLElement}
 */
export function createAuthoritySearch({ searches, fold, name, kind, choose, holder }) {
  const id = `authority-search-${++count}`;
  const open = el("button", { type: "button", className: "link authority-open", textContent: t("authority.open", { labels: list(searches.map((s) => s.a.label)) }) });
  open.setAttribute("aria-expanded", "false");
  open.setAttribute("aria-controls", id);
  const note = el("p", { className: "field-hint", id: `${id}-note` });
  const query = el("input", { type: "search", autocomplete: "off", className: "authority-query" });
  query.setAttribute("aria-describedby", note.id);
  const ask = el("button", { type: "button", className: "authority-ask", textContent: t("authority.ask") });
  const parts = searches.map((s) => {
    const status = el("p", { className: "status" });
    status.setAttribute("role", "status");
    const part = { ...s, status, hits: el("ul", { className: "results" }), box: el("div", { hidden: true }) };
    part.hits.setAttribute("aria-label", s.a.label);
    part.box.append(el("h3", { className: "results-heading", textContent: s.a.label }), status, part.hits);
    return part;
  });
  const panel = el("div", { className: "authority-search", id, hidden: true }, [
    note,
    el("div", { className: "toolbar" }, [el("label", { className: "grow" }, [el("span", { className: "visually-hidden", textContent: t("authority.name") }), query]), ask]),
    ...parts.map((p) => p.box),
  ]);

  /** The type each authority is asked for: that of the kind of the entry, every one while the entry has no kind, null where it does not know the kind. @param {typeof parts[number]} p */
  const typeOf = (p) => (kind() && p.types ? (p.types[kind()] ?? null) : "");
  const asked = () => parts.filter((p) => typeOf(p) !== null);
  /** Says what a search sends where, for the kind the entry has now. */
  function inform() {
    const hosts = [...new Set(asked().map((p) => /** @type {string} */ (p.a.host)))];
    note.textContent = hosts.length ? t("authority.note", { hosts: list(hosts) }) : t("authority.noKind");
    /** @type {HTMLButtonElement} */ (ask).disabled = !hosts.length;
  }

  let searching = 0;
  /** @param {typeof parts[number]} p @param {string} words @param {string} type @param {number} mine */
  async function searchIn(p, words, type, mine) {
    const host = /** @type {string} */ (p.a.host);
    p.box.hidden = false;
    // Hits of an earlier name must not be chosen while this one runs.
    p.hits.replaceChildren();
    setStatus(p.status, "", t("authority.searching", { host }));
    const slow = window.setTimeout(() => mine === searching && setStatus(p.status, "", t("authority.slow", { host })), SLOW);
    try {
      const { hits, total } = await askAuthority(p.a, words, type, { fold });
      if (mine !== searching) return;
      setStatus(p.status, "", !hits.length ? t("authority.none", { name: words }) : total > hits.length ? t("authority.more", { count: hits.length, total }) : "");
      renderResults(
        p.hits,
        p.box,
        hits.map((h) => ({ id: h.id, title: h.name, meta: [h.dates, h.info, h.id].filter(Boolean).join(", ") })),
        (chosen) => {
          choose(p.field, chosen);
          const other = holder(p.field, chosen);
          setStatus(p.status, other ? "error" : "ok", other ? t("authority.held", { id: chosen, name: other }) : t("authority.chosen", { id: chosen }));
        },
      );
      // The hits stand below the field, often out of sight, so the search moves up while the person is still in it.
      if (panel.contains(document.activeElement)) open.scrollIntoView({ block: "start" });
    } catch (err) {
      if (mine === searching) setStatus(p.status, "error", err instanceof Error ? err.message : String(err));
    } finally {
      clearTimeout(slow);
    }
  }
  function search() {
    const words = /** @type {HTMLInputElement} */ (query).value.trim().replace(/\s+/g, " ");
    inform();
    if (!words) {
      query.focus();
      return;
    }
    const mine = ++searching;
    for (const p of parts) {
      const type = typeOf(p);
      if (type === null) p.box.hidden = true;
      else searchIn(p, words, type, mine);
    }
  }

  function toggle(/** @type {boolean} */ shown) {
    panel.hidden = !shown;
    open.setAttribute("aria-expanded", String(shown));
    if (!shown) {
      searching++;
      open.focus();
      return;
    }
    /** @type {HTMLInputElement} */ (query).value = name();
    for (const p of parts) p.box.hidden = true;
    inform();
    query.focus();
  }
  open.addEventListener("click", () => toggle(panel.hidden));
  ask.addEventListener("click", search);
  arrowNavigation(panel, ".result", query);
  // The keys of the search stay in it: Enter would add the entry around it, the arrows would move twice.
  panel.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp") e.stopPropagation();
    if (e.key === "Enter" && e.target === query) {
      e.preventDefault();
      search();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      toggle(false);
    }
  });
  const box = el("div", { className: "authority-box" }, [open, panel]);
  // The kind of a new entry may change while the search is open.
  box.addEventListener("focusin", inform);
  return box;
}
