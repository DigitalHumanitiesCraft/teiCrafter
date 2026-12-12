import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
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
  await expect(page.locator("#ed-docstrip")).toContainText("dateline.xml");
}

async function download(page) {
  const event = page.waitForEvent("download", { timeout: COLD_SCHEMA_OUTPUT_TIMEOUT_MS });
  await page.locator("#btn-download").click();
  const bytes = readFileSync(await (await event).path());
  await expect(page.locator("#ed-val-chip")).toHaveText("schema and structural checks passed");
  await expect(page.locator("#ed-review-summary")).toHaveText(/^Reviewed 0\//);
  return bytes;
}

for (const touch of [false, true]) {
  test.describe(touch ? "touch" : "keyboard", () => {
    test.use({ viewport: touch ? { width: 360, height: 740 } : { width: 1280, height: 800 }, hasTouch: touch });
    test("the letter selection stays visible and its place survives reopening", async ({ page, context }) => {
      test.setTimeout(SCHEMA_WORKFLOW_TIMEOUT_MS);
      await open(page, letter, "dateline.txt");
      await expect(page.locator("#ed-panel-tab-facs")).toBeDisabled();
      expect((await page.locator("#ed-docstrip").innerText()).match(/unsaved/g)).toHaveLength(1);
      const cell = page.locator(".ed-w").filter({ hasText: "Wien" }).first();
      await cell.evaluate((span) => {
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
      else await place.click();
      await expect(page.locator("#ed-ann-summary")).toContainText("1/2");
      await expect(page.locator("#ed-review-summary")).toHaveText("Reviewed 0/2");
      const bytes = await download(page);
      const xml = bytes.toString("utf8");
      expect(xml).toContain('<name ref="#plc_wien">Wien</name>');
      expect(xml).toContain('<place xml:id="plc_wien">');
      const reopened = await context.newPage();
      await open(reopened, bytes);
      await expect(reopened.locator(".ed-idx-name")).toHaveText("Wien");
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
