# Evidence for the conceptual model of the editor core, 2026-12-16

This report holds the evidence for the [conceptual model](../knowledge/architecture.md#conceptual-model) of the editor core. It records the assumptions of the present code, what account books and corpora demand, the datasets profiled, a measurement of the unchanged core with these files, three walk-throughs and the packages derived from them. File and line references point to `core/docs/` as read on 2026-12-16, before package C2.1. Statements about the code and the data are facts read or measured then, and a conclusion that was not tried in the running editor is marked as an inference. An LLM agent drafted the model and recorded this evidence. The decisions taken on its open questions stand in the [journal](../knowledge/journal.md), and its packages in the [plan](../knowledge/plan.md#milestone-2-edition-boundary-found-by-derivation). The account book walk-through anticipates the trial with the Wheaton day books, which runs from the guide alone.

## Assumptions in the code

Each entry names a place in the code where letters, handwritten text recognition (HTR), SZD or the German language are assumed, and sorts it into one of three groups.

### Already configuration

These assumptions sit in `js/source.js`, the SZD edition, and move into `edition/` with package C2.1 as they are.

- Product name and storage key (`source.js` 1–25).
- Document list `data/index.json` and the German group labels of the collections (30–35).
- Splitting a title into shelfmark and rest by the SZ shelfmark pattern (43–46).
- The IIIF manifest from the object identifier `o_szd.\d+` at GAMS (54–58).
- The document date read from the title with the German `o. D.` (67–72).
- The action registry `data/actions.json` and the schema list with TEI All as fallback (79–94).
- The person and organisation registers with German labels, example identifiers, German stop words, the reference forms `SZDPER` and `SZDORG`, the GND prefix and `nameOf`, which strips the HTR markers `~~ [?] {}` (100–153).
- The editor record and the producer and reviewer statements with the German note (159–183).
- `place.ref`, which joins GND and GeoNames (191–199).
- The text view settings, with blocks for letters (`opener`, `closer`, `salute`, `postscript` and others), German mark labels, `persName`, `placeName` and `orgName` as linked marks, and badges for `[?]` and `[...]` (205–219).
- The open-work detectors for `[?]`, `[...]` and remarks, with German labels (229–273).

### Belongs into an edition slot

These assumptions sit in core modules and need a slot, or need to read an existing one.

- German interface text throughout `app.js` (for example the `de-AT` date format in `whyUnchecked`, 154), in `textview.js` (refusals 66–118, the page label `Seite`, the header note), in `index.html` (`lang="de"`, the dialogs and the placeholder `SZDPER.2188 oder 116402873`), and in the messages of `actions.js` (33–57), `gnd.js`, `iiif.js`, `tei.js`, `datedialog.js`, `docs.js` and `state.js` (`workingState`). The decision of 2026-12-14 already gives the core English labels that an edition overrides.
- The acceptance note `Abgenommen im ${source.product}.` and `resp="#producer #reviewer"` (`app.js` 1172–1208, 1376–1395).
- The label `KI-Vorschlag` in the open-work list (`app.js` 1211–1231).
- `check-worker.js` 17 imports `openWorkFor` from `source.js`, which crosses the boundary the architecture draws. The patterns should reach the worker as data.
- The authority service is fixed to lobid-gnd (`gnd.js`), and `identify()` in `app.js` (1304–1315) hardcodes person, organisation and place with GND and GeoNames.
- The mark styles for `persName`, `placeName`, `orgName`, `date`, `del`, `add` and `unclear` are fixed in the theme (`editor.js` 102–111).
- Folding for register search maps German umlauts (`register.js` 5–14).
- Month names and date words in German, English and French (`dates.js`).
- The file picker falls back to the name `dokument.tei.xml` (`files.js`).

### Belongs into the core, generalised

These assumptions are part of what the core does for every edition and are today shaped by letters.

- `actions.js` 24 fixes `DIALOGS` to `none`, `person`, `organisation`, `place` and `date`, and `app.js` (703–729, 1324–1407), `markcard.js` and the review branch on these kinds. The general form is one value editor per attribute kind (model, Attribute rule and value editor).
- `markcard.js` lets a mark be changed only when its action has a dialog other than `none`, and a `none` action wraps without attributes (`menu.js` around 214–237). Neither `w@lemma` nor `measure@quantity` can therefore be edited outside the XML view.
- The `unlinked` rule (`source.js` 281–297, `app.js` 1261–1293) hardcodes `@ref` and the date attributes. The general form is a required attribute in the action registry, so that a mark stays open until it is filled.
- For selections across markup, `textProblem` (`lib/xmlscan.js` 386–404) refuses every tag in a range apart from one empty element named `lb`, and `menu.js` and the proposal anchor (`proposals.js`) use it. The general form is the complete range (model, Passage).
- `shownPart` (`textview.js` 248–325) shows only the first `body` whose parent `text` sits at depth 2, or at depth 3 under `teiCorpus/TEI`. Nested corpora, later members, `TEI` inside `TEI`, `group`, `front` and `back` are not shown.
- `cell` is not in the block list (`source.js` 205–219), and the text view has no role for it, so cells run together on one line.
- An empty element is drawn as a box only when it is a listed mark, otherwise as nothing and protected by refusal (`textview.js` around 559).
- Both children of a `choice` are shown, so a Wheaton entry reads `Dr Debtor` (screenshot of the Wheaton run).
- `w` elements are shown with the whitespace of the source between them and `@join` is ignored, so ELTeC shows `I . PLACE : TIME` and ParlaMint shows a space before every comma (measured text views).
- `quietRanges` (`state.js` 34–43) blanks only the first `<teiHeader`, so the headers of later members are searched for open spots. `acceptanceEdits` and `workChangeEdits` write into the first header.
- `documentFacts` (`tei.js`) and `wellformed.js` read the first `fileDesc` title and the `idno` values by `@type`, where a repeated type overwrites the earlier one.
- `pageAtOffset` (`tei.js`) counts the pattern `<pb[\s/>]` in the raw text, regardless of namespace prefix, comments and `@facs`, across all members. `documentOpened` jumps to the first line that matches `<pb` or `<body` (`app.js` 1567–1569). `referenceProblems` expects `pb/@facs` to point to a local surface, while Wheaton ties surface and page by `surface/@start`.
- `showFacsimile` asks `source.manifestFor` (`app.js` 1588–1596) and accepts IIIF only. A `graphic` with a relative file address is not used.
- `anchor()` counts from the first `body`, and a proposal can only wrap (`proposals.js` 340–471). `readProposals` compares `json.document` with the SZD document identifier.
- No file beside the document has a size limit (specification, known deviations TC-SEC-03 and TC-SEC-04).
- In right-to-left scripts, the arrow keys are mapped logically (`textview.js` 1233), no block receives a direction, and `highlightSpecialChars` replaces every format character `\p{Cf}` by a placeholder (`editor.js` 290). The last point presumably breaks Arabic, Persian and Indic text, which needs the zero-width joiner and non-joiner. The ParlaMint Hebrew sample has neither, so this inference is untested.
- `searchRegister` splits the folded query at `[^a-z0-9-]+` (`register.js` 42–58), which removes every letter outside the Latin alphabet.
- `isIsoDate` (`dates.js`) accepts `YYYY`, `YYYY-MM` and `YYYY-MM-DD` only. TEI also allows `--09-11`, `---11`, times, negative years and `@calendar`.

## What account books and corpora demand

The TEI Guidelines (P5 4.12.0) describe the encodings both genres use. The core pins P5 4.11.0, and the two versions were not compared for these chapters.

- Account books use `table`, `row` and `cell`, where a cell holds phrase-level content and may carry `@role`, and `lb` and `cb` may occur inside a table (chapter Tables, Formulæ, Graphics and Notated Music, section 15.1). Amounts and goods are `measure` with `@quantity` (`teidata.numeric`), `@unit` or `@unitRef` pointing to a `unitDef`, and `@commodity` (attribute class `att.measurement`). Groups share attributes through `measureGrp`. Dates use `@when` and the range attributes, partial dates included (section 3.6.4).
- The DEPCHA account books add a bookkeeping vocabulary through `@ana` (`bk:entry`, `bk:money`, `bk:to`, `bk:debit`, `bk:status`, `bk:amount`), declared by `prefixDef`, and keep units, commodities and persons in the header (`unitDecl`, `taxonomy`, `listPerson`, `listOrg`).
- Corpora use `teiCorpus`, which may nest and whose header applies to every member (chapter Language Corpora). Tokens are `w` and `pc` with `@lemma`, `@pos`, `@msd`, `@norm` and `@join` (attribute class `att.linguistic`, chapter Simple Analytic Mechanisms). A multi-word unit wraps several `w` in one element or points to them with `span` or `link` by `xml:id`. ParlaMint additionally nests `w` inside `w` for contracted forms.

## Datasets

All files below were copied or downloaded into a working folder outside the repository and profiled there with a script of the session that is not committed. None was changed or redistributed.

### Wheaton day books, main case for the account book trial

- Laban Morey Wheaton Day Book, DEPCHA (Digital Edition Publishing Cooperative for Historical Accounts), from a local copy of the DEPCHA collections, published at `https://gams.uni-graz.at/context:depcha.wheaton`.
- The licence stated in `context_dc.xml` is CC BY 4.0, and the DEPCHA imprint states that all content is licensed under CC BY 4.0. The TEI files contain no `availability`. The rights of the scans, which come from the holding college library, are not stated separately, and they could not be verified.
- Four files of 0.71, 0.81, 1.03 and 1.04 MB, UTF-8 with an XML declaration, CRLF line ends, no byte order mark, a final newline.
- About half of the first file and a third of the last are header. The header holds a `unitDecl` with 45 units, a `taxonomy` with 350 categories (the commodities, `#c_ribbon`), a `listPerson` with 718 persons and a `listOrg` with 53 organisations.
- The body is a sequence of `table` elements, one per day, with `row ana="bk:entry"` and cells for the account number (`cell ana="bk:status" corresp="#516"`), the entry text and dollar and cent columns. The entry text holds `name ana="bk:to" ref="#pers_…"`, `choice` with `abbr ana="bk:debit"`, `lb`, and `measure` with `@ana`, `@unit`, `@quantity` and, for goods, `@commodity`. Dates are `date ana="bk:when" when="1840-05-20"` in the table head.
- Page images exist as local JPEG files (`img/scans`, 122 files, 59 MB). Each file has a `facsimile` with one `surface start="#WH_IMG.160"` and a `graphic url="../img/scans/IMG.160.jpg"` per page, and the `pb` carries the matching `xml:id` but no `@facs`.
- Units and commodities are identical in all four headers. The person and organisation lists differ, because files 3 and 4 carry an enriched version (for example `addName` and `sex/@value`), while files 1 and 2 differ only in whitespace.
- The body references resolve mostly. Some `measure` carry the unit `_`, and `cell/@corresp` points to account numbers such as `#516` or to `#Settled`, which exist nowhere in the file.

### Smaller account book for a dry run

- Jane Addams Financial Documents, file `jafd_1896.xml` (23 KB, and `jafd_1895.xml` with 15 KB), DEPCHA, from the same local copy, published as `o:depcha.jafd.1896`.
- The licence stated in `context_dc.xml` is CC BY 4.0, and the DEPCHA imprint covers it.
- The encoding follows Wheaton on a small scale, with `table`, `row ana="bk:entry"`, `cell`, `date ana="bk:when"`, `name ana="bk:from" ref="#person.1"`, `measure ana="bk:money"` and a header with `listPerson`, `taxonomy` and `unitDecl`. It has no `facsimile` and one image beside the collection.
- It suits a dry run by an uninvolved agent, because it exercises the same table, register and measure tasks as Wheaton within minutes. The Orphan Accounts (16 KB, Italian, 1391, one scan, CC BY 4.0) would add a `facsimile` and a non-English text.

### Other account book

- Jahrrechnung der Stadt Basel 1535/36 (`o:depcha.srbas.1535`, 0.63 MB, LF, no XML declaration), CC BY 4.0 by the DEPCHA imprint. It is written in paragraphs with `measure ana="bk:money" quantity="1083" unit="lb"` over Roman numerals, has no tables and no commodities, and references its pages by `pb/@facs` to surfaces that do not exist in the file.

### Corpora

- ParlaMint 5.0, linguistically annotated parliamentary debates of the CLARIN ERIC network. The CLARIN.SI record `http://hdl.handle.net/11356/2005` states CC BY 4.0, and each sample file carries `licence` with CC BY 4.0. The GitHub repository `clarin-eric/ParlaMint` has no licence file. Profiled were the Israeli root file (`teiCorpus` with eleven `xi:include` members, 14 KB), the Israeli session of 2024-04-02 (88 KB, Hebrew, `w` with `@lemma`, `@pos`, `@msd`, `@norm`, `@join`, nested `w`, `name type="PER"` around `w`, dependency `linkGrp`) and an Austrian session of 2015 (41 KB, German, `@msd` without `@pos`). The transcripts have no page images.
- ELTeC, English novel collection, level 2 (`COST-ELTeC/ELTeC-eng`, file `ENG18411_Tupper.xml`, 1.69 MB). The README states that the texts are in the public domain and the markup is CC BY 4.0, and the file carries `licence` with CC BY 4.0. Every word is a `w` with `@lemma` and `@pos`, punctuation is `pc`, `rs` marks named entities, `pb` carries only `@n`, and no page images exist.
- The ParlaMint Hebrew session suits the corpus trial, because it combines a `teiCorpus` root, multi-word names, nested tokens and right-to-left text in one small file, and ELTeC as the size case.

## Today's core with these files

The unchanged core ran in headless Chromium through Playwright on one development machine, with every request answered from the core's own folder through request interception, so no server ran and nothing in the repository was written. The script of the session, modelled on `core/test/size-check.mjs`, is not committed. The timings are single runs.

- Wheaton 1 (0.71 MB) opened in 0.4 s, validated against TEI All in 0.7 s after a first schema preparation of 6.7 s, needed 29 ms for parse and open-spot search after a keystroke, stalled the page for 27 ms on switching to the text view and used 31 MB of heap.
- Wheaton 4 (1.04 MB) opened in 0.5 s, validated in 0.8 s, needed 42 ms after a keystroke, stalled 59 ms on the switch and used 50 MB.
- ELTeC (1.69 MB) opened in 0.8 s and needed 112 ms after a keystroke and 174 ms on the switch. TEI All reported three schema errors, which were not inspected.
- The SZD work used by `size-check.mjs` (0.28 MB) took 14 ms after a keystroke and 56 ms on the switch.
- All Wheaton files are valid against TEI All. The title from the header is shown. The facsimile pane stays empty. The text view shows each row as a block whose cells run together (`397 Thompson Tripp D Debtor / To ten buss. Potatoes1/6 2 50`), where the dollar and cent columns can no longer be told apart. The date in the table head is drawn as a mark.
- The SZD open-work rules found six open spots in Wheaton 1 and none in the corpus files, which shows that they do not apply to this material.
- The Hebrew session is displayed in the right reading order by the browser's bidirectional algorithm, but the blocks are aligned to the left and each comma stands apart from its word.

The size of the Wheaton files lies well within what the core handles today. This suggests that size is not a reason to split the day books further for the trial.

## Walk-throughs

### A person and an uncertain reading in a letter

The person editing selects `Friderike` in a transcribed letter, chooses the action `person` and picks an entry from the SZD person register. They then select `Wien[?]` and choose `unclear`.

- In the model, `persName` is an action with an attribute rule `ref` of kind `reference` against the register `szd-persons`, whose source is a file beside the document and whose reference form is the edition's function. The value editor searches the register and, on request, the GND. The `unclear` action wraps the passage and writes `reason` from a list. Because `ref` is required, a `persName` without it is an open spot, and the HTR marker `[?]` is an open spot by the edition's text pattern until the `unclear` action consumes it.
- Today's code does all of this through the `person` dialog and the `resolves` rule of `unclear`. The model holds, and the change is in where the pieces live.

### An entry with amount, currency and commodity in an account book

The person editing opens Wheaton 3 beside the scan of page 160, reads the entry `To cash for Ribbon A … 1 67`, and needs to mark `Ribbon A` as a commodity measure with `@quantity="1"`, `@unit="pieces"` and `@commodity="#c_ribbon"`, to check that the dollar and cent cells carry `measure ana="bk:money"` with the right quantity, to set the date of the day, and to correct a person reference.

- In the model, the edition declares `measure` as a mark whose kind follows `@ana`. Its attribute rules are `quantity` of kind `number`, `unit` of kind `reference` against the register `units` read from the header's `unitDecl`, `commodity` of kind `reference` against `taxonomy`, and `ana` of kind `list`. `name ana="bk:to"` has `ref` of kind `reference` against `listPerson` in the same header. `row` is a block and `cell` has the role `cell`, so the dollar and cent columns stay apart. The edition's image source takes `surface/@start` and `graphic/@url` and reads the image from the opened folder. An edition check compares totals with their rows and returns findings.
- Today's code fails at five points. There is no action for `measure` with these attributes, and even with one the mark card would not open its attributes. Registers inside the document are not a source. Cells run together. Local images are not shown. The date dialog writes only full dates, which is enough here, but it is tied to `date` as a dialog kind.
- The sum check needs an edition rule. A first attempt that compared each `bk:amount` with the `bk:money` of the rows since the previous amount in the same table matched 48 of 227 cases in the four files (a script of the session, not committed). This suggests that totals in the day book span rows, pages or accounts in ways that the markup does not state, and the trial has to establish the rule with the person who knows the source.
- The register repeated in four files stays a matter of the edition, because the model keeps one document per state. A check that compares the header lists of the four files is possible outside the editor and is not part of the core.

### Lemma, part of speech and a multi-word name in a corpus

The person editing opens the ParlaMint Hebrew session, corrects `@lemma` on `<w lemma="הוא" pos="PRON">אני</w>` to `אני`, and marks `משה פסל` across two `w` elements as a person name.

- In the model, `w` is a mark with the attribute rules `lemma` of kind `text`, `pos` of kind `list` (the Universal Dependencies tags) and `msd` of kind `text`. The mark card edits them in place. The name is a passage because both `w` elements lie inside the range, and the action `name` wraps them with `type="PER"`. The text view joins tokens by `@join` and shows the block right to left. A proposal file can carry attribute corrections from a tagger, anchored by the `xml:id` of the token.
- Today's code fails at four points. The selection is refused because it contains tags. The mark card cannot edit `w`. The text view inserts a space before punctuation and aligns the block left. Proposals cannot set attributes. Two further points need checking in a trial, the effect of `highlightSpecialChars` on scripts that use joiners, and whether the core can show the members of the root `teiCorpus`, which it cannot today because they are included by `xi:include` and the core opens one file.

## Packages

Each package states the change, the package of the plan it was first assigned to, and the test that fails before the change and passes after it. The [plan](../knowledge/plan.md#milestone-2-edition-boundary-found-by-derivation) has since placed them in packages of its own, so the assignments here are those of the draft. The rule stands that a setting enters version 1.0 only when an edition or trial uses it. Version 1.0 now requires that an account book and a corpus can be set up without rebuilding the core.

### Needed before the SZD edition is separated

1. The open-work patterns reach the check worker as data, and no module under `core/` imports from `edition/` (C2.1). A static test that lists the imports of every core module fails today on `check-worker.js` 17 and `app.js` 23.
2. Every interface string comes from the labels slot with English defaults, and the SZD edition supplies German (C2.1 with the labels slot of C2.4). The core opened with the default edition should show no German word, and today `index.html` alone fails that test.
3. The acceptance note and the `resp` values come from the edition (C2.5). Accepting a document under the default edition writes a German note today.
4. The SZD registers, the reference forms `SZDPER` and `SZDORG`, the stop words, `nameOf` and the GND host move into the edition, and the core keeps search with folding by Unicode decomposition (registers and authority service of C2.4). Today the default edition would still reach lobid.org, and a test register entry `Ωμηρος` cannot be found.
5. The text view reads its roles and mark colours from the edition (text roles and mark styles of C2.4). A test edition that styles `measure` cannot colour it today, because the styles are fixed in `editor.js`.
6. A required attribute in the action registry replaces the `unlinked` code (open work of C2.4). After the `unlinked` code is removed, a `persName` without `@ref` must still be an open spot, and a `measure` without `@quantity` must become one under a test registry. The second test fails today.

### Needed before the account book trial

7. The five dialog kinds become the five value editors, and the mark card edits the attributes of every mark (dialog kinds of C2.4). Changing `@quantity` of a `measure` in the mark card of the text view fails today.
8. A register may be read from a header list that the edition selects (registers of C2.4). The reference editor cannot offer `#c_ribbon` from the Wheaton taxonomy today.
9. The text view gives `cell` its role and shows one child of a `choice` (text roles of C2.4). The Wheaton text view shows the cells of a row without separators and both `abbr` and `expan` today.
10. The image source may read a `graphic` from a folder the person editing opened, and pages are counted with the scanner (files beside the document of C2.6, facsimile source of C2.4). Wheaton 3 shows no image on its first page today, and a `pb` inside a comment counts as a page.
11. The date editor accepts every TEI date value (C2.4). `--09-11` and `1840-05-20T10:00` are refused today.
12. `size-check.mjs` accepts a named file in place of the repeated SZD work (C2.8). It cannot report Wheaton 4 or ELTeC today.

### Needed before 1.0 for the corpus, with ParlaMint as its trial

13. A range of complete elements is a passage (C2.4, together with the open decision on the `lb` exception of TC-EDT-03). Wrapping two `w` elements in `name` is refused today.
14. A proposal may set attributes of the element its anchor covers (proposals of C2.4). A proposal that sets `@lemma` on an anchored `w` cannot be expressed today.
15. Blocks take their direction from `xml:lang` or `dir`, arrow keys move visually, `@join` is honoured, and format characters are replaced by placeholders only where the edition asks for it (text roles of C2.4). The Hebrew session aligns left and shows a space before each comma today.
16. The text view shows every `text` of every member and `front` and `back` (text roles of C2.4). A `teiCorpus` with two inline members shows only the first today.

### Best decided by the trials

- A grid presentation for tables, if the cell role proves too weak for checking columns against the scan.
- The sum check, its rule and whether it belongs into the core as a check slot or into the edition as a pure function over the document. The measurement above suggests the rule is specific to each account book.
- Working state and acceptance in a `teiCorpus`, per file or per member.
- Whether the four Wheaton files are worked as four documents with repeated registers, or the trial asks for one register file beside them.
- An interlinear presentation of tokens with lemma and part of speech.

## Sources and reading

- Read in full: the TEI P5 4.12.0 chapters Simple Analytic Mechanisms and Language Corpora, section 15.1 Tables, sections 3.6, 3.6.1, 3.6.3 and 3.6.4 of Elements Available in All TEI Documents, the specification pages of `att.measurement`, `att.linguistic` and `teiCorpus`, the DEPCHA imprint page, the ParlaMint samples README, and the Wheaton `context_dc.xml` and README.
- Read in part: the specification page of `measure` (its examples), the CLARIN.SI record of ParlaMint.ana 5.0 (description and rights), the ELTeC-eng README (licence section).
- Downloaded and not read: the TEI chapter Names, Dates, People and Places and the specification pages of `w`, `pc`, `span` and `join`.
- Of the code, read in full: `source.js`, `actions.js`, `tei.js`, `iiif.js` and the knowledge documents of the core. Read in part with targeted searches: `app.js` (lines 1020–1135 only by search), `textview.js`, `menu.js`, `state.js`, `proposals.js`, `register.js`, `editor.js`.

## Open points

- The rights of the Wheaton scans are not stated in any source read.
- The three TEI All errors in the ELTeC file were not inspected.
- The effect of `highlightSpecialChars` on scripts with joiners and the caret behaviour in right-to-left text were not tried.
- The keystroke timings come from one run each on one machine and stand beside no public statement yet.
- The Deutsches Textarchiv and a right-to-left source with page images, such as Syriaca.org, were not checked.
