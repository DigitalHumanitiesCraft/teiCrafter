// Starts the editor: loads the edition beside the core, sets the language it
// names, checks its slots against edition.schema.json, and only then puts the
// interface of the core into the page and starts the composition root. A
// problem of the edition is shown with its slot, the reason and what is
// expected, in the language of the edition where it names one the core ships,
// else in English, and the editor does not start. This is the only module
// that imports the edition.

import { checkEdition, rulesProblems, withDefaults } from "./edition-check.js";
import { LANGUAGES, labelsData, language, setLabels, t } from "./labels.js";
import { escapeAttribute } from "./lib/escape.js";
import { setEdition } from "./slots.js";

const core = new URL("../", import.meta.url);

/**
 * A file of the core or the edition, revalidated with the server, so that
 * after an update no file of the old version runs beside the new ones.
 * @param {URL} url
 */
async function text(url) {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(t("boot.status", { path: url.pathname, status: String(r.status) }));
  return r.text();
}

/** A classic script, as OpenSeadragon ships, loaded before the modules that use it. @param {URL} url */
const script = (url) =>
  new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = url.href;
    s.addEventListener("load", resolve, { once: true });
    s.addEventListener("error", () => reject(new Error(t("boot.scriptNotLoaded", { path: url.pathname }))), { once: true });
    document.head.append(s);
  });

/**
 * The phases of the project rules of the edition, or why they cannot be read.
 * libxml2 is loaded on the page only for an edition that names rules.
 * @param {string} url relative to the page
 * @returns {Promise<{ phases: string[] } | { error: string }>}
 */
async function readRules(url) {
  try {
    const [lib, { inspectRules }, rules] = await Promise.all([import("../vendor/libxml2-wasm/lib/index.mjs"), import("./schematron.js"), text(new URL(url, document.baseURI))]);
    return inspectRules(lib, rules);
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** Shows why the editor does not start. @param {import("./edition-check.js").Problem[]} problems */
function showProblems(problems) {
  document.documentElement.lang = language();
  const section = document.createElement("main");
  section.className = "edition-problems";
  const heading = document.createElement("h1");
  heading.textContent = t("boot.problemsTitle");
  const intro = document.createElement("p");
  intro.textContent = t("boot.problemsIntro");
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

/**
 * The markup of the interface with each place {{key}} replaced by its text,
 * escaped for an attribute value, which also serves as text between tags, so
 * the page shows its first frame in the language of the edition.
 * @param {string} markup
 */
const translated = (markup) => markup.replace(/\{\{([\w.]+)\}\}/g, (_, key) => escapeAttribute(t(key)));

/** Ensures an initial loading indicator is visible even when an edition page starts with an empty body. */
function showLoading() {
  if (document.getElementById("boot-loading")) return;
  const note = Object.assign(document.createElement("p"), { id: "boot-loading", className: "boot-loading", textContent: t("boot.loading") });
  note.setAttribute("role", "status");
  note.setAttribute("aria-live", "polite");
  document.body.append(note);
}

showLoading();

/** @type {import("./edition-check.js").Problem[]} */
let problems = [];
/** @type {any} */
let edition;
try {
  edition = (await import("../../edition/edition.js")).default;
  // An unknown language is refused by the check below, in English.
  const chosen = LANGUAGES.includes(edition?.language) ? edition.language : "en";
  if (chosen !== "en") setLabels(chosen, JSON.parse(await text(new URL(`labels/${chosen}.json`, core))));
  problems = checkEdition(edition, JSON.parse(await text(new URL("edition.schema.json", core))));
  // The project rules are read as the worker will evaluate them, so a file or a phase the slot names wrongly stops the start instead of every acceptance.
  if (!problems.length && edition.projectRules) problems = rulesProblems(edition.projectRules, await readRules(edition.projectRules.url));
} catch (err) {
  problems = [{ slot: "edition.js", reason: t("boot.notLoaded", { error: err instanceof Error ? err.message : String(err) }), hint: t("boot.notLoadedHint") }];
}

if (problems.length) showProblems(problems);
else {
  try {
    if (edition.labels) setLabels(language(), labelsData().labels, edition.labels);
    const values = withDefaults(edition);
    setEdition(values);
    document.documentElement.lang = language();
    document.title = values.product;
    // No document is open yet, so nothing that acts on one is shown, also before the start page appears.
    document.body.dataset.empty = "";
    const shell = translated(await text(new URL("shell.html", core)));
    document.getElementById("boot-loading")?.remove();
    document.body.insertAdjacentHTML("afterbegin", shell);
    await script(new URL("vendor/openseadragon/openseadragon.min.js", core));
    await import("./app.js");
  } catch (err) {
    showProblems([{ slot: "core", reason: err instanceof Error ? err.message : String(err), hint: t("boot.notLoadedHint") }]);
  }
}
