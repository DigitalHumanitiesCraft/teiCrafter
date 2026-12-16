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
status: draft
created: 2026-12-16
updated: 2026-12-16
language: en
topics: ["[[Interface Design]]", "[[TEI XML]]"]
related: [project, specification, architecture, testing]
---

# teiCrafter Design

This document describes the interface of the editor core under `core/docs/`, which came from the SZD editor at commit `2db102b` and was redesigned in its header, tooltips, icons and document list. Its labels are German, because they still belong to the SZD edition. The core moves to English labels that an edition overrides (TC-EDN-07). Interface terms below are quoted as the interface shows them.

## Design attitude

Source and facsimile are the content, and everything else is a control serving them. A state that changes what the person may do next, such as a malformed document or an outdated validation, stays visible where it applies until its cause is resolved. Each control is named after its function, and an action that cannot work in the current state is disabled with its reason. Colour supports meaning and never carries it alone. Red is kept for states that endanger the document. The visual identity is provisional, a neutral surface with a blue and orange pair for XML highlighting.

Of the principles of the [frozen application](frozen/application-design.md), these hold for the core ([session decision](project.md#decisions-of-the-session)).

- The person editing decides. What an outside producer proposed keeps a treatment of its own until it is decided, and a doubt is shown in words.
- A refusal names the operation it stops and leaves the input of the person in place.
- The tokens in `core/docs/css/app.css` are the only source of colours, spacing and type, and a component holds no raw colour value.
- One command keeps one label across its control, tooltip, dialog and status.
- Colour, line style or text together carry a meaning, dialogs and popovers return the focus to where they were opened, status messages reach a live region, and decorative motion respects `prefers-reduced-motion`.

## Design system

- Tokens are custom properties in `core/docs/css/app.css`, inside cascade layers (reset, base, tokens, layout, components, utilities), with colours in `oklch()` and light and dark mode through `light-dark()`. Blue carries element names and the accent, orange attribute names and open work, and violet what an outside producer proposed and nobody has decided, always with a dashed outline.
- The CodeMirror theme in `core/docs/js/editor.js` consumes the same tokens, because the base styles of CodeMirror sit outside the cascade layers.
- Icons are one inline SVG sprite in `core/docs/index.html`, stroke icons in `currentColor`.
- One tooltip serves every control that carries `data-tip` (`core/docs/js/tooltip.js`). Its first line says what the control does, with the key from `data-key` beside it, and an optional second line says how things stand. The words also reach assistive technology as the description of the control while the tooltip shows, a tap names an icon on a touch screen, and nothing a task depends on stands only in a tooltip.
- `--font-text` is a book face for the text view, controls keep the system face and the XML view the code face.
- The workspace has two panes, text and facsimile, in a grid whose split the separator sets. Each pane is a size container whose toolbar keeps one row where it has room, and the layout stacks below a narrow width.

## Interface of the core

- The header shows one title, the title of the open document, which is also the button that switches documents. Beside it stand the open work with its count and F8, the working state as a badge with its reason, the accept button only in the ready state, and the tools for actions, proposals, the editor code and saving.
- The text pane has the segmented control „XML | Text“, the check buttons for well-formedness and validation that show their state and lead to the error, the line comparison since the last save, font size, line wrapping and, in the text view, the layout of lines or flowing text. One status line below the editor carries messages.
- The facsimile pane has page, zoom, rotation and hiding, and the caret moves the facsimile to the page of the preceding page break.
- Marking text opens the action menu below the selection, also by Ctrl+. or F8, with arrow keys, Enter and Escape. Person, place and date open short dialogs with a preview of the markup, which the target replaces with the value editors of the mark card ([conceptual model](architecture.md#attribute-rule-and-value-editor)).
- The text view shows the body in a reading measure without tags. Marks of persons, places, dates, deletions, additions and uncertain readings differ in line style as well as colour, and a mark opens a card with „Ändern“ and „Entfernen“. An edit that would cut hidden markup is refused in place with a neutral message.
- The document list is a modal dialog with a search field, a state filter, collection chips and per collection a count line, and each entry shows title, identifier and pages with its state as an icon.
- Proposals stand over the unchanged text and are decided one by one on a card, Enter accepts, Delete rejects and „Ändern“ opens the dialog of the action.
- Questions that protect work, opening another document over unsaved work and overwriting a file changed on disk, put the safe choice first with the focus on it.

## Operator feedback

The maintainer's words of 2026-12-16 on the redesigned interface, each with the rule it maps to.

| Quote | Rule | Status |
| --- | --- | --- |
| „Ich möchte keinen Titel und dann einen Untertitel haben.“ | The header shows one title, which also switches documents | In work on branch `editor-header` |
| „Sind die Tooltips wirklich perfekt?“ | One tooltip system, first line the action and its key, second line the state | In work on branch `editor-header` |
| „text makierwn um ihn zu annotieren muss da stehen?“ | No permanent instruction in the interface | In work on branch `editor-header` |
| „das ist sehr dicht oder?“ | The document list on phones is thinned out | In work on branch `editor-header` |
| „Das heißt, die Handyversion sollte wahrscheinlich einfach nur eine Leseversion sein.“ | A reading version on small touch screens, accepted by the maintainer | In work on branch `editor-header` |

## Requirements carried over from the SZD editor

The maintainer gave these requirements on 2026-10-30 to the SZD editor, whose knowledge (`knowledge/design.md` of szd-teiCrafter at `2db102b`) keeps the full quotes. They apply to the interface of the core because it is that interface. The status names what the code under `core/docs/` shows today.

### Documents dialog, 2026-10-30

The maintainer found the dialog too full and asked that it explain itself through tooltips, unify its wording and suit another project with other collections and counts. Of the points relayed on the built dialog, the state icon beside title and meta line is fixed. Open, and not yet examined against the redesigned list:

- Each state icon needs a definition on hover, focus and tap, and accepted needs a mark of its own.
- The count line and the group heading repeat each other and the active chip.
- The sort order is not visible.
- The word for a collection comes from the edition, and a German interface does not say „Collections“.
- Document date and last edit could join the meta line in compact form.

### Text view action menu, 2026-10-30

The maintainer did not understand the key letters beside the actions („Ich verstehe das P, O, D, S, U und E nicht.“). Open are these points. The visible key letters in the menu are to go, and the menu still shows them. The menu stays on one line, standard icons serve deletion, addition, emphasis and uncertainty and text serves where an icon does not explain itself, and a selection that starts or ends inside a word snaps to word boundaries before actions are offered, or the menu only explains, which is undecided.

### Actions dialog, 2026-10-30

The maintainer confirmed the mapping of Person to `persName`, Ort to `placeName`, Datum to `date`, Streichung to `del`, Unsicher to `unclear` and Ergänzung to `add`. Open:

- The list shows the marker in words, the raw pattern at most in a tooltip.
- The key fields carry the label „Taste“, which the header row of the dialog now has.
- An icon column for the standard annotations.
- The attributes that editions usually need, `add/@place`, `del/@rend`, `unclear/@reason` and the normalisation of dates, are editorial rules of an edition and undecided.
- A validation against TEI All constrains almost nothing and says so plainly while it is the only schema.
- Saving writes to the configured location, and the download is the fallback, which the dialog does when a folder is chosen.
- The explanatory paragraph becomes one sentence with a defining tooltip.
