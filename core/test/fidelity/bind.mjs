// Binds the fidelity comparison (core/tools/fidelity/fidelity.py) to the code
// the editor really uses to open and save a file. For every file of a corpus
// folder it opens the editor in Chromium through the address parameter ?doc=,
// which fetches the bytes and opens them on the editor's strict opening path,
// then clicks save without an edit. A document opened this way has no file
// yet, so the save runs the whole save path (plan, encode with the byte order
// mark the file had, guarded write, reading back) into a stubbed file handle.
// It records the bytes handed to the handle and the literal text the editor
// holds. It judges nothing: the comparison is the Python program's.
//
// Usage: node core/test/fidelity/bind.mjs --corpus DIR --out DIR [--plant KIND]
// --plant changes the string the page hands to its UTF-8 encoder, which is the
// last step of every save, to show that the comparison fails on a normalisation.

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("../../docs/", import.meta.url));
/** Corpus files are served under this folder of the site, which the address parameter accepts. */
const PREFIX = "/data/__fidelity/";
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".xml": "application/xml",
  ".rng": "application/xml",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};
const PLANTS = ["line-endings", "char-ref", "empty-element", "bom"];
const LIMIT = 60000;

const { values } = parseArgs({ options: { corpus: { type: "string" }, out: { type: "string" }, plant: { type: "string" } } });
if (!values.corpus || !values.out) throw new Error("usage: bind.mjs --corpus DIR --out DIR [--plant KIND]");
if (values.plant && !PLANTS.includes(values.plant)) throw new Error(`unknown plant ${values.plant}, one of ${PLANTS.join(", ")}`);
const corpus = values.corpus;
const out = values.out;

/** Serves core/docs, and the corpus folder under PREFIX, on a free port of this machine. */
async function startServer() {
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    const [base, rel] = path.startsWith(PREFIX) ? [corpus, path.slice(PREFIX.length)] : [ROOT, path.endsWith("/") ? `${path}index.html` : path];
    const file = normalize(join(base, rel));
    const inside = normalize(base).replace(/[\\/]?$/, sep);
    if (!file.startsWith(inside)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  return { origin: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => server.close(() => resolve(undefined))) };
}

/**
 * Runs in the page before its scripts: a save picker that returns a handle on
 * a byte array in the page, and the planted normalisation, if any.
 * @param {{ plant: string }} options
 */
function pageSetup({ plant }) {
  const w = /** @type {any} */ (window);
  const disk = { bytes: new Uint8Array(), mtime: 1761800000000, writes: /** @type {Uint8Array[]} */ ([]) };
  w.__fidelityDisk = disk;
  const handle = {
    kind: "file",
    name: "saved.tei.xml",
    getFile: async () => new File([disk.bytes], "saved.tei.xml", { lastModified: disk.mtime }),
    createWritable: async () => {
      let pending = new Uint8Array();
      return {
        write: async (/** @type {any} */ data) => {
          pending = typeof data === "string" ? new TextEncoder().encode(data) : data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : new Uint8Array(ArrayBuffer.isView(data) ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data);
        },
        close: async () => {
          disk.writes.push(pending);
          disk.bytes = pending;
          disk.mtime += 1000;
        },
        abort: async () => {},
      };
    },
  };
  w.showOpenFilePicker = async () => [handle];
  w.showSaveFilePicker = async () => handle;
  if (!plant) return;
  // The plant acts only on the text of a TEI document, the string a save encodes.
  const normalise = {
    "line-endings": (/** @type {string} */ s) => s.replace(/\r\n?/g, "\n"),
    "char-ref": (/** @type {string} */ s) =>
      s.replace(/&#(x[0-9a-fA-F]+|[0-9]+);/g, (ref, n) => {
        const c = String.fromCodePoint(n[0] === "x" ? Number.parseInt(n.slice(1), 16) : Number(n));
        return c === "<" || c === "&" ? ref : c;
      }),
    "empty-element": (/** @type {string} */ s) => s.replace(/<([^\s/>!?<]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/>/g, "<$1$2></$1>"),
    bom: (/** @type {string} */ s) => s.replace(/^﻿/, ""),
  }[plant];
  const encode = TextEncoder.prototype.encode;
  TextEncoder.prototype.encode = function (/** @type {string} */ s) {
    return encode.call(this, typeof s === "string" && s.includes("<TEI") ? normalise(s) : s);
  };
}

/** Opens one corpus file through ?doc=, records the literal text, saves and records the bytes. */
async function bindOne(page, origin, name) {
  const outside = [];
  const onRequest = (/** @type {import("playwright").Request} */ r) => {
    if (!r.url().startsWith(`${origin}/`)) outside.push(r.url());
  };
  const errors = [];
  const onError = (/** @type {Error} */ e) => errors.push(e.message);
  page.on("request", onRequest);
  page.on("pageerror", onError);
  try {
    await page.goto(`${origin}/?doc=${encodeURIComponent(PREFIX.slice(1) + name)}`);
    await page.waitForFunction(
      (n) => document.getElementById("doc-meta")?.textContent?.startsWith(n) || /Nicht geöffnet|nicht geladen/.test(document.getElementById("xml-status")?.innerText ?? ""),
      name,
      { timeout: LIMIT },
    );
    const opened = await page.evaluate((n) => document.getElementById("doc-meta")?.textContent?.startsWith(n), name);
    if (!opened) return { error: `not opened: ${await page.locator("#xml-status").innerText()}` };
    const text = await page.evaluate(async () => {
      const { EditorView } = await import("./vendor/codemirror/codemirror.js");
      return /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))))?.state.sliceDoc();
    });
    await page.click("#tei-save");
    await page.waitForFunction(() => /^(Gespeichert in|Nicht gespeichert|Speichern nicht bestätigt|Nichts gespeichert)/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: LIMIT });
    const status = await page.locator("#xml-status").innerText();
    const writes = await page.evaluate(() => /** @type {any} */ (window).__fidelityDisk.writes.map((/** @type {Uint8Array} */ w) => btoa(Array.from(w, (b) => String.fromCharCode(b)).join(""))));
    return { text, status, writes: writes.map((b) => Buffer.from(b, "base64")), outside, errors };
  } finally {
    page.off("request", onRequest);
    page.off("pageerror", onError);
  }
}

const names = (await readdir(corpus)).filter((n) => n.endsWith(".tei.xml")).sort();
await mkdir(out, { recursive: true });
const server = await startServer();
const browser = await chromium.launch();
let failed = 0;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // Every request outside the server is aborted, so no service of an edition is reached.
  await context.route("**/*", (route) => (route.request().url().startsWith(`${server.origin}/`) ? route.continue() : route.abort()));
  await context.addInitScript(pageSetup, { plant: values.plant ?? "" });
  const page = await context.newPage();
  for (const file of names) {
    const id = file.slice(0, -".tei.xml".length);
    let record;
    try {
      const result = await bindOne(page, server.origin, file);
      if (result.error) record = { error: result.error };
      else {
        record = { status: result.status, writes: result.writes.length, outside: result.outside, pageErrors: result.errors };
        if (result.writes.length) await writeFile(join(out, `${id}.saved`), result.writes[0]);
        await writeFile(join(out, `${id}.text`), result.text ?? "", "utf8");
      }
    } catch (err) {
      record = { error: `binding failed: ${err instanceof Error ? err.message : err}` };
    }
    if (record.error) failed++;
    await writeFile(join(out, `${id}.json`), JSON.stringify(record, null, 2));
    console.log(`${record.error ? "FAIL" : "ok  "} ${id}${record.error ? `: ${record.error}` : `, ${record.writes} write(s), ${record.status.split("\n")[0].slice(0, 60)}`}`);
  }
  await context.close();
} finally {
  await browser.close();
  await server.close();
}
console.log(`bound ${names.length - failed} of ${names.length} files`);
