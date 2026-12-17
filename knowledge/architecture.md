---
title: teiCrafter Architecture
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Architecture
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/architecture
status: draft
created: 2026-02-05
updated: 2026-12-17
language: en
topics: ["[[Software Architecture]]", "[[TEI XML]]"]
related: [specification, data, design, testing, derivation, plan]
---

# teiCrafter Architecture

This document describes how the editor core under `docs/core/` is built, which technologies it uses and why, and how it is changed. Its requirements stand in the [specification](specification.md). The conceptual model describes the target that version 1.0 reaches. Every other section describes the code as it is, and where it still differs from the target the section says so in its last paragraph.

## Conceptual model

The core works with the concepts below. Each is defined by what it guarantees, what the core owns and what an edition sets. The core knows no genre. An edition chooses the elements and attributes of TEI its texts need, and the concepts are the general abilities with which the core serves that choice ([project](project.md#purpose-and-scope)). The evidence for the model, with file and line of the code it was drawn from, stands in the [report of 2026-12-16](../reports/core-model-inventory-2026-12-16.md). How far the present code is from the model stands at the end of this section.

```
                 edition (one folder, edition.js fills the slots)
                   |  chosen elements and attributes  labels  registers
                   |  actions  text roles  open work  checks  image source
                   |  documents  schema set  hosts
                   v
 +---------------- core -----------------------------------------------+
 |  document = raw string (canonical) -> one EditorState               |
 |     |-- presentation: XML | text (one text role per element)       |
 |     |-- passage  --wrapped by-->  action  --creates-->  mark        |
 |     |                               |                    |          |
 |     |                     attribute rules  <--edits------+          |
 |     |                     value editor (text, list, reference,      |
 |     |                     date, number) --reference--> register     |
 |     |-- finding <-- check (well-formedness, schema, references,     |
 |     |                      open work, edition checks)               |
 |     |-- proposal (anchored by text or xml:id, applies an action)    |
 |     |-- working state -> acceptance (written into revisionDesc)     |
 |     '-- page (pb) -> page image (from the edition's image source)   |
 +---------------------------------------------------------------------+
```

### Document

The raw string of one TEI file as it was read. It is edited through one editor state and saved back unchanged outside the deliberate edits. The core owns reading, the state, the undo history and saving, and an edition sets nothing here. Version 1.0 shows one `text` of a file. When an edition needs several texts in one file, a `teiCorpus` file becomes one document with one working state in its corpus header ([decisions of the session](project.md#decisions-of-the-session)). Where the edition names roles of companions, the document also holds the files its `xi:include` elements name by a bare file name, such as a facsimile and an apparatus. Each companion is a raw string of its own with its file name, its role and its line separator, held in a field of the same editor state, so one undo history covers the document and its companions and one save writes them (TC-EDT-15, TC-SAV-08). The document stays the file that carries the working state and the editor record.

### Edition

One folder beside the core whose module `edition.js` fills named slots, the places where an edition sets something, with data or with pure functions ([edition contract](#edition-contract)). The edition names the elements and attributes it uses, and the core offers nothing else. An absent slot switches its feature off, with the exceptions TC-EDN-02 names, and a slot that no edition or trial uses does not enter version 1.0 (TC-EDN-01).

### Presentation and text role

A way of showing the one document, in version 1.0 the XML view and the text view. The text view hides markup and gives each element one text role, which the edition assigns by element name.

- `block` starts a new block, `break` is a line or page break, `cell` stays on the line of its row behind a visible separator that typing cannot cross, `mark` is an annotation, `hidden` is drawn as nothing and protected against removal, and an element without a role is `inline`.
- The text view shows the `text` of the document with its `front` and `back`, and the edition may narrow this to one part.
- A block takes its direction from `xml:lang` or `dir` and the Unicode bidirectional algorithm, and arrow keys move the caret visually.
- The edition sets the roles, the mark styles, which child of a `choice` is shown and whether elements are joined by their `@join` value. The hidden child of a `choice` is protected like any hidden markup.

### Passage

A range that an action may wrap because every element inside it is complete. Empty elements, comments, processing instructions and CDATA sections count as complete, a passage holds character data, and the tags of blocks, cells, page and column breaks of the text view do not belong in it. A passage that holds markup lies within the part the text view shows (`shownPart` of `textview.js`), and one that holds markup other than the line-break element is written only once the schema allows the new element around it, through the same check as an element outside the registry, also in an edition that restricts passages. A boundary with nothing but tags between it and the text moves over the tags of an element the selection would otherwise cut, inward where such a tag stands right inside the boundary and outward otherwise, so several word elements selected from their first to their last character become one passage. The date part a date editor offers and the text an action keeps inside its marker are passages by the same test. Wrapping a passage keeps the document well-formed and its text unchanged. The core owns the test. `passageRange` of `lib/xmlscan.js` reads a passage and refuses a boundary inside a character or entity reference, which it delimits by the name rules of the scanner, and `passageAt` of `menu.js` applies the rules on a scan the menu reads once per state of the text, and an edition may restrict passages to the elements it names in `passages`. A proposal is placed by the same rules, so it is placed only where an action could wrap the same selection.

### Mark

An element in the shown part whose text role is `mark`. A mark is found again from the document after every edit and has no stored identity. The core hosts the mark card, in which the attributes of every mark are read and changed. A caret inside nested marks opens the innermost, with a way to the enclosing one. The edition sets which elements are marks and how they look.

### Action

An entry of the action registry that describes a kind of mark by its element name and, where needed, fixed attribute values. It serves the marks it creates and the marks found in a file, and the most specific matching entry applies. An action wraps a passage in a new mark or sets attributes of an existing mark, and writes only its own element and attributes, escaped and in registry order. The core owns the registry format, its check against the schema and the two operations. The edition supplies the registry ([data](data.md#action-registry)).

### Attribute rule and value editor

The registry names the elements a project uses and, for each, the attributes it edits. What the registry leaves out the core takes from the RELAX NG schema of the edition, which it already loads for validation: the value kind, one value or several, the allowed or suggested values and the English description ([value kinds from the schema](#value-kinds-from-the-schema)).

- The kinds are `text`, `list` (a closed list, or a suggested list with free entry), `reference` (a pointer into a register), `date` (in version 1.0 `YYYY`, `YYYY-MM` and `YYYY-MM-DD`) and `number` (what `teidata.numeric` accepts). An attribute whose datatype fits none of them is edited as `text` and checked by validation.
- A kind in the registry that contradicts the schema is refused with a reason. Values of the project, such as a closed list narrower than the suggestion of TEI, stay in the registry.
- A reference attribute names its registers.
- An attribute may be required, and several attributes may form a required group of which one suffices, as `when`, `from`, `to`, `notBefore` and `notAfter` of a date.
- A value is checked against its kind before it is written.
- The core owns the five value editors. The edition sets the rules, the words its date parser understands, and whether an incomplete date is completed from the date of the document.

The schema cannot give the choice of attributes, the project's own value lists, the register of a reference, labels or shortcuts, so these stay in the registry. TEI All allows almost every element almost everywhere, so the fields an editor shows start from the registry and never from TEI All. Completion in the XML view offers the elements and attributes of the registry and the structural elements the edition names. The machine-readable specification of the Guidelines is not shipped.

#### Value kinds from the schema

An examination of the vendored `tei_all.rng`, the specification files of TEI P5 4.11.0 and one narrower project schema showed that the RELAX NG yields the kinds from its inlined datatypes. `anyURI` gives a reference, `date` and `gYear` a date, `decimal` and `nonNegativeInteger` a number, a choice of values a list, and a choice of values beside a datatype a suggested list. Inheritance through the attribute classes is resolved in the schema, which `schema.js` already follows. The datatypes leave open what is a fact of the project, such as a tag set for a text attribute or units outside the suggestion of TEI. The specification files hold German descriptions for only part of the elements and attributes, too few for interface text. The working note of this examination was not committed.

### Register

A list of entries, each with an identifier, a label and a kind, that a `reference` attribute may point to. Its source is a register file of the edition, served with it or opened by the person from the data on the computer and then written by the editor, any list of elements with `xml:id` that the edition names in the document or beside it, read from the current text, or an authority service. The core owns search, the reference editor, the form of a new entry and the register panel, and asks an authority service only when the edition names its host and the person editing asks. Which attributes point into a register is read from the action registry, so the panel counts references in every form an edition writes them.

### Finding

A statement of a check about a place in the document, with a range, a message and a weight. A finding of weight `error` prevents acceptance, except an error of the project rules of an edition that sets `blocksAcceptance: false`, a finding of weight `warning` never does, and one of weight `work` is open work, a place where someone still has to decide something. The core checks well-formedness, the schema set, references that point to nothing in the document, unless the edition names the attribute as holding no such reference, and marks that lack a required attribute. A pointer that the edition places in another document through `externalTargets` is one finding of weight `info` together with all others of its kind, which counts as no open work and stands as a sentence in the status summary. `referenceProblems` in `tei.js` also takes the identifiers of other documents with their kind, which `pointerTargets` reads from a text, and then checks these pointers against them, so that documents opened beside the open one can supply them. The edition adds text patterns for open work and pure functions that return findings. A check changes nothing and runs in the check worker within a time limit.

### Proposal

An edit suggested from outside the editor that the person editing accepts or rejects. It applies one action. A proposal that wraps is anchored by text, through an offset, the text before and after, or an occurrence. A proposal that sets attributes is anchored by the `xml:id` of the element where it has one, else by the text anchor and the element name, and is withdrawn when the tag of the element changes. Accepting one is an ordinary undoable transaction ([data](data.md#proposal-file)).

### Working state and acceptance

The working state summarises the findings and the recorded status of the document, and acceptance records that a person has checked it, both in `revisionDesc`. Acceptance is possible only when the checks the edition requires have passed (TC-VAL-03). The core computes the state and writes the edits, and the edition sets the wording of the note and the reviewer roles ([data](data.md#editor-record-and-working-state)). The state concerns the whole document, or each of its divisions where the edition names their element in `acceptance` (TC-SAV-09). `scope.js` gives one object for either scope, which reads the stored state with the scanner and with the parser of the browser and plans acceptance and withdrawal, and every reader of the state asks it.

### Page and page image

A page is the stretch of the shown part from one `pb` to the next. Its image comes from the edition's image source, either IIIF or an image file named by a `graphic` in a `facsimile/surface` and tied to the `pb` through `pb/@facs` or `surface/@start`. A local image is read only from a folder the person editing has opened, and the path of the `graphic` is resolved by the longest ending of that path that exists there. An ambiguous or missing image is stated, and so is a path that leaves the folder of the document with `..`, because a published site serves that image only where the folder above is published too.

The sources are asked in a fixed order: an address the person enters, then the IIIF manifest of the edition where `manifestFor` returns an address, then the facsimile of the TEI file. The pages of the TEI file are counted by their `pb` exactly as the caret counts them, so page turning and following the caret need no second rule. `pb/@facs` names a surface, a graphic or the address of an image, `surface/@start` names a page break, and without any tie the surfaces are the pages in their order. Where the edition names an image service, `viewerPages` asks it with the image address of each page and its surface and loads the description it returns, unless the image of a file of the computer lies in the opened folder. For a document of the document list a relative address is resolved against the address of the document. Every address of the document is untrusted: only http and https are loaded, and the object addresses made for files of the opened folder are revoked whenever the pages are built anew or another source takes over. The folder is chosen through a file input that lists a directory, which every browser offers and which reads only, and it stays chosen across documents. `js/pageimages.js` holds the reading of the surfaces, the matching in the folder and the check of addresses as functions without DOM, and the controller of these pages. `js/facsimile.js` owns the viewer and its controls and asks the sources in this order.

Where the edition sets `facsimileZones` (TC-FAC-04), `js/zones.js` reads the zones of the surface of the page shown alone, of the listed types where the edition lists any, from its start tag to its end, in the text with the companions in place, and `js/viewer.js` draws them as an SVG overlay of OpenSeadragon on the bounds of the image, whose viewBox is the extent of the surface, so the zones scale and turn with the image. The zones read are kept for one surface of one text, so a caret move reads only the page of the start of the selection up to its end to find the zones of the lines it covers, and a click that does not drag the image chooses the zone under the pointer and puts the caret through the editor's selection, unless several elements of the page point to that zone. Nothing of this writes into the document.

### Collection

The documents an edition offers in its document list, with identifiers, titles and groups ([data](data.md#document-index)).

### Distance of the present code

The present code reaches the model for the document, the action that wraps and the action that sets attributes of a mark, the attribute rules with their five value editors, registers from a file or from the document, required attributes and groups as open work, the working state, acceptance, and page images from IIIF and from the facsimile of the TEI file. The rest is missing or narrower.

- The text view has no `hidden` role, shows both children of a `choice`, gives no block a direction, and shows one root element (`textView.root`, by default the first `body`), so `front` and `back` are not reached. Elements joined by `@join` are drawn without the source white space only under the word model (TC-EDT-18).
- Proposals can only wrap. Pages are counted by a pattern in the raw text, and the edition does not choose between IIIF and the facsimile of the TEI file.
- Authority services are declared by functions of the edition and not by prefix, pattern and order of fields.

The [known deviations](specification.md#known-deviations-of-the-starting-state) name the requirements this concerns.

## Technologies and why

The core is static files: ES modules, one stylesheet and vendored libraries, loaded by the browser without a build step, a framework or a backend (TC-NFR-01). The edition teams change and host their editor without a toolchain, and nothing is fetched from a content delivery network at runtime.

| Technology | Use | Why |
| --- | --- | --- |
| CodeMirror 6, bundled once into `vendor/codemirror/codemirror.js` | One editor state behind the XML view and the text view, the Lezer XML grammar, undo, completion | Two views on one state with one undo history (TC-EDT-01), and decorations hide markup without changing the text |
| libxml2 compiled to WebAssembly (`libxml2-wasm` 0.7.1) | Well-formedness and RELAX NG validation in workers | A real XML parser and validator in the browser, without a server. Upstream marks its RELAX NG validator as deprecated, so the version is frozen and the validator stands behind the interface of the validation worker |
| TEI P5 4.11.0 `tei_all.rng` under `schemas/` | Default schema and fallback | A pinned release keeps validation reproducible |
| OpenSeadragon 5.0.1 | Facsimile viewer | Deep zoom of IIIF images |
| File System Access API | Opening and saving in place with overwrite protection and reading back | The only browser interface that writes to the opened file. It exists in Chromium-based browsers, and elsewhere the editor saves by download (TC-NFR-02) |
| Web Workers through `lib/worker-client.js` | Checks and validation off the main thread with a time limit | A hostile or very large document cannot freeze the page (TC-VAL-04) |

The checks use Node with `node:test`, Playwright with Chromium and Python with lxml, all pinned ([testing](testing.md)). The Python comparison shares no code with the editor, so a fault of the editor cannot hide in it (TC-FID-01). Each vendored library carries its version and licence in a `NOTICE.md` beside it, and CodeMirror also the instructions for its rebuild.

## Layout of the core

```
docs/                       the runnable editor, served by GitHub Pages
  index.html  site/         start page of the public address, its styles and images
  editor.html               stub that loads core/js/boot.js
  core/                     the core, copied into an edition repository as a whole
    VERSION.json            version of the core
    MANIFEST.sha256         SHA-256 of every other file of core/
    edition.schema.json     the slots of an edition
    shell.html              the markup of the interface, put into the page by boot.js
    js/
      boot.js               imports ../../edition/edition.js, checks the slots, starts app.js
      app.js                composition root, the only module that reads the edition
      lib/                  scanner, escaping and worker client, free of DOM and imports
      ...                   interface modules and workers, listed below
    labels/en.json, de.json the texts of the interface in English and German
    templates/tei.xml       template of a new document where the edition gives none
    css/  vendor/  schemas/
  edition/                  the example edition, the poem with lg, l and persName against TEI All
  data/                     documents of the example edition
test/editions/              test editions, szd/ the SZD edition with its own tools/
test/serve.mjs              serves docs/core/ with the edition/ and data/ of an edition folder
tools/                      document index, hash list, structure check, edition check,
                            update of an edition's core, fidelity comparison
```

An edition repository takes `docs/core/` unchanged and replaces `docs/edition/` and `docs/data/`. It takes the stub `docs/editor.html` as its own `docs/index.html` and leaves the start page behind, and it may link a stylesheet of its own folder there. The paths in an edition are relative to the stub. `test/serve.mjs` composes the same tree for a look in the browser: `core/` of this checkout, `edition/` and `data/` of the edition folder, and at `/` the `index.html` of that folder where it loads `core/js/boot.js`, otherwise `docs/editor.html`, which `/editor.html` always serves.

Each module states its task in its head comment. By task the modules of `core/js/` are these.

- Start and composition: `boot.js` loads and checks the edition, `edition-check.js` holds the check and the values of absent slots, `slots.js` holds the checked edition, `app.js` connects the rest, and `labels.js` gives the texts.
- Editing: `editor.js` is the XML view, `textview.js` the text view, `words.js` the word model of the text view, which reads the word elements of the shown part and computes the edits of typing, dividing, joining and deleting words, free of DOM, and built once per state of the text view, `folds.js` the folded attributes of the XML view and the filter that refuses an edit of the person removing one unseen, `views.js` switches the presentations, `split.js` sets the split of the panes, `goto.js` goes to a passage by its identifier. What the XML view shows and does besides the text, completed end tags, line numbers, the fold and lint gutters, the active line and the hanging indent, is the list `xmlChrome` that `createEditor` builds from the module constants `endTags` and `xmlGutters`, leaving out `endTags` when the edition sets `xmlView.completeEndTags: false`.
- Marks and actions: `actions.js` reads and checks the registry, `schema.js` reads a RELAX NG schema, `menu.js`, `markdialog.js`, `valueeditors.js` and `markcard.js` make and change marks, `around.js` finds the elements around a place whose attributes the registry lists, and, under the word model, an empty word element where the selection is exactly that element, `parts.js` writes letter parts and other parts of a text, `placement.js` asks the schema whether an element may stand at a place, `register.js` reads, searches and writes registers and counts the references of a document, `registerpanel.js` shows a register in the right column, `dates.js` reads dates, `explain.js` gives the (i) beside a computed value.
- Checks and open work: `checks.js`, `check-worker.js`, `wellformed.js`, `validate.js`, `validate-worker.js`, `schematron.js` and `rulesdialog.js` for the project rules ([workers](#workers)), `openwork.js`, `spots.js` and `nextspot.js`.
- Files and state: `files.js` opens and saves, `includes.js` reads the includes that name companions and puts the companions in place, `companions.js` holds them in the editor state and shows one in a view of its own, `savepath.js` plans the edits of a save, `state.js` reads and writes the working state, `scope.js` reads and plans it for the whole document or per division, `acceptance.js` accepts, `pseudonym.js` records the editor, `changes.js` and `diff.js` compare lines, `tei.js` reads TEI facts and pointers.
- Apparatus: `apparatus.js` reads a stand-off apparatus and plans the edits that create, change and delete its entries, and `apparatusdialog.js` lists the entries that cover a place and applies those edits to the document and its companion in one transaction.
- Documents: `docs.js` is the document list, `folder.js` reads the documents of an opened folder for it and gives `files.js` the files of one to open, `newdoc.js` and `template.js` make a new document, empty or from plain text.
- Facsimile: `facsimile.js`, `viewer.js`, `iiif.js`, `pageimages.js` and `zones.js`.
- Proposals: `proposals.js` and `review.js`.
- Interface: `status.js`, `tooltip.js`, `shortcuts.js`, `settings.js` (the actions dialog) and `ui.js`.

## Edition contract

`boot.js` imports `edition/edition.js` and checks its default export against `edition.schema.json` with `edition-check.js`. A problem names the slot, the reason and what is expected, and the editor does not start. The hint of a problem with the value of a slot ends with the description of that slot from `edition.schema.json`, which is English also in a German edition, so a description is written for the people who set up an edition. Otherwise `withDefaults` fills the slots the edition leaves out with the values of the core, and `app.js` reads the result from `slots.js`. No other module and no worker imports the edition or `slots.js`, which `tools/check-structure.mjs` checks, and `app.js` hands each module the slots it needs. The check worker receives the rules of open work as data in a message, and functions of the edition receive the helpers of the core they need as arguments.

A slot takes data where data suffice and a pure function where a transformation is needed, because the editions hold small transformations beside their data, such as the form of an authority reference. Expressing these as data would need a small programming language in the declaration. A function slot is marked `x-function` in the schema. The code of an edition runs with the rights of the page, so whoever sets up an edition answers for it (TC-EDN-05).

The slots of `edition.schema.json` are the following. Its descriptions are the reference for each property.

- `name` (required), `product` and `storageKey` name the edition and its editor.
- `documents` (path of the document index), `collections` and `titleParts` give the document list.
- `manifestFor` gives the address of a IIIF manifest from the `idno` values of the header, and `imageService` the address of an IIIF Image API description for the image address of a page of the facsimile and its surface (TC-FAC-03).
- `facsimileZones` switches the zones of the page shown over its image on and names the line break and the attribute that point to a zone, `{ lineBreak: "lb", attribute: "facs", type: ["Line"] }`, with the line break of the text view, `facs` and every zone where they are absent (TC-FAC-04).
- `externalTargets` decides which pointers of `@facs` and `@resp` that name nothing in the open document lead into another document of the edition (TC-VAL-07).
- `companions` names the roles of companion documents by the local name of their root element, `{ roles: { facsimile: "Facsimile", standOff: "Apparatus" } }`. Without it a document is one file (TC-EDT-15).
- `apparatus` names a stand-off apparatus: container, entry, the two pointer attributes, the anchor, the identifier templates of new anchors, the binding list of types, the texts of an entry and, in `in`, the root element of the companion that holds the entries, without which they stand in the open document (TC-EDT-19). The trial edition `test/editions/codex/` sets it as `{ label: "Kommentare", in: "standOff", container: "listApp", entry: "app", from: "from", to: "to", sameAs: "sameAs", anchor: "anchor", anchorForm: "pair", indent: "      ", ids: { start: "start_{key}", end: "end_{key}" }, type: { attribute: "type", values: [...] }, texts: [{ label: "Deutsch", element: "note", attribute: "xml:lang", value: "de", required: true }, { label: "Englisch", element: "note", attribute: "xml:lang", value: "en", always: true }] }`, and `test/editions/apparatus/` reads the notes of a `noteGrp` in the same file, pointing with `@target` and `@targetEnd`, whose own content is their text. `word`, the word element whose words a new range takes whole with its anchors outside them, `anchorForm`, `indent` and `always` let an edition write a new entry as its own editor did. Its findings join those of the companions in the status area.
- `documentDate` gives the date of a document, from which incomplete dates are completed.
- `elements` (completion after `<`), `actions` (path of the action registry) and `schemas` (the schema set, by default TEI All) set editing and validation.
- `projectRules` names a Schematron of the edition with the phase that runs after every valid result, whether its errors block acceptance, and the phases a person runs in the dialog of the project rules (TC-VAL-02, TC-VAL-03). `boot.js` reads the file before the editor starts and refuses a file outside the evaluated subset or a phase the file lacks.
- `registers` names the registers a reference attribute points into, each a JSON file of the edition or the elements with `xml:id` of the open document that carry a named child, and `authorities` the authority lookups, whose search and identifier forms are functions of the edition. `searchText` turns the marked text into the query. A register or an authority may carry an `explain` text, which stands behind the (i) beside its search. A register file names the fields of identifier and name (`fields`), several kinds in one list with the field and the attribute of the kind (`kinds`), the prefix of a reference (`prefix`, bare for a file and `#` for the document by default), a file of the data the person opens and the editor writes (`local`), the form of a new entry (`newEntry`) and whether it stands in the right column (`panel`) (TC-REG-03, TC-REG-04).
- `otherElements` decides whether the menu offers any other element of the schema, and `dateWords` adds month names of further languages to the reading of dates.
- `passages` restricts the passages an action wraps to the elements it names, and `xmlView.completeEndTags: false` makes the XML view write exactly the typed characters (TC-EDT-03, TC-FID-04).
- `folder` offers to open a folder in the document list, with the path of a document index in it (TC-EDT-17).
- `goTo` names the element, attribute and label of a passage the field of the text pane goes to, with a function that turns a typed citation into the value (TC-EDT-16).
- `words` names the word element, its punctuation element, the attributes that carry a reading of a word, the elements of which a reading counts only the first child, the elements a deletion of words keeps, whether `@join` decides the spaces of the flowing text, a function `newId` that gives the identifier of the second part of a divided word from the identifier of the word, the attributes of the line break before the new part, every `xml:id` of the document, its text and the reserved indices, and that returns false to refuse the split where it cannot prove an identifier free, `breakInside`, the attribute and value of a line break Enter writes inside a word, and `reserved`, a JSON file beside the document with a path into it (TC-EDT-18). `files.js` reads that file as a side file of the document, fetched from the folder of a document of the site, read beside a document of an opened folder through `filesToOpen` of `folder.js`, or taken from the files chosen or dropped with it, and hands its text or why it is missing to `app.js`, which checks it with `readReserved` of `words.js` (size, JSON, path, an object of names to whole numbers or lists) and gives the text view `reserved: null` with the reason otherwise. `textView.writeEmpty: "as-file"` writes a new line break element as `<lb></lb>` where the file writes its first one so, `textView.enterWrites: "element"` makes Enter write the line break element alone, and `xmlView.fold` names the attributes the XML view folds into a marker. The test edition `test/editions/words/` gives a `newId` that counts on from the number its `reserved.json` reserves and from the identifiers of the document.
- `footer` gives the links of the site that serves the editor.
- `editorRecord` declares the pseudonymous editor, `acceptance` keeps the working state per division of the element it names (TC-SAV-09), and `review` the roles of an accepted proposal and the identifier a proposal file names.
- `textView` sets the root of the text view, line, page and column break, blocks, cells, marks, delimiters, badges and the elements that frame the root, and for the layout of a manuscript the line numbers with the breaks they restart at, the header line by element, attribute and value with its label, and the templates of the place labels (TC-EDT-14). The templates are data, because a label of a page or a column is built from the `n` of its break, the `n` of its page and the letter of the column, which the places `{n}`, `{page}` and `{column}` give, and no transformation is needed. A line number is a widget at a point, never a hidden range, so the caret, the guard and the drawn text the guard compares pass it, and only the decorations of a hidden range are split where a number stands inside it. Each drawn mark carries `data-el` with its element name and `data-action` with the id of the registry entry that describes it, so a stylesheet of the edition can give a kind of mark its own look.
- `openWork` sets the text patterns of open work, leftover marker syntax and the name under which marks without a required value are listed.
- `newDocument` gives the template of a new document, its named fields and the placeholder texts that count as open work, and the rules by which a plain text file becomes the main text (TC-NFR-03). Its feature is on when the slot is absent, because every edition can start an empty document from the template of the core, `core/templates/tei.xml`, and `false` switches it off. A template is a TEI file with places `{{name}}` and one line `{{text}}` for the main text, and `template.js` fills it, escaping each value, and reports a place without a field or a field without a place as a problem of the edition.
- `language` sets the language of the interface, `en` (the default) or `de`, which also sets `lang` of the page and the form of numbers and dates. `labels` overrides single texts by their key in `core/labels/en.json`, a string or plural forms with the places of that key. The texts live in `core/labels/en.json` and `de.json`, and `labels.js` gives `t(key, values)`, which puts each value in as text. `boot.js` sets the language before it builds the shell, whose places `{{key}}` it fills, and the workers receive the texts as data with their first request. The check refuses an unknown language and names an unknown key or a place its key lacks. The texts an edition writes itself, such as the labels of its actions, stay in its own language, and an error before the edition is loaded is English.

Not yet a slot are the hosts a page may reach (TC-SEC-01). Local page images need no slot, because the document names them.

## Library layer

`core/js/lib/` holds what works on text alone and imports nothing, because other editors copy these modules unchanged. An editor that is not an edition of the core copies a module at a named commit and records that commit.

- `xmlscan.js` is the one tokenizer for tags, comments, CDATA sections, processing instructions and the document type declaration with its internal subset, without regular expressions over the markup. It reads the attributes of one tag, finds an element by its path, changes one attribute as a point change and delimits character references by the name rules of XML 1.0, fifth edition. At the first construct it cannot read it stops and returns the offset and the reason.
- `escape.js` escapes inserted text and attribute values, decodes a value as written and finds characters that XML forbids.
- `worker-client.js` gives each request to a worker an identifier and a time limit, ends a worker that exceeds it and answers its pending requests as not checked.

Every reader that decides where the editor writes is a caller of `xmlscan.js`, because independent readers can disagree about where an element lies, and a comment or an attribute value in a document would then redirect an edit (TC-SEC-02). These callers are the role declaration, the attribute setter, the stored status, the divisions and records of a state kept per division, acceptance, withdrawal, the work record, the placing of proposals, the check of a selection, the apparatus and the text view. The text view admits an exact list of user events and judges each change by comparing what it draws before and after (`drawnText`). One function decides where a caret may rest (`restPlace`), and typing, pasting and the deletion keys ask it, so that no key has a rule of its own for hidden markup. A caller that cannot determine its place writes nothing and returns the reason, which the interface shows. The readers that only feed the display, open work and the document date, stay tolerant so that a half-typed tag does not empty them. The scanner does not examine itself: the check before a write and the unit tests compare it with a parser.

The target adds `bytes.js` (decoding, encoding, guarded write), `diff.js`, `header.js` (working state and acceptance as planned operations), `pages.js` and `operations.js`, and a structure check that keeps `lib/` free of DOM, vendor and interface text. Today this code lies in `files.js`, `diff.js`, `state.js`, `tei.js` and `actions.js`, and `tools/check-structure.mjs` does not check `lib/`.

## Editor state and positions

The raw XML string is canonical, and the syntax tree of the editor is an index over it. Four rules follow from the fidelity requirements.

- The changes of one operation are computed relative to one starting state and do not overlap.
- An operation is bound to the version of the document it was planned for, and a result that arrives after an edit is mapped through the changes or discarded.
- An offset from a parse of the text is never mixed with a position of the editor. CodeMirror counts a CRLF as one position, so the two differ in a file with carriage returns.
- Text leaves the editor through `state.sliceDoc()` and never through `doc.toString()`, which joins lines with LF.

Both kinds count UTF-16 code units of the decoded string and are no byte offsets. Bytes are decoded and encoded only in `files.js`.

Today each caller converts between the two kinds of position itself. The target names one pair of functions for it.

A companion lives in a state field of the editor state as a CodeMirror `Text` with its own line separator. An edit of a companion is a state effect with changes in the positions of that `Text`, whose inverse `invertedEffects` hands to the history, so the history of the document holds it. The view of a companion is a second editor view without a history, whose transactions are passed on as such effects. An edit names its companion by a key that stays when the companion is saved under a new name, so the history reaches it after the rename. The history of CodeMirror joins only events with changes of the document, so the view of a companion joins typing itself. A keystroke within the delay of the history that follows one of the same kind where it left the cursor, with no other step of the history in between (the field `steps` counts them), enters outside the history, and its inverse is composed into the inverse the history keeps for the first keystroke, a mutable value of the effect that only the view changes. Text leaves a companion only through `companionText`, which joins its lines with its own separator. Checks, the schema and the project rules read the document with its companions in place (`inPlace` of `includes.js`), which maps each line back to its file and line (`locate`). `crossFileFindings` reads the files against each other for what the in-place text hides, which are an include given twice, an identifier in two files and a pointer of a companion that names nothing in any of them.

## Operations and the save path

```
action or programmatic edit
   │  planned on the text: the changes and the identifiers they declare
   ▼
editor transaction (one undo step)
   ...
save
   │  1  nothing changed since the opened or last saved text: write nothing, say so.
   │     A document without a file is written as a new file without a record
   │  2  plan the programmatic edits (record, role, acceptance, withdrawal) on a copy
   │  3  check: encodable, still well-formed, and a parser finds every declared
   │     identifier exactly once as the identifier of an element
   │  4  check failed or a function of the edition threw: drop the edit that causes the
   │     failure, keep the other edits and the text of the person, name the missing record
   │  5  compare the disk with the version last read, write, close, read back, compare bytes.
   │     No answer within the limit or differing bytes: the state on disk is unknown
   │  6  the programmatic edits enter the editor as one undo step, and the written text
   │     is the last saved text
   ▼
saved, with the state the file was saved in
```

A register file the person opened on the computer, or that a folder opened for its documents holds at its top, is a data file of the save path, held by `files.js` beside the companions with its text, its state on disk and its place. It stays open when another document opens. A save writes a changed data file first, in its own place also when the document is saved as new files, through the same settling, comparison and reading back, and a data file alone is no change of the document, so it adds no record and leaves the question about discarding the document unasked.

A document with companions passes the same path once for all its files. Step 1 compares each file with its version last read or written, steps 2 to 4 concern the document, and step 5 first settles every target, by its permission and by the comparison with the disk, and writes only when all are settled, the companions first and the document last, each read back on its own. Each write compares the disk once more, so a file changed after it was settled is asked about again while the files before it are written. A failure after the first write names the files written. Step 6 makes each written file its own last saved text. Saving as new files is the same path with other targets: the question about a changed file, asked while the save settles its targets and before it writes, starts the save again with the name the person gives in the dialog of the editor, the folder whose dialog that answer opens and the derived names of the companions. The folder dialog follows a click of its own, since a browser lets a file dialog open only right after one. Every file is then a file of the folder, settled as such, and the new files become those of the document only once all are written.

The whole path runs inside one error handler, and a global handler shows errors and unhandled rejections in the status area. There is one save path with one branch at step 4, because a second path that runs rarely stays untested. Until step 6 the save changes nothing in the editor, so a refused permission, a cancelled dialog, a time limit or a failed reading back leaves text, undo history and the remembered accepted text as they were. The check at step 3 compares no ranges, because the same code would declare and apply them. Whether an operation writes what it should is examined in its test against an expected file ([specification](specification.md#operations)).

The save path lives in `savepath.js`, `files.js` and `state.js`, and operations are planned in `actions.js` and `state.js`.

## Workers

The check worker (`check-worker.js`) keeps a copy of the open text, checks well-formedness after a typing pause, reads header facts and runs the patterns of open work. The validation worker (`validate-worker.js`) owns the libxml2 runtime. Both are reached through `lib/worker-client.js`.

The project rules of an edition run in instances of the validation worker of their own, one for the automatic phase and one for the dialog, each under the time limit of the rules, so that rules ended at their limit never cost the compiled schema and a run of the dialog never delays or supersedes the automatic phase. Closing the dialog ends its run through `cancel` of the worker client. `schematron.js` evaluates the Schematron with the XPath 1.0 of libxml2, since no XSLT processor is available to compile it (TC-VAL-02), and reads it against an allow-list of elements and attributes. XPath of that library takes no variables, so the value of a let enters a test as a literal, and a let that holds nodes is refused. libxml2 answers an expression it cannot evaluate without a reason, so the module names the expression. The first match of a rule within its pattern is decided by the identity of the libxml2 node, a field of the vendored wrapper the module reads directly, a deliberate shortcut pinned by its unit test. `checks.js` asks for the automatic phase after a validation without schema findings and keeps its answer with the validated text, and `rulesdialog.js` runs a phase on request for the text in the editor, both on the document with its companions in place.

`wellformed.js` calls the low-level functions of libxml2, because the wrapper of that library turns every message into an exception and keeps neither its level nor its code. Level and code are read from the error structure at fixed offsets, a deliberate shortcut that its unit tests pin and that ends when the library exposes both. A limit of the parser is recognised by its code and never by text a document can put into a message. A lone surrogate and an empty text are decided before libxml2 is asked, and under a declared XML 1.1 the module decides what the parser, which reads by the rules of 1.0, cannot (TC-VAL-01). A second reading replaces the references that only 1.1 allows by characters of the same length and so shows whether only the rules of 1.0 refuse a text. The module expands no entity, a deliberate shortcut, so a failed reading of a document under 1.1 that declares one is reported as not checked. The parser of the browser decides nothing that is shown and guards only a save or an acceptance of a text the worker has not answered for.

The validation worker takes the first schema of the set that loads, and the badge patterns of the text view run on the main thread without a time limit ([known deviations](specification.md#known-deviations-of-the-starting-state)).

## Trust boundaries

| Boundary | What crosses it | Rule |
| --- | --- | --- |
| Document | A TEI file from a clone, a download or a drop | One strict opening path, one scanner, time limits in workers |
| Files beside the document | Action registry, proposal file, document index, registers, the file of reserved word indices | Validated at the boundary, with size limits and duplicate identifiers refused |
| Edition | `edition.js` and the files of its folder | Slots checked against `edition.schema.json`. Its code runs with the rights of the page and is not contained |
| Network | Image service, authority service | Content Security Policy from the hosts the edition declares, known fields only from an image description |
| Disk | The files being saved, the document with its companions and a register file | Permission for each file written, or for a folder the person opens for its documents (TC-SEC-04), overwrite protection, reading back |
| Other pages of the same origin | Browser storage | Only preferences are stored, under the `storageKey` of the edition, never document text |

Today the page carries no Content Security Policy, the files beside the document are read without validation, except the file of reserved indices and a register file of the computer, and without a size limit, except the file of reserved indices, and saving the action registry asks for permission for a whole repository folder ([known deviations](specification.md#known-deviations-of-the-starting-state)). When the page receives its policy, the stylesheet of an edition is a file linked from its `index.html`, because a policy that admits only stylesheets of its own origin blocks one given as a `data:` URL or as inline style.

## Changing the core

A change of the core is made in this repository and reaches an edition as a new copy of `docs/core/`. Its procedure, from the failing test to the fresh reader, stands in the [plan](plan.md#how-a-work-package-proceeds). These rules hold for the code.

- No file under `docs/core/` names an edition, a holding or a service of one project. What one edition needs becomes a slot that more than one kind of material can use, or it stays in that edition ([feedback into the core](derivation.md#feedback-into-the-core)).
- A new slot is added to `edition.schema.json` with a description, given a value in `withDefaults` of `edition-check.js` that switches its feature off, except the slots TC-EDN-02 names, and read only in `app.js`. A worker receives what it needs as data.
- A new slot is set in the SZD test edition, `test/editions/szd/edition/edition.js`, or in a trial edition, and a browser case shows its effect there and its absence in an edition that leaves it out, because a slot no edition uses does not enter version 1.0 ([specification](specification.md#edition-contract)).
- Text that decides where the editor writes is read through `lib/xmlscan.js`.
- After the change, `node tools/core-manifest.mjs --write` renews `MANIFEST.sha256`, and the checks of [testing](testing.md) run.
- A change of `edition.schema.json` or of the meaning of a slot changes the contract every edition relies on and is named apart from internal changes in the changelog.
- A vendored library is replaced by its published package, and its `NOTICE.md` records version and source (TC-SEC-05).

## Checks

The checks of the core, their commands and what they do not cover stand in [testing](testing.md), and the target of one mandatory command in the [specification](specification.md#mandatory-check).
