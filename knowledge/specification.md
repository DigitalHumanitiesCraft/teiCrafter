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
status: draft
created: 2026-02-05
updated: 2026-12-16
language: en
topics: ["[[Requirements Engineering]]", "[[TEI XML]]", "[[Decision Records]]"]
related: [project, data, architecture, design, testing, derivation, plan, journal]
---

# teiCrafter Specification

This document specifies the editor core under [`docs/core/`](architecture.md#layout-of-the-core), whose purpose, breadth and completion stand in the [project](project.md). The [architecture](architecture.md) describes how the core is built, and the [plan](plan.md) orders the work. The limits of the core stand under [not part of version 1.0](#not-part-of-version-10) and [known deviations](#known-deviations-of-the-starting-state).

## Requirements of the core

Each requirement carries an identifier and a short title. The identifier names the area and stays with the requirement when its text changes, and a withdrawn requirement keeps it. The observation that accepts a requirement stands with it where it is fixed, and is otherwise fixed with its check in the [plan](plan.md). The terms are those of the [conceptual model](architecture.md#conceptual-model). A requirement of the areas fidelity, saving and trust boundaries is met only when a named check exists that fails on a fault introduced on purpose. For the other areas a check that names the identifier is enough. Which requirements the present code under `docs/core/` meets is not established as a whole. Only the tests written with a correction name an identifier, no check lists the requirements without one, and the [known deviations](#known-deviations-of-the-starting-state) list what reviews and the separation of the edition found.

The requirements stem from decisions of the operator and from reviews of the three edition editors by LLM agents. No requirement rests on a statement of an edition team yet, and one that does will name it.

### Fidelity

- **TC-FID-01 Unchanged bytes.** A UTF-8 TEI file opened and saved without an edit is byte-identical, including a byte order mark, line endings, the final line break, character references, quoting and the form of empty elements. It is accepted when an independent program outside the application code compares the bytes over the [public corpus](#public-corpus) and the comparison fails on a planted normalisation.
- **TC-FID-02 An edit is its difference.** After an edit the saved file differs from the opened file exactly where the edit intends. It is accepted when, for every operation on a hostile corpus, files built to provoke faults such as comments that hold tags or attribute values that hold markup, the saved file equals an expected file that was written from the description of the operation and not from its code, and when text whose decoded form an edit leaves unchanged keeps its bytes.
- **TC-FID-03 Refused input.** A file that is not UTF-8, among them UTF-16 and UTF-32 with or without a byte order mark, is refused before editing with a reason that names the encoding where it can be recognised. A file that holds a NUL byte is refused, because XML allows no such character and it marks a wide encoding without a byte order mark. A text that holds a lone surrogate is never encoded and written.
- **TC-FID-04 No change without a deliberate edit.** Typing inserts the typed characters. In the XML view the editor completes a typed start tag, and a typed `</`, by the end tag of the element when no text follows on the line, as an undo step of its own (decision of the operator, 2026-12-16). Where text follows, it adds nothing, because an end tag before that text would leave it outside. The editor completes no bracket and reindents no line on its own. Invisible characters such as zero-width and bidirectional controls are shown. Enter is a named exception. The line separator and indentation it adds stay, in the XML view as the editor component computes them and in the text view with the line-break element of the edition, because the person pressed the key, sees the result and can undo it ([session decision](project.md#decisions-of-the-session)).
- **TC-FID-05 One opening path.** Every way a file reaches the editor, the picker, the document list, an address parameter and a file dropped on the window, takes the same strict opening path. A dropped file is never inserted into the open document. A drop opens a file by the extension the picker names and is refused, with the reason, while a dialog is open or a save runs.
- **TC-FID-06 Line endings inside an edit.** An operation that wraps or unwraps a selection writes its tags as point changes and leaves the line endings inside the selection as they are.

### Editing

- **TC-EDT-01 Two views on one state.** The XML source and the text view without visible markup are two presentations of one editor state, with one undo history. An edit in either view is one edit.
- **TC-EDT-02 Actions from the registry.** Annotation actions come from the action registry of the edition and are validated when the edition is loaded. An action is offered where the schema of the edition allows its element.
- **TC-EDT-03 Selections across markup.** An action may wrap a passage, a range in which every element is complete. A selection that cuts an element is refused with a reason. An edition may restrict passages, and the SZD edition admits no markup apart from its line-break element ([session decision](project.md#decisions-of-the-session)). It is accepted when wrapping two complete elements in a new element under a test edition yields its expected file, which the starting state refuses.
- **TC-EDT-04 Positions.** Withdrawn as a requirement. The rule on the two coordinate systems is a rule of the [architecture](architecture.md#editor-state-and-positions).
- **TC-EDT-05 Text roles.** The edition gives each element one text role, `block`, `break`, `cell`, `mark`, `hidden` or `inline`. The cells of a row stay on its line with a visible separator, across which typing is refused, and the edition names which child of a `choice` is shown, the other being protected like any hidden markup ([session decision](project.md#decisions-of-the-session)). It is accepted when the text view of a table fixture shows each cell apart and refuses typing across a separator, and a `choice` fixture shows one child and refuses removing the other, which the starting state does not.
- **TC-EDT-06 Attribute kinds.** Each attribute rule of the action registry names a kind, `text`, `list`, `reference`, `date` or `number`, and the mark card edits the value with the editor of that kind, which checks the value before it is written. It is accepted when a `number` attribute refuses a value outside `teidata.numeric` and a `reference` attribute offers the entries of its register, which the starting state cannot express.
- **TC-EDT-07 Attributes of any mark.** A registry entry describes a kind of mark by element name and, where needed, fixed attribute values, and serves the marks it creates and the marks found in a file, the most specific matching entry applying. The mark card reads and changes the attributes of every mark, also of one whose action wraps without asking. A caret inside nested marks opens the innermost, with a way to the enclosing one ([session decision](project.md#decisions-of-the-session)). It is accepted when an attribute of a mark found in a fixture is changed in the text view under a test registry whose action wraps without asking, which the starting state refuses.
- **TC-EDT-08 Dates.** A `date` attribute takes the forms `YYYY`, `YYYY-MM` and `YYYY-MM-DD` that exist in the calendar, through the value editor of its kind on any attribute an action declares as a date. Completing an incomplete date from the date of the document is a function the edition switches on. Other TEI date values follow when an edition or a trial uses them ([session decision](project.md#decisions-of-the-session)). It is accepted when an attribute of kind `date` on a test action without the date dialog refuses `1840-13` and writes `1840-05`.
- **TC-EDT-09 Direction and joined elements.** A block takes its direction from `xml:lang` or `dir` and the Unicode bidirectional algorithm, arrow keys move the caret visually, and where the edition says so elements are joined by their `@join` value. It is accepted when a right-to-left fixture aligns right and shows no space before a punctuation element whose `@join` says so, which the starting state does not.
- **TC-EDT-10 Front and back.** The text view shows the `text` of the document with its `front` and `back`, and the edition may narrow it to one part. Several texts in one file follow when an edition needs them ([session decision](project.md#decisions-of-the-session)). It is accepted when a fixture with `front` and `back` shows and edits both, which the starting state does not.

### Saving and working state

- **TC-SAV-01 Saving in every state.** A file can be saved in every working state, and the state shows what has been checked. A text that was not well-formed when the person saved stays savable.
- **TC-SAV-02 Nothing to save.** Saving a text that equals the opened or last saved text writes nothing and says so. The editor record is written only together with a change of the text. An explicit acceptance is such a change. A document that has no file yet, opened from the document list or through the address parameter, can be saved without an edit and is then written as a new file without an editor record.
- **TC-SAV-03 Check before the write.** Programmatic edits (editor record, role declaration, acceptance, withdrawal of an acceptance) pass one check before bytes reach the disk: the text can be encoded, a text that was well-formed stays well-formed, and a parser that did not plan the edit finds every identifier a new record points to exactly once as an identifier of an element. The edits of a save are planned on the text and enter the editor only after the write has succeeded, and then whenever the text of the editor still equals the text the save was planned from, whatever selection or focus changed in between, so a save that is refused or fails leaves the text of the editor and what it remembers about the acceptance as they were. A failure is attributed to the edit that causes it: that edit is dropped with its reason, the other edits and the text of the person are saved, and the message names the record that is missing. An acceptance and the role declaration of an accepted proposal pass the same check at the moment they are given. The withdrawal of an acceptance changes one attribute value and points to nothing, so its check does not depend on the text being well-formed. A record that points to an identifier is written only when the parser reads the text. On a text that is not well-formed it is left out, the text of the person is saved, and a notice names the record and says that it follows with the next save of a well-formed text.
- **TC-SAV-04 Acceptance is never claimed falsely.** An acceptance whose record does not pass the check is not written. The editor keeps the text as accepted until a new acceptance or a new opening, and every save whose text claims the acceptance and differs from the accepted text withdraws it, also after an undo. A withdrawal that cannot be written is shown in the working state as a contradiction between state and text for as long as it lasts and is never passed over silently.
- **TC-SAV-05 Saved means read back.** A file counts as saved after the write was closed and the bytes read back equal the bytes encoded. A download is reported as handed to the browser and the text stays marked as unsaved. The edits of the save enter the editor at the handover, so that the editor holds the text of the downloaded file. A write whose closing or reading back does not answer within its limit, or whose bytes read back differ, leaves the file in a state the editor does not know: the message says that the file may have been written, and the next save names this cause in its question. While a write is unconfirmed, every save asks that question, also for a text that equals the opened one and for an unchanged time on disk, and writes to the same file on the choice of the person. Only a confirmed write or the opening of a document ends this state.
- **TC-SAV-06 Overwrite protection.** Before a write the editor compares the file on disk with the version it last read and overwrites a file changed elsewhere only on the explicit choice of the person.
- **TC-SAV-07 Failures are visible.** An error on the save path, in a worker or in a promise nobody awaits reaches the status area with its cause. Every step of the save path ends within a time limit with a message.

### Validation and checks of the edition

- **TC-VAL-01 Well-formedness.** Well-formedness is checked after a typing pause off the main thread. A check that could not run says so and never reports the text as malformed. The verdict shown comes from one parser, libxml2 in the worker. A limit of that parser is a check that could not run. It is recognised by the code of the error and never by text that a document can put into a message: nesting beyond its depth, a name or a value beyond its length, and memory. The parser reads XML by the rules of version 1.0. Under a declared version 1.1 the editor therefore decides itself what the two versions say about a character, from the productions Char and RestrictedChar of both recommendations: a character or a character reference that 1.1 forbids as well is a fault, a restricted character written raw is a fault although the parser accepts it, the line ends that only 1.1 knows are read as line ends, and a document that is well-formed under 1.1 is reported as well-formed. Only a character reference that 1.1 allows and 1.0 refuses is a check that could not run, and the message says so. Every other error is the fault of the text. A warning alone leaves a text well-formed. A lone surrogate and an empty text are faults that the editor names itself, with the line, before the parser is asked.
- **TC-VAL-02 Schema set.** Every entry of the schema set of the edition runs and reports its own result. An entry can be marked as fallback, which runs only when no other entry loads. Version 1.0 validates with RELAX NG, and XSD or Schematron enter when an edition or a trial uses them ([session decision](project.md#decisions-of-the-session)).
- **TC-VAL-03 Acceptance requirements.** The edition names the checks an acceptance requires. Acceptance is refused while one of them has not passed for the current text.
- **TC-VAL-04 Time limit.** Validation, the well-formedness check and every pattern the edition supplies run in a worker with a time limit. A worker that exceeds it is ended and replaced, and its result is reported as not checked. A check that runs is named as running and shows neither a count nor a state that needs its answer. An entry of the document list speaks of its file: an answer of a check counts for the entry only when it was given for the text as opened or last saved, and otherwise the entry shows the state of the index.
- **TC-VAL-05 Narrow interface.** Withdrawn as a requirement. The interface of the validator is a rule of the [architecture](architecture.md#workers).
- **TC-VAL-06 Required attributes as open work.** A mark that lacks an attribute its action marks as required, or every attribute of a required group of which one suffices, is open work until it is set. It is accepted when, without the rule for unlinked marks of the starting state, a mark without its required attribute is open work under a test registry, which fails on the starting state for any element outside its rule for names and dates, and a date with one attribute of its group is not.

### Edition contract

A setting of the edition enters version 1.0 only when the SZD edition or a [trial edition](derivation.md#trial-editions) uses it.

- **TC-EDN-01 One folder.** An edition is one folder that holds its module `edition.js`, its action registry, its labels, its registers and its data. Setting up an edition changes no file outside that folder.
- **TC-EDN-02 Slots, checked.** The module of an edition fills named slots, the places where an edition sets something. A slot that takes data is validated against a versioned schema that ships with the core, and a problem names the slot, the reason and a hint. The schema says which slots take a function. An absent slot switches its feature off.
- **TC-EDN-03 Default edition.** Without an edition folder the editor opens any TEI file, validates it against TEI All and saves it byte-exactly. It offers no annotation action, no register and no network service, and it reports an inclusion of another file as not resolved.
- **TC-EDN-04 One import surface.** Withdrawn as a requirement. That only the composition root reads the edition is a rule of the [architecture](architecture.md#edition-contract).
- **TC-EDN-05 Functions of an edition.** A function slot takes a pure function that receives text and facts and returns data. It returns no edit and receives no file handle. The code of an edition runs with the rights of the page, so whoever sets up an edition answers for its code, and the instructions for adapting say so. The test edition fills no function slot.
- **TC-EDN-06 Core version.** The core carries its version, the commit it was built from and a list of hashes of its files. A check reports a changed core file.
- **TC-EDN-07 Labels.** The core ships the texts of its interface in English and German, English by default. The edition names a language and may override single texts in its folder. The core holds no name, identifier or text of a particular edition.
- **TC-EDN-08 Only what the edition chooses.** The edition names the elements and attributes of TEI its texts need, and its editor shows no field, action or label for anything else. It is accepted when a small test edition for a poem that chooses only `lg`, `l` and `persName` shows nothing beyond them and needs no change of a core file.

### Facsimile, registers and proposals

- **TC-FAC-01 Facsimile source declared by the edition.** The edition declares how the pages of a document are found: an IIIF manifest from an identifier pattern and an address template, or the surfaces of the TEI file (TC-FAC-02). A page that cannot be loaded is stated and leaves text and annotation usable.
- **TC-FAC-02 Local page images.** An image named by a `graphic` in a `facsimile/surface` of the document and tied to its `pb` through `pb/@facs` or `surface/@start` is shown from a folder the person editing has opened, beside IIIF. The path of the `graphic` is resolved by the longest ending of that path that exists in the folder, nothing outside the folder is read, and an ambiguous or missing image is stated ([session decision](project.md#decisions-of-the-session)). It is accepted when a fixture with two surfaces shows the image of its second page and names a missing one, which the starting state does not.
- **TC-REG-01 Registers and authorities declared by the edition.** A register and an authority are declared by prefix, pattern and the order of their fields. Looking up an authority from the browser is a setting that is off by default, and without it the interface shows no lookup field.
- **TC-REG-02 Registers from named lists.** Any list of elements with `xml:id` that the edition names, in the document or beside it, is a register beside register files and authority services, read from the current text ([session decision](project.md#decisions-of-the-session)). It is accepted when the reference editor offers an entry of a list a test edition names and, after one is added in the XML view, the new entry, which the starting state cannot.
- **TC-PRO-01 Proposals.** Annotations produced outside the editor are loaded as a proposal file and accepted or rejected one by one. A proposal is bound to its document, an undecided proposal never reaches the saved file, and an accepted one records the producing and the reviewing role. An edit inside the passage of a proposal withdraws it. An edit that touches one of its edges withdraws it when the passage has become part of a word or of another element. For the word the editor looks through tags, comments and processing instructions to the nearest character of character data beyond the edge: the proposal is withdrawn when that character and the character of the passage at the edge are both letters, digits or combining marks, or when a hyphen or an apostrophe, in their typographic forms as well, joins the passage to a letter. It is withdrawn too by a start tag that opens exactly at its start, an end tag that closes exactly at its end, and a neighbour the editor cannot classify. White space, other punctuation, an end tag before its start and a start tag after its end leave it, and so does an edit after which the characters at an edge are the ones that stood there before, so accepting one proposal, or undoing that acceptance, leaves the proposal beside it pending. An acceptance names the proposal it decides. A proposal that sets attributes is anchored by the `xml:id` of the element where it has one, else by the text anchor together with the element name, and is withdrawn when the tag of the element changes. An edition can switch the layer off.
- **TC-TEAM-01 Work in a Git clone.** The editor shows what changed since the last save by lines and recognises Git conflict markers in a file. It performs no Git operation.

### Trust boundaries

- **TC-SEC-01 Network boundary.** The page carries a Content Security Policy whose hosts are the ones the edition declares, and none by default. The check compares policy and declaration and fails when the test edition makes a request to another host.
- **TC-SEC-02 The document is untrusted input.** Every function that decides where the editor writes reads the text through one scanner that knows comments, CDATA sections, processing instructions and attribute values. A comment or an attribute value in a document never redirects an edit. The scanner is examined against a parser and never against itself. A function that cannot determine its place writes nothing and returns the reason, and the interface shows that reason and names what was not written. An inserted value with a character that XML forbids is refused, and an attribute whose decoded value does not change keeps its bytes. The text view writes only into character data of the part it shows, which TC-EDT-10 defines, always outside `teiHeader` and in the namespace of the root element. In the text view nothing goes that the person cannot see go. A deletion or replacement that would remove an element for which the view draws nothing is refused with a reason that names the element, as is one whose end lies in source the view does not show. An element the view draws stays removable: a line break, the page break, and an element with visible text that is selected whole. Commands that work on source lines, such as indenting, removing an indentation and moving or deleting a line, are refused there, because the view admits an exact list of user events and nothing else. A CDATA section is shown and not edited, and a place inside a tag, a comment, a processing instruction, a character reference or an `&` that starts no complete reference is refused with the reason, as is a change that would leave half of a surrogate pair or the sequence `]]>` in character data. A refusal names what stands at the place, and a main text without visible text says so. The scanner reads names by the productions NameStartChar and NameChar of XML 1.0, fifth edition, and an entity name holds no colon.
- **TC-SEC-03 Files beside the document are untrusted input.** The action registry, the proposal file, the document index, the registers and the image description of a facsimile service are validated at the boundary, with limits on size and with duplicate identifiers refused. Only known fields of an image description reach the viewer.
- **TC-SEC-04 Write permission.** The editor asks for write permission for the file it saves, not for a folder beyond what the person granted.
- **TC-SEC-05 Vendored libraries.** Every vendored file stands in the hash list of the core, with version and licence.

### Non-functional requirements

- **TC-NFR-01 Static files.** The editor runs as static files without a build step and without a backend. Nothing is loaded from a content delivery network at runtime.
- **TC-NFR-02 Browsers.** Saving in place needs a Chromium-based browser. Elsewhere the editor saves by download, and that path is checked in Firefox.
- **TC-NFR-03 No model service.** The browser calls no model service and takes no key. One deterministic starter creates TEI from plain text.
- **TC-NFR-04 Stated limits.** The limits in document size, browsers and work on several files are measured on a named machine and stand beside every public statement they qualify.
- **TC-NFR-05 Accessibility.** Every function is reachable by keyboard, and the automated accessibility check of the views named in the protocol of the evaluation reports nothing. Manual review stays a separate statement. The toolbar of the text pane keeps one row at half the width of a desktop window whatever font the system supplies, where the labels of the check buttons give way first, end in an ellipsis and stay in the tooltip and the accessible name. In a narrower pane the row wraps, and no control overlaps another, leaves the pane or shrinks below its icon and its target.

## Operations

Every action of the registry and every programmatic edit is a named operation that can be written down as data, for example wrapping, unwrapping, setting attributes, inserting a note, declaring a role, recording a change, accepting and withdrawing. An operation is planned before it is applied. The plan gives the changes and the identifiers it declares, and a proposal file is a list of such operations.

What an operation has to write is stated outside its code: its test holds the expected file, written from the description of the operation. A range that the operation itself declares is no measure of TC-FID-02, because an operation that declares too wide a range would pass it.

Free typing, pasting and input methods in the XML view are no operations. There the transaction is all that happens, which is why TC-FID-04 forbids every extension that adds characters of its own.

## Mandatory check

The check `predecessor` runs a fixed list of scripted edits, the same edits made by script in this editor and in the SZD editor at commit `2db102b` and listed with step 1 of [version 0.2.0](plan.md#version-020), and compares the bytes. One command runs the named checks below and prints a run summary with the checks executed, passed and skipped, the checksum of the corpus and the commit. A skipped check is a failure. Publication depends on this command. It needs no private data and no service of a third party.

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

The check `predecessor` exempts the differences listed here, each with the requirement that causes it. Setting an attribute that a tag already has replaces the value inside its own quotes and leaves the white space around the equals sign as it is (TC-FID-02). This holds for the attributes an action sets and for `revisionDesc/@status` on an acceptance and on its withdrawal. An attribute of an action whose decoded value does not change keeps its bytes (TC-SEC-02). In each of these cases the SZD editor at commit `2db102b` writes the attribute anew with double quotes. A correction that changes what a scripted edit writes adds its difference to this list.

The type check of the JavaScript sources is a development step. It supports no public statement and is not part of the mandatory check.

The operator directed on 2026-12-16 that the mandatory check is to keep only the checks of the [three proofs](project.md#completion-of-version-10) and of the fidelity of saving. Today the table still holds every check named so far, and the test refactoring of the [plan](plan.md#later-work) settles which rows become ordinary tests or move behind version 1.0.

## Public corpus

The fidelity checks run over a corpus of public TEI files. The selection rule and the feature matrix are committed before the first run. A manifest names for every file its source, its licence as checked for that file, its hash and the day it was fetched. Variants derived mechanically from these files, with a byte order mark, with other line endings or without a final line break, are marked as derived. The first corpus is the TEI files that the repository holds under `test/editions/szd/data` with the licence their notices state, and its manifest carries the day of their import. Most features of the matrix are shown there only by derived variants, which the summary of a run lists, and no file from outside the repository has entered (`tools/fidelity/CORPUS.md`). The comparison does not establish genre and layout, and the set of files that must be refused is not built.

The matrix covers genre (letter, play, dictionary, critical apparatus, transcription with zones, word-level encoding), size class, XML declaration, byte order mark, line endings, final line break, a document type declaration with internal subset, named, decimal and hexadecimal character references, CDATA sections, comments that contain tags, processing instructions, namespace prefixes and `xi:include`, quoting, the form of empty elements, characters outside the Basic Multilingual Plane, text that is not in normalisation form C, bidirectional and zero-width characters, layout (indented, inline, mixed content) and very long lines. Every cell is covered at least once. Files that must be refused form a set of their own.

## Not part of version 1.0

- Several files in one editor state, and with it a working state per part of a document. A read access to named files beside the document is enough for the editions that move to the core.
- A word model for the text view, as the Wenzelsbibel editor has it.
- A replaceable document model.
- Dialogs supplied as code of an edition, and functions of an edition that return edits.
- A grid presentation for tables and an interlinear presentation of annotated elements, until a trial shows the need.
- TEI date values other than `YYYY`, `YYYY-MM` and `YYYY-MM-DD`, and several texts in one file, until an edition or a trial uses them.
- Functions that a review of the requirements found in no requirement, input of special characters, search and replace, an export for proofreading, a report of the changes of a day and a statement on two people working on one file, until an edition team asks for one.
- Writing an inserted element in block form with indentation. The operations insert inline.
- Recovery of unsaved work in browser storage. It would create a state the fidelity promise has to cover, and it is taken up after version 1.0 as a setting that is off by default.
- The Wenzelsbibel as an edition on the core. Its editor is a separate product that copies modules of the [library layer](architecture.md#library-layer) at a named commit.

## Open decisions of the core

The decisions still open, each with its options and a recommendation, stand in the [plan](plan.md#decisions-needed-later).

## Known deviations of the starting state

The present code under `docs/core/` deviates from the requirements above as follows. Each deviation was read in the code, and those marked reproduced were run.

| Requirement | Deviation |
| --- | --- |
| TC-EDT-03 | Only a selection without markup apart from the line-break element is admitted (reproduced) |
| TC-EDT-05 to TC-EDT-10, TC-VAL-06, TC-FAC-02, TC-REG-02, TC-EDN-08 | Not met. The [distance of the present code](architecture.md#distance-of-the-present-code) names what is missing |
| TC-EDN-03 | The default edition, a test edition under `test/editions/default/`, opens a file of the computer, validates it against TEI All and offers no action, register or network service (browser case). No code reports an inclusion of another file as not resolved |
| TC-EDN-05 | The slot `authoritySearch` takes a function that queries a service over the network and returns a promise |
| TC-EDN-06 | `VERSION.json` names the version and not the commit the core was built from |
| TC-EDN-07 | The interface texts are German and fixed in the modules of the core. No labels ship, and the edition names no language |
| TC-FAC-01 | The image source is the slot `manifestFor`, the address of a IIIF manifest from the identifiers of the header, beside an address the person types. The surfaces of the TEI file are not read |
| TC-REG-01 | Registers and authorities are declared through the slots `person`, `organisation` and `place`, whose fields assume the GND, and not by prefix, pattern and order of fields. An edition that fills `authoritySearch` offers the lookup without a further switch |
| TC-VAL-01, TC-VAL-04 | The badge patterns of the text view run on the main thread without a time limit (`textview.js`). Before a save or an acceptance of a text the worker has not answered for, the parser of the browser decides for that one step whether the text is well-formed, on the main thread and without a time limit, and it refuses a reference to an undeclared entity beside an external subset, which libxml2 reads as well-formed with a warning |
| TC-VAL-02 | Validation takes the first schema of the set that loads |
| TC-VAL-04 | What an entry of the document list counts as open work includes pending proposals, which do not stand in the file |
| TC-SEC-01 | The page carries no Content Security Policy |
| TC-SEC-02 | The badge patterns of the text view are regular expressions of the edition. They decide what is drawn and never where the editor writes, and the readers that only feed the display are no deviation ([architecture](architecture.md#library-layer)). The text view shows one root element, `textView.root`, by default the first `body` of the main text, so `front` and `back` are not reached (TC-EDT-10) |
| TC-SEC-03, TC-SEC-04 | The image description is passed on unfiltered, the document list bypasses the check of the address parameter, and the document index and the registers are read without validation. Duplicate identifiers of proposals are accepted, and no file beside the document has a size limit. Saving the action registry asks for write permission for a whole repository folder |
| TC-PRO-01 | A proposal withdrawn by a slip does not come back with undo. A proposal file is refused as belonging to another document only when it names a document and the open document yields an identifier, so a file that names no document is placed in the open document (reproduced). Undoing an acceptance takes the markup back and leaves the proposal decided, and the review log keeps the acceptance. A proposal takes the identifier of its document from the parser of the browser, so a document that parser refuses yields none |
| TC-NFR-03 | The starter recognises paragraphs by blank lines and pages by a marker line or a form feed, and nothing else. Headings, lists, hyphenation and verse are written as plain lines, and a text file must be UTF-8 |
| Mandatory check | The one command with its run summary is not built. Unit tests, browser cases and the fidelity comparison run as steps of one job of the workflow. Of the named checks, `core-manifest` exists, `structure` exists for imports of the edition and for names of projects and not for the public surface of the core, and the slot check of `edition-config` exists without a test of a function that throws, all inside the unit tests. The browser cases compare bytes from stand-ins for file handles |
| Type check | The repository has no type check and no lint |
