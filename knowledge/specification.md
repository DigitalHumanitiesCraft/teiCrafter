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
updated: 2026-12-28
language: en
topics: ["[[Requirements Engineering]]", "[[TEI XML]]", "[[Decision Records]]"]
related: [project, data, architecture, design, testing, derivation, plan, journal]
---

# teiCrafter Specification

This document specifies the editor core under [`docs/core/`](architecture.md#layout-of-the-core). [Epics and user stories](#epics-and-user-stories) state what scholars who edit texts need the core for, and the [requirements](#requirements-of-the-core) state what the core does to meet these needs. The stories change when researchers confirm, correct or reject them, the requirements when a decision changes the core. Boundaries stand under [Not part of version 1.0](#not-part-of-version-10) and [Known deviations](#known-deviations), purpose and completion criteria in [project.md](project.md), the internal design in [architecture.md](architecture.md) and the work order in [plan.md](plan.md).

## Epics and user stories

The stories hold needs that recur across editions with different sources. What only one edition needs stands in the repository of that edition, as the stories on the letters of Stefan Zweig stand in the [specification of szd-teiCrafter](https://github.com/DigitalHumanitiesCraft/szd-teiCrafter/blob/main/knowledge/specification.md#epics-and-user-stories).

An LLM agent derived personas and stories on 2026-12-25 from the documents of this repository and of editions on the core. No edition team has worked with the editor yet ([work of editors](project.md#work-of-editors)), so every story remains a proposal of this agent until researchers adopt it at their own material. No occasion for this is fixed.

The line Today says whether the present core meets the acceptance criterion, read from the code and the named tests on 2026-12-25 without running them. Met means that tests cover the criterion, partly that a named part is missing, and not met that the interface offers no way to do it. The tests run in Chromium with stand-ins for files and image services ([not checked today](testing.md#not-checked-today)), so none of the three words says how well scholars work with the editor.

### Personas

#### Text editor

Establishes the text of a source from its page images, often starting from a machine transcription. Knows the hand, the spelling and the abbreviations of the source, compares line by line and decides what stands there and what remains doubtful. The persona rests on the first of the [uses](project.md#users-and-uses) and on the letters of the [SZD edition](derivation.md#teicrafter-szd), whose transcriptions mark doubtful readings and gaps.

#### Annotating editor

Identifies the persons and places a text names and explains passages to later readers. Knows the people and events around the source, compares passages across documents and often settles a question only after other evidence has turned up. The persona rests on the [register and comment abilities](journal.md#entries) that editions needed and on the [check of a disputed identification](derivation.md#checking-a-revision-across-editions).

#### Scholar responsible for an edition

Decides which phenomena the edition distinguishes and how they are encoded, and answers for the published text. Knows the research questions the encoding has to serve and judges the work of colleagues and of programs. The persona rests on the second and fourth of the [uses](project.md#users-and-uses), on the people the [guide](../guide.md) asks for editorial decisions, and on the [trial editions](derivation.md#trial-editions) of an account book and a language corpus.

### Epic 1: Establishing the text from the source

#### US-01 Reading judged at the page

*As a text editor, I want to see the place on the page where a passage stands, so that I can decide from the source whether a reading is right.*

Acceptance criterion: In a document whose lines are linked to the page image, a chosen line of the text is found on the image and a chosen line of the image in the text. A line without a link is named as such, and no other line is shown in its place.

Status: proposal

Today: met (`test/browser/facsimile-zones.test.mjs`). Where an edition links only pages, the comparison ends at the page. Whether the outline fits a real scan has to be judged by eye.

Derivation: Requirements [TC-FAC-02](#tc-fac-02-local-page-images), [TC-FAC-04](#tc-fac-04-facsimile-page-zones). Terms [page and page image](architecture.md#page-and-page-image).

#### US-02 Own decisions alone in the file

*As a text editor, I want every difference between the text I received and the text I return to be a decision of mine, so that colleagues can examine what I changed and I can answer for it.*

Acceptance criterion: After one correction, a comparison of the saved file with the received one shows this correction and nothing else, apart from the record of the editor where the edition keeps one.

Status: proposal

Today: met (`test/browser/in-place-save.test.mjs`, `test/browser/start-and-download.test.mjs`, `test/fidelity/bind.mjs`).

Derivation: Requirements [TC-FID-01](#tc-fid-01-unchanged-bytes), [TC-FID-02](#tc-fid-02-minimal-edit-difference), [TC-TEAM-01](#tc-team-01-git-clone-awareness). Component [operations and the save path](architecture.md#operations-and-the-save-path).

#### US-03 Doubt kept visible

*As a text editor, I want to find again every reading I could not settle, so that I can return to it with new evidence and nobody takes a guess for the text of the source.*

Acceptance criterion: The open document states how many places are unsettled by the rules of the edition, each can be reached, and the document list shows which documents still hold some. A place leaves the count only when somebody decides it.

Status: proposal

Today: met (`test/browser/markers-and-conflicts.test.mjs`, `test/browser/data-safety.test.mjs`, `test/browser/state-and-acceptance.test.mjs`). The edition decides what counts. In the SZD edition a reading encoded as `unclear` counts as decided and stays visible only by its style.

Derivation: Requirements [TC-VAL-04](#tc-val-04-worker-time-limits-and-list-accuracy), [TC-VAL-06](#tc-val-06-required-attributes-as-open-work). Terms [working state and acceptance](architecture.md#working-state-and-acceptance).

#### US-04 Work interrupted at any point

*As a text editor, I want to stop in the middle of a difficult passage and find it later as I left it, so that no reading I worked out is lost and nobody takes the unfinished text for a finished one.*

Acceptance criterion: A document saved in the middle of a correction, even one that is no longer well-formed, opens again with the same text and is named as unfinished. The same holds after the browser was closed without saving.

Status: proposal. The operator stated the need for the SZD editor on 2026-10-30 ([ADR-008](https://github.com/DigitalHumanitiesCraft/szd-teiCrafter/blob/main/knowledge/specification.md#adr-008-saving-is-always-possible-and-the-state-is-visible)), which does not confirm it for the core.

Today: partly. Every state can be saved, and a damaged file is named when it opens (`test/browser/save.test.mjs`, `test/browser/markers-and-conflicts.test.mjs`). Work that was not saved is lost when the browser closes, unless a program around the editor keeps drafts, because `docs/core/js/draft.js` is not connected to the interface.

Derivation: Requirements [TC-SAV-01](#tc-sav-01-saving-in-every-state), [TC-COL-04](#tc-col-04-draft). Boundary [not part of version 1.0](#not-part-of-version-10).

### Epic 2: Identifying persons and places

#### US-05 One identity across spellings

*As an annotating editor, I want to see how a name was identified elsewhere in the edition before I decide whom it means, so that the same person is recognised under every spelling and two people of one name stay apart.*

Acceptance criterion: For a spelling that was identified before, the person or place it was given to is shown with the number of its passages. Where it was given to several, all of them are shown, each with the words around one passage, and none is chosen.

Status: proposal

Today: met (`test/browser/register.test.mjs`, cases of TC-REG-06). Other documents count only when their folder is open.

Derivation: Requirements [TC-REG-03](#tc-reg-03-register-panel-beside-the-text), [TC-REG-06](#tc-reg-06-proposals-from-earlier-links). Terms [register](architecture.md#register).

#### US-06 Name without a known bearer

*As an annotating editor, I want to record that a word names a person or a place although I do not know which, so that readers learn what is known and I am not forced into a guess.*

Acceptance criterion: A name can be marked without an identification and is shown as not identified. It can be recorded that the search ended without a result, and the document can then be accepted.

Status: proposal. The [README](../README.md#the-crafter-family) puts the question to edition teams as an example.

Today: partly. A name without an identification is marked, shown and counted as open (`test/browser/text-view.test.mjs`), and a document with open places cannot be accepted (`docs/core/js/state.js`). An edition can let a second attribute record the search without a result, as one of a `requireOne` group (`docs/core/js/openwork.js`). No test edition shows this for names, and an edition that requires the identification alone keeps such a name open for good.

Derivation: Requirements [TC-VAL-03](#tc-val-03-acceptance-requirements), [TC-VAL-06](#tc-val-06-required-attributes-as-open-work). Terms [mark](architecture.md#mark), [attribute rule](architecture.md#attribute-rule-and-value-editor).

#### US-07 Identification revised

*As an annotating editor, I want to review every passage that rests on an identification before I revise it, so that a corrected identity holds throughout the edition and no passage keeps the old error.*

Acceptance criterion: For one person of the register, all passages of the edition that name this person are listed. When two entries turn out to be one person, joining them changes every one of these passages or none.

Status: proposal

Today: partly. Both work for a register in a JSON file within an opened folder (`test/browser/folder-wide.test.mjs`). A register kept in TEI cannot be changed this way, and links in files beside the open document stop the change ([TC-REG-07](#known-deviations)).

Derivation: Requirements [TC-REG-04](#tc-reg-04-writable-local-register-file), [TC-REG-07](#tc-reg-07-changes-of-a-register-entry-in-all-documents). Terms [register](architecture.md#register), [collection](architecture.md#collection).

### Epic 3: Explaining passages

#### US-08 Comment that waits for evidence

*As an annotating editor, I want to write down an explanation while I read the text and its page, and leave it open until I have the evidence, so that an observation is not lost and an unproven one is not published.*

Acceptance criterion: A comment is begun with the text and the page image in view and left unfinished. After reopening the document it is listed as open at its passage, and the document itself does not contain it before it is finished.

Status: proposal

Today: partly. Open notes stand beside the document and are found again (`test/browser/comments.test.mjs`). The field for comments takes the place of the page image, since the right pane shows one content at a time (`docs/core/js/columns.js`). Notes are kept only for documents of an opened folder with write access.

Derivation: Requirements [TC-EDT-19](#tc-edt-19-stand-off-apparatus), [TC-EDT-25](#tc-edt-25-comments-beside-the-text). Component [interface of the core](design.md#interface-of-the-core).

#### US-09 Explanation of a changed reading

*As an annotating editor, I want to learn when words I have explained were changed, so that I can judge whether my explanation still holds.*

Acceptance criterion: After a commented word is corrected, its comment is listed for review with the earlier and the present words until a person confirms it.

Status: proposal

Today: met for changes made in the editor (`test/browser/comments.test.mjs`). A change made in another program is noticed only for comments whose words are already recorded.

Derivation: Requirement [TC-EDT-25](#tc-edt-25-comments-beside-the-text). Component [work file](data.md#work-file).

### Epic 4: Encoding what the edition distinguishes

#### US-10 Distinctions of the edition

*As the scholar responsible for an edition, I want my colleagues to choose among the distinctions our edition has decided on, in our own terms, so that the same phenomenon is encoded in the same way and can be compared across the texts.*

Acceptance criterion: In an edition that distinguishes stanza, verse line and person, a selected passage is offered these three and nothing else, under the names the edition gave them.

Status: proposal. The operator stated on 2026-12-16 that a project uses only what its texts need ([purpose and scope](project.md#purpose-and-scope)).

Today: met (`test/browser/example-edition.test.mjs`).

Derivation: Requirements [TC-EDT-02](#tc-edt-02-registry-driven-actions), [TC-EDN-08](#tc-edn-08-minimal-edition-surface). Terms [edition](architecture.md#edition), [action](architecture.md#action).

#### US-11 Sources that are no running prose

*As the scholar responsible for an edition of an account book or a language corpus, I want the text to be readable in the order and arrangement that give it meaning, so that amounts, columns and words can be checked against the source without reading XML.*

Acceptance criterion: In an account book, the entry and its amounts stand apart in each row. A Hebrew text runs from right to left, and its punctuation stands at the word it belongs to.

Status: proposal. Both kinds of source are [trial editions](derivation.md#trial-editions).

Today: partly. Rows and cells are kept apart (`test/browser/facsimile-and-tables.test.mjs`). Blocks receive no writing direction, and punctuation joins its word only under the word model ([TC-EDT-09](#known-deviations)).

Derivation: Requirements [TC-EDT-05](#tc-edt-05-text-roles), [TC-EDT-09](#tc-edt-09-direction-and-joined-elements). Terms [presentation and text role](architecture.md#presentation-and-text-role).

### Epic 5: Judging and answering for the result

#### US-12 Machine proposals judged one by one

*As the scholar responsible for an edition, I want each statement a program proposes to be judged by a person at its passage, so that the edition can say what was examined and which statements began with a program.*

Acceptance criterion: A proposal is shown at its passage with its grounds and doubts. While undecided it does not enter the saved file, and once accepted it names the program and the review. This holds for a proposed name and for a corrected value, such as the lemma of a word.

Status: proposal

Today: partly. It holds for proposed marks (`test/browser/review-and-registry.test.mjs`). Proposals that correct a value of an existing element are not built ([TC-PRO-01](#known-deviations)).

Derivation: Requirement [TC-PRO-01](#tc-pro-01-proposals). Terms [proposal](architecture.md#proposal).

#### US-13 Acceptance of the text that was examined

*As the scholar responsible for an edition, I want an acceptance to hold only for the text that was examined, so that I can publish under the name of the edition what somebody has answered for.*

Acceptance criterion: When one word of an accepted document is changed and saved, the document no longer counts as accepted. The same holds when an accepted copy is brought together with one that a colleague has changed.

Status: proposal

Today: partly. The first half is met (`test/browser/save.test.mjs`). The second is a pending case in `test/unit/scope.test.mjs`, because an acceptance does not record which text it covers ([TC-SAV-04](#known-deviations)).

Derivation: Requirements [TC-SAV-04](#tc-sav-04-truthful-acceptance-state), [TC-VAL-03](#tc-val-03-acceptance-requirements). Terms [working state and acceptance](architecture.md#working-state-and-acceptance).

#### US-14 Two editors at one text

*As a text editor, I want to work on a text while a colleague comments on it or corrects it, so that both of us can follow our own questions and no judgement of either is overwritten.*

Acceptance criterion: Two persons change different words of one document, and afterwards it holds both changes. Where both changed the same word, both readings are shown and a person decides.

Status: proposal

Today: not met. The modules exist with unit tests (`test/unit/merge.test.mjs`, `test/unit/handin.test.mjs`), are not connected to the interface and have known faults ([open points](journal.md#open)). Teams divide their documents or merge with Git, whose conflict markers the editor explains (`test/browser/markers-and-conflicts.test.mjs`).

Derivation: Requirements [TC-COL-01](#tc-col-01-merging-own-changes-into-the-newest-state), [TC-COL-05](#tc-col-05-handing-in), [TC-TEAM-01](#tc-team-01-git-clone-awareness). Component [working together](architecture.md#working-together).

## Requirements of the core

Each requirement has a descriptive title and an identifier that stays bound to it across edits and withdrawals. Acceptance conditions stand with the requirement where fixed, and otherwise with the corresponding check in [plan.md](plan.md). Terms follow the [conceptual model](architecture.md#conceptual-model). Slots and their keys, written as `folder` or `textView.root`, are defined in [`docs/core/edition.schema.json`](../docs/core/edition.schema.json) ([edition contract](architecture.md#edition-contract)). What happens without a slot stands in TC-EDN-02 and, where it differs, with the requirement.

Requirements in fidelity, saving and trust boundaries are met only when a named check fails on a deliberately planted fault. Other areas require a check naming the requirement identifier. No automated trace establishes this coverage yet, and several requirements have tests that do not name their identifier. Unmet items stand under [Known deviations](#known-deviations).

The requirements originate from operator decisions and from LLM-agent reviews, comparisons, audits and trials of editions ([journal](journal.md#entries)). No edition team has yet stated a requirement to the core itself.

### Fidelity

#### TC-FID-01 Unchanged bytes

Opening and saving a UTF-8 TEI file without an edit produces byte-identical output, including any byte order mark, line endings, final line break, character references, attribute quoting and empty-element syntax. Accepted when an independent external program compares bytes over the [public corpus](#public-corpus) and fails on a planted normalisation.

#### TC-FID-02 Minimal edit difference

After an edit, the saved file differs from the opened file only at the intended edit locations, and unchanged decoded text stays byte-identical. Accepted when every operation on a hostile corpus (including tags inside comments and markup inside attribute values) matches an expected file authored from the operation specification rather than its code.

#### TC-FID-03 Refused encodings and invalid characters

- Non-UTF-8 files, including UTF-16 and UTF-32 with or without a byte order mark, are refused before editing with a message naming the detected encoding where possible.
- Files containing a NUL byte are refused, because XML forbids NUL and it indicates a wide encoding without a byte order mark.
- Text containing a lone surrogate is never encoded or written.

#### TC-FID-04 Deliberate edits only

Typing inserts only the typed characters, without automatic bracket completion or reindentation. Invisible characters such as zero-width and bidirectional controls remain visible.

- In the XML view, typing a start tag or `</` completes the matching end tag as its own undo step, only when no text follows on the same line ([fixed decisions](project.md#fixed-decisions)). Editions disable this via `xmlView.completeEndTags: false`.
- Typing the full end tag immediately before a completed one steps over it, so the tag appears once. Typing a name and `>` immediately after a `</` completion replaces the completed name, even after deleting or mistyping the completion.
- Enter is an explicit exception, because the user sees and can undo its effect. It inserts the computed line separator and indentation in the XML view and the edition's line-break element in the text view.

#### TC-FID-05 Single strict opening path

Every entry point (file picker, document list, address parameter, drag-and-drop) uses the same strict opening path.

- A dropped file is never inserted into the open document. It opens only when its extension matches the picker filter, and is refused with a reason while a dialog is open or a save is running.
- Input beginning as an HTML page is refused on every entry point.

#### TC-FID-06 Preserved line endings inside edits

Wrapping or unwrapping a selection changes only the tags and leaves all line endings inside the selection untouched.

### Editing

#### TC-EDT-01 Unified editor state

The XML source view and the markup-free text view present one editor state with one undo history, so an edit in either view is one edit.

#### TC-EDT-02 Registry-driven actions

Annotation actions come from the edition's action registry ([format](data.md#action-registry)), are validated when the edition loads, and are offered only where the edition's schema permits the target element.

- `where`, under the word model, places an action `around` whole words, `inside` a word or `both`. Where one stands inside words, dragging with Alt or pressing Shift+Alt with an arrow key selects single letters of one word, and the menu offers the actions that fit the selection. Without the key an action wraps as before.
- `pair` names the element and the label of a second reading. The action writes the selected text and a reading the person types side by side in the element named by `within`. The registry refuses the entry when the schema does not allow both elements there.
- `holds` names an element of which the passage holds exactly one, with no text beside it. The menu leaves the action out elsewhere, and its letter says why.
- `open` on an attribute rule makes its `values` suggestions beside which any other text the schema allows may be typed. A list the schema closes stays closed.
- Where the selection is exactly the content of a marker the chosen action `resolves`, as drawn or as in the source, the action takes the whole marker, as when the marker itself is selected. Every other action, and a selection of only part of the content, stays inside the marker. In the text view, which hides the marks, a selection that would cut a marker takes it whole, also where its action is switched off. Where two markers cross, as in `~~3. Mai~~[?]`, a selection inside one of them stays inside it.
- A letter pressed while an earlier mark is still being checked waits, which the status area says, and is carried out for its own selection afterwards. Escape takes it back. Where the selection changed or a dialog opened meanwhile, the editor says that it was not carried out.
- Accepted by `test/browser/word-letters.test.mjs`, `test/browser/pairs.test.mjs`, `test/browser/passages.test.mjs` and `test/browser/editing-gestures.test.mjs`.

#### TC-EDT-03 Selections across markup

An action may wrap a passage in which every contained element is complete. It inserts only the start and end tags and preserves every byte between them.

- Comments, processing instructions and CDATA sections count as complete, and CDATA text counts as character data. A passage must contain non-whitespace character data, so a selection of only a line break, anchor or empty word is refused as empty.
- Selection boundaries separated from text only by tags shift first inward over boundary-adjacent tags (whitespace between an inward-shifted boundary and the next element stays outside) and then outward over tags of any element still cut. They never cross text or land inside a character or entity reference. A selection up to the end of an element whose tags stand on lines of their own takes the element whole, as where the tags stand side by side.
- White space at the edges of a selection stays outside the new element.
- When the menu opens in the text view, a selection that passes the border of a block or cell at one of its edges and reaches no text there is taken back to the text inside. A triple click therefore selects its paragraph and also offers the parts of TC-EDT-12.
- A selection that still cuts an element, contains an unmatched end tag, or spans a text-view block, cell, page break or column break is refused with a reason naming the element or mismatch.
- A passage containing markup must lie within the text view's displayed region (excluding a `body` inside `teiHeader` or `floatingText`), and unreadable source up to the end of that region is refused with the reading error.
- Wrapping a passage that holds markup beyond the line-break element requires prior schema approval in the worker. On timeout, the dialog states the reason and offers writing without the check while retaining marker-replaced text. When no schema check is available, nothing is written. After a checked wrap, the caret stands after the new element.
- Partial passage writes, such as the date slice offered by the date editor, follow the same rule and are named as drawn. Replaced marker syntax may contain no markup or partial reference, and its remaining text must hold character data.
- The slot `passages` may restrict the markup a passage holds. Disallowed markup is refused with the allowed list even when it also cuts an element, while root, block and schema checks still apply. The SZD test edition permits only its line-break element.
- The slot `writtenForm` sets how a new element stands in the file. `attributeOrder: "alphabetical"` orders its attributes and places an added attribute among those of an existing tag. `block: true` gives the tags lines of their own around whole words or punctuation marks that fill their lines. Removing the element removes these lines only where nothing but blanks shares them with the tags, and otherwise the tags alone, so white space between two words always stays.
- Accepted when wrapping two complete elements under a test edition yields the expected file (`test/unit/passages.test.mjs`, `test/browser/passages.test.mjs`), and for the edges of a selection by `test/browser/editing-gestures.test.mjs`.

#### TC-EDT-04 Positions

Withdrawn as a requirement. The rule on coordinate systems belongs to [architecture.md](architecture.md#editor-state-and-positions).

#### TC-EDT-05 Text roles

An edition assigns each element a text role (`block`, `break`, `cell`, `mark`, `hidden` or `inline`).

- By default `table` and `row` are blocks and `cell` is a cell, so tables need no per-edition setup.
- Cells of a row appear on one line with a visible separator. Typing, deleting or wrapping across a separator, writing between cells, and inserting a line break inside a cell (via Enter or paste) are refused or kept as source with a message.
- An empty cell renders as a box, and `<cell></cell>` accepts typed text. Adding or removing cells or rows belongs to the XML view.
- An entry of `textView.marks` may name an attribute and the values with which the element is drawn as text. Every other element of that name is a mark and shows the value to the stylesheet as `data-value`.
- An edition declares which child of a `choice` element is shown, and the other is protected like hidden markup.
- Accepted when a table fixture renders separated cells and refuses typing across separators, and a `choice` fixture displays one child while refusing removal of the other.

#### TC-EDT-06 Attribute kinds

Each attribute rule in the action registry declares a kind (`text`, `list`, `reference`, `date` or `number`), and the mark card edits and validates the value with that kind's editor before writing. Accepted when a `number` attribute refuses values outside `teidata.numeric` and a `reference` attribute offers its register entries.

#### TC-EDT-07 Attributes of any mark

Registry entries match marks by element name and optional fixed attribute values, and the most specific match wins. They cover newly created marks and marks already in the file.

- The mark card reads and edits attributes of every mark, including marks whose actions wrap without prompting.
- A caret inside nested marks opens the innermost mark, with navigation to enclosing marks.
- A mark whose `xml:id` is referenced within the document cannot be removed from the mark card.
- Accepted when an attribute on an existing fixture mark is edited in the text view under a test registry whose action wraps without prompting.

#### TC-EDT-08 Dates

A `date` attribute accepts calendar-valid `YYYY`, `YYYY-MM` and `YYYY-MM-DD` values through the date value editor.

- Completing an incomplete date from the document date is opt-in for an edition.
- Without a document date, a day-only selection takes month and year from the nearest preceding `@when` with both, names that date and its source text in the dialog, and marks the value as a low-certainty proposal.
- Accepted when a `date` attribute refuses non-existent dates such as `1935-13` and writes valid ones.

#### TC-EDT-09 Direction and joined elements

A block derives its writing direction from `xml:lang` or `dir` and the Unicode bidirectional algorithm, arrow keys move visually, and elements are joined according to `@join` where the edition enables it. Accepted when a right-to-left fixture aligns right and omits the space before a punctuation element with `@join`.

#### TC-EDT-10 Front and back

The text view displays the document's `text` together with `front` and `back`, unless the edition restricts it to a single part. `textView.root: "text"` renders and edits `front`, `body` and `back` as structural sections, while the default remains `"body"`. Accepted when a fixture with `front` and `back` displays and edits both.

#### TC-EDT-11 Further element

Beside the registry actions, the action menu offers any element of the edition's schema with its schema name and description. It behaves like any other mark. `otherElements: false` disables this.

- Before writing, the changed document is checked against the schema in the worker within its time limit, and the status line reports the running check.
- A mark introducing an error is refused with a message naming the parent and, where available from the schema, valid placements. A timeout reports the lack of an answer and leaves the choice to the user.
- Accepted by `test/browser/other-element.test.mjs`.

#### TC-EDT-12 Parts of a text

A registry entry with `replaces` and `within` converts a selection covering the entire text of one paragraph into a structural part inside its parent, such as a salutation inside `opener`. It creates the parent or joins an adjacent one. The core encodes no genre.

- Only tags change, in one undo step and validated against the schema before writing. Partial selections or invalid orders are refused with reasons, and an order refusal states the valid marking order from front and back of the registry.
- Removing the part restores the paragraph and removes an empty parent. It is refused with a reason where attributes of the parent or a responsibility the editor did not write would be lost.
- Accepted by `TC-PRT-01` to `TC-PRT-04` in `test/browser/parts.test.mjs`.

#### TC-EDT-13 Attributes of enclosing elements

From the caret or a selection, the action menu offers, for each enabled registry entry that lists attributes, the innermost enclosing non-mark element with its current value.

- Choosing an entry opens the single dialog, updates only the start tag in one undo step, and writes nothing when unchanged.
- An entry with `wraps: false` applies solely to enclosing elements and is never written by selection wrapping or proposals.
- An unmarkable selection still explains why, and enclosing elements stay reachable from the keyboard. A plain click never opens the menu, also not inside a part, which is restored from the caret with `Ctrl+.`.
- Accepted when setting, editing and removing attributes on a stanza and a table row (selected across cells in a CRLF file) modifies only the target tag.

#### TC-EDT-14 Manuscript layout

The slot `textView` may configure a manuscript layout with `columnBreak`, `lineNumbers`, `headerLine` and `placeLabels`. Without these keys, rendering is unchanged.

- Column breaks render as standalone line dividers and are removable like page breaks, which the status area then says. Page and column dividers use edition templates with the break's `@n`, the page's `@n` and the column letter within the page.
- In line-by-line layout, each line-break element displays a margin line number that restarts at page breaks, column breaks or never, as configured. Lines inside elements marked as headers by an edition attribute value show a label instead and are not counted. Flowing layout draws no line numbers.
- Margin numbers and labels are no part of the document. They are excluded from copying, quoting and edit comparisons and do not affect caret placement or typing. The checks name their findings by the same labels (TC-VAL-08).
- Accepted by `test/unit/textview-layout.test.mjs` and `test/browser/manuscript-layout.test.mjs` on `test/editions/manuscript/` (where the header line "VORREDE" is labelled "Kopfzeile" and numbering restarts at 1 in the second column and on the verso).

#### TC-EDT-15 Companion documents

The slot `companions` gives companion documents, such as facsimiles or apparatus, their roles by root element local name, and a main document links them through `xi:include`. Without the slot, a single file opens and includes remain plain text.

- Only bare file names in the XInclude namespace without `xpointer` and with `parse="xml"` (or omitted) resolve as companions. Any other include form is reported as unresolved.
- Companions open with the main document when selected or dropped together, or when located beside it on the site (for list or address-parameter opens) or in an opened folder (TC-EDT-17). Among files opened together, the main document is the one that includes others and is included by none. Missing, unroled or unreferenced files are reported on open.
- Main document and companions share one editor state and one undo history. An XML-view switcher displays each companion in its own view, while navigation to a main-document location (next open spot, facsimile page) returns to the main document. Typing at one spot in a companion coalesces into one undo step, and companion edits mark the document changed.
- Every companion preserves its line endings and obeys the encoding rules of TC-FID-03.
- Cross-file checks treat the document set as one unit. Faults apart from open work (TC-SAV-04) are duplicate companion includes, `xml:id` values declared across multiple files, and companion pointers (`@corresp`, `@target` and similar TEI pointer attributes) to undeclared identifiers, with a notice that an interrupted multi-file save can leave dangling pointers (TC-SAV-08).
- Accepted by `test/unit/companions.test.mjs` and `test/browser/companions.test.mjs` on `test/editions/codex/`.

#### TC-EDT-16 Going to a passage

The slot `goTo` configures a passage target (element, identifying attribute, label and citation parser) for a toolbar field in the text pane. Without the slot, the field does not appear.

- The field lists document values and moves the caret to the first text character of the matching element in either view, with the focus in the text and no byte changed. `goTo.includeUnidentified` also offers passage elements lacking the identifying attribute by their source line number. Opening another document empties the field.
- Missing values are reported, and duplicate values jump to the first match and report the count. Matches are located via the scanner, so tags in comments or attribute values are ignored.
- Accepted by `test/unit/goto.test.mjs` and `test/browser/goto.test.mjs` on `test/editions/books/`.

#### TC-EDT-17 Documents of an opened folder

The slot `folder` lets a person open a local folder in the document list. Without the slot, and in the reading version, no folder is offered.

- If the folder contains the edition's named document index, that index supplies collections, order and titles, and missing files are reported. Otherwise every top-level XML file except companions is listed.
- Folder documents precede served-index entries. One that shares a literal path (without resolving `..`) with a served-index entry replaces it once. If the served entry was already open, the folder entry is not marked open until reopened from the folder.
- Each entry shows its working state and open spots as read when the folder opened. Later disk changes update only the open document and files saved from the editor.
- Folder documents open through the strict opening path together with companions beside them. With File System Access, the folder opens with upfront write permission (TC-SEC-04) for in-place saves. Without it, a file input reads the folder, saves download locally, and list entries retain their initial snapshot.
- A program around the editor may give the folder at the start (`folder.open`). The list then offers no other folder, and the save path stays the one of an opened folder, with comparison, read-back and in-place writing also without File System Access. The core stores none of what it exchanges with the program.
  - The program is told before a document opens and may refuse it with a reason. It learns of every edit and hears whether the open document is still the file of its folder or was saved as a new one.
  - It can take and set back unfinished work, including a comment being written, data files and a field of the attached file that is still being typed in. It gets the files as they were read for the document and is asked again where the person worked on while they were read.
  - It may refuse a change of the register (TC-REG-07) before anything is written.
- Accepted by `test/browser/folder.test.mjs` on `test/editions/books/` (with and without index, opening, in-place saving, slot absence, and a folder given by a program), by `test/browser/folder-program.test.mjs` for what a program is told and gives back, and for a comment being written by `test/browser/comments.test.mjs`.

#### TC-EDT-18 Word model

An edition that encodes every word as an element configures the slots `words`, `textView` and `xmlView.fold` so that the text view operates on words. Without `words`, editing behaves as standard.

Accepted by `test/unit/words.test.mjs`, `test/unit/word-writing.test.mjs`, `test/unit/text-breaks.test.mjs`, `test/unit/wordproposal.test.mjs`, `test/unit/pairs.test.mjs`, `test/browser/words.test.mjs`, `test/browser/word-letters.test.mjs`, `test/browser/pairs.test.mjs` and `test/browser/word-proposal.test.mjs` on `test/editions/words/` (`@lemma`) and by the absence case in the SZD edition.

##### Typing and selecting words

- Typing or deleting inside a word updates its text and every reading attribute that equalled the old word text, in one undo step, preserving file quoting and all other bytes. Typing outside a word, typing a space at a word edge, editing across two words, or deleting a word's last character is refused with a reason.
- Typing, composing with an input method or pasting over a selected word replaces its text by exactly what was entered, even where both begin or end with the same letters, and one undo restores the file.
- Pointer and keyboard selections snap to whole words in forward and backward drags (overtyping replaces the word text, wrapping goes around the element), while search matches stay exact.
- A caret placed other than by arrow keys strictly before the first word (such as on leading page or column dividers or via `Ctrl+Home`) rests outside that word.
- In line-by-line layout, clicking a line number or pressing Shift+Home/Shift+End inside a line selects the manuscript line from its line break to the next break or block end, even across word interiors, without extending an existing selection.
- Deleting a selection of whole words removes each selected unit individually with its surrounding whitespace, and so leaves intervening comments and line breaks. It is refused where it would remove a kept element, part of a word, or a non-block container's sole word.
- `Mod-Backspace` and `Mod-Delete` delete only within the current word's plain text and refuse to reach past one word. `Tab` and `Shift-Tab` explain that indentation belongs to the XML view, and `Escape`, then `Tab` leaves the text.
- Empty word elements render as tooltip-bearing boxes, are selectable with Shift+arrow, edited via the TC-EDT-13 dialog, and protected against adjacent Backspace/Delete.

##### Splitting and joining words

- A space typed inside a word splits it into two elements that copy the attributes in order and take each part's text as reading. A reading diverging from the word text refuses the split, except attributes in `words.splitReset`, which then take each part's own text, and those in `words.splitKeep`. The status area names a value given up.
- If the split word carries an `xml:id`, the edition's ID function assigns the second part's ID from the original ID, preceding line-break attributes, all document `xml:id` values, text and reserved indices. The split is refused if no free ID can be guaranteed.
- Reserved indices load once on document open from the JSON file named in `words.reserved` (in the site folder, in the opened folder per TC-EDT-17, or chosen alongside a local/dropped file). Only objects mapping names to non-negative integers or lists thereof up to 4 MiB are accepted. Missing, oversized, malformed or non-matching files pass `reserved: null`, and a refused split explains why. Where a split is written without them, the status area names the new identifier and says that its use in another file is unknown. A join gives out no identifier.
- Backspace at a word start or Delete at a word end joins adjacent words with their reading and `words.splitReset` attributes, absorbing one intervening line break. A line break that Enter wrote and no undo has touched since is taken back first. Across block boundaries, the keys retain standard behaviour.
- Joining is refused when punctuation, text, comments, other elements or multiple line breaks intervene, when only the second word has a reading, when the second word has an unshared attribute value, or when the document or a companion points to its `xml:id`.
- Under `words.splitKeep`, a value that equalled the word text follows the text of each part. A diverging one stays whole on the first part, and the second takes its own text.
- On joining under `words.splitKeep`, the value of the first word stays alone where it differs from that word's text and the second word has only its own text as value. Every other pair of values is put together. A diverging reading that belonged to the first word alone therefore stays without the text of the second, and a kept reading that happens to equal the first part is put together with it.
- Under `words.splitKeep`, the status area names the resulting value after every join, and the value that was not added, because the file does not record who wrote either of them.
- A companion keeps the passages it places in the text whatever happens to the words they end at. Typing in, dividing, joining or deleting a word whose `xml:id` a companion points to, or which stands right behind the start anchor or right before the end anchor of an apparatus passage, is carried out. The status area then names the word and the files to check, once while typing in the same word, and the check afterwards names a pointer whose target the deletion removed.

##### Line breaks and kept elements

- `words.keep` names elements a word never loses in the text view, empty or with content. A word holding one is not deleted, cut or written over, letters selected across one stay, and no edit empties it or leaves it alone in a word. A CDATA section counts as content, a comment does not. A refusal names the element by its label in the action registry or in `textView.marks`, otherwise by its element name.
- Without `words.keep` the line-break element of the text view is kept, so letters selected across a line break inside a word are neither deleted nor written over, while Backspace and Delete beside the break still remove it.
- A line break tied to the image (`facs` or `facsimileZones.attribute` with a value) or named by a pointer of the document or a companion is never deleted in the text view, with or without the `words` slot.
  - Backspace and Delete beside it are refused. Deleting, cutting or typing over a selection that holds it takes the letters and spaces and leaves the break, even where its line becomes empty, and the status area says that the line of the manuscript stays.
  - A word with a tied break inside is neither deleted nor written over, and letters across that break stay, even where `words.keep` does not name the line break.
  - Among words, tied page and column breaks inside such a selection stay too, and deleting whole words leaves every break between them.
  - Otherwise an untied line break goes, as one written with Enter does even where it has an identifier of its own. The space between its words stays, except where the `@break` of the break is `no` or the `@join` of a word joins them, and the status area says so.
  - Where a selection holds both kinds, one sentence says that only the untied ones went.
- Enter at a word edge inserts the line-break element before or after the word, absorbing the space between words on the same source line. Inside a word, it inserts the configured in-word break attribute (such as `break="no"`) or, with `words.breakInside: true`, a bare line-break element. It is refused when neither is configured or beside an existing in-word break. Backspace or Delete right after Enter restores what stood there.
- Under `textView.enterWrites: "element"`, with or without the `words` slot, Enter and pasted line breaks inside words write only the line-break element with no source newline or indentation. `textView.writeEmpty: "as-file"` matches the file's empty-element form.
- With `words.newBreakId` each line break that Enter or pasted lines write receives an identifier of its own, and none is written where the edition cannot prove one free.

##### Paired and normalised readings

- A pair of readings (`pair` in the action registry) stands inside the word around the selected letters or, for a word selected whole, around its text, and around several words as they are. A selection that has a pair of the same action takes no second one.
- Writing, changing and removing the pair are one undo step each, after which the status area says what the word reads. The first reading keeps its bytes, an unchanged second reading changes no byte, and removing the pair takes the lines of its tags with it. With `writtenForm.block` each tag inside a word takes a new line where only a tag stands beside it, with the indentation of the lines before.
- The dialog starts with what the word's normalised reading says of the passage where that differs from the text, then with the most frequent second reading of the same first one in the document, then with the text itself.
- `words.normalised` names the attribute that follows the second reading. It is rewritten when a pair is set, changed or removed and when its second reading is typed in the text, but only where its value followed from the readings before. Any other value stays, and the dialog and the status area name it beside the value the readings give.
- A second reading with marks inside is changed in the text and not in the dialog. A pair whose identifiers other places point to is not removed.

##### Reading of the word at the caret

- A word's reading is edited via the TC-EDT-13 dialog, applying on Enter and cancelling on Escape.
- `words.field` adds a line below the text that names the word at the caret and one configured attribute. Its field opens by button or F2, edits the attribute in one undo step and gives a status reason outside a word. The first `Escape` reverts unapplied text, the second returns focus to the editor.
- Where `words.field` edits the attribute of `words.normalised` and `letters` is given, that line proposes a value from the edition's table of letters, without the field being open, for a word whose reading was changed or written since the document was opened. A person takes it over with Alt+Enter or a click in one undo step, or enters another value.
- The word waits for a value as long as its attribute holds what the change left there. Giving a value ends that until the reading changes again, and so does undoing the change.
- No proposal is made for a word nobody touched, with an abbreviation or another element of `words.firstChild`, with an element of `except`, or with a sign that is neither a plain letter nor named in the table.
- In a narrow line the references to a mark and a comment are shortened before the word, its reading and the proposal.

##### Folding, spacing and notes

- Attributes listed in `xmlView.fold` fold into a marker (`#`) with a tooltip, opened by click or by moving the caret inside the tag, for tags up to 64 KB beyond the viewport. A toggle unfolds all. The caret's element, its pointer targets and covering stand-off apparatus anchors around the caret always stay unfolded.
- Folding is display-only. User edits that would delete a folded attribute are refused until it is unfolded, while undo/redo, Alt+arrow line moves and search replacements pass.
- Where configured, `@join` controls inter-element spacing in flowing text.
- A note on an edit of words, such as a value given up by a split or a passage of a companion at the word, stays in the status area beside the findings of the checks. It ends with an edit elsewhere, an undo, another edit of the structure of words, another report, another document or its button. Only letters typed on in the same word leave out a repeated note, and what they add joins the note that stands.
- A note takes one line of the height the area has, so the text does not move, and a button shows a longer one in full.

#### TC-EDT-19 Stand-off apparatus

The slot `apparatus` declares a stand-off apparatus, with anchors in the open document and entries in either the open document or a named companion (TC-EDT-15). Without the slot, no apparatus UI appears.

- For the caret or selection, the editor lists every covering entry (nested and crossing, outside-in) with its type and texts, and treats anchors inside words like any other. An entry pointing via `@sameAs` displays the target entry's texts (listed after it if rangeless), and neither text is editable from that entry.
- Missing or duplicate anchor targets, reversed ranges, dangling `@sameAs` references, and missing or unlisted types are reported as findings without automatic repair. Missing targets in another file remain in the cross-file check.
- Creating an entry inserts unique-ID anchors at both selection ends and appends the entry after the last one in the container, all in one undo step across files.
  - The anchors move over cut tags per TC-EDT-03, never stand inside the entry container, and match the first anchor's form or the configured form. When `word` is configured, ranges expand to whole words with anchors outside word elements. Otherwise anchors sit at passage ends, and word-model editions list the anchor element in `keep`.
  - The entry uses the last entry's indentation (or configured indentation) and the file's predominant line separator. Empty texts are written only when required or configured.
  - Ranges may span breaks, marks, running heads and other anchors, and may cross other entries.
- Where `ids` names the form of new anchors, an anchor of that form that no entry and no other pointer names is reported as a notice at its place. It never blocks acceptance, and an edition that wants it to asserts it in `projectRules`.
- Elements named in `outside` hold no new anchor. An anchor whose place lies inside one goes before its start tag or behind its end tag, so both anchors stand on one level.
- An entry with a range that lacks a text marked `wanted` counts among the open places of the open document. F8 opens the comment in the comment field at the empty text, which is written into its empty element or an element of its own.
  - An entry that shows the texts of another through `@sameAs` counts with that one, whose missing text can be written there, since it changes no text either entry shows.
  - The document list, which reads files without their apparatus, does not count these entries.
  - Such an entry stands in the document already, and its card and its row in the list name the missing text. An open note (TC-EDT-25) is no entry yet, stands beside the document and is listed under the open notes.
- Markup-free entry text is edited by diff to preserve unchanged slices and character references, and changes too large to align are refused.
- Deleting an entry removes it with its preceding whitespace and any unreferenced empty anchors in one undo step. Anchors with content stay, and deletion is refused while another entry references the entry via `@sameAs`.
- Accepted by `test/unit/apparatus.test.mjs` and `test/browser/apparatus.test.mjs` on `test/editions/codex/` (`listApp/app` in a companion) and `test/editions/apparatus/` (`noteGrp` with `@target` and `@targetEnd` in the same file).

#### TC-EDT-20 Counted passages

The slot `numbering` lets an edition count passages, such as the chapters and verses of a book. Without the slot, and in the reading version, no such view appears.

- A view beside XML and text shows one outer passage at a time, each inner passage in a row with its number, and line, column and page breaks as small signs. Text that belongs to no passage has a row of its own. A long undivided text is shown in portions.
- A click or `Enter` on a word lets the next passage begin there. The expected number follows the passage before the word. After the last number of the count that the edition supplies, the next outer passage is expected, and without a count the number goes up. The person can enter another number, a part (`4b`) or a joined one (`4-5`), skip one, or let the text from a word on belong to no passage.
- An outer passage divides the paragraph around it, begins its first inner passage with it, and counts the inner passages behind it from there. Removing it joins both halves of the paragraph again and keeps the inner passage it began, which then counts on in the outer passage before it. Undo restores the state before.
- Elements named in `leads`, such as a line break or the start anchor of a comment, go with the first word. Those in `between`, such as a page break with its running head, stay between two passages. A mark that begins with the word goes with it as a whole. A word inside a mark, inside an element of `between` or outside the counted part is refused with the reason at the word.
- A number in use is refused with two offers, moving that passage here or shifting it and those behind it. A passage whose `xml:id` a pointer of the document or a loaded companion names is neither renumbered nor removed. An inner passage can still move, because it keeps its identifier.
- Missing, transposed and surplus numbers are named at their row without any repair. Words behind the signs of `likelyAfter` are marked on request only, and none is set by the program.
- Each edit is one undo step. Before it is written, the editor compares both states and refuses an edit after which anything differs but the tags of passages and divided paragraphs and the white space around them.
- Accepted by `test/unit/numbering.test.mjs` and `test/browser/numbering.test.mjs` on `test/editions/counted/`.

#### TC-EDT-21 Search in all documents of a folder

Once a folder is open (TC-EDT-17), the right column offers a search over all its documents. No key of the edition switches this on, and the reading version has no search.

- Hits stand by document, each with some words around it and with page, column and line as the text view labels them, or with the line of the file. A click opens the document at the hit after the question about unsaved work.
- A word is found by what is written and, where `words.normalised` names its attribute, by its normalised reading, across marks and line breaks inside it. Several words are found one after the other. Case, marks over letters and punctuation do not count, and a switch restricts the search to the letters as written.
- The table `words.normalised.letters` lets a special letter be found by its plain form. `words.normalised.searchLetters` gives a letter another plain form for the search alone, so the proposals for a normalised reading keep theirs.
- The open document is searched as the editor holds it, every other one as it is on disk. The documents are read off the main thread one after the other, and a new query ends the one before it.
- Accepted by `test/unit/foldertext.test.mjs` and `test/browser/folder-wide.test.mjs`.

#### TC-EDT-22 Signs and texts with their elements

The slot `insertions` names signs and texts that a person enters without writing tags.

- A palette at the caret shows the signs in the groups of the edition, each with its name, and before them those used last in this browser. It stands below or above the line of the caret and never covers it. Arrow keys, Enter, Escape and the pointer operate it, and a sign that does not fit the place is switched off.
- The palette opens by Ctrl+comma, by a typed sign with several meanings and by a button at the end of the line about the word, or in the bar of the text where the edition has no such line and the XML view shows no menu of files. The XML view offers the plain signs alone, and the reading version has no palette.
- A plain sign goes into the text as if typed. A sign with a form is written in the elements the form names, beside a word outside the marks that end or begin there, or at the caret in it. A sign set at the start or end of another gets elements of its own and never enters those the slot wrote around the first. At the end of one of two paired readings (`words.firstChild`) it stays in that reading, since between the two it would count as one of them.
- Typing writes a form only where the edition marks the sign as `typed` and one such form fits the place. Otherwise the person chooses, and nothing is written before. The status area names the form after each insertion, so a sign of the source and one of the editors are never confused silently.
- A sign with a form is refused with the reason inside a longer typed or pasted text, over a selection, at several places at once and where no form of it fits.
- An insertion is one undo step. Backspace, Delete and the deletion of a selected sign take the sign with the elements of its form, inside a word as well, and leave the white space that parts two words. Elements that carry an attribute the form does not name stay, because it can be a statement of a person, and so do the elements around a word. The only text of a word or a mark is not taken from it.
- With `writtenForm.block` the elements take lines of their own only where the word fills its lines.
- A form with the word element takes several words, each in an element of its own with an identifier from `words.newId`. Nothing is written where the edition cannot prove an identifier free. The word waits for a normalised reading as any other written word does (TC-EDT-18), unless the form gives it one with `{normalised}`, in the spelling of `words.normalised.letters`.
- The slot check refuses a sign whose form is missing and a sign that typing would write in two forms at one place, and `tools/check-edition.mjs` compares the forms with the schema.
- Accepted by `test/unit/insert.test.mjs`, `test/unit/edition.test.mjs`, `test/unit/edition-tools.test.mjs` and `test/browser/insertions.test.mjs`.

#### TC-EDT-23 Exchanged words

- With `insertions.exchange` the action menu marks the first and the last selected word as exchanged. The edition decides whether the first word alone is repeated after the last or the whole passage in the right order.
- At one of the two marks the same place in the menu takes the pair back. A pair is recognised by its elements, by exactly the attributes of the slot and by the repeated words with their markup, so a mark to which a person changed or added anything since stays and nothing foreign is deleted.
- Words with a line break or an anchor inside, and a selection that cuts a mark, are refused with the reason, because the repetition would write an anchor twice.
- Accepted by `test/unit/insert.test.mjs` and `test/browser/insertions.test.mjs`.

#### TC-EDT-24 Number of a Roman numeral

- Where a registry attribute declares `roman` and has no value, the dialog fills its field with the number the marked text reads as, quotes the text and asks for a check. Nothing is written before the person confirms.
- A text that does not read as one numeral, or in which a larger number follows a smaller one, gets no proposal.
- Accepted by `test/unit/insert.test.mjs`, `test/unit/actions.test.mjs` and `test/browser/insertions.test.mjs`.

#### TC-EDT-25 Comments beside the text

The slot `apparatus` also gives an edition a content for its comments in the right pane. The rules of TC-EDT-19 for entries and anchors hold unchanged.

- The list shows the comments of the open document in text order, each with kind, words, texts and place, and marks those of the page in view. A click goes to the passage, and the comments at the caret stand above the list. An entry without a place is listed and says so. The list is drawn in portions.
- A comment is written in this field while the text stays readable and usable beside it, in a narrow window below it. The passage written about stays marked in the text. Typed text is dropped only after a question, also where another document finishes loading meanwhile.
- A comment can stay open as a note, without kind, without some of its texts or as a mere mark. A note stands in the [work file](data.md#work-file) beside the document with its first and last word, its writer and its time, and never in the document. The form stays open until that file holds the note. The list of open notes filters by person and says that notes are no faults.
- A finished note becomes an entry with its anchors in one undo step, and undo opens it again. On disk the note counts as settled only after the document with its entry was saved. A note somebody rewrote after the entry was made from it stays open. A program that keeps drafts gets the notes that became comments and gives them back with the draft, so the save after it settles them as well.
- The work file is written after each change of a note and read again before each write.
  - Notes of others stay, and a note changed on both sides is kept in both versions, each once also after a second click. A note missing in the file is written again, since the editor deletes none.
  - A file that cannot be read or comes from a newer version is left as it is, and a document that was not opened from a folder with write access keeps no notes. In both cases the field says why.
- A comment whose words changed after it was written, or after the editor first saw it, is listed for review with the earlier words until a person confirms it. A note shows the words at its place now and the earlier ones where they differ. A note whose words are gone stays in the list as without a place.
- The first reading takes the words of the text as it was opened, also where the person has typed since. Where it fails, the field says so, and the next edit starts it again.
- The search finds comments and notes by words, kind and person, in an opened folder also across its documents, and a hit opens its document at the passage.
- `apparatus.writer` adds a field for the person, which is filled in once and proposed afterwards. With `append`, the name ends each text and is recognised there.
- The reading version lists and searches and writes nothing.
- Accepted by `test/unit/comments.test.mjs`, `test/unit/docsync.test.mjs`, `test/browser/comments.test.mjs` and `test/browser/folder-program.test.mjs` on `test/editions/comments/`.

### Saving and working state

#### TC-SAV-01 Saving in every state

A file remains savable in every working state, including when not well-formed, while the working state displays what has been checked.

#### TC-SAV-02 Nothing to save

Saving text identical to the opened or last saved version writes nothing and reports that state. An editor record is added only alongside a text change, which includes an explicit acceptance. A document without a file handle (from the document list or address parameter) can be saved unchanged as a new file without an editor record.

#### TC-SAV-03 Check before the write

All programmatic edits (editor record, role declaration, acceptance, acceptance withdrawal) pass a single check before bytes reach disk.

- The check verifies that the text encodes cleanly, that previously well-formed text remains well-formed, and that an independent parser resolves every identifier referenced by a new record exactly once.
- Save edits are planned off the text. They enter the editor state only after the write succeeds and only if the editor text still matches the planned snapshot, regardless of selection or focus changes. Refused or failed saves therefore leave editor text and acceptance memory untouched.
- A failing programmatic edit is dropped alone with its reason, naming the omitted record, while other valid edits and user text still save.
- Acceptance and accepted-proposal role declarations run the same check when triggered. Acceptance withdrawal modifies one attribute without referencing identifiers, so it does not require well-formedness.
- Records referencing identifiers are written only when the parser can read the text. On malformed text, they are omitted while user text saves, with a notice that the record will follow on the next well-formed save.

#### TC-SAV-04 Truthful acceptance state

An acceptance failing its pre-write check is never written. The editor retains the accepted state until a new acceptance or document open, and every save whose text still claims acceptance while differing from the accepted text withdraws it, including after undo. An unwritable withdrawal is displayed continuously in the working state as a contradiction between state and text.

- Faults the checks of pointers and companions find are counted apart from places of open work. Schema findings, project rules that decide the acceptance, and a malformed or unchecked companion always withhold the acceptance.
- A fault that came since the opening withholds the acceptance. One that stood in the opened files is named as such, leaves the text ready and is taken along only when the person confirms a question that lists every such fault, and the note of the acceptance says how many there were.
- What was there is read from the opened text itself, also where its check answers after an edit, and by each missing target alone, so a repair beside it or a save under a new name leaves it known. A companion missing on opening leaves what lacked its target because of it known.
- Files that open damaged, or whose opened text a check could not finish even when asked again, give their known faults with the first state that can be read as a whole, and the message then says that their origin is not known.
- Accepted by `test/unit/state.test.mjs` and `test/browser/companions.test.mjs`.

#### TC-SAV-05 Verified read-back

A file counts as saved only after the write stream closes and the bytes read back match the encoded bytes.

- A browser download is reported as handed to the browser and leaves the document marked unsaved. Save edits enter the editor at handover, so the editor matches the downloaded file.
- If closing or read-back times out or mismatches, the file enters an unknown state warning that bytes may have been written. Every subsequent save prompts with that cause, even for unchanged text or unchanged modification time, and overwrites only on explicit confirmation. Only a confirmed write or opening a document clears this state.

#### TC-SAV-06 Overwrite protection

Before writing, the editor compares the file on disk with the last read version and overwrites an externally modified file only on explicit user confirmation. A place that does not answer at all says nothing about the file and stops the save with its reason.

- A document without a place on the disk, such as one of the site or a dropped file, gets its place at the first save.
  - Where its source has changed since it was opened, the editor says so before the save dialog opens, and the person chooses a place or cancels. This holds for data files of the site as well. An unchanged source asks nothing.
  - Where the site answers too late for a comparison, the editor says that instead. A site that cannot be reached counts as unchanged.
- A document or data file opened without a handle that this browser has saved before is compared with what was saved then. Where the opened text lacks the saved state, as after a reload or with an old copy given again, the editor says so when the document opens and asks before the save dialog opens. The question is settled anew at the first save, since another window may have saved meanwhile. For a data file only the save asks, and no notice appears when it opens.
  - A document of the site is known by its address, a given file by its name and a checksum of its whole content. For this the browser keeps the names of the files and a checksum of the last state, and no text.
  - Once the site has shown the saved state, no later version of it counts as older. Where the site took in the saved state and moved on before this browser opened it, the newer version is still said to be older, since only a state seen can be compared.
  - A given file counts as an old copy only where it was saved under its own name, so a template from which other files are made asks nothing. A copy of a state between two saves, an old copy under another name and anything saved from another browser or profile are not recognised.
  - Where the browser cannot keep this, the first save names the consequence, a reload that shows the older text of the site or an old copy that is not recognised.
- After such a question, and for a save as new file after a conflict, the dialog proposes a name under which this browser has not saved the document before.
  - For a file opened from the disk the browser keeps no names, so after two such conflicts in a row the same name is proposed again, and only the browser's question about replacing the file protects it.
  - A data file is read only under the name the edition gives, so its name stays and the question asks for another folder.
- What a file chosen in the dialog held cannot be compared, because the browser empties it before the editor receives it. Whether it shall be replaced is the question of the browser. A write refused after the dialog says that the chosen file has been emptied if it existed before, which the editor cannot tell.
- Accepted for the first save by `test/browser/first-save.test.mjs`.

#### TC-SAV-07 Visible failures and time limits

Every failure on the save path, inside a worker or in an unhandled promise reaches the status area with its cause, and every save-path step completes within a time limit with a message.

#### TC-SAV-08 Atomic-intent multi-file save

A document with companions saves as one coordinated operation over its files.

- Only files differing from their last read or written state are written, including the main document when a companion edit triggers an editor record. If nothing changed, the message reports all files unchanged.
- Permissions and disk comparisons (TC-SAV-06) are settled for every target before the first byte is written. Any refusal or cancellation writes no file. A file modified on disk after settlement prompts again at its own write, while previously written files remain written.
- Companions write first and the main document last, each verified by its own read-back (TC-SAV-05). A mid-sequence failure names both the written files and the failed file. Without File System Access, each changed file downloads under its own name.
- A document without disk handles (new, served or dropped) saves with its companions into one chosen folder under its include names, prompting before overwriting any existing file.
- Save-as prompts for the new document name (rejecting names invalid for includes or colliding among files) and target folder, derives companion names from the new name (such as `kodex-buch.facs.xml` becoming `neu.facs.xml` beside `neu.xml`) and updates the includes. It settles all targets without overwriting opened files and writes all files before switching the editor to the new handles, applying renamed includes outside undo history.
- A save interrupted between files is detected on next open through companion pointers targeting missing main-document identifiers and, under `apparatus.ids`, through anchors of the main document that no entry names (TC-EDT-19).
- Acceptance covers companion texts as well, so companion edits after an acceptance count as changes.
- Accepted by the save cases in `test/browser/companions.test.mjs`.

#### TC-SAV-09 Working state per division

The slot `acceptance` tracks the working state per outermost division, so files holding separate divisions can be accepted independently without conflicting when merged into one header. Without the slot, whole-document state stays in `revisionDesc/@status`. The records are described in [data](data.md#editor-record-and-working-state).

- Acceptance appends one `change` with `status="approved"` whose `@target` lists the `xml:id` of every outermost division in the open document (not companions). A subsequent save of modified text appends `status="draft"` listing only this document's accepted divisions, leaving `revisionDesc/@status` unchanged.
- A document counts as accepted when the last `change` in document order naming each division approves it. A division lacking `xml:id` or a document lacking divisions refuses acceptance with a reason.
- Every state consumer (badge, pre-write check, document index, acceptance record) evaluates state in the edition's scope, and withdrawal notices name the divisions even when the document was partially accepted.
- Optional compatibility keys preserve legacy record formats byte for byte (reading divisions inside `body` only, reading state from the first division, repeating `@target` and `@who` with a fixed note on withdrawal, and scoping per-division state to documents assembled via `xi:include` with `@href` under the `xi:` prefix). Merging records across files remains user work.
- Accepted by `test/unit/scope.test.mjs`, `test/unit/scope-options.test.mjs` and `test/browser/divisions.test.mjs` on `test/editions/books/`.

### Validation and checks of the edition

#### TC-VAL-01 Well-formedness

Well-formedness runs off the main thread after a typing pause using one parser (libxml2 in the worker). An unrun check states that fact and never reports the text as malformed.

- Parser limits (nesting depth, name or value length, memory) are identified strictly by error code, never by message text, and reported as unchecked. Well-formedness and RELAX NG validation parse with the same [options of libxml2](architecture.md#workers), so deeper documents stay checkable, the line of a fault stays accurate past 65,535 (for findings on nodes see TC-VAL-09), and duplicate or non-NCName `xml:id` values defer to schema validation.
- Under declared XML 1.1, the editor evaluates the `Char` and `RestrictedChar` productions of XML 1.0 and XML 1.1 directly. It reports 1.1-forbidden characters and raw restricted characters as faults, recognises 1.1 line ends, and accepts valid 1.1 documents. Because entities are not expanded, a failed 1.1 read on a document declaring entities is reported as unchecked (naming entities) unless the fault was found directly in the text.
- The verdict that a text is well-formed arrives before its references and status are read, and the switch to the text view waits for this verdict alone.
- Warnings alone leave a document well-formed. Lone surrogates and empty texts are flagged directly with line numbers before the parser runs.
- A file that opens damaged, malformed or with Git conflict markers, opens with the caret at its first fault, unless the person moved the caret or edited meanwhile, and the message names the file until the text is edited.

#### TC-VAL-02 Schema set and project rules

Every entry in the edition's schema set runs and reports its own result, with fallback entries running only when no other entry loads. Version 1.0 validates with RELAX NG, and XSD enters when an edition or trial requires it.

- The slot `projectRules` names a Schematron file, which the validation worker evaluates directly via libxml2's XPath 1.0 engine without compilation, because Chrome no longer offers native XSLT.
- The supported Schematron subset is a strict allow-list covering phases, patterns with first-matching rule, rule-scoped scalar `let`, `assert` and `report` with `role` severity and diagnostics, and messages with `value-of` and `name`. Unsupported constructs (such as node-set variables, top-level lets, abstract patterns or rules, groups, inclusions, parameters, flags, subjects or XSLT functions) are refused by name, so no rule is silently skipped.
- Editor startup and `tools/check-edition.mjs` validate the rules file against the allow-list and verify that all configured phases exist.
- The automatic phase runs after every schema-clean validation and presents findings alongside schema results with severity, rule, message and line. On-demand phases run in a project-rules dialog. Rules read the document together with its companions in place (TC-EDT-15) and name file and line for companion findings.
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

F8 goes to the open place that begins at the caret, or else to the next one, and pressed again it goes on until each one was reached. A placeholder of the template in the header is shown in the XML view. The next place in the shown text brings the text view back where F8 had left it, and the note on the placeholder goes. A view the person chooses meanwhile stays. Accepted by `test/browser/editing-gestures.test.mjs`.

#### TC-VAL-07 Pointers into other documents

The slot `externalTargets` declares a rule placing `@facs` and `@resp` pointers in external documents. Without the rule, every pointer must resolve inside the open document.

- An external pointer not found in the open document is neither reported missing nor marked resolved. It counts neither as open work nor as a fault, and the status area reports the count of unchecked pointers with the first example.
- A pointer whose target exists in the open document is always checked locally (catching wrong target kinds or duplicate IDs), even if the rule matches it.
- When external document identifiers are available (when all included companions under TC-EDT-15 are open), external pointers must resolve against those identifiers by fragment after `#` and required element kind, without resolving non-matching pointers.
- Accepted when a document with external line-break zone pointers passes acceptance under a test edition with the rule (reporting unchecked pointers), is named with its pointers as faults without the rule, resolves when opened with its facsimile companion, and reports a missing pointer after editing a companion zone ID.

#### TC-VAL-08 Findings named by manuscript place

With `textView.lineNumbers`, a finding inside the shown text is named by page, column and line as the text view labels them, and the line of the file follows its message.

- A finding outside the shown text or in a companion keeps its line of the file, as does every finding of an edition without the key.
- Findings wait for the answer of the worker that computes the places. A later outcome of the checks supersedes a waiting list, and without an answer the list appears with the lines of the file.
- Accepted by `test/unit/manuscript-places.test.mjs`, `test/unit/check-worker.test.mjs` and `test/browser/manuscript-findings.test.mjs`.

#### TC-VAL-09 Lines of findings in long documents

Every finding that leads into the text leads to the line it is about, however long the document is.

- The line of a node beyond 65,535 is derived from the text by the order of its markup, in one shared place for schema validation and project rules, with or without companions in place.
- Where text and parsed tree do not agree node by node, the finding says that its line is not known and offers no jump.
- Accepted by `test/unit/nodelines.test.mjs` and `test/browser/project-rules.test.mjs`.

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

Function slots (`x-function` in the slot schema) take pure functions receiving text and facts and returning data, never edits or file handles. Because edition code runs with page privileges, the edition operator is responsible for it (stated in adaptation guides). The test edition fills no function slot.

#### TC-EDN-06 Core version and integrity

The core carries its version, build commit and file hash manifest (`docs/core/MANIFEST.sha256`), and an automated check detects any modified core file.

#### TC-EDN-07 Localised labels

The core ships English (default) and German interface labels without any edition-specific strings. An edition selects a language and may override individual keys while `edition.schema.json` slot descriptions remain English. Accepted by `test/browser/language.test.mjs` (default English including worker checks, German with override, unknown language refused in English) and `test/unit/labels.test.mjs` (key and placeholder parity across both locales and code lookups).

#### TC-EDN-08 Minimal edition surface

An edition declares only the TEI elements and attributes its texts need, and the editor displays no field, action or label for anything else. Accepted when a minimal poem test edition declaring only `lg`, `l` and `persName` shows nothing beyond them without touching core files.

### Facsimile, registers and proposals

#### TC-FAC-01 Edition-declared facsimile source

The edition declares how document pages are located (an IIIF manifest from an ID pattern and URL template, or TEI `facsimile/surface` elements per TC-FAC-02). Resolution tries a user-entered URL first, then the edition manifest, then TEI surfaces. Unloadable pages are reported while text and annotation stay usable. A corrected document identifier loads the manifest it names, unless the person entered another address.

#### TC-FAC-02 Local page images

Images named by `facsimile/surface/graphic` and linked via `pb/@facs` or `surface/@start` can load from a user-opened local folder alongside IIIF.

- A facsimile added to the open document is shown without opening it again.
- Graphic paths resolve by the longest matching path suffix inside the folder without reading outside it, reporting missing or ambiguous files.
- For served-list documents, relative graphic paths resolve against the document URL. Document URLs are untrusted input limited to `http` or `https`, and object URLs created for local files are revoked when pages rebuild.
- Accepted when a two-surface fixture displays its second page image and reports a missing one.

#### TC-FAC-03 Facsimile image service

The slot `imageService` maps a surface's `graphic/@url` or `pb/@facs` together with its surface to an IIIF Image API service description.

- Each `pb` displays the surface named by its `@facs` regardless of surface order, so an excerpted book starts on its own page.
- Service URLs load only over `http` or `https` and report unloadable pages. For local files, a user-opened image folder takes precedence for offline use, and absent service mappings fall back to the document URL (TC-FAC-02).
- Accepted when a test edition displays an excerpted book's second surface via a mock service, while an edition without the mapping requests the document URL directly.

#### TC-FAC-04 Facsimile page zones

The slot `facsimileZones` overlays facsimile zones on the displayed page image, only for pages named in the document's own facsimile (never for IIIF manifest pages).

- Only the current page's surface is parsed (including from a companion per TC-EDT-15) to keep dense line polygons bounded.
- Zones draw from `@points` or `@ulx`/`@uly`/`@lrx`/`@lry`, optionally filtered by exact `zone/@type` matches, scaled to the surface's `@ulx`/`@uly`/`@lrx`/`@lry` extent (or image pixel dimensions if omitted). An image whose aspect ratio differs from the surface extent draws no zones and reports why.
- Selecting text highlights the zones of all covered lines (using the innermost enclosing element's pointer or preceding line break's pointer for the start, plus every element starting inside the selection).
- Each line break ends the previous line's mapping, even if the new target is absent or filtered out. An unmapped line at the caret is reported without moving the caret or losing the page. A selection crossing a gap keeps its other resolved zones.
- Clicking a zone (pointer-only, hidden from assistive technology since the text caret reaches every line) places the caret after the pointing tag. For a line break the target is the first non-space text on its line where present, because inside hidden markup the caret can stand on the previous line in the text view. If multiple elements point to the same zone, the status line names the zone and leaves the caret unchanged.
- `facsimileZones.kinds` draws further kinds of zones for viewing, each with a label and an outline, and a menu chooses the kinds shown. A click on one does nothing.
- The zone of the line reached by the caret or selection is moved into the visible part of the image, except during a gesture on the image.
- With `placeOnly` the image first shows only the outline of the line in the text and of a chosen region. The others are drawn without a visible outline, appear under the pointer and take the click. The person switches in the image menu.
- Accepted when a test edition renders companion zones over a mock image service, highlights selected lines, navigates on click, refuses ambiguous zones, filters by type, suppresses mismatched aspect ratios, and draws nothing without the slot.

#### TC-FAC-05 Going to a page

The slot `pageNavigation` adds a field above the page image that goes to a page in image and text by its label, and a button for each column of the page where `textView.columnBreak` is set.

- While `?doc=` names the open document, the page and the column of the caret stand in the hash of the address, as in `#page=5v&column=b`, and opening that address goes there. A hash of another form is left as it is.
- Only the caret and the image move. Without the slot there is no field, no column button and no hash.
- Accepted by `test/unit/pagenavigation.test.mjs` and `test/browser/facsimile-navigation.test.mjs`.

#### TC-FAC-06 Descriptions of image regions

The slot `attached` names a TEI file whose entries describe regions of the page images ([data](data.md#the-attached-document)). Without the slot, no control appears.

- The file opens from the opened folder, from beside the document on the site, chosen or dropped together with a document, or else by a button, and stays open while documents change. Where the other files chosen are only companions its own includes name, or the side file, it opens as the document. A copy that holds unsaved work stays, and the notice of the opened document says so.
- A click in the image chooses the smallest region under the pointer, a further click there the next larger one. A list names every region of the page by keyboard as well, groups figures repeated through `@sameAs`, and says which regions have no entry.
- The sheet shows the texts and values of the entry, and its passage has a background in the text. With the caret in a passage, the sheet names the images that belong to it. A passage on another page, in another document, with an end that is nowhere, or in reversed order is named as such.
- Words marked in the text are linked with the chosen image, a missing end is set from the caret, and a link is removed. A word without `@xml:id` is refused by name. Where the edition gives a sentence for it, an image can be noted as examined and without a passage.
- A field is written when it is left, as one undo step and the smallest replacement. A text that cannot be written stays in its field with the reason. A value outside the list of the edition stays among the choices.
- A field whose element holds markup, and a passage whose attribute has another form than the edition names, are shown and not edited. A region without an entry gets one from the template of the edition.
- A save writes the file only when it changed, and alone where the document did not change. An entry that is opened and left without a change leaves every byte.
- The file of a folder opened later takes the place of one without unsaved work, and no undo step of the earlier text reaches into it. The file is read once at a time, and work that comes in during a reading is not replaced.
- While the file has unsaved work, including a text still being typed, it opens as no document by any way, and the reason is given. Once saved it can be opened as one. The sheet then stands still and reads the file again beside the next document. The same refusal holds for a register file (TC-REG-04).
- With the page field and the switch of the right pane, the bar of the image stays one row at 1366 and 1280 px, and the open sheet changes neither the size of the text pane nor the line about the word.
- Accepted by `test/unit/attached.test.mjs`, `test/unit/opening.test.mjs` and `test/browser/attached.test.mjs` on `test/editions/drawings/`.

#### TC-REG-01 Edition-declared registers and authorities

Registers and authorities are declared by prefix, pattern and field order. Browser-based authority lookup is disabled by default, hiding its lookup field when off.

#### TC-REG-02 Document-internal registers

Any edition-named list of elements with `xml:id` (inside or beside the document) serves as a live register alongside register files and authorities, read from the current text. Accepted when the reference editor offers entries from a named list and immediately includes an entry added in the XML view.

#### TC-REG-03 Register panel beside the text

The key `registers.<key>.panel` displays a register in the right column via a persistent facsimile/register switcher. Editions without a register panel show only the facsimile.

- The panel supports search and (for multi-kind registers) kind filtering, listing each entry's name, kind, identifier and reference count in the open document. Kinds match case-sensitively by default, or case-insensitively to canonical values when `kinds.caseInsensitive` is enabled. Entries of a writable register file can be renamed here (TC-REG-04), and with an opened folder each entry also leads to its links in all documents (TC-REG-07).
- Unresolved document identifiers (including any bare value without a URI scheme or leading `#`) appear above the entries, even when the register file is missing or empty, without automatic repair. Where a register comes from the computer alone and its file is missing or not open, the panel and the link dialog name the file instead of reporting a search without a hit.
- Reference counting covers every action-registry attribute targeting the register (with or without `#` per prefix), counting nested links individually. Selecting a row cycles through its occurrences in the main document and reveals the selected occurrence even when the register occupies the whole screen.
- White space parts the references of an attribute. A register whose identifiers may hold spaces declares `spacedIds`, and an attribute naming an entry of it is one reference everywhere, in the card, the dialogs, the panel, the check and a new entry.
- Accepted by `test/unit/register-file.test.mjs` and `test/browser/register.test.mjs` on `test/editions/register/`.

#### TC-REG-04 Writable local register file

The key `registers.<key>.local` designates a JSON register file by file name (not subpath) for local editing alongside a repository clone.

- If an opened document folder (TC-EDT-17) contains that file at its top level, the editor loads it automatically. Otherwise the user opens it from the register panel or entry form (refusing mismatched file names), overriding any served copy.
- Missing entries can be created via the edition's field form (enforcing field patterns, optional fields, kind selection, and refusing duplicate identifiers within a kind). New entries append to the end of the file in the existing entry format so only the new entry changes, and are immediately selected for linking.
- Existing entry names can be renamed inline through the register panel while preserving all other bytes.
- Multi-kind searches span all kinds and set the canonical kind attribute on selection, resolving letter case when `kinds.caseInsensitive` is enabled.
- The register file writes during the next document save as part of the coordinated save (TC-SAV-08), first with disk comparison (TC-SAV-06) and read-back (TC-SAV-05). Adding or renaming an entry is not a document edit (triggering no editor record and unaffected by document undo), stays open across document switches, and is written alone where the document did not change.
- Accepted by the TC-REG-03 test cases, including refusing a save when the register file changed on disk.

#### TC-REG-05 Identifiers of register entries from authorities

An edition may let a person search authorities for the identifier of a register entry (`registers.<key>.authorities`). Without the key no search appears.

- The search stands in the form of a new entry and in the edit row of the register panel. Opening it sends nothing and says which hosts a search asks. Only a click or Enter sends the name in the search field, which the person can change without changing the entry.
- A request goes to the declared host alone, over https, without cookies or referrer. Each authority shows its own hits with name, dates and short description, or in plain words why it has none. One that fails hides no other.
- The kind of the entry decides what is asked. An authority that lists no type for the kind is not asked.
- Choosing a hit puts its identifier into the entry, and the status says when another entry has it already. The identifier is kept in a text field of the register file, all other bytes stay, and it is written with the next save (TC-REG-04).
- The core names no service. An edition copies `template/edition/authorities.js` or writes its own.
- Accepted by `test/unit/authority.test.mjs` and `test/browser/register.test.mjs` against recorded answers.

#### TC-REG-06 Proposals from earlier links

Where an attribute points into a register, the dialog proposes entries from the links that stand already. No key of the edition switches this on. The links are read off the main thread and never change a document.

- Entries linked before to the same spelling stand first, each with the number of its links in the open document and in the others. Several entries for one spelling stand together, the one with the nearest link first, each with its kind, its identifier and the words around its nearest link.
- Spellings are compared by letters and digits alone, without case, marks, spaces and line breaks. Notes do not count, and of a `choice` the expansion, the regularised or the corrected form does.
- A new spelling gets the entries whose name, a word of it, or a linked spelling is close to it after letters for the same sound are made equal. Where none is close, the entries linked last stand ready.
- Each entry stands once. An entry linked before to the same spelling stands above the hits of the search and not among them. For a close spelling and for the entries linked last, the hits of the search come first and the proposals below name only what is not among them, with the closest one at the top of its register.
- An identifier without an entry and the link being changed are not proposed.
- Alt+Enter chooses the first entry for the same or a close spelling and sets its kind, and the focus moves to the button that writes. The entries linked last are chosen by arrow keys or pointer only. Nothing is chosen or written without the person.
- The search field opens with its content selected, so typing replaces it. The proposals belong to the marked text. With another query in the field they leave the dialog, and the arrow keys start at the hits of that query.
- The search of the register panel finds an entry also by the spellings linked to it, and names the one it found.
- Accepted by `test/unit/linkhistory.test.mjs` and `test/browser/register.test.mjs`.

#### TC-REG-07 Changes of a register entry in all documents

Once a folder is open (TC-EDT-17), the register panel shows beside each entry how many links of all its documents lead to it. A click shows every link by document and place, and a further click opens it. No key of the edition switches this on.

- The view reads every document anew, the open one as the editor holds it, with the files a document names beside itself and the XML files that stand beside the documents without being listed, such as one saved there since the folder was opened.
- A document that cannot be read or is not well-formed is named with the way on, which for a damaged file that is none of the documents is to move it out of the folder. As long as one is missing, nothing is offered. Nothing is offered either while a link names the identifier without a kind the register knows, since it may mean the entry.
- An entry of a writable register file (TC-REG-04) then takes another identifier or another kind. An identifier that another entry of the kind has puts the two entries together, after a question that names both, the number of places and every detail that is lost. Where links name the new identifier already though the register lacks it, the question says how many. An entry can be deleted only where no link leads to it.
- A change replaces only the pointer in the value of a link, and the attribute of the kind where the kind changes. The new text is read once more before anything is written, and a link that would then name something else than intended stops the change.
- The register file must be one of the opened folder, and the links must be those that were shown. Every file is compared with the disk before the first byte, and all are written or none. A program that gives the folder (TC-EDT-17) is told the files before the first is written and can refuse the change.
- Where a write fails, the files written before it take their earlier bytes again. A file whose state is not the earlier one, or not known because the disk does not answer in time, is named, and the next save asks before it writes there.
- The register file is written last, so an interrupted change can be done again from the old entry. A mark in the storage of the browser, with a checksum of every file before and after, reports the interruption when the folder is opened again in this browser. Without that storage nothing is changed.
- The attached document (TC-FAC-06) takes the change like the open document, in its file and as it stands in the editor. Where it is open from another place than the folder and names the entry, nothing is changed.
- Open notes name words and no entry, so work files stay as they are (TC-EDT-25), and a comment being written stays in its field.
- The open document takes the change in its file and in the editor, and unsaved work stays unsaved. The undo history begins anew, because an earlier step would bring back a link the other files no longer hold, which the question says before. The working state and an acceptance stay as they are in every document.
- Accepted by `test/unit/registerchange.test.mjs`, `test/browser/folder-wide.test.mjs` and, for the refusal by a program, `test/browser/folder-program.test.mjs`.

#### TC-PRO-01 Proposals

External annotations load as a [proposal file](data.md#proposal-file) bound to a document and are accepted or rejected individually, unless the edition disables the proposal layer.

- A proposal wraps its passage or, where its element is a [part of a text](#tc-edt-12-parts-of-a-text), takes the place of a whole paragraph. Accepting either is one undo step. Each acceptance is checked against the schema, and what it refuses is not written and stays pending with the reason. Where the check gives no answer, the person decides whether to write without it.
- An edit or Escape while the schema is asked takes the acceptance back, and nothing is written. A proposal the edit withdrew stands in the review log as edited.
- Until the next card stands, a key pressed on the card before it decides nothing and never reaches the text. Who goes on with F8 while the schema is asked keeps the card gone to.
- A part that names no parent takes the first one the schema allows, beginning with the likely one for its place. Where the schema gives no answer, the question names the parent.
- After a decision the next proposal follows, and F8 keeps the same order also past proposals left undecided. It is that of the text, except that adjoining parts at the end of a text come from the back, also in front of a postscript, so that each one is valid when it is written.
- A part and the names inside it are decided independently of each other, and undoing one of these decisions leaves the others pending. This also holds for a name that fills its paragraph, as a signature does.
- Loading says which proposals were left out and why. Another file replaces pending proposals or an unsaved review log only after a question.
- Undecided proposals never reach the saved file. Accepted proposals record both the producing and reviewing roles and name the decided proposal.
- An edit inside a proposal's passage withdraws it. An edit touching its edge withdraws it when the passage merges into a word or another element.
  - The check looks past tags, comments and processing instructions of any length to the nearest character data. It withdraws on adjacent letters, digits, combining marks, or hyphens/apostrophes joining to a letter, as well as a start tag at the start, an end tag at the end, or an unclassifiable neighbour.
  - Whitespace, other punctuation, non-enclosing adjacent tags, and edits preserving edge characters (such as accepting or undoing an adjacent proposal) leave the proposal pending.
- Attribute-setting proposals anchor by element `xml:id` where present, otherwise by text anchor and element name, and withdraw when that element's start tag changes.

#### TC-TEAM-01 Git clone awareness

For a file opened from the computer, the editor displays line-level changes since the last save and detects Git conflict markers, while performing no Git operations on the clone.

### Working together

The modules for several persons on one document exist with tests of their own. The interface uses only the work file, for open notes (TC-EDT-25). Handing in is not connected before the faults an independent reading found against TC-COL-01 to TC-COL-05 are corrected ([journal](journal.md#open)) and the operator has confirmed where drafts and the access to a server are stored ([fixed decisions](project.md#fixed-decisions)).

#### TC-COL-01 Merging own changes into the newest state

Own changes are put on top of a newer state of the same files, compared with the state both were made from. The result holds the changes of both sides and every byte neither side changed, or the merge stops, writes nothing and names each place with both versions and the reason.

- The merge stops
  - when both sides changed the same word, entry or place differently, or put something different at one place
  - when one side removed what the other changed, or removed or changed what the other moved
  - when one side removed a word under a new comment, mark or open note of the other
  - when two new marks cross, a pointer would lose its target, or the text would no longer be well-formed
- White space inside a word and the writing of a tag are no change. The same change on both sides counts once, even where one side removed what stands beside it. Faults that were in the state both sides started from, or in the newest state, do not stop a merge.
- A person decides a stopped place for one version. The stop shows everything its decision takes back, and the decision names both versions it was taken on and does not count for a third one. This holds for the work file as well, where the two ends of a passage are decided together. A place where no version can simply win is offered without a choice.
- Of two new identifiers that agree, the own one moves on together with everything that points to it. So does a new word that received the identifier of another word removed since the state fetched, because notes and pointers of others still mean the removed word. An identifier others gave before and removed again is not given a second time where the caller can name the identifiers given.
- Accepted by `test/unit/merge.test.mjs` and by the simulation of several persons in `test/unit/handin.test.mjs`, which compares each result with an expectation computed without the merge.

#### TC-COL-02 Work file

A JSON file beside the document holds sections and who works on them, open notes, places a comment refers to outside its passage, records of checks and the faults that came with the data ([data](data.md#work-file)).

- A record of a check holds as long as the checksum of what was checked fits the present text, so a merge that brings an unchecked change of another person ends it. The module names what changed since. The record made last counts, by its time, and one with another result than `checked` is reported as rejected.
- The check of a comment also covers the words it stands on, so moving it ends the check. A comment on another section leaves the check of a section valid.
- A fault that came with the data is shown, taken along by a deliberate step and then no longer blocks a check. A new fault blocks.
- Fields and records a later version adds survive reading, merging and writing. A file of a later format version is refused.
- Accepted by `test/unit/workfile.test.mjs`.

#### TC-COL-03 Stores

One interface reads several files at one commit and writes several files as one commit, for a GitLab project, a GitHub repository and a folder. A write on a state that is no longer the newest is refused.

- An expired sign-in, a missing network, a missing right, a size limit and a server that asks to wait are told apart, each with a message in the interface language.
- The access is held in memory or in the session storage of the window. It never enters a file, an address, a message or a log. It counts for the server, the client and the edition it was given for and for no other. Who signs out stays signed out, also while the sign-in is being renewed.
- A folder never reports a hand-in that another one replaced, also after a computer slept while it wrote. A text missing in its history is reported and removes no file.
- Accepted by `test/unit/stores.test.mjs` against servers on this machine that answer as the [documentation](data.md#documentation-of-the-servers) says, and by `test/browser/drafts.test.mjs` for the folder. `test/try-store.mjs` runs the same sequence against a real repository and has not been run against one.

#### TC-COL-04 Draft

The unfinished work of a document is kept in the browser with the state it was made from, survives a crash of the browser, is written by one window at a time and is never overwritten by a window that does not know the stored revision, also after a draft was removed. It belongs to one person and one server, project and branch. Accepted by `test/browser/drafts.test.mjs`.

#### TC-COL-05 Handing in

Handing in fetches the newest state, merges and writes one commit with only the files that differ from the newest state.

- Nothing is locked. When another person has taken over a section, changes of different words come together, and the person handing in is told who has the section. Of two persons who took the same free section, the first to hand in has it.
- Where another commit came between reading and writing, the steps are repeated. Where a server let both through, the commit in between is brought back in at once, or restored when both changed the same place. Where the connection breaks before that, the next hand-in of any person does it, also from a state fetched afterwards and also from work on another document, and for every file the overtaking commit belongs to.
- A hand-in reports success only when the history holds it. After a lost answer or an error of a gateway the history decides. Handing in again adds nothing twice and brings back nothing that others corrected or removed since.
- The number of attempts is bounded. Where a state in between is still missing at the end, the error names its commit. The same error comes at every hand-in where later work keeps that state from being brought back, until a person decides to leave it.
- What a person types while a hand-in runs is put on top of its result, and notes and comments stay at the words they were made for.
- Accepted by `test/unit/handin.test.mjs` and, with the connection broken at every single request, by `test/unit/stores.test.mjs`.

### Trust boundaries

#### TC-SEC-01 Network boundary

The editor page enforces a Content Security Policy permitting only hosts declared by the edition (none by default). Accepted when the check compares policy against declaration and fails on a request to an undeclared host.

#### TC-SEC-02 The document is untrusted input

Every write-position calculation reads the document through one scanner that recognises comments, CDATA sections, processing instructions and attribute values, verified against an independent parser and never against itself.

- Comments and attribute values never redirect an edit. A function unable to determine its target writes nothing, and the interface shows the reason and what was not written.
- Inserted values with XML-forbidden characters are refused, and attributes whose decoded value does not change keep their original bytes. Names follow XML 1.0 fifth edition `NameStartChar` and `NameChar`, and entity names contain no colon.
- The text view writes solely into character data within its displayed region (TC-EDT-10), always outside `teiHeader` and in the root element's namespace. Display-only badge regexes never decide write positions ([architecture](architecture.md#library-layer)).
- In the text view, nothing is deleted or inserted invisibly. Rendered spaces delete as one space regardless of source whitespace, and Backspace/Delete remove the nearest drawn character past undrawn markup. Typing at the start of a mark inserts before it, typing at its end inside it.
- A mark drawn as plain text through `except` in `textView.marks` cannot be seen, so typing at either edge inserts outside it. An edit that changes its letters removes its tags in the same undo step, which the status area says with the letters and the value, and the mark goes with its last letter. One whose identifier something points to stays, and the status area asks for a check. A selection that holds such a mark with its tags is neither deleted nor written over.
- The caret occupies one position per drawn spot, never in inter-block or inter-page whitespace, and selections of only that whitespace reject overtyping.
  - In line-by-line layout, every line break provides a caret line.
  - In flowing layout, a trailing line break in a block accepts text, a block with only line breaks is an empty paragraph, undisplayable line breaks report to the status area, spaces that would turn into source indentation are refused, and removing a line-end hyphen reveals the line break's space.
- Deleting all text inside a mark leaves a visible box that retains its attributes, accepts subsequent typing and deletes on one further deletion. Deletions or replacements that would remove an undrawn element or end in hidden source are refused naming the element, whereas drawn elements (line breaks, page/column breaks, fully selected visible elements) stay removable.
- Source-line commands (indent, dedent, move/delete line) are refused in the text view via an explicit user-event allow-list. Search `Replace All` (`input.replace.all`) inside the shown root skips matches inside hidden markup or attributes and reports how many remained unchanged, refusing when no match lies in visible text.
- Text-view refusals use plain-language construct names rather than raw tags, throttle identical consecutive refusals, and stay visible in the status line across clean background checks until an accepted edit or another report replaces them.
- CDATA sections render as read-only. Locations inside tags, comments, processing instructions, character references or incomplete `&` references, and edits leaving a lone surrogate or `]]>` in character data, are refused naming what stands there. A main text with no visible text reports that state.

#### TC-SEC-03 External files as untrusted input

The action registry, proposal file, document index, registers and facsimile image descriptions are validated at the boundary with size limits and duplicate-identifier rejection. Only known fields of an image description reach the viewer.

#### TC-SEC-04 Minimal write permission

The editor requests write permission only for the file being saved, never for a broader folder beyond what the user granted. The sole exception is a document folder opened by the user (TC-EDT-17), where the editor writes only files belonging to an explicit save (document, companions, register file and attached file) or to a confirmed change of a register entry (TC-REG-07), and the work file after a change of an open note (TC-EDT-25). Where a save has several files without a place on the disk, the person chooses one folder for them.

#### TC-SEC-05 Vendored libraries

Every vendored file is recorded in the core hash manifest (`docs/core/MANIFEST.sha256`) with its version and licence.

### Non-functional requirements

#### TC-NFR-01 Static files

The editor runs as static files with no build step, no backend and no runtime content delivery network requests.

#### TC-NFR-02 Browser support

In-place saving requires a Chromium-based browser. Other browsers save by download, verified in Firefox.

#### TC-NFR-03 No model service

The browser calls no LLM or external model service and accepts no key for one. One deterministic starter converts UTF-8 plain text to TEI, recognising paragraphs by blank lines and pages by a marker line or form feed while writing headings, lists, hyphenation and verse as plain lines. It takes a text file that is opened, dropped or chosen in the form of a new document.

#### TC-NFR-04 Stated limits

Limits regarding document size, browser support and multi-file work are measured on a named machine and stated beside every public claim they qualify.

#### TC-NFR-05 Accessibility and layout of the controls

Every function is keyboard-reachable, and automated accessibility checks on the views named in the evaluation protocol report zero findings (manual review remains a separate statement).

- Interactive line numbers, page dividers and column dividers in the text view keep at least 24 by 24 CSS pixel pointer targets, and muted labels keep at least 4.5:1 contrast in both colour schemes.
- The header and each pane have one row of controls on a laptop screen, and the page scrolls to no side at 1024 pixels and at 200 percent zoom.
- At half desktop window width under any system font, the text-pane toolbar stays on one row with check-button labels truncating first via ellipsis while remaining in tooltips and accessible names. Before a result the check button shows its icon alone. In narrower panes the row wraps without overlap, overflow or controls shrinking below icon and target size.
- Every function in a menu is reached by keyboard, and a menu closes on Escape with the focus back on its button.
- In a low window the fields of the annotation dialog and of the form of a new document scroll, while title, messages and buttons stay in view.
- Findings present at opening take one line until they are asked for, and a message below the text does not move the line of the caret out of view.
- `textView.first` names the view a document opens in, `readingVersion` the touch screens that read.
- Accepted by `test/browser/workplace.test.mjs`, `test/browser/controls.test.mjs`, `test/browser/toolbar.test.mjs`, the case of a low window in `test/browser/editing-gestures.test.mjs` and the case of folded findings in `test/browser/manuscript-findings.test.mjs`.

#### TC-NFR-06 Contextual explanations

Wherever the editor computes or proposes a value (date reading, register/authority search, action menu suggestion, open spots, validation check, proposals), an `(i)` control explains how in at most three short sentences (edition texts for registers and authorities, core labels otherwise). It opens on click, Enter or touch, closes on Escape, outside click or focus exit, and stays within a 360 CSS pixel viewport. Accepted by `TC-EXP-01` to `TC-EXP-03` in `test/browser/explanations.test.mjs`.

#### TC-NFR-07 Shortcut overview

One overview, opened from the menu More, lists active keyboard shortcuts (using the Command key on macOS), generated directly from the active key bindings and enabled actions so it cannot drift. Accepted by the overview case in `test/browser/controls.test.mjs`.

## Operations

Every registry action and programmatic edit is a named, serialisable operation (such as wrapping, unwrapping, setting attributes, inserting a note, declaring a role, recording a change, accepting or withdrawing) planned before application. A plan specifies its changes and declared identifiers, and a proposal file is a list of such operations.

Expected outputs for operations are specified outside their implementation (TC-FID-02). A range declared by an operation cannot verify TC-FID-02 on its own because an overly wide range would pass.

Free typing, pasting and input methods in the XML view are not operations. Because the transaction is the entire change, TC-FID-04 forbids extensions that insert unrequested characters.

## Mandatory check

One command executes the checks below and prints a summary listing executed, passed and skipped checks, corpus checksum and commit. Any skipped check fails the run. Publication requires this command, which needs no private data and no third-party service. The scripted edits of `predecessor` are listed under [takeover by szd-teiCrafter](plan.md#takeover-by-szd-teicrafter).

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
| `predecessor` | Chromium | A scripted edit whose output bytes in this editor differ from those of the SZD editor at commit `2db102b`, where no decision changed the behaviour |

The `predecessor` check exempts deliberate improvements over commit `2db102b`. Updating an existing attribute (on an action or on `revisionDesc/@status` during acceptance and withdrawal) preserves its quotes and surrounding equals-sign whitespace (TC-FID-02), and an attribute whose decoded value does not change keeps its original bytes (TC-SEC-02), whereas commit `2db102b` rewrote the attribute with double quotes. Any correction changing scripted-edit output adds its exemption here.

The pseudonymous editor's role in `respStmt/resp` of the SZD edition is translated. For the scripted saves, the exact phrase “Edited in teiCrafter SZD under a pseudonym” becomes “Bearbeitet im teiCrafter SZD unter einem Pseudonym”. The comparison requires the old phrase exactly once and checks the new one in the same position. It permits no other byte difference in these files.

JavaScript type checking is a development aid, supports no public claim, and is excluded from the mandatory check.

The operator directed that the mandatory check retain only the [three proofs](project.md#completion-of-version-10) and save fidelity. The table still reflects the full set until the test refactoring in [plan.md](plan.md#core-hardening-and-test-refactoring) reclassifies individual rows.

## Public corpus

Fidelity checks run over a corpus of public TEI files whose selection rule and feature matrix are committed before the first run. A manifest records each file's source, verified licence, hash and fetch date, marking mechanically derived variants (BOM, alternate line endings, missing final line break).

The feature matrix covers each of these cells at least once, with refused files in a separate set.

- genre (letter, play, dictionary, critical apparatus, transcription with zones, word-level encoding) and size class
- XML declaration, byte order mark, line endings and final line break
- DTD with internal subset, named/decimal/hexadecimal character references, CDATA sections, tag-bearing comments and processing instructions
- namespace prefixes and `xi:include`, quoting and empty-element forms
- non-BMP characters, non-NFC text, bidirectional and zero-width characters
- layout (indented, inline, mixed content) and very long lines

The initial corpus consists of the TEI files under `test/editions/szd/data` under their stated notices (`tools/fidelity/CORPUS.md`). Most matrix features are currently covered only by derived variants, external files have not yet entered, genre and layout are not verified by comparison, and the refused-files set is not yet built.

## Not part of version 1.0

- A replaceable document model.
- Edition-supplied dialog code and edition functions that return edits.
- Grid presentation for tables and interlinear presentation of annotated elements, until a trial demonstrates the need.
- TEI date values beyond `YYYY`, `YYYY-MM` and `YYYY-MM-DD`, and multiple texts in one file, until an edition or trial uses them.
- Features absent from every requirement (replacing text in all documents of a folder, proofreading export, daily change report), until an edition team requests them.
- Indented block-form insertion of new elements beyond whole words under `writtenForm.block` (TC-EDT-03) and stand-off apparatus entries, which match the preceding entry's indentation (TC-EDT-19). Other operations insert inline.
- Browser-storage recovery of unsaved work for files opened from the computer, deferred past version 1.0 as an opt-in setting because it expands the fidelity boundary. A program that gives the folder can keep such a draft itself (TC-EDT-17). The draft of documents handed in to a store is TC-COL-04. Lessons from the former application for such a recovery are to store documents as UTF-8 Blobs to avoid string size limits, read them back with a fatal decoder that preserves leading U+FEFF (which `Blob.text()` strips), keep lone-surrogate texts as strings, and test storage limits in a current Chromium private window rather than relying on test-browser behaviour.

## Known deviations

The table lists genuinely unmet requirements, defects and missing checks in the current `docs/core/` implementation, in the order of the requirements. Rows from version 0.2.0 were verified against the code (except details of `TC-SEC-02`, `TC-SEC-03`, `TC-PRO-01` and `TC-VAL-01` under XML 1.1, which remain from earlier reviews), and rows added since were reviewed with a fresh context.

| Requirement | Deviation |
| --- | --- |
| TC-EDT-03, TC-EDT-11 | libxml2 names only the first forbidden child of a parent. Where a parent already holds one, a further forbidden element behind it adds no finding, so the check before writing lets it pass. The parent stays reported as invalid, and the later element is named once the first is corrected |
| TC-EDT-05 | Child selection for `choice` is not built, so the text view shows both children, the second one quieter where an action declares the pair |
| TC-EDT-05 | A table inside a cell renders as separate rows that split the enclosing row |
| TC-EDT-07 | A pointer using a `prefixDef` prefix resolving to a local `xml:id` does not protect the mark from removal |
| TC-EDT-09 | Blocks receive no writing direction and no right-to-left fixture is tested. `@join` spacing works only under the word model (TC-EDT-18) |
| TC-EDT-10 | The default `textView.root` remains `"body"`, so `front` and `back` are displayed and edited only when an edition sets `textView.root: "text"` |
| TC-EDT-14 | Nothing refuses a column-break element that coincides with the line-break, page-break, block or root element |
| TC-EDT-15 | Companion checks compose companion texts on demand (unmeasured on dense facsimiles) |
| TC-EDT-15 | Companion findings name file and line without a jump action |
| TC-EDT-17 | Relative `graphic` paths in folder documents do not resolve against the folder |
| TC-EDT-17 | A circular include where a companion includes the main document refuses opening |
| TC-EDT-18 | Attribute folding scans the visible slice tag by tag, so a `<` inside a comment resembling a tag is folded and guarded |
| TC-EDT-18 | Start tags beginning or ending more than 64 KB beyond the visible slice are not folded or guarded |
| TC-EDT-18 | An input method cannot write over a whole word that holds a mark. The composition is refused and the file stays unchanged |
| TC-EDT-18 | Which words wait for a proposed value is held in memory only, so reopening the document forgets it, and a change of more than 40 words at once, such as a replacement throughout the document, proposes nothing |
| TC-EDT-19 | Placeholders written into the document for a comment are not read as part of the apparatus (`openWork.patterns` flags them without removal on entry creation) |
| TC-EDT-19 | Apparatus findings lack a jump-to-line action |
| TC-EDT-19 | Element names are compared literally without namespace resolution, and a self-closing container (`<listApp/>`) takes no entry |
| TC-EDT-20 | A pointer in a document that is not open does not protect a number |
| TC-EDT-20 | The first outer passage of a part moves only while it holds one inner passage |
| TC-EDT-20 | White space that stood irregularly around a removed boundary is written regularly when the boundary is set again |
| TC-EDT-21 | Text in the files beside a document, such as an apparatus, is not searched |
| TC-EDT-21 | A word in a word element inside another one counts as part of the outer one |
| TC-EDT-22 | An input method that composes a sign with a form is untested, and a letter composed right after a sign joins its undo step |
| TC-EDT-23 | Two crossing exchanges of the same word can be paired the wrong way round, because their texts are equal |
| TC-EDT-23 | A mark inside a comment that begins more than 16,384 characters before the caret is read as a mark |
| TC-EDT-25 | A change of the words made in another program is noticed only for comments whose words the work file already holds |
| TC-EDT-25 | Without a folder the review lasts until the document is closed |
| TC-EDT-25 | The search in a folder covers the files as saved when it was started |
| TC-EDT-25 | A document saved elsewhere leaves its notes with the file in the folder |
| TC-SAV-04 | An acceptance records no checksum of its text. Where one copy was accepted and another edited, bringing both together without a conflict leaves a text that counts as accepted although it holds an edit nobody accepted (`todo` case in `test/unit/scope.test.mjs`) |
| TC-SAV-04 | Two includes that name one companion twice are not told apart by its name, since a save under new names changes it, so one repaired and another added counts as known |
| TC-SAV-04 | The known faults of files that open damaged include any fault added before the first readable state, since the two cannot be told apart |
| TC-SAV-08 | A mid-save failure does not roll back earlier written files, and next open detects partial writes only via dangling companion pointers and, under `apparatus.ids`, anchors without an entry (missing other edits) |
| TC-SAV-08 | Saving an accepted document as new files without edits keeps the acceptance claim on disk while the editor treats renamed includes as post-acceptance changes |
| TC-SAV-08 | If the main document write fails after a companion write, the disk document keeps its acceptance claim beside the newer companion |
| TC-SAV-08 | When the initial check of an accepted document completes, companion edits made before that answer are folded into the accepted baseline |
| TC-SAV-09 | A withdrawal names only currently present divisions, leaving renamed or removed divisions with prior approval records |
| TC-SAV-09 | When the scanner cannot reach divisions (for example on a Git conflict in `body`), withdrawal waits with a reason instead of writing immediately, and the withdrawal check does not count target identifiers |
| TC-SAV-09 | Unwritable per-division withdrawals trigger whenever any status attribute reads `approved`, even if later withdrawn |
| TC-SAV-09 | Repeating a recorded `@target` serialises the parsed value, rewriting character references |
| TC-VAL-01 | Under declared XML 1.1, a namespace declaration containing a 1.1-only character reference is reported as a fault, and external DTDs are not read |
| TC-VAL-01, TC-VAL-04 | Text-view badge patterns run on the main thread without a time limit (`textview.js`) |
| TC-VAL-01, TC-VAL-04 | Before a save or acceptance when the worker has not yet answered, the browser parser decides well-formedness on the main thread without a time limit and refuses an undeclared entity reference beside an external subset that libxml2 accepts with a warning |
| TC-VAL-01, TC-VAL-09 | libxml2 does not count a carriage return that stands alone as a line end, and the editor does. In a file that holds such characters, the findings of well-formedness, schema and project rules name a line too early by their number, at any length of the document |
| TC-VAL-02 | Validation runs only the first schema of the set that loads rather than every entry |
| TC-VAL-07 | Only companions (TC-EDT-15) supply external identifiers, so pointers into non-companion documents remain unchecked, and `pb/@facs` targeting a non-companion shows no image and reports a missing facsimile target |
| TC-VAL-07 | When no other findings exist, the unchecked-pointers notice uses the passed-check colour |
| TC-VAL-09 | A project rule whose context is a namespace node (`namespace::*`) names a wrong line or none, because libxml2 keeps such a node in a structure without a line |
| TC-EDN-03 | No code reports an external file inclusion as unresolved in the default edition |
| TC-EDN-05 | `authorities[].search` queries a network service and returns a promise rather than being a pure synchronous function |
| TC-EDN-06 | `VERSION.json` records the version but not the build commit |
| TC-FAC-01 | An edition cannot explicitly declare its facsimile source, so TEI surfaces always run when `manifestFor` returns no address and IIIF-canvas editions cannot disable surface fallback |
| TC-FAC-04 | Only the page containing the start of a selection marks zones, leaving subsequent pages of a multi-page selection unmarked |
| TC-FAC-06 | Corners of regions are not moved, a passage of several ranges is shown and not edited, and a repeat (`@sameAs`) is not created |
| TC-FAC-06 | The view of changes shows the document alone, so changes of the attached file are not listed there |
| TC-FAC-06 | The checks do not read the attached document, so a passage whose words were deleted is named only where its image is chosen |
| TC-FAC-06 | A new entry takes the highest number of the open file plus one, so two people who add entries at the same time take the same one |
| TC-FAC-06 | Regions and words are matched by identifier alone, so an identifier used for different things in two documents leads to the same entry |
| TC-FAC-06 | A no-break space typed into a text is not told apart from a space |
| TC-REG-01 | Authorities and custom-format registers declare reference formats via functions rather than data patterns, no field order is declared, and an authority with `search` offers lookup without an explicit opt-in switch (still querying only on user request) |
| TC-REG-03 | Document-internal registers have no panel (only file-based registers do) |
| TC-REG-03 | The panel rescans the full document after each typing pause (unmeasured on documents with thousands of references) |
| TC-REG-04 | Only JSON register files are writable (TEI register files remain read-only via TC-REG-02) |
| TC-REG-04 | A served register file without an identifier rule loads asynchronously at startup, so a proposal checked before arrival sees unknown references |
| TC-REG-05 | On 2026-12-22 lobid.org answered a headless test browser with the page of its bot protection and without the header that lets a page read the answer. Whether the browsers of an edition receive data is to be tried by a person. Wikidata answered the same browser |
| TC-REG-05 | A search for a surname alone may miss a well-known person in the GND, whose answer is ranked by the service and read only in its first 20 hits |
| TC-REG-06 | Companion documents and links into an authority without a register are not read for proposals |
| TC-REG-06 | Other documents count only once a folder is opened, as they were then |
| TC-REG-06 | A document that repeats the text of another counts its links again |
| TC-REG-06 | The letters taken as equal are those of texts in Latin script |
| TC-REG-07 | Links in files beside the open document stop a change until another document is open |
| TC-REG-07 | A link whose element or attribute the action registry does not name is not seen |
| TC-REG-07 | Links in documents outside the folder, or in a part of it that holds no listed document, are not known |
| TC-REG-07 | The browser gives no lock on a file, so a write of another program in the moment between comparison and writing goes unnoticed, and a browser closed in the middle of a change leaves the files written so far |
| TC-REG-07 | Another browser or computer, or one whose storage was cleared or not yet on the disk when it crashed, does not report an interrupted change at the next opening, and neither does one where every changed file was edited before that opening |
| TC-REG-07 | A second window that opens the folder during a change calls it interrupted |
| TC-REG-07 | An index that writes a file name in other letters than the disk can name one file twice, which stops a change |
| TC-REG-07 | A record of a check in a work file, which the interface does not write yet (TC-COL-02), would count as changed after a change of a link it covers |
| TC-PRO-01 | Proposals that set attributes on an existing element are not built |
| TC-PRO-01 | Withdrawn proposals are not restored by undo, and undoing an acceptance removes markup while leaving the proposal decided in the review log |
| TC-PRO-01 | A proposal file without a document identifier loads into the open document (reproduced), and document identifiers come from the browser parser, yielding none when that parser refuses the document |
| TC-COL-01 to TC-COL-05 | An independent reading showed cases in which a hand-in loses work or stops without a way out ([journal](journal.md#open)) |
| TC-COL-01 to TC-COL-05 | The interface uses the work file for open notes and none of the other modules, and no slot of the edition names a server or a branch |
| TC-COL-01 to TC-COL-05 | Every store except the folder is tested only against stand-ins written from the documentation |
| TC-COL-01 to TC-COL-05 | A paragraph that both persons moved to the same place stops as damaged instead of standing once |
| TC-COL-01 to TC-COL-05 | A person who has a section learns from the work file or the history who changed it, not from a message |
| TC-SEC-01 | The editor page carries no Content Security Policy (only `docs/index.html` does) |
| TC-SEC-02 | A selection starting on a drawn empty line (such as a trailing `<lb/>`) and extending into hidden inter-block source can be replaced by typed text between blocks (reproduced) |
| TC-SEC-02 | A page or column break without its own source line renders inline, pulling the following line number inline |
| TC-SEC-02 | Long undo histories slow typing and undo noticeably after thousands of steps |
| TC-SEC-03 | Image descriptions pass unfiltered, the document list bypasses address-parameter checks, served document indices and served register files load without validation (local register files validate on open per TC-REG-04), duplicate proposal identifiers are accepted, and only the reserved-indices file enforces a size limit (TC-EDT-18) |
| TC-SEC-04 | Saving the action registry requests write permission for an entire repository folder, and saving a document with companions as new files or without handles requests permission for the target folder |
| Mandatory check | The single command with its run summary is not built (unit, browser and fidelity run as separate workflow steps, `predecessor` is started by hand, and `trace` does not exist) |
| Mandatory check | `structure` checks edition imports and project names but not the public core surface, `edition-config` does not test throwing edition functions, and browser cases compare bytes via stand-in file handles |
| Type check | The repository has no type check and no lint |
