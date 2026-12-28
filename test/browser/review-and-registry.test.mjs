// Proposals from a file (F8, rejecting, accepting, the log) and the action
// registry (settings, switching an action off and on, byte-stable saving, an
// action with an unknown element). Ported from the single script that held the
// browser checks before; each check keeps its name from there.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import { launch, offered, openLetter, press, started, startServer } from "./harness.mjs";
import { ACTIONS, ACTIONS_TEXT, editorText, label, scenario, validate } from "./scenario.mjs";

/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  server = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

// The editor hands bytes to the writable stream of a handle, where the old script
// stored the strings it was given. The stubs below decode the bytes as UTF-8
// without dropping a byte order mark, so the checks compare text as before.
test("proposals: F8 walks to them, Delete rejects, Enter accepts with producer and review declared, the log names each decision", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
    const { page, errors } = await open({ colorScheme: "light" });
    const { default: source } = await import("../editions/szd/edition/edition.js");
    const { producer, reviewer } = source.review;
    const file = {
      format: "teicrafter-proposals/0.2",
      document: "o_szd.1222",
      producer: { kind: "llm-agent", model: "test" },
      proposals: [
        { id: "v1", text: "Meingast", context: { before: "Liebe Frau ", after: "!" }, element: "persName", attributes: { ref: "#SZDPER.1575" }, basis: [{ kind: "register", id: "SZDPER.1575", label: "Meingast, Anna" }] },
        { id: "v2", text: "Nizza", element: "placeName", attributes: { ref: "http://d-nb.info/gnd/4075416-9 http://www.geonames.org/2990440" }, doubt: "Test" },
        { id: "v3", text: "Fuchs", element: "persName", status: "accepted" },
      ],
    };
    const before = await editorText(page);
    await page.setInputFiles("#proposals-file", { name: "o_szd.1222.vorschlaege.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
    await page.waitForTimeout(400);
    const loaded = await label(page, "#xml-status");
    check("a proposal file loads its proposals and refuses one that claims a review", loaded.startsWith("2 Vorschläge geladen") && loaded.includes("1 abgewiesen"), loaded);
    const colours = await page.evaluate(() => {
      // A probe of each kind beside the content, where the theme reaches it.
      const of = (/** @type {string} */ cls, /** @type {"outlineColor" | "textDecorationColor"} */ property) => {
        const probe = Object.assign(document.createElement("span"), { className: cls });
        document.querySelector(".cm-editor")?.append(probe);
        const value = getComputedStyle(probe)[property];
        probe.remove();
        return value;
      };
      return ["persName", "placeName", "date"].map((kind) => [of(`cm-proposal cm-proposal-${kind}`, "outlineColor"), of(`tv-mark tv-el-${kind}`, "textDecorationColor")]);
    });
    check("a proposal has the colour its mark keeps, and each kind has its own", colours.every(([proposed, marked]) => proposed === marked) && new Set(colours.flat()).size === 3, JSON.stringify(colours));
    check("proposals are framed without changing the text", (await page.locator(".cm-proposal").count()) >= 2 && (await editorText(page)) === before);
    check("pending proposals count as open spots", (await label(page, "#work-label")) === "9 offene Stellen", await label(page, "#work-label"));
    await page.keyboard.press("F8");
    await page.waitForTimeout(400);
    check(
      "F8 opens the card of the next proposal with its doubt and the focus on Annehmen",
      (await page.isVisible("#proposal-card")) && (await label(page, "#proposal-card-title")) === "Ort" && (await label(page, "#proposal-card-doubt")) === "Zweifel: Test" && (await page.evaluate(() => document.activeElement?.id === "proposal-accept")),
      await label(page, "#proposal-card-title"),
    );
    check(
      "the card explains where proposals come from beside its label",
      (await page.locator("#proposal-card-head button[aria-label='So kommt das zustande: Vorschläge']").count()) === 1,
    );
    await page.keyboard.press("Delete");
    await page.waitForTimeout(400);
    check(
      "Delete rejects it without changing the text and the card moves on",
      (await editorText(page)) === before && (await label(page, "#proposal-card-title")) === "Person" && (await label(page, "#proposal-card-detail")).includes("SZDPER.1575"),
      await label(page, "#proposal-card-detail"),
    );
    await page.keyboard.press("Enter");
    // The first acceptance waits for the schema, which takes seconds to load.
    await page.waitForFunction(() => !document.querySelector(".cm-proposal"), null, { timeout: 20000 }).catch(() => {});
    const expected = before
      .replace("Liebe Frau Meingast!", `Liebe Frau <persName ref="#SZDPER.1575" resp="#${producer.id} #${reviewer.id}">Meingast</persName>!`)
      .replace("      </titleStmt>", `        ${producer.xml}\n        ${reviewer.xml}\n      </titleStmt>`);
    check("Enter accepts: the markup names producer and review, and both roles are declared", (await editorText(page)) === expected);
    check(
      "no proposal remains, the count is back and the log can be saved",
      (await page.locator(".cm-proposal").count()) === 0 && (await offered(page, "#proposals-log")) && (await label(page, "#work-label")) === "7 offene Stellen",
      `${await page.locator(".cm-proposal").count()} proposals, ${await label(page, "#work-label")}`,
    );
    const [download] = await Promise.all([page.waitForEvent("download"), press(page, "#proposals-log")]);
    const log = JSON.parse(readFileSync(await download.path(), "utf8"));
    check(
      "the log names each decision",
      download.suggestedFilename() === "o_szd.1222.pruefung.json" && log.decisions.map((d) => `${d.id}:${d.decision}`).join(" ") === "v2:rejected v1:accepted",
      JSON.stringify(log.decisions),
    );
    check("the accepted proposal and its declarations are valid against TEI All", (await validate(page)) === "TEI-konform");
    check("no console errors (review run)", errors.length === 0, errors.slice(0, 3).join(" | "));
    await page.context().close();
  });
});

test("the action registry: settings view, switching an action off and on, byte-stable saving, an action with an unknown element refused", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open, newContext, startUrl }) => {
    const { page, errors } = await open({ colorScheme: "light" }, (registry) => {
      window.__registry = [];
      const file = {
        name: "actions.json",
        getFile: async () => new File([window.__registry.at(-1) ?? registry], "actions.json"),
        createWritable: async () => ({ write: async (t) => window.__registry.push(typeof t === "string" ? t : new TextDecoder("utf-8", { ignoreBOM: true }).decode(t)), close: async () => {} }),
      };
      const edition = { name: "edition", getFileHandle: async (n) => (n === "actions.json" ? file : Promise.reject(new Error("missing"))) };
      // The repository root as picked: the application and its edition lie under docs/.
      const docs = { name: "docs", getDirectoryHandle: async (n) => (n === "edition" ? edition : Promise.reject(new Error("missing"))) };
      const root = { name: "szd-teiCrafter", getDirectoryHandle: async (n) => (n === "docs" ? docs : Promise.reject(new Error("missing"))) };
      window.showDirectoryPicker = async () => root;
    }, ACTIONS_TEXT);
    check("the menu offers every action of the registry", (await page.locator("#actions-items button[data-action]").count()) === ACTIONS.length);
    await press(page, "#actions-button");
    check("the settings list every action", (await page.locator("li.action-row").count()) === ACTIONS.length);
    check("without a change there is nothing to save, so neither saving nor the folder shows", (await page.isHidden("#actions-save")) && (await page.isHidden("#actions-folder")));
    await page.locator(".action-row", { has: page.locator("input[aria-label='Bezeichnung von del']") }).locator("input[type='checkbox']").uncheck();
    check("switching an action off removes it from the menu", (await page.locator("#actions-items [data-action='del']").count()) === 0);
    await page.click("#actions-folder");
    await page.waitForTimeout(200);
    check("the repository root is accepted and the registry found under docs/", (await label(page, "#actions-status")).includes("docs/edition/actions.json"), await label(page, "#actions-status"));
    await page.click("#actions-save");
    await page.waitForTimeout(300);
    const written = await page.evaluate(() => window.__registry.at(-1) ?? "");
    const diffLines = written.split("\n").filter((l, i) => l !== ACTIONS_TEXT.split("\n")[i]);
    check("the saved registry differs only in that switch", JSON.stringify(diffLines) === JSON.stringify(['      "enabled": false']), JSON.stringify(diffLines));
    await page.click("#actions-dialog button[type='submit']");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+Home");
    for (let i = 0; i < 4 && !(await label(page, "#actions-quote")).startsWith("„~~"); i++) {
      await page.keyboard.press("F8");
      await page.waitForTimeout(200);
    }
    check("a marker of a switched-off action names the switch", (await label(page, "#actions-note")).includes("unter „Mehr“, „Annotationsaktionen“ ausgeschaltet"), await label(page, "#actions-note"));
    await page.keyboard.press("Escape");
    await press(page, "#actions-button");
    await page.locator(".action-row", { has: page.locator("input[aria-label='Bezeichnung von del']") }).locator("input[type='checkbox']").check();
    await page.click("#actions-save");
    await page.waitForTimeout(300);
    check("switched on again, the registry is saved byte-identical", (await page.evaluate(() => window.__registry.at(-1))) === ACTIONS_TEXT);
    await page.click("#actions-dialog button[type='submit']");
    check("no console errors (registry run)", errors.length === 0, errors.slice(0, 3).join(" | "));

    // An action whose element the schema does not know is refused at load.
    const ctx = await newContext();
    const extra = JSON.parse(ACTIONS_TEXT);
    extra.actions.push({ ...extra.actions[3], id: "foo", key: "f", label: "Unbekannt", element: "foobar" });
    await ctx.route("**/edition/actions.json", (route) => route.fulfill({ body: JSON.stringify(extra), contentType: "application/json" }));
    const other = await ctx.newPage();
    await other.goto(startUrl);
    await started(other);
    await other.waitForTimeout(2500);
    await press(other, "#actions-button");
    check(
      "an action with an unknown element is refused at load with the reason",
      (await other.locator(".action-refused", { hasText: "Das Schema kennt kein Element <foobar>." }).count()) === 1 && (await other.locator("#actions-items [data-action='foo']").count()) === 0,
    );
    await ctx.close();
  });
});

test("TC-FID-04 accepting a proposal withdraws exactly that one, and „Alle ersetzen“ next to its passage withdraws none", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "7 offene Stellen", null, { timeout: 10000 });
    const file = {
      format: "teicrafter-proposals/0.2",
      document: "o_szd.1222",
      producer: { kind: "llm-agent", model: "test" },
      proposals: [
        { id: "v1", text: "Meingast", context: { before: "Liebe Frau ", after: "!" }, element: "persName", attributes: { ref: "#SZDPER.1575" } },
        { id: "v2", text: "Nizza", element: "placeName", attributes: { ref: "http://d-nb.info/gnd/4075416-9 http://www.geonames.org/2990440" } },
        { id: "v3", text: "Westminster", element: "placeName", attributes: {} },
      ],
    };
    await page.setInputFiles("#proposals-file", { name: "o_szd.1222.vorschlaege.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "10 offene Stellen", null, { timeout: 5000 }).catch(() => {});
    assert.equal(await page.textContent("#work-label"), "10 offene Stellen", await page.textContent("#xml-status"));
    // „Alle ersetzen“ changes the space right before and the one right after a passage in one transaction, and nothing in it.
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+f");
    await page.check(".cm-search input[name='re']");
    await page.fill(".cm-search input[name='search']", "(?<=Hotel) |(?<=Westminster) |(?<=Frau) ");
    await page.fill(".cm-search input[name='replace']", "\u00a0");
    await page.click(".cm-search button[name='replaceAll']");
    assert.ok((await app.text()).includes("Hotel\u00a0Westminster\u00a0"));
    assert.ok((await app.text()).includes("Liebe Frau\u00a0Meingast!"));
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "10 offene Stellen", null, { timeout: 5000 }).catch(() => {});
    assert.equal(await page.textContent("#work-label"), "10 offene Stellen", "„Alle ersetzen“ withdrew a proposal whose passage it left alone");
    // The card of the person proposal, accepted with Enter.
    for (let i = 0; i < 12 && (await page.textContent("#proposal-card-title")) !== "Person"; i++) {
      await page.keyboard.press("F8");
      await page.waitForTimeout(250);
    }
    assert.equal(await page.textContent("#proposal-card-title"), "Person");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "9 offene Stellen", null, { timeout: 20000 }).catch(() => {});
    assert.match(await app.text(), /Liebe Frau\u00a0<persName ref="#SZDPER\.1575" resp="[^"]+">Meingast<\/persName>!/);
    assert.equal(await page.textContent("#work-label"), "9 offene Stellen", "another proposal was withdrawn with the accepted one");
    const [download] = await Promise.all([page.waitForEvent("download"), press(page, "#proposals-log")]);
    const log = JSON.parse(readFileSync(/** @type {string} */ (await download.path()), "utf8"));
    assert.deepEqual(log.decisions.map((/** @type {any} */ d) => `${d.id}:${d.decision}`), ["v1:accepted"]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/**
 * Records, for every transaction that changes the text, the proposals it
 * names as decided, so a test sees whether a decision was written as one.
 * @param {import("playwright").Page} page
 */
const recordDecisions = (page) =>
  page.evaluate(async () => {
    const { EditorView, StateEffect } = await import("./core/vendor/codemirror/codemirror.js");
    const { dropProposal } = await import("./core/js/proposals.js");
    const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    const w = /** @type {any} */ (window);
    w.__named = [];
    const listener = EditorView.updateListener.of((u) => {
      for (const tr of u.transactions) if (tr.docChanged) w.__named.push(tr.effects.filter((/** @type {any} */ e) => e.is(dropProposal)).map((/** @type {any} */ e) => e.value));
    });
    view.dispatch({ effects: StateEffect.appendConfig.of(listener) });
  });

/** The ids of the proposals still pending. @param {import("playwright").Page} page */
const pendingIds = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const { proposalField } = await import("./core/js/proposals.js");
    const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    return view.state.field(proposalField).map((/** @type {any} */ p) => p.id);
  });

/** Loads proposals for the example letter. @param {import("playwright").Page} page @param {any[]} proposals */
async function loadProposals(page, proposals) {
  const file = { format: "teicrafter-proposals/0.2", document: "o_szd.1222", producer: { kind: "llm-agent", model: "test" }, proposals };
  await page.setInputFiles("#proposals-file", { name: "o_szd.1222.vorschlaege.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
  await page.waitForFunction((n) => /Vorschl/.test(document.getElementById("xml-status")?.textContent ?? "") && document.querySelectorAll("[data-proposal]").length >= n, proposals.length, { timeout: 5000 }).catch(() => {});
}

/** The decisions of the review log, as id:decision. @param {import("playwright").Page} page */
async function decisions(page) {
  const [download] = await Promise.all([page.waitForEvent("download"), press(page, "#proposals-log")]);
  return JSON.parse(readFileSync(/** @type {string} */ (await download.path()), "utf8")).decisions.map((/** @type {any} */ d) => `${d.id}:${d.decision}`);
}

test("TC-PRO-01 accepting a proposal, or deciding it through „Ändern“, leaves an adjacent one pending, and the log names only the decided one", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "7 offene Stellen", null, { timeout: 10000 });
    // „Hotel “ ends where „Westminster“ starts.
    await loadProposals(page, [
      { id: "A", text: "Westminster", element: "placeName", attributes: {} },
      { id: "B", text: "Hotel ", element: "placeName", attributes: {} },
    ]);
    assert.deepEqual(await pendingIds(page), ["B", "A"]);
    await page.locator('[data-proposal="A"]').first().click();
    await page.waitForSelector("#proposal-card:not([hidden])");
    await page.click("#proposal-accept");
    await page.waitForFunction(() => !document.querySelector('[data-proposal="A"]'), null, { timeout: 20000 }).catch(() => {});
    assert.match(await app.text(), /Hotel <placeName resp="[^"]+">Westminster<\/placeName>/);
    assert.deepEqual(await pendingIds(page), ["B"], "accepting A withdrew the adjacent B");
    // B, decided through the place dialog, writes its end tag right before the start tag of A.
    await page.locator('[data-proposal="B"]').first().click();
    await page.waitForSelector("#proposal-card:not([hidden])");
    await page.click("#proposal-change");
    await page.waitForSelector("#mark-dialog[open]");
    // A place without identifier is marked on request, as a person is.
    await page.click("#mark-unlinked");
    await page.waitForFunction(() => !document.querySelector("#mark-dialog[open]"), null, { timeout: 5000 }).catch(() => {});
    assert.deepEqual(await pendingIds(page), []);
    assert.deepEqual(await decisions(page), ["A:accepted", "B:edited"]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-PRO-01 undoing an acceptance leaves the adjacent proposal pending, since the text is again the one it was proposed for", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "7 offene Stellen", null, { timeout: 10000 });
    const original = await app.text();
    await loadProposals(page, [
      { id: "A", text: "Westminster", element: "placeName", attributes: {} },
      { id: "B", text: "Hotel ", element: "placeName", attributes: {} },
    ]);
    await page.locator('[data-proposal="A"]').first().click();
    await page.waitForSelector("#proposal-card:not([hidden])");
    await page.click("#proposal-accept");
    await page.waitForFunction(() => !document.querySelector('[data-proposal="A"]'), null, { timeout: 20000 });
    assert.deepEqual(await pendingIds(page), ["B"]);
    await page.focus(".cm-content");
    // The acceptance writes the markup and the declarations in one transaction, so one undo takes it back.
    await page.keyboard.press("Control+z");
    for (let i = 0; i < 40 && (await app.text()) !== original; i++) await page.waitForTimeout(50);
    assert.equal(await app.text(), original, "the undo did not restore the text");
    assert.deepEqual(await pendingIds(page), ["B"], "undoing the acceptance of A withdrew the adjacent B");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-FID-04 accepting, and „Ändern“ through the person, place and date dialogs, write the markup in a transaction that names the proposal it decides", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "7 offene Stellen", null, { timeout: 10000 });
    await loadProposals(page, [
      { id: "p1", text: "Meingast", context: { before: "Liebe Frau ", after: "!" }, element: "persName", attributes: { ref: "#SZDPER.1575" } },
      { id: "o1", text: "Westminster", element: "placeName", attributes: {} },
      { id: "d1", text: "4.Januar 1935", element: "date", attributes: { when: "1935-01-04" } },
      { id: "f1", text: "Fuchs", element: "persName", attributes: {} },
    ]);
    assert.deepEqual(await pendingIds(page), ["o1", "d1", "p1", "f1"]);
    await recordDecisions(page);
    // The passage lies further down than the editor renders on opening.
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const { proposalField } = await import("./core/js/proposals.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const p = view.state.field(proposalField).find((/** @type {any} */ q) => q.id === "f1");
      view.dispatch({ effects: EditorView.scrollIntoView(p.from, { y: "center" }) });
    });
    await page.locator('[data-proposal="f1"]').first().click();
    await page.waitForSelector("#proposal-card:not([hidden])");
    await page.click("#proposal-accept");
    for (let i = 0; i < 400 && (await pendingIds(page)).includes("f1"); i++) await page.waitForTimeout(50);
    assert.match(await app.text(), /Herrn <persName resp="[^"]+">Fuchs<\/persName>/);
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__named.at(-1)), ["f1"], "the acceptance was written without naming its proposal");
    const steps = [
      { id: "p1", dialog: "#mark-dialog", write: () => page.click("#mark-unlinked"), markup: /Liebe Frau <persName>Meingast<\/persName>!/ },
      { id: "o1", dialog: "#mark-dialog", write: () => page.click("#mark-unlinked"), markup: /Hotel <placeName>Westminster<\/placeName>/ },
      {
        id: "d1",
        dialog: "#mark-dialog",
        write: async () => {
          await page.fill("#mark-when", "1935-01-04");
          await page.click("#mark-apply");
        },
        markup: /<date when="1935-01-04">4\.Januar 1935<\/date>/,
      },
    ];
    for (const step of steps) {
      await page.locator(`[data-proposal="${step.id}"]`).first().click();
      await page.waitForSelector("#proposal-card:not([hidden])");
      await page.click("#proposal-change");
      await page.waitForSelector(`${step.dialog}[open]`);
      await step.write();
      await page.waitForFunction((d) => !document.querySelector(`${d}[open]`), step.dialog, { timeout: 5000 }).catch(() => {});
      assert.match(await app.text(), step.markup, step.id);
      assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__named.at(-1)), [step.id], `the markup of ${step.id} was written without naming its proposal`);
      assert.ok(!(await pendingIds(page)).includes(step.id), `${step.id} is still pending`);
    }
    assert.deepEqual(await decisions(page), ["f1:accepted", "p1:edited", "o1:edited", "d1:edited"]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 markup written by hand around a passage, or a letter typed at its end, withdraws its proposal, so accepting it cannot nest the markup", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("work-label")?.textContent === "7 offene Stellen", null, { timeout: 10000 });
    await loadProposals(page, [
      { id: "r1", text: "Reichner", context: { before: "Herr ", after: " hat" }, element: "persName", attributes: {} },
      { id: "n1", text: "Nizza", element: "placeName", attributes: {} },
    ]);
    assert.deepEqual(await pendingIds(page), ["n1", "r1"]);
    // Through the menu, as a person marks a name without looking at the proposal.
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.doc.toString().indexOf("Herr Reichner") + 5;
      view.dispatch({ selection: { anchor: at, head: at + 8 }, scrollIntoView: true });
      view.focus();
    });
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    await page.keyboard.press("p");
    await page.waitForSelector("#mark-dialog[open]");
    await page.click("#mark-unlinked");
    assert.match(await app.text(), /Herr <persName>Reichner<\/persName> hat/);
    assert.deepEqual(await pendingIds(page), ["n1"]);
    // A letter typed right after the place name changes the word the proposal names.
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.doc.toString().indexOf("Nizza") + 5;
      view.focus();
      view.dispatch({ selection: { anchor: at } });
    });
    await page.keyboard.type("s");
    assert.deepEqual(await pendingIds(page), []);
    assert.deepEqual(await decisions(page), ["r1:edited", "n1:edited"]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 a checked edit applied after the selection moved still carries the effects of its plan, so an acceptance names its proposal on that path too", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const seen = await app.page.evaluate(async () => {
      const { createEditor } = await import("./core/js/editor.js");
      const { StateEffect, StateField } = await import("./core/vendor/codemirror/codemirror.js");
      const decided = StateEffect.define();
      const named = StateField.define({ create: () => /** @type {string[]} */ ([]), update: (v, tr) => [...v, ...tr.effects.filter((e) => e.is(decided)).map((e) => /** @type {string} */ (e.value))] });
      const host = document.createElement("div");
      document.body.append(host);
      const none = () => {};
      const ed = createEditor(host, { elements: [], keys: [], onChange: none, onCaret: none, onZoom: none, onScroll: none, onPointerSelect: none, extensions: [named] });
      ed.setText("<p>Meingast</p>");
      const plan = ed.plan([{ from: 3, to: 3, insert: "<persName>" }, { from: 11, to: 11, insert: "</persName>" }], [decided.of("v1")]);
      // The selection moves between planning and applying, so the plan is applied on its fallback path.
      ed.view.dispatch({ selection: { anchor: 1 } });
      plan.apply();
      const out = { text: ed.text, named: ed.view.state.field(named) };
      ed.view.destroy();
      host.remove();
      return out;
    });
    assert.deepEqual(seen, { text: "<p><persName>Meingast</persName></p>", named: ["v1"] });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});