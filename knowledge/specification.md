---
title: teiCrafter Specification
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Specification
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/specification
status: active
created: 2026-02-05
updated: 2026-12-21
language: en
topics: ["[[Requirements Engineering]]", "[[TEI XML]]", "[[Decision Records]]"]
related: [project, data, architecture, design, testing, derivation, plan, journal]
---

# teiCrafter Specification

This document specifies the editor core under [`docs/core/`](architecture.md#layout-of-the-core). Its purpose, scope and completion criteria live in [project.md](project.md), its internal design in [architecture.md](architecture.md), and its work order in [plan.md](plan.md). Explicit boundaries stand under [Not part of version 1.0](#not-part-of-version-10) and [Known deviations](#known-deviations).

## Requirements of the core

Each requirement carries a stable identifier and a descriptive title. Identifiers remain bound to their requirement across edits and withdrawals. Acceptance conditions stand with the requirement where fixed, and otherwise with the corresponding check in [plan.md](plan.md). Terms follow the [conceptual model](architecture.md#conceptual-model), and edition slots are defined in [`docs/core/edition.schema.json`](../docs/core/edition.schema.json) ([edition contract](architecture.md#edition-contract)).

Requirements in fidelity, saving and trust boundaries are met only when a named check fails on a deliberately planted fault. Other areas require a check naming the requirement identifier. Coverage of `docs/core/` as a whole is not yet established by an automated trace, and unmet items stand under [Known deviations](#known-deviations).

These requirements originate from operator decisions and LLM-agent reviews of the three edition editors. Requirements added or extended for the Wenzelsbibel (`TC-EDT-03`, `TC-EDT-14` to `TC-EDT-19`, `TC-SAV-08`, `TC-SAV-09`, `TC-VAL-02`, `TC-VAL-03`, `TC-VAL-07`, `TC-FAC-03`, `TC-FAC-04`, `TC-REG-03`, `TC-REG-04`) stem from an LLM-agent comparison of its editor with the core. No edition team has yet stated a core requirement directly.

### Fidelity

#### TC-FID-01 Unchanged bytes

Opening and saving a UTF-8 TEI file without an edit must produce byte-identical output, preserving any byte order mark, line endings, final line break, character references, attribute quoting and empty-element syntax. Accepted when an independent external program compares bytes over the [public corpus](#public-corpus) and fails on a planted normalisation.

#### TC-FID-02 Minimal edit difference

After an edit, the saved file may differ from the opened file only at the intended edit locations, leaving unchanged decoded text byte-identical. Accepted when every operation on a hostile corpus (including tags inside comments and markup inside attribute values) matches an expected file authored from the operation specification rather than its code.

#### TC-FID-03 Refused encodings and invalid characters

Non-UTF-8 files (including UTF-16 and UTF-32 with or without a byte order mark) are refused before editing with a message naming the detected encoding where possible. Files containing a NUL byte are refused because XML forbids NUL and it indicates a wide encoding without a byte order mark. Text containing a lone surrogate is never encoded or written.

#### TC-FID-04 Deliberate edits only

Typing inserts only the typed characters, with no automatic bracket completion or reindentation, and invisible characters such as zero-width and bidirectional controls remain visible.

- In the XML view, typing a start tag or `</` completes the matching end tag as its own undo step only when no text follows on the same line (operator decision, 2026-12-16). Editions disable this via `xmlView.completeEndTags: false`.
- Typing the full end tag immediately before a completed end tag steps over the completion so the tag appears once. Typing a name and `>` immediately after a `</` completion replaces the completed name, even after deleting or mistyping the completion.
- Pressing Enter is an explicit exception because the user sees and can undo its effect, inserting the editor's computed line separator and indentation in the XML view and the edition's line-break element in the text view.

#### TC-FID-05 Single strict opening path

Every entry point (file picker, document list, address parameter, drag-and-drop) routes through the same strict opening path.

- A dropped file is never inserted into the open document, opens only when its extension matches the picker filter, and is refused with a reason while a dialog is open or a save is running.
- Input beginning as an HTML page is refused on every entry point.

#### TC-FID-06 Preserved line endings inside edits

Wrapping or unwrapping a selection writes only point tag changes and leaves all line endings inside the selection untouched.

### Editing

#### TC-EDT-01 Unified editor state

The XML source view and the markup-free text view present a single editor state with one shared undo history, so an edit in either view is one edit.

#### TC-EDT-02 Registry-driven actions

Annotation actions come from the edition's action registry, are validated when the edition loads, and are offered only where the edition's schema permits the target element.

#### TC-EDT-03 Selections across markup

An action may wrap a passage in which every contained element is complete, inserting only the start and end tags while preserving every byte between them.

- Comments, processing instructions and CDATA sections count as complete, and CDATA text counts as character data. A passage must contain non-whitespace character data, so a selection of only a line break, anchor or empty word is refused as empty.
- Selection boundaries separated from text only by tags shift first inward over boundary-adjacent tags (leaving whitespace between an inward-shifted boundary and the next element outside) and then outward over tags of any element still cut, without ever crossing text or landing inside a character or entity reference.
- A selection that still cuts an element, contains an unmatched end tag, or spans a text-view block, cell, page break or column break is refused with a reason naming the element or mismatch.
- A passage containing markup must lie within the text view's displayed region (excluding a `body` inside `teiHeader` or `floatingText`), and unreadable source up to the end of that region is refused with the reading error.
- Wrapping a passage that holds markup beyond the line-break element requires prior schema approval in the worker. On timeout, the dialog states the reason and offers writing without the check while retaining marker-replaced text. When no schema check is available, nothing is written. After a checked wrap, the caret stands after the new element.
- Partial passage writes (such as the date slice offered by the date editor) follow the same rule and are named as drawn. Replaced marker syntax may contain no markup or partial reference, and its remaining text must hold character data.
- An edition may restrict permitted passage markup via the `passages` slot in [`docs/core/edition.schema.json`](../docs/core/edition.schema.json). Any disallowed markup is refused with the allowed list even when cutting an element, while root, block and schema checks still apply. The SZD test edition permits only its line-break element.
- Accepted when wrapping two complete elements under a test edition yields the expected file (`test/unit/passages.test.mjs`, `test/browser/passages.test.mjs`).

#### TC-EDT-04 Positions

Withdrawn as a requirement. The rule on coordinate systems belongs to [architecture.md](architecture.md#editor-state-and-positions).

#### TC-EDT-05 Text roles

An edition assigns each element a text role (`block`, `break`, `cell`, `mark`, `hidden` or `inline`).

- By default in the core, `table` and `row` are blocks and `cell` is a cell, so tables need no per-edition setup.
- Cells of a row appear on one line with a visible separator. Typing, deleting, wrapping across a separator, writing between cells, or inserting a line break inside a cell (via Enter or paste) is refused or kept as source with a message.
- An empty cell renders as a box, and `<cell></cell>` accepts typed text. Adding or removing cells or rows belongs to the XML view.
- An edition declares which child of a `choice` element is shown while protecting the other like hidden markup.
- Accepted when a table fixture renders separated cells and refuses typing across separators, and a `choice` fixture displays one child while refusing removal of the other.

#### TC-EDT-06 Attribute kinds

Each attribute rule in the action registry declares a kind (`text`, `list`, `reference`, `date` or `number`), and the mark card edits and validates the value with that kind's editor before writing. Accepted when a `number` attribute refuses values outside `teidata.numeric` and a `reference` attribute offers its register entries.

#### TC-EDT-07 Attributes of any mark

Registry entries match marks by element name and optional fixed attribute values (most specific match wins), covering both newly created marks and existing marks in the file.

- The mark card reads and edits attributes of every mark, including marks whose actions wrap without prompting.
- Placing the caret inside nested marks opens the innermost mark with navigation to enclosing marks.
- A mark whose `xml:id` is referenced within the document cannot be removed from the mark card.
- Accepted when an attribute on an existing fixture mark is edited in the text view under a test registry whose action wraps without prompting.

#### TC-EDT-08 Dates

A `date` attribute accepts calendar-valid `YYYY`, `YYYY-MM` and `YYYY-MM-DD` values through the date value editor.

- Completing an incomplete date from the document date is an edition opt-in feature.
- Without a document date, a day-only selection takes month and year from the nearest preceding `@when` with both, names that date and its source text in the dialog, and marks the value as a low-certainty proposal.
- Accepted when a `date` attribute refuses non-existent dates such as `1935-13` and writes valid ones.

#### TC-EDT-09 Direction and joined elements

A block derives its writing direction from `xml:lang` or `dir` and the Unicode bidirectional algorithm, arrow keys move visually, and elements are joined according to `@join` where the edition enables it. Accepted when a right-to-left fixture aligns right and omits the space before a punctuation element with `@join`.

#### TC-EDT-10 Front and back

The text view displays the document's `text` together with `front` and `back`, unless the edition restricts it to a single part. Setting `textView.root: "text"` renders and edits `front`, `body` and `back` as structural sections, while the default `textView.root` remains `"body"`. Accepted when a fixture with `front` and `back` displays and edits both.

#### TC-EDT-11 Further element

Alongside registry actions, the action menu offers any element from the edition's schema using schema names and descriptions, behaving like any other mark unless disabled via `otherElements: false`.

- Before writing, the changed document is checked against the schema in the worker within its time limit while the status line reports the running check.
- A mark introducing an error is refused with a message naming the parent and, where available from the schema, valid placements. A timeout reports the lack of answer and leaves the choice to the user.
- Accepted by `test/browser/other-element.test.mjs`.

#### TC-EDT-12 Parts of a text

A registry entry with `replaces` and `within` converts a selection covering the entire text of one paragraph into a structural part inside its parent (creating or joining an adjacent parent, such as a salutation inside `opener`), without encoding any genre in the core.

- Only tags change in one undo step, validated against the schema before writing. Partial selections or invalid orders are refused with reasons, and an order refusal states the valid marking order from front and back of the registry.
- Removing the part restores the paragraph and removes an empty parent.
- Accepted by `TC-PRT-01` to `TC-PRT-04` in `test/browser/parts.test.mjs`.

#### TC-EDT-13 Attributes of enclosing elements

From the caret or a selection, the action menu offers the innermost enclosing non-mark element for each enabled registry entry that lists attributes, displaying its current value.

- Choosing an entry opens the single dialog, updates only the start tag in one undo step, and writes nothing when unchanged.
- An entry with `wraps: false` applies solely to enclosing elements and is never written by selection wrapping or proposals.
- An unmarkable selection still explains why while keeping enclosing elements reachable from the keyboard. A plain click never opens the menu.
- Accepted when setting, editing and removing attributes on a stanza and a table row (selected across cells in a CRLF file) modifies only the target tag.

#### TC-EDT-14 Manuscript layout

An edition may configure manuscript layout rendering in the text view via [`docs/core/edition.schema.json`](../docs/core/edition.schema.json). Without those settings, rendering is unchanged.

- Column breaks render as standalone line dividers and are removable like page breaks. Page and column dividers use edition templates with the break's `@n`, the page's `@n` and the column letter within the page.
- In line-by-line layout, each line-break element displays a margin line number that restarts at page breaks, column breaks or never as configured. Lines inside elements marked as headers by an edition attribute value show a label instead and are excluded from numbering. Flowing layout draws no line numbers.
- Margin numbers and labels are non-document chrome, excluded from copying, quoting and edit comparisons, without affecting caret placement or typing.
- Accepted by `test/unit/textview-layout.test.mjs` and `test/browser/manuscript-layout.test.mjs` on `test/editions/manuscript/` (where the header line "VORREDE" is labelled "Kopfzeile" and numbering restarts at 1 in the second column and on the verso).

#### TC-EDT-15 Companion documents

An edition may declare companion document roles by root element local name via [`docs/core/edition.schema.json`](../docs/core/edition.schema.json), linking a main document to companions such as facsimiles or apparatus through `xi:include`. Without the slot, a single file opens and includes remain plain text.

- Only bare file names in the XInclude namespace without `xpointer` and with `parse="xml"` (or omitted) resolve as companions. Any other include form is reported as unresolved.
- Companions open alongside the main document when selected or dropped together, or when located beside it on the site (for list or address-parameter opens) or in an opened folder (TC-EDT-17). Among multiple files opened together, the main document is the one that includes others and is included by none. Missing, unroled or unreferenced files are reported on open.
- Main document and companions share one editor state and one undo history. An XML-view switcher displays each companion in its own view, while navigation to a main-document location (next open spot, facsimile page) returns to the main document. Typing at one spot in a companion coalesces into one undo step, and companion edits mark the document changed.
- Every companion preserves its line endings and obeys UTF-8 encoding rules (TC-FID-03).
- Cross-file checks treat the document set as one unit, reporting duplicate companion includes, `xml:id` values declared across multiple files, and companion pointers (`@corresp`, `@target` and similar TEI pointer attributes) targeting undeclared identifiers as open work, with a notice that an interrupted multi-file save can leave dangling pointers (TC-SAV-08).
- Accepted by `test/unit/companions.test.mjs` and `test/browser/companions.test.mjs` on `test/editions/codex/`.

#### TC-EDT-16 Going to a passage

An edition may configure a passage target (element, identifying attribute, label and citation parser) via [`docs/core/edition.schema.json`](../docs/core/edition.schema.json). Without the slot, no toolbar field appears.

- A toolbar field in the text pane lists document values and moves the caret to the first text character of the matching element in either view, transferring focus to the text without modifying bytes. Optional `goTo.includeUnidentified` also offers passage elements lacking the identifying attribute by their source line number.
- Missing values are reported, duplicate values jump to the first match while reporting the count, and matches are located via the scanner so tags in comments or attribute values are ignored.
- Accepted by `test/unit/goto.test.mjs` and `test/browser/goto.test.mjs` on `test/editions/books/`.

#### TC-EDT-17 Documents of an opened folder

An edition may enable opening a local folder in the document list via [`docs/core/edition.schema.json`](../docs/core/edition.schema.json). Without the slot, no folder control is offered, and the reading version offers no folder.

- If the folder contains the edition's named document index, that index supplies collections, order and titles (reporting missing files). Otherwise every top-level XML file except companions is listed.
- Folder documents precede served-index entries. A folder document sharing a literal path (without resolving `..`) with a served-index entry replaces it once (if the served entry was already open, the folder entry is not marked open until reopened from the folder). Each entry shows its working state and open spots as read when the folder opened (later disk changes update only the open document and files saved from the editor).
- Folder documents open through the strict opening path together with companions located beside them. With File System Access, the folder opens with upfront write permission (TC-SEC-04) for in-place saves. Without it, a file input reads the folder, saves download locally, and list entries retain their initial snapshot.
- Accepted by `test/browser/folder.test.mjs` on `test/editions/books/` (with and without index, opening, in-place saving and slot absence).

#### TC-EDT-18 Word model

An edition encoding every word as an element configures the `words`, `textView` and `xmlView.fold` slots in [`docs/core/edition.schema.json`](../docs/core/edition.schema.json) so the text view operates on words. Without `words`, editing behaves as standard.

- Typing or deleting inside a word updates its text and every reading attribute whose previous value equalled the old word text, preserving file quoting in one undo step without altering other bytes. Typing outside a word, typing a space at a word edge, editing across two words, or deleting a word's last character is refused with a reason.
- Typing a space inside a word splits it into two elements copying attributes in order and setting each part's text as its reading. A reading diverging from the word text refuses the split, except attributes listed in `words.splitReset`, which reset to each split part's own text even when diverging beforehand. If the word carries an `xml:id`, the edition's ID function assigns the second part's ID using the original ID, preceding line-break attributes, all document `xml:id` values, text and reserved indices, refusing the split if no free ID can be guaranteed.
- Reserved indices load once on document open from the JSON file named in `words.reserved` (from the site folder, opened folder per TC-EDT-17, or chosen alongside a local/dropped file), restricted to objects mapping names to non-negative integers or lists thereof up to 4 MiB. Missing, oversized, malformed or non-matching files pass `reserved: null` and explain why when a split is refused.
- Backspace at a word start or Delete at a word end joins adjacent words, absorbing one intervening line break and joining reading and `words.splitReset` attributes. Joining is refused when punctuation, text, comments, other elements or multiple line breaks intervene, when only the second word has a reading, when the second word has an unshared attribute value, or when the document points to the second word's `xml:id`. Across block boundaries, the keys retain standard behaviour.
- Deleting whole-word selections removes each selected unit individually with its surrounding whitespace so intervening comments and line breaks stay intact, and refuses deletions that remove a kept element, part of a word, or a non-block container's sole word. Word-wise delete commands (`Mod-Backspace`, `Mod-Delete`) delete only within the current word's plain text and refuse when reaching past one word, while `Tab` and `Shift-Tab` explain that indentation belongs to the XML view and `Escape`, then `Tab` leaves the text.
- Pressing Enter at a word edge inserts the line-break element before or after the word, absorbing the space between words on the same source line. Inside a word, Enter inserts the configured in-word break attribute (such as `break="no"`) or, with `words.breakInside: true`, a bare line-break element, refusing when none is configured or adjacent to an existing in-word break. Under `textView.enterWrites: "element"` (with or without the `words` slot), Enter and pasted line breaks inside words write only the line-break element with no source newline or indentation, and `textView.writeEmpty: "as-file"` matches the file's empty-element form.
- Pointer and keyboard selections snap to whole words in both forward and backward drags (replacing word text on overtype and wrapping around the element), while search matches stay exact. Non-arrow caret placement strictly before the first word (such as on leading page or column dividers or via `Ctrl+Home`) rests outside the first word rather than clamping into it. A word's reading is edited via the TC-EDT-13 dialog (applying on Enter and cancelling on Escape), and optional `words.field` provides a toolbar input that edits one configured attribute of the active word in one undoable step, stays keyboard-focusable with `aria-disabled`, a tooltip and a status reason when inactive, and uses two-step `Escape` (first press reverts unapplied text, second returns focus to the editor). Empty word elements render as tooltip-bearing boxes selectable with Shift+arrow, edited via the same dialog, and protected against adjacent Backspace/Delete.
- In line-by-line layout, clicking a line number or pressing Shift+Home/Shift+End inside a line selects the full manuscript line from its line break to the next break or block end, even across word interiors, without extending an existing selection.
- Attributes listed in `xmlView.fold` fold into a tooltip marker (`#`, clicked by pointer or revealed via keyboard caret inside the tag) for tags up to 64 KB beyond the viewport. A toggle unfolds all, while the caret's element, its pointer targets and covering stand-off apparatus anchors around the caret always stay unfolded. Folding is display-only, and user edits that would delete a folded attribute are refused until unfolded (undo/redo, Alt+arrow line moves and search replacements pass).
- Where configured, `@join` controls inter-element spacing in flowing text.
- Accepted by `test/unit/words.test.mjs` and `test/browser/words.test.mjs` on `test/editions/words/` (`@lemma`) and by the absence case in the SZD edition.

#### TC-EDT-19 Stand-off apparatus

An edition may declare a stand-off apparatus in the `apparatus` slot of [`docs/core/edition.schema.json`](../docs/core/edition.schema.json), with anchors in the open document and entries in either the open document or a named companion (TC-EDT-15). Without the slot, no apparatus UI appears.

- For the caret or selection, the editor lists every covering entry (nested and crossing, outside-in) with its type and texts, treating anchors inside words like any other. An entry pointing via `@sameAs` displays the target entry's texts (listed after it if rangeless), and neither text is editable from the dialog.
- Missing or duplicate anchor targets, reversed ranges, dangling `@sameAs` references, and missing or unlisted types are reported as findings without automatic repair (cross-file missing targets remain in the cross-file check).
- Creating an entry inserts unique-ID anchors at both selection ends (moving boundaries over cut tags per TC-EDT-03, never inside the entry container, matching the first anchor's form or configured form) and appends the entry after the last container entry using its indentation (or configured indentation) and the file's predominant line separator, all in one undo step across files. Empty texts are written only when required or configured. When `word` is configured, ranges expand to whole words with anchors outside word elements. Otherwise anchors sit at passage ends (and word-model editions list the anchor element in `keep`). Ranges may span breaks, marks, running heads and other anchors, and may cross other entries.
- Markup-free entry text is edited by diff to preserve unchanged slices and character references, refusing changes too large to align.
- Deleting an entry removes it with its preceding whitespace and any unreferenced empty anchors in one undo step, leaving content-bearing anchors intact and refusing deletion while another entry references it via `@sameAs`.
- Accepted by `test/unit/apparatus.test.mjs` and `test/browser/apparatus.test.mjs` on `test/editions/codex/` (`listApp/app` in a companion) and `test/editions/apparatus/` (`noteGrp` with `@target` and `@targetEnd` in the same file).

### Saving and working state

#### TC-SAV-01 Saving in every state

A file remains savable in every working state, including when not well-formed, while the working state displays what has been checked.

#### TC-SAV-02 Nothing to save

Saving text identical to the opened or last saved version writes nothing and reports that state. An editor record is added only alongside a text change (including an explicit acceptance). A document without an existing file handle (from the document list or address parameter) can be saved unchanged as a new file without an editor record.

#### TC-SAV-03 Check before the write

All programmatic edits (editor record, role declaration, acceptance, acceptance withdrawal) pass a single pre-write check before bytes reach disk.

- The check verifies that the text encodes cleanly, that previously well-formed text remains well-formed, and that an independent parser resolves every identifier referenced by a new record exactly once.
- Save edits are planned off the text and enter the editor state only after the write succeeds and only if the editor text still matches the planned snapshot (regardless of selection or focus changes), so refused or failed saves leave editor text and acceptance memory untouched.
- A failing programmatic edit is isolated and dropped with its reason while other valid edits and user text still save, naming the omitted record.
- Acceptance and accepted-proposal role declarations run the same check when triggered. Acceptance withdrawal modifies one attribute without referencing identifiers, so it does not require well-formedness.
- Records referencing identifiers are written only when the parser can read the text. On malformed text, they are omitted while user text saves, with a notice that the record will follow on the next well-formed save.

#### TC-SAV-04 Truthful acceptance state

An acceptance failing its pre-write check is never written. The editor retains the accepted state until a new acceptance or document open, and every save whose text still claims acceptance while differing from the accepted text withdraws it, including after undo. An unwritable withdrawal is displayed continuously in the working state as a contradiction between state and text and is never ignored silently.

#### TC-SAV-05 Verified read-back

A file counts as saved only after the write stream closes and the bytes read back match the encoded bytes.

- A browser download is reported as handed to the browser, leaves the document marked unsaved, and applies save edits to the editor at handover so the editor matches the downloaded file.
- If closing or read-back times out or mismatches, the file enters an unknown state warning that bytes may have been written. Every subsequent save prompts with that cause (even for unchanged text or unchanged modification time) and overwrites only on explicit confirmation. Only a confirmed write or opening a document clears this state.

#### TC-SAV-06 Overwrite protection

Before writing, the editor compares the file on disk against the last read version and overwrites an externally modified file only on explicit user confirmation.

#### TC-SAV-07 Visible failures and time limits

Every failure on the save path, inside a worker or in an unhandled promise reaches the status area with its cause, and every save-path step completes within a time limit with a message.

#### TC-SAV-08 Atomic-intent multi-file save

A document with companions saves as one coordinated operation over its files.

- Only files differing from their last read or written state are written (including the main document when a companion edit triggers an editor record). If nothing changed, the message reports all files unchanged.
- Permissions and disk comparisons (TC-SAV-06) are settled for every target before writing the first byte. Any refusal or cancellation writes no file. A file modified on disk after settlement prompts again at its own write while previously written files remain written.
- Companions write first and the main document last, each verified by its own read-back (TC-SAV-05). A mid-sequence failure names both the written files and the failed file. Without File System Access, each changed file downloads under its own name.
- A document without disk handles (new, served or dropped) saves with its companions into one chosen folder under its include names, prompting before overwriting any existing file.
- Save-as prompts for the new document name (rejecting names invalid for includes or colliding among files) and target folder, derives companion names from the new name (such as `kodex-buch.facs.xml` becoming `neu.facs.xml` beside `neu.xml`), updates includes, settles all targets without overwriting opened files, and writes all files before switching the editor to the new handles (applying renamed includes outside undo history).
- A save interrupted between files is detected on next open through companion pointers targeting missing main-document identifiers.
- Acceptance covers companion texts as well, so post-acceptance companion edits count as changes, and malformed or unchecked companions block acceptance as open work.
- Accepted by the save cases in `test/browser/companions.test.mjs`.

#### TC-SAV-09 Working state per division

An edition may track working state per outermost division via [`docs/core/edition.schema.json`](../docs/core/edition.schema.json) so files holding separate divisions can be accepted independently without conflicting when merged into one header. Without the slot, whole-document state stays in `revisionDesc/@status`.

- Acceptance appends one `change` with `status="approved"` whose `@target` lists the `xml:id` of every outermost division in the open document (not companions). A subsequent save of modified text appends `status="draft"` listing only this document's accepted divisions, leaving `revisionDesc/@status` unchanged.
- A document counts as accepted when the last `change` in document order naming each division approves it. A division lacking `xml:id` or a document lacking divisions refuses acceptance with a reason.
- Every state consumer (badge, pre-write check, document index, acceptance record) evaluates state in the edition's scope, and withdrawal notices name the divisions even when the document was partially accepted.
- Optional compatibility settings in [`docs/core/edition.schema.json`](../docs/core/edition.schema.json) preserve legacy record formats byte for byte (reading divisions inside `body` only, reading state from the first division, repeating `@target` and `@who` with a fixed note on withdrawal, and scoping per-division state to documents assembled via `xi:include` with `@href` under the `xi:` prefix). Merging records across files remains user work.
- Accepted by `test/unit/scope.test.mjs`, `test/unit/scope-options.test.mjs` and `test/browser/divisions.test.mjs` on `test/editions/books/`.

### Validation and checks of the edition

#### TC-VAL-01 Well-formedness

Well-formedness runs off the main thread after a typing pause using one parser (libxml2 in the worker), and an unrun check states that fact without ever reporting the text as malformed.

- Parser limits (nesting depth, name or value length, memory) are identified strictly by error code, never by message text, and reported as unchecked. Both well-formedness and RELAX NG validation parse with `XML_PARSE_NONET | XML_PARSE_HUGE | XML_PARSE_BIG_LINES | XML_PARSE_SKIP_IDS` so deeper documents stay checkable, line numbers stay accurate past 65,535, and duplicate or non-NCName `xml:id` values defer to schema validation.
- Under declared XML 1.1, the editor evaluates XML 1.0 versus XML 1.1 `Char` and `RestrictedChar` productions directly, reporting 1.1-forbidden characters and raw restricted characters as faults, recognising 1.1 line ends, and accepting valid 1.1 documents. Because entities are not expanded, a failed 1.1 read on a document declaring entities is reported as unchecked (naming entities) unless the fault was found directly in the text.
- Warnings alone leave a document well-formed. Lone surrogates and empty texts are flagged directly with line numbers before invoking the parser.

#### TC-VAL-02 Schema set and project rules

Every entry in the edition's schema set runs and reports its own result, with fallback entries running only when no other entry loads. Version 1.0 validates with RELAX NG, and XSD enters when an edition or trial requires it.

- Because Chrome disabled native XSLT in stable on 2026-11-17 (and it only supported XSLT 1.0), the `projectRules` slot evaluates Schematron directly via libxml2's XPath 1.0 engine in the validation worker without compilation.
- The supported Schematron subset is a strict allow-list covering phases, patterns with first-matching rule, rule-scoped scalar `let`, `assert` and `report` with `role` severity and diagnostics, and messages with `value-of` and `name`. Unsupported constructs (such as node-set variables, top-level lets, abstract patterns or rules, groups, inclusions, parameters, flags, subjects or XSLT functions) are refused by name so no rule is silently skipped.
- Editor startup and `tools/check-edition.mjs` validate the rules file against the allow-list and verify that all configured phases exist.
- The automatic phase runs after every schema-clean validation, presenting findings alongside schema results with severity, rule, message and line. On-demand phases run in a project-rules dialog. Rules read the document together with its companions in place (TC-EDT-15), naming file and line for companion findings.
- Accepted by `test/unit/schematron.test.mjs` and `test/browser/project-rules.test.mjs`.

#### TC-VAL-03 Acceptance requirements

The edition declares which checks acceptance requires, and acceptance is refused until every required check passes for the current text.

- An error or missing answer from the automatic `projectRules` phase refuses acceptance (naming project rules in the working state) unless `blocksAcceptance: false` is set. Warnings never block acceptance or hide the valid-text status.
- Under `blocksAcceptance: false`, status and acceptance report note that project rules found non-blocking issues. Saving always remains possible (TC-SAV-01).

#### TC-VAL-04 Worker time limits and list accuracy

Validation, well-formedness and edition patterns run in a worker with a time limit. A timed-out worker is terminated, replaced and reported as unchecked.

- A running check displays as running with no stale count or state.
- Document-list entries reflect the file on disk, adopting check results only when computed on the opened or last-saved text and otherwise showing the index state. Open-spot counts exclude pending proposals.

#### TC-VAL-05 Narrow interface

Withdrawn as a requirement. The validator interface belongs to [architecture.md](architecture.md#workers).

#### TC-VAL-06 Required attributes as open work

A mark missing a required attribute, or missing all attributes of a `requireOne` group, counts as open work until populated. Accepted when a mark without its required attribute appears as open work under a test registry without legacy name/date rules, while a date carrying one attribute of its group does not.

#### TC-VAL-07 Pointers into other documents

An edition may declare a rule placing `@facs` and `@resp` pointers in external documents via [`docs/core/edition.schema.json`](../docs/core/edition.schema.json). Without the rule, every pointer must resolve inside the open document.

- An external pointer not found in the open document is neither reported missing nor marked resolved. It does not count as open work, and the status area reports the count of unchecked pointers with the first example.
- A pointer whose target exists in the open document is always checked locally (catching wrong target kinds or duplicate IDs) even if the rule matches it.
- When external document identifiers are available (specifically when all included companions under TC-EDT-15 are open), external pointers must resolve against those identifiers by fragment after `#` and required element kind, without resolving non-matching pointers.
- Accepted when a document with external line-break zone pointers passes acceptance under a test edition with the rule (reporting unchecked pointers), fails as missing open work without the rule, resolves when opened with its facsimile companion, and reports a missing pointer after editing a companion zone ID.

### Edition contract

An edition setting enters version 1.0 only when used by the SZD edition or a [trial edition](derivation.md#trial-editions).

#### TC-EDN-01 Self-contained edition folder

An edition lives in a single folder holding `edition.js`, its action registry, labels, registers and data. Configuring an edition modifies no file outside that folder.

#### TC-EDN-02 Schema-validated slots

The edition module populates named slots validated at load time against [`docs/core/edition.schema.json`](../docs/core/edition.schema.json), reporting every violation with slot, reason and hint. Absent slots disable their feature, except `otherElements`, `newDocument` and `xmlView.completeEndTags` (all enabled unless set to `false`) and restriction-only slots such as `passages` (no added restriction when absent).

#### TC-EDN-03 Default edition

Without an edition folder, the editor opens any TEI file, validates it against TEI All, saves it byte-identically, offers no actions, registers or network services, and reports external file inclusions as unresolved. Checked by browser case on `test/editions/default/`.

#### TC-EDN-04 One import surface

Withdrawn as a requirement. Restricting edition imports to the composition root belongs to [architecture.md](architecture.md#edition-contract).

#### TC-EDN-05 Pure edition functions

Function slots (`x-function` in [`docs/core/edition.schema.json`](../docs/core/edition.schema.json)) take pure functions receiving text and facts and returning data, never edits or file handles. Because edition code runs with page privileges, the edition operator is responsible for it (stated in adaptation guides). The test edition fills no function slot.

#### TC-EDN-06 Core version and integrity

The core carries its version, build commit and file hash manifest (`docs/core/MANIFEST.sha256`), and an automated check detects any modified core file.

#### TC-EDN-07 Localised labels

The core ships English (default) and German interface labels without any edition-specific strings. An edition selects a language and may override individual keys while `edition.schema.json` slot descriptions remain English. Accepted by `test/browser/language.test.mjs` (default English including worker checks, German with override, unknown language refused in English) and `test/unit/labels.test.mjs` (key and placeholder parity across both locales and code lookups).

#### TC-EDN-08 Minimal edition surface

An edition declares only the TEI elements and attributes its texts need, and the editor displays no field, action or label for anything else. Accepted when a minimal poem test edition declaring only `lg`, `l` and `persName` shows nothing beyond them without touching core files.

### Facsimile, registers and proposals

#### TC-FAC-01 Edition-declared facsimile source

The edition declares how document pages are located (an IIIF manifest from an ID pattern and URL template, or TEI `facsimile/surface` elements per TC-FAC-02). Resolution tries a user-entered URL first, then the edition manifest, then TEI surfaces. Unloadable pages are reported while text and annotation stay usable.

#### TC-FAC-02 Local page images

Images named by `facsimile/surface/graphic` and linked via `pb/@facs` or `surface/@start` can load from a user-opened local folder alongside IIIF.

- Graphic paths resolve by the longest matching path suffix inside the folder without reading outside it, reporting missing or ambiguous files.
- For served-list documents, relative graphic paths resolve against the document URL. Document URLs are untrusted input limited to `http` or `https`, and object URLs created for local files are revoked when pages rebuild.
- Accepted when a two-surface fixture displays its second page image and reports a missing one.

#### TC-FAC-03 Facsimile image service

An edition may map a surface's `graphic/@url` or `pb/@facs` together with its surface to an IIIF Image API service description via [`docs/core/edition.schema.json`](../docs/core/edition.schema.json).

- Each `pb` displays the surface named by its `@facs` regardless of surface order, so an excerpted book starts on its own page.
- Service URLs load only over `http` or `https` and report unloadable pages. For local files, a user-opened image folder takes precedence for offline use, and absent service mappings fall back to the document URL (TC-FAC-02).
- Accepted when a test edition displays an excerpted book's second surface via a mock service, while an edition without the mapping requests the document URL directly.

#### TC-FAC-04 Facsimile page zones

An edition may overlay facsimile zones on the displayed page image via [`docs/core/edition.schema.json`](../docs/core/edition.schema.json). Zones render only for pages named in the document's own facsimile (never for IIIF manifest pages).

- Only the current page's surface is parsed (including from a companion per TC-EDT-15) to keep dense line polygons bounded.
- Zones draw from `@points` or `@ulx`/`@uly`/`@lrx`/`@lry`, optionally filtered by exact `zone/@type` matches, scaled to the surface's `@ulx`/`@uly`/`@lrx`/`@lry` extent (or image pixel dimensions if omitted). An image whose aspect ratio differs from the surface extent draws no zones and reports why.
- Selecting text highlights the zones of all covered lines (using the innermost enclosing element's pointer or preceding line break's pointer for the start, plus every element starting inside the selection).
- Clicking a zone (pointer-only, hidden from assistive technology since the text caret reaches every line) places the caret after the pointing element on the page. If multiple elements point to the same zone, the status line names the zone and leaves the caret unchanged.
- Accepted when a test edition renders companion zones over a mock image service, highlights selected lines, navigates on click, refuses ambiguous zones, filters by type, suppresses mismatched aspect ratios, and draws nothing without the slot.

#### TC-REG-01 Edition-declared registers and authorities

Registers and authorities are declared by prefix, pattern and field order. Browser-based authority lookup is disabled by default, hiding its lookup field when off.

#### TC-REG-02 Document-internal registers

Any edition-named list of elements with `xml:id` (inside or beside the document) serves as a live register alongside register files and authorities, read from the current text. Accepted when the reference editor offers entries from a named list and immediately includes an entry added in the XML view.

#### TC-REG-03 Register panel beside the text

An edition may display a register in the right column via a persistent facsimile/register switcher. Editions without a register panel show only the facsimile.

- The panel supports search and (for multi-kind registers) kind filtering, listing each entry's name, kind (matched case-sensitively by default, or case-insensitively to canonical values when `kinds.caseInsensitive` is enabled), identifier and reference count in the open document. For local writable JSON registers (TC-REG-04), existing entry names can be renamed inline in the panel.
- Unresolved document identifiers (including any bare value without a URI scheme or leading `#`) appear above the entries, even when the register file is missing or empty, without automatic repair.
- Reference counting covers every action-registry attribute targeting the register (with or without `#` per prefix), counting nested links individually. Selecting a row cycles through its occurrences in the text.
- Accepted by `test/unit/register-file.test.mjs` and `test/browser/register.test.mjs` on `test/editions/register/`.

#### TC-REG-04 Writable local register file

An edition may designate a JSON register file by file name (not subpath) via [`docs/core/edition.schema.json`](../docs/core/edition.schema.json) for local editing alongside a repository clone.

- If an opened document folder (TC-EDT-17) contains that file at its top level, the editor loads it automatically. Otherwise the user opens it from the register panel or entry form (refusing mismatched file names), overriding any served copy.
- Missing entries can be created via the edition's field form (enforcing field patterns, optional fields, kind selection, and refusing duplicate identifiers within a kind, without querying authorities). New entries append to the end of the file in the existing entry format so only the new entry changes, and are immediately selected for linking. Existing entry names can be renamed inline through the register panel while preserving all other bytes. Multi-kind searches span all kinds and set the canonical kind attribute on selection, resolving letter case when `kinds.caseInsensitive` is enabled.
- The register file writes during the next document save as part of the coordinated save (TC-SAV-08), first with disk comparison (TC-SAV-06) and read-back (TC-SAV-05). Adding or renaming an entry is not a document edit (triggering no editor record and unaffected by document undo), stays open across document switches, and for served-list documents saves only when the document is saved locally.
- Accepted by the TC-REG-03 test cases, including refusing a save when the register file changed on disk.

#### TC-PRO-01 Proposals

External annotations load as a proposal file bound to a document and are accepted or rejected individually, unless the edition disables the proposal layer.

- Undecided proposals never reach the saved file. Accepted proposals record both the producing and reviewing roles and name the decided proposal.
- An edit inside a proposal's passage withdraws it. An edge-touching edit withdraws it when the passage merges into a word or another element, looking past tags, comments and processing instructions of any length to the nearest character data (withdrawing on adjacent letters, digits, combining marks, or hyphens/apostrophes joining to a letter, as well as a start tag at the start, an end tag at the end, or an unclassifiable neighbour). Whitespace, other punctuation, non-enclosing adjacent tags, and edits preserving edge characters (such as accepting or undoing an adjacent proposal) leave the proposal pending.
- Attribute-setting proposals anchor by element `xml:id` where present, otherwise by text anchor and element name, and withdraw when that element's start tag changes.

#### TC-TEAM-01 Git clone awareness

The editor displays line-level changes since the last save and detects Git conflict markers in a file, while performing no Git operations.

### Trust boundaries

#### TC-SEC-01 Network boundary

The editor page enforces a Content Security Policy permitting only hosts declared by the edition (none by default). Accepted when the check compares policy against declaration and fails on a request to an undeclared host.

#### TC-SEC-02 The document is untrusted input

Every write-position calculation reads the document through one scanner that recognises comments, CDATA sections, processing instructions and attribute values, verified against an independent parser and never against itself.

- Comments and attribute values never redirect an edit. Any function unable to determine its target writes nothing and returns a reason shown in the interface alongside what was not written.
- Inserted values with XML-forbidden characters are refused, and attributes whose decoded value does not change keep their original bytes. Names follow XML 1.0 fifth edition `NameStartChar` and `NameChar`, and entity names contain no colon.
- The text view writes solely into character data within its displayed region (TC-EDT-10), always outside `teiHeader` and in the root element's namespace. Display-only badge regexes never decide write positions ([architecture](architecture.md#library-layer)).
- In the text view, nothing is deleted or inserted invisibly. Rendered spaces delete as one space regardless of source whitespace, and Backspace/Delete remove the nearest drawn character past undrawn markup. At mark edges, typing at the start inserts before the mark and typing at the end inserts inside it.
- The caret occupies one position per drawn spot, never resting in inter-block or inter-page whitespace (and selections of only that whitespace reject overtyping). In line-by-line layout, every line break provides a caret line. In flowing layout, a trailing line break in a block accepts text, a block with only line breaks is an empty paragraph, undisplayable line breaks report to the status area, spaces that would turn into source indentation are refused, and removing a line-end hyphen reveals the line break's space.
- Deleting all text inside a mark leaves a visible box retaining its attributes that accepts subsequent typing and deletes on one further deletion. Deletions or replacements that would remove an undrawn element or end in hidden source are refused naming the element, whereas drawn elements (line breaks, page/column breaks, fully selected visible elements) stay removable.
- Source-line commands (indent, dedent, move/delete line) are refused in the text view via an explicit user-event allow-list. Search `Replace All` (`input.replace.all`) inside the shown root skips matches that lie inside hidden markup or attributes and reports how many hidden matches remained unchanged, refusing when no match lies in visible text. Text-view refusals use plain-language construct names rather than raw tags, throttle identical consecutive refusals, and stay visible in the status line across clean background checks until an accepted edit or another report replaces them.
- CDATA sections render as read-only. Locations inside tags, comments, processing instructions, character references or incomplete `&` references, and edits leaving a lone surrogate or `]]>` in character data, are refused naming what stands there. A main text with no visible text reports that state.

#### TC-SEC-03 External files as untrusted input

The action registry, proposal file, document index, registers and facsimile image descriptions are validated at the boundary with size limits and duplicate-identifier rejection. Only known fields of an image description reach the viewer.

#### TC-SEC-04 Minimal write permission

The editor requests write permission only for the file being saved, never for a broader folder beyond what the user granted. The sole exception is a document folder opened by the user (TC-EDT-17), where the editor writes only files belonging to an explicit save (document, companions and register file).

#### TC-SEC-05 Vendored libraries

Every vendored file is recorded in the core hash manifest (`docs/core/MANIFEST.sha256`) with its version and licence.

### Non-functional requirements

#### TC-NFR-01 Static files

The editor runs as static files with no build step, no backend and no runtime content delivery network requests.

#### TC-NFR-02 Browser support

In-place saving requires a Chromium-based browser. Other browsers save by download, verified in Firefox.

#### TC-NFR-03 No model service

The browser calls no LLM or external model service and accepts no API key. One deterministic starter converts UTF-8 plain text to TEI, recognising paragraphs by blank lines and pages by a marker line or form feed while writing headings, lists, hyphenation and verse as plain lines.

#### TC-NFR-04 Stated limits

Limits regarding document size, browser support and multi-file work are measured on a named machine and stated beside every public claim they qualify.

#### TC-NFR-05 Accessibility and toolbar layout

Every function is keyboard-reachable, and automated accessibility checks on the views named in the evaluation protocol report zero findings (manual review remains a separate statement). Interactive line numbers, page dividers and column dividers in the text view keep at least 24 by 24 CSS pixel pointer targets and muted labels keep at least 4.5:1 contrast in both colour schemes. At half desktop window width under any system font, the text-pane toolbar stays on one row with check-button labels truncating first via ellipsis while remaining in tooltips and accessible names. In narrower panes the row wraps without overlap, overflow or controls shrinking below icon and target size.

#### TC-NFR-06 Contextual explanations

Wherever the editor computes or proposes a value (date reading, register/authority search, action menu suggestion, open spots, validation check, proposals), an `(i)` control explains how in at most three short sentences (edition texts for registers and authorities, core labels otherwise). It opens on click, Enter or touch, closes on Escape, outside click or focus exit, and stays within a 360 CSS pixel viewport. Accepted by `TC-EXP-01` to `TC-EXP-03` in `test/browser/explanations.test.mjs`.

#### TC-NFR-07 Shortcut overview

One footer-opened overview lists active keyboard shortcuts (using the Command key on macOS), generated directly from the active key bindings and enabled actions so it cannot drift. Accepted by the footer overview case in `test/browser/controls.test.mjs`.

## Operations

Every registry action and programmatic edit is a named, serialisable operation (such as wrapping, unwrapping, setting attributes, inserting a note, declaring a role, recording a change, accepting or withdrawing) planned before application. A plan specifies its changes and declared identifiers, and a proposal file is a list of such operations.

Expected outputs for operations are specified outside their implementation via expected files written from the operation description. A range declared by an operation cannot verify TC-FID-02 on its own because an overly wide range would pass.

Free typing, pasting and input methods in the XML view are not operations. Because the transaction is the entire change, TC-FID-04 forbids extensions that insert unrequested characters.

## Mandatory check

The `predecessor` check runs a fixed list of scripted edits ([takeover by szd-teiCrafter](plan.md#takeover-by-szd-teicrafter)) against both this editor and the SZD editor at commit `2db102b` and compares output bytes. One command executes the checks below and prints a summary listing executed, passed and skipped checks, corpus checksum and commit. Any skipped check fails the run. Publication requires this command, which needs no private data and no third-party service.

| Check | Needs | Fault that must turn it red |
| --- | --- | --- |
| `fidelity` | Chromium, Python with lxml | Normalised line endings, a removed byte order mark, a resolved character reference, a rewritten empty element. A tag closed automatically and an editor record written without a change are not planted yet |
| `scanners-agree` | Node | A reader that ignores a comment or reads an attribute name inside another attribute value |
| `core-manifest` | Node | One changed byte in a core or vendored file |
| `edition-config` | Node | An unknown slot of an edition, a function of an edition that throws |
| `structure` | Node | An import of the edition outside the composition root, an import into the core from outside its public surface |
| `fidelity-handles` | Chromium | A swallowed carriage return on real file handles, a lone surrogate |
| `network-boundary` | Chromium | A request of the test edition to a host it did not declare |
| `hostile-input` | Chromium | A pattern with catastrophic backtracking, a validation without limit |
| `edition-task` | Chromium | An operation whose result differs from its expected file, a dropped file that changes the document |
| `trace` | Node | A requirement of this document without a check that names its identifier |
| `predecessor` | Chromium | A scripted edit that yields other bytes than in the SZD editor at commit `2db102b`, where no decision changed the behaviour |

The `predecessor` check exempts deliberate improvements over commit `2db102b`. Updating an existing attribute (on an action or on `revisionDesc/@status` during acceptance and withdrawal) preserves its quotes and surrounding equals-sign whitespace (TC-FID-02), and an attribute whose decoded value does not change keeps its original bytes (TC-SEC-02), whereas commit `2db102b` rewrote the attribute with double quotes. Any correction changing scripted-edit output adds its exemption here.

The SZD edition translated the pseudonymous editor's role in `respStmt/resp` in commit `a15088f`. For the scripted saves, the exact phrase “Edited in teiCrafter SZD under a pseudonym” becomes “Bearbeitet im teiCrafter SZD unter einem Pseudonym”. The comparison requires the old phrase exactly once and checks the new one in the same position. It permits no other byte difference in these files.

JavaScript type checking is a development aid, supports no public claim, and is excluded from the mandatory check.

On 2026-12-16, the operator directed that the mandatory check retain only the [three proofs](project.md#completion-of-version-10) and save fidelity. The table still reflects the full set until the test refactoring in [plan.md](plan.md#core-hardening-and-test-refactoring) reclassifies individual rows.

## Public corpus

Fidelity checks run over a corpus of public TEI files whose selection rule and feature matrix are committed before the first run. A manifest records each file's source, verified licence, hash and fetch date, marking mechanically derived variants (BOM, alternate line endings, missing final line break). The initial corpus consists of the TEI files under `test/editions/szd/data` under their stated notices (`tools/fidelity/CORPUS.md`), where most matrix features are currently covered only by derived variants, external files have not yet entered, genre and layout are not verified by comparison, and the refused-files set is not yet built.

The feature matrix covers genre (letter, play, dictionary, critical apparatus, transcription with zones, word-level encoding), size class, XML declaration, byte order mark, line endings, final line break, DTD with internal subset, named/decimal/hexadecimal character references, CDATA sections, tag-bearing comments, processing instructions, namespace prefixes and `xi:include`, quoting, empty-element forms, non-BMP characters, non-NFC text, bidirectional and zero-width characters, layout (indented, inline, mixed content) and very long lines, with every cell covered at least once and refused files in a separate set.

## Not part of version 1.0

- A replaceable document model.
- Edition-supplied dialog code and edition functions that return edits.
- Grid presentation for tables and interlinear presentation of annotated elements, until a trial demonstrates the need.
- TEI date values beyond `YYYY`, `YYYY-MM` and `YYYY-MM-DD`, and multiple texts in one file, until an edition or trial uses them.
- Features absent from every requirement (special-character input, search and replace, proofreading export, daily change report, concurrent-editing statement), until an edition team requests them.
- Indented block-form insertion of new elements. Operations insert inline, except new stand-off apparatus entries, which match the preceding entry's indentation (TC-EDT-19).
- Browser-storage recovery of unsaved work, deferred past version 1.0 as an opt-in setting because it expands the fidelity boundary. Lessons from the former application are to store documents as UTF-8 Blobs to avoid string size limits, read them back with a fatal decoder that preserves leading U+FEFF (which `Blob.text()` strips), keep lone-surrogate texts as strings, and test storage limits in a current Chromium private window rather than relying on test-browser behaviour.

## Known deviations

The table lists genuinely unmet requirements, defects and missing checks in the current `docs/core/` implementation. Rows from version 0.2.0 were verified against the code (except details of `TC-SEC-02`, `TC-SEC-03`, `TC-PRO-01` and `TC-VAL-01` under XML 1.1, which remain from earlier reviews), and rows added since were reviewed with a fresh context.

| Requirement | Deviation |
| --- | --- |
| TC-EDT-05 | Child selection for `choice` is not built, so the text view shows both children. A table inside a cell renders as separate rows that split the enclosing row |
| TC-EDT-07 | A pointer using a `prefixDef` prefix resolving to a local `xml:id` does not protect the mark from removal |
| TC-EDT-09, TC-EDT-10 | Blocks receive no writing direction and no right-to-left fixture is tested. `@join` spacing works only under the word model (TC-EDT-18). The default `textView.root` remains `"body"`, so `front` and `back` are displayed and edited only when an edition sets `textView.root: "text"` |
| TC-EDT-14 | Nothing refuses a column-break element that coincides with the line-break, page-break, block or root element |
| TC-EDT-15 | Companion checks compose companion texts on demand (unmeasured on dense facsimiles). Companion findings name file and line without a jump action |
| TC-EDT-17 | Relative `graphic` paths in folder documents do not resolve against the folder. Opening companions from a folder lacks a browser test, and a circular include where a companion includes the main document refuses opening |
| TC-EDT-18 | Attribute folding scans the visible slice tag by tag, so a `<` inside a comment resembling a tag is folded and guarded. Start tags beginning or ending more than 64 KB beyond the visible slice are not folded or guarded |
| TC-EDT-19 | Pre-marked comment placeholders with an open-places list are not built as part of the apparatus (`openWork.patterns` flags them without removal on entry creation). Apparatus findings lack a jump-to-line action. Element names are compared literally without namespace resolution, and a self-closing container (`<listApp/>`) takes no entry |
| TC-SAV-08 | A mid-save failure does not roll back earlier written files, and next open detects partial writes only via dangling companion pointers (missing non-pointer edits or removed pointers). Saving an accepted document as new files without edits keeps the acceptance claim on disk while the editor treats renamed includes as post-acceptance changes. If the main document write fails after a companion write, the disk document keeps its acceptance claim beside the newer companion. When the initial check of an accepted document completes, companion edits made before that answer are folded into the accepted baseline |
| TC-SAV-09 | A withdrawal names only currently present divisions, leaving renamed or removed divisions with prior approval records. When the scanner cannot reach divisions (for example on a Git conflict in `body`), withdrawal waits with a reason instead of writing immediately, and the withdrawal check does not count target identifiers. Unwritable per-division withdrawals trigger whenever any status attribute reads `approved`, even if later withdrawn. Repeating a recorded `@target` serialises the parsed value, rewriting character references |
| TC-VAL-01 | Under declared XML 1.1, a namespace declaration containing a 1.1-only character reference is reported as a fault, and external DTDs are not read |
| TC-VAL-01, TC-VAL-04 | Text-view badge patterns run on the main thread without a time limit (`textview.js`). Before a save or acceptance when the worker has not yet answered, the browser parser decides well-formedness on the main thread without a time limit and refuses an undeclared entity reference beside an external subset that libxml2 accepts with a warning |
| TC-VAL-02 | Validation runs only the first schema of the set that loads rather than every entry |
| TC-VAL-07 | Only companions (TC-EDT-15) supply external identifiers, so pointers into non-companion documents remain unchecked, and `pb/@facs` targeting a non-companion shows no image and reports a missing facsimile target. When no other findings exist, the unchecked-pointers notice uses the passed-check colour |
| TC-EDN-03 | No code reports an external file inclusion as unresolved in the default edition |
| TC-EDN-05 | `authorities[].search` queries a network service and returns a promise rather than being a pure synchronous function |
| TC-EDN-06 | `VERSION.json` records the version but not the build commit |
| TC-FAC-01 | An edition cannot explicitly declare its facsimile source, so TEI surfaces always run when `manifestFor` returns no address and IIIF-canvas editions cannot disable surface fallback |
| TC-FAC-04 | Only the page containing the start of a selection marks zones, leaving subsequent pages of a multi-page selection unmarked. Zones redraw on every check answer |
| TC-REG-01 | Authorities and custom-format registers declare reference formats via functions rather than data patterns, no field order is declared, and an authority with `search` offers lookup without an explicit opt-in switch (still querying only on user request) |
| TC-REG-03 | Document-internal registers have no panel (only file-based registers do). The panel rescans the full document after each typing pause (unmeasured on documents with thousands of references) |
| TC-REG-04 | Only JSON register files are writable (TEI register files remain read-only via TC-REG-02). A served register file without an identifier rule loads asynchronously at startup, so a proposal checked before arrival sees unknown references |
| TC-PRO-01 | Proposals only wrap (attribute-setting proposals are not built). Withdrawn proposals are not restored by undo, and undoing an acceptance removes markup while leaving the proposal decided in the review log. A proposal file without a document identifier loads into the open document (reproduced), and document identifiers come from the browser parser, yielding none when that parser refuses the document |
| TC-SEC-01 | The editor page carries no Content Security Policy (only `docs/index.html` does) |
| TC-SEC-02 | A selection starting on a drawn empty line (such as a trailing `<lb/>`) and extending into hidden inter-block source can be replaced by typed text between blocks (reproduced). A page or column break without its own source line renders inline, pulling the following line number inline. Long undo histories slow typing and undo noticeably after thousands of steps |
| TC-SEC-03, TC-SEC-04 | Image descriptions pass unfiltered, the document list bypasses address-parameter checks, served document indices and served register files load without validation (local register files validate on open per TC-REG-04), duplicate proposal identifiers are accepted, and only the reserved-indices file enforces a size limit (TC-EDT-18). Saving the action registry requests write permission for an entire repository folder, and saving a document with companions as new files or without handles requests permission for the target folder |
| Mandatory check | The single command with its run summary is not built (unit, browser and fidelity run as separate workflow steps). `structure` checks edition imports and project names but not the public core surface, `edition-config` does not test throwing edition functions, and browser cases compare bytes via stand-in file handles |
| Type check | The repository has no type check and no lint |
