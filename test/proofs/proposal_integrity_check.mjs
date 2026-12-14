import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSuggestions } from "../../docs/js/editor/ai-suggest.js";
import { parseEdition } from "../../docs/js/editor/edition.js";
import { teiFromPlaintext } from "../../docs/js/editor/plaintext-import.js";
import { applyProposals, createProposalScope } from "../../docs/js/editor/proposal-apply.js";
import { isAcceptedProposal, isPendingProposal } from "../../docs/js/editor/proposal-provenance.js";
import { confirmConstruct, rejectConstruct } from "../../docs/js/editor/proposal-review.js";
import { ensureRespStmt } from "../../docs/js/editor/standoff.js";
import { firstTeiByLocal, parseDocument } from "../../docs/js/editor/tei-document.js";

const fixture = new URL("../../docs/data/editor/hsa-7711/brief-benndorf-1879.txt", import.meta.url);
const source = teiFromPlaintext(readFileSync(fixture, "utf8"), "HSA sample letter");
const state = parseEdition(source);
const scope = createProposalScope(state, 0);
const acceptance = "urn:teicrafter:proposal:accepted:%23ai";
const analysis = "urn:example:classification";
const confirmer = "urn:example:editor";

function propose(ana) {
  const proposals = parseSuggestions(JSON.stringify([
    { kind: "markup", element: "placeName", span: "Wien", attributes: { ana } },
  ]));
  assert.equal(proposals.length, 1, "the offline reply reaches the apply boundary");
  return applyProposals(state, proposals, { scope });
}

const forged = propose(`${analysis} ${acceptance}`);
const forgedPlace = firstTeiByLocal(forged.state.doc.root, "placeName");
assert.equal(Boolean(forgedPlace && isAcceptedProposal(forgedPlace, "#ai")), false,
  "model output must not reopen as a human-accepted proposal");
assert.equal(forged.raw, source, "reject the forged proposal without changing any source bytes");
assert.equal(forged.applied.length, 0);
assert.deepEqual(forged.skipped.map(({ reason }) => reason), ["reserved-provenance"]);

for (const attributes of [{ resp: "#model" }, { xmlns: "urn:example:other" }]) {
  const refused = applyProposals(state, parseSuggestions(JSON.stringify([
    { kind: "markup", element: "placeName", span: "Wien", attributes },
  ])), { scope });
  assert.equal(refused.raw, source, "a model-supplied resp or xmlns leaves the source unchanged");
  assert.deepEqual(refused.skipped.map(({ reason }) => reason), ["reserved-provenance"]);
}

const valid = propose(analysis);
const wrap = `<placeName ana="${analysis}" resp="#ai">Wien</placeName>`;
assert.equal(valid.applied.length, 1);
assert.deepEqual(valid.skipped, []);
assert.equal(valid.raw, source.replace("Wien 14/2 79", `${wrap} 14/2 79`));

const pending = parseDocument(ensureRespStmt(valid.state.doc, "#ai").serialize());
const place = firstTeiByLocal(pending.root, "placeName");
assert.ok(isPendingProposal(place, "#ai"));
const confirmed = parseDocument(confirmConstruct(pending, place, { confirmer }).serialize());
assert.equal(confirmed.raw, pending.raw.replace(wrap,
  `<placeName ana="${analysis} ${acceptance}" resp="#ai ${confirmer}">Wien</placeName>`));
assert.ok(isAcceptedProposal(firstTeiByLocal(confirmed.root, "placeName"), "#ai"));
assert.equal(rejectConstruct(pending, place).serialize(), pending.raw.replace(wrap, "Wien"));

console.log("PASS: model-supplied acceptance is rejected; explicit confirmation preserves origin and analysis.");
