import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { teiFromPlaintext } from "../../docs/js/editor/plaintext-import.js";
import { checkpointFromProjectDocuments } from "../../docs/js/editor/project-documents.js";
import { decodeProjectBundle } from "../../docs/js/editor/project-bundle.js";
import { encodeWorkingCopy } from "../../docs/js/editor/working-copy.js";
import { getAttr, getXmlId, parseDocument, teiElementsByLocal } from "../../docs/js/editor/tei-document.js";
import { COLD_SCHEMA_OUTPUT_TIMEOUT_MS, SCHEMA_WORKFLOW_TIMEOUT_MS } from "./helpers/schema-output-timing.js";

// Public-domain dateline, HSA 7711. The register and links are test annotations.
const letter = readFileSync("docs/data/editor/hsa-7711/brief-benndorf-1879.txt", "utf8");
const date = letter.split(/\r?\n/)[0];
const source = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc><titleStmt>'
  + '<title>HSA 7711</title></titleStmt><publicationStmt><p>Unpublished</p></publicationStmt>'
  + '<sourceDesc><p>https://gams.uni-graz.at/o:hsa.letter.7711</p></sourceDesc></fileDesc></teiHeader>'
  + '<standOff><listPlace><place xml:id="city"><placeName xml:id="label">Wien</placeName></place></listPlace></standOff>'
  + '<text><body><p><anchor xml:id="start"/>'
  + date.replace("Wien", '<name ref="#city">Wien</name>')
  + '<ptr target="#start #label"/></p></body></text></TEI>';

async function open(page, xml, name = "dateline.xml") {
  await page.addInitScript(() => { window.showOpenFilePicker = undefined; });
  await page.goto("/editor.html");
  await page.locator("#btn-load").click();
  const chooser = page.waitForEvent("filechooser");
  await page.locator("#menu-open").click();
  await (await chooser).setFiles({ name, mimeType: name.endsWith(".txt") ? "text/plain" : "application/xml", buffer: Buffer.from(xml) });
  await expect(page.locator("#ed-docstrip")).toContainText(name.replace(/\.txt$/, ".xml"));
}

async function download(page) {
  const event = page.waitForEvent("download", { timeout: COLD_SCHEMA_OUTPUT_TIMEOUT_MS });
  await page.locator("#btn-download").click();
  const bytes = readFileSync(await (await event).path());
  await expect(page.locator("#ed-val-chip")).toHaveText("schema and structural checks passed");
  await expect(page.locator("#ed-review-summary")).toHaveText(/^Reviewed 0\//);
  return bytes;
}

async function selectPlaceName(page, cell) {
  await cell.focus();
  for (const _ of "Wien") await page.keyboard.press("Shift+ArrowRight");
  expect(await page.evaluate(() => window.getSelection().toString())).toBe("Wien");
  await page.keyboard.press("Enter");
}

async function openLinked(page, target) {
  const raw = source.replace('<p><anchor', '<p xml:id="a"><lb/>Wien</p><p xml:id="b"><lb/><anchor');
  const documents = [
    { id: "letter", name: "letter.xml", raw },
    { id: "index", name: "index.xml", raw: source.replace("#start #label", target) },
  ];
  return openCollection(page, documents);
}

async function openCollection(page, documents) {
  const record = checkpointFromProjectDocuments({ version: 1, activeId: "letter", documents });
  await page.goto("/editor.html");
  const chooser = page.waitForEvent("filechooser");
  await page.locator("#btn-open-working-copy").click();
  await (await chooser).setFiles({ name: "project.teicrafter.json", mimeType: "application/json",
    buffer: Buffer.from(await encodeWorkingCopy(record)) });
  await expect(page.locator("#ed-docstrip")).toContainText(record.docName);
  return documents.map(entry => entry.raw);
}

async function exportCollection(page, expected) {
  const event = page.waitForEvent("download", { timeout: COLD_SCHEMA_OUTPUT_TIMEOUT_MS });
  await page.locator("#btn-project-package").click();
  const buffer = readFileSync(await (await event).path());
  expect(decodeProjectBundle(buffer).documents.map(entry => entry.raw)).toEqual(expected);
  return buffer;
}

async function reopenCollection(context, buffer) {
  const reopened = await context.newPage();
  await reopened.goto("/editor.html");
  await reopened.locator("#btn-load").click();
  const chooser = reopened.waitForEvent("filechooser");
  await reopened.locator("#menu-project-package").click();
  await (await chooser).setFiles({ name: "project.zip", mimeType: "application/zip", buffer });
  return reopened;
}

test("linked paragraph survives a refused merge and package reopening", async ({ page, context }) => {
  test.setTimeout(SCHEMA_WORKFLOW_TIMEOUT_MS);
  const expected = await openLinked(page, "letter.xml#b");
  const refuse = async editor => {
    await editor.locator(".ed-w").filter({ hasText: "14/2" }).first().click({ button: "right" });
    await editor.getByRole("menuitem", { name: "Merge with previous" }).click();
    await expect(editor.locator("#ed-status")).toContainText("b is still referenced");
    await expect(editor.locator("#btn-undo")).toBeDisabled();
  };
  await refuse(page);
  const reopened = await reopenCollection(context, await exportCollection(page, expected));
  await refuse(reopened);
  expect((await download(reopened)).toString()).toBe(expected[0]);
});

test("public letter and page index survive failed export, repair and reload", async ({ page, context }) => {
  test.setTimeout(2 * SCHEMA_WORKFLOW_TIMEOUT_MS);
  await context.route(/^https?:\/\/(?!127\.0\.0\.1:)/, route => route.abort());
  const name = "o_szd.1079.tei.xml";
  const original = readFileSync("docs/data/editor/szd/" + name, "utf8");
  const surfaces = teiElementsByLocal(parseDocument(original).root, "surface");
  // Only the address ID, self-link and companion index are test annotations.
  const raw = original.replace(/<p>(\s*)<lb\/>Komotau/, `<p xml:id="address">$1<lb corresp="${name}#surf_1"/>Komotau`);
  const entries = surfaces.map(surface => {
    const url = getAttr(teiElementsByLocal(surface, "graphic")[0], "url");
    return `<item><ptr target="${name}#${getXmlId(surface)} ${url}"/></item>`;
  });
  const index = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc>'
    + '<titleStmt><title>Page index</title></titleStmt><publicationStmt><p>Test only</p></publicationStmt>'
    + `<sourceDesc><p>${name}</p></sourceDesc></fileDesc></teiHeader><text><body>`
    + `<p next="${name}#address">Address</p><list>${entries.join("")}</list></body></text></TEI>`;
  expect(index).toContain(name + "#surf_2");
  await openCollection(page, [{ id: "letter", name, raw }, { id: "pages", name: "pages.xml", raw: index }]);
  const merge = async (editor, text, message) => {
    await editor.locator(".ed-w").filter({ hasText: text }).first().click({ button: "right" });
    await editor.getByRole("menuitem", { name: "Merge with previous" }).click();
    await expect(editor.locator("#ed-status")).toContainText(message);
  };
  await merge(page, "Komotau", "address is still referenced");
  await expect(page.locator("#btn-undo")).toBeDisabled();
  await merge(page, "Schriftsteller", "Merged <p>");
  const joined = raw.replace(/<\/p>\s*<p>/, "");
  expect(joined).not.toBe(raw);
  await exportCollection(page, [joined, index]);
  await page.locator("#view-xml").click();
  const input = page.locator(".ed-src-ta");
  await input.fill((await input.inputValue()).replace(name + "#surf_1", name + "#lost"));
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.locator("#ed-val-chip")).toContainText("check references");
  const downloads = [];
  page.on("download", item => downloads.push(item));
  await page.locator("#btn-project-package").click();
  await expect(page.locator("#ed-status")).toContainText(name + "#lost is missing", { timeout: COLD_SCHEMA_OUTPUT_TIMEOUT_MS });
  expect(downloads).toHaveLength(0);
  await page.locator("#btn-undo").click();
  const repaired = await exportCollection(page, [joined, index]);
  expect(downloads).toHaveLength(1);
  const reopened = await reopenCollection(context, repaired);
  await merge(reopened, "Komotau", "address is still referenced");
  await reopened.locator("#btn-next").click();
  await merge(reopened, "STEFAN ZWEIG", "Merged <p>");
  const expected = joined.replace(/<\/p>(\s*<pb n="2" facs="#surf_2"\/>\s*)<p>/, "$1");
  expect(expected).not.toBe(joined);
  await exportCollection(reopened, [expected, index]);
});

test("filename mismatch blocks a linked merge and output without rewriting the letter", async ({ page }) => {
  test.setTimeout(SCHEMA_WORKFLOW_TIMEOUT_MS);
  const expected = await openLinked(page, "LETTER.XML#b");
  const requested = [];
  page.on("download", item => requested.push(item));
  await page.locator(".ed-w").filter({ hasText: "14/2" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Merge with previous" }).click();
  const status = page.locator("#ed-status");
  await expect(status).toContainText("Filename mismatch in index.xml: LETTER.XML differs from letter.xml");
  await expect(page.locator("#btn-undo")).toBeDisabled();
  for (const [button, action] of [["save", "Save"], ["download", "Download"], ["project-package", "Project export"]]) {
    await page.locator("#btn-" + button).click();
    await expect(status).toContainText(action + " blocked: Filename mismatch in index.xml", { timeout: COLD_SCHEMA_OUTPUT_TIMEOUT_MS });
  }
  expect(requested).toHaveLength(0);
  const recovery = page.waitForEvent("download");
  await page.locator("#btn-working-copy").click();
  const record = JSON.parse(readFileSync(await (await recovery).path(), "utf8")).record;
  expect(record.raw).toBe(expected[0]);
  expect(record.projectDocuments.documents.find(entry => entry.name === "index.xml").raw).toBe(expected[1]);
  expect(requested).toHaveLength(1);
});

test("broken companion blocks single and package output", async ({ page }) => {
  test.setTimeout(SCHEMA_WORKFLOW_TIMEOUT_MS);
  await openLinked(page, "letter.xml#lost");
  const downloads = [];
  page.on("download", item => downloads.push(item));
  for (const [button, action] of [["save", "Save"], ["download", "Download"], ["project-package", "Project export"]]) {
    await page.locator("#btn-" + button).click();
    await expect(page.locator("#ed-status")).toContainText(action + " blocked: Check index.xml: the target letter.xml#lost is missing",
      { timeout: COLD_SCHEMA_OUTPUT_TIMEOUT_MS });
  }
  expect(downloads).toEqual([]);
});

test("a merge across a referenced anchor is refused without an edit", async ({ page }) => {
  const raw = source.replace('<p><anchor xml:id="start"/>', '<p><lb/>Wien</p><anchor xml:id="start"/><p><lb/>');
  await open(page, raw);
  const cell = page.locator(".ed-w").filter({ hasText: "14/2" }).first();
  await cell.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Merge with previous" }).click();
  await expect(page.locator("#ed-status")).toContainText("Intervening content cannot be merged safely");
  await expect(page.locator("#btn-undo")).toBeDisabled();
  await expect(cell).toBeVisible();
});

test("paragraph merges preserve the letter's page break through download and reopening", async ({ page, context }) => {
  test.setTimeout(SCHEMA_WORKFLOW_TIMEOUT_MS);
  const name = "o_szd.1079.tei.xml";
  const raw = readFileSync("docs/data/editor/szd/" + name, "utf8");
  await context.route(/^https?:\/\/(?!127\.0\.0\.1:)/, route => route.abort());
  await open(page, raw, name);
  const merge = async cell => {
    await cell.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Merge with previous" }).click();
    await expect(page.locator("#ed-status")).toContainText("Merged <p>");
  };
  await merge(page.locator(".ed-w").filter({ hasText: "Schriftsteller" }).first());
  const samePage = raw.replace(/<\/p>\s*<p>/, "");
  expect(samePage).not.toBe(raw);
  await page.locator("#btn-next").click();
  await merge(page.locator(".ed-w").first());
  await expect(page.locator("#ed-folio-label")).toHaveText("page 2/5");
  const expected = samePage.replace(/<\/p>(\s*<pb n="2" facs="#surf_2"\/>\s*)<p>/, "$1");
  expect(expected).not.toBe(samePage);
  const saved = await download(page);
  expect(saved.toString()).toBe(expected);
  const reopened = await context.newPage();
  await open(reopened, saved, name);
  await reopened.locator("#btn-next").click();
  await expect(reopened.locator("#ed-folio-label")).toHaveText("page 2/5");
  await expect(reopened.locator("#ed-reading")).toContainText("STEFAN ZWEIG");
  expect((await download(reopened)).equals(saved)).toBe(true);
});

test.describe("facsimile", () => {
  test.use({ hasTouch: true });

  // The committed letter links to remote scans. Inspect the requested URLs only.
  test("facsimile references survive a place annotation and reopening offline", async ({ page, context }) => {
    test.setTimeout(SCHEMA_WORKFLOW_TIMEOUT_MS);
    const name = "o_szd.1079.tei.xml";
    const raw = readFileSync("docs/data/editor/szd/" + name, "utf8");
    const requested = [];
    await context.route(/^https?:\/\/(?!127\.0\.0\.1:)/, route => {
      requested.push(route.request().url());
      return route.abort();
    });
    const checkPages = async (tab, narrow) => {
      for (let n = 1; n <= 5; n++) {
        if (n > 1) {
          const next = tab.locator("#btn-next");
          if (narrow) await next.tap();
          else await next.press("Enter");
        }
        const notice = tab.locator("#ed-osd [role=status]");
        await expect(notice).toHaveText("Facsimile image unavailable for this page.");
        expect(requested.at(-1)).toBe("https://gams.uni-graz.at/o:szd.1079/IMG." + n);
        await expect(notice).toBeInViewport({ ratio: 0.99 });
        await expect(tab.locator(".ed-zones-toggle")).toHaveCount(0);
      }
    };
    await open(page, raw, name);
    const place = page.locator(".ed-w").filter({ hasText: "Komotau" }).first();
    await place.press("Shift+End");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "new place", exact: true }).click();
    await checkPages(page, false);
    const saved = await download(page);
    const xml = saved.toString();
    const register = xml.match(/<standOff>[\s\S]*?<\/standOff>/)[0];
    expect(register.replace(/>\s+</g, "><")).toBe(
      '<standOff><listPlace><place xml:id="plc_komotau"><placeName>Komotau</placeName></place></listPlace></standOff>',
    );
    const expected = raw.replace("</teiHeader>", "</teiHeader>\n  " + register)
      .replace("<lb/>Komotau", '<lb/><name ref="#plc_komotau">Komotau</name>');
    expect(saved.equals(Buffer.from(expected))).toBe(true);
    const reopened = await context.newPage();
    await reopened.setViewportSize({ width: 360, height: 740 });
    requested.length = 0;
    await open(reopened, saved, name);
    await checkPages(reopened, true);
    expect((await download(reopened)).equals(saved)).toBe(true);
  });
});

test("the configured letter folder saves and reopens its linked place", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Project folders require File System Access");
  test.setTimeout(SCHEMA_WORKFLOW_TIMEOUT_MS);
  const stem = "brief-benndorf-1879";
  const original = stem + ".txt";
  const output = stem + ".xml";
  const files = [original, "mapping.md", "teicrafter.project.json"].map(name =>
    [name, readFileSync("docs/data/editor/hsa-7711/" + name, "utf8")]);
  await page.goto("/editor.html");
  // Only the picker is substituted. Chromium creates and writes actual sandboxed files.
  await page.evaluate(async entries => {
    const root = await navigator.storage.getDirectory();
    for (const [name, content] of entries) {
      const handle = await root.getFileHandle(name, { create: true });
      const writer = await handle.createWritable();
      await writer.write(content);
      await writer.close();
    }
    window.showDirectoryPicker = async () => root;
  }, files);
  const bytes = async name => Buffer.from(await page.evaluate(async filename => {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(filename);
    return Array.from(new Uint8Array(await (await handle.getFile()).arrayBuffer()));
  }, name));
  await page.locator("#btn-load").click();
  await page.locator("#menu-open-project").click();
  await expect(page.locator(".ed-proj-file-name")).toHaveText(original);
  await expect(page.locator(".ed-proj-file-type")).toHaveText("Letter");
  await selectPlaceName(page, page.locator(".ed-w").filter({ hasText: "Wien" }).first());
  await page.getByRole("button", { name: "new place", exact: true }).click();
  await page.locator("#btn-save").click();
  await expect(page.locator("#ed-status")).toContainText("Saved in place", { timeout: COLD_SCHEMA_OUTPUT_TIMEOUT_MS });
  expect(await bytes(original)).toEqual(Buffer.from(letter));
  const saved = await bytes(output);
  expect(saved.toString()).toContain('<name ref="#plc_wien">Wien</name>');
  const xml = page.getByRole("button", { name: output, exact: true });
  await expect(xml.locator(".ed-proj-file-type")).toHaveText("Letter");
  await xml.click();
  await expect(page.locator("#ed-status")).toContainText("type: Letter");
  await page.getByRole("tab", { name: "Index", exact: true }).click();
  await expect(page.locator(".ed-idx-id")).toHaveText("plc_wien");
  expect(await download(page)).toEqual(saved);
});

test("an orphaned local pointer is visible even when the schema passes", async ({ page }) => {
  test.setTimeout(SCHEMA_WORKFLOW_TIMEOUT_MS);
  const broken = source.replace("#start #label", "#start #lost");
  await open(page, broken);
  const chip = page.locator("#ed-val-chip");
  await expect(chip).toHaveText("check references");
  await chip.click();
  await expect(page.locator(".ed-val-warn").filter({ hasText: "#lost" })).toContainText("local target #lost is missing");
  await chip.click();
  const event = page.waitForEvent("download", { timeout: COLD_SCHEMA_OUTPUT_TIMEOUT_MS });
  await page.locator("#btn-download").click();
  expect(readFileSync(await (await event).path())).toEqual(Buffer.from(broken));
  await expect(chip).toHaveText("schema passed, check references");
  const downloads = [];
  page.on("download", item => downloads.push(item));
  await page.locator("#btn-project-package").click();
  await expect(page.locator("#ed-status")).toContainText("Project export blocked: Check dateline.xml", { timeout: COLD_SCHEMA_OUTPUT_TIMEOUT_MS });
  expect(downloads).toHaveLength(0);
  const again = page.waitForEvent("download", { timeout: COLD_SCHEMA_OUTPUT_TIMEOUT_MS });
  await page.locator("#btn-download").click();
  await expect(page.locator("#ed-status")).toContainText("Download requested", { timeout: 10000 });
  expect(readFileSync(await (await again).path())).toEqual(Buffer.from(broken));
  expect(downloads).toHaveLength(1);
  await expect(page.locator("#ed-review-summary")).toHaveText(/^Reviewed 0\//);
});

test("opening a multiline correction leaves the original CRLF unchanged", async ({ page }) => {
  const lines = letter.split(/\r?\n/).slice(0, 2).join("\r\n");
  await open(page, source.replace(/<p><anchor.*?<\/p>/, "<p>" + lines + "</p>"));
  await page.locator(".ed-w").filter({ hasText: "Wien" }).first().press("F2");
  await expect(page.locator(".ed-line-input")).toHaveValue(lines.replace("\r\n", "\n"));
  await page.locator(".ed-line-input").press("Enter");
  await expect(page.locator("#btn-undo")).toBeDisabled();
  await expect(page.locator(".ed-w").first()).toHaveJSProperty("textContent", lines);
});

test("a markup jump returns focus to the reading pane", async ({ page }) => {
  await open(page, source);
  await page.locator("#ed-ann-summary").press("Enter");
  await page.locator("#ed-ann-pages button").first().press("Enter");
  await expect(page.locator("#ed-reading")).toBeFocused();
});

test("the imported header shows each value once and retains XML paths", async ({ page }) => {
  await open(page, letter, "dateline.txt");
  await page.locator("#view-metadata").click();
  await expect(page.locator(".ed-meta-label")).toHaveText(["Title", "Publication statement", "Source description"]);
  await page.locator(".ed-meta-paths summary").press("Enter");
  await expect(page.locator(".ed-meta-paths")).toContainText("teiHeader[1]/fileDesc[1]/sourceDesc[1]");
});

test("a search term cannot become an authority ID", async ({ page }) => {
  await open(page, source);
  await page.getByRole("tab", { name: "Index", exact: true }).click();
  await page.locator(".ed-idx-idtoggle").click();
  const input = page.locator(".ed-idx-authinput");
  await input.fill("Wien");
  await input.press("Enter");
  await expect(input).toHaveValue("Wien");
  await expect(page.locator(".ed-idx-authinput:invalid")).toHaveCount(1);
  await expect(page.locator(".ed-idx-flag")).toHaveText("no authority ID");
  await input.clear();
  await expect(page.locator(".ed-idx-authinput:invalid")).toHaveCount(0);
});

test("a review dialog cannot approve a different page", async ({ page }) => {
  await open(page, letter, "dateline.txt");
  await page.locator("#ed-review-summary").click();
  await expect(page.locator(".ed-review-dialog")).toBeVisible();
  // Simulate navigation outside the modal while the reviewer is deciding.
  await page.locator("#btn-next").evaluate((button) => button.click());
  await expect(page.locator("#ed-folio-label")).toHaveText("page 2/2");
  await page.getByRole("button", { name: "Mark reviewed", exact: true }).click();
  await expect(page.locator("#ed-status")).toContainText("review target changed");
  await expect(page.locator("#ed-review-summary")).toHaveText("Reviewed 0/2");
});

for (const touch of [false, true]) {
  test.describe(touch ? "touch" : "keyboard", () => {
    test.use({ viewport: touch ? { width: 360, height: 740 } : { width: 1280, height: 800 }, hasTouch: touch });
    test("the letter selection stays visible and its place survives reopening", async ({ page, context }) => {
      test.setTimeout(SCHEMA_WORKFLOW_TIMEOUT_MS);
      await open(page, letter, "dateline.txt");
      await expect(page.locator("#ed-panel-tab-facs")).toBeDisabled();
      expect((await page.locator("#ed-docstrip").innerText()).match(/unsaved/g)).toHaveLength(1);
      const cell = page.locator(".ed-w").filter({ hasText: "Wien" }).first();
      if (!touch) {
        await selectPlaceName(page, cell);
        await page.keyboard.press("Escape");
        await expect(cell).toBeFocused();
        await page.keyboard.press("Enter");
      } else await cell.evaluate((span) => {
        const text = document.createTreeWalker(span, NodeFilter.SHOW_TEXT).nextNode();
        const range = document.createRange();
        range.setStart(text, 0);
        range.setEnd(text, 4);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
        span.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, detail: 1 }));
      });
      await expect(page.locator(".ed-sel-pop-title")).toContainText("Wien");
      const pane = await page.locator("#ed-reading").boundingBox();
      const pop = await page.locator("#ed-sel-pop").boundingBox();
      const selected = await cell.boundingBox();
      expect(selected.y).toBeGreaterThanOrEqual(pane.y - 1);
      expect(pop.y).toBeGreaterThanOrEqual(selected.y + selected.height - 1);
      expect(pop.x + pop.width).toBeLessThanOrEqual(pane.x + pane.width);
      const place = page.getByRole("button", { name: "new place", exact: true });
      if (touch) await place.tap();
      else {
        await page.keyboard.type("new place");
        await page.keyboard.press("ArrowDown");
        await expect(place).toBeFocused();
        await page.keyboard.press("Enter");
      }
      await expect(page.locator("#ed-ann-summary")).toContainText("1/2");
      await expect(page.locator("#ed-review-summary")).toHaveText("Reviewed 0/2");
      await expect(page.locator("#ed-progress-unit")).toHaveText("Pages:");
      await expect(page.locator("#ed-ann-pages button")).toHaveCount(0);
      await page.locator("#ed-ann-summary").press("Enter");
      await expect(page.locator("#ed-ann-pages button")).toHaveText("1");
      await page.keyboard.press("Escape");
      await expect(page.locator("#ed-ann-summary")).toBeFocused();
      await expect(page.locator("#ed-ann-pages button")).toHaveCount(0);
      const bytes = await download(page);
      const output = parseDocument(bytes.toString("utf8"));
      const registers = teiElementsByLocal(output.root, "standOff");
      expect(registers).toHaveLength(1);
      const register = output.raw.slice(registers[0].outerStart, registers[0].outerEnd);
      expect(register.replace(/>\s+</g, "><")).toBe(
        '<standOff><listPlace><place xml:id="plc_wien"><placeName>Wien</placeName></place></listPlace></standOff>',
      );
      const expected = teiFromPlaintext(letter, "dateline")
        .replace("</teiHeader>", `</teiHeader>\n  ${register}`)
        .replace(`<p>${date}`, `<p>${date.replace("Wien", '<name ref="#plc_wien">Wien</name>')}`);
      expect(bytes.toString("utf8")).toBe(expected);
      expect(bytes.equals(Buffer.from(expected))).toBe(true);
      const reopened = await context.newPage();
      await open(reopened, bytes);
      await expect(reopened.locator(".ed-idx-name")).toHaveText("Wien");
      await expect(reopened.locator(".ed-idx-id")).toHaveText("plc_wien");
      await expect(reopened.locator(".ed-idx-flag")).toHaveText("no authority ID");
      expect((await download(reopened)).equals(bytes)).toBe(true);
    });
    test("register correction preserves the dateline and does not mark review", async ({ page, context }) => {
      test.setTimeout(SCHEMA_WORKFLOW_TIMEOUT_MS);
      const activate = (locator) => touch ? locator.tap({ timeout: 5000 }) : locator.press("Enter");
      await open(page, source);
      await activate(page.getByRole("tab", { name: "Index", exact: true }));
      await activate(page.locator(".ed-idx-delete"));
      await expect(page.locator("#ed-status")).toContainText("referenced");
      await activate(page.locator(".ed-idx-edit"));
      await page.locator(".ed-idx-rename").fill("Wien (Österreich)");
      await page.locator(".ed-idx-rename").press("Enter");
      const bytes = await download(page);
      expect(bytes.equals(Buffer.from(source.replace(">Wien</placeName>", ">Wien (Österreich)</placeName>")))).toBe(true);
      const reopened = await context.newPage();
      await open(reopened, bytes);
      expect((await download(reopened)).equals(bytes)).toBe(true);
    });
  });
}
