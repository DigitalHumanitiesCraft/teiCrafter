// Thin wrapper around the vendored OpenSeadragon, one page at a time. The
// viewer's own button set is off; the application toolbar drives it.
import { t } from "./labels.js";


/**
 * @typedef {{ label: string, tileSource: string | object | null }} Page a page without an image has no tile source
 * @typedef {{ extent: import("./zones.js").Extent | null, zones: Map<string, string>, choose: (id: string) => void, mismatch: () => void }} ZoneLayer
 *   the zones of the page shown, `choose` called with the zone clicked in
 *   the image, `mismatch` where the image has another aspect ratio than the extent
 */

/**
 * @param {HTMLElement} element
 * @param {(index: number, count: number) => void} onPage
 */
export function createViewer(element, onPage) {
  const OSD = /** @type {any} */ (window).OpenSeadragon;
  /** @type {Page[]} */
  let pages = [];
  let current = 0;

  const viewer = OSD({
    element,
    prefixUrl: new URL("../vendor/openseadragon/images/", import.meta.url).href,
    showNavigationControl: false,
    showNavigator: true,
    navigatorPosition: "BOTTOM_RIGHT",
    navigatorSizeRatio: 0.14,
    navigatorAutoFade: true,
    gestureSettingsMouse: { clickToZoom: false },
    crossOriginPolicy: "Anonymous",
  });

  // A page without an image shows nothing: the drawer keeps its last frame
  // after a close, so the viewer is hidden until the next image opens, and an
  // image that fails to open leaves no earlier page standing in its place.
  const blank = () => {
    viewer.close();
    element.dataset.blank = "";
  };
  viewer.addHandler("open", () => delete element.dataset.blank);
  viewer.addHandler("open-failed", blank);

  // The zones lie in an SVG overlay on the bounds of the image, its viewBox
  // the extent of the surface, so they scale and turn with the image.
  /** @type {ZoneLayer | null} */
  let layer = null;
  /** @type {HTMLElement | null} */
  let overlay = null;
  /** @type {Set<string>} */
  let marked = new Set();
  const SVG = "http://www.w3.org/2000/svg";

  function removeZones() {
    if (overlay) viewer.removeOverlay(overlay);
    overlay = null;
  }

  function drawZones() {
    removeZones();
    const image = viewer.world.getItemAt(0);
    if (!layer || !image || !layer.zones.size) return;
    const size = image.getContentSize();
    const extent = layer.extent ?? { x: 0, y: 0, width: size.x, height: size.y };
    // Zones measured on another image than the one shown would stand in the wrong place.
    if (Math.abs(size.x / size.y / (extent.width / extent.height) - 1) > 0.01) {
      layer.mismatch();
      return;
    }
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", `${extent.x} ${extent.y} ${extent.width} ${extent.height}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("class", "zones");
    svg.setAttribute("aria-hidden", "true");
    for (const [id, points] of layer.zones) {
      const zone = document.createElementNS(SVG, "polygon");
      zone.setAttribute("points", points);
      zone.dataset.zone = id;
      if (marked.has(id)) zone.dataset.current = "";
      svg.append(zone);
    }
    overlay = document.createElement("div");
    overlay.className = "zone-layer";
    overlay.append(svg);
    viewer.addOverlay({ element: overlay, location: image.getBounds(), rotationMode: OSD.OverlayRotationMode.EXACT });
  }
  viewer.addHandler("open", drawZones);
  // A click that did not drag the image chooses the zone under the pointer.
  viewer.addHandler("canvas-click", (/** @type {any} */ e) => {
    if (!e.quick || !overlay || !layer) return;
    const { clientX, clientY } = e.originalEvent;
    const zone = document.elementsFromPoint(clientX, clientY).find((el) => el instanceof SVGPolygonElement && overlay?.contains(el));
    if (!(zone instanceof SVGPolygonElement) || zone.dataset.zone === undefined) return;
    e.preventDefaultAction = true;
    layer.choose(zone.dataset.zone);
  });

  // When the pane width changes (split dragged, window resized), fit the page
  // again; height changes alone keep the user's zoom.
  let lastWidth = element.clientWidth;
  let fitTimer = 0;
  new ResizeObserver(() => {
    if (Math.abs(element.clientWidth - lastWidth) < 8) return;
    lastWidth = element.clientWidth;
    clearTimeout(fitTimer);
    fitTimer = window.setTimeout(() => viewer.viewport?.goHome(true), 150);
  }).observe(element);

  return {
    /** @param {Page[]} next */
    load(next) {
      pages = next;
      current = -1;
      this.show(0);
    },
    /** Shows no image, for a document without a facsimile. */
    clear() {
      layer = null;
      removeZones();
      pages = [];
      current = -1;
      blank();
    },
    /** @param {number} index */
    show(index) {
      if (!pages.length) return;
      const target = Math.min(Math.max(index, 0), pages.length - 1);
      if (target === current) return;
      current = target;
      // The zones belong to the page they were read for.
      layer = null;
      removeZones();
      // A page without an image stays a page: the buttons and the caret reach it, and the viewer shows nothing.
      if (pages[target].tileSource) viewer.open(pages[target].tileSource);
      else blank();
      onPage(target, pages.length);
    },
    /** Opens the image of the current page again, after it failed. */
    reopen() {
      const page = pages[current];
      if (page?.tileSource) viewer.open(page.tileSource);
    },
    get index() {
      return current;
    },
    /**
     * Draws the zones of the page shown over its image, now or once the
     * image has opened, and takes them away with null.
     * @param {ZoneLayer | null} next
     */
    zones(next) {
      layer = next;
      if (viewer.isOpen() && pages[current]?.tileSource) drawZones();
      else removeZones();
    },
    /** Marks the zones of the caret's line. @param {Set<string>} ids */
    markZones(ids) {
      marked = ids;
      for (const zone of overlay?.querySelectorAll("polygon") ?? []) {
        if (!(zone instanceof SVGPolygonElement)) continue;
        if (ids.has(zone.dataset.zone ?? "")) zone.dataset.current = "";
        else delete zone.dataset.current;
      }
    },
    /** @param {number} degrees positive turns clockwise */
    rotate(degrees) {
      viewer.viewport.setRotation((viewer.viewport.getRotation() + degrees + 360) % 360);
    },
    /** @param {number} factor above 1 zooms in */
    zoom(factor) {
      viewer.viewport.zoomBy(factor);
      viewer.viewport.applyConstraints();
    },
    fit() {
      viewer.viewport.goHome();
    },
    /** @param {() => void} handler called when an image has opened */
    onOpen(handler) {
      viewer.addHandler("open", handler);
    },
    /** @param {(message: string) => void} handler */
    onError(handler) {
      viewer.addHandler("open-failed", (/** @type {any} */ e) => handler(String(e.message ?? t("facsimile.notOpened"))));
    },
  };
}
