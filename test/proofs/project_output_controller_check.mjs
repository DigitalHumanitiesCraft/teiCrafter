import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkDocumentOutput, createProjectOutputController } from "../../docs/js/editor/project-output-controller.js";
import { captureProjectDocuments, snapshotProjectDocument } from "../../docs/js/editor/project-documents.js";
import { decodeProjectBundle } from "../../docs/js/editor/project-bundle.js";
import { localReferenceIssue, projectReferenceIssue } from "../../docs/js/editor/project-references.js";
import { parseDocument } from "../../docs/js/editor/tei-document.js";

const raw = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>A&amp;B</p></body></text></TEI>';
const app = { state: { doc: { raw } }, docName: "codex.xml", fileEncoding: { bom: true }, dirty: true,
  project: { id: "wenzelsbibel", workspace: "wenzelsbibel", name: "Proof" }, pageImages: new Map() };
const snapshot = captureProjectDocuments(app, { customSchema: { type: "relaxng", name: "Codex only", text: "codex schema" } });
snapshot.documents[0].role = "codex";
const companion = snapshotProjectDocument({ ...app, docName: "registers.xml", fileEncoding: { bom: false } }, null);
companion.role = "registers"; snapshot.documents.push(companion);
function harness(validate, overrides = {}, inspect = undefined) {
  const downloads = [], statuses = [], busy = [], opened = [];
  let revision = 0;
  const ctx = { capture: () => { const captured = revision; return { snapshot, isCurrent: () => captured === revision }; },
    resolveStaged: () => true, persist: async () => true, status: (message) => statuses.push(message), busy: (value) => busy.push(value),
    download: (...args) => downloads.push(args), restore: async (record) => opened.push(record), ...overrides };
  return { controller: createProjectOutputController(ctx, { validate, inspect }), downloads, statuses, busy, opened, change: () => { revision++; } };
}
const calls = [];
const valid = async (xml, sources, { signal }) => {
  assert.equal(signal.aborted, false); calls.push({ raw: xml, sources });
  return sources.map((source) => ({ name: source.name, status: "valid", diagnostics: [] }));
};
const positive = harness(valid);
assert.equal(await positive.controller.download(), true);
assert.equal(positive.downloads.length, 1);
assert.deepEqual(positive.busy, [true, false]);
assert.equal(calls[0].sources.length, 1);
assert.equal(calls[0].sources[0].text, "codex schema");
assert.equal(calls[1].sources.length, 2, "the companion retains its own Wenzelsbibel project schema set");
assert.equal(calls[1].sources.some((source) => source.text === "codex schema"), false);
assert.deepEqual(decodeProjectBundle(positive.downloads[0][0]), snapshot);
await positive.controller.open(new Blob([positive.downloads[0][0]]));
assert.equal(positive.opened.length, 1);
assert.equal(positive.opened[0].projectDocuments.documents.length, 2);
assert.equal(positive.opened[0].authorization, undefined);
const refusedOpen = harness(valid, { restore: async () => false });
let requested;
const inspectionFailure = harness(valid, {}, () => {
  requested = inspectionFailure.downloads.length === 1;
  throw new Error("inspection failed");
});
assert.equal(await inspectionFailure.controller.download(), false);
assert.equal(requested, false);
assert.equal(inspectionFailure.downloads.length, 0);
assert.match(inspectionFailure.statuses.at(-1), /inspection failed/);
assert.equal(await refusedOpen.controller.open(new Blob([positive.downloads[0][0]])), false);

let invocation = 0;
const invalid = harness(async () => [{ status: ++invocation === 1 ? "valid" : "invalid", diagnostics: [{ message: "invalid companion marker" }] }]);
assert.equal(await invalid.controller.download(), false);
assert.equal(invalid.downloads.length, 0);
assert.match(invalid.statuses.at(-1), /registers.xml: invalid companion marker/);
const unavailable = harness(async () => [{ status: "unavailable", diagnostics: [{ message: "missing dependency" }] }]);
assert.equal(await unavailable.controller.download(), false);
assert.match(unavailable.statuses.at(-1), /missing dependency/);
assert.equal(unavailable.downloads.length, 0);
const empty = harness(async () => []);
assert.equal(await empty.controller.download(), false);
assert.equal(empty.downloads.length, 0);
const staged = harness(valid, { resolveStaged: () => false });
assert.equal(await staged.controller.download(), false);
assert.equal(staged.downloads.length, 0);
assert.deepEqual(staged.busy, []);

let release;
const pending = new Promise((resolve) => { release = resolve; });
const stale = harness(async () => { await pending; return [{ status: "valid" }]; });
const running = stale.controller.download();
stale.change(); release();
assert.equal(await running, false);
assert.equal(stale.downloads.length, 0);
assert.match(stale.statuses.at(-1), /blocked/);
let begin;
const begun = new Promise((resolve) => { begin = resolve; });
const cancelled = harness(async (_raw, _sources, { signal }) => {
  begin(); await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
  return [{ status: "valid" }];
});
const cancelling = cancelled.controller.download();
await begun; cancelled.controller.cancel();
assert.equal(await cancelling, false);
assert.equal(cancelled.downloads.length, 0);
assert.match(cancelled.statuses.at(-1), /cancelled/);
assert.deepEqual(cancelled.busy, [true, false]);
const failedStorage = harness(valid, { persist: async () => { throw new Error("quota"); } });
assert.equal(await failedStorage.controller.download(), true, "a requested package remains an output when subsequent local recovery fails");
assert.equal(failedStorage.downloads.length, 1);
assert.match(failedStorage.statuses.at(-1), /download was requested.*quota/);
const writeFailure = harness(valid, { download: () => { throw new Error("download unavailable"); } });
assert.equal(await writeFailure.controller.download(), false);
assert.match(writeFailure.statuses.at(-1), /download unavailable/);

const linked = structuredClone(snapshot);
const [letter, register] = linked.documents;
letter.name = "letters/letter.xml";
register.name = "index/places list.xml";
letter.raw = raw.replace("A&amp;B", '<name xml:id="here" ref="#here ../index/places%20list.xml#%77ien">Wien</name>');
register.raw = raw.replace("<p>", '<p xml:id="wien">');
assert.equal(projectReferenceIssue(linked.documents), null);
register.raw = register.raw.replace("</p>", '</p><p xml:id="wien"/>');
assert.equal(projectReferenceIssue(linked.documents).count, 2);
register.raw = raw;
assert.deepEqual(projectReferenceIssue(linked.documents), {
  file: register.name, source: letter.name, id: "wien", count: 0,
});
const warning = harness(valid, { capture: () => ({ snapshot: linked, isCurrent: () => true }) });
assert.equal(await warning.controller.download(), false);
assert.match(warning.statuses.at(-1), /places list\.xml#wien is missing/);
assert.equal(warning.downloads.length, 0);
for (const replacement of [
  'xml:base="https://example.org/" ref="../index/places%20list.xml#wien"',
  'ref="outside.xml#other https://example.org/places.xml#wien #here"',
  'ref="https://example.invalid/AT&amp;T;archive#b"',
  'xml:base="AT&amp;T;archive/" ref="outside.xml#b"',
  'ref="../../index/places%20list.xml#wien"',
]) {
  const external = { ...letter, raw: letter.raw.replace(/ref="[^"]+"/, replacement) };
  assert.equal(projectReferenceIssue([external, register]), null);
}
const single = structuredClone(snapshot);
const nested = { ...letter, raw: raw.replace("A&amp;B",
  '<seg xml:base="../"><ptr xml:base="index/" next="places%20list.xml#wien"/></seg>') };
assert.equal(projectReferenceIssue([nested, register])?.id, "wien");
assert.equal(projectReferenceIssue([nested]), null, "do not fetch an unattached file");
for (const path of ["../index//places%20list.xml", "../index/places%20list.xml/"]) {
  const unsafe = structuredClone(linked);
  unsafe.documents[0].raw = raw.replace("A&amp;B", `<ptr target="${path}#wien"/>`);
  unsafe.documents[1].raw = raw.replace("<p>", '<p xml:id="wien">');
  const refused = harness(valid, { capture: () => ({ snapshot: unsafe, isCurrent: () => true }) });
  assert.equal(await refused.controller.download(), false);
  assert.equal(refused.downloads.length, 0);
  assert.match(refused.statuses.at(-1), /path separator/i);
  assert.equal(projectReferenceIssue([unsafe.documents[0]]), null);
}
for (const replacement of [
  'next="../index/places%20list.xml#wien"',
  'prev="../index/places%20list.xml#wien"',
  'synch="../index/places%20list.xml#wien"',
  'exclude="../index/places%20list.xml#wien"',
  'select="../index/places%20list.xml#wien"',
  'xml:base="../index/" target="places%20list.xml#wien"',
  'xml:base="../index/places%20list.xml" target="#wien"',
  'target="../index/places%20list.xml#range(here, wien)"',
  'target="../index/places%20list.xml#xpointer(id(\'wien\'))"',
]) {
  const source = { ...letter, raw: letter.raw.replace(/ref="[^"]+"/, replacement) };
  const target = { ...register, raw: raw.replace("<p>", '<p xml:id="here">') };
  assert.equal(projectReferenceIssue([source, target])?.id, "wien", replacement);
  target.raw = target.raw.replace("</p>", '</p><p xml:id="wien"/>');
  assert.equal(projectReferenceIssue([source, target]), null);
}
for (const replacement of [
  'xml:base="%ZZ/" target="places.xml#wien"',
  'target="../index/places%20list.xml?format=tei#wien"',
  'next="&local;#wien"',
  'xml:base="../" target="#wien"',
  'target="../index/places%20list.xml#element(wien/1)"',
  'target="../index/places%20list.xml#%ZZ"',
  'target="../index/places%20list.xml#xpointer(//p[1])"',
]) {
  const unsafe = structuredClone(linked);
  unsafe.documents[0].raw = letter.raw.replace(/ref="[^"]+"/, replacement);
  const refused = harness(valid, { capture: () => ({ snapshot: unsafe, isCurrent: () => true }) });
  assert.equal(await refused.controller.download(), false);
  assert.match(refused.statuses.at(-1), /cannot resolve/i);
  assert.equal(refused.downloads.length, 0);
}
single.documents.pop();
const [member] = single.documents;
member.name = "letters/letter.xml";
for (const target of ["letter.xml#lost", "./letter.xml#%6Cost", "#lost"]) {
  member.raw = raw.replace("A&amp;B", `<ptr target="${target}"/>`);
  assert.equal(localReferenceIssue(parseDocument(member.raw), member.name)?.id, "lost");
  assert.equal(projectReferenceIssue(single.documents)?.id, "lost");
  const blocked = harness(valid, { capture: () => ({ snapshot: single, isCurrent: () => true }) });
  assert.equal(await blocked.controller.download(), false);
  assert.equal(blocked.downloads.length, 0);
}
member.raw = raw.replace("A&amp;B", '<anchor xml:id="b"/><ptr target="letter.xml#b"/>');
assert.equal(projectReferenceIssue(single.documents), null);
assert.throws(() => checkDocumentOutput(null, member.name, member.raw.replace("#b", "#lost")), /lost is missing/);
assert.throws(() => checkDocumentOutput(single, member.name, member.raw.replace('xml:id="b"', "")), /#b is missing/);
assert.doesNotThrow(() => checkDocumentOutput(single, member.name, member.raw));
// An unfinished bare range stays advisory in standalone output; the same expression into a named file blocks.
const unfinished = (target) => `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p corresp="${target}">A</p></body></text></TEI>`;
assert.doesNotThrow(() => checkDocumentOutput(null, "draft.xml", unfinished("#range(,)")));
assert.doesNotThrow(() => checkDocumentOutput(null, "draft.xml", unfinished("#range(,word-2)")));
assert.throws(() => checkDocumentOutput(null, "draft.xml", unfinished("draft.xml#range(,)")), /Cannot resolve @corresp/);
const finalName = "letters/letter_final.xml";
for (const collection of [null, single]) {
  const projected = member.raw.replace("letter.xml#b", "letter_final.xml#b");
  assert.doesNotThrow(() => checkDocumentOutput(collection, member.name, projected, finalName));
  assert.throws(() => checkDocumentOutput(collection, member.name, projected.replace("#b", "#lost"), finalName),
    /letter_final\.xml#lost is missing/);
}
const example = structuredClone(snapshot);
const [brief, pages] = example.documents;
brief.name = "o_szd.1079.tei.xml";
brief.raw = readFileSync(new URL("../../docs/data/editor/szd/o_szd.1079.tei.xml", import.meta.url), "utf8");
pages.name = "pages.xml";
const withLink = target => raw.replace("A&amp;B", `<ptr target="${target}"/>`);
const exportExample = () => harness(valid, { capture: () => ({ snapshot: example, isCurrent: () => true }) });
for (const target of ["O_SZD.1079.TEI.XML#lost", "./O_SZD.1079.TEI.XML#surf_2", "%4F_szd.1079.tei.xml#surf_2"]) {
  const self = brief.raw.replace('facs="#surf_2"', `facs="${target}"`);
  assert.match(localReferenceIssue(parseDocument(self), brief.name)?.problem || "", /filename mismatch/i);
  assert.throws(() => checkDocumentOutput(null, brief.name, self), /filename mismatch/i);
  pages.raw = withLink(target);
  assert.throws(() => checkDocumentOutput(example, brief.name, brief.raw), /filename mismatch/i);
  const mismatch = exportExample();
  assert.equal(await mismatch.controller.download(), false);
  assert.equal(mismatch.downloads.length, 0);
  assert.match(mismatch.statuses.at(-1), /filename mismatch/i);
}
pages.raw = withLink(brief.name + "#lost");
assert.equal(projectReferenceIssue(example.documents).count, 0);
pages.raw = withLink(brief.name + "#SURF_2");
assert.equal(projectReferenceIssue(example.documents).count, 0, "ID spelling stays exact");
pages.raw = withLink(brief.name + "#surf_2 other/O_SZD.1079.TEI.XML#lost https://example.org/O_SZD.1079.TEI.XML#lost");
const exact = exportExample();
assert.equal(await exact.controller.download(), true);
assert.deepEqual(decodeProjectBundle(exact.downloads[0][0]).documents.map(entry => entry.raw), [brief.raw, pages.raw]);
const upper = { ...brief, name: brief.name.toUpperCase() };
assert.equal(projectReferenceIssue([upper, { ...pages, raw: withLink(upper.name + "#surf_2") }]), null);
example.documents.push({ ...brief, id: "alias", name: brief.name.toUpperCase(), role: null });
assert.throws(() => checkDocumentOutput(example, brief.name, brief.raw), /ambiguous/i);
const ambiguous = exportExample();
assert.equal(await ambiguous.controller.download(), false);
assert.equal(ambiguous.downloads.length, 0);
assert.match(ambiguous.statuses.at(-1), /duplicate/i);

console.log("PASS: schema and reference checks precede project download and reject stale or broken output.");
