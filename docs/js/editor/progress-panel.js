import { el, clear } from "./dom.js";
import { folioSourceSlice } from "./edition.js";
import { isTeiElement, walk } from "./tei-document.js";
import { unitTerms } from "./unit-labels.js";
import { annotationPageSummary } from "./annotation-progress.js";
import { reviewPageSummary, setFolioReviewed } from "./review-progress.js";
import { chooseReviewDetails, currentReviewer } from "./review-dialog.js";

const $ = (id) => document.getElementById(id);

export function createProgressPanel({ app, projectionCache, gotoFolio, resolveStagedOutput, commitStandoff, setStatus }) {
  function closeAnnotationProgress() {
    const popover = $("ed-ann-popover");
    if (!popover || popover.hidden) return;
    const button = $("ed-ann-summary");
    popover.hidden = true;
    popover.style.removeProperty("left");
    popover.style.removeProperty("top");
    clear($("ed-ann-pages"));
    if (button) button.setAttribute("aria-expanded", "false");
  }

  function positionAnnotationProgress() {
    const popover = $("ed-ann-popover");
    const button = $("ed-ann-summary");
    if (!popover || !button || popover.hidden) return;
    const margin = 8;
    const gap = 4;
    const anchor = button.getBoundingClientRect();
    const bounds = popover.getBoundingClientRect();
    const maxLeft = Math.max(margin, window.innerWidth - bounds.width - margin);
    const maxTop = Math.max(margin, window.innerHeight - bounds.height - margin);
    popover.style.left = `${Math.min(Math.max(margin, anchor.right - bounds.width), maxLeft)}px`;
    popover.style.top = `${Math.min(Math.max(margin, anchor.bottom + gap), maxTop)}px`;
  }

  function setAnnotationProgressFilter(filter) {
    if (filter !== "all" && filter !== "notes") return;
    app.annotationProgressFilter = filter;
    updateAnnotationProgress();
  }

  function focusNoteInFolio(folioIndex) {
    const reading = $("ed-reading");
    if (!reading || !app.state) return false;
    let target = reading.querySelector(`.ed-w.has-note[data-folio="${folioIndex}"]`);
    if (!target) {
      const folioRange = folioSourceSlice(app.state, folioIndex);
      const inlineNoteRanges = [];
      walk(app.state.doc.root, (node) => {
        if (!isTeiElement(node) || node.localName !== "note") return;
        if (node.outerStart < folioRange.end && node.outerEnd > folioRange.start) {
          inlineNoteRanges.push({ start: node.outerStart, end: node.outerEnd });
        }
      });
      target = [...reading.querySelectorAll(`.ed-w[data-folio="${folioIndex}"]`)].find((cell) => {
        const start = Number(cell.dataset.start);
        return inlineNoteRanges.some((range) => start >= range.start && start < range.end);
      }) || null;
    }
    if (!target) return false;
    target.tabIndex = -1;
    target.classList.add("ed-note-target");
    target.addEventListener("blur", () => target.classList.remove("ed-note-target"), { once: true });
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center", inline: "nearest" });
    return true;
  }

  function navigateFromAnnotationProgress(page) {
    closeAnnotationProgress();
    if (!gotoFolio(page.index)) {
      $("ed-ann-summary").focus();
      return;
    }
    $("ed-reading").focus({ preventScroll: true });
    const navigation = {
      sessionId: app.sessionId,
      revision: app.revision,
      folio: app.folio,
      state: app.state,
      sourceMode: app.sourceMode,
      viewMode: app.viewMode,
    };
    requestAnimationFrame(() => {
      if (app.sessionId !== navigation.sessionId
        || app.revision !== navigation.revision
        || app.folio !== navigation.folio
        || app.state !== navigation.state
        || app.sourceMode !== navigation.sourceMode
        || app.viewMode !== navigation.viewMode) return;
      if (page.kinds.has("notes") && focusNoteInFolio(navigation.folio)) return;
      if (app.viewMode === "continuous") {
        const target = document.querySelector(`#ed-reading [data-folio="${navigation.folio}"]`);
        if (target) target.scrollIntoView({ block: "start" });
      }
    });
  }

  function updateAnnotationProgress() {
    const button = $("ed-ann-summary");
    const allFilter = $("ed-ann-filter-all");
    const notesFilter = $("ed-ann-filter-notes");
    const caption = $("ed-ann-caption");
    const pagesHost = $("ed-ann-pages");

    const summary = projectionCache.get(app, "annotation-pages",
      () => annotationPageSummary(app.state, app.noteByWord, app.aiResp));
    const current = summary.pages[app.folio];
    const terms = unitTerms(app.state.sourceProfile);
    const notesOnly = app.annotationProgressFilter === "notes";
    const unit = summary.totalPages === 1 ? terms.singular : terms.plural;
    $("ed-progress-unit").textContent = `${unit[0].toUpperCase()}${unit.slice(1)}:`;
    allFilter.setAttribute("aria-pressed", String(!notesOnly));
    notesFilter.setAttribute("aria-pressed", String(notesOnly));
    button.textContent = `Markup ${summary.annotatedPages}/${summary.totalPages}`;
    button.classList.toggle("current", !!(current && current.count));
    button.title = current && current.count
      ? `This ${terms.singular} contains ${current.count} annotation${current.count === 1 ? "" : "s"}. Show all annotated ${terms.plural}.`
      : `This ${terms.singular} has no detected annotations. Show all annotated ${terms.plural}.`;
    if ($("ed-ann-popover").hidden) return;
    const visiblePages = summary.pages.filter((item) => (
      item.count > 0 && (!notesOnly || item.kinds.has("notes"))
    ));
    caption.textContent = notesOnly
      ? `${visiblePages.length} of ${summary.totalPages} ${terms.plural} contain notes.`
      : `${summary.annotatedPages} of ${summary.totalPages} ${terms.plural} contain ${summary.totalAnnotations} detected annotations.`;
    clear(pagesHost);
    for (const page of visiblePages) {
      const sourceLabel = page.label !== String(page.index + 1) ? `; source label ${page.label}` : "";
      const kinds = [...page.kinds].join(", ");
      const pageButton = el("button", {
        class: "ed-ann-page" + (page.index === app.folio ? " active" : ""),
        type: "button", text: String(page.index + 1),
        title: `${terms.singular} ${page.index + 1}${sourceLabel}: ${page.count} annotation${page.count === 1 ? "" : "s"}${kinds ? ` (${kinds})` : ""}`,
        "aria-label": `Go to annotated ${terms.singular} ${page.index + 1}`,
      });
      pageButton.addEventListener("click", () => navigateFromAnnotationProgress(page));
      pagesHost.appendChild(pageButton);
    }
    if (!visiblePages.length) {
      pagesHost.appendChild(el("span", {
        class: "ed-ann-empty",
        text: notesOnly
          ? "No notes were detected in this document."
          : `No annotation-bearing ${terms.plural} detected.`,
      }));
    }
  }

  function currentReviewSummary() {
    return projectionCache.get(app, "review-pages", () => reviewPageSummary(app.state));
  }

  function updateReviewProgress() {
    const button = $("ed-review-summary");
    const summary = currentReviewSummary();
    const current = summary.pages[app.folio] || null;
    const terms = unitTerms(app.state.sourceProfile);
    button.textContent = `Reviewed ${summary.reviewedPages}/${summary.totalPages}`;
    if (current?.status === "changed") button.textContent += " (changed since review)";
    else if (current?.status === "historical") button.textContent += " (historical review)";
    button.disabled = app.readOnly || !current || !current.markable;
    button.setAttribute("aria-pressed", String(!!(current && current.reviewed)));
    button.title = current && current.reviewed
      ? `This ${terms.singular} is editorially reviewed. Click to reopen it for review.`
      : current && current.markable
        ? `Mark the current ${terms.singular} as editorially reviewed.`
        : `This projected ${terms.singular} has no TEI anchor on which to store review state.`;
  }

  $("ed-ann-summary").addEventListener("click", (event) => {
    event.stopPropagation();
    const popover = $("ed-ann-popover");
    if (!popover.hidden) {
      closeAnnotationProgress();
      return;
    }
    popover.hidden = false;
    updateAnnotationProgress();
    $("ed-ann-summary").setAttribute("aria-expanded", "true");
    positionAnnotationProgress();
  });
  window.addEventListener("resize", positionAnnotationProgress);
  $("ed-ann-filter-all").addEventListener("click", () => setAnnotationProgressFilter("all"));
  $("ed-ann-filter-notes").addEventListener("click", () => setAnnotationProgressFilter("notes"));
  $("ed-review-summary").addEventListener("click", async () => {
    if (!app.state || app.readOnly) return;
    if (!resolveStagedOutput("Review")) return;
    const current = currentReviewSummary().pages[app.folio];
    if (!current || !current.markable) return;
    const unit = unitTerms(app.state.sourceProfile).singular;
    const { state, folio, sessionId, revision } = app;
    const details = current.reviewed ? { who: currentReviewer() }
      : await chooseReviewDetails(unit, current.record);
    if (!details) return;
    if (app.readOnly || app.state !== state || app.folio !== folio || app.sessionId !== sessionId || app.revision !== revision) {
      setStatus("The review target changed. Open the current unit for review again.");
      return;
    }
    commitStandoff(() => setFolioReviewed(state, folio, !current.reviewed, details).doc, {
      label: current.reviewed
        ? `${unit[0].toUpperCase()}${unit.slice(1)} reopened for editorial review`
        : `${unit[0].toUpperCase()}${unit.slice(1)} marked as editorially reviewed`,
      failPrefix: "Review state",
    });
  });
  document.addEventListener("click", (event) => {
    const wrap = $("ed-ann-progress");
    if (wrap && !wrap.contains(event.target)) closeAnnotationProgress();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("ed-ann-popover").hidden) {
      closeAnnotationProgress();
      $("ed-ann-summary").focus();
    }
  });

  return function updateProgress() {
    const group = $("ed-progress-unit").parentElement;
    group.hidden = !app.state || app.sourceMode === "metadata" || app.sourceMode === "metadata-form";
    if (group.hidden) { closeAnnotationProgress(); return; }
    updateAnnotationProgress();
    updateReviewProgress();
  };
}
