// Checks a proposal file before a person loads it, by the rules of the editor
// itself: which proposals find their passage, why the others do not, and
// whether the document stays valid when a person accepts them one after the
// other in the order the editor leads through them. Exit code 1 where a
// proposal needs attention.
//
//   node tools/check-proposals.mjs EDITION DOCUMENT PROPOSALS
//
// EDITION is an edition repository or an edition folder, as for
// tools/check-edition.mjs. DOCUMENT is the TEI file as saved, PROPOSALS a file
// in the form of knowledge/data.md, section "Proposal file". The tool writes
// nothing and asks no service. The core is that of this checkout.

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkAgainstSchema, entryFor, loadActions, tags, wrapChanges, wrapping } from "../docs/core/js/actions.js";
import { withDefaults } from "../docs/core/js/edition-check.js";
import { likelyFirst, paragraphAt, partChanges } from "../docs/core/js/parts.js";
import { declarationEdits, dropProposal, partEntries, proposalField, readProposals, setProposals, walkOrder } from "../docs/core/js/proposals.js";
import { schemaFindings } from "../docs/core/js/relaxng.js";
import { schemaReader } from "../docs/core/js/schema.js";
import { valuesProblem } from "../docs/core/js/valueeditors.js";
import { EditorState } from "../docs/core/vendor/codemirror/codemirror.js";
import * as lib from "../docs/core/vendor/libxml2-wasm/lib/index.mjs";
import * as raw from "../docs/core/vendor/libxml2-wasm/lib/libxml2.mjs";
import { layoutOf } from "./check-edition.mjs";

const CORE = fileURLToPath(new URL("../docs/core/", import.meta.url));
const TEI = { t: "http://www.tei-c.org/ns/1.0" };
const PARSE = { encoding: "utf-8", option: lib.ParseOption.XML_PARSE_NONET | lib.ParseOption.XML_PARSE_HUGE };

/** A text on one line, cut to a length that names it. @param {string} text */
const short = (text) => [...text.replace(/<[^<>]*>/g, "").replace(/\s+/g, " ").trim()].slice(0, 60).join("");

/**
 * The findings of a proposal file, the placed proposals in the order the
 * editor leads through them, then those it leaves out.
 * @param {string} dir the edition @param {string} source the text of the document @param {any} json the parsed proposal file
 * @returns {Promise<{ id: string, problem: string, line: string }[]>} `problem` is "" for a proposal that can be accepted
 */
export async function checkProposals(dir, source, json) {
  const layout = layoutOf(dir);
  if (!layout) throw new Error(`${dir} holds neither docs/edition/edition.js nor edition/edition.js`);
  const edition = withDefaults((await import(pathToFileURL(join(layout.site, "edition", "edition.js")).href)).default);
  if (!edition.review) throw new Error("the edition has no slot review, so its editor loads no proposals");
  const fileOf = (/** @type {string} */ url) => (url.startsWith("core/") ? join(CORE, url.slice(5)) : join(layout.site, url));

  const rng = readFileSync(fileOf(edition.schemas[0].url), "utf8");
  const reader = schemaReader(rng);
  const actions = loadActions(JSON.parse(readFileSync(fileOf(edition.actions), "utf8")));
  checkAgainstSchema(actions, reader);
  const validator = lib.RelaxNGValidator.fromDoc(lib.XmlDocument.fromString(rng, PARSE));
  const findings = (/** @type {string} */ xml) => schemaFindings(lib, raw, validator, xml);

  const text = source.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  const doc = lib.XmlDocument.fromString(text, PARSE);
  const idnos = Object.fromEntries(doc.find("//t:teiHeader/t:fileDesc//t:idno", TEI).map((/** @type {any} */ n) => [n.attr("type")?.value ?? "", n.content.trim()]));
  doc.dispose();
  const sources = { registers: edition.registers, authorities: edition.authorities, docText: () => text };
  const { textView } = edition;
  const read = readProposals(json, text, {
    documentId: edition.review.documentId(idnos),
    actions: actions.filter((/** @type {any} */ a) => !a.refused),
    values: (action, attrs) => valuesProblem(action, attrs, sources, (name, value) => reader.field(action.element, name)?.check(value) ?? ""),
    // The rules the editor gives the action menu, without the part the text view shows.
    passage: { only: edition.passages?.elements ?? null, blocks: [...textView.blocks, ...(textView.cells ?? []), textView.pageBreak, textView.columnBreak].filter(Boolean), lineBreak: textView.lineBreak },
  });

  /** @type {{ id: string, problem: string, line: string }[]} */
  const results = [];
  const base = findings(text);
  if (base.length) results.push({ id: "", problem: "invalid", line: `the document itself has ${base.length} schema finding${base.length === 1 ? "" : "s"}, the first in line ${base[0].line}: ${base[0].message}` });

  // The proposals live in the editor's own state, so one that another acceptance withdraws is found as in the editor.
  let state = EditorState.create({ doc: text, extensions: [proposalField] }).update({ effects: setProposals.of(read.placed) }).state;
  let left = base.length;
  const { producer, reviewer } = edition.review;
  const declared = declarationEdits(text, [producer, reviewer]);
  if (declared.reason) results.push({ id: "", problem: "roles", line: `no proposal can be accepted, because the roles for @resp cannot be entered: ${declared.reason}` });
  for (const { id } of walkOrder(read.placed, read.placed)) {
    const p = state.field(proposalField).find((x) => x.id === id);
    if (!p) {
      const lost = /** @type {import("../docs/core/js/proposals.js").Proposal} */ (read.placed.find((x) => x.id === id));
      results.push({ id, problem: "withdrawn", line: `<${lost.element}> ${short(lost.text)}: accepting another proposal withdraws it` });
      continue;
    }
    const now = state.doc.toString();
    const entries = p.part ? partEntries(actions, p) : [entryFor(wrapping(actions), p.element, p.attributes)];
    let problem = "";
    let accepted = null;
    const stands = p.part ? paragraphAt(now, p.from, p.to, entries[0]?.replaces ?? []) : null;
    for (const action of stands && !("reason" in stands) ? likelyFirst(entries, stands) : entries) {
      const written = tags(/** @type {any} */ (action), { ...p.attributes, resp: `#${producer.id} #${reviewer.id}` });
      const at = p.part ? paragraphAt(now, p.from, p.to, action?.replaces ?? []) : null;
      if (p.part && (!at || "reason" in at)) {
        problem = at?.reason ?? "its paragraph is gone";
        break;
      }
      const changes = at && !("reason" in at) ? partChanges(now, at, { element: p.element, within: /** @type {string} */ (action?.within), open: written.open }) : wrapChanges(p.from, p.to, written);
      const next = state.update({ changes, effects: dropProposal.of(p.id) }).state;
      const found = findings(next.doc.toString());
      if (found.length <= left) {
        accepted = { next, count: found.length };
        break;
      }
      problem = `the schema refuses <${p.element}>${action?.within ? ` in <${action.within}>` : ""} there: ${found[0].message}`;
    }
    if (accepted) {
      left = accepted.count;
      state = accepted.next;
      results.push({ id: p.id, problem: "", line: `<${p.element}> ${short(p.text)}` });
    } else {
      state = state.update({ effects: dropProposal.of(p.id) }).state;
      results.push({ id: p.id, problem, line: `<${p.element}> ${short(p.text)}: ${problem}` });
    }
  }
  for (const { id, why } of read.refused) results.push({ id, problem: why, line: why });
  const leave = (/** @type {{ id: string, text: string }[]} */ list, /** @type {string} */ why) => list.forEach((p) => results.push({ id: p.id, problem: why, line: `${short(p.text)}: ${why}` }));
  leave(read.stale, "not found in the text, or its context or occurrence fits none of its places");
  leave(read.marked, "already marked with this element");
  leave(read.overlapping, "overlaps a proposal before it in the file");
  return results;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [dir, file, proposals] = process.argv.slice(2).map((p) => resolve(p));
  if (!proposals) {
    console.error("Usage: node tools/check-proposals.mjs EDITION DOCUMENT PROPOSALS");
    process.exit(2);
  }
  try {
    const results = await checkProposals(dir, readFileSync(file, "utf8"), JSON.parse(readFileSync(proposals, "utf8").replace(/^\ufeff/, "")));
    for (const r of results) console.log(`${r.problem ? "problem" : "ok     "}  ${r.id ? `${r.id}: ` : ""}${r.line}`);
    const count = results.filter((r) => r.problem).length;
    console.log(count ? `${count} of ${results.length} lines need attention` : !results.length ? "the file holds no proposals" : `${results.length} proposal${results.length === 1 ? "" : "s"}, each can be accepted`);
    if (count) process.exitCode = 1;
  } catch (err) {
    console.error(`problem  ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  }
}
