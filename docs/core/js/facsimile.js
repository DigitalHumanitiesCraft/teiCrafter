// The facsimile beside the text: the viewer, its page controls, and where its
// images come from. An address entered by hand comes first, then the IIIF
// manifest the edition names for the header of the document, then the images
// the document names in its own facsimile (js/pageimages.js).

import { resolveIiif } from "./iiif.js";
import { openTagAt, QUIET_DELIMITERS, startsTagName } from "./lib/xmlscan.js";
import { createTeiFacsimile } from "./pageimages.js";
import { $, setStatus } from "./ui.js";
import { createViewer } from "./viewer.js";
import { selectionZones, surfaceZones, zoneTargets } from "./zones.js";
import { t } from "./labels.js";

/** How long a facsimile that did not load waits before its one further attempt, in milliseconds. */
const RETRY_WAIT = 1500;
const TEXT = {
  retrying: () => t("facsimile.retrying"),
  failed: (/** @type {string} */ reason) => t("facsimile.failed", { reason }),
  image: () => t("facsimile.imageFailed"),
};

/**
 * @param {{
 *   opened: () => number, manifestFor: (idnos: Record<string, string>) => string, imageService: import("./pageimages.js").ImageService,
 *   source: () => { text: string, base: string | null }, onTurn: (index: number) => void,
 *   zones: (import("./zones.js").ZoneOptions & { placeOnly?: boolean, label?: string, kinds?: import("./zones.js").ZoneKind[] }) | null, prefs: ReturnType<typeof import("./ui.js").preferences>, onPage?: () => void,
 *   selected: () => { text: string, from: number, page?: number, backward?: boolean, ahead?: string }, pageText: (index: number) => { from: number, text: string } | null, select: (pos: number) => void,
 *   pageBreak?: string, regions?: { pickable: Set<number>, under: (ids: string[], spot: { x: number, y: number }, line: boolean) => boolean, changed: () => void } | null,
 * }} options
 *   `opened` counts the opened documents, `manifestFor` gives the manifest
 *   the edition names for the identifiers of a header, `imageService` the
 *   image service it names for a graphic of the facsimile, `source` gives the
 *   text of the open document with its absolute address, null for a file of
 *   the computer, and `onTurn` turns to a page with the buttons above the
 *   image, so that the text goes along. `zones` switches the zones over the
 *   image on, `selected` gives the document up to the end of the selection
 *   with the start of the selection in it and whether its moving end is the
 *   start, and some text after its start, `onPage` hears which page the viewer shows, `prefs` remembers the
 *   zones switched off, `pageText` the
 *   text of a page from its page break with its offset, and `select` puts
 *   the caret at an offset of the document. `regions` lets a click choose
 *   among the further zones (js/viewer.js, ZoneLayer) and hears when the page
 *   shows others
 */
export function createFacsimile({ opened, manifestFor, imageService, source, onTurn, zones, prefs, onPage = () => {}, selected, pageText, select, pageBreak = "pb", regions = null }) {
  const iiifStatus = $("iiif-status");
  const zoneStatus = $("zone-status");
  const iiifInput = /** @type {HTMLInputElement} */ ($("iiif-url"));
  /** @type {string[]} */
  let pageLabels = [];
  /** The document whose facsimile was looked up, so the lookup happens once per document. */
  let facsimileOf = 0;
  /** The manifest the header of the open document named last, "" for none. */
  let named = "";
  /** Whether the document or its companions changed in a way that can affect TEI facsimile pages or zones. */
  let teiDirty = true;
  /** Counts the loads, so that a further attempt of an earlier one is dropped. */
  let loads = 0;
  /** Whether the first image of a loaded facsimile may still be tried once more, and whether it was. */
  let imageRetry = false;
  let retried = false;

  const viewer = createViewer($("viewer"), (index, count) => {
    const position = String(index + 1);
    const label = pageLabels[index] ?? position;
    // A label of the document (pb/@n, a canvas label) that is not the position names both, since "Seite 3 von 2" counts two ways at once.
    const long = label === position ? t("facsimile.pageOf", { label, count }) : t("facsimile.pageAt", { label, position, count });
    // The short form stands in for the sentence in a narrow pane (css/app.css).
    const short = Object.assign(document.createElement("span"), { className: "page-short", textContent: `${position}/${count}` });
    short.setAttribute("aria-hidden", "true");
    $("page-label").replaceChildren(Object.assign(document.createElement("span"), { className: "page-long", textContent: long }), short);
    const focused = document.activeElement;
    $("page-prev").disabled = index === 0;
    $("page-next").disabled = index === count - 1;
    // A button that reached the first or last page hands its focus to the other one rather than to nothing.
    if (focused === $("page-next") && $("page-next").disabled && count > 1) $("page-prev").focus();
    if (focused === $("page-prev") && $("page-prev").disabled && count > 1) $("page-next").focus();
    teiFacsimile.onPage(index, count);
    showZones();
    onPage();
  });
  const teiFacsimile = createTeiFacsimile({
    viewer,
    element: $("viewer"),
    status: (state, message) => setStatus(iiifStatus, state, message),
    folderButton: /** @type {HTMLButtonElement} */ ($("image-folder-open")),
    folderInput: /** @type {HTMLInputElement} */ ($("image-folder")),
    imageService,
    onLoaded: (labels) => {
      pageLabels = labels;
      loads++;
      imageRetry = true;
      $("view-tools").hidden = false;
      toggleSource(false);
    },
  });
  /** The zones read last, for one surface of one text, so that a caret move reads nothing again. */
  let read = { text: "", id: "", zones: /** @type {import("./zones.js").SurfaceZones | null} */ (null) };
  /** The zones of the page shown, null where none are drawn. @type {import("./zones.js").SurfaceZones | null} */
  let shownZones = null;
  const kinds = zones?.kinds ?? [];
  /** The zones last brought into view, so that the image moves with the caret to another line and not within one. */
  let revealed = "";
  const zoneSwitch = zones ? createZoneSwitch(zones.label ?? t("zones.lines"), kinds, prefs, !!zones.placeOnly, viewer.showZones) : null;

  /** Draws the zones of the page shown and tells who chooses among its regions. */
  function showZones() {
    drawZones();
    regions?.changed();
  }

  /** Draws the zones of the surface of the page shown, where the edition asks for them and the document names that surface. */
  function drawZones() {
    if (!zones) return;
    const index = viewer.index;
    const surface = teiFacsimile.surfaceAt(index);
    const text = teiFacsimile.text;
    if (surface?.id && (read.text !== text || read.id !== surface.id)) read = { text, id: surface.id, zones: surfaceZones(text, surface.id, zones.type ?? null, kinds) };
    shownZones = surface?.id ? read.zones : null;
    zoneStatus.hidden = true;
    zoneSwitch?.offer(!!shownZones && (shownZones.zones.size > 0 || shownZones.regions.length > 0));
    if (!shownZones) {
      viewer.zones(null);
      return;
    }
    viewer.zones({
      ...shownZones,
      choose: (id) => chooseZone(index, id),
      kinds,
      regionsUnder: regions?.under,
      pickable: regions?.pickable,
      mismatch: () => {
        zoneSwitch?.offer(false);
        setStatus(iiifStatus, "", t("zones.mismatch"));
      },
    });
    markCaret();
  }

  /** Marks the zones of the lines the selection covers, where its start is on the page shown. */
  function markCaret() {
    const page = shownZones;
    if (!zones || !page) return;
    const { text, from, page: index, backward, ahead } = selected();
    let start = 0;
    let active = index;
    if (active === undefined) {
      // Some callers supply the whole document prefix.
      let count = 0;
      for (const m of text.matchAll(/<pb[\s/>]/g)) {
        if (m.index > from) break;
        start = m.index;
        count++;
      }
      active = Math.max(0, count - 1);
    }
    if (active !== viewer.index) {
      zoneStatus.hidden = true;
      viewer.markZones(new Set());
      revealed = "";
      return;
    }
    const marked = selectionZones(text.slice(start), from - start, zones, (id) => page.zones.has(id), (missing) => {
      zoneStatus.hidden = !missing;
    }, ahead);
    viewer.markZones(marked);
    const key = [viewer.index, ...marked].join(" ");
    if (key === revealed) return;
    revealed = key;
    // The line at the moving end of the selection comes first, since it is the one the person looks at.
    viewer.reveal(backward ? [...marked] : [...marked].reverse());
  }

  /** Puts the caret on the line of the page that names a zone chosen in the image. @param {number} index @param {string} id */
  function chooseZone(index, id) {
    if (!zones || index !== viewer.index) return;
    const page = pageText(index);
    const targets = page ? zoneTargets(page.text, id, zones) : [];
    // A zone that several lines name is no line, so the person chooses the place in the text.
    if (!page || !targets.length) setStatus(iiifStatus, "", t("zones.noLine", { id }));
    else if (targets.length > 1) setStatus(iiifStatus, "", t("zones.severalLines", { id, count: targets.length }));
    else select(page.from + targets[0]);
  }

  viewer.onError(() => {
    // The first image of a facsimile that does not open is tried once more after a short wait, as a server may answer late.
    if (imageRetry) {
      imageRetry = false;
      retried = true;
      const load = loads;
      setStatus(iiifStatus, "", TEXT.retrying());
      setTimeout(() => load === loads && viewer.reopen(), RETRY_WAIT);
      return;
    }
    // An image the document names that does not load is said for its page; the text stays usable.
    if (teiFacsimile.active) {
      retried = false;
      setStatus(iiifStatus, "", teiFacsimile.failed() || TEXT.image());
      return;
    }
    setStatus(iiifStatus, "error", retried ? TEXT.failed(TEXT.image()) : TEXT.image());
    retried = false;
    toggleSource(true);
  });
  viewer.onOpen(() => {
    imageRetry = false;
    if (retried) {
      setStatus(iiifStatus, "", "");
      // What the document says about its page stands again.
      teiFacsimile.onPage(viewer.index, pageLabels.length);
    }
    retried = false;
  });

  /**
   * Loads the facsimile the header facts of the open document name, once per
   * document and only while nobody has entered a manifest by hand: with the
   * first answer of the check that has the facts, also when the opening check
   * ended without them. After that the images the document names are built
   * again where an edit changed them, a facsimile added to the document shows,
   * and a corrected identifier loads its own manifest in place of the one the
   * earlier identifier named.
   * @param {import("./checks.js").HeaderFacts} facts
   */
  function showFacsimile(facts) {
    const manifest = manifestFor(facts.idnos) ?? "";
    if (facsimileOf === opened() || iiifInput.value) {
      // The field still holds what the document named, so nobody chose another image.
      const own = facsimileOf === opened() && iiifInput.value.trim() === named;
      if (own && manifest && manifest !== named) {
        named = iiifInput.value = manifest;
        clearFacsimile();
        loadImages(manifest);
        return;
      }
      if (!teiDirty) return;
      teiDirty = false;
      if (own && !named && !teiFacsimile.active) {
        const { text, base } = source();
        if (teiFacsimile.show(text, base, selected().page)) showZones();
      } else if (teiFacsimile.active) {
        teiFacsimile.refresh(source().text);
        // An edit may have changed the zones of the page shown.
        showZones();
      }
      return;
    }
    facsimileOf = opened();
    teiDirty = false;
    setStatus(iiifStatus, "", "");
    named = manifest;
    if (manifest) {
      iiifInput.value = manifest;
      loadImages(manifest);
    } else {
      const { text, base } = source();
      if (!teiFacsimile.show(text, base, selected().page)) toggleSource(true);
    }
  }

  /** Marks the TEI facsimile dirty so the next check refreshes it. */
  function markDirty() {
    teiDirty = true;
  }

  /**
   * Marks the TEI facsimile dirty only when an edit touches markup that can
   * affect `<facsimile>`, `<surface>`, `<graphic>`, `<zone>`, `<${pageBreak}>`
   * or XInclude references, so prose keystrokes skip full-document refresh.
   * @param {any} changes @param {any} beforeDoc @param {any} doc
   */
  function noteChange(changes, beforeDoc, doc) {
    if (teiDirty || !changes || beforeDoc === doc) return;
    const pbOpen = pageBreak ? `<${pageBreak}` : "";
    const pbClose = pageBreak ? `</${pageBreak}` : "";
    const margin = Math.max(pbClose.length, 12);
    const touches = (/** @type {string} */ s) =>
      s.includes("facsimile") ||
      s.includes("surface") ||
      s.includes("graphic") ||
      s.includes("zone") ||
      s.includes("include") ||
      s.includes("<pb") ||
      s.includes("</pb") ||
      (pbOpen && (s.includes(pbOpen) || s.includes(pbClose))) ||
      QUIET_DELIMITERS.test(s);
    const insideRelevantTag = (/** @type {any} */ d, /** @type {number} */ pos) => {
      const head = openTagAt(d, pos, 4096);
      if (!head) return false;
      return (
        startsTagName(head, "facsimile") ||
        startsTagName(head, "surface") ||
        startsTagName(head, "graphic") ||
        startsTagName(head, "zone") ||
        startsTagName(head, "pb") ||
        (!!pageBreak && pageBreak !== "pb" && startsTagName(head, pageBreak)) ||
        head.includes("include")
      );
    };
    changes.iterChangedRanges((/** @type {number} */ fromA, /** @type {number} */ toA, /** @type {number} */ fromB, /** @type {number} */ toB) => {
      if (teiDirty) return;
      if (toA - fromA > 4096 || toB - fromB > 4096) {
        teiDirty = true;
        return;
      }
      const before = beforeDoc.sliceString(Math.max(0, fromA - margin), Math.min(beforeDoc.length, toA + margin));
      const after = doc.sliceString(Math.max(0, fromB - margin), Math.min(doc.length, toB + margin));
      if (touches(before) || touches(after) || insideRelevantTag(beforeDoc, fromA) || insideRelevantTag(doc, fromB)) {
        teiDirty = true;
      }
    });
  }

  function clearFacsimile() {
    shownZones = null;
    revealed = "";
    zoneSwitch?.offer(false);
    zoneStatus.hidden = true;
    imageRetry = retried = false;
    teiFacsimile.clear();
    pageLabels = [];
    viewer.clear();
    $("view-tools").hidden = true;
    $("page-label").replaceChildren();
    $("page-prev").disabled = true;
    $("page-next").disabled = true;
  }

  /**
   * Loads a manifest or image address. One that does not load is tried once
   * more after a short wait, unless the person has meanwhile changed the
   * address or loaded another; the field opens at the first failure.
   * @param {string} url @param {boolean} [again] whether this is the further attempt
   */
  async function loadImages(url, again = false) {
    // A result for a document opened meanwhile is dropped.
    const openedAt = opened();
    const load = again ? loads : ++loads;
    // An address of another scheme is never fetched, and a further attempt could not load it either.
    const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(url)?.[1].toLowerCase();
    if (scheme && scheme !== "http" && scheme !== "https") {
      clearFacsimile();
      setStatus(iiifStatus, "error", t("facsimile.scheme", { scheme }));
      toggleSource(true);
      return;
    }
    setStatus(iiifStatus, "", again ? TEXT.retrying() : t("facsimile.loading"));
    try {
      const resolved = await resolveIiif(url);
      if (openedAt !== opened() || load !== loads) return;
      if (!resolved.pages.length) throw new Error(t("facsimile.noImages"));
      teiFacsimile.clear();
      pageLabels = resolved.pages.map((p) => p.label);
      imageRetry = true;
      viewer.load(resolved.pages, selected().page);
      $("view-tools").hidden = false;
      setStatus(iiifStatus, "", "");
      toggleSource(false);
    } catch (err) {
      if (openedAt !== opened() || load !== loads) return;
      clearFacsimile();
      const reason = err instanceof Error ? err.message : String(err);
      if (again) {
        setStatus(iiifStatus, "error", TEXT.failed(reason));
        return;
      }
      setStatus(iiifStatus, "", TEXT.retrying());
      toggleSource(true);
      setTimeout(() => {
        if (load === loads && openedAt === opened() && iiifInput.value.trim() === url) loadImages(url, true);
      }, RETRY_WAIT);
    }
  }

  /**
   * The image source field opens below the facsimile; the icon button in the
   * facsimile toolbar opens and closes it. Its name is an attribute, since
   * text content would replace the icon.
   * @param {boolean} [open]
   */
  function toggleSource(open) {
    const form = $("iiif-form");
    const toggle = $("source-toggle");
    const show = open ?? form.hidden;
    form.hidden = !show;
    toggle.setAttribute("aria-expanded", String(show));
    $("source-label").textContent = show ? t("facsimile.closeAddress") : t("facsimile.other");
    if (show && open === undefined) iiifInput.focus();
  }

  $("source-toggle").addEventListener("click", () => toggleSource());
  iiifInput.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    toggleSource(false);
    $("image-button").focus();
  });
  $("iiif-form").addEventListener("submit", (/** @type {SubmitEvent} */ e) => {
    e.preventDefault();
    loadImages(iiifInput.value.trim());
  });
  // A changed address calls the further attempt off, so its announcement goes.
  iiifInput.addEventListener("input", () => {
    if (iiifStatus.textContent === TEXT.retrying()) setStatus(iiifStatus, "", "");
  });
  $("page-prev").addEventListener("click", () => onTurn(viewer.index - 1));
  $("page-next").addEventListener("click", () => onTurn(viewer.index + 1));
  $("img-in").addEventListener("click", () => viewer.zoom(1.4));
  $("img-out").addEventListener("click", () => viewer.zoom(1 / 1.4));
  $("img-fit").addEventListener("click", () => viewer.fit());
  $("rotate").addEventListener("click", () => viewer.rotate(90));

  return {
    viewer,
    /** Goes to a page in image and text. */
    turn: onTurn,
    /** The labels of the pages in the viewer. */
    labels: () => pageLabels,
    showFacsimile,
    noteChange,
    markDirty,
    /** The regions of the page shown that lie outside the lines, none where its zones are not drawn. */
    regions: () => shownZones?.regions ?? [],
    /** The index of the page whose image the surface of this xml:id holds, -1 for none. @param {string} id */
    pageOfSurface: (id) => (id ? pageLabels.findIndex((_, i) => teiFacsimile.surfaceAt(i)?.id === id) : -1),
    /** The document with its facsimile in place, as the pages were read from it. */
    text: () => teiFacsimile.text,
    /** Marks the zones of the line the caret moved to. */
    caretMoved: markCaret,
    /**
     * Opens the field for a manifest where the opened document gave no facts
     * to look one up by and nobody entered one, and says when the facsimile
     * will come, which helps while the transcription is repaired.
     */
    noFacts() {
      if (iiifInput.value) return;
      toggleSource(true);
      setStatus(iiifStatus, "", t("facsimile.afterCheck"));
    },
    /**
     * Takes the facsimile of the previous document away, which must not stand
     * beside a new one, also while the new one loads or when it fails.
     */
    clear() {
      teiDirty = true;
      clearFacsimile();
      iiifInput.value = named = "";
    },
  };
}

/**
 * The button that switches the zones over the image, and where the edition
 * names further kinds, a box and the outline of each below it.
 * A second button leaves only the zones of the place in the text, and the
 * others appear under the pointer. The choice is remembered in the browser.
 * @param {string} lines the name of the line zones @param {import("./zones.js").ZoneKind[]} kinds
 * @param {ReturnType<typeof import("./ui.js").preferences>} prefs
 * @param {boolean} placeOnly whether that is so before anybody chose
 * @param {(on: boolean, hidden: Set<number>, place: boolean) => void} show
 */
function createZoneSwitch(lines, kinds, prefs, placeOnly, show) {
  const toggle = $("zones-toggle");
  const place = $("zones-place");
  const menu = $("zones-panel");
  let on = prefs.get("zones") !== "off";
  let only = (prefs.get("zones-place") ?? (placeOnly ? "on" : "off")) === "on";
  // A kind is remembered by what it selects, so that a new label or order keeps the choice.
  const nameOf = (/** @type {number} */ i) => (i < 0 ? "lines" : [kinds[i].type, ...(kinds[i].subtype ?? [])].join(" "));
  const off = new Set((prefs.get("zones-off") ?? "").split("\n"));
  const entries = [{ index: -1, label: lines, style: "solid" }, ...kinds.map(({ label, style }, index) => ({ index, label, style }))];

  function apply() {
    toggle.setAttribute("aria-pressed", String(on));
    place.setAttribute("aria-pressed", String(only));
    show(on, new Set(entries.map((e) => e.index).filter((i) => kinds.length && off.has(nameOf(i)))), only);
  }
  function setOn(/** @type {boolean} */ next) {
    on = next;
    prefs.set("zones", on ? "on" : "off");
  }
  toggle.addEventListener("click", () => {
    setOn(!on);
    apply();
  });
  place.addEventListener("click", () => {
    only = !only;
    prefs.set("zones-place", only ? "on" : "off");
    // The choice says how the zones show, so they are meant to be seen.
    setOn(true);
    apply();
  });
  menu.replaceChildren(
    ...entries.map(({ index, label, style }) => {
      const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: !off.has(nameOf(index)) });
      box.addEventListener("change", () => {
        if (box.checked) off.delete(nameOf(index));
        else off.add(nameOf(index));
        prefs.set("zones-off", [...off].filter(Boolean).join("\n"));
        // A kind chosen while the zones are off is meant to be seen.
        if (box.checked) setOn(true);
        apply();
      });
      const sample = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      sample.setAttribute("class", "zone-sample");
      sample.setAttribute("aria-hidden", "true");
      sample.dataset.style = style;
      const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
      line.setAttribute("d", "M4 8h32");
      sample.append(line);
      const row = document.createElement("label");
      row.append(box, sample, label);
      return row;
    }),
  );
  apply();

  return {
    /** Shows the controls where the page has zones. @param {boolean} has */
    offer(has) {
      toggle.hidden = !has;
      place.hidden = !has;
      menu.hidden = !has || !kinds.length;
    },
  };
}
