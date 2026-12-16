// Thin wrapper around the vendored OpenSeadragon, one page at a time. The
// viewer's own button set is off; the application toolbar drives it.

/** @typedef {{ label: string, tileSource: string | object | null }} Page a page without an image has no tile source */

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
  // The first image of a facsimile is asked for once more by itself before
  // its failure is reported, as a server that did not answer at once often
  // answers the second request. Later pages fail at once.
  let firstRetried = false;
  let retrying = false;
  viewer.addHandler("open-failed", () => {
    blank();
    const source = pages[current]?.tileSource;
    if (current === 0 && !firstRetried && source) {
      firstRetried = retrying = true;
      setTimeout(() => {
        retrying = false;
        if (current === 0 && pages[0]?.tileSource === source) viewer.open(source);
      }, 1000);
    }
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
      firstRetried = false;
      this.show(0);
    },
    /** Shows no image, for a document without a facsimile. */
    clear() {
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
      // A page without an image stays a page: the buttons and the caret reach it, and the viewer shows nothing.
      if (pages[target].tileSource) viewer.open(pages[target].tileSource);
      else blank();
      onPage(target, pages.length);
    },
    get index() {
      return current;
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
    /** @param {(message: string) => void} handler */
    onError(handler) {
      viewer.addHandler("open-failed", (/** @type {any} */ e) => {
        if (!retrying) handler(String(e.message ?? "Bild konnte nicht geöffnet werden."));
      });
    },
  };
}
