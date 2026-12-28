# Build your editor

This guide leads an edition project from its sources to an editor of its own built on the teiCrafter core, the part of the editor that is the same for every edition. It is written for the people of the project, who know their sources and TEI, and for the coding agent that works with them. The agent carries out every technical step. Each step says what the people decide and how they recognise that the result is right, so nobody has to read code. The workflow follows Promptotyping, in which you and the agent explore the sources, distil editorial rules into `knowledge/`, configure `docs/edition/` and curate findings back while keeping `docs/core/` unchanged.

A coding agent is a Large Language Model (LLM) running in an AI harness such as Claude Code or Google Antigravity, a program that lets the model read and write files and run commands on your computer. You tell the agent in plain language what you want. The files it reads are sent to the provider of the LLM, so check first whether you may share them. To begin, open the AI harness in the folder that holds your material, such as transcriptions and page images, and give it this prompt, which also stands on the [start page](https://dhcraft.org/teiCrafter/#adapt). The agent answers with a short account of what teiCrafter can do for you and then asks its first question.

```text
Adapt teiCrafter to my edition:
https://github.com/DigitalHumanitiesCraft/teiCrafter

Clone the repository, read guide.md, and tell me in a few sentences what teiCrafter can do for me. Look at my material in this folder.

Then ask me, one step at a time:
- What do I want to annotate, and what for?
- What is the material, and may it be published?
- Do I already have ideas for the encoding in TEI?
Where I have none, make a proposal with examples from my texts and links to the TEI Guidelines.

Once I agree, build my edition in a separate repository following the guide. Leave the clone and docs/core unchanged. Use plain words, keep replies short and ask before publishing anything.
```

## How the agent works with you

These rules are addressed to the agent.

- Clone teiCrafter into the subfolder `teiCrafter` of the folder you were opened in, or use the clone that is already there, and change nothing in it except to fetch a newer version ([step 11](#11-take-over-a-newer-core)). `docs/edition/` and `docs/data/` show a small edition, whose `edition/actions.json` is the model for the registry of marks, and `test/editions/szd/` shows a larger one with register files, an authority search, letter parts and many documents.
- Read the material yourself before you ask about it, and ask nothing that the files already answer. Find out where the material is, in what form it is (TEI, plain text, images), whether there are facsimiles and whether it may be published.
- Ask first what the annotation is for, because the choice of elements depends on it, and propose no element before the answer. Put at most three questions into one message, each a single decision that can be answered in a sentence, and wait for the answer. The people decide, and you propose with passages from their texts, naming the file of each passage, and with links to the [TEI Guidelines](https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/index.html).
- Compare a page of the transcription with its image before you convert it, and tell the people where they differ. Whether the transcription or the image counts is their decision.
- Ask what one unit of the material is, such as an entry of an account book, a letter or a stanza, and encode each unit as one element, also where it runs over several lines of the transcription. Choose an encoding in which the people can add a missing line in the text view, such as `lb` within `ab` or within a cell, because the text view adds no rows or cells. Show one unit completely encoded and wait for the answer before you convert the rest.
- Validate every example of an encoding against the schema in `docs/core/schemas/` before you propose it, for instance with Python and lxml.
- Summarise what was agreed and wait for the go-ahead. Then build the editor in a second subfolder as a new Git repository, beginning with one document, by the steps below.
- Check the result, open the editor in the browser of the people and say what they can try first.
- Write in the language of the people, without unexplained technical terms, and keep a message short enough to be read aloud in a minute. Name a TEI element only together with what it marks in their text, and show XML only when they ask for it. Publish or push nothing without their consent.

## What you need

- The texts of the edition as TEI files, or as plain text, which the agent converts in step 1 or which you open in the editor as a new document.
- The people who decide editorial questions, such as which names are marked and how a doubtful reading is recorded.
- A coding agent with access to a folder on your computer, and Chrome or Edge, two browsers built on Chromium. The agent also uses Node.js, which runs the checks and the local server, and Git, which records every version of your files, and it can help you install both.
- A choice of language for the interface of the editor, English or German. The labels of your own actions are written in the language you choose.
- A place on your computer for the new Git repository of the edition, a folder whose versions Git records. The agent creates it. GitHub Pages, a free service of GitHub, can later publish it as a website.

The editor of an edition lives in a repository of its own. That repository holds

```
knowledge/        what the project decided, copied from template/knowledge/ of teiCrafter
docs/index.html   the page that starts the editor, made from docs/editor.html of teiCrafter
docs/core/        the core, copied unchanged from teiCrafter
docs/edition/     the settings of this edition
docs/data/        the documents of the edition
AGENTS.md         the instructions for agents, as template/README.md gives them
```

The folder `docs/core/` is never changed in the edition repository. Everything the edition needs goes into `docs/edition/` and `docs/data/`. Where that is not enough, the gap is reported to teiCrafter (see [step 9](#9-correct)).

## 1. Gather the sources

The agent copies `template/knowledge/` of teiCrafter into `knowledge/` of the edition repository, looks through the texts and writes in `knowledge/sources.md` what the material is, where it comes from, in what state it is, what is peculiar about it and under which rights it may be published. If the texts are not yet TEI, the agent records in `sources.md` how page markers, line ends and hyphens become TEI, converts one document and shows it to the people before it converts the rest. Plain text needs no conversion where the rules of the slot `newDocument` in step 5 are enough. A person then opens each text file in the editor, fills in the form and saves the letter or poem as TEI. The people add what only they know, such as the holding institution, the state of the transcription and which files must not be published. Where the rights are not known, the agent asks and keeps the repository on your computer until they are.

You recognise a right result when a colleague who has never seen the material can say from `sources.md` alone what the edition contains and which files may go online. Files whose rights do not permit publication stay out of the repository.

## 2. Say what matters to the people

The agent asks the people what the edition is for, who will use it and what the editor must let them do, and writes the answers into `knowledge/project.md`. Each requirement is one line that a person can check in the editor, such as "A person marks a name as `persName` and links it to a person of the register."

You recognise a right result when every requirement names something you would do with the editor, and nothing in the list is there only because the core could do it.

## 3. Fill the knowledge skeleton

The agent fills the remaining documents of `knowledge/` with the people, the index, the decisions taken so far and the journal with what is still open. [`template/example/knowledge/`](template/example/knowledge/INDEX.md) shows every document filled for the example poem. Each document holds the questions to answer and keeps no filler text.

You recognise a right result when each question is answered or marked as not applicable, and when the journal names what is still open.

## 4. Choose the elements

The agent reads the texts, proposes the elements and attributes the edition needs, looks up each one in the [TEI Guidelines](https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/) and writes one entry per element into `knowledge/annotation.md`. An entry states what the element means in these texts, what it applies to and what it does not apply to, each allowed attribute value with its meaning, a real example from the sources with its place, and the borderline cases. Above the entries the people answer how the edition treats normalisation, hyphenation, correction and interpretation. The agent proposes, and the people decide. The form of an entry stands at the end of [`template/knowledge/annotation.md`](template/knowledge/annotation.md#form-of-an-entry).

An element the texts do not need gets no entry, and it then appears nowhere in the action menu, because step 5 sets `otherElements: false`. A poem without measures, for example, gets an editor without a field for measures. A project that needs its own customisation of TEI builds it with [Roma](https://roma.tei-c.org/), and the editor validates against the RELAX NG schema Roma generates.

You recognise a right result when every entry has a real example from your own sources, and when the people of the project would mark the borderline cases as the entries say.

## 5. Set up the edition folder

The agent copies `docs/core/` from teiCrafter unchanged, copies `docs/editor.html` as `docs/index.html`, so that the address of the edition opens its editor, and writes `docs/edition/` from `knowledge/annotation.md`. `docs/edition/` and `docs/data/` of teiCrafter, with `template/example/knowledge/annotation.md`, show each file below for a small poem.

- `edition.js` names the edition, the paths of its documents and its schema, and fills the further slots the edition needs. A slot is a named setting the core reads from the edition. A slot left out switches its feature off, except `otherElements` and `newDocument`, which are on unless set to `false`, and `xmlView.completeEndTags`, which keeps end tags completed while typing in the XML view unless set to `false`. The slots and what each takes are described in `docs/core/edition.schema.json`.
- The slot `language` sets the language of the interface, `en` (the default) or `de`, and with it the form of dates and numbers. The slot `labels` replaces single texts of the interface by their key in `docs/core/labels/en.json`, such as `"docs.title": "Letters"`, where the wording of the core does not suit the edition.
- `docs/data/index.json` holds the list of documents that the slot `documents` shows. The agent builds it from the clone of teiCrafter with `node tools/build-document-index.mjs PATH/TO/EDITION-REPOSITORY/docs` and again after every change of a document.
- `actions.json`, the registry of marks, holds one entry per key of `annotation.md`. An entry has an `id`, the `label` the menu shows, a `key` letter, the `element` and, where the key names attribute values, those values under `fixed`, as `"fixed": { "type": "stanza" }`. Under `attributes` it lists the attributes the editor offers, each with its `name` and, where the edition decides it, a `label`, the allowed `values`, `"open": true` where a value outside that list may be typed as well, the `registers` a reference points into, `required` for a value the mark must have and `ask` for a value the dialog asks for when the mark is made. `requireOne` names a group of attributes of which one suffices, as for the date attributes `when`, `notBefore` and `notAfter`. `views` names where the action is offered for marking, `xml`, `text` or both, and `enabled` switches it on. The kind of a value, whether it takes several values, its allowed values and its description come from the schema, so an entry repeats only what the edition decides differently. An entry with a key the core does not know is refused with its reason.
- Texts that are already encoded are edited through the same entries. A click on a mark in the text view opens its card, which changes the attributes its entry lists and keeps all others, such as an `xml:id`. An attribute value that every mark of one kind already carries in the files, as `ana="bk:when"` on each date of an account book, belongs under `fixed`, because a new mark would otherwise lack it. `enabled: false` keeps an entry out of the action menu, for a project that corrects marks and makes no new ones, and leaves its card working. `required` applies to every element of that kind, so leave it out where the files rightly hold some without the value.
- An element that already stands in the text and is drawn as no mark, such as a paragraph, a stanza or a table row, gets its attributes from the caret. The person puts the caret into it and presses Ctrl+., or selects text in it, and the menu names each element around that place whose entry is switched on and lists `attributes`, with the value it has, in both views. `"wraps": false` keeps an entry to this use and to its `views`, for an element nobody makes by marking text, as in `{ "id": "row", "label": "Row", "key": "r", "element": "row", "wraps": false, "attributes": [{ "name": "ana", "label": "Kind", "values": ["#sale", "#payment"] }], "views": ["xml", "text"], "enabled": true }`. A value set this way holds for one element, so a unit that runs over several elements needs an element of its own around them.
- The slot `textView` sets how the text view draws the document. `blocks` names the elements that stand on lines of their own and replaces the list of the core, and `marks` names the elements drawn as marks, with the name each shows. Spaces come from the file, so a corpus with one word per line shows a space before a comma.
- An entry of `marks` can also except values of an attribute, as `"hi": { "label": "Highlighted", "attribute": "rend", "except": ["ligature"] }`, which draws ligatures as text and every other `hi` as a mark. `lineNumbers` numbers the lines in the margin of a text with line-break elements, and the checks then name a finding by page, column and line as the text view labels them.
- An edition that encodes every word as an element names it in the slot `words`. `words.keep` lists the elements inside a word that no edit of the text view may remove, such as `["lb", "anchor", "note"]`, and replaces the default, which is the line break alone. `words.splitKeep` lists attributes such as a normalised form that stay whole on the first part when a word is split. After joining two words the editor says what such an attribute holds, and the people check it, because the file does not say whether a value belonged to one part or to the whole word. In `actions.json`, `"where": "inside"` offers an action for single letters of a word, `"around"` for whole words and `"both"` for either. `"holds": "pc"` lets a mark stand only around exactly one element of that name, as where every supplied sign gets a mark of its own.
- An abbreviation with its expansion, or an error with its correction, is one entry with `pair`, as `{ "id": "abbreviation", "label": "Expand abbreviation", "key": "a", "element": "abbr", "within": "choice", "pair": { "element": "expan", "label": "Expansion" }, "where": "both", "views": ["text"], "enabled": true }`. The person selects letters or words, types the second reading, and changes or removes it at the card. Name both elements in `textView.marks`, so that they are drawn and have a card, and `choice` in `words.firstChild`. `"empty": true` in `pair` admits an empty second reading, as for letters that should be dropped. Where words also carry a normalised form in an attribute, `words.normalised` names it with what its spelling makes of a letter, as `{ attribute: "norm", letters: { "ſ": "s" } }`. With `words.field` on the same attribute, a changed word also gets a proposed value from these letters. The attribute then follows the second reading, and a value somebody set differently stays and is named.
- The slot `numbering` is for texts counted in chapters and verses or in other numbered passages. It adds a view in which a person clicks the first word of each passage and the editor writes the passage with its number. `counts` takes the expected number of passages where the people have decided on a count. `test/editions/counted/` in the clone of teiCrafter shows the slot.
- The slot `writtenForm` fits new markup to files that already follow a form, with `attributeOrder: "alphabetical"` for the order of attributes and `block: true` for tags on lines of their own around words that fill their lines.
- The slot `documentDate` gives the date of a document, from which a date without a year, such as “Dec 31”, is completed, and `dateWords` adds names of months the core does not read.
- A part that takes the place of a whole paragraph, such as the salutation or the date line of a letter, is an entry with `replaces`, the elements it replaces, and `within`, the parent it stands in, as `"element": "salute", "replaces": ["p"], "within": "opener"`. The person selects the whole text of the paragraph, and the editor writes the parent or joins the one beside it, after checking the result against the schema. Parts that begin the text are marked from the front and parts that end it from the back. Letters often go on after the signature. The schema allows no further paragraph after the closing, so such an edition also needs an entry for the postscript, `{ "id": "postscript", "label": "Postscript", "key": "n", "element": "p", "replaces": ["p"], "within": "postscript", "views": ["xml", "text"], "enabled": true }`. Two entries that write one element into different parents share one entry in `annotation.md`.
- The agent sets `otherElements: false`, which keeps the action menu to the entries of `actions.json`. Only when the people want to mark passages with elements that `annotation.md` does not describe does the agent leave it out. The menu then also offers any other element of the schema, written only where the schema allows it at that place.
- Registers, such as a list of persons, are named in the slot `registers` and are either lists in the documents themselves or JSON files in `docs/edition/`. A list in the document is named by its element and the child that holds the name, as `{ "label": "Persons of the document", "element": "person", "name": "persName" }`, and a reference to an entry is written `#` and its `xml:id`. Such a reference needs an element with that `xml:id` in the same TEI file, for instance in a `listPerson` of its header or `standOff`. A register file holds a list `entries` of objects with `id`, `name`, optionally `dates`, and `search`, the words the entry is found by, in lower case and without diacritics. Its identifiers are written as they stand, so a TEI file that points into such a register needs full addresses, which the function `ref` of the register writes, or a `prefixDef` in its header that resolves a short form such as `per:anna`. `test/editions/szd/edition/edition.js` shows register files and an authority search.
- The slot `newDocument` sets how a new document begins. Left out, a new document takes the template of the core, a title, a short header and one empty paragraph, and `false` switches new documents off. An edition template is an XML file with `{{title}}`, a place `{{name}}` for each field the form asks for, in the text of an element or in an attribute, and one line `{{text}}` where the text goes. Each field in `fields` has a `name` and a `label`, and optionally a `pattern` its value must match, a `hint` on the expected form and a `placeholder`. A field without `placeholder` must be filled. With one it may stay empty, and the placeholder stands in the document as open work. In an attribute such as `date/@when` a placeholder is no valid value, so the document is invalid until the value is given. This is also the place for the metadata of a letter, as a `correspDesc` with sender, recipient, place and date. A plain text file opened in the editor becomes a new document from the same template. Each line begins with a line break element, and an empty line, one with nothing but spaces or tabs, ends a paragraph. A line that holds only `[Page 2]` or `[Seite 2]` begins a page, and so does each form feed at the start of a line, the page separator that `pdftotext` writes, also before text on that line. `text.lineBreaks: false` writes prose without line break elements, and `text.pageMarker` names another page marker.
- The slot `review` lets people load proposals that an agent wrote outside the editor ([step 8](#8-let-an-agent-propose)). It names the two roles an accepted proposal points to and tells which document a proposal file belongs to, as `review: { producer: { id: "agent-annotation", xml: "<respStmt xml:id=\"agent-annotation\"><resp>Annotation proposed by an LLM agent</resp><name>…</name></respStmt>" }, reviewer: { id: "editor-review", xml: "<respStmt xml:id=\"editor-review\"><resp>Proposal reviewed and accepted</resp><name>…</name></respStmt>" }, documentId: (idnos) => idnos.objectId ?? "" }`. `idnos` holds the `idno` elements of the header by their `type`. Without the slot the editor offers no proposals.
- A mark whose `ref` points to an authority such as the GND needs two settings, the slot `authorities` and, in `actions.json`, the key `authorities` at the attribute, as `"authorities": { "gnd": "Person" }`. Without the slot the editor switches the action off. `template/edition/authorities.js` holds the search in the GND and in Wikidata and is copied into `docs/edition/`. It writes addresses of the GND with `https`, and a proposal with another form is refused.
- A transcription with signs for doubtful, deleted or added text, such as `word[?]`, gets an entry with `resolves`, which names the pattern of the sign and takes the sign away when a person marks the passage. The signs still in the text count as open places. `test/editions/szd/edition/actions.json` shows three of them.
- The slot `projectRules` names a Schematron file with rules of the project that the schema cannot express. The core reads rules written for XSLT 1.0 or XPath 1.0 and refuses others when it starts. `test/editions/codex/` in the clone of teiCrafter shows the slot.
- The slot `facsimileZones` draws the zones of a page over its image, where the TEI files describe them, and its `kinds` add further kinds of zones to look at. The slot `pageNavigation` adds a field that goes to a page by its label and keeps the place in the address.
- The slot `companions` names files a document includes through `xi:include` from the same folder, such as an apparatus kept apart from the text. They open and save with the document. Where the slot `apparatus` names the form of its anchors in `ids`, the editor gives a notice for an anchor that no entry names. `outside` lists elements whose inside gets no anchor, such as `["surplus", "sic"]`, and `"wanted": true` at one of the `texts` counts every entry without that text, such as a missing translation, among the open places. `test/editions/codex/` shows this slot as well. The people need it only where their texts are already divided in this way.
- The documents go into `docs/data/` with a `NOTICE.md` that names source and rights.
- Page images go beside the documents, for instance into `docs/data/bilder/`, and the document names them in its own `facsimile`. A `surface` holds one `graphic` whose `url` is the path of the image relative to the document, and each `pb` names its surface in `facs`, as in `<pb n="2" facs="#s2"/>` with `<surface xml:id="s2"><graphic url="bilder/seite-002.jpg"/></surface>`. A surface can instead name its page break in `start`, and `pb/@facs` can also name a `graphic` or hold the address of the image itself. Without any such tie the surfaces are the pages in their order. Name the files so that the end of each path occurs once in the folder, for instance by the page number with leading zeros, because a person who opens a document from the computer opens the image folder beside it, and the editor finds each image there by the longest ending of its path. A path that leaves the folder of the document with `..` loads from an opened folder, and on a published site only where the folder above is published too, which the editor notes beside the page. An edition with IIIF manifests fills `manifestFor` instead, which comes first where it returns an address. The function receives the `idno` elements of the header by their `type`, as in `` manifestFor: (idnos) => (idnos.objectId ? `https://example.org/iiif/${idnos.objectId}/manifest` : null) ``, so a new document shows its pages as soon as the form has asked for that identifier.
- `docs/edition/` and `docs/data/` each hold a `.gitattributes` with the line `* -text`, as `docs/core/` does, so that Git converts no line ending of a document, of the registry or of a register. The editor writes these files byte for byte, and a conversion would change every line of a file nobody edited.

The marks of the text view are drawn by element, persons in blue, dates in grey, deletions struck through, and a mark without a look of its own with a dotted line. A mark carries `data-el` with its element name and `data-action` with the `id` of its entry in `actions.json`, so an edition can give one kind of mark a look of its own. The rule goes into a stylesheet in `docs/edition/`, such as `docs/edition/look.css` with `.cm-content [data-action="money"] { text-decoration: underline 2px solid darkgreen; }`, and `docs/index.html` links it after the stylesheet of the core with `<link rel="stylesheet" href="edition/look.css">`. Colour alone should not carry the meaning, so the rule changes the line as well.

You recognise a right result when the agent can show you, for each entry of `annotation.md`, the action that belongs to it, and no action without an entry.

## 6. Check with one command

The agent runs one command that checks the edition and reports in plain sentences.

```
node tools/check-edition.mjs PATH/TO/EDITION-REPOSITORY
```

The agent runs it from a clone of teiCrafter. The check compares the copy of the core with its hash list, the fingerprints of its files that show whether one was changed, checks that no core file names an edition, checks the slots of `edition.js`, checks the registry against the schema of the edition, checks the template of a new document against the fields of its form, and compares the entries of `knowledge/annotation.md` with the registry in both directions, by key, attribute, allowed value and register. It also checks that the document index is in step with the documents. Whether the questions on the practice of the edition are answered is for the people to judge, because the check reads only the entries. Each line of the report starts with `ok`, `problem` or `skipped`, and the command ends with exit code 1 when one problem is found. `--annotation FILE` names an annotation document at another place. For a small edition of letters with three actions the report reads

```
ok       core: ../letters/docs/core matches its MANIFEST.sha256 and keeps the boundary of the core
ok       slots: edition.js fills 10 slots, each as edition.schema.json allows
ok       rules: the edition names no project rules
ok       registry: 3 actions, checked against TEI All (P5 4.11.0), a fallback that allows almost everything
ok       template: edition/letter-template.xml fits its 3 fields and is well-formed. The first new document shows whether it is valid
ok       annotation: 3 entries of ../letters/knowledge/annotation.md match the registry
ok       documents: data/index.json is in step with its documents
../letters: the edition passes every check
```

and while `annotation.md` still holds the example entry of the template, its line reads

```
problem  annotation: ../letters/knowledge/annotation.md line 63: the heading `[element]` is no key in backticks, such as `lg[@type="stanza"]`
1 problem in ../letters
```

You recognise a right result when the command reports no problem. If it reports one, the agent corrects the edition folder or the annotation document and runs the command again.

## 7. Try one document

The agent starts the editor on your computer with the edition folder from a clone of teiCrafter

```
node test/serve.mjs --edition PATH/TO/EDITION-REPOSITORY/docs
```

which answers with a line such as `http://127.0.0.1:8000/ serves docs/core with the edition in PATH/TO/EDITION-REPOSITORY/docs`. The server takes the core of the clone and `docs/edition/` and `docs/data/` of the edition, and at the address it prints it shows the edition's own `docs/index.html`, so a stylesheet the edition links from `docs/edition/` takes effect. `--port 8010` chooses another port where 8000 is in use. You open that address in a Chromium-based browser, open one document that you know well and mark a few passages as `annotation.md` describes.

You recognise a right result when the action menu, which opens when you select a passage, offers exactly the elements of `annotation.md` and nothing else, when each mark in the text view, which shows the text without tags, opens a card that names the values of its attributes and offers to change and remove it, and when a mark that misses a required value, or every value of a `requireOne` group, is counted as open work and found with the key F8. If something in `edition.js` is wrong, the page shows no editor but a list of every problem with the slot it concerns and a hint, which ends with the description of the slot from `docs/core/edition.schema.json`, in English also in a German edition.

## 8. Let an agent propose

An agent can suggest the marks of a document, and you decide on each one in the editor. The editor calls no Large Language Model (LLM) and sends nothing to a service for the proposals. The agent reads the saved file outside the editor, and with it the letter goes to the provider of its LLM. It writes a proposal file, whose form [knowledge/data.md](knowledge/data.md#proposal-file) describes. In a letter it can propose the date line, the salutation, the closing, the signature and the postscript, and the names and dates anywhere in the text. The edition needs the slot `review` of step 5 for this.

1. Save the document as TEI in `docs/data/` ([step 10](#10-save-and-review-the-changes)).
2. Write to the agent the following text, with the name of your file in place of LETTER. “Read `knowledge/annotation.md` and `docs/data/LETTER.tei.xml`. Propose the parts of the letter and the persons, places and dates that our rules name. Write them into `proposals/LETTER.json` in the form that the section Proposal file of `knowledge/data.md` in the clone of teiCrafter describes. Copy each passage from the file and give the words before and after it. Give a reason for each proposal and a doubt where you are not sure. Leave a reference out where you have not looked it up. Then run `tools/check-proposals.mjs` and correct the file until each proposal can be accepted.”
3. Open the document in the editor, choose “AI proposals …” in the menu More and select the file. The proposed passages get a dashed outline, and the text stays as it is.
4. Press F8 until the card of a proposal opens. F8 also stops at other open places, such as a name without a reference. The card shows what would be marked, the reason and the doubt. Enter accepts and Delete rejects, and the next proposal opens by itself. For a name or a date, Change opens the dialog of the action, and F8 then leads on.
5. Save the document. “Save review log” in the menu More keeps a list of your decisions.

The agent checks its file from the clone of teiCrafter with this command.

```
node tools/check-proposals.mjs PATH/TO/EDITION-REPOSITORY PATH/TO/LETTER.tei.xml PATH/TO/PROPOSALS.json
```

The command accepts the proposals one after the other in the order of the editor and says for each one whether the document stays valid. It names those that find no passage, stand on a passage marked already or overlap another one.

You recognise a right result when each mark you accepted names in `resp` the agent that proposed it and the review by a person. A mark you changed counts as your own and has no `resp`. A rejected proposal has left no trace in the file.

## 9. Correct

Every observation ends in one of four places. A wrong or missing rule goes into `knowledge/annotation.md` and then into `docs/edition/`. A decision goes into `knowledge/decisions.md`. A step of this guide that misled goes back to teiCrafter as an issue. A need that `docs/edition/` cannot express also goes to teiCrafter as an [issue](https://github.com/DigitalHumanitiesCraft/teiCrafter/issues), with a short TEI example, and becomes a slot or a correction of the core there. The agent never changes `docs/core/` to work around it.

A need may also concern documents that exist already, for instance a `correspDesc` in the header that names sender, recipient, place and date. The agent then extends the template and the files in `docs/data/`, checks them against the schema and describes to you what changed.

You recognise a right result when the check of step 6 passes again and the journal names what was changed and why.

## 10. Save and review the changes

Save the document. In a Chromium-based browser, with the editor served from the computer as in step 7 or over https, a file opened from the computer is written in place, and a document from the list asks once for its file. Choose the file in `docs/data/`, and from then on it is written in place. Other browsers offer it as a download, a path not yet tested outside Chromium. The view of changes shows what differs from the last save. With the documents in Git, `git diff` shows the same.

Compare the saved file with the original. Expect your edits and, if configured, the corresponding edit or approval records in the TEI header. Everything else, including line endings and indentation, should stay byte for byte as it was. If you see another change, keep both versions and ask the agent to prepare a reproducible example without private material for your review.

## Open the editor again

To work on another day, start your coding agent in the same folder and write “Start my teiCrafter editor and give me its address”. The agent runs the command of step 7, and the editor needs no agent from then on. Once the people have decided to publish the edition on GitHub Pages, its address opens the editor directly.

## 11. Take over a newer core

The [changelog](CHANGELOG.md) of teiCrafter names each new version. Write to the agent “Update the teiCrafter core of my edition by step 11 of guide.md, and tell me what I need to decide”. A new version reaches the edition as a new copy of `docs/core/` as a whole. The agent fetches it into the clone of teiCrafter with `git pull`. Where the changelog then begins with the section Unreleased, the clone holds a state between two versions, and the agent checks out the tag of the newest version, as `git checkout v0.4.0`. It replaces the folder with the command below and runs the check of step 6 and a trial of step 7 again. The changelog marks changes of the edition contract, the slots, the form of `actions.json` and `edition.schema.json`, apart from internal changes, so the agent knows what to adapt in `docs/edition/`.

```
node tools/update-core.mjs PATH/TO/EDITION-REPOSITORY
```

The agent runs it in that clone. The tool compares `docs/core/` of the edition with the states the version it claims had in the Git history of that clone, then replaces the folder and checks the result against its hash list. A changed, missing or added core file stops it before it writes anything. Without a Git history it compares the copy with its own hash list and says that this comparison is weaker, because a changed copy can rewrite its own list. `--dry-run` reports what would change and writes nothing. Where the edition already has the newest core, it answers

```
docs/core of ../letters was compared with the <n> recorded states of version <version> in the history of this checkout.
Replaces the core of version <version> by version <version>: 0 added, 0 changed, 0 removed.
Dry run: nothing was written.
```

and a changed file of the core stops it with

```
It differs, so nothing was replaced. Report the change to teiCrafter as an issue, or restore the file:
  changed: README.md
```

You recognise a right result when the edition opens and saves your test document as before and the check passes. If the tool stops because a file of `docs/core/` was changed in the edition repository, that change belongs to teiCrafter as an issue first.
