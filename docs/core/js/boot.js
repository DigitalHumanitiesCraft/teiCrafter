// Starts the editor: loads the edition beside the core, checks its slots
// against edition.schema.json, and only then puts the interface of the core
// into the page and starts the composition root. A problem of the edition is
// shown with its slot, the reason and what is expected, and the editor does
// not start. This is the only module that imports the edition.

import { checkEdition, withDefaults } from "./edition-check.js";
import { setEdition } from "./slots.js";

const core = new URL("../", import.meta.url);

/**
 * A file of the core or the edition, revalidated with the server, so that
 * after an update no file of the old version runs beside the new ones.
 * @param {URL} url
 */
async function text(url) {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${url.pathname}: Status ${r.status}`);
  return r.text();
}

/** A classic script, as OpenSeadragon ships, loaded before the modules that use it. @param {URL} url */
const script = (url) =>
  new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = url.href;
    s.addEventListener("load", resolve, { once: true });
    s.addEventListener("error", () => reject(new Error(`${url.pathname} nicht geladen`)), { once: true });
    document.head.append(s);
  });

/** Shows why the editor does not start. @param {import("./edition-check.js").Problem[]} problems */
function showProblems(problems) {
  const section = document.createElement("main");
  section.className = "edition-problems";
  const heading = document.createElement("h1");
  heading.textContent = "Die Edition kann nicht geladen werden";
  const intro = document.createElement("p");
  intro.textContent = "Der Editor startet erst, wenn edition/edition.js diese Probleme nicht mehr hat:";
  const list = document.createElement("ul");
  for (const p of problems) {
    const item = document.createElement("li");
    const slot = document.createElement("code");
    slot.textContent = p.slot;
    item.append(slot, ` ${p.reason}. ${p.hint}`);
    list.append(item);
  }
  section.append(heading, intro, list);
  document.body.replaceChildren(section);
}

/** @type {import("./edition-check.js").Problem[]} */
let problems = [];
/** @type {any} */
let edition;
try {
  edition = (await import("../../edition/edition.js")).default;
  problems = checkEdition(edition, JSON.parse(await text(new URL("edition.schema.json", core))));
} catch (err) {
  problems = [{ slot: "edition.js", reason: `lässt sich nicht laden (${err instanceof Error ? err.message : err})`, hint: "Erwartet wird ein Modul edition/edition.js neben dem Ordner core/." }];
}

if (problems.length) showProblems(problems);
else {
  const values = withDefaults(edition);
  setEdition(values);
  document.title = values.product;
  document.body.insertAdjacentHTML("afterbegin", await text(new URL("shell.html", core)));
  await script(new URL("vendor/openseadragon/openseadragon.min.js", core));
  await import("./app.js");
}
