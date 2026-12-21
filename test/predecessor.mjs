// Compare the pure XML operations and the bytes saved in Chromium.
// Only the pinned revision supplies executable predecessor code.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { launch, LETTER, openLetter, sameWrites } from "./browser/harness.mjs";
import { serve, SZD } from "./serve.mjs";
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

const sample = LETTER.toString().replace(/\r\n/g, "\n").replace(/<facsimile>[\s\S]*?<\/facsimile>/, "")
  .replace(/<body>[\s\S]*?<\/body>/, "<body>\n      <p>Liebe Frau Meingast! Nizza 1935 Verlag Fuchs ~~amb~~ Wort[?] {Stefan}</p>\n    </body>");

async function exercise(browser, origin, old, bytes) {
  const app = await openLetter(browser, origin, {
    bytes, code: "E01", path: old ? "/old/index.html" : "/",
    prepare: async context => {
      if (old) await context.addInitScript(() => {
        // The predecessor has no boot flag. Its module runs before load.
        addEventListener("load", () => { document.documentElement.dataset.started = ""; });
      });
    }
  });
  const { page } = app;
  page.setDefaultTimeout(7500);
  const stage = async (label, action) => {
    try { await action(); } catch (error) {
      throw new Error(`${old ? "SZD" : "core"} ${label}: ${await page.locator("#xml-status").innerText()} ${app.errors}`, { cause: error });
    }
  };
  const select = (word, caret = false) => page.evaluate(async ({ old, word, caret }) => {
    const { EditorView } = await import(old ? "./vendor/codemirror/codemirror.js" : "./core/vendor/codemirror/codemirror.js");
    const view = EditorView.findFromDOM(document.querySelector(".cm-editor"));
    const text = view.state.doc.toString();
    const start = text.indexOf(word, text.indexOf("<body>"));
    if (start < 0) throw Error("Missing " + word);
    view.focus();
    view.dispatch({ selection: caret ? { anchor: start + 1 } : { anchor: start, head: start + word.length }, scrollIntoView: true });
  }, { old, word, caret });
  let count = 0;
  async function save(pattern) {
    await page.click("#tei-save");
    await page.waitForFunction(n => window.__disk.writes.length === n, ++count);
    const saved = (await app.writes()).at(-1).toString();
    assert.match(saved, pattern);
    assert.ok(saved.match(/\r?\n/g).every(eol => eol === (bytes.includes(13) ? "\r\n" : "\n")));
  }
  try {
    await page.clock.setFixedTime(new Date("2026-11-06T12:00:00Z"));
    await page.click("#view-xml");
    for (const [id, word, element] of [
      ["person", "Fuchs", "persName"], ["place", "Nizza", "placeName"],
      ["organisation", "Verlag", "orgName"], ["date", "1935", "date"],
      ["del", "~~amb~~", "del"], ["unclear", "Wort[?]", "unclear"], ["add", "{Stefan}", "add"]
    ]) await stage(id, async () => {
      await select(word);
      await page.keyboard.press("Control+.");
      await page.click(`#actions [data-action="${id}"]`);
      if (id === "date") {
        await page.fill(old ? "#date-when" : "#mark-when", "1935");
        await page.click(old ? "#date-apply" : "#mark-apply");
      } else if (id === "person" || id === "organisation") {
        await page.fill(old ? "#person-gnd" : "#mark-ref", "1234567");
        await page.click(old ? "#person-apply" : "#mark-apply");
      } else if (id === "place") {
        await page.fill(old ? "#place-id" : "#mark-ref", "4075416-9");
        await page.click(old ? "#place-apply" : "#mark-apply");
      }
      await save(new RegExp("<" + element + "[^>]*>" + word.replace(/[~{}?\[\]]/g, "") + "</" + element + ">"));
    });
    await stage("remove", async () => {
      await page.click("#view-text");
      await select("Fuchs", true);
      await page.keyboard.press("Enter");
      await page.click("#mark-card-remove");
      await save(/<\/orgName> Fuchs /);
    });
    await stage("proposal", async () => {
      const file = { format: "teicrafter-proposals/0.2", document: "o_szd.1222",
        producer: { kind: "llm-agent", model: "test" },
        proposals: [{ id: "v1", text: "Meingast", context: { before: "Liebe Frau ", after: "!" },
          element: "persName", attributes: { ref: "#SZDPER.1575" } }] };
      await page.setInputFiles("#proposals-file", { name: "test.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
      await page.waitForSelector(".cm-proposal");
      await page.keyboard.press("F8");
      await page.click("#proposal-accept");
      await save(/<persName [^>]*resp="#resp-agent-annotation #resp-editor-review">Meingast/);
    });
    await stage("approval", async () => {
      await page.waitForFunction(() => document.getElementById("wf-label").textContent === "Wohlgeformt");
      await page.click(old ? "#valid-button" : "#check-button");
      await page.waitForSelector("#accept", { timeout: 30000 });
      await page.click("#accept");
      await save(/<revisionDesc status="approved"/);
      await page.click("#view-xml");
      await select("Fuchs", true);
      await page.keyboard.type("x");
      await save(/<revisionDesc status="draft"/);
      assert.match((await app.writes()).at(-1).toString(), /Fxuchs/);
    });
    const writes = await app.writes();
    assert.match(writes[0].toString(), /who="#editor-E01"/);
    assert.deepEqual(app.errors, []);
    return writes;
  } finally { await app.close(); }
}

test("saved SZD edits agree in Chromium", async t => {
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  t.diagnostic("teiCrafter HEAD " + execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" }).trim());
  const dir = await mkdtemp(join(tmpdir(), "tei-predecessor-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const archive = join(dir, "snapshot.tar");
  execFileSync("git", ["--no-replace-objects", "archive", "-o", archive, revision, "docs"], { cwd: repo });
  execFileSync("tar", ["-xf", archive, "-C", dir]);
  const server = await serve({ edition: SZD, extra: [{ prefix: "/old/", dir: join(dir, "docs") }] });
  t.after(() => server.close());
  const browser = await launch();
  t.after(() => browser.close());
  for (const ending of ["\n", "\r\n"]) {
    const bytes = Buffer.from(sample.replaceAll("\n", ending));
    t.diagnostic(`SZD ${revision}, ${ending.length === 2 ? "CRLF" : "LF"} fixture SHA-256 ${createHash("sha256").update(bytes).digest("hex")}`);
    const before = await exercise(browser, server.origin, true, bytes);
    const after = await exercise(browser, server.origin, false, bytes);
    // a15088f translated this one role in the SZD edition. Check the exact
    // declaration on each side and compare every other byte unchanged.
    const english = Buffer.from("<resp>Edited in teiCrafter SZD under a pseudonym</resp>");
    const german = Buffer.from("<resp>Bearbeitet im teiCrafter SZD unter einem Pseudonym</resp>");
    sameWrites(after, before.map(saved => {
      const start = saved.indexOf(english);
      assert.notEqual(start, -1);
      assert.equal(saved.lastIndexOf(english), start);
      return Buffer.concat([saved.subarray(0, start), german, saved.subarray(start + english.length)]);
    }));
    t.diagnostic(`${after.length} writes matched with the documented SZD translation (a15088f)`);
  }
});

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
