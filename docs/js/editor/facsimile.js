/**
 * teiCrafter Editor -- OpenSeadragon facsimile viewer with zone overlays.
 *
 * Pure UI module. It depends on the vendored global OpenSeadragon and imports
 * no engine or state modules; its only project
 * import is the shared DOM helpers (dom.js). It replaces the synthetic SVG
 * placeholder in editor-app.js with a real pan/zoom image viewer whose <zone>
 * rectangles are overlaid on the page image and linked back to the reading text.
 *
 * Proven technique (mirrored from the sibling ZBZ viewer, not copied): init OSD
 * with a plain-image tileSource { type:'image', url }, then after the 'open'
 * event place one absolutely positioned overlay <div> per zone via
 * viewer.viewport.imageToViewportRectangle(x, y, w, h) + viewer.addOverlay(...).
 *
 * Coordinate model: zone coords are in image pixels and a surface's lrx/lry equal
 * the page image size, so a zone maps to imageToViewportRectangle(z.ulx, z.uly,
 * z.lrx - z.ulx, z.lry - z.uly) directly, with no percentage scaling. When a
 * project resolves images through a IIIF Presentation manifest the served image
 * may differ in pixel size from the canvas the zones were authored against;
 * opts.coordScale (default 1) multiplies every zone rect to bridge that gap. The
 * template and plain-image paths declare no canvas size, so their coordScale is 1
 * and their behavior is unchanged.
 *
 * Contract:
 *   export function plainImageTileSource(url) -> { type:'image', url }
 *   export function createFacsimile(hostEl, opts) -> controller with
 *     showPage({ imageUrl, surface, onZoneEnter, onZoneLeave, onZoneClick })
 *     highlightZone(zoneIdOrIndex)
 *     clearHighlight()
 *     destroy()
 *
 * If window.OpenSeadragon is undefined, this degrades to a no-op empty state and
 * logs a console.warn; it never throws.
 */

import { el, clear } from "./dom.js";

const OSD_PREFIX = "vendor/openseadragon/images/";

/** Plain-image tileSource for a single full-resolution page image (no tiling). */
export function plainImageTileSource(url) {
  return { type: "image", url };
}

/**
 * Create a facsimile controller bound to hostEl.
 *
 * opts.tileSourceFor(imageUrl) is an optional hook so a IIIF info.json or
 * manifest-backed source can be injected later; it defaults to
 * plainImageTileSource so the editor works against plain page images today.
 *
 * opts.coordScale (default 1) multiplies zone rectangles before they are placed,
 * for the case where the served image differs in pixel size from the canvas the
 * zones were authored against (a IIIF Presentation manifest). 1 is a no-op.
 */
export function createFacsimile(hostEl, opts = {}) {
  const tileSourceFor = typeof opts.tileSourceFor === "function" ? opts.tileSourceFor : plainImageTileSource;
  const coordScale = Number.isFinite(opts.coordScale) && opts.coordScale > 0 ? opts.coordScale : 1;
  const hasOSD = typeof window !== "undefined" && /** @type {any} */ (window).OpenSeadragon;

  // Per-controller state. The OSD instance is reused across pages when possible
  // (viewer.open(newTileSource)); overlays are torn down and rebuilt each page.
  let viewer = null;       // OpenSeadragon instance, or null
  let osdHost = null;      // the element OSD draws into (kept stable across pages)
  let openHandler = null;  // current 'open' handler, removed before each page swap
  let overlays = [];       // [{ id, index, element }] for the current page
  let warned = false;
  let zonesShown = false;  // layout zones are hidden by default; hover or the toggle reveals them
  let toggleBtn = null;    // the panel's "Zones" show/hide control

  if (!hasOSD) {
    console.warn("facsimile.js: window.OpenSeadragon is undefined; facsimile viewer degraded to empty state.");
    warned = true;
  }

  // ---- empty / loading / error states (no OSD or no data) ------------------

  function showEmpty(message) {
    // Clearing the host also detaches the viewer. Never reuse that canvas.
    destroy();
    hostEl.appendChild(el("div", { class: "ed-empty", role: "status", text: message }));
  }

  // ---- overlay lifecycle ---------------------------------------------------

  function teardownOverlays() {
    if (viewer) {
      for (const o of overlays) {
        try { viewer.removeOverlay(o.element); } catch (e) { /* ignore */ }
      }
    }
    overlays = [];
  }

  function detachOpenHandler() {
    if (viewer && openHandler) {
      try { viewer.removeHandler("open", openHandler); } catch (e) { /* ignore */ }
    }
    openHandler = null;
  }

  function addZoneOverlays(surface, handlers) {
    if (!viewer || !surface || !Array.isArray(surface.zones)) return;
    const vp = viewer.viewport;
    surface.zones.forEach((z, index) => {
      // Zone coords are authored against the canvas; coordScale (1 unless a IIIF
      // Presentation manifest reports a differently sized served image) maps them
      // into the loaded image's pixel space before imageToViewportRectangle.
      const x = (z.ulx ?? 0) * coordScale;
      const y = (z.uly ?? 0) * coordScale;
      const w = ((z.lrx ?? (z.ulx ?? 0)) - (z.ulx ?? 0)) * coordScale;
      const h = ((z.lry ?? (z.uly ?? 0)) - (z.uly ?? 0)) * coordScale;
      if (!(w > 0) || !(h > 0)) return; // skip degenerate zones, do not crash
      const element = el("div", {
        class: "ed-osd-zone",
        dataset: { zoneid: z.id || "", zone: String(index) },
      });
      const zid = z.id;
      element.addEventListener("mouseenter", () => handlers.onZoneEnter && handlers.onZoneEnter(zid, index));
      element.addEventListener("mouseleave", () => handlers.onZoneLeave && handlers.onZoneLeave(zid, index));
      element.addEventListener("click", () => handlers.onZoneClick && handlers.onZoneClick(zid, index));
      const location = vp.imageToViewportRectangle(x, y, w, h);
      viewer.addOverlay({ element, location });
      overlays.push({ id: z.id || null, index, element });
    });
  }

  // ---- OSD instance --------------------------------------------------------

  function ensureViewer() {
    if (viewer) return viewer;
    clear(hostEl);
    // Neutral inner class (not ed-osd): the host #ed-osd already carries the
    // ed-osd frame; the inner element only needs to fill it.
    osdHost = el("div", { class: "ed-osd-canvas" });
    // OSD needs a sized element; the host pane controls layout, the inner
    // element just fills it. Inline size keeps the module CSS-free.
    osdHost.style.width = "100%";
    osdHost.style.height = "100%";
    hostEl.appendChild(osdHost);
    viewer = /** @type {any} */ (window).OpenSeadragon({
      element: osdHost,
      prefixUrl: OSD_PREFIX,
      showNavigator: false,
      showRotationControl: true,
      showFullPageControl: false,
      showHomeControl: true,
      showZoomControl: true,
      gestureSettingsMouse: { clickToZoom: false, scrollToZoom: true },
      minZoomLevel: 0.5,
      maxZoomPixelRatio: 6,
      visibilityRatio: 0.8,
      constrainDuringPan: true,
      animationTime: 0.5,
    });
    viewer.addHandler("open-failed", (event) => {
      if (event.eventSource === viewer) showEmpty("Facsimile image unavailable for this page.");
    });
    return viewer;
  }

  // ---- public: show a page -------------------------------------------------

  /** @param {{ imageUrl?: string|null, surface?: any, onZoneEnter?: Function, onZoneLeave?: Function, onZoneClick?: Function, focusZoneId?: string|null }} [page] */
  function showPage({ imageUrl, surface, onZoneEnter, onZoneLeave, onZoneClick, focusZoneId = null } = {}) {
    if (!hasOSD) {
      if (!warned) {
        console.warn("facsimile.js: window.OpenSeadragon is undefined; cannot show page.");
        warned = true;
      }
      showEmpty("Facsimile viewer unavailable (OpenSeadragon not loaded).");
      return;
    }
    if (!imageUrl || !surface) {
      showEmpty("No facsimile image for this folio.");
      return;
    }

    // A late failure from a pending image must not clear the next page.
    if (viewer && !viewer.isOpen()) destroy();
    ensureViewer();
    teardownOverlays();
    detachOpenHandler();

    const handlers = { onZoneEnter, onZoneLeave, onZoneClick };
    openHandler = () => {
      ensureZonesToggle();
      toggleBtn.hidden = !surface.zones?.length;
      addZoneOverlays(surface, handlers);
      const zone = focusZoneId && surface.zones.find((item) => item.id === focusZoneId);
      if (zone && [zone.ulx, zone.uly, zone.lrx, zone.lry].every(Number.isFinite)) {
        const box = viewer.viewport.imageToViewportRectangle(zone.ulx * coordScale, zone.uly * coordScale,
          (zone.lrx - zone.ulx) * coordScale, (zone.lry - zone.uly) * coordScale);
        if (box.width > 0 && box.height > 0) viewer.viewport.fitBounds(box, true);
        highlightZone(focusZoneId);
      }
    };
    viewer.addHandler("open", openHandler);

    // open() swaps the tile source on the existing instance; the 'open' handler
    // then places the overlays once the image dimensions are known.
    try {
      viewer.open(tileSourceFor(imageUrl));
    } catch (e) {
      showEmpty("Facsimile could not be opened.");
    }
  }

  // ---- public: highlight a zone by id or numeric index ---------------------

  function findOverlay(zoneIdOrIndex) {
    if (zoneIdOrIndex == null) return null;
    // Match by id first (string), then by numeric index.
    let hit = overlays.find((o) => o.id != null && o.id === zoneIdOrIndex);
    if (hit) return hit;
    const idx = Number(zoneIdOrIndex);
    if (Number.isInteger(idx)) hit = overlays.find((o) => o.index === idx);
    return hit || null;
  }

  function highlightZone(zoneIdOrIndex) {
    clearHighlight();
    const hit = findOverlay(zoneIdOrIndex);
    if (!hit) return;
    hit.element.classList.add("linked");
  }

  function clearHighlight() {
    for (const o of overlays) o.element.classList.remove("linked");
  }

  // ---- zone visibility (layout on/off) -------------------------------------
  // Zones are hidden by default and revealed on hover (the reading text drives
  // highlightZone). The toggle shows or hides them all at once. The control is a
  // panel-corner button, not an OSD overlay, so it stays put while the image pans.

  function applyZonesShown() {
    if (osdHost) osdHost.classList.toggle("ed-zones-shown", zonesShown);
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-pressed", String(zonesShown));
      toggleBtn.classList.toggle("active", zonesShown);
    }
  }

  function setZonesShown(on) {
    zonesShown = !!on;
    applyZonesShown();
  }

  function ensureZonesToggle() {
    if (toggleBtn && toggleBtn.isConnected) { applyZonesShown(); return; }
    toggleBtn = el("button", {
      class: "ed-zones-toggle", type: "button",
      title: "Show the layout zones on the image (otherwise a zone is revealed when you hover its line)",
      "aria-pressed": String(zonesShown),
      text: "Zones",
      onclick: () => setZonesShown(!zonesShown),
    });
    hostEl.appendChild(toggleBtn);
    applyZonesShown();
  }

  // ---- public: destroy -----------------------------------------------------

  function destroy() {
    teardownOverlays();
    detachOpenHandler();
    if (viewer) {
      try { viewer.destroy(); } catch (e) { /* ignore */ }
      viewer = null;
    }
    osdHost = null;
    toggleBtn = null;
    clear(hostEl);
  }

  return { showPage, highlightZone, clearHighlight, setZonesShown, destroy };
}
