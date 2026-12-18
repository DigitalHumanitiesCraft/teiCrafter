---
title: teiCrafter Design
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Design
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/design
status: active
created: 2026-12-16
updated: 2026-12-18
language: en
topics: ["[[Interface Design]]", "[[TEI XML]]"]
related: [project, specification, architecture, testing]
---

# teiCrafter Design

This document describes the design attitude, tokens, interaction invariants, and open design items of the editor core under `docs/core/`. Visible labels and toolbar markup live in `docs/core/shell.html`, `docs/core/labels/en.json`, and `docs/core/labels/de.json` (TC-EDN-07). A control whose slot an edition omits stays hidden ([edition contract](architecture.md#edition-contract)).

## Design attitude

Source and facsimile are the content, and everything else is a control serving them. A state that changes what the person may do next, such as a malformed document or an outdated validation, stays visible where it applies until its cause is resolved. Each control is named after its function, and an action that cannot work in the current state is disabled with its reason. Colour supports meaning and never carries it alone. Red is kept for states that endanger the document. The visual identity is provisional, a neutral surface with a blue and orange pair for XML highlighting.

Of the principles of the frozen application, these hold for the core.

- The person editing decides. What an outside producer proposed keeps a treatment of its own until it is decided, and a doubt is shown in words.
- A refusal names the operation it stops and leaves the input of the person in place.
- The tokens in `docs/core/css/app.css` are the only source of colours, spacing and type, and a component holds no raw colour value.
- One command keeps one label across its control, tooltip, dialog and status.
- Facts on one line are separate fields set apart by layout or joined by ordinary punctuation, never by a middle dot (U+00B7), which the operator reads as a mark of generated text. This holds for the labels an edition writes as well.
- Colour, line style or text together carry a meaning, dialogs and popovers return the focus to where they were opened, status messages reach a live region, and decorative motion respects `prefers-reduced-motion`.

## Design system

- Tokens are custom properties in `docs/core/css/app.css`, inside cascade layers (reset, base, tokens, layout, components, utilities), with colours in `oklch()` and light and dark mode through `light-dark()`. Blue carries element names and the accent, orange attribute names and open work, and violet what an outside producer proposed and nobody has decided, always with a dashed outline.
- The CodeMirror theme in `docs/core/js/editor.js` consumes the same tokens, because the base styles of CodeMirror sit outside the cascade layers.
- Icons are one inline SVG sprite in `docs/core/shell.html`, stroke icons in `currentColor`.
- One tooltip serves every control that carries `data-tip` (`docs/core/js/tooltip.js`). Its first line says what the control does, with the key from `data-key` beside it, and an optional second line says how things stand. The words also reach assistive technology as the description of the control while the tooltip shows, a tap names an icon on a touch screen, and nothing a task depends on stands only in a tooltip.
- `--font-text` is a book face for the text view, controls keep the system face and the XML view the code face.
- The workspace has two panes, text and facsimile, in a grid whose split the separator sets. Each pane is a size container whose toolbar keeps one row where it has room, and the layout stacks below a narrow width.

## Interface of the core

- The start page and every edition share the same TEI blue header bar and footer. On a narrow screen, the wordmark yields space to the open document title. Without an open document, a switcher title that repeats the wordmark is hidden visually, kept for screen readers, and removed from Tab order because the start page already offers the document list.
- Unsaved work is indicated by a yellow edge and a yellow dot in the header. Only an error breaks the blue header bar with a white background and red text. Header text and `--muted` labels (including text-view line numbers, dividers, running heads and fold markers) keep at least 4.5:1 contrast, interactive text-view line, page and column targets keep at least 24 by 24 CSS pixels, and control borders, the unsaved dot and the focus ring keep at least 3:1 in both colour schemes, measured by a browser test.
- One status line below the editor carries operational messages while a document is open. Without a document, messages such as a refused file appear on the start page.
- An edit that would cut hidden markup is refused in place with a plain-language reason without raw tags. Identical consecutive refusals are throttled, and a standing refusal stays visible across clean background checks until an accepted edit or another report replaces it. A selection across several table cells, whether by keyboard or pointer, is answered immediately in the status line because a mark stands wholly inside one cell.
- Selecting text, or pressing `Ctrl+.` or `F8`, opens the action menu below the selection with the suggested action first. When opened from the keyboard, the menu holds focus on itself until pattern suggestions arrive so `Enter` cannot apply an unsuggested action, then moves focus to the suggestion or the first enabled entry.
- An open action menu closes any open mark card and keeps it closed. Action key letters stay out of the menu body, appear in tooltips and the actions dialog, and remain active while the menu has focus. Paragraph-replacing elements form their own group only when the selection covers such a paragraph. Enclosing elements form a separate group and open from the caret only via `Ctrl+.`, never from a plain click while reading.
- In the text view, marks for persons, places, organisations, dates, deletions, additions, and uncertain readings differ in line style as well as colour, and every other mark carries a grey dotted line. A mark missing a required attribute adds a grey wavy line over its kind's style. Each mark carries its element and registry identifier so an edition can style a kind independently. Inside nested marks, the innermost mark card links to its enclosing mark. Under manuscript layout, line numbers and column breaks stay excluded from screen-reader output. Under the word model, an empty word element renders as a small box whose tooltip lists its attributes.
- When companion documents are open, switching companions replaces only the XML view, while the text view, checks, and facsimile stay bound to the main document.
- Where an edition enables a register in the right column, the browser remembers the active Facsimile or Register tab. Register entries without references are disabled, and identifiers referenced in the document without a register entry appear first under their own heading.
- Moving the caret syncs the facsimile to the preceding page break. Clicking a facsimile zone moves the caret to its line or reports when several lines share that zone.
- Proposals sit over unchanged text and are decided one by one on a card (`Enter` accepts, `Delete` rejects, Change opens the action dialog).
- Wherever the editor proposes or computes a value (dates, register and authority searches, menu suggestions, open spots, checks, and proposals), an `(i)` control explains how it was derived (TC-NFR-06).
- Reference search results show one quiet line of facts per hit that expands on hover, focus, or selection. Empty searches and queries reduced to ignored words state plainly why nothing matched or was searched.
- The editor code is requested on the first save or acceptance rather than on opening.
- Leaving the editor by keyboard uses `Escape` followed by `Tab` (documented in the shortcuts overview in the footer), because `Tab` indents in the XML view and in the text view either does nothing or, under the word model, explains that indentation belongs to the XML view. Where `words.field` is enabled, the inactive toolbar field stays keyboard-focusable with `aria-disabled`, a tooltip and a status reason, and `Escape` works in two steps (reverts unapplied input first, then returns focus to the editor).
- On small touch screens, a document opens read-only because saving in place requires a desktop browser.
- Dialogs that protect work, including opening another document over unsaved work and overwriting a file changed on disk, place the safe choice first with initial focus on it.

## Open design items

- Confirm the empty-editor header reversal (hiding a switcher title that repeats the wordmark while keeping it for screen readers) with the operator.
- Confirm the integrated header buttons in the blue bar with the operator.
- Confirm the wide-screen start page layout (side-by-side from `68rem`, shared `98rem` max width, shorter lead text, prompt beside three numbered steps) with the operator.
- Compare the compact GND search result layout against a live authority service query.
- Show the active sort order in the documents dialog.
- Add document date and last edit date to the documents dialog metadata line beside shelfmark and page count.
- Keep the text view action menu on one line by adding a "more" overflow entry when available width does not fit all actions.
- Decide whether a selection starting or ending mid-word snaps to word boundaries before offering actions or whether the menu explains the mismatch instead.
