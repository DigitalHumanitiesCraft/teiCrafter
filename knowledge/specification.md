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
updated: 2026-12-15
language: en
topics: ["[[Requirements Engineering]]", "[[TEI XML]]", "[[Decision Records]]"]
related: [project, data, architecture, design, views, testing, journal, converter-reference]
---

# teiCrafter Specification

This document specifies the editor core that the [adopted variant](variant-common-core.md) sets as the product. Its starting state lies under [`core/`](../core/README.md). This repository holds the knowledge about the software and the code of the core, and the tool of an edition is derived from it in a repository of its own, as szd-teiCrafter and hersch-teiCrafter are. The [architecture](architecture.md) describes how the core is built, and the [plan](plan.md) orders the work in milestones. Two earlier states of the repository keep their own specifications: the frozen application under `docs/` follows the [specification at revision 6d720a6](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/6d720a632e5ad307e98d7eae536b3d7e8a981bbd/knowledge/specification.md), and the paused library under `src/` follows the sections from [Source-first library under `src/`](#source-first-library-under-src) onward.

## Requirements of the core

Each requirement carries an identifier and a short title. The identifier names the area and stays with the requirement when its text changes, so that checks, the plan and public statements refer to it. A withdrawn requirement keeps its identifier. The observation that accepts a requirement stands with it where it is fixed, and is otherwise fixed with its check in the [plan](plan.md#milestones-of-version-10). A requirement of the areas fidelity, saving and trust boundaries is met only when a named check exists that fails on a fault introduced on purpose. For the other areas a check that names the identifier is enough. Which requirements the present code under `core/` already meets is not established: only the tests written with a correction name an identifier, no check lists the requirements without one, and the [known deviations](#known-deviations-of-the-starting-state) list what reviews of the starting state found.

The requirements stem from decisions of the maintainer and from reviews of the three edition editors by LLM agents. No requirement rests on a statement of an edition team yet, and one that does will name it.

### Fidelity

- **TC-FID-01 Unchanged bytes.** A UTF-8 TEI file opened and saved without an edit is byte-identical, including a byte order mark, line endings, the final line break, character references, quoting and the form of empty elements. It is accepted when an independent program outside the application code compares the bytes over the [public corpus](#public-corpus) and the comparison fails on a planted normalisation.
- **TC-FID-02 An edit is its difference.** After an edit the saved file differs from the opened file exactly where the edit intends. It is accepted when, for every operation on a hostile corpus, the saved file equals an expected file that was written from the description of the operation and not from its code, and when text whose decoded form an edit leaves unchanged keeps its bytes.
- **TC-FID-03 Refused input.** A file that is not UTF-8, among them UTF-16 and UTF-32 with or without a byte order mark, is refused before editing with a reason that names the encoding where it can be recognised. A file that holds a NUL byte is refused, because XML allows no such character and it marks a wide encoding without a byte order mark. A text that holds a lone surrogate is never encoded and written.
- **TC-FID-04 No change without a deliberate edit.** Typing a start tag inserts the typed characters and nothing else. The editor closes no tag, completes no bracket and reindents no line on its own. Invisible characters such as zero-width and bidirectional controls are shown.
- **TC-FID-05 One opening path.** Every way a file reaches the editor, the picker, the document list, an address parameter and a file dropped on the window, takes the same strict opening path. A dropped file is never inserted into the open document. A drop opens a file by the extension the picker names and is refused, with the reason, while a dialog is open or a save runs.
- **TC-FID-06 Line endings inside an edit.** An operation that wraps or unwraps a selection writes its tags as point changes and leaves the line endings inside the selection as they are.

### Editing

- **TC-EDT-01 Two views on one state.** The XML source and the text view without visible markup are two presentations of one editor state, with one undo history. An edit in either view is one edit.
- **TC-EDT-02 Actions from the registry.** Annotation actions come from the action registry of the edition and are validated when the edition is loaded. An action is offered where the schema of the edition allows its element.
- **TC-EDT-03 Selections across markup.** A selection that contains markup is refused with a reason. Whether a selection across markup is admitted is a setting of the edition. Its second value admits a balanced range and refuses only a cut. Under the [rule for settings](#edition-contract) that value enters version 1.0 only when the SZD edition, the Hersch edition or the edition of the derivation trial uses it. The Wenzelsbibel editor, which needs it, is no edition of the core.
- **TC-EDT-04 Positions.** Withdrawn as a requirement. The rule on the two coordinate systems is a rule of the [architecture](architecture.md#editor-state-and-positions).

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
- **TC-VAL-02 Schema set.** Every entry of the schema set of the edition runs and reports its own result. An entry can be marked as fallback, which runs only when no other entry loads.
- **TC-VAL-03 Acceptance requirements.** The edition names the checks an acceptance requires. Acceptance is refused while one of them has not passed for the current text.
- **TC-VAL-04 Time limit.** Validation, the well-formedness check and every pattern the edition supplies run in a worker with a time limit. A worker that exceeds it is ended and replaced, and its result is reported as not checked. A check that runs is named as running and shows neither a count nor a state that needs its answer. An entry of the document list speaks of its file: an answer of a check counts for the entry only when it was given for the text as opened or last saved, and otherwise the entry shows the state of the index.
- **TC-VAL-05 Narrow interface.** Withdrawn as a requirement. The interface of the validator is a rule of the [architecture](architecture.md#workers).

### Edition contract

A setting of the edition enters version 1.0 only when one of its editions uses it: the SZD edition, the Hersch edition or the edition of the derivation trial ([plan](plan.md#milestone-2-edition-boundary-found-by-derivation)).

- **TC-EDN-01 One folder.** An edition is one folder that holds its module `edition.js`, its action registry, its labels, its registers and its data. Setting up an edition changes no file outside that folder.
- **TC-EDN-02 Slots, checked.** The module of an edition fills named slots. A slot that takes data is validated against a versioned schema that ships with the core, and a problem names the slot, the reason and a hint. The schema says which slots take a function. An absent slot switches its feature off.
- **TC-EDN-03 Default edition.** Without an edition folder the editor opens any TEI file, validates it against TEI All and saves it byte-exactly. It offers no annotation action, no register and no network service, and it reports an inclusion of another file as not resolved.
- **TC-EDN-04 One import surface.** Withdrawn as a requirement. That only the composition root reads the edition is a rule of the [architecture](architecture.md#edition-contract).
- **TC-EDN-05 Functions of an edition.** A function slot takes a pure function that receives text and facts and returns data. It returns no edit and receives no file handle. The code of an edition runs with the rights of the page, so whoever sets up an edition answers for its code, and the instructions for adapting say so. The example edition fills no function slot.
- **TC-EDN-06 Core version.** The core carries its version, the commit it was built from and a list of hashes of its files. A check reports a changed core file.
- **TC-EDN-07 Labels.** Interface texts are English and an edition overrides them in its folder. The core holds no name, identifier or text of a particular edition.

### Facsimile, registers and proposals

- **TC-FAC-01 Facsimile source declared by the edition.** The edition declares how the pages of a document are found: an IIIF manifest from an identifier pattern and an address template, an image folder with an order of file endings, or the surfaces of the TEI file. A page that cannot be loaded is stated and leaves text and annotation usable.
- **TC-REG-01 Registers and authorities declared by the edition.** A register and an authority are declared by prefix, pattern and the order of their fields. Looking up an authority from the browser is a setting that is off by default, and without it the interface shows no lookup field.
- **TC-PRO-01 Proposals.** Annotations produced outside the editor are loaded as a proposal file and accepted or rejected one by one. A proposal is bound to its document, an undecided proposal never reaches the saved file, and an accepted one records the producing and the reviewing role. An edit inside the passage of a proposal withdraws it. An edit that touches one of its edges withdraws it when the passage has become part of a word or of another element. For the word the editor looks through tags, comments and processing instructions to the nearest character of character data beyond the edge: the proposal is withdrawn when that character and the character of the passage at the edge are both letters, digits or combining marks, or when a hyphen or an apostrophe, in their typographic forms as well, joins the passage to a letter. It is withdrawn too by a start tag that opens exactly at its start, an end tag that closes exactly at its end, and a neighbour the editor cannot classify. White space, other punctuation, an end tag before its start and a start tag after its end leave it, and so does an edit after which the characters at an edge are the ones that stood there before, so accepting one proposal, or undoing that acceptance, leaves the proposal beside it pending. An acceptance names the proposal it decides. An edition can switch the layer off.
- **TC-TEAM-01 Work in a Git clone.** The editor shows what changed since the last save by lines and recognises Git conflict markers in a file. It performs no Git operation.

### Trust boundaries

- **TC-SEC-01 Network boundary.** The page carries a Content Security Policy whose hosts are the ones the edition declares, and none by default. The check compares policy and declaration and fails when the example edition makes a request to another host.
- **TC-SEC-02 The document is untrusted input.** Every function that decides where the editor writes reads the text through one scanner that knows comments, CDATA sections, processing instructions and attribute values. A comment or an attribute value in a document never redirects an edit. The scanner is examined against a parser and never against itself. A function that cannot determine its place writes nothing and returns the reason, and the interface shows that reason and names what was not written. An inserted value with a character that XML forbids is refused, and an attribute whose decoded value does not change keeps its bytes. The text view writes only into character data of the part it shows, which is the first `body` without a prefix that is a child of a `text` of the root element or of a `TEI` inside a `teiCorpus`, outside `teiHeader` and in the namespace of the root element. A `body` nested deeper is passed over and named where nothing else qualifies. In the text view nothing goes that the person cannot see go. A deletion or replacement that would remove an element for which the view draws nothing is refused with a reason that names the element, as is one whose end lies in source the view does not show. An element the view draws stays removable: a line break, the page break, and an element with visible text that is selected whole. Commands that work on source lines, such as indenting, removing an indentation and moving or deleting a line, are refused there, because the view admits an exact list of user events and nothing else. A CDATA section is shown and not edited, and a place inside a tag, a comment, a processing instruction, a character reference or an `&` that starts no complete reference is refused with the reason, as is a change that would leave half of a surrogate pair or the sequence `]]>` in character data. A refusal names what stands at the place, and a main text without visible text says so. The scanner reads names by the productions NameStartChar and NameChar of XML 1.0, fifth edition, and an entity name holds no colon.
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

One command runs the named checks below and prints a run summary with the checks executed, passed and skipped, the checksum of the corpus and the commit. A skipped check is a failure. Publication depends on this command. It needs no private data and no service of a third party.

| Check | Needs | Fault that must turn it red |
| --- | --- | --- |
| `fidelity` | Chromium, Python with lxml | Normalised line endings, a removed byte order mark, a resolved character reference, a rewritten empty element. A tag closed automatically and an editor record written without a change are not planted yet |
| `scanners-agree` | Node | A reader that ignores a comment or reads an attribute name inside another attribute value |
| `core-manifest` | Node | One changed byte in a core or vendored file |
| `edition-config` | Node | An unknown slot of an edition, a function of an edition that throws |
| `structure` | Node | An import of the edition outside the composition root, an import into the core from outside its public surface |
| `fidelity-handles` | Chromium | A swallowed carriage return on real file handles, a lone surrogate |
| `network-boundary` | Chromium | A request of the example edition to a host it did not declare |
| `hostile-input` | Chromium | A pattern with catastrophic backtracking, a validation without limit |
| `edition-task` | Chromium | An operation whose result differs from its expected file, a dropped file that changes the document |
| `trace` | Node | A requirement of this document without a check that names its identifier |
| `predecessor` | Chromium | A scripted edit that yields other bytes than in the SZD editor at commit `2db102b`, where no decision changed the behaviour |

The check `predecessor` exempts the differences listed here, each with the requirement that causes it. Setting an attribute that a tag already has replaces the value inside its own quotes and leaves the white space around the equals sign as it is (TC-FID-02). This holds for the attributes an action sets and for `revisionDesc/@status` on an acceptance and on its withdrawal. An attribute of an action whose decoded value does not change keeps its bytes (TC-SEC-02). In each of these cases the SZD editor at commit `2db102b` writes the attribute anew with double quotes. A correction that changes what a scripted edit writes adds its difference to this list.

The type check of the JavaScript sources is a development step. It supports no public statement and is not part of the mandatory check.

## Public corpus

The fidelity checks run over a corpus of public TEI files. The selection rule and the feature matrix are committed before the first run. A manifest names for every file its source, its licence as checked for that file, its hash and the day it was fetched. Variants derived mechanically from these files, with a byte order mark, with other line endings or without a final line break, are marked as derived. The first corpus is the TEI files that the repository holds under `core/docs/data` with the licence their notices state, and its manifest carries the day of their import. Most features of the matrix are shown there only by derived variants, which the summary of a run lists, and no file from outside the repository has entered (`core/tools/fidelity/CORPUS.md`). The comparison does not establish genre and layout, and the set of files that must be refused is not built.

The matrix covers genre (letter, play, dictionary, critical apparatus, transcription with zones, word-level encoding), size class, XML declaration, byte order mark, line endings, final line break, a document type declaration with internal subset, named, decimal and hexadecimal character references, CDATA sections, comments that contain tags, processing instructions, namespace prefixes and `xi:include`, quoting, the form of empty elements, characters outside the Basic Multilingual Plane, text that is not in normalisation form C, bidirectional and zero-width characters, layout (indented, inline, mixed content) and very long lines. Every cell is covered at least once. Files that must be refused form a set of their own.

## Not part of version 1.0

- Several files in one editor state, and with it a working state per part of a document. A read access to named files beside the document is enough for the editions that move to the core.
- A word model for the text view, as the Wenzelsbibel editor has it.
- A replaceable document model.
- Dialogs supplied as code of an edition, and functions of an edition that return edits.
- Writing an inserted element in block form with indentation. The operations insert inline.
- Recovery of unsaved work in browser storage. It would create a state the fidelity promise has to cover, and it is taken up after version 1.0 as a setting that is off by default.
- The Wenzelsbibel as an edition on the core. Its editor is a separate product that copies modules of the [library layer](architecture.md#library-layer) at a named commit.

## Open decisions of the core

- Whether XSD and Schematron enter the schema set of version 1.0 by porting the schema runtime of the frozen application, or whether version 1.0 runs RELAX NG only. Recommendation: port it, because TC-VAL-02 promises that every entry runs and an edition with project rules needs Schematron.
- What the public address serves and what becomes of the separate SZD repository ([variant](variant-common-core.md#open)).
- Where the runnable tree lies in a repository. GitHub Pages serves a branch from its root or from `docs/`, and a tree at the root would publish `knowledge/` with it. The proposal is that an edition repository holds `core/`, `edition/` and `index.html` inside `docs/`, and that this repository does the same once the frozen application has left `docs/`.
- The removal of `src/`, `public/` and of the knowledge documents that describe them and the frozen application.
- Functions that the requirements review found in no requirement and that an edition team may expect: input of special characters, search and replace, an export for proofreading, a report of the changes of a day, and a statement on two people working on one file. Each needs a statement of an edition team or a decision of the maintainer before it becomes a requirement.
- Where the deterministic starter of TC-NFR-03 is built, or whether the requirement leaves version 1.0. No work package names it. The package of the example and default edition is the nearest by its text.
- Whether TC-EDT-03 gains the exception the code has: a selection may contain the empty line-break element of the edition, so that a name broken across two lines becomes one element. Recommendation: the requirement gains it as a setting of the edition, because the SZD edition uses it.
- Whether a type check and a lint of `core/` join a work package. The scripts of the repository read the frozen application and the paused library only.
- Whether the design principles that the agent instructions call binding bind the interface of the core, whose style sheet uses other token names than [design](design.md).
- Which document describes the data formats of the core (action registry, proposal file, document index, registers) and its present test evidence. [Data](data.md) and [testing](testing.md) describe the frozen application.
- Questions a review of 2026-12-15 found unasked: which result of the derivation trial with two arms would make the maintainer rescope or drop the core, how an edition receives an urgent correction between two versions of a core it never changes, in which files the register of changes and the register of public statements are kept, and whether an edition team has been asked about taking over the core and about English as the language of the interface.

## Known deviations of the starting state

Reviews of the code under `core/` found these deviations from the requirements above. Each was read in the code, and those marked reproduced were run.

| Requirement | Deviation |
| --- | --- |
| TC-FID-04 | Enter breaks the line and indents the new line as the editor component computes it for XML, which adds white space nobody typed. Enter in the text view writes the line separator of the document, the indentation of the source line and the line break element. Whether both stay as named exceptions of the requirement is an open decision of the operator |
| TC-EDT-03 | A selection that contains the empty line-break element of the edition is admitted (reproduced) |
| TC-SEC-02 | The acceptance and the work record insert their date, their note and the reference to the editor without escaping and without the examination for characters that XML forbids (reproduced), and the result is well-formed only because these values come from the clock, from constants of the edition module and from an initials code limited to letters, digits, hyphen and underscore. The badge patterns of the text view are regular expressions of the edition, which decide what is drawn and never where the editor writes. The readers that only feed the display are no deviation ([architecture](architecture.md#library-layer)) |
| TC-SEC-02 | The text view still removes source nobody sees go at two kinds of places, found by a reader with a fresh context and reproduced on the files of the corpus: Backspace at the start of the first line of a paragraph removes the indentation and the line break element before it without a visible change, and in the flow layout Backspace behind a hyphen at a line end removes the line break element while the view stays as it was. After the arrow key moved left from the start of a paragraph the caret rests at a place drawn like the end of the line before, where Backspace is refused instead of removing the character before it. A passage dragged inside the view that holds a line break or a reference is refused with the wording that speaks of a mark, Delete at the end of the main text is refused as lying outside it, „Alle ersetzen“ is refused as a whole when one hit lies in the header, and undo in the text view takes back a change of hidden source made in the XML view without a message. Deleting the whole text of a mark leaves an empty element |
| TC-VAL-01 | Under a declared version 1.1 a character reference inside an entity value that 1.1 allows is reported as a fault with the raw text of the parser (reproduced) |
| TC-VAL-04 | After a save into a file other than the one of the list, the entry of the list shows the answer given for the saved copy, and what an entry counts as open spots includes pending proposals, which do not stand in the file (the first reproduced, the second read in the code) |
| TC-SEC-02, TC-SAV-04 | The stored status has three readers that follow different rules. The check worker reads the `revisionDesc` that is a child of the first `teiHeader` in the TEI namespace, the DOM in `app.js` reads the first `revisionDesc` of the document in any namespace, and the scanner reads the first `revisionDesc` anywhere for the withdrawal, while the acceptance writes into the `revisionDesc` that is a child of the first `teiHeader`. The places differ in a `teiCorpus` whose first header has no `revisionDesc` and whose member has one (reproduced), and for a `revisionDesc` outside the header or in another namespace (read in the code by the agent that changed the reader of the worker, not run). The DOM also finds a prefixed `tei:revisionDesc` that the scanner does not, so the withdrawal of such a file is not written and no message says so |
| TC-VAL-02 | Validation takes the first schema that loads |
| TC-VAL-01, TC-VAL-04 | The badge patterns of the text view, which the edition supplies, run on the main thread without a time limit (`textview.js`). Before a save or an acceptance of a text the worker has not answered for, the parser of the browser decides for that one step whether the text is well-formed. It runs on the main thread without a time limit, and it refuses a reference to an undeclared entity beside an external subset, which libxml2 reads as well-formed with a warning (reported by the agent that built the package, not rerun) |
| TC-EDN-01 to TC-EDN-07 | No edition folder, no checked slots, no version or hash list. The Stefan Zweig Digital edition is part of the core, and interface texts are German in most modules |
| TC-FAC-01 | The facsimile source is one function of the edition module that builds the address of a IIIF manifest from an identifier, beside an address the person types. No image folder and no surfaces of the TEI file are read |
| TC-REG-01 | The authority lookup of persons and organisations has no switch. The lookup of places follows a field of the action and is switched on in the registry of the edition. One authority service is fixed in the code |
| TC-SEC-01 | The page carries no Content Security Policy |
| TC-PRO-01 | The look through tags reads them by a pattern of its own and up to a fixed length, so a proposal stays on a passage that was joined to a word when a comment or an attribute value holding „>“ or a very long tag stands between (reproduced). A proposal withdrawn by a slip does not come back with undo. A proposal file is refused as belonging to another document only when it names a document and the open document yields an identifier. A file that names no document is placed in the open document (reproduced). Undoing an acceptance takes the markup back and leaves the proposal decided, and the review log keeps the acceptance (read in the code). A proposal takes the identifier of its document from the parser of the browser, so a document that parser refuses yields none |
| TC-SEC-03, TC-SEC-04 | The image description is passed on unfiltered, the document list bypasses the check of the address parameter, and the document index and the registers are read without validation. Duplicate identifiers of proposals are accepted, and no file beside the document has a size limit. Saving the action registry asks for write permission for the whole repository folder |
| TC-NFR-03 | No starter creates TEI from plain text, and opening offers XML files only |
| Mandatory check | The one command with its run summary is not built (package C2.8). Unit tests, browser cases and the fidelity comparison run as steps of one job of the workflow, and the other named checks of the table are not built as such. The browser cases compare strings from stand-ins for file handles |
| Type check | No type check and no lint read `core/`. The scripts `typecheck`, `typecheck:src` and `check:biome` of the repository and the lint step of the workflow read `docs/js`, `src/` and the tests of the frozen application |

## Source-first library under `src/`

The sections below specify the paused library under `src/`. They are kept until its removal is decided.

The library under `src/` was specified as a browser-based TEI XML editor whose primary surface is the XML source in a code editor. It serves three tasks, creating a TEI document from plain text, editing an existing TEI XML file and reading one. In all three the raw XML string is the canonical state and Save returns the original bytes outside deliberate edits, because a scholarly source must leave the editor unchanged except where someone edited it on purpose. Well-formedness is checked continuously, schema validation runs on demand, and proposals from a Large Language Model (LLM) form an optional layer on which the human decides.

## Source fidelity

- F.1 The complete XML source string is the canonical document state. Parse trees, editor state and rendered views derive from it and are rebuilt after every change.
- F.2 Opening a supported file and saving it without an edit returns the identical byte sequence, including an optional byte order mark and the original line endings. A deliberate edit changes only the source ranges it addresses.
- F.3 Positions in the code editor translate exactly to offsets in the raw string, including documents with CRLF line endings. The editor component counts a CRLF as one position, so every edit, fold, diagnostic and proposal passes through this translation before it addresses bytes.
- F.4 The file boundary decodes and re-encodes UTF-8 with an optional byte order mark. A file in another encoding, or with an XML declaration that contradicts its bytes, is rejected before editing with a message that names the encoding found.
- F.5 Typing in the source inserts exactly the typed characters. Where the editor inserts text as character data on the user's behalf, as in the plain text starter or a literal replacement, it escapes markup-significant characters and rejects characters that XML 1.0 forbids. Existing entity and character references keep their spelling unless an edit covers them.
- F.6 Elements count as TEI by the namespace URI `http://www.tei-c.org/ns/1.0`, whatever prefix the document binds to it. Foreign elements with the same local name keep their prefix in every view and fall outside the TEI default folds.
- F.7 Each opened document has its own session with revision, saved-state marker and undo history. Undo and redo restore the exact earlier source string, and returning to the saved revision clears the unsaved state. Results of asynchronous work that belong to another session or an earlier revision are discarded.
- F.8 Save through a native file handle first compares the file on disk with the version last read or written. When the file changed outside the editor, Save writes nothing and offers reload or saving under another name.

## Creation from plain text

- C.1 Opening a `.txt` or `.md` file through the file picker or by drop creates a TEI document deterministically, so the same input always yields the same output.
- C.2 Blank lines separate paragraphs. Each further line inside a paragraph begins with `lb`, a token `|N|` with ASCII digits becomes `pb` with `n="N"`, and all other text is carried verbatim. CR and CRLF in the input count as line breaks.
- C.3 The starter carries a minimal TEI header whose title derives from the file name, and it opens as an unsaved document in the same editor as any TEI file. The first Save writes a new `.xml` file and leaves the plain text source untouched.
- C.4 Deterministic creation carries no LLM provenance. LLM proposals may refine the starter afterwards under the L requirements.

## Source work

- S.1 The whole document is present in one source view. Every part of the source is reachable by scrolling, search or unfolding.
- S.2 Any element with content can be folded from the end of its start tag to the start of its end tag. Folding changes the view only.
- S.3 On opening, the elements `teiHeader`, `facsimile`, `standOff`, `listPerson`, `listPlace`, `revisionDesc` and `sourceDoc` are folded. A folded element shows a one-line placeholder that summarises its content, such as its first child elements or the beginning of its text.
- S.4 Folding and unfolding at the cursor work by keyboard. Repeated folding at the same place moves outward to the parent element, and one command restores the default folds.
- S.5 The element path at the cursor shows the ancestor chain from the root to the innermost element. Choosing a step selects that element.
- S.6 Two markup view levels present the same source. Source shows full syntax highlighting, and reading reduces markup to unobtrusive marks so that the text reads continuously. Switching levels keeps source, cursor, folds and undo history.
- S.7 Find and replace covers the whole source including folded ranges, with literal and regular-expression matching. A hit inside a folded element unfolds it, and replacing all hits forms one undo step.
- S.8 Formatting applies to the element at the cursor and opens a before and after comparison first. Confirming applies it as one undo step. Formatting changes whitespace only, uses the document's line ending, and leaves any element with mixed content and its descendants untouched, because whitespace inside mixed content belongs to the text.
- S.9 An optional outline beside the editor lists the document's elements as a tree. Choosing an entry moves the cursor to that element, and a focus command folds everything outside it until focus ends and the previous folds return.
- S.10 Reading changes nothing. Folding, view levels, the element path, the outline and search without replacement leave source, revision, saved state and undo history unchanged.

## Validation

- V.1 Well-formedness is checked after every pause in editing. The status shows either a well-formed document or the first error with its message, the error line is marked in the source, and the cursor can jump to it.
- V.2 Schema validation runs on demand. The vendored TEI P5 TEI All RelaxNG applies by default, and the user may load a RelaxNG or XSD schema from a local file for the session. The status names the schema in effect.
- V.3 Each schema diagnostic appears with its message in a list and as a mark at its source line. Choosing a diagnostic moves the cursor there.
- V.4 A result belongs to the source revision and the schema it was computed for. After an edit or a schema change the previous result is shown as outdated until the next run.
- V.5 A schema that cannot be loaded, resolved or compiled yields the state unavailable with its reason, which the interface keeps distinct from invalid.
- V.6 Schema compilation and validation run outside the main browser thread, because TEI All compilation is slow enough to block typing. A running validation can be cancelled, and a later request remains possible.

### Open decision on Save

Whether schema errors block Save is undecided. The options are:

1. Save and Download require a current valid result for the exact output bytes, so that invalid or unvalidated XML never leaves the editor (fail-closed).
2. Save stays available in every validation state, the status keeps the state visible, and the first Save of a document with an invalid, outdated or missing result asks for one confirmation per session.

## LLM proposals

- L.1 LLM proposals are optional, controlled by a build default and a per-user setting. With them off the editor is fully deterministic and every requirement outside this group holds unchanged.
- L.2 A proposal is a splice of source range, replacement and rationale, computed for one source revision. A response whose range lies outside the document or whose revision is outdated is discarded with a visible message.
- L.3 A pending proposal shows its target range, replacement and rationale in the violet provenance family together with Accept and Reject. The source stays unchanged until Accept.
- L.4 Accept applies the replacement as one undo step, and Reject discards the proposal. An edit that touches the target range withdraws a pending proposal, because the proposal no longer describes the text it was computed from. Edits elsewhere move it along.
- L.5 Accepted text keeps an origin marker in the violet family for the rest of the session, moved along with later edits. The marker belongs to the editing session and adds no markup to the source.
- L.6 Built-in providers coexist with a configurable OpenAI-compatible endpoint, which may be local. Application code may register validated adapters for nonstandard protocols. Endpoints use HTTP or HTTPS without embedded credentials.
- L.7 The API key is held in memory only and never reaches storage, the URL or the source. Requests omit browser ambient credentials such as cookies.

## Browser and interface

- B.1 The browser runtime needs no backend. LLM requests go from the browser to the configured endpoint.
- B.2 Native open and in-place Save through the File System Access API appear only after a capability check, which Chromium passes.
- B.3 File input and download work in Chromium and Firefox and produce the exact bytes required by F.2. Save without a writable native handle falls back to download.
- B.4 Every command is operable by keyboard with visible focus and accessible names. Changes of well-formedness, validation and save state are announced to assistive technology, and no state relies on colour alone.
- B.5 The interface carries no decorative counters and no standing explanatory prose. Information sits in the controls and status elements themselves.

## Acceptance scenarios

| Scenario | Observable outcome |
| --- | --- |
| No-op round trip | A TEI file with byte order mark and CRLF line endings is opened and saved, and the saved bytes equal the original |
| Local edit | One edit in a CRLF document changes exactly the edited range, and Undo restores the original string |
| Unsupported encoding | A UTF-16 file or a conflicting declaration is refused before the editor opens, with the encoding named |
| External change | The file is modified on disk during editing, and Save writes nothing and offers reload or another name |
| Plain text to TEI | A text with paragraphs and `\|N\|` markers yields `p`, `lb` and `pb` deterministically, and the first Save creates a new `.xml` file |
| Default folds | A document opens with the listed elements folded to summarising placeholders, and the body text is visible |
| Mixed content formatting | Formatting an element with mixed content leaves it byte-identical, and an element-only element changes whitespace only after the comparison is confirmed |
| Well-formedness error | Deleting an end tag marks the error line within one editing pause, and repairing it clears the mark |
| Schema validation | TEI All and a user-supplied RelaxNG or XSD each report diagnostics at their lines, and an edit marks the result outdated |
| Proposal decision | A pending proposal appears in violet, Reject leaves the source unchanged, Accept splices it as one undo step with an origin marker |
| LLM off | With proposals disabled every other scenario passes and no provider request occurs |
| Firefox path | A file opened through file input in Firefox downloads with the exact bytes |
| Keyboard only | Opening, folding, validating, accepting a proposal and saving succeed without a pointer |

## Key decisions

### Editor core under `core/` as the product, 2026-12-14

None of the three edition editors took a module of the application under `docs/`, and two of them started from a copy of the SZD editor. The operator decided that teiCrafter becomes one editor core for editions, formed from the SZD editor, whose starting state lies under `core/`. Extracting a core from `docs/` and resuming `src/` were set aside, because the edition teams change a static application themselves and no edition chose `docs/`. This supersedes the decision of 2026-11-05 that `docs/` is the product: the application under `docs/` is frozen and the library under `src/` stays paused. The [variant](variant-common-core.md#decisions) holds the decisions taken with it.

### Rebuild paused, 2026-11-05

The workshop audit found the published application under `docs/` without data loss and correctable in hours, while `src/` had no interface and the fork waited on the base. The operator decided to pause the rebuild and develop `docs/` as the product, which the decision of 2026-12-14 supersedes while the pause stands. The sections from [Source-first library under `src/`](#source-first-library-under-src) onward stay the requirement set for the library under `src/` and for a later shell, and the application under `docs/` keeps the behaviour of the [specification at revision 6d720a6](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/6d720a632e5ad307e98d7eae536b3d7e8a981bbd/knowledge/specification.md).

### View model, 2026-10-30

The source-first editor is prototype A's source view plus a hidden-markup text level on the same `EditorState`, with focus by folding rather than a slice editor, because only one state per document meets F.7 and scales to the real codex. [Views](views.md) owns the comparison and what carries over.

### Legacy application as derivable base, 2026-10-10

Project-specific versions of teiCrafter are needed before the source-first editor carries an application, and the first of them, wenzelsbibel-teiCrafter, builds on the legacy application. The application under `docs/` therefore stays the derivable base from which such versions are forked, and the retirement of its projection and workspace clusters is suspended until the new editor can take over that role. The source-first library under `src/` is specified in the sections from [Source-first library under `src/`](#source-first-library-under-src) onward. The base keeps the normative behaviour recorded in the [specification at revision 6d720a6](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/6d720a632e5ad307e98d7eae536b3d7e8a981bbd/knowledge/specification.md), and changes to the base stay limited to generic mechanisms a derivation needs and to bug fixes.

### Source-first editor, 2026-10-04

The reading projection as home surface and the per-project workspaces exceeded the product the operator wants, a browser editor for creating TEI from plain text, editing existing TEI XML and reading it, with well-formedness and schema validation always visible and LLM proposals as an optional, marked layer. The XML source becomes the primary surface on a code-editor component. The exact-source core stays, and the projection and workspace clusters are retired once the new editor covers open, edit and save. Whether schema validation gates Save or only reports remains open.

### Origin stays separate from acceptance, 2026-09-05

Accepting a proposal records a human decision, while the accepted text still came from an LLM. The editor therefore keeps the origin of accepted text visible apart from the act of acceptance.

### Open provider boundary, 2026-08-24

Editorial projects need local and nonstandard LLM services. A configurable endpoint and a code-level adapter seam support those services, while keys stay in memory.

### Cross-browser fallback, 2026-08-24

Native file handles are a browser capability that Firefox lacks. File input and direct download form the portable path across Chromium and Firefox.

### Exact source mutation, 2026-02-05

Browser XML serializers can change scholarly source beyond an intended edit. teiCrafter therefore treats the raw XML string plus offsets as canonical state.

## Related

[Project](project.md) defines the editorial purpose and [Data](data.md) the encoded forms. [Architecture](architecture.md) maps these requirements to modules, [Design](design.md) governs their visual form, and [Testing](testing.md) defines how they are verified. The [Journal](journal.md) records how the decisions came about. The SZD Page-JSON to TEI conversion is a separate deliverable governed by the [Converter reference](converter-reference.md).
