// Compare the pure XML operations without loading either edition in a browser.
// Only the pinned revision supplies executable predecessor code.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as actions from "../docs/core/js/actions.js";
import * as state from "../docs/core/js/state.js";

const repo = process.argv[2];
if (!repo) throw Error("Pass the local SZD repository path");
const revision = "2db102b3895555c19e90af01d3fa901ec3436f44";
const read = path => execFileSync("git", ["--no-replace-objects", "show", revision + ":docs/" + path], { cwd: repo });
const previous = path => import("data:text/javascript;base64," + read(path).toString("base64"));
const oldActions = await previous("js/actions.js");
const oldState = await previous("js/state.js");
const oldRegistry = JSON.parse(read("data/actions.json").toString()).actions;
const registry = JSON.parse(readFileSync(new URL("./editions/szd/edition/actions.json", import.meta.url), "utf8")).actions;

function apply(text, result) {
  const edits = result.edits ?? result;
  assert.ok(edits.length, result.reason || "No edit produced");
  for (const e of edits) text = text.slice(0, e.from) + e.insert + text.slice(e.to);
  return text;
}

for (const newline of ["\n", "\r\n"]) {
  const end = newline === "\n" ? "LF" : "CRLF";
  const document = body => ['<TEI xmlns="http://www.tei-c.org/ns/1.0">', '  <teiHeader>',
    '    <revisionDesc status="draft"/>', '  </teiHeader>', '  <text><body><p>' + body + '</p></body></text>', '</TEI>'].join(newline);
  for (const [id, text, attrs] of [
    ["person", "Lucy", { ref: "#lucy" }], ["place", "Hamburg", { ref: "#place" }],
    ["organisation", "Archiv", { ref: "#org" }], ["date", "2026-10-30", { when: "2026-10-30" }],
    ["del", "~~amb~~"], ["unclear", "H~~amb~~[?]"], ["add", "{amb}"]
  ]) {
    test(end + " " + id, () => {
      function edit(api, entries) {
        const action = entries.find(a => a.id === id);
        const content = api.stripMarker(action, text);
        if (action.resolves) assert.notEqual(content, text);
        return Buffer.from(document(api.wrap(action, content, attrs)));
      }
      assert.deepEqual(edit(actions, registry), edit(oldActions, oldRegistry));
    });
  }
  test(end + " record work, accept and withdraw", () => {
    function steps(api) {
      // The header functions take LF text. Model the editor boundary for
      // these uniform fixtures, leaving mixed files to the browser suite.
      const start = document("H~~amb~~[?]").replaceAll(newline, "\n");
      const work = apply(start, api.workChangeEdits(start, { date: "2026-11-06", who: "editor-E01", note: "Bearbeitet." }));
      const accepted = apply(work, api.acceptanceEdits(work, { date: "2026-11-06", note: "ok" }));
      return [work, accepted, apply(accepted, api.withdrawalEdits(accepted))].map(s => {
        assert.ok(!s.includes("\r"), "Unexpected CR in an internal edit");
        const output = s.replaceAll("\n", newline);
        assert.ok(output.match(/\r?\n/g).every(separator => separator === newline), "Mixed line endings");
        return Buffer.from(output);
      });
    }
    assert.deepEqual(steps(state), steps(oldState));
  });
}
