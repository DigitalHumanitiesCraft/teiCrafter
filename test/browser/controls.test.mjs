// The small controls around the editor: the search panel in the dark scheme,
// the menus of the bars, the font size and another facsimile in them, and the overview of the keyboard shortcuts.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launch, openLetter, press, startServer } from "./harness.mjs";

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

test("the menu of the view holds the font size, smaller, reset and larger, and opens below its button and inside the window, also at 360 px", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    assert.equal(await page.isVisible("#zoom-in"), false, "the size buttons stand in the toolbar");
    assert.equal(await page.locator(".pane-text > .toolbar > #view-button").count(), 1);
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: width === 360 ? 740 : 800 });
      await page.click("#view-button");
      for (const id of ["zoom-out", "zoom-reset", "zoom-in"]) assert.equal(await page.isVisible(`#${id}`), true, `${id} missing in the panel at ${width} px`);
      const [button, panel] = await Promise.all([page.locator("#view-button").boundingBox(), page.locator("#view-panel").boundingBox()]);
      assert.ok(panel && button && panel.y >= button.y + button.height - 1 && panel.y < button.y + button.height + 24, `the panel is not below its button at ${width} px`);
      assert.ok(panel.x >= 0 && panel.x + panel.width <= width, `the panel leaves the window at ${width} px`);
      await page.keyboard.press("Escape");
      assert.equal(await page.isVisible("#view-panel"), false, "Escape does not close the panel");
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    const size = () => page.evaluate(() => Number.parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector(".cm-editor"))).fontSize));
    const before = await size();
    await press(page, "#zoom-in");
    assert.ok((await size()) > before, "larger did not enlarge the code");
    assert.equal(await page.locator("#zoom-reset").textContent(), "110 %");
    await press(page, "#zoom-reset");
    assert.equal(await size(), before);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("a menu works by keyboard: Enter opens it, Tab and the arrow keys reach its controls, Escape closes it and gives the focus back", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    const focused = () => page.evaluate(() => document.activeElement?.id);
    await page.focus("#check-button");
    await page.keyboard.press("Tab");
    assert.equal(await focused(), "view-button");
    await page.keyboard.press("Enter");
    assert.equal(await page.getAttribute("#view-button", "popovertarget"), "view-panel");
    await page.keyboard.press("Tab");
    assert.equal(await focused(), "zoom-out");
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#view-panel"), false);
    assert.equal(await focused(), "view-button");
    // The arrow down opens as well and goes in, the arrow up leaves at the top, and the last control is the end.
    await page.keyboard.press("ArrowDown");
    assert.deepEqual([await page.isVisible("#view-panel"), await focused()], [true, "zoom-out"]);
    for (const id of ["zoom-reset", "zoom-in", "wrap-toggle", "facs-hide", "facs-hide"]) {
      await page.keyboard.press("ArrowDown");
      assert.equal(await focused(), id);
    }
    // A control that leads elsewhere closes the menu; hiding the page leads to the button that brings it back.
    await page.keyboard.press("Enter");
    assert.deepEqual([await page.isVisible("#view-panel"), await focused(), await page.isVisible("#image-pane")], [false, "facs-show", false]);
    await page.focus("#view-button");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    assert.equal(await focused(), "view-button");
    await page.keyboard.press("Escape");
    // Opened by pointer the menu leaves the focus in the text, and whoever types on there closes it.
    await page.locator("#editor .cm-content").focus();
    await page.click("#view-button");
    assert.equal(await page.isVisible("#view-panel"), true);
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest("#editor")), true);
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.isVisible("#view-panel"), false);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("without anchor positioning a menu is placed below its button by the script", async () => {
  const app = await openLetter(browser, server.origin, {
    prepare: (context) =>
      context.addInitScript(() => {
        const supports = CSS.supports.bind(CSS);
        CSS.supports = (/** @type {string} */ a, /** @type {string} */ b) => !String(a).startsWith("position-area") && supports(a, b);
        document.addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: ".menu-panel { position-area: none !important; }" })));
      }),
  });
  try {
    const { page } = app;
    await page.click("#view-button");
    // The toggle event of a popover comes in a task after the click.
    await page.waitForFunction(() => document.getElementById("view-panel")?.style.top, null, { timeout: 2000 }).catch(() => {});
    const [button, panel] = await Promise.all([page.locator("#view-button").boundingBox(), page.locator("#view-panel").boundingBox()]);
    assert.ok(panel && button && panel.y >= button.y + button.height - 1 && panel.y < button.y + button.height + 24, `the panel stands at ${JSON.stringify(panel)}, its button at ${JSON.stringify(button)}`);
    assert.ok(panel.x >= 0 && panel.x + panel.width <= 1280.5, `the panel leaves the window: ${JSON.stringify(panel)}`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("another facsimile is a row of the image menu that keeps its icon and says what it does", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    const words = () => page.locator("#source-toggle").textContent().then((s) => s?.trim());
    // The manifest of the letter is not served here, so the field opens on its own at the first failure.
    await page.waitForSelector('#source-toggle[aria-expanded="true"]', { state: "attached" });
    await press(page, "#source-toggle");
    assert.equal(await page.isVisible("#iiif-url"), false);
    assert.equal(await words(), "Anderes Faksimile laden");
    await press(page, "#source-toggle");
    assert.equal(await page.isVisible("#iiif-url"), true);
    assert.equal(await page.getAttribute("#source-toggle", "aria-expanded"), "true");
    assert.equal(await words(), "Adressfeld schließen");
    assert.equal(await page.locator("#source-toggle svg use").count(), 1, "the icon was replaced by text");
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#iiif-url"), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "image-button");
    assert.equal(await page.locator("#source-toggle svg use").count(), 1);
    assert.equal(await words(), "Anderes Faksimile laden");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("an address of the facsimile that is not http or https is named as such, never loaded and not offered again", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    // The field opens on its own when the manifest fails. A click at that moment would close it again.
    await page.waitForSelector('#source-toggle[aria-expanded="true"]', { state: "attached" });
    for (const [address, scheme] of [["javascript:window.__pwned=4", "javascript"], ["file:///C:/Windows/win.ini", "file"]]) {
      await page.fill("#iiif-url", address);
      await page.press("#iiif-url", "Enter");
      await page.waitForTimeout(2500);
      assert.equal(await page.locator("#iiif-status").innerText(), `Die Adresse beginnt mit „${scheme}:“. Geladen werden nur Adressen mit http oder https.`);
    }
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__pwned), undefined);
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

test("the menu More opens an overview of the keyboard shortcuts, with the letters of the actions switched on and the command key of macOS", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await press(page, "#keys-button");
    assert.equal(await page.isVisible("#keys-dialog"), true);
    let rows = await shortcutRows(page);
    for (const row of ["Strg+S = Speichern", "F8 = Nächste offene Stelle oder nächster Vorschlag", "Strg+. = Aktionsmenü an der Markierung öffnen", "Esc = Schließt Menü, Karte oder Dialog", "Esc Tab = Verlässt den Editor: erst Esc, dann Tab", "Strg+F = Suchen und Ersetzen", "Strg+Z = Rückgängig", "Strg+Y Strg+Umschalt+Z = Wiederholen", "Strg+Mausrad = Schriftgröße"]) {
      assert.ok(rows.includes(row), `missing: ${row}\n${rows.join("\n")}`);
    }
    const letters = await page.evaluate(() => [...document.querySelectorAll("#actions-items button[data-key]")].map((b) => /** @type {HTMLElement} */ (b).dataset.key?.toUpperCase()));
    assert.ok(rows.includes("P = Person"), rows.join("\n"));
    assert.deepEqual(await page.locator("#keys-list h3").allTextContents(), ["Im Editor", "Im Aktionsmenü, solange es den Fokus hat"]);
    assert.ok(letters.length === 0 || letters.every((l) => rows.some((r) => r.startsWith(`${l} = `))), `a letter of the menu is missing: ${letters}`);
    await page.keyboard.press("Escape");
    // An action switched off leaves the overview.
    await press(page, "#actions-button");
    const person = page.locator(".action-row", { has: page.locator("input[aria-label='Bezeichnung von person']") });
    await person.locator("input[type='checkbox']").uncheck();
    await page.click("#actions-dialog button[type='submit']");
    await press(page, "#keys-button");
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
    await press(mac.page, "#keys-button");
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
    await press(page, "#actions-button");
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

/**
 * The contrast of every visible control of the header against what it
 * stands on, measured from the computed colours: text, the edge of a control,
 * and the unsaved dot against the ring around it.
 * @param {import("playwright").Page} page
 */
const headerContrast = (page) =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d", { willReadFrequently: true }));
    /** @param {string} c @returns {number[]} */
    const rgba = (c) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    /** @param {number[]} top @param {number[]} bottom */
    const over = (top, bottom) => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1);
    /** @param {number[]} c */
    const lum = (c) => {
      const f = (/** @type {number} */ v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    /** @param {number[]} a @param {number[]} b */
    const ratio = (a, b) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    /** @param {Element | null} el */
    const ground = (el) => {
      const chain = [];
      for (let e = el; e; e = e.parentElement) chain.push(rgba(getComputedStyle(e).backgroundColor));
      return chain.reverse().reduce((c, layer) => over(layer, c), [255, 255, 255, 1]);
    };
    const header = /** @type {HTMLElement} */ (document.querySelector(".app-header"));
    const bar = ground(header);
    /** @type {{ what: string, ratio: number, least: number }[]} */
    const rows = [];
    for (const el of header.querySelectorAll("a, button, .doc-state, .doc-state-detail, .wordmark i")) {
      if (!(/** @type {HTMLElement} */ (el).checkVisibility())) continue;
      const s = getComputedStyle(el);
      const what = `${el.id || el.className}${/** @type {HTMLElement} */ (el).dataset.state ?? ""}`;
      const back = ground(el);
      // The wordmark is bold at 1.2rem, large text with 3:1.
      const large = parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700;
      rows.push({ what, ratio: ratio(over(rgba(s.color), back), back), least: large ? 3 : 4.5 });
      if (parseFloat(s.borderTopWidth) > 0 && rgba(s.borderTopColor)[3] > 0 && !el.matches(".doc-switch, .quiet-button")) {
        const outside = ground(el.parentElement);
        rows.push({ what: `${what} edge`, ratio: ratio(over(rgba(s.borderTopColor), outside), outside), least: 3 });
      }
      if (el.matches("#tei-save[data-unsaved]")) rows.push({ what: "unsaved dot", ratio: ratio(rgba(getComputedStyle(el, "::before").backgroundColor), bar), least: 3 });
    }
    const save = /** @type {HTMLElement} */ (header.querySelector("#tei-save"));
    rows.push({ what: "focus ring", ratio: ratio(rgba(getComputedStyle(save).outlineColor), bar), least: 3 });
    return { bar: getComputedStyle(header).backgroundColor, link: header.querySelector("a.wordmark")?.getAttribute("href"), first: header.firstElementChild?.className, rows };
  });

for (const scheme of /** @type {const} */ (["light", "dark"])) {
  test(`the header is the blue bar with the wordmark before the title, and its controls keep their contrast in the ${scheme} scheme, also unsaved, accepted, changed and in error`, async () => {
    const app = await openLetter(browser, server.origin, { device: { colorScheme: scheme } });
    try {
      const { page } = app;
      await page.locator(".cm-content").click();
      await page.keyboard.type("x");
      await page.waitForSelector("#tei-save[data-unsaved]");
      await page.locator("#tei-save").focus();
      const measured = [await headerContrast(page)];
      // The states the working letter does not reach on its own are set on their elements; the colours come from the stylesheet alone.
      for (const [doc, work] of [["approved", "error"], ["changed", "unchecked"]]) {
        await page.evaluate(([doc, work]) => {
          /** @type {HTMLElement} */ (document.getElementById("doc-state")).dataset.state = doc;
          /** @type {HTMLElement} */ (document.getElementById("doc-state-label")).textContent = doc;
          /** @type {HTMLElement} */ (document.getElementById("work-button")).dataset.state = work;
          /** @type {HTMLElement} */ (document.getElementById("accept")).hidden = false;
        }, [doc, work]);
        measured.push(await headerContrast(page));
      }
      // Hover changes fill and edge, the yellow of accepting above all.
      for (const hovered of ["#accept", "#tei-save"]) {
        await page.hover(hovered);
        measured.push(await headerContrast(page));
      }
      const { bar, link, first } = measured[0];
      assert.deepEqual([bar, link, first], [scheme === "light" ? "rgb(0, 89, 168)" : "rgb(10, 63, 115)", "https://dhcraft.org/teiCrafter/", "wordmark"]);
      const low = measured.flatMap((m) => m.rows).filter((r) => r.ratio < r.least);
      assert.deepEqual(low, [], `below the least contrast: ${JSON.stringify(low)}`);
      assert.ok(measured[0].rows.some((r) => r.what === "unsaved dot"), "the unsaved dot was measured");
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}
