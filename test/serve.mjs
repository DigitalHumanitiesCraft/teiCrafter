// A static server of this machine that composes the runnable tree from the
// core under docs/ and an edition folder chosen by the caller, so that the
// same core runs with any edition: core/ comes from docs/, edition/ and data/
// from the edition folder. At the root stands the edition's own index.html
// where it starts the editor, as in an edition repository made with the
// guide, and otherwise docs/editor.html. The browser cases, the fidelity
// binding and a person trying an edition use it.
//
// Usage: node test/serve.mjs [--edition DIR | --pages] [--port N]
// DIR holds edition/ and data/, by default docs/ with the example edition.

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const REPO = fileURLToPath(new URL("../", import.meta.url));
/** The folder of the core and the stub, as GitHub Pages serves it. */
export const DOCS = join(REPO, "docs");
/** The edition folder the browser cases start with. */
export const SZD = join(REPO, "test", "editions", "szd");
/** The default edition, which fills only name, product, storage key and schema (TC-EDN-03). */
export const DEFAULT = join(REPO, "test", "editions", "default");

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
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
};

/**
 * The file a path of the site names, or null outside the composed tree.
 * @param {string} path the decoded path of a request
 * @param {string} edition the edition folder
 * @param {{ prefix: string, dir: string }[]} extra further folders under a prefix of the site
 * @param {string} page the page that answers at the root
 */
function fileOf(path, edition, extra, page) {
  const mounts = [
    ...extra.map(({ prefix, dir }) => ({ prefix, dir })),
    { prefix: "/core/", dir: join(DOCS, "core") },
    { prefix: "/edition/", dir: join(edition, "edition") },
    { prefix: "/data/", dir: join(edition, "data") },
  ];
  // The editor answers at the root, as in an edition repository.
  if (path === "/" || path === "/index.html") return page;
  if (path === "/editor.html") return join(DOCS, "editor.html");
  const mount = mounts.find((m) => path.startsWith(m.prefix));
  if (!mount) return null;
  const base = normalize(mount.dir).replace(/[\\/]?$/, sep);
  const file = normalize(join(base, path.slice(mount.prefix.length)));
  return file.startsWith(base) ? file : null;
}

/**
 * Serves the core with an edition on a free port of 127.0.0.1, or on `port`.
 * @param {{ edition?: string, extra?: { prefix: string, dir: string }[], port?: number, pages?: boolean }} [options]
 * @returns {Promise<{ origin: string, close: () => Promise<void> }>}
 */
export async function serve({ pages = false, edition = SZD, extra = [], port = 0 } = {}) {
  if (pages) {
    edition = DOCS;
    extra = [{ prefix: "/site/", dir: join(DOCS, "site") }];
  }
  // An edition's index.html may add its own stylesheet; another page there, as the start page of teiCrafter under docs/, starts no editor.
  const own = join(resolve(edition), "index.html");
  const page = pages || (await readFile(own, "utf8").catch(() => "")).includes("core/js/boot.js") ? own : join(DOCS, "editor.html");
  const server = createServer(async (req, res) => {
    let path;
    try {
      path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    } catch {
      // A malformed escape in the address is the request's fault and must not end the server.
      res.writeHead(400).end();
      return;
    }
    const file = fileOf(path, resolve(edition), extra, page);
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", () => done(undefined)));
  const { port: bound } = /** @type {import("node:net").AddressInfo} */ (server.address());
  return { origin: `http://127.0.0.1:${bound}`, close: () => new Promise((done) => server.close(() => done(undefined))) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values } = parseArgs({ options: { pages: { type: "boolean" }, edition: { type: "string" }, port: { type: "string", default: "8000" } } });
  if (values.pages && values.edition) throw new Error("Choose either --pages or --edition.");
  const edition = values.edition ?? DOCS;
  const { origin } = await serve({ pages: values.pages, edition, port: Number(values.port) }).catch((err) => {
    console.error(err.code === "EADDRINUSE" ? `Port ${values.port} is in use. Choose another one with --port, such as --port 8010.` : err.message);
    process.exit(1);
  });
  console.log(values.pages ? `${origin}/ previews GitHub Pages` : `${origin}/ serves docs/core with the edition in ${resolve(edition)}`);
}
