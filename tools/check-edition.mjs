// One command that checks an edition and reports in plain sentences, with exit
// code 1 on any problem: the copy of the core against its hash list and its
// boundary, the slots of edition.js, the project rules against the subset of
// Schematron the editor evaluates and the phases the slots name, the action registry against the schema
// of the edition, the template of a new document against the fields of its
// form, the registry against the annotation document of the project in both
// directions, and the document index against the documents.
//
//   node tools/check-edition.mjs [DIR] [--annotation FILE] [--require-annotation]
//
// DIR is an edition repository, which holds docs/core, docs/edition and
// docs/data, or an edition folder with edition/ and data/ beside no core, as
// the test editions of this repository; such a folder is checked with the
// core of this checkout. By default DIR is this repository. FILE is the
// annotation document, by default knowledge/annotation.md of DIR. Without
// one the check says so and fails only with --require-annotation.

import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { buildIndex } from "./build-document-index.mjs";
import { manifestProblems } from "./core-manifest.mjs";
import { structureProblems } from "./check-structure.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));

/**
 * @typedef {{ name: string, values: string[], register: boolean }} AnnotatedAttribute
 * @typedef {{ key: string, line: number, fields: Set<string>, attributes: AnnotatedAttribute[] }} AnnotatedEntry
 * @typedef {{ entries: AnnotatedEntry[], problems: string[] }} Annotation
 * @typedef {{ check: string, problems: string[], notes: string[], skipped?: boolean }} Result
 *   `skipped` when the check had nothing to compare, as without an annotation document
 */

/** The fields an entry of the annotation document must carry (its section "Form of an entry"). */
const MANDATORY = ["Guidelines", "Meaning here", "Applies to", "Example"];

/**
 * The key of a kind of mark as the annotation document writes it: the element
 * name, then the fixed attribute values sorted by name.
 * @param {string} element @param {Record<string, string>} [fixed]
 */
export const keyOf = (element, fixed = {}) =>
  `${element}${Object.keys(fixed)
    .sort()
    .map((n) => `[@${n}="${fixed[n]}"]`)
    .join("")}`;

/**
 * Reads the entries of an annotation document in the form its last section
 * describes: a heading "### `key`" per entry, a line "- Field: text" per
 * field, and under "- Attribute `name`: ..." indented lines "- Value `v`: ..."
 * and "- Register: ...". A key the form does not allow and a missing
 * mandatory field are problems of the document.
 * @param {string} text
 * @returns {Annotation}
 */
export function readAnnotation(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^## Entries\s*$/.test(l));
  if (start < 0) return { entries: [], problems: ["has no section \"## Entries\", so it is not in the form a check can read"] };
  /** @type {AnnotatedEntry[]} */
  const entries = [];
  const problems = [];
  /** @type {AnnotatedAttribute | null} */
  let attribute = null;
  for (let i = start + 1; i < lines.length && !/^## /.test(lines[i]); i++) {
    const line = lines[i];
    const heading = /^### (.*)$/.exec(line);
    if (heading) {
      attribute = null;
      const key = /^`([A-Za-z_][\w.:-]*(?:\[@[A-Za-z_][\w.:-]*="[^"<>&]*"\])*)`\s*$/.exec(heading[1].trim());
      if (!key) {
        problems.push(`line ${i + 1}: the heading ${heading[1].trim()} is no key in backticks, such as \`lg[@type="stanza"]\``);
        continue;
      }
      // Fixed values in any order name the same kind of mark.
      const [, element, rest] = /** @type {RegExpExecArray} */ (/^([^[]+)(.*)$/.exec(key[1]));
      const fixed = Object.fromEntries([...rest.matchAll(/\[@([^=]+)="([^"]*)"\]/g)].map((m) => [m[1], m[2]]));
      entries.push({ key: keyOf(element, fixed), line: i + 1, fields: new Set(), attributes: [] });
      continue;
    }
    const entry = entries.at(-1);
    if (!entry) continue;
    const field = /^- ([A-Z][\w -]*?)(?: `([^`]+)`)?:/.exec(line);
    if (field) {
      entry.fields.add(field[1]);
      attribute = null;
      if (field[1] === "Attribute") {
        if (!field[2]) problems.push(`line ${i + 1}: an Attribute line names no attribute in backticks`);
        else entry.attributes.push((attribute = { name: field[2], values: [], register: false }));
      }
      continue;
    }
    const sub = /^ {2,}- (Value `([^`]*)`|Register):/.exec(line);
    if (sub && attribute) {
      if (sub[2] !== undefined) attribute.values.push(sub[2]);
      else attribute.register = true;
    }
  }
  for (const e of entries) {
    const lacking = MANDATORY.filter((f) => !e.fields.has(f));
    if (lacking.length) problems.push(`line ${e.line}: the entry \`${e.key}\` lacks ${lacking.join(", ")}`);
  }
  const keys = entries.map((e) => e.key);
  for (const key of new Set(keys.filter((k, i) => keys.indexOf(k) !== i))) problems.push(`the entry \`${key}\` stands twice`);
  return { entries, problems };
}

/**
 * The differences between the action registry and the annotation document,
 * in both directions: kinds of mark, their attributes, the allowed values of
 * an attribute and whether it points into a register. Entries that differ
 * only by their parent (within) share one key, as one entry of the document.
 * @param {{ element: string, fixed?: Record<string, string>, attributes?: { name: string, values?: (string | { value: string })[], registers?: string[], authorities?: Record<string, string> }[] }[]} actions
 * @param {AnnotatedEntry[]} entries
 * @returns {string[]}
 */
export function compareAnnotation(actions, entries) {
  /** @type {Map<string, Map<string, { values: Set<string> | null, register: boolean }>>} */
  const registry = new Map();
  for (const a of actions) {
    const key = keyOf(a.element, a.fixed);
    const attributes = registry.get(key) ?? new Map();
    registry.set(key, attributes);
    for (const x of a.attributes ?? []) {
      const values = x.values ? new Set(x.values.map((v) => (typeof v === "string" ? v : v.value))) : null;
      const register = !!(x.registers?.length || Object.keys(x.authorities ?? {}).length);
      attributes.set(x.name, { values, register });
    }
  }
  const documented = new Map(entries.map((e) => [e.key, e]));
  const problems = [];
  for (const key of registry.keys()) if (!documented.has(key)) problems.push(`\`${key}\` stands in the registry without an entry in the annotation document`);
  for (const key of documented.keys()) if (!registry.has(key)) problems.push(`\`${key}\` has an entry in the annotation document and no action in the registry`);
  for (const [key, attributes] of registry) {
    const entry = documented.get(key);
    if (!entry) continue;
    const named = new Map(entry.attributes.map((x) => [x.name, x]));
    for (const name of attributes.keys()) if (!named.has(name)) problems.push(`\`${key}\`: the registry edits @${name}, which the annotation document does not describe`);
    for (const name of named.keys()) if (!attributes.has(name)) problems.push(`\`${key}\`: the annotation document describes @${name}, which the registry does not edit`);
    for (const [name, rule] of attributes) {
      const doc = named.get(name);
      if (!doc) continue;
      const listed = new Set(doc.values);
      if (rule.values) {
        for (const v of rule.values) if (!listed.has(v)) problems.push(`\`${key}\` @${name}: the registry allows the value ${v}, which the annotation document does not list`);
      }
      for (const v of listed) if (!rule.values?.has(v)) problems.push(`\`${key}\` @${name}: the annotation document lists the value ${v}, which the registry does not allow`);
      if (rule.register !== doc.register) {
        problems.push(rule.register ? `\`${key}\` @${name}: the registry points into a register, which the annotation document does not name` : `\`${key}\` @${name}: the annotation document names a register, and the registry points into none`);
      }
    }
  }
  return problems;
}

/**
 * Where the parts of an edition lie: the folder that holds edition/ and data/,
 * the core it runs with, and the repository root its knowledge lies in.
 * @param {string} dir
 */
export function layoutOf(dir) {
  if (existsSync(join(dir, "docs", "edition", "edition.js"))) return { site: join(dir, "docs"), core: join(dir, "docs", "core"), ownCore: true, root: dir };
  if (existsSync(join(dir, "edition", "edition.js"))) {
    const own = existsSync(join(dir, "core", "VERSION.json"));
    return { site: dir, core: own ? join(dir, "core") : join(REPO, "docs", "core"), ownCore: own, root: dir };
  }
  return null;
}

/**
 * Every check of an edition, each with its problems and notes.
 * @param {string} dir an edition repository or an edition folder
 * @param {{ annotation?: string, requireAnnotation?: boolean }} [options]
 * @returns {Promise<Result[]>}
 */
export async function checkEditionFolder(dir, { annotation, requireAnnotation = false } = {}) {
  const layout = layoutOf(dir);
  if (!layout) return [{ check: "edition", problems: [`${dir} holds neither docs/edition/edition.js nor edition/edition.js`], notes: [] }];
  const { site, core, ownCore, root } = layout;
  /** @type {Result[]} */
  const results = [];

  // The core: its bytes against its list, and its boundary.
  const coreProblems = [...manifestProblems(core), ...structureProblems(core)];
  results.push({
    check: "core",
    problems: coreProblems,
    notes: coreProblems.length ? [] : [ownCore ? `${relative(process.cwd(), core) || "."} matches its MANIFEST.sha256 and keeps the boundary of the core` : `the folder has no core of its own; it was checked with the core of this checkout, ${core}`],
  });

  // The slots of edition.js, with the check of the core it runs with.
  const { checkEdition, withDefaults } = await import(pathToFileURL(join(core, "js", "edition-check.js")).href);
  const schema = JSON.parse(readFileSync(join(core, "edition.schema.json"), "utf8"));
  /** @type {any} */
  let edition;
  try {
    // A changed module is read anew, which Node would otherwise answer from its module cache.
    const module = join(site, "edition", "edition.js");
    edition = (await import(`${pathToFileURL(module).href}?mtime=${statSync(module).mtimeMs}`)).default;
  } catch (err) {
    results.push({ check: "slots", problems: [`edition/edition.js cannot be loaded: ${err instanceof Error ? err.message : err}`], notes: [] });
    return results;
  }
  const slotProblems = checkEdition(edition, schema).map((/** @type {{ slot: string, reason: string, hint?: string }} */ p) => `${p.slot}: ${p.reason}${p.hint ? ` ${p.hint}` : ""}`);
  results.push({ check: "slots", problems: slotProblems, notes: slotProblems.length ? [] : [`edition.js fills ${Object.keys(edition).length} slots, each as edition.schema.json allows`] });
  if (slotProblems.length) return results;
  const slots = withDefaults(edition);
  /** A path of the edition is relative to the page, so core/ is the core and the rest lies in the folder. @param {string} url */
  const fileOf = (url) => (url.startsWith("core/") ? join(core, url.slice(5)) : join(site, url));

  // The project rules as the start of the editor reads them: the file, the subset of Schematron and the phases the slot names.
  if (slots.projectRules) {
    const { rulesProblems } = await import(pathToFileURL(join(core, "js", "edition-check.js")).href);
    const { inspectRules } = await import(pathToFileURL(join(core, "js", "schematron.js")).href);
    const lib = await import(pathToFileURL(join(core, "vendor", "libxml2-wasm", "lib", "index.mjs")).href);
    /** @type {{ phases: string[] } | { error: string }} */
    let read;
    try {
      read = inspectRules(lib, readFileSync(fileOf(slots.projectRules.url), "utf8"));
    } catch (err) {
      read = { error: err instanceof Error ? err.message : String(err) };
    }
    const problems = rulesProblems(slots.projectRules, read).map((/** @type {{ slot: string, reason: string, hint: string }} */ p) => `${p.slot}: ${p.reason}. ${p.hint}`);
    results.push({ check: "rules", problems, notes: problems.length || "error" in read ? [] : [`${slots.projectRules.url} reads in the subset the editor evaluates, with the phases ${read.phases.join(", ")}`] });
  } else results.push({ check: "rules", problems: [], notes: ["the edition names no project rules"] });

  // The registry against the schema: what the editor refuses at load.
  /** @type {any[]} */
  let actions = [];
  if (slots.actions) {
    const { checkAgainstSchema, loadActions } = await import(pathToFileURL(join(core, "js", "actions.js")).href);
    const { schemaReader } = await import(pathToFileURL(join(core, "js", "schema.js")).href);
    const registry = JSON.parse(readFileSync(fileOf(slots.actions), "utf8"));
    actions = registry.actions ?? [];
    const chosen = slots.schemas.find((/** @type {{ url: string }} */ s) => !/^[a-z]+:/i.test(s.url) && existsSync(fileOf(s.url)));
    const loaded = loadActions(registry);
    const notes = [];
    if (chosen) {
      checkAgainstSchema(loaded, schemaReader(readFileSync(fileOf(chosen.url), "utf8")));
      notes.push(`${loaded.length} actions, checked against ${chosen.label}${chosen.fallback ? ", a fallback that allows almost everything" : ""}`);
    } else notes.push("no schema of the edition lies in the folder, so the actions were checked only for their form");
    results.push({ check: "registry", problems: loaded.filter((/** @type {any} */ a) => a.refused).map((/** @type {any} */ a) => `${a.id ?? "?"}: ${a.refused}`), notes });
  } else results.push({ check: "registry", problems: [], notes: ["the edition names no registry, so it offers no actions"] });

  // The forms of new text against the schema, which the editor writes without asking it.
  if (slots.insertions?.forms) {
    const { formProblem } = await import(pathToFileURL(join(core, "js", "insert.js")).href);
    const { schemaReader } = await import(pathToFileURL(join(core, "js", "schema.js")).href);
    const chosen = slots.schemas.find((/** @type {{ url: string }} */ s) => !/^[a-z]+:/i.test(s.url) && existsSync(fileOf(s.url)));
    const reader = chosen ? schemaReader(readFileSync(fileOf(chosen.url), "utf8")) : null;
    const { from, to } = slots.insertions.exchange ?? {};
    const forms = Object.entries({ ...slots.insertions.forms, ...(from ? { "exchange.from": { elements: [from] }, "exchange.to": { elements: [to] } } : {}) });
    const problems = reader ? forms.map(([name, form]) => [name, formProblem(form, reader)]).filter(([, why]) => why).map(([name, why]) => `${name}: ${why}`) : [];
    results.push({ check: "insertions", problems, notes: [reader ? `${forms.length} forms of new text, checked against ${chosen.label}` : "no schema of the edition lies in the folder, so the forms of new text were not checked"] });
  }

  // The template of a new document: its places against the fields of the form, and whether it is well-formed once filled.
  if (slots.newDocument && !slots.newDocument.template.startsWith("core/")) {
    const { fillTemplate, templateProblems } = await import(pathToFileURL(join(core, "js", "template.js")).href);
    const lib = await import(pathToFileURL(join(core, "vendor", "libxml2-wasm", "lib", "index.mjs")).href);
    const { template, fields, texts } = slots.newDocument;
    const problems = [];
    if (!existsSync(fileOf(template))) problems.push(`the template ${template} is missing`);
    else {
      const text = readFileSync(fileOf(template), "utf8");
      problems.push(...templateProblems(text, slots.newDocument).map((/** @type {string} */ m) => `${template}: ${m}`));
      if (!problems.length) {
        const values = Object.fromEntries([{ name: "title" }, ...fields].map((/** @type {{ name: string, placeholder?: string }} */ f) => [f.name, f.placeholder ?? "x"]));
        try {
          lib.XmlDocument.fromString(fillTemplate(text, { ...texts, ...values }, ["<p/>"]).text).dispose();
        } catch (err) {
          problems.push(`${template} is not well-formed: ${(err instanceof Error ? err.message : String(err)).trim()}`);
        }
      }
    }
    results.push({ check: "template", problems, notes: problems.length ? [] : [`${template} fits its ${fields.length} field${fields.length === 1 ? "" : "s"} and is well-formed. Whether it is valid shows the first new document`] });
  }

  // The registry against the annotation document of the project.
  const file = annotation ? resolve(annotation) : join(root, "knowledge", "annotation.md");
  if (!existsSync(file)) {
    const said = `there is no annotation document at ${relative(process.cwd(), file)}; name one with --annotation`;
    results.push({ check: "annotation", problems: requireAnnotation ? [said] : [], notes: requireAnnotation ? [] : [said], skipped: !requireAnnotation });
  } else {
    const { entries, problems } = readAnnotation(readFileSync(file, "utf8"));
    const all = [...problems.map((p) => `${relative(process.cwd(), file)} ${p}`), ...compareAnnotation(actions, entries)];
    results.push({ check: "annotation", problems: all, notes: all.length ? [] : [`${entries.length} entries of ${relative(process.cwd(), file)} match the registry`] });
  }

  // The document index against the files it lists.
  if (slots.documents) {
    const indexFile = fileOf(slots.documents);
    const problems = [];
    if (!existsSync(indexFile)) problems.push(`the document index ${slots.documents} is missing; build it with node tools/build-document-index.mjs ${relative(process.cwd(), site) || "."}`);
    else {
      const written = readFileSync(indexFile, "utf8").replace(/\r\n/g, "\n");
      const entries = JSON.parse(written).collections.flatMap((/** @type {any} */ c) => c.documents.map((/** @type {any} */ d) => ({ objectId: d.objectId, collection: c.key, target: d.path })));
      try {
        if ((await buildIndex(site, { entries })) !== written) problems.push(`the document index ${slots.documents} is not in step with its documents; rebuild it with node tools/build-document-index.mjs ${relative(process.cwd(), site) || "."}`);
      } catch (err) {
        problems.push(`the document index ${slots.documents}: ${err instanceof Error ? err.message : err}`);
      }
    }
    results.push({ check: "documents", problems, notes: problems.length ? [] : [`${slots.documents} is in step with its documents`] });
  } else results.push({ check: "documents", problems: [], notes: ["the edition names no document index, so documents are opened from the computer"] });
  return results;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values, positionals } = parseArgs({ options: { annotation: { type: "string" }, "require-annotation": { type: "boolean" } }, allowPositionals: true });
  const dir = resolve(positionals[0] ?? REPO);
  const results = await checkEditionFolder(dir, { annotation: values.annotation, requireAnnotation: values["require-annotation"] });
  for (const r of results) {
    for (const p of r.problems) console.log(`problem  ${r.check}: ${p}`);
    for (const n of r.notes) console.log(`${r.skipped ? "skipped" : "ok     "}  ${r.check}: ${n}`);
  }
  const count = results.reduce((n, r) => n + r.problems.length, 0);
  console.log(count ? `${count} problem${count === 1 ? "" : "s"} in ${dir}` : `${dir}: the edition passes every check`);
  if (count) process.exitCode = 1;
}
