// The small controls around the editor: the search panel in the dark scheme,
// the font size behind one button, the button for another facsimile in the
// facsimile toolbar and the overview of the keyboard shortcuts.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launch, openLetter, startServer } from "./harness.mjs";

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

test("the buttons of the search panel are readable in the dark scheme: no light gradient behind their light text", async () => {
  const app = await openLetter(browser, server.origin, { device: { colorScheme: "dark" } });
  try {
    const { page } = app;
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+f");
    await page.waitForSelector(".cm-panels .cm-search", { timeout: 3000 });
    const looks = await page.evaluate(() =>
      [...document.querySelectorAll(".cm-panels button")].map((b) => {
        const s = getComputedStyle(b);
        return { image: s.backgroundImage, color: s.color, back: s.backgroundColor };
      }),
    );
    assert.ok(looks.length > 0);
    for (const look of looks) assert.equal(look.image, "none", `a search button keeps the gradient ${look.image} behind ${look.color}`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the font size is one button in the toolbar whose panel holds smaller, reset and larger, below the button and inside the window, also at 360 px", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    assert.equal(await page.isVisible("#zoom-in"), false, "the size buttons stand in the toolbar");
    assert.equal(await page.locator(".pane-text > .toolbar > #size-button").count(), 1);
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: width === 360 ? 740 : 800 });
      await page.click("#size-button");
      for (const id of ["zoom-out", "zoom-reset", "zoom-in"]) assert.equal(await page.isVisible(`#${id}`), true, `${id} missing in the panel at ${width} px`);
      const [button, panel] = await Promise.all([page.locator("#size-button").boundingBox(), page.locator("#size-panel").boundingBox()]);
      assert.ok(panel && button && panel.y >= button.y + button.height - 1 && panel.y < button.y + button.height + 24, `the panel is not below its button at ${width} px`);
      assert.ok(panel.x >= 0 && panel.x + panel.width <= width, `the panel leaves the window at ${width} px`);
      await page.keyboard.press("Escape");
      assert.equal(await page.isVisible("#size-panel"), false, "Escape does not close the panel");
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    const size = () => page.evaluate(() => Number.parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector(".cm-editor"))).fontSize));
    const before = await size();
    await page.click("#size-button");
    await page.click("#zoom-in");
    assert.ok((await size()) > before, "larger did not enlarge the code");
    assert.equal(await page.locator("#zoom-reset").textContent(), "110 %");
    await page.click("#zoom-reset");
    assert.equal(await size(), before);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the font size panel works by keyboard: Enter opens it, Tab reaches its buttons, Escape closes it and gives the focus back with its tooltip", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.focus("#diff-button");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "size-button");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "zoom-out");
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#size-panel"), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "size-button");
    await page.waitForSelector("#tooltip:popover-open", { timeout: 2000 }).catch(() => {});
    assert.equal(await page.locator("#tooltip").innerText().then((t) => t.startsWith("Schriftgröße")), true, "the tooltip of the focused button is missing");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("without anchor positioning the font size panel is placed below its button by the script", async () => {
  const app = await openLetter(browser, server.origin, {
    prepare: (context) =>
      context.addInitScript(() => {
        const supports = CSS.supports.bind(CSS);
        CSS.supports = (/** @type {string} */ a, /** @type {string} */ b) => !String(a).startsWith("position-area") && supports(a, b);
        document.addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: ".size-panel { position-area: none !important; }" })));
      }),
  });
  try {
    const { page } = app;
    await page.click("#size-button");
    // The toggle event of a popover comes in a task after the click.
    await page.waitForFunction(() => document.getElementById("size-panel")?.style.top, null, { timeout: 2000 }).catch(() => {});
    const [button, panel] = await Promise.all([page.locator("#size-button").boundingBox(), page.locator("#size-panel").boundingBox()]);
    assert.ok(panel && button && panel.y >= button.y + button.height - 1 && panel.y < button.y + button.height + 24, `the panel stands at ${JSON.stringify(panel)}, its button at ${JSON.stringify(button)}`);
    assert.ok(panel.x + panel.width <= button.x + button.width + 1);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("another facsimile is an icon button in the facsimile toolbar, left of the hide button, that keeps its icon and says what it does", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    const order = await page.evaluate(() => [...document.querySelectorAll(".facs-bar > button")].map((b) => b.id));
    assert.deepEqual(order.slice(-2), ["source-toggle", "facs-hide"]);
    // The manifest of the letter is not served here, so the field may have opened on its own.
    if ((await page.getAttribute("#source-toggle", "aria-expanded")) === "true") await page.click("#source-toggle");
    assert.equal(await page.isVisible("#iiif-url"), false);
    assert.equal(await page.getAttribute("#source-toggle", "aria-label"), "Anderes Faksimile laden");
    await page.click("#source-toggle");
    assert.equal(await page.isVisible("#iiif-url"), true);
    assert.equal(await page.getAttribute("#source-toggle", "aria-expanded"), "true");
    assert.equal(await page.getAttribute("#source-toggle", "aria-label"), "Adressfeld schließen");
    assert.equal(await page.locator("#source-toggle svg use").count(), 1, "the icon was replaced by text");
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#iiif-url"), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "source-toggle");
    assert.equal(await page.locator("#source-toggle svg use").count(), 1);
    assert.equal(await page.getAttribute("#source-toggle", "aria-label"), "Anderes Faksimile laden");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** The rows of the shortcut overview as „keys = what“. @param {import("playwright").Page} page */
const shortcutRows = (page) =>
  page.evaluate(() => {
    const terms = [...document.querySelectorAll("#keys-list dt")];
    return terms.map((dt) => `${[...dt.querySelectorAll("kbd")].map((k) => k.textContent).join(" ")} = ${dt.nextElementSibling?.textContent}`);
  });

test("the footer opens an overview of the keyboard shortcuts, with the letters of the actions switched on and the command key of macOS", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.click("#keys-button");
    assert.equal(await page.isVisible("#keys-dialog"), true);
    let rows = await shortcutRows(page);
    for (const row of ["Strg+S = Speichern", "F8 = Nächste offene Stelle oder nächster Vorschlag", "Strg+. = Aktionsmenü an der Markierung öffnen", "Esc = Schließt Menü, Karte oder Dialog", "Strg+F = Suchen und Ersetzen", "Strg+Z = Rückgängig", "Strg+Y = Wiederholen", "Strg+Mausrad = Schriftgröße"]) {
      assert.ok(rows.includes(row), `missing: ${row}\n${rows.join("\n")}`);
    }
    const letters = await page.evaluate(() => [...document.querySelectorAll("#actions-items button[data-key]")].map((b) => /** @type {HTMLElement} */ (b).dataset.key?.toUpperCase()));
    assert.ok(rows.includes("P = Person"), rows.join("\n"));
    assert.deepEqual(await page.locator("#keys-list h3").allTextContents(), ["Im Editor", "Im Aktionsmenü, solange es den Fokus hat"]);
    assert.ok(letters.length === 0 || letters.every((l) => rows.some((r) => r.startsWith(`${l} = `))), `a letter of the menu is missing: ${letters}`);
    await page.keyboard.press("Escape");
    // An action switched off leaves the overview.
    await page.click("#actions-button");
    const person = page.locator(".action-row", { has: page.locator("input[aria-label='Bezeichnung von person']") });
    await person.locator("input[type='checkbox']").uncheck();
    await page.click("#actions-dialog button[type='submit']");
    await page.click("#keys-button");
    rows = await shortcutRows(page);
    assert.ok(!rows.some((r) => r.startsWith("P = ")), "a switched-off action is still listed");
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#keys-dialog"), false);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
  const mac = await openLetter(browser, server.origin, { prepare: (context) => context.addInitScript(() => Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel" })) });
  try {
    await mac.page.click("#keys-button");
    const rows = await shortcutRows(mac.page);
    for (const row of ["⌘S = Speichern", "⌘. = Aktionsmenü an der Markierung öffnen", "⌘F = Suchen und Ersetzen", "⌘Z = Rückgängig", "⌘⇧Z = Wiederholen", "⌃ Mausrad = Schriftgröße"]) {
      assert.ok(rows.includes(row), `missing on macOS: ${row}\n${rows.join("\n")}`);
    }
  } finally {
    await mac.close();
  }
});

test("the actions dialog says that the fallback schema allows almost everything, and its button without a chosen folder names the download of the registry file", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.click("#actions-button");
    assert.equal(await page.isVisible("#actions-schema"), true, "the fallback schema is not named");
    assert.match(await page.locator("#actions-schema").innerText(), /TEI All .*fast alles erlaubt/);
    await page.locator(".action-row", { has: page.locator("input[aria-label='Bezeichnung von person']") }).locator("input[type='checkbox']").uncheck();
    assert.equal((await page.locator("#actions-save").innerText()).trim(), "actions.json herunterladen");
    assert.match((await page.getAttribute("#actions-save", "data-tip")) ?? "", /^Lädt die Datei der Aktionen herunter\nSie ersetzt edition\/actions\.json erst/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
