# Changelog

Each version has a section with its number, its date and its review state. The review state is one of three words. Built means that agents built the state and the executable checks of the repository pass. Reviewed means in addition that an independent agent with a fresh context examined the state and reports no substantial finding. Validated means in addition that a person named by role and institution accepted the state for a named purpose. Changes of the edition contract, the slots of `docs/edition/edition.js`, the form of `docs/edition/actions.json` and `docs/core/edition.schema.json`, stand apart from internal changes, because an edition repository has to adapt to them.

## Unreleased

### Edition contract

- `words.breakInside` also accepts `true` to insert a bare line-break element inside a word without a required attribute.
- `words.splitReset` names word attributes reset to each split part's own text on split even when diverging before the split, and combined on join like readings.
- `words.field` adds an optional toolbar input that edits one configured attribute of the active word in one undoable step.
- `registers.<key>.kinds.caseInsensitive` optionally matches kind attributes and register entries without regard to letter case while resolving to canonical values.
- `goTo.includeUnidentified` optionally includes passage elements lacking the identifying attribute by their source line number.

### Changes

- Opening the editor shows a loading indicator while the edition, interface shell and an initial `?doc=` document load, and removes it once ready or on error.
- The AI proposals button carries an ellipsis to indicate the file chooser, and cancelling file selection reports a status message.
- Tooltips for toolbar controls below the header bar no longer overlap the header or the document title button.
- Creating a new document or opening a local or dropped file clears a stale `?doc=` query parameter from the browser address.
- Label wording in German and English is aligned (consistent informal address in German and English quotation marks in English).
- Local writable JSON registers support inline renaming of existing entry names through the register panel while preserving all other bytes.
- Folded XML attributes automatically unfold covering stand-off apparatus anchors around the caret.
- `textView.root: "text"` renders and edits `front`, `body` and `back` as structural sections (TC-EDT-10).
- Text-view rendering updates incrementally per edit from source checkpoints in `textview.js`, caches one view instance per layout across switches in `views.js`, updates inactive cached views via `follow()`, and overlaps `prepare()` with the worker well-formedness check.
- `check-worker.js`, `checks.js` and `tei.js` maintain a persistent worker copy of the open document updated through incremental deltas (`open`, `edit`, `check`, `spots`), run single-pass TEI reference scanning (`readPointers`), move Git conflict-marker and acceptance-scope checks off the main thread, and memoize immutable CodeMirror `Text.eq()` comparisons via `sameDoc` (`ui.js`) across `checks.js`, `files.js`, `acceptance.js`, `docs.js`, `views.js`, `editor.js` and `app.js`.
- Page-break positions are tracked incrementally in the editor state (`pageStarts`, `mapPageStarts`, `pageIndexAt` in `tei.js` and `editor.js`) for logarithmic page lookups using the configured `textView.pageBreak`, and initial caret placement honours `textView.root` and `textView.pageBreak` via `caretStart()`.
- XML attribute folding (`folds.js`), stand-off apparatus caches (`apparatusdialog.js`), TEI facsimile dirty tracking (`facsimile.js`), word-model helpers (`words.js`) and the toolbar word field (`wordfield.js`) read bounded local windows around the visible range, caret or edit with fallback to wider limits for large tags and containers, sharing `openTagAt`, `startsTagName` and `QUIET_DELIMITERS` in `lib/xmlscan.js`.
- Well-formedness, RELAX NG validation and Schematron evaluation (`wellformed.js`, `validate-worker.js`, `schematron.js`) pass `XML_PARSE_NONET | XML_PARSE_HUGE | XML_PARSE_BIG_LINES | XML_PARSE_SKIP_IDS` to libxml2, lifting nesting and size limits, keeping line numbers accurate past 65,535, and letting duplicate `xml:id` values defer to schema validation.
- Word-model and text-view editing deletes whole-word selections unit by unit while preserving intervening comments, line breaks and trailing spaces before comments, handles nested word elements and indented `<choice>`/`<supplied>` whitespace inside words, protects punctuation elements against typing, snaps backward pointer drags cleanly to whole words, handles `Mod-Backspace`, `Mod-Delete`, `Tab` and `Shift-Tab` under the word model, lets the caret rest before the first word on leading dividers or `Ctrl+Home`, keeps pair-form empty `<lb></lb>` at line end outside markup, and skips hidden markup and attribute matches during `Replace All` inside the shown root while reporting skipped matches.
- Accessibility and feedback refinements keep the inactive word-attribute toolbar field keyboard-focusable with `aria-disabled`, a tooltip, a status reason and two-step `Escape` (revert, then return focus), ensure 24 by 24 CSS pixel minimum pointer targets on line numbers and page or column dividers with at least 4.5:1 muted contrast, phrase refusal messages in plain language without raw tags, and throttle repeated refusals while keeping a standing refusal visible across clean background checks.

## 0.4.0

2026-12-17. Review state: built. Each package was examined by an independent agent with a fresh context, and its findings were corrected afterwards. These abilities are built for the Wenzelsbibel edition, which moves onto the core. No edition uses them yet.

### Edition contract

- An action wraps a passage of complete elements, such as several words with the punctuation and line breaks between them. A selection boundary with only tags between it and the text moves over the tags of each element it would cut, and a selection that still cuts an element is refused with its name (TC-EDT-03). The new slot `passages` restricts what a passage may hold. An edition that should keep the former rule, which admitted only the line-break element, sets `passages: { elements: ["lb"] }`.
- The new slot `xmlView.completeEndTags`, on when absent, set to `false` makes the XML view write exactly the typed characters without completing an end tag.
- `textView` takes `columnBreak`, `lineNumbers` with `restartAt`, `headerLine` and `placeLabels` with the places `{n}`, `{page}` and `{column}` for the layout of a manuscript (TC-EDT-14).
- The new function slot `externalTargets` places pointers of `@facs` and `@resp` that name nothing in the open document into another document of the edition, where they count as not checked and as no open work (TC-VAL-07).
- The new function slot `imageService` maps the image address of a page and its surface to an IIIF Image API description, so a page break shows the surface its `@facs` names (TC-FAC-03).
- The new slot `projectRules` (`url`, `label`, `automatic` with `phase` and `label`, `blocksAcceptance`, `onRequest`) names a Schematron file. Its automatic phase runs after a valid schema result and by default refuses acceptance on errors, never on warnings, and its other phases run on request in a dialog. The start of the editor and `tools/check-edition.mjs` refuse a file that does not load, uses Schematron outside the evaluated subset or lacks a named phase (TC-VAL-02, TC-VAL-03).
- The new slot `companions` names the roles of companion documents that a document includes through `xi:include`. The document opens with them in one editor state, one settled save writes them, project rules read them in place, and a document can be saved as new files with derived companion names (TC-EDT-15, TC-SAV-08).
- The new slot `facsimileZones` (`lineBreak`, `attribute`, `type`) draws the zones of the page shown over its image, marks the zones of the selected lines and puts the caret on the line of a clicked zone (TC-FAC-04).
- The new slot `acceptance` keeps the working state per division in `change` records with `@target`, and its options `inside`, `read`, `withdraw`, `withdrawalNote`, `withdrawalWho` and `onlyIncluded` write the records of an earlier editor (TC-SAV-09).
- The new slot `goTo` adds a field that goes to a passage by an identifier the edition names (TC-EDT-16).
- The new slot `folder` lets the document list open a folder and list its documents with their working state, and saving writes into the folder (TC-EDT-17).
- The new slot `words` (with `element`, `punctuation`, `readings`, `firstChild`, `keep`, `join`, `newId`, `breakInside`, `reserved`) lets the text view edit running word elements. Selections snap to whole words, joins and splits keep the edition's readings, and `newId` receives the identifiers of the document and the reserved indices of a JSON file beside it (TC-EDT-18). `textView.enterWrites`, `textView.writeEmpty` and `xmlView.fold` belong to it.
- The new slot `apparatus` (with `word`, `anchorForm`, `indent` and per text `always`) lists, creates, edits and deletes the entries of a stand-off apparatus pointing to anchors, in the open document or a companion (TC-EDT-19).
- A register slot takes `local`, `prefix`, `fields`, `kinds`, `newEntry` and `panel`. The right column shows the register with the references of the open document, and new entries are written into a register file of the data through the save path (TC-REG-03, TC-REG-04).
- Every passage holding markup is checked at the root the text view shows and, apart from line breaks alone, against the schema in every edition.

### Changes

- A save interrupted between files is reported at the next opening through companion pointers that name nothing in the files, and an include given twice or an identifier declared in two files is reported.
- A timed-out check of a passage hands over to the dialog with its reason and the marker intact, and a mismatched end tag in a selection gets its own message.
- Save messages name divisions where a document is partly accepted.
- Enter beside a line break inside a word is refused, and the XML view refuses an edit that would remove folded attributes unseen.
- A line break that stands between two page or column breaks in the same stretch of markup gets a line of its own in the text view, so the caret can rest on it.
- The test of `tools/update-core.mjs` reads the version of the earlier core from its own `VERSION.json`.

## 0.3.0

2026-12-17. Review state: built. An independent agent examined the change, and its findings were corrected afterwards, so the corrected state has passed the executable checks and no further independent examination.

### Edition contract

- The menu offers the elements around the caret or the selection whose attributes the registry lists, such as a paragraph, a stanza or a table row, each with the value it has. Choosing one opens the same dialog as the card of a mark and changes only the tag of that element. Every entry that is switched on and has `attributes` gives this in both views, for elements the text view does not draw as marks. An edition whose registry has such entries finds them in the menu without a change of its own.
- The new key `wraps` of an entry, set to `false`, makes the entry describe only elements the text already holds. The menu then offers it around the caret, in the views it names, and never for wrapping a passage, and no proposal writes it. Such an entry needs `attributes` and takes no `replaces`, `resolves` or `suggest`.

### Changes

- A mark is kept from being removed also where the document points to its `xml:id` through a pointer scheme such as `#range(a,b)`, percent-encoded or with character references.
- An HTML page is refused as a document on every way a file is opened. A server that answers a missing path with a page of its own and status 200 had that page opened as the document.
- Changing the values of a mark without a difference writes nothing.
- A menu that is open while the view changes keeps the entries that do not apply switched off and the focus.
- A menu opened at the caret no longer shows an empty quotation, and the dialog shortens a long text to its beginning and its end.
- The example edition gives a stanza the attribute `rhyme`.

## 0.2.0

2026-12-17. Review state: built. Independent agents examined the state, and their findings were corrected afterwards, so the corrected state has passed the executable checks and no further independent examination.

The first working state from which a project builds the editor of its edition with a coding agent. On 2026-12-14 the product changed from a general TEI application to an editor core, formed from the editor of the Stefan Zweig Digital edition at its commit `2db102b` ([decision record](knowledge/variant-common-core.md)).

### Edition contract

- An edition is the folder `docs/edition/` beside its documents in `docs/data/`. The default export of `edition.js` fills named slots, which `docs/core/edition.schema.json` describes. `docs/core/js/boot.js` alone imports it and checks it before the editor starts, and it names each problem with slot, reason and hint. A slot left out switches its feature off. `newDocument` and `otherElements` are the two slots that are on when left out.
- The registry `actions.json` describes a kind of mark by its element and, where needed, fixed attribute values (`fixed`). It serves the marks it creates and the marks found in a file, and the most specific matching entry applies. Each attribute rule names the attribute and, where the edition decides it, a label, a kind (`text`, `list`, `reference`, `date`, `number`), allowed values with their meaning, the registers or authorities a reference points into, whether the value is required and whether the dialog asks for it at once. `requireOne` names a group of attributes of which one suffices. What a rule leaves out, the kind, one value or several, the allowed values and the description, is taken from the RELAX NG schema of the edition, and a rule that contradicts the schema is refused with its reason. An unknown key in an entry is refused, so a misspelt key cannot switch a rule off quietly.
- An entry with `replaces` and `within` turns a whole paragraph into a part inside a parent element, such as a salutation inside `opener`. Only the tags change, the result is checked against the schema before it is written, and removing the part turns it back into the paragraph.
- One dialog with an editor per kind of value replaces the dialogs for persons, organisations, places and dates. The slots `person`, `organisation`, `place` and `authoritySearch` gave way to `registers` and `authorities`. A register is either a JSON file of the edition or the elements with `xml:id` that the open document lists, such as the `person` elements of a `listPerson`. An authority supplies its search and the form of its identifiers as functions, and it is asked only when the person asks. Each register and authority may carry an `explain` text, shown behind an (i) beside its search.
- A mark that lacks a required value is open work. `openWork.missing` names it, in place of the former rule for unlinked names, `openWork.unlinked`.
- `otherElements` decides whether the action menu ends with an entry for any other element of the schema. Such an element is written only where the schema allows it at that place.
- `newDocument` gives the template of a new document with named fields, the placeholder texts that count as open work, and how a plain text file becomes the main text. `false` switches new documents off.
- `language` sets the interface to English (the default) or German, and with it the language of the page and the form of numbers and dates. `labels` replaces single texts by their key in `docs/core/labels/en.json`. Texts the edition writes itself, such as the labels of its actions, stay as written.
- `footer` gives the links of the site that serves the editor, `dateWords` month names of further languages, and `textView.cells` the elements drawn as cells of a table row.
- Marks in the text view carry `data-el` with the element name and `data-action` with the id of their registry entry, so an edition can give a kind of mark a look of its own in a stylesheet that its `index.html` links.

### Changes

- The core lies in `docs/core/` with `VERSION.json` and `MANIFEST.sha256`, a hash list of its files. The Stefan Zweig Digital edition moved to `test/editions/szd/` as the larger test edition, and the frozen application, the paused library and their tooling left the repository. They stay in Git history, last whole at commit `0c0922a`.
- `docs/edition/` and `docs/data/` hold a small example edition, the poem "Song" by William Wordsworth with stanzas, verse lines and personal names. `template/knowledge/` is the knowledge skeleton a project copies, filled for the poem under `template/example/knowledge/`. [guide.md](guide.md) leads a project from its sources to its editor.
- `node tools/check-edition.mjs` checks with one command the copy of the core in an edition repository, its slots, the registry against the schema and against the annotation document of the project, and the document index. `node tools/update-core.mjs` replaces the core of an edition repository and stops on a changed, missing or added core file.
- The interface is available in English and German.
- Saving was corrected where it could change a document without a deliberate edit, each correction with a test that failed before it. Every place where the editor writes is read through one XML scanner, a save is planned on the text and read back before it counts, and the checks run in workers with a time limit. An independent program in Python compares the bytes of an unedited save with the file.
- In the XML view a typed start tag, or a typed `</`, is completed by its end tag where no text follows on the line, as an undo step of its own. Otherwise typing adds nothing the person did not type.
- The text view draws the cells of a table row on one line and refuses typing across their border. It shows the page images a document names in its own `facsimile`, from the server or from a folder the person opens.
- A new document is created from the template of the edition, empty or from a plain text file, and nothing is written before the first save.
- Wherever the editor proposes or computes a value, an (i) beside it says how. This holds for the reading of a date, the register and authority search, the suggestion in the action menu, the open spots, the check and the proposals. An overview of the keyboard shortcuts opens from the footer and names the way out of the editor, Escape and then Tab.
- The interface was redesigned, with a blue header, a reading version for small touch screens, an icon button for another facsimile and one button for the font size.

### Checked

- The executable checks, `npm run unit`, `npm run browser` in Chromium and `npm run fidelity` with its planted normalisations, run in the workflow `.github/workflows/checks.yml` on every push.
- Each package that changed where or when the editor writes was read before its commit by an LLM agent with a fresh context, and its findings were reproduced and corrected ([journal](knowledge/journal.md)).
- On 2026-12-17 LLM agents with a fresh context ran the test suites on commit `6691361`, exercised the example and the SZD edition in Chromium and reviewed the state with a trial change of the core in a copy. The faults they found were corrected in commit `a15088f`.
- On the same day two agents who did not know teiCrafter each built an editor from the [guide](guide.md) alone, for an account book of 1896 and for a corpus with word annotation, and two further agents made three prepared corrections in each in Chromium. An unchanged save kept every byte, and five of the six corrections made in the text view gave the expected file. The sixth lacked an attribute that the registry of that trial edition did not write, and gave the expected file once the registry named it. What misled them in the guide and the core was corrected ([journal](knowledge/journal.md)).

### Not checked

- Browsers other than Chromium, including the download path in Firefox.
- Real file handles of the operating system, input methods on a real keyboard and documents larger than the working set.
- Work of an edition team with this version.

## 0.1.0, not released

The version number 0.1.0 stood in the package metadata of the earlier browser application under `docs/` from 2026-08-24 (`d9cf3de`), and the citation metadata of 2026-07-10 carried it as a commented placeholder for a first release. No tag and no release were made, and no review state was recorded. That application and the library under `src/` left the repository with version 0.2.0 and are last whole at commit `0c0922a`.
