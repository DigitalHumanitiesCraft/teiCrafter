// Page images named by the TEI file itself: the graphic of a surface in
// facsimile, tied to its page break by pb/@facs or surface/@start. The
// addresses are text of the document and so untrusted input: only http and
// https are loaded, a relative address is resolved against the address of
// the document, and for a document from the computer only against a folder
// the person has opened, by the longest ending of the path that exists in it.
// Nothing outside that folder is read. The functions above the controller
// need no DOM, so the unit tests run them as the page does.

import { decodeValue } from "./lib/escape.js";
import { readAttribute, readTag, scan } from "./lib/xmlscan.js";
import { t } from "./labels.js";

/**
 * @typedef {{ id: string, n: string }} SurfaceRef the surface that holds the image of a page
 * @typedef {{ label: string, address: string, problem: string, surface: SurfaceRef | null }} TeiPage the
 *   address as the document writes it, "" with the reason where it names none
 * @typedef {(url: string, surface: SurfaceRef | null) => string | null} ImageService
 *   the address of the IIIF Image API description that shows the image of a graphic, or null
 * @typedef {{ file: File | Blob, path: string }} FolderFile path is relative
 *   to the parent of the opened folder, with "/" between its parts
 * @typedef {{ label: string, tileSource: string | object | null, problem: string, name: string, address: string, local?: string, note?: string }} Page
 *   local is the path of the file of the opened folder that shows, note what
 *   the person should know about an image that shows
 */

// The interface texts of this module, in one place.
const TEXT = {
  page: (/** @type {string} */ label) => t("facsimile.page", { label }),
  none: (/** @type {string} */ label) => t("images.none", { label }),
  noTarget: (/** @type {string} */ label, /** @type {string} */ id) => t("images.noTarget", { label, id }),
  noGraphic: (/** @type {string} */ label, /** @type {string} */ id) => t("images.noGraphic", { label, id }),
  unreadable: (/** @type {string} */ label) => t("images.unreadable", { label }),
  scheme: (/** @type {string} */ label, /** @type {string} */ scheme) => t("images.scheme", { label, scheme }),
  folder: (/** @type {string} */ label, /** @type {string} */ address) => t("images.folder", { label, address }),
  missing: (/** @type {string} */ label, /** @type {string} */ address, /** @type {string} */ folder) => t("images.missing", { label, address, folder }),
  caseOnly: (/** @type {string} */ path) => ` ${t("images.caseOnly", { path })}`,
  ambiguous: (/** @type {string} */ label, /** @type {string} */ address, /** @type {string[]} */ paths) =>
    t(paths.length > 3 ? "images.ambiguousMore" : "images.ambiguous", { label, address, paths: paths.slice(0, 3).join(", ") }),
  failed: (/** @type {string} */ label, /** @type {string} */ address) => t("images.failed", { label, address }),
  unreadableFile: (/** @type {string} */ label, /** @type {string} */ path) => t("images.unreadableFile", { label, path }),
  without: (/** @type {number} */ n, /** @type {number} */ count) => t("images.without", { n, count }),
  outside: (/** @type {string} */ label, /** @type {string} */ address) => t("images.outside", { label, address }),
};

/** Whether a relative path climbs with „..“ above the folder it is read from. @param {string} path */
export function leavesFolder(path) {
  if (/^([A-Za-z][A-Za-z0-9+.-]*:|[\\/])/.test(path)) return false;
  let depth = 0;
  for (const part of path.replace(/[?#].*$/s, "").split(/[\\/]/)) {
    if (part === "..") depth--;
    else if (part && part !== ".") depth++;
    if (depth < 0) return true;
  }
  return false;
}

/** The local name of an unprefixed element name, "" for a prefixed one. @param {string} name */
const local = (name) => (name.includes(":") ? "" : name);

/** The decoded value of an attribute of the tag at `at`, trimmed, or "". @param {string} text @param {number} at @param {string} name */
function valueAt(text, at, name) {
  const { attribute } = readAttribute(text, at, name);
  return attribute ? decodeValue(text.slice(attribute.valueFrom, attribute.valueTo)).trim() : "";
}

/**
 * The pages of a document as its own facsimile names them, one per page
 * break counted as tei.js pageAtOffset counts them, so the caret and the
 * page buttons agree on the index. Without any page break tied to an image,
 * the surfaces in the order of the document are the pages. Null where the
 * document names no image at all.
 * @param {string} text
 * @returns {TeiPage[] | null}
 */
export function teiPages(text) {
  const { tokens } = scan(text);
  /** @type {{ id: string, start: string, url: string, n: string }[]} */
  const surfaces = [];
  /** @type {Map<string, { url: string, surface: SurfaceRef | null }>} graphic xml:id to its url and surface */
  const graphics = new Map();
  /** @type {string[]} */
  const open = [];
  /** @type {{ id: string, start: string, url: string, n: string } | null} */
  let surface = null;
  let surfaceDepth = -1;
  for (const t of tokens) {
    if (t.kind === "end") {
      open.pop();
      if (open.length === surfaceDepth) surface = null;
      continue;
    }
    if (t.kind !== "start" && t.kind !== "empty") continue;
    const name = local(t.name);
    if (open.includes("facsimile")) {
      if (name === "surface" && !surface) {
        surface = { id: valueAt(text, t.from, "xml:id"), start: valueAt(text, t.from, "start"), url: "", n: valueAt(text, t.from, "n") };
        surfaces.push(surface);
        surfaceDepth = open.length;
      } else if (name === "graphic") {
        const url = valueAt(text, t.from, "url");
        const id = valueAt(text, t.from, "xml:id");
        if (id && url) graphics.set(id, { url, surface: surface ? { id: surface.id, n: surface.n } : null });
        if (surface && !surface.url) surface.url = url;
      }
    }
    if (t.kind === "start") open.push(name);
    else if (surface && open.length === surfaceDepth && name === "surface") surface = null;
  }
  const byId = new Map(surfaces.filter((s) => s.id).map((s) => [s.id, s]));
  /** @type {TeiPage[]} */
  const pages = [];
  const ref = (/** @type {{ id: string, n: string }} */ s) => ({ id: s.id, n: s.n });
  let tied = 0;
  for (const m of text.matchAll(/<pb[\s/>]/g)) {
    const at = m.index ?? 0;
    const label = String(pages.length + 1);
    if (!readTag(text, at).tag) {
      pages.push({ label, address: "", problem: TEXT.unreadable(label), surface: null });
      continue;
    }
    const n = valueAt(text, at, "n") || label;
    const facs = valueAt(text, at, "facs").split(/[\t\n\r ]+/)[0] ?? "";
    const id = valueAt(text, at, "xml:id");
    if (facs.startsWith("#")) {
      tied++;
      const target = facs.slice(1);
      const s = byId.get(target);
      const g = graphics.get(target);
      if (s) pages.push({ label: n, address: s.url, problem: s.url ? "" : TEXT.noGraphic(n, target), surface: ref(s) });
      else if (g) pages.push({ label: n, address: g.url, problem: "", surface: g.surface });
      else pages.push({ label: n, address: "", problem: TEXT.noTarget(n, target), surface: null });
    } else if (facs) {
      tied++;
      pages.push({ label: n, address: facs, problem: "", surface: null });
    } else {
      const s = id ? surfaces.find((x) => x.start === `#${id}`) : undefined;
      if (s) tied++;
      pages.push(s ? { label: n, address: s.url, problem: s.url ? "" : TEXT.noGraphic(n, s.id), surface: ref(s) } : { label: n, address: "", problem: TEXT.none(n), surface: null });
    }
  }
  if (tied) return pages;
  if (!surfaces.length) return null;
  return surfaces.map((s, i) => {
    const label = s.n || String(i + 1);
    return { label, address: s.url, problem: s.url ? "" : TEXT.noGraphic(label, s.id || label), surface: ref(s) };
  });
}

/**
 * The file of a folder whose path ends with the longest part of `address`,
 * compared part by part and in exact letter case. The address is read as a
 * path: an address of the scheme file, a drive letter, a query, a fragment
 * and the parts ".", ".." and "" are dropped.
 * `anyCase` compares without letter case, only to say that an image missing
 * by its exact name differs from a file of the folder in letter case alone.
 * @param {string} address @param {FolderFile[]} files
 * @returns {{ file: FolderFile } | { candidates: FolderFile[] }} no candidate where nothing matches, several where the match is ambiguous
 */
export function matchInFolder(address, files, anyCase = false) {
  const fold = (/** @type {string} */ s) => (anyCase ? s.toLowerCase() : s);
  const parts = pathParts(address).map(fold);
  if (!parts.length) return { candidates: [] };
  let best = 0;
  /** @type {FolderFile[]} */
  let found = [];
  for (const f of files) {
    const own = f.path.split("/").map(fold);
    let k = 0;
    while (k < parts.length && k < own.length && parts[parts.length - 1 - k] === own[own.length - 1 - k]) k++;
    if (!k || k < best) continue;
    if (k > best) found = [];
    best = k;
    found.push(f);
  }
  return found.length === 1 ? { file: found[0] } : { candidates: found };
}

/** The parts of a path in an address. @param {string} address */
function pathParts(address) {
  const path = address.replace(/^file:\/*/i, "").replace(/[?#].*$/s, "");
  return path
    .split(/[\\/]/)
    .map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    })
    .filter((p, i) => p && p !== "." && p !== ".." && !(i === 0 && /^[A-Za-z]:$/.test(p)));
}

/**
 * Where the image of an address comes from: an http or https address as
 * written or resolved against the address of the document, a path for the
 * opened folder where the document has no address, or the refusal of its
 * scheme. The scheme is checked on what the browser would load, so a
 * relative address cannot reach another scheme.
 * @param {string} address @param {string | null} base the absolute address of the document
 * @returns {{ url: string } | { path: string } | { scheme: string }}
 */
export function placeOf(address, base) {
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(address)?.[1].toLowerCase();
  // A drive letter is a path of the computer, not a scheme.
  if (scheme && !(scheme.length === 1 && /^[A-Za-z]:[\\/]/.test(address))) {
    if (scheme === "http" || scheme === "https") return { url: new URL(address).href };
    if (scheme === "file" && !base) return { path: address };
    return { scheme };
  }
  if (!base) return { path: address };
  const url = new URL(address, base);
  return url.protocol === "http:" || url.protocol === "https:" ? { url: url.href } : { scheme: url.protocol.slice(0, -1) };
}

/** The last part of an address, as the viewer names its image. @param {string} address */
const fileName = (address) => pathParts(address).at(-1) ?? address;

/**
 * The pages of a document for the viewer, each with its image or the
 * sentence that says why it has none, and the object addresses made for
 * files of the folder, which the caller revokes. An image the image service
 * of the edition shows is loaded from there, unless the image of a file of
 * the computer lies in the opened folder.
 * @param {TeiPage[]} pages @param {string | null} base @param {{ name: string, files: FolderFile[] } | null} folder
 * @param {ImageService} [imageService]
 * @returns {{ pages: Page[], made: string[], needsFolder: boolean, folderHelps: boolean }}
 *   `folderHelps` where an image the service shows could come from a folder as well
 */
export function viewerPages(pages, base, folder, imageService = () => null) {
  /** @type {string[]} */
  const made = [];
  let needsFolder = false;
  let folderHelps = false;
  const out = pages.map(({ label, address, problem, surface }) => {
    const page = { label, tileSource: /** @type {string | object | null} */ (null), problem, name: address ? fileName(address) : "", address };
    if (problem) return page;
    const place = placeOf(address, base);
    const answer = imageService(address, surface ?? null);
    const service = typeof answer === "string" ? answer : "";
    const inFolder = "path" in place && folder ? matchInFolder(place.path, folder.files) : null;
    if (service && !(inFolder && "file" in inFolder)) {
      // A folder could show this image instead, without a network connection.
      if ("path" in place) folderHelps = true;
      // The address comes from code of the edition but is built from text of the document.
      const served = placeOf(service, base);
      // The page names the address it asks, so that an image that does not load is named by it.
      if ("url" in served) return { ...page, tileSource: served.url, address: served.url };
      if ("scheme" in served) return { ...page, problem: TEXT.scheme(label, served.scheme) };
      needsFolder = true;
      return { ...page, problem: TEXT.folder(label, address) };
    }
    if ("scheme" in place) return { ...page, problem: TEXT.scheme(label, place.scheme) };
    if ("url" in place) return { ...page, tileSource: { type: "image", url: place.url } };
    if (!folder) {
      needsFolder = true;
      return { ...page, problem: TEXT.folder(label, address) };
    }
    const match = /** @type {ReturnType<typeof matchInFolder>} */ (inFolder);
    if (!("file" in match)) {
      if (match.candidates.length) return { ...page, problem: TEXT.ambiguous(label, address, match.candidates.map((c) => c.path).sort()) };
      // Letter case counts as it does on the web server of an edition, though a disk of Windows or macOS ignores it.
      const near = matchInFolder(place.path, folder.files, true);
      return { ...page, problem: TEXT.missing(label, address, folder.name) + ("file" in near ? TEXT.caseOnly(near.file.path) : "") };
    }
    const url = URL.createObjectURL(match.file.file);
    made.push(url);
    return { ...page, tileSource: { type: "image", url }, local: match.file.path, note: leavesFolder(place.path) ? TEXT.outside(label, address) : "" };
  });
  return { pages: out, made, needsFolder, folderHelps };
}

/**
 * The page images of the open document from its own facsimile, for the
 * facsimile controller (js/facsimile.js): it loads them into the viewer, keeps the folder the
 * person opened across documents, revokes every object address it made
 * when it builds anew or is cleared, and says on each page why it has no
 * image.
 * @param {{
 *   viewer: ReturnType<typeof import("./viewer.js").createViewer>,
 *   element: HTMLElement, status: (state: "" | "error", message: string) => void,
 *   folderButton: HTMLButtonElement, folderInput: HTMLInputElement,
 *   onLoaded: (labels: string[]) => void, imageService?: ImageService,
 * }} options `element` is the viewer, whose name says the page and its image,
 *   `onLoaded` gets the page labels once pages stand in the viewer
 */
export function createTeiFacsimile({ viewer, element, status, folderButton, folderInput, onLoaded, imageService }) {
  /** @type {{ name: string, files: FolderFile[] } | null} */
  let folder = null;
  /** @type {string[]} */
  let made = [];
  /** @type {Page[]} */
  let pages = [];
  /** The surface of each page, for its zones. @type {(SurfaceRef | null)[]} */
  let surfaces = [];
  /** The document the pages are built for, null while another source or none shows. @type {{ base: string | null, key: string } | null} */
  let shown = null;
  /** The text the pages were last built from, for a folder chosen afterwards. */
  let lastText = "";

  const revoke = () => {
    for (const url of made) URL.revokeObjectURL(url);
    made = [];
  };

  /** Builds the pages of `text`, keeping the page in view or showing the one at `at` first; false where the document names no image. @param {string} text @param {string | null} base @param {number} [at] */
  function build(text, base, at = 0) {
    const found = teiPages(text);
    if (!found) return false;
    surfaces = found.map((p) => p.surface);
    const key = JSON.stringify([found, base, folder?.files.length ?? -1]);
    if (shown?.key === key) return true;
    const index = viewer.index >= 0 ? viewer.index : at;
    revoke();
    const built = viewerPages(found, base, folder, imageService);
    made = built.made;
    pages = built.pages;
    shown = { base, key };
    folderButton.hidden = base !== null || !(built.needsFolder || built.folderHelps || folder);
    onLoaded(pages.map((p) => p.label));
    viewer.load(pages, index);
    return true;
  }

  folderButton.addEventListener("click", () => folderInput.click());
  folderInput.addEventListener("change", () => {
    const list = [...(folderInput.files ?? [])];
    folderInput.value = "";
    if (!list.length) return;
    // The browser names each file by its path below the parent of the chosen folder.
    const files = list.map((file) => ({ file, path: (/** @type {any} */ (file).webkitRelativePath || file.name).replace(/\\/g, "/") }));
    folder = { name: files[0].path.split("/")[0], files };
    if (shown) {
      const base = shown.base;
      shown = null;
      build(lastText, base);
    }
  });

  return {
    /** Shows the pages the document names, the one at `at` first; false where it names none. @param {string} text @param {string | null} base @param {number} [at] */
    show(text, base, at) {
      lastText = text;
      shown = null;
      return build(text, base, at);
    },
    /** Builds the pages again after an edit, where this source shows and its pages changed. @param {string} text */
    refresh(text) {
      if (!shown) return;
      lastText = text;
      if (!build(text, shown.base)) this.clear();
    },
    /** Ends this source and revokes its object addresses; the folder stays for the next document. */
    clear() {
      revoke();
      pages = [];
      surfaces = [];
      shown = null;
      folderButton.hidden = true;
      element.setAttribute("aria-label", t("view.facsimile"));
    },
    get active() {
      return shown !== null;
    },
    /** The text the pages were last built from, with the companions in place. */
    get text() {
      return lastText;
    },
    /** The surface that holds the image of the page at `index`, null where none does or this source does not show. @param {number} index */
    surfaceAt(index) {
      return (shown && pages[index]?.tileSource && surfaces[index]) || null;
    },
    /** The sentence for an image of the current page that did not load, or "" where this source does not show. */
    failed() {
      const page = pages[viewer.index];
      if (!shown || !page) return "";
      return page.local ? TEXT.unreadableFile(page.label, page.local) : TEXT.failed(page.label, page.address);
    },
    /** Says what the page at `index` shows, or why it shows nothing. @param {number} index @param {number} count */
    onPage(index, count) {
      const page = pages[index];
      if (!shown || !page) return;
      element.setAttribute("aria-label", page.tileSource ? t("images.labelImage", { page: TEXT.page(page.label), name: page.name }) : t("images.labelNone", { page: TEXT.page(page.label) }));
      const without = pages.filter((p) => !p.tileSource).length;
      status("", page.problem || page.note || (without ? TEXT.without(without, count) : ""));
    },
  };
}
