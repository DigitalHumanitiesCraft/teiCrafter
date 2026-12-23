// Thin wrapper around the vendored OpenSeadragon, one page at a time. The
// viewer's own button set is off; the application toolbar drives it.
import { t } from "./labels.js";
import { drawingOrder, revealMove } from "./zones.js";

/**
 * @typedef {{ label: string, tileSource: string | object | null }} Page a page without an image has no tile source
 * @typedef {import("./zones.js").SurfaceZones & { kinds: import("./zones.js").ZoneKind[], choose: (id: string) => void, mismatch: () => void, regionsUnder?: ((ids: string[], spot: { x: number, y: number }, line: boolean) => boolean) | null, pickable?: Set<number> }} ZoneLayer
 *   the zones of the page shown, `kinds` the name and outline of its
 *   regions, `choose` called with the line zone clicked in the image,
 *   `mismatch` where the image has another aspect ratio than the extent,
 *   `regionsUnder` asked first with the regions under the pointer, the
 *   smallest first, the place of the click and whether a line zone lies there
 *   as well, which says whether it took the click, and `pickable` the kinds it chooses among
 */

/** How long after a gesture on the image its own view stays, in milliseconds. */
const GESTURE_REST = 400;
/** The room left around a zone brought into view, in pixels. */
const REVEAL_MARGIN = 8;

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
    // Up to four pixels of the screen for one of the photograph, so that the strokes of a letter can be judged.
    maxZoomPixelRatio: 4,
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
  /** The region chosen, which shows whatever is switched off, and whether it still has to be brought into view. */
  let chosen = { id: "", reveal: false };
  /** Whether the zones show, which of them do not (the index of a kind, -1 for the line zones), and whether only those of the place in the text show without the pointer. */
  let shown = { on: true, hidden: /** @type {Set<number>} */ (new Set()), place: false };
  const SVG = "http://www.w3.org/2000/svg";

  function removeZones() {
    if (overlay) viewer.removeOverlay(overlay);
    overlay = null;
  }

  function drawZones() {
    removeZones();
    const image = viewer.world.getItemAt(0);
    if (!layer || !image || !(layer.zones.size || layer.regions.length)) return;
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
    const polygon = (/** @type {string} */ points) => {
      const zone = document.createElementNS(SVG, "polygon");
      zone.setAttribute("points", points);
      return zone;
    };
    for (const { id, kind, points } of drawingOrder(layer)) {
      const g = document.createElementNS(SVG, "g");
      g.dataset.kind = String(kind);
      const zone = polygon(points);
      if (kind < 0) {
        zone.dataset.zone = id;
        if (marked.has(id)) zone.dataset.current = "";
      } else {
        g.dataset.style = layer.kinds[kind].style;
        zone.dataset.region = id;
        zone.toggleAttribute("data-pick", !!id && !!layer.pickable?.has(kind));
        const title = document.createElementNS(SVG, "title");
        title.textContent = layer.kinds[kind].label;
        // A pale line under the dashes keeps them visible on a dark image.
        const ground = polygon(points);
        ground.setAttribute("class", "zone-ground");
        g.append(title, ground);
      }
      g.append(zone);
      svg.append(g);
    }
    overlay = document.createElement("div");
    overlay.className = "zone-layer";
    overlay.append(svg);
    applyShown();
    viewer.addOverlay({ element: overlay, location: image.getBounds(), rotationMode: OSD.OverlayRotationMode.EXACT });
    if (chosen.reveal) reveal([chosen.id]);
    chosen.reveal = false;
  }
  function applyShown() {
    overlay?.toggleAttribute("data-place", shown.place);
    for (const g of overlay?.querySelectorAll("g") ?? []) {
      let own = false;
      for (const p of g.querySelectorAll("polygon")) own = p.toggleAttribute("data-chosen", !!chosen.id && p.dataset.region === chosen.id) || own;
      const off = !shown.on || shown.hidden.has(Number(g.dataset.kind));
      g.toggleAttribute("data-only", own && off);
      g.toggleAttribute("hidden", !own && off);
    }
  }
  viewer.addHandler("open", drawZones);

  /** Whether the person asks for no motion, so that the image jumps. */
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  // While a pointer holds the image, and shortly after, the view is the person's own.
  let held = false;
  let gestureEnd = -Infinity;
  element.addEventListener("pointerdown", () => (held = true), true);
  for (const end of ["pointerup", "pointercancel"]) {
    window.addEventListener(
      end,
      () => {
        if (held) gestureEnd = performance.now();
        held = false;
      },
      true,
    );
  }
  element.addEventListener("wheel", () => (gestureEnd = performance.now()), { capture: true, passive: true });

  /** The box of zones on the screen, in pixels of the viewer, where the image stands once its motion ends. @param {string[]} ids */
  function boxOf(ids) {
    const image = viewer.world.getItemAt(0);
    const size = image.getContentSize();
    const extent = layer?.extent ?? { x: 0, y: 0, width: size.x, height: size.y };
    const bounds = image.getBounds();
    const corners = ids
      .flatMap((id) => (layer?.zones.get(id) ?? layer?.regions.find((r) => r.id === id)?.points ?? "").split(" ").filter(Boolean))
      .map((p) => {
        const [x, y] = p.split(",").map(Number);
        return viewer.viewport.pixelFromPoint(new OSD.Point(bounds.x + ((x - extent.x) / extent.width) * bounds.width, bounds.y + ((y - extent.y) / extent.height) * bounds.height), false);
      });
    const [xs, ys] = [corners.map((c) => c.x), corners.map((c) => c.y)];
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
  }
  // A click that did not drag the image chooses a region where a sheet asks for them, else the line zone under the pointer, also through a region above it.
  viewer.addHandler("canvas-click", (/** @type {any} */ e) => {
    if (!e.quick || !overlay || !layer) return;
    const { clientX, clientY } = e.originalEvent;
    const under = document.elementsFromPoint(clientX, clientY).filter((el) => el instanceof SVGPolygonElement && overlay?.contains(el));
    const zone = under.find((el) => el instanceof SVGPolygonElement && el.dataset.zone !== undefined);
    // The smallest region lies on top (drawingOrder).
    const regions = under.flatMap((el) => (el instanceof SVGPolygonElement && el.hasAttribute("data-pick") ? [el.dataset.region ?? ""] : []));
    if (regions.length && layer.regionsUnder?.(regions, { x: clientX, y: clientY }, !!zone)) {
      e.preventDefaultAction = true;
      return;
    }
    if (!(zone instanceof SVGPolygonElement)) return;
    e.preventDefaultAction = true;
    layer.choose(zone.dataset.zone ?? "");
  });

  /**
   * Brings zones of the page into the visible part of the image, or the
   * first of them alone where they do not fit together. The view stays
   * where they are visible, and while the person moves the image.
   * @param {string[]} ids
   */
  function reveal(ids) {
    if (!overlay || !layer || !ids.length || held || performance.now() - gestureEnd < GESTURE_REST) return;
    const viewport = viewer.viewport;
    const { x: width, y: height } = viewport.getContainerSize();
    if (Math.min(width, height) <= 4 * REVEAL_MARGIN) return;
    const all = revealMove(boxOf(ids), { width, height }, REVEAL_MARGIN);
    const move = all && all.scale < 1 && ids.length > 1 ? revealMove(boxOf(ids.slice(0, 1)), { width, height }, REVEAL_MARGIN) : all;
    if (!move) return;
    if (move.scale < 1) viewport.zoomTo(viewport.getZoom(false) * move.scale, null, still());
    viewport.panBy(viewport.deltaPointsFromPixels(new OSD.Point(move.dx, move.dy), false), still());
  }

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
    /** @param {Page[]} next @param {number} [at] the page shown first */
    load(next, at = 0) {
      pages = next;
      current = -1;
      this.show(at);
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
      for (const zone of overlay?.querySelectorAll("polygon[data-zone]") ?? []) {
        if (!(zone instanceof SVGPolygonElement)) continue;
        if (ids.has(zone.dataset.zone ?? "")) zone.dataset.current = "";
        else delete zone.dataset.current;
      }
    },
    /** Shows or hides the zones and single kinds of them, -1 for the line zones, or leaves only those of the place in the text and the one under the pointer. @param {boolean} on @param {Set<number>} hidden @param {boolean} place */
    showZones(on, hidden, place) {
      shown = { on, hidden, place };
      applyShown();
    },
    reveal,
    /** Shows a region as the chosen one, "" for none, and brings it into view where asked, now or once its image has opened. @param {string} id @param {boolean} [show] */
    chooseRegion(id, show = false) {
      const drawn = !!overlay && !!layer?.regions.some((r) => r.id === id);
      chosen = { id, reveal: show && !drawn };
      applyShown();
      if (id && show && drawn) reveal([id]);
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
