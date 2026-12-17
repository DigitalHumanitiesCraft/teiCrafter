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
updated: 2026-12-17
language: en
topics: ["[[Interface Design]]", "[[TEI XML]]"]
related: [project, specification, architecture, testing]
---

# teiCrafter Design

This document describes the interface of the editor core under `docs/core/`, which came from the SZD editor at commit `2db102b` and was redesigned in its header, tooltips, icons and document list. Its texts come from `docs/core/labels/en.json` and `de.json` (TC-EDN-07). Interface terms below are quoted in English, and the German interface shows the text under the same key, while the quotes of the operator stay as spoken. A control whose slot the edition leaves out is hidden ([edition contract](architecture.md#edition-contract)).

## Design attitude

Source and facsimile are the content, and everything else is a control serving them. A state that changes what the person may do next, such as a malformed document or an outdated validation, stays visible where it applies until its cause is resolved. Each control is named after its function, and an action that cannot work in the current state is disabled with its reason. Colour supports meaning and never carries it alone. Red is kept for states that endanger the document. The visual identity is provisional, a neutral surface with a blue and orange pair for XML highlighting.

Of the principles of the frozen application, these hold for the core ([session decision](project.md#decisions-of-the-session)).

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

- The header is a bar in TEI blue, the same in every edition and on the start page. The wordmark `<teiCrafter>` on the left leads to the start page of teiCrafter, and on a narrow screen it gives its room to the title while a document is open. The header shows one title, the title of the open document, which is also the button that switches documents, and its tooltip and accessible description name the shelfmark where the edition takes one out of the title. Without a document the button names the editor of the edition, and where that name repeats the wordmark it is hidden, only read out and left out of the order of the Tab key, because the start page offers the list. Beside it stand the open work with its count and F8, the working state as a badge with its reason, the accept button only in the ready state, and the tools for actions, proposals, the editor code and saving. The controls lie in the blue with white text, the accept button takes the yellow of the wordmark, unsaved work shows a yellow edge and a yellow dot, and only an error breaks with the bar in white with red text. Text keeps at least 4.5:1, and the edges of controls, the unsaved dot and the focus ring keep 3:1 against what they stand on in both schemes, measured by a browser case.
- The text pane has the segmented control XML and Text, the check buttons for well-formedness and validation that show their state and lead to the error, the line comparison since the last save, where the edition names project rules with phases on request an icon button that opens their dialog with the choice of phase and the findings by severity, rule, line and message, where the edition names the identifier of a passage a narrow search field with its label as placeholder that offers the values of the document and goes to the one typed on Enter, where the edition names a stand-off apparatus a button with its label that opens the dialog of the entries at the caret or selection, with their types and texts and the form of a new entry, one button for the font size whose small panel holds smaller, 100 % and larger, where the edition folds attributes in the XML view the switch “Show IDs”, which unfolds every `#` marker that stands for the folded attributes of an element, line wrapping and, in the text view, the layout of lines or flowing text. One status line below the editor carries messages, and without a document a message, such as the reason a file was refused, stands on the start page.
- Where the edition shows a register in the right column, a segmented control Facsimile and Register at the start of the bar of that column switches between the two, and the browser remembers the choice. The register shows a search, a filter by kind and the entries in one scrolling list, each with its name, a quiet line with kind and identifier and the number of references at the end of the line, a row without a reference disabled. The identifiers the document names without an entry stand first under a heading of their own. One status line below says which file is read and whether new entries wait for the next save, beside the button that opens the register file of the computer. In the dialog of a reference a link below the search opens the form of a new entry in place.
- The facsimile pane has page, zoom, rotation and hiding, an icon button left of hiding that loads another facsimile from an http or https address, and the caret moves the facsimile to the page of the preceding page break. Where the edition names zones, they stand over the image as thin outlines, the zones of the lines of the selection filled and with a wider outline, and a click on a zone puts the caret on its line or says that several lines name it.
- Marking text opens the action menu below the selection, also by Ctrl+. or F8, with arrow keys over the enabled entries, Enter and Escape, and puts first the action the selection calls for. Opened from the keyboard, the menu holds the focus itself until the patterns have answered, so Enter applies nothing unsuggested, and then the focus moves to the suggestion or the first enabled entry. An open menu closes the card of a mark and keeps it closed. The menu shows no key letters, and the key of an action stands in its tooltip and works while the menu has the focus. Parts of the text that replace a whole paragraph form a group of their own, shown only when the selection is such a paragraph, and the last entry offers any other element of the schema where the edition allows it. An action whose attributes ask for a value opens one dialog, titled with the label of the action, which shows the marked text, one editor per attribute and a preview of the markup.
- The menu names the elements around the selection in a group of their own after the actions, each with its label and its present value or the words for none, so that “Stanza” wraps and “Stanza: abab” changes. They open from the caret by Ctrl+. and never from a click alone, because a click while reading asks for nothing.
- The text view shows the body in a reading measure without tags. Marks of persons, places, organisations, dates, deletions, additions and uncertain readings differ in line style as well as colour, and every other mark has a grey dotted line. A mark that lacks a required value turns grey and wavy over the line of its kind, deletions and uncertain readings included. A mark carries its element and the id of its registry entry, so an edition can draw one kind its own way. A mark opens a card that names the values of the attributes its registry entry knows and the required one that is missing, with Change and Remove, and inside nested marks the card of the innermost leads to the enclosing one. Open deletions and additions are drawn in their meaning instead of their marker characters. An edit that would cut hidden markup is refused in place with a message that says why. An edition that sets the manuscript layout gets, in the layout by lines, the line numbers in a quiet margin left of the text, a header line labelled in italics in place of its number, and each column break as a quiet italic label on a line of its own above the column. A screen reader does not read the numbers out. Under the word model a word element without text, such as an empty part of a contraction, is a small box whose tooltip names its attributes. A selection over several cells of a row, in either view and also one made with the pointer, is answered at once in the status line with the reason, because a mark stands wholly in one cell. A document opened with companion documents shows a switch of file names above the XML view, the document first, each companion with its role as tooltip, and the chosen companion takes the place of the XML view in the same look. The text view, the checks and the facsimile stay those of the document.
- The document list is a modal dialog with a search field, a state filter, collection chips and per collection a count line, and each entry shows title, identifier and pages with its state as an icon. Where search and filters leave no document, the list says so. Where the edition offers a folder, a button “Folder” beside “File from computer” opens one, its documents stand as collections before those of the index, and one muted status line below the filters says while they are read and which files could not be read.
- Proposals stand over the unchanged text and are decided one by one on a card, Enter accepts, Delete rejects and “Change” opens the dialog of the action.
- The editor code is asked for at the first save or acceptance, and not on opening.
- Wherever the editor proposes or computes a value, an (i) beside it opens a short text that says how, for the reading of a date, the register and authority search, the suggestion of the menu, the open spots, the check and the proposals.
- A reference search lists its results with one quiet line of facts per hit, shown in full on hover, focus or choice, names a search without a hit in one sentence, and says why nothing was searched when only ignored words remain.
- The footer holds the links the edition gives, the overview of the keyboard shortcuts and, where the edition gives one, its logo. The overview also names the way out of the editor, Escape and then Tab, because Tab indents in the XML view and does nothing in the text view.
- On a small touch screen a document opens for reading only, because saving in place needs a desktop browser.
- Questions that protect work, opening another document over unsaved work and overwriting a file changed on disk, put the safe choice first with the focus on it.

## Operator feedback

The operator's words of 2026-12-16 on the redesigned interface, each with the rule it maps to. Each rule of this table is built and closed.

| Quote | Rule |
| --- | --- |
| „Ich möchte keinen Titel und dann einen Untertitel haben.“ | The header shows one title, which also switches documents |
| „Sind die Tooltips wirklich perfekt?“ | One tooltip system, first line the action and its key, second line the state |
| „text makierwn um ihn zu annotieren muss da stehen?“ | No permanent instruction in the interface |
| „das ist sehr dicht oder?“ | The document list on phones is thinned out |
| „Das heißt, die Handyversion sollte wahrscheinlich einfach nur eine Leseversion sein.“ | A reading version on small touch screens, accepted by the operator |

### After the first use of the separated core, 2026-12-16

The operator opened a letter, marked a salutation and a date and accepted the look of the interface („Finde ich, das User Interface, ehrlich gesagt, schön.“).

- „Im Impressum oder im Footer unten soll auf jeden Fall das DH-Craft-Logo sein, das bunte, und auch der Link zum GitHub-Repository mit dem GitHub-Icon.“ The footer takes its links, logo and imprint from the edition in the slot `footer`, and the example and the SZD edition give the coloured logo, the GitHub link with its icon and the imprint. Status: done, checked on screenshots.
- „einheitliche footer und header!“ (2026-12-16, for the start page and the editor). Both carry the blue bar with `<teiCrafter>` on the left, in the editor followed by the title of the open document, and the same footer. Without a document the editor hides a title that repeats the name of the wordmark, keeps it for screen readers and takes the switcher out of the order of the Tab key, since the start page offers the list. This reverses the earlier rule that the name of an empty editor stays a visible button. Status: built, the reversal awaits the operator.
- „die buttons oben köntnen auch noch besser itnegriert werden. also dei dei einen blauen hitnergrudn haben oder?“ The buttons in the header lie in the blue of the bar with white text, and only an error breaks with the bar. Contrast is measured in both schemes by a browser case. Status: built, awaits the operator.
- „TEI-XML --> immer TEI XML“ The term is written without a hyphen in every text. Status: fixed.
- On the start page (2026-12-16): „der sceenshot kann nmoch optimeirt werden“, „heir rechts oben sit githbu zu viel“, „heir mehr vond er breite nutzen. der promp kann doch komapkter sein oder udn generischer?“ and the question whether the sections on trying the editor and on the preview are needed. The picture shows an annotated letter in the colours of the reader's scheme, the header holds no second link to the repository, text and prompt stand side by side, the prompt is short and leaves its details to the [guide](../guide.md#how-the-agent-works-with-you), and both sections are gone. The pill in the header leads to the README, which says what the preview is and where feedback belongs. Status: fixed.
- „ich denek wir könen es noch visuell udn vom design udn platz udn text optimieren“ (2026-12-16, for the start page on a wide screen). Text and picture stand side by side from 68rem, the content, header and footer share one width of at most 98rem, the text above the picture is shorter, and the prompt stands beside three numbered steps. Status: built, awaits the operator.
- „das ist ein schlechter text. wie kann man den sachlicher und präziser und klarer machen?“, „ein editor kann nicht sprechen“ and the remark that an AI agent runs in an AI harness (2026-12-17, on the start page, spelling corrected). The opening says only what holds for every editor. What an edition decides, and what a coding agent is, stands in the section on adapting. Status: built, released for publication by the operator on 2026-12-17.
- The facsimile does not belong in the opening, because each edition decides whether it has page images (2026-12-17, paraphrase). Page images, registers, schema and language are named as decisions of the edition. Status: built, released for publication by the operator on 2026-12-17.
- The operator approved a new picture of the start page that shows marking (2026-12-17, paraphrase). It shows a selected passage with the open menu, on a narrow screen without the facsimile, and text and picture begin at the same height. Status: built, released for publication by the operator on 2026-12-17.
- „müsste ich nicht auch beliebige Elemente hinzufügen können?“ Beside the set of the edition, the menu offers any element of the schema and checks before writing whether it may stand there (TC-EDT-11). Status: done.
- „sowas soll in einem tool tips stehen oder mit einem (i) icon klar gemacht werden damit user:innen das immer verstehen, wie das zustande kommt. auch beim datum!“ Wherever the editor proposes or computes a value, an (i) beside it explains how (TC-NFR-06). Status: done.
- Place and date, salutation, closing formula and signature belong to the set of the SZD edition (paraphrase, the operator agreed to the proposal). The registry describes them as parts that replace a paragraph inside `opener` or `closer` (TC-EDT-12). Status: done.
- „"Anderes Faksimile laden" könne auch ein icon mit toolt ip sein oder so?“ The other facsimile is an icon with a tooltip in the toolbar of the facsimile. Status: done.
- „das nimtm eigentlich viel ein. oder? das ann mn optimieren?“ One button for the font size opens a small panel with the three old controls. Status: done.
- „udn wie funktinieren dei tastatur short cuts?“ The editor explains its keyboard shortcuts in one place, an overview opened from the footer (TC-NFR-07). Status: done.
- From the operator's recording of building an edition from the guide (2026-12-16): „eher unübersichtlich“ on the results of the GND search. Each hit shows its name and one quiet line of facts, which opens in full on hover, focus or choice. Status: built, not compared with a live search of the service.
- From the same recording: „Wäre noch gut hier ein Feedback zu bekommen“ on a search without a hit. One sentence names the search without a hit, and an authority search whose query keeps only ignored words says that nothing was searched. Status: done.
- From the same recording, on the date form: the word „teilweise“ in the choice „Genau oder teilweise“ was not understood. The choice reads „Tag, Monat oder Jahr“, in English Day, month or year. Status: done.
- „ich möchte auch leere neue tei xml anlegen können. also so eien grundstruktur.“ The documents dialog creates a new document from a template of the edition. Status: done.
- „weil ich will ja auch ein .txt reinalden könenn udn darasu ein tei xml machen.“ Opening a text file makes a new document from the template by fixed rules for lines, paragraphs and pages. This decides the open question on the starter of TC-NFR-03. Status: done.
- „wenn ich ein <p> anlege soll es autoamtisch das schließende auch gleich angelegt werden?“ Decided: yes, where no text follows on the line ([TC-FID-04](specification.md)). Status: done.

## Requirements carried over from the SZD editor

The operator gave these requirements on 2026-10-30 to the SZD editor, whose `knowledge/design.md` at commit `2db102b` keeps the full quotes. They apply to the interface of the core because it is that interface, and this section is their one home. Each status was read again in the code of version 0.2.0 on 2026-12-16.

### Documents dialog, 2026-10-30

The operator found the dialog too full and asked that it explain itself, unify its wording and suit another project with other collections and counts.

- The state icon stands beside title and meta line, each state is named in words beside its icon and in the accessible name of the icon, accepted has an icon of its own, and a draft carries none. Status: done.
- The count line of a collection names accepted documents and documents with open work only where there are any. Status: done.
- The interface says „Sammlungen“, and the chip „+ Weitere Collections einrichten“ is gone. The word comes from the labels of the core, and an edition replaces it through the slot `labels`. Status: done.
- The sort order is not visible. Status: open.
- Document date and last edit in the meta line, which carries shelf mark and pages. Status: open.

### Text view action menu, 2026-10-30

The operator did not understand the key letters beside the actions („Ich verstehe das P, O, D, S, U und E nicht.“).

- The visible key letters go. The key of an action stands in its tooltip and in the actions dialog. Status: done.
- The menu stays on one line. It wraps onto further lines where the width does not suffice, and the entry „more“ that the operator named for that case is not built. Status: open.
- Actions with an icon show it, among them deletion, addition and uncertainty, and text serves where an icon does not explain itself. Status: done.
- A selection that starts or ends inside a word snaps to word boundaries before actions are offered, or the menu only explains. Which of the two is undecided. Status: open.

### Actions dialog, 2026-10-30

The operator confirmed the mapping of Person to `persName`, Ort to `placeName`, Datum to `date`, Streichung to `del`, Unsicher to `unclear` and Ergänzung to `add`.

- The list shows the marker in words. Status: done.
- The key column carries the heading „Taste“, in English Key. Status: done.
- An icon column for the actions. Status: done.
- The explanatory paragraph is two short sentences. Status: done.
- A validation against TEI All constrains almost nothing and is to say so plainly while it is the only schema. The dialog says so under a fallback schema. Status: done.
- Saving writes to the configured location once a folder is chosen; before that the button names the download of the registry file. Status: done.
- The attributes that editions usually need, `add/@place`, `del/@rend`, `unclear/@reason` and the normalisation of dates, are editorial rules of an edition and undecided. Status: with the edition.
