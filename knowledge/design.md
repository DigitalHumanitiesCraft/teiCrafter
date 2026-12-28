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
updated: 2026-12-28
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
- Colour, line style or text together carry a meaning, dialogs and popovers return the focus to where they were opened, status messages reach a live region, and decorative motion respects `prefers-reduced-motion`. A button held back while its own action runs stays focusable with `aria-disabled`, and a button that goes away hands its focus to the one beside it.

## Design system

- Tokens are custom properties in `docs/core/css/app.css`, inside cascade layers (reset, base, tokens, layout, components, utilities), with colours in `oklch()` and light and dark mode through `light-dark()`. Blue carries element names and the accent, orange attribute names and open work, and each kind of name has one colour of its own in `--kind-*`, which it keeps from the proposal to the linked mark. A dashed frame says that an outside producer proposed a mark and nobody has decided it.
- The CodeMirror theme in `docs/core/js/editor.js` consumes the same tokens, because the base styles of CodeMirror sit outside the cascade layers.
- Icons are one inline SVG sprite in `docs/core/shell.html`, stroke icons in `currentColor`.
- One tooltip serves every control that carries `data-tip` (`docs/core/js/tooltip.js`). Its first line says what the control does, with the key from `data-key` beside it, and an optional second line says how things stand. The words also reach assistive technology as the description of the control while the tooltip shows, a tap names an icon on a touch screen, and nothing a task depends on stands only in a tooltip.
- `--font-text` is a book face for the text view, controls keep the system face and the XML view the code face.
- The workspace has two panes, text and facsimile, in a grid whose split the separator sets. Each pane is a size container with one row of controls, and the layout stacks below a narrow width. The widths at which a bar takes less room count in `ch`, since what its labels need grows with the system font. Header, bars and gaps stay low, because each line of height they give up is a line of the source.
- A bar holds what is pressed while reading and correcting (view, passage, comment, check, page). What sets up the work or is needed now and then stands in a menu of the bar it belongs to, More for the tool, Changes beside Save, View for the text pane and Image for the facsimile. A menu is a button with a popover (`docs/core/js/menus.js`), its rows carry words beside their icons, and a row that leads elsewhere closes it.

## Interface of the core

- The search over a folder and the places of a register entry use the same list in the right column. The page, column and line stand above the words, the hit is marked, and the text opens on the left, so the list stays in view. What changes or deletes an entry stands only in the view of its places.
- On a phone the register and facsimile choices keep their full labels. Selecting a reference reveals the text at that occurrence, and returning by hand from the image follows the viewed page.
- The start page and every edition share the same TEI blue header bar and footer. On a narrow screen, the wordmark yields space to the open document title. Without an open document, a switcher title that repeats the wordmark is hidden visually, kept for screen readers, and removed from Tab order because the start page already offers the document list.
- Unsaved work is indicated by a yellow edge and a yellow dot in the header. Only an error breaks the blue header bar with a white background and red text. Header text and `--muted` labels (including text-view line numbers, dividers, running heads and fold markers) keep at least 4.5:1 contrast, interactive text-view line, page and column targets keep at least 24 by 24 CSS pixels, and control borders, the unsaved dot and the focus ring keep at least 3:1 in both colour schemes, measured by a browser test.
- One status line below the editor carries operational messages while a document is open. Without a document, messages such as a refused file appear on the start page. The line keeps its height when it is empty. Findings the document brought with it stand folded behind their number, a fold stays as the person leaves it, and only a new finding opens the list of new ones. Whatever takes height from the text, the line of the caret stays in view.
- With `words.field` a line below the text names the word at the caret, its attribute, the mark around it and its comment. Its height is fixed in every state, including the open field, so the text above never moves. Outside a word it says so, and F2 gives the reason instead of a field.
- The right pane shows one content at a time, chosen by the buttons of `docs/core/js/columns.js`. A further content, such as the comments, brings a button with `data-column`, a part with `data-column-part` and one call of `offer`, and leaves the bars as they are.
- The page image follows the wheel and the drag alone, up to four pixels of the screen for one of the photograph.
- An edit that would cut hidden markup is refused in place with a plain-language reason without raw tags. Identical consecutive refusals are throttled, and a standing refusal stays visible across clean background checks until an accepted edit or another report replaces it. What an edit leaves standing or takes along unseen, such as the line break tied to the image or a mark drawn as plain text, is named in such a note. A note on what an edit did stands in the neutral text colour left of the findings of the checks, in one line of the height the area has, so the text and the word line stay in place while a person types. One button shows a longer note in full, another closes it and gives the focus back to the text. A selection across several table cells, whether by keyboard or pointer, is answered immediately in the status line because a mark stands wholly inside one cell.
- Selecting text, or pressing `Ctrl+.` or `F8`, opens the action menu below the selection. Its entries stand in columns named after what they mark (whole paragraph, in the text, transcription, around the caret), and each entry keeps its place, so a hand finds it without reading. The suggested action is filled in its place, and the foot says that a filled entry is a suggestion, because a first reader took the colour alone for the pointer or a mark already set. Where the selection fits a whole paragraph its parts come first, because a mark for a name rarely covers one. The names of persons, places, organisations, dates and uncertain readings show the line these marks have in the text, so the menu is a legend for them. A deletion shows none, because a struck label would read as an action out of use. More actions than two columns hold fill rows as wide as the menu. When opened from the keyboard, the menu holds focus on itself until pattern suggestions arrive so `Enter` cannot apply an unsuggested action, then moves focus to the suggestion or the first enabled entry.
- An open action menu closes any open mark card and keeps it closed. It ends with its selection, so a press beside it, a dialog, an insertion and a save close it. Action key letters stay out of the menu body, appear in tooltips and the actions dialog, and remain active while the menu has focus. While the menu has the focus, a sentence at its foot says that the next letter goes to the menu. Up and down go through the entries, left and right to the entry beside. Paragraph-replacing elements form their own group only when the selection covers such a paragraph. Enclosing elements form a separate group and open from the caret only via `Ctrl+.`, never from a plain click while reading.
- In the text view, marks for persons, places, organisations, dates, deletions, additions, and uncertain readings differ in line style as well as colour, and every other mark carries a grey dotted line. A mark missing a required attribute has a wavy line in the colour of its kind, on a light ground while it is open work. A proposal shows the colour of the kind it would become. In these two states the line says how far the mark has come, so the kind stands in the colour and in words on the card. An empty mark is a box in the colour of its kind. A proposal has a dashed frame, and a proposed part of the text has a grey frame without a ground, because it holds other proposals. Each mark carries its element and registry identifier so an edition can style a kind independently. The second reading of a pair is grey, slanted and enclosed by two thin lines, so it reads as an addition beside the text and not as part of it. Inside nested marks, the innermost mark card links to its enclosing mark. Under manuscript layout, line numbers and column breaks stay excluded from screen-reader output. Under the word model, an empty word element renders as a small box whose tooltip lists its attributes.
- The view of counted passages (`numberingview.js`) stands in place of the editor and offers only what sets a passage: the next number, proposals on request and undo. These stand in one line below the rows, in the place and height of the line about the word, which they replace, so the pane keeps one row of controls. The menu View keeps what applies to the rows. The number shown follows the word under the pointer or the focus. A refusal opens at the word, and actions on an existing passage open at its number, so the rows themselves carry only text and quiet notes.
- When companion documents are open, the switch between the files stands in the XML view and replaces only that view, while the text view, checks, and facsimile stay bound to the main document.
- Where an edition enables a register in the right column, the browser remembers the active tab. Register entries without references are disabled, and identifiers referenced in the document without a register entry appear first under their own heading.
- Moving the caret syncs the facsimile to the preceding page break. For an unmapped line on a known surface the page stays visible and a separate message identifies the gap. A click on a uniquely linked line goes to its text. A zone shared by several lines leaves the caret in place and reports the ambiguity.
- Where an edition attaches descriptions of image regions, they stand in a sheet within the pane of the image, beside the image or below it where the pane is narrow. The sheet takes its room from the image alone, so the text and its lines keep their place when it opens. Its button stands in the bar and is no further content of the right pane, because a region is chosen in the image and the sheet has to be seen with it. The sheet names the passage first, then the fields. The chosen region has a heavy unbroken outline without a fill, because a fill would lie over the picture being described. Its passage has a quiet background in the text. A click at the same place goes on to the next larger region.
- A chosen region keeps its page while the text moves, so that words on another page can be marked for it. What is missing (a passage, one end of it, an entry) is said in words beside the control that mends it.
- Proposals sit over unchanged text and are decided one by one on a card (`Enter` accepts, `Delete` rejects, Change opens the action dialog).
- Wherever the editor proposes or computes a value (dates, register and authority searches, menu suggestions, open spots, checks, and proposals), an `(i)` control explains how it was derived (TC-NFR-06).
- Reference search results take one line per hit, the name in front and the facts in a quiet tone at the end, without lines between them. Life dates are shortened to years, and the full dates stand in the title. Identifiers and file names stay whole, because two entries may differ in nothing else. Each entry stands once, also where earlier links and the register both name it. Empty searches and queries reduced to ignored words state plainly why nothing matched or was searched.
- The button that checks the document is an icon while there is no result, with its name in the tooltip. After an edit it is an icon again, whose dashed border says that the result is outdated. A result, an error or a running validation stands beside it in words, because these are read and not pressed.
- A new document brings no message. That it is not saved stands in the header, and what the text file held stands in the form before.
- The editor code is requested on the first save or acceptance rather than on opening.
- Leaving the editor by keyboard uses `Escape` followed by `Tab` (documented in the shortcuts overview in the menu More), because `Tab` indents in the XML view and in the text view either does nothing or, under the word model, explains that indentation belongs to the XML view. In the field of `words.field`, `Escape` works in two steps (reverts unapplied input first, then returns focus to the editor), and leaving it by pointer writes nothing and says so.
- On small touch screens, a document opens read-only because saving in place requires a desktop browser. An edition can extend this to every touch device (`readingVersion`), where a large screen shows text and page beside each other.
- The start page and the form of a new document both name the text file. The button that opens files says so where the edition allows new documents, and the form begins with the choice of a text file, because a letter pasted into an empty paragraph loses its lines and pages.
- Dialogs that protect work, including opening another document over unsaved work and overwriting a file changed on disk, place the safe choice first with initial focus on it.

## Open design items

- Confirm the empty-editor header reversal (hiding a switcher title that repeats the wordmark while keeping it for screen readers) with the operator.
- Confirm the header buttons in the blue bar (More, Changes, Save) and what stands in the menus with the operator.
- Confirm the wide-screen start page layout (side-by-side from `68rem`, shared `98rem` max width, shorter lead text, prompt beside three numbered steps) with the operator.
- Compare the compact GND search result layout against a live authority service query.
- Show the active sort order in the documents dialog.
- Add document date and last edit date to the documents dialog metadata line beside shelfmark and page count.
- Decide whether an uncertain reading that is marked as a name keeps its „[?]“ inside the new element. Outside it the sign stays in the text and no longer counts as open work.
- Decide whether a selection starting or ending mid-word snaps to word boundaries before offering actions or whether the menu explains the mismatch instead.

## Operator feedback

The wording is quoted as written, in German. An item is closed once the operator has seen the change.

- 2026-12-28, message after creating a document: „diese text komtm woher? was it das? ich glauebd as kann man entfernen oder ist das sehr wichjtig?“ Rule: each fact once. Removed, seen and accepted on 2026-12-28.
- 2026-12-28, check button: „prüfen der button ohn text. icon mit tool tip“ Rule: an icon alone is allowed in a row of tools with a tooltip and an accessible name. Changed, seen and accepted on 2026-12-28.
- 2026-12-28, hit list, forms and menu: „ich denke diese lsigten kann man auch deutlich besser visuell gestalten oder ?“ Rule: one line per entry, no lines between entries of a short list. Hit list and menu changed, seen and accepted on 2026-12-28.
- 2026-12-28, action menu: „auch das annotations tooltip kann man vl besser machen? aklss usn das mal durchdenken“ Rule: none for menus so far. The named columns were shown as a draft and accepted on 2026-12-28.
- 2026-12-28, proposals in the text view: „sollt eman hier nicht einheitlich mit farebna rbeiten“ and „warum sit alel sgleich? sidn das alles dei gleicehn annotationen?“ Rule: none for marks so far. One colour for each kind, from the proposal to the linked mark, was shown as a draft, and the operator asked on the same day to finish it.
- 2026-12-28, name of the proposals: „was ist KI? das ist definitorisch sehr schlecht“ Rule: name what is meant. The interface says „Vorschläge“, and the card names the producer. Changed on 2026-12-28.
