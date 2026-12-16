# Changelog

Each version has a section with its number, its date and its review state. The review state is one of three words. Built means that agents built the state and the executable checks of the repository pass. Reviewed means in addition that an independent agent with a fresh context examined the state and reports no substantial finding. Validated means in addition that a person named by role and institution accepted the state for a named purpose. Changes of the edition contract, the slots of `docs/edition/edition.js` and `docs/core/edition.schema.json`, stand apart from internal changes, because an edition repository has to adapt to them.

## 0.2.0, date to be completed at release, built

<!-- To be completed at release: date, the final review state, the commit of the release, and who ran which check on that commit. -->

The first working state from which a project builds the editor of its edition with a coding agent. The product changed on 2026-12-14 from a general TEI application to an editor core, formed from the editor of the Stefan Zweig Digital edition at its commit `2db102b` ([decision record](knowledge/variant-common-core.md)).

### Edition contract

- An edition is the folder `docs/edition/` with `edition.js`, whose default export fills named slots, beside its documents in `docs/data/`. `docs/core/js/boot.js` is the only module that imports it and checks it against the new `docs/core/edition.schema.json`. A problem is shown with slot, reason and hint, and the editor does not start.
- A slot that is absent switches its feature off. A slot takes data where data suffice and a pure function where a transformation is needed.
- The default edition in `docs/edition/` opens any TEI file from the computer, validates it against TEI All and fills no slot beyond name, product, storage key and schema set.

- The slot `textView` takes `cells`, the elements drawn as cells of a table row, by default `cell`. Rows and tables are blocks by default, so an edition needs no setting for tables. An edition that lists `cell` among its `blocks` or `marks` keeps its own drawing.
- An edition whose `manifestFor` returns no address shows the page images the document names in its own `facsimile`, where it names any.
- The shelfmark that `titleParts` takes out of a title stands in the tooltip and the accessible description of the title in the header.

<!-- To be completed after step 2: the registry form of actions.json (element, fixed attribute values, attributes with kind, registers, values, required, ask, requireOne), value kinds taken from the RELAX NG of the edition, and the general value editors that replace the person, place, organisation and date dialogs together with the slots person, organisation and place. -->
<!-- To be completed after step 3: the slot that names the language of the interface, and optional labels of the edition. -->
<!-- To be completed after step 4: the poem edition in docs/edition/. -->

### Changes

- The core lies in `docs/core/` with `VERSION.json` and `MANIFEST.sha256`, a hash list of every file of the core. `node tools/core-manifest.mjs DIR` reports a changed, missing or added file of a copy, and `npm run unit` fails on such a file and when a core file names an edition or imports it outside `boot.js`.
- The Stefan Zweig Digital edition is separated from the core and serves as the larger test edition under `test/editions/szd/`.
- `template/knowledge/` is the knowledge skeleton a project copies, and `template/example/knowledge/` fills it for the poem "Song" by William Wordsworth, printed in 1800, whose transcription lies in `docs/data/`.
- [guide.md](guide.md) leads a project through building its editor, and the README has two entrances, for people of an edition project and for developers and agents.
- The starting state was corrected, each correction with a test that failed before it. Every place where the editor writes is read through one XML scanner, and a place it cannot determine is not written and is named. A save plans its edits on the text, writes tags as point changes and reads the bytes back before they enter the editor. Typing adds nothing the person did not type, except the end tag of a start tag typed in the XML view where no text follows on the line, which one undo removes. Every file opens through one strict path, and the checks run in workers with a time limit. The text view removes only what it draws and refuses edits in source it does not show.
- An independent program in Python with lxml compares the bytes of an unedited save with the file over a first corpus and fails on each planted normalisation.
- `docs/index.html` is the start page of the public address, and `docs/editor.html` starts the editor. An edition repository copies the latter as its `index.html`.
- The interface was redesigned, with a reading version for small touch screens.
- Another facsimile is loaded through an icon button in the facsimile toolbar, and the font size of the editor through one button whose panel holds the three former controls. An overview of the keyboard shortcuts opens from the footer and takes its rows from the keys the editor binds and the actions switched on.
- The actions dialog says when only the fallback schema checks the actions, and its button names the download of the registry file while no folder is chosen. A save whose bytes are confirmed stays saved when the digest of the file fails afterwards, and the next save of that file asks before it overwrites.
- The facsimile shows the images a document names in `facsimile/surface/graphic`, tied to its page breaks by `pb/@facs` or `surface/@start`. A relative address is resolved against the address of a document of the document list. For a file of the computer the person opens the image folder, and each image is found by the longest ending of its path in that folder. Only http and https addresses are loaded, a page without an image says why, and page turning and following the caret work as with IIIF.
- In the text view the cells of a table row stay on its line, apart by a drawn border, and an empty cell is drawn as a box. Typing, deleting and wrapping across the border of a cell, and Enter inside a cell, are refused with a message, and text in a cell is edited and marked as elsewhere.
- The header is the blue bar of the start page with the wordmark `<teiCrafter>`, which leads to the start page, before the title of the document, and its controls lie in the blue with white text. Contrast of text, edges, the unsaved dot and the focus ring is measured in both schemes by a browser case.
- `?doc=` opens any XML file under `data/`, also with spaces or umlauts in its name, and refuses only `..` and the characters `?`, `#`, `%` and `\`. A refused address and one whose document does not load are named on the start page.
- A page label of the document that differs from the position of the page is shown beside the position, as in "Seite 3 (1 von 2)". The first image of a facsimile and an IIIF manifest that fail are asked for once more by themselves, and a second failure names the button "Laden" in plain words instead of naming CORS. While a document is not well-formed, the facsimile says that its images come once the check confirms it. A file of the image folder that is no image, and an image that differs from a file of the folder in letter case alone, are named as such. Typing beside a cell written as `<cell/>` names that element. The hover state of the accept button keeps 3:1 against the bar, and below 320 CSS pixels the facsimile bar wraps and the title of an empty editor takes a row of its own. After the action of a marker wraps another marker, F8 goes to the inner one next. Ctrl+. on a selection whose start is scrolled out brings that start into view and opens the menu there. The border between table cells in the text view is a drawn line, which shows no coloured fringes at a pixel ratio of 1.
- The frozen application, the paused library and their tooling left the repository. They stay in Git history, last whole at commit `0c0922a`, and their documents under `knowledge/frozen/`.

### Checked

- The executable checks, `npm run unit`, `npm run browser` in Chromium and `npm run fidelity` with its planted normalisations, run in the workflow `.github/workflows/checks.yml` on every push.
- During the corrections, each package that changes where or when the editor writes was read before its commit by an LLM agent with a fresh context, and its findings were reproduced and corrected ([journal](knowledge/journal.md)).

<!-- To be completed at release: the run of the checks on the release commit, the independent review of the whole state (step 5), and the uninvolved agent that sets up an edition from the guide, each with its result. -->

### Not checked

- Browsers other than Chromium, including the download path in Firefox.
- Real file handles of the operating system, input methods on a real keyboard and documents larger than the working set.
- Work of an edition team with this version.

## 0.1.0, not released

The version number 0.1.0 stood in the package metadata of the earlier browser application under `docs/` from 2026-08-24 (`d9cf3de`), and the citation metadata of 2026-07-10 carried it as a commented placeholder for a first release. No tag and no release were made, and no review state was recorded. That application and the library under `src/` left the repository with version 0.2.0 and are last whole at commit `0c0922a`.
