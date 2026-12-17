---
title: teiCrafter Project
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Project
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/project
status: active
created: 2026-12-16
updated: 2026-12-17
language: en
topics: ["[[TEI XML]]", "[[Requirements Engineering]]"]
related: [specification, architecture, derivation, plan, variant-common-core, journal]
---

# teiCrafter Project

teiCrafter is to become an editor core with which edition teams correct and annotate TEI beside the facsimile. An edition is to set the core up in one folder, and people outside the project are to take it over with a coding agent and without help from the developers of the core. The core lies under [`docs/core/`](architecture.md#layout-of-the-core). It was formed from the editor of the Stefan Zweig Digital edition, whose edition is a test edition of this repository until the [takeover](plan.md#takeover-by-szd-teicrafter) by szd-teiCrafter is complete. Why the product changed to this core on 2026-12-14, the alternatives and what was given up stand in the [decision record](variant-common-core.md).

## Purpose and scope

The operator stated on 2026-12-16: „Der Kern soll in der Lage sein, für ein bestimmtes Projekt die TEI-Guidelines so zu nutzen, dass dort das verwendet wird, was man braucht. Für meinen Sprachkorpus oder für mein Gedicht brauche ich keine Maßeinheiten.“

From this follows the rule that the core can work with any element and attribute of TEI and knows no genre. A project chooses from the TEI Guidelines what its texts need, and what it does not choose appears nowhere in its editor, neither as a field, an action nor a label.

This repository holds the knowledge about the core and its code, from which the tool of an edition is derived, and its version 1.0 is to be the finished code to derive from. Editions are tools in repositories of their own. This repository holds only an example edition under `docs/edition/` and the editions its tests use under `test/editions/`. szd-teiCrafter and wenzelsbibel-teiCrafter take over the core before version 1.0, and the Hersch edition follows after version 1.0 by agreement with its team. The starting point is the SZD editor, the corrections of the Hersch editor and the configuration points worked out for the Wenzelsbibel go into it, and the fidelity checks of the frozen application secure it. It is neither a general XML editor nor a publication system.

## Breadth

The operator stated on 2026-12-16 what the core has to be general enough for. It is the basic equipment for editors of any material that TEI can encode. Someone takes teiCrafter and a set of texts, builds an editor for them with a coding agent, works with it and returns what was missing to the core ([derivation](derivation.md#feedback-into-the-core)).

- The core works on the structures of XML and TEI in general. What the SZD edition brought as an assumption is examined as such, among them four fixed kinds of annotation, one authority service and open work recognised by the markers of handwritten text recognition.
- Any TEI document opens as XML, is validated and is saved byte-exactly. A reading view and annotation actions are set up by the edition from the elements and attributes it chooses. The generality of the core lies in what an edition can set, and the core does not promise a finished view for every kind of text.
- The trial editions test this breadth on material whose demands differ from those of letters, an account book and a language corpus ([derivation](derivation.md#trial-editions)), and a small test edition for a poem tests that what a project does not choose stays out of its editor ([specification](specification.md#edition-contract)).

## Completion of version 1.0

The operator stated on 2026-12-16 that version 1.0 is the finished, fully tested and stable version with which someone else can work with certainty. Versions below 1.0 are working states. Since 2026-12-17 a planned change is assigned to the version it is meant for ([rules](../AGENTS.md#versions-issues-and-commits)). They are numbered as they are finished by Semantic Versioning with one of the words built, reviewed or validated.

The operator bound version 1.0 on 2026-12-16 to three proofs and to the fidelity of saving. The criteria that make each proof fail were set by the session on the same day as reversible decisions. This replaces the seven completion criteria of 2026-12-14, whose remaining parts stand under [after version 1.0](#after-version-10).

1. The Stefan Zweig Digital edition runs on the core, and the operator has accepted it there. szd-teiCrafter takes over the core as soon as the edition is separated from it and the checks pass, so that the same editor is not accepted twice. The acceptance holds for the version accepted. Each later core version in szd-teiCrafter passes the scripted edits of the check `predecessor` (the fixed edits run against the SZD editor at commit `2db102b`), an uninvolved agent repeats the three acceptance tasks, and the operator sees only what visibly changed. The SZD edition runs on the released version before version 1.0 is published.
2. Trial editions on material other than letters, an account book and a language corpus, are set up without rebuilding the core for them. A trial edition works with its own folder only, on an unchanged copy of one core version. Where a trial first shows a gap, the general slot or correction enters the core, every other edition passes its checks without a change of its folder, and the trial edition is then set up again on that version. The proof fails when a core file names the edition, its material or a rule only it needs, or when the second set-up still needs a change of the core.
3. A coding agent that does not know the project sets up an edition alone. It receives the guide for building one's own editor, the core and the texts and no further hint. The annotations to make and their expected files are written beforehand by a context that does not set up the edition. After a failed run, a corrected guide is tried by a fresh agent.
4. The check that saving loses nothing stays mandatory. Over a corpus of public TEI files, chosen beforehand across genres, sizes, encodings and line endings, opening and saving returns the same bytes and a correction returns exactly its difference. An independent program compares, and the check is shown to fail on faults introduced on purpose. It runs on a clean checkout without private data and without services of third parties, and publication depends on it.

Every public statement about the editor points to its evidence, and the limits in document size, browsers and work on several files stand beside it with their measured values. A check is carried out by someone who did not build what it examines, and its criterion is fixed before it runs.

The examiner is an LLM (Large Language Model) agent in a fresh context. That separates examining from building and does not replace an examiner from outside, because builder and examiner can share a misreading of the specification. Three measures narrow this: a run of the same scripted edits against the SZD editor, expected files written from the description of an operation and not from its code, and a hand sample of fixed size by the operator.

The operator decided on 2026-12-14 that version 1.0 is examined completely before editors of the editions work with it, so that their time goes into judgement. Apart from the operator's own trial, the work of editors is examined for this version by simulated editors who complete fixed tasks on the test edition, by a walk through each task and by a review against usability heuristics. The obstacles found this way are a list of work and no evidence that editors work well with the editor. That judgement comes from the editions afterwards. Passing these checks shows that the editor fits the examined tasks, which is less than perfection.

The core carries the abilities the Wenzelsbibel needs since 2026-12-17, and the edition moves onto it once the byte comparison that [derivation](derivation.md#wenzelsbibel) describes passes. Until then the evidence of that editor supports the concept and not the core.

### Work of editors

No editor is available to try the editor in their own work (operator, 2026-12-17). How well editors work with it is therefore not shown, and every public statement about the editor says so. The operator has built an edition from the guide in person, which shows that a person with a coding agent reaches a working editor, and not that editing with it goes well.

### After version 1.0

These parts of the goal of 2026-12-14 stay as later work with their reasons.

- The derivation trial is repeated in several runs on editions drawn with a seed from a public list, by a coding agent without prior knowledge that does not touch the core. The number of runs and the share that must succeed are fixed before the first run. Only repeated runs show whether the core is adaptable beyond the editions its developers chose.
- A comparison with the tools an edition team would otherwise use names what the editor can do and what it cannot, so that a team can choose with knowledge of the alternatives. LEAF-Writer is a named candidate, because it edits TEI in the browser as well.
- The Hersch edition is set up on the core, and hersch-teiCrafter takes over the core with the agreement of its team.
- A person from outside repeats the opening of a file of their own by following the README.

## Users and uses

Edition teams work with the tool of their edition, and someone who builds or maintains such a tool works with this repository. Each use is accepted when the named observation can be made on the test edition and on one edition that the developers of the core did not set up, for which the edition the operator built from the guide counts.

1. An editor opens a TEI document, reads it as XML or as text without visible markup, and corrects it beside the facsimile. The saved file then differs from the opened file only in the corrected places and in the record of the editor, where one is configured.
2. A project chooses the TEI elements and attributes its texts need and sets its schema, its annotation actions, its registers and its image source in its edition folder. No file outside that folder changes.
3. Members of a team open files from their Git clone, save in place, see what changed since the last save and recognise a merge conflict in the file. `git diff` after saving shows only the edits, and a file with conflict markers is explained to the editor.
4. Annotations produced outside the editor, by a transcription pipeline, by rules or by an LLM agent, are loaded as a proposal file and accepted or rejected one by one. An undecided proposal never reaches the saved file, and an accepted one records the producing and the reviewing role.
5. Someone clones the repository, opens it with a coding agent and names their edition. The agent reads the instructions and the knowledge base, changes only the edition folder, and the fidelity check passes afterwards without private data.

The fourth use is optional per edition, because the Wenzelsbibel editor has removed proposals. The third does not apply to an edition whose working copies stay outside Git, as in the Hersch case.

## Public page

The operator decided on 2026-12-16 what the public address serves.

- The public address of this repository presents teiCrafter as the editor core. Visitors can open a TEI file of their own there through the default edition.
- The page leads to a demo, the [SZD editor](https://dhcraft.org/szd-teiCrafter/) of Stefan Zweig Digital on its own site, because it shows an adapted editor with real material. An edition is tried on its own site and never inside the page of the core. The Wenzelsbibel and the Hersch edition are not named.

A visitor sees what the core is and tries it on a real edition, which is developed in its own repository. This replaces the earlier proposal to serve the core together with an example edition. On a later push that the operator gives, the editor with the poem edition of version 0.2.0 replaces the frozen application at the address. Publication, tags and repository settings are carried out by the operator.

The operator asked on the same day that the address keep the look of its previous start page in an adapted version. `docs/index.html` is therefore a start page that says what teiCrafter is, links the demo and the repository directly, shows the demo in a picture and offers a prompt to copy. A person pastes the prompt into an AI harness, and the agent analyses the repository, asks about the material, the annotation and its TEI encoding, and builds the editor by the [guide](../guide.md), which holds the same prompt. The general editor at `docs/editor.html` is named in the README and has no link on the page. Start page and editor share one header and footer. The earlier sections on saving, configuration and validation are left to the README, and a drafting function that no longer exists is gone. The picture shows the SZD editor and is renewed when the interface changes.

## Boundaries

- No project develops its edition in this repository, and an edition changes only its own folder. A change to the core is made here and reaches the editions as a new core version.
- The browser calls no model service and takes no key. Model work is done by agents beside the editor, whose results arrive as proposal files.
- Research data whose licence does not permit redistribution stays out of the repository.
- The frozen application and the paused library leave the current state with version 0.2.0 and stay in Git history ([frozen documents](INDEX.md#frozen-application-and-paused-library)).

## Fixed decisions

The operator took these decisions on 2026-12-14 and 2026-12-16. Their reasons beyond the table and the alternatives stand in the [decision record](variant-common-core.md).

| Point | Decision | Reason |
| --- | --- | --- |
| Origin of the core | The SZD editor, instead of extracting a core from `docs/` or resuming `src/` | The three editions already follow this architecture, and their teams can change a static application themselves |
| Opening a TEI document without an edition folder | Supported, through a default edition that uses TEI All and no registers | Visitors of the public page and workshop participants arrive with their own file |
| Save gate | Saving in every state with a visible working state. Acceptance requires the configured checks to pass | All three editions decided this way after working with real documents. The earlier recommendation to keep the output gate is withdrawn |
| Typing | The editor closes no tag on its own, except that the XML view completes the end tag of a typed start tag or `</` where no text follows on the line, as an undo step of its own that an edition can switch off (operator, 2026-12-16, TC-FID-04) | The three editors closed tags automatically, which can change a document without a deliberate edit. The operator asked for the end tag after using the core ([design](design.md#operator-feedback)) |
| Schema set | Every entry runs, with a setting that marks an entry as fallback | It covers both observed forms |
| Authority lookup from the browser | A setting of the edition, off by default. The mandatory check uses no service of a third party | One edition uses it, two exclude network services, and a check that depends on such a service stops when the service does |
| Creating TEI from plain text | One deterministic starter. No model service is called from the browser | The starter needs no service, and model work is done by agents beside the editor |
| Interface language (2026-12-16) | The core ships its texts in English and German, English by default. The edition names a language and may override single texts | The three editors are German, and the tool is offered to others |
| Browsers | Chromium-based browsers for saving in place, download elsewhere, and a check of the download path in Firefox | It matches what the editions rely on and keeps the second browser examined |
| Later changes of the core | An edition repository holds a copy of the core with its version and a hash list, replaces it as a whole and changes nothing in it | A partner can run it without a toolchain, and the rule prevents renewed drift |
| What this repository is | The knowledge about the software and the finished code of the core, to derive from | An edition team works with its own tool, and this repository serves whoever builds or maintains such a tool |
| Several files and the Wenzelsbibel | The core gains companion documents in one editor state, a word model and a working state per division, so that the Wenzelsbibel becomes an edition of the core (operator, 2026-12-17) | One core instead of a second editor that copies modules, and the ParlaMint trial needs the word model as well |
| Existing editions | The Wenzelsbibel editor moves to the core when the core carries its abilities and the byte comparison of [derivation](derivation.md#wenzelsbibel) passes. A move of any other edition to the core is agreed with its team | The Wenzelsbibel project decided not to share an editor with the SZD edition, and the core names no edition. Its team keeps the data model and the acceptance |
| Version 1.0 without people from the editions | Examined completely before editors work with it | Their time goes into judgement |
| Breadth of the core (2026-12-16) | Any material that TEI can encode, see [Breadth](#breadth) | The core was too close to the SZD edition |
| Takeover by szd-teiCrafter (2026-12-16) | After version 0.2.0 ([plan](plan.md#takeover-by-szd-teicrafter)), before the trials and the release | The same editor is not accepted twice |
| Public page (2026-12-16) | See [Public page](#public-page) | A real edition shows more than a constructed one |
| Proofs of version 1.0 (2026-12-16, evening) | See [Completion of version 1.0](#completion-of-version-10) | The proofs show the breadth on real material, and repeated drawn runs and the tool comparison can follow the release |
| Version 0.2.0 (2026-12-16) | The first finished and tested working state from which a person with a coding agent builds the editor of a project, in the layout and the order of work of the [plan](plan.md#version-020). The frozen application, the paused library and their tests leave the current state | The repository is to be clean and something others can build from before the trials |
| Fields from the schema (2026-12-16) | The registry names elements and attributes, and the core takes value kind, number of values, allowed values and description from the RELAX NG of the edition ([architecture](architecture.md#attribute-rule-and-value-editor)) | A project writes only its choice and its deviations, and a wrong kind is refused |
| Mobile phones (2026-12-16) | A reading version on small touch screens ([design](design.md#operator-feedback)) | The interface is too dense for editing on a phone |

## Decisions of the session

The session took these decisions on 2026-12-16 as reversible technical decisions within the breadth the operator set, on the evidence of the [conceptual model](architecture.md#conceptual-model) and its [report](../reports/core-model-inventory-2026-12-16.md). A trial or the operator can revise each.

| Point | Decision | Reason |
| --- | --- | --- |
| Selections across markup | An action may wrap any range in which every element is complete. An edition may restrict this, and the SZD edition keeps its rule (TC-EDT-03) | A name may span several complete elements, as words do in the corpus trial, and wrapping complete elements keeps the document well-formed and its text unchanged |
| Table cells | A text role of their own with a visible separator, and typing across a separator is refused. A grid waits for a trial that needs it (TC-EDT-05) | The cells of a row run together today, and only a trial shows whether checking columns against the page needs more |
| Registers | Any list of elements with `xml:id` that the edition names, in the document or beside it, is a register beside register files and authority services (TC-REG-02) | A project keeps its persons, places or categories where its texts need them, and the core cannot know which lists these are |
| Local page images | The person opens a folder, and the path of a `graphic` is resolved by the longest ending of that path that exists in the folder. Nothing outside it is read, and an ambiguous or missing image is stated (TC-FAC-02) | Material without IIIF cannot be compared with its pages otherwise, the person decides which folder the page may read, and a path written for another place still finds its file |
| Several texts in one file | Version 1.0 shows one `text` with its `front` and `back`. When a trial needs more, a `teiCorpus` file becomes one document with one working state in the corpus header (TC-EDT-10) | No file of the SZD edition or of the trials holds more than one `text`, and nothing enters version 1.0 without a use |
| Runnable tree | Inside `docs/` as `editor.html`, `core/`, `edition/` and `data/` ([layout](architecture.md#layout-of-the-core)) | GitHub Pages serves a branch from its root or from `docs/`, and a tree at the root would publish `knowledge/` |
| Schema languages | Version 1.0 validates with RELAX NG, and XSD and Schematron come when an edition or a trial uses them. Every entry of a schema set runs (TC-VAL-02) | Nothing enters version 1.0 without a use |
| Enter | The indentation that Enter adds is a named exception of TC-FID-04, which closes milestone 1 | The person pressed the key, sees the result and can undo it |
| Second arm of the derivation trial | Dropped. The second arm derived each trial edition a second time by copying and rebuilding the SZD editor, for comparison. The dry run and the operator's trial derive from the core alone | They answer whether someone can build an editor with the core, and a comparison with other ways belongs to the work [after version 1.0](#after-version-10) |
| Proposal format | `teicrafter-proposals/0.2` is the declared format of the core, extended by setting attributes on an existing element ([data](data.md#proposal-file)) | The SZD editor already reads it, and a tagger has to propose corrections of existing tokens |
| Design principles | The principles of the frozen application do not bind the core as a document. Those that hold for it stand in [design](design.md#design-attitude) | They describe another interface with other tokens |
| Data layout of an edition | The edition module names the paths of its documents. `edition/` holds `edition.js`, the action registry, the registers and the labels, and `data/` the documents, which in the SZD test edition keep their bytes and relative addresses ([data](data.md#edition-folder)) | Links and the document index stay valid, and the core assumes no folder for documents |
| Kinds of mark | A registry entry describes a kind of mark by element name and, where needed, fixed attribute values. It serves the marks it creates and the marks found in a file, and the most specific matching entry applies. A caret inside nested marks opens the innermost, with a way to the enclosing one. A required attribute may be a group of which one suffices, as `when`, `from`, `to`, `notBefore` and `notAfter` for a date (TC-EDT-07, TC-VAL-06) | A mark found in a file opens the same card as one just made, and one rule serves elements that differ only in an attribute |
| References to nothing | A reference that points to nothing in the document is an error by default, as today. An edition names attributes whose values are not references within the document | A dangling pointer is usually a fault, and some attributes hold values of another kind |
| Hidden children and cells | The hidden child of a `choice` is protected like any hidden markup, and typing across a cell separator is refused (TC-EDT-05) | No edit removes markup the person cannot see |
| Scope of dates | Version 1.0 writes the dates `YYYY`, `YYYY-MM` and `YYYY-MM-DD`, and other TEI date values follow when an edition or a trial uses them (TC-EDT-08) | No file of the SZD edition or of the trials holds another form |
| Completing a date | Completing an incomplete date from the date of the document stays in the core as a function that an edition switches on, and the SZD edition switches it on | The SZD edition uses it, and another edition leaves it off |
| Proposals that set attributes | Anchored by `xml:id` where the element has one, else by the text anchor together with the element name, and withdrawn when the tag of the element changes ([data](data.md#proposal-file)) | An identifier names the element exactly, and a changed tag means the proposal no longer fits |
| Criteria of the proofs | The criteria under [completion of version 1.0](#completion-of-version-10) that make the proofs fail, and the acceptance of the uses on an edition not set up by the developers of the core ([users and uses](#users-and-uses)) | A proof that cannot fail shows nothing |
