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
updated: 2026-12-16
language: en
topics: ["[[TEI XML]]", "[[Requirements Engineering]]"]
related: [specification, architecture, derivation, plan, variant-common-core, journal]
---

# teiCrafter Project

teiCrafter is an editor core with which edition teams correct and annotate TEI beside the facsimile. An edition sets the core up in one folder, and people outside the project can take it over with a coding agent and without help from the maintainers. Its starting state lies under [`core/`](../core/README.md). Why the product changed to this core on 2026-12-14, the alternatives and what was given up stand in the [decision record](variant-common-core.md).

## Purpose and scope

This repository holds the knowledge about the software and the finished code of the core, from which the tool of an edition is derived. The editions are tools of their own in repositories of their own, among them szd-teiCrafter and hersch-teiCrafter, and no edition runs in this repository. The starting point is the SZD editor. The corrections of the Hersch editor and the configuration points worked out for the Wenzelsbibel go into it, and the fidelity checks of the frozen application secure it. It is neither a general XML editor nor a publication system.

## Breadth

The maintainer stated on 2026-12-16 what the core has to be general enough for. It is the basic equipment for editors of any material that TEI can encode, with historical account books and a language corpus as examples beside letters. Someone takes teiCrafter and a set of texts, builds an editor for them with a coding agent, works with it and returns what was missing to the core ([derivation](derivation.md#feedback-into-the-core)).

- The core works on the structures of XML and TEI in general and makes no assumption about a genre. What the SZD edition brought as an assumption is examined as such, among them four fixed kinds of annotation, one authority service and open work recognised by the markers of handwritten text recognition.
- Any TEI document opens as XML, is validated and is saved byte-exactly. A reading view and annotation actions that suit a genre are set up by its edition. The generality of the core therefore lies in what an edition can set, and the core does not promise a finished view for every genre.
- Letters, an account book and a language corpus are the trial genres. They put different demands on the model: tables with amounts and units in an account book, and in a corpus files in which every word is an element, annotations on words and many texts in one file. The [conceptual model](architecture.md#conceptual-model) states what follows for the core, and the [decisions of the session](#decisions-of-the-session) settle what it left open.

## Completion of version 1.0

The maintainer bound version 1.0 on 2026-12-16 to three proofs and to the fidelity of saving. This replaces the seven completion criteria of 2026-12-14, whose remaining parts stand under [after version 1.0](#after-version-10).

1. The Stefan Zweig Digital edition runs on the core, and the maintainer has accepted it there. szd-teiCrafter takes over the core as soon as the edition is separated from it and the checks pass, so that the same editor is not accepted twice.
2. An account book and a language corpus are set up as editions without rebuilding the core for them. A general slot or a correction that a trial shows to be missing is allowed and recorded. A special case for one edition is not.
3. A coding agent that does not know the project sets up an edition alone, following the guide for building one's own editor.
4. The check that saving loses nothing stays mandatory. Over a corpus of public TEI files, chosen beforehand across genres, sizes, encodings and line endings, opening and saving returns the same bytes and a correction returns exactly its difference. An independent program compares, and the check is shown to fail on faults introduced on purpose. It runs on a clean checkout without private data and without services of third parties, and publication depends on it.

Every public statement about the editor points to its evidence, and the limits in document size, browsers and work on several files stand beside it with their measured values. A check is carried out by someone who did not build what it examines, and its criterion is fixed before it runs.

The examiner is an LLM (Large Language Model) agent in a fresh context. That separates examining from building and does not replace an examiner from outside, because builder and examiner can share a misreading of the specification. Three measures narrow this: a run of the same scripted edits against the SZD editor, expected files written from the description of an operation and not from its code, and a hand sample of fixed size by the maintainer.

The maintainer decided on 2026-12-14 that version 1.0 is examined completely before editors of the editions work with it, so that their time goes into judgement. Apart from the maintainer's own trial with the account book, the work of editors is examined for this version by simulated editors who complete fixed tasks on the test edition, by a walk through each task and by a review against usability heuristics. The obstacles found this way are a list of work and no evidence that editors work well with the editor. That judgement comes from the editions afterwards. Passing these checks shows that the editor fits the examined tasks, which is less than perfection.

The [Wenzelsbibel editor](derivation.md#wenzelsbibel-standalone-editor) is finished on its own code and by its own criteria, so its evidence supports the concept and not the core.

### The account book trial

The maintainer runs the account book trial in person as an evaluation phase. As a user with a coding agent and the guide, the maintainer builds an editor for the Laban Morey Wheaton Day Book, whose TEI the maintainer knows from the DEPCHA project (Digital Edition Publishing Cooperative for Historical Accounts). The developers of the core do not build this edition beforehand. The [derivation](derivation.md#trial-editions) describes the material and what is observed. An earlier dry run by an uninvolved agent uses another, smaller public account book, so that the maintainer's trial stays unspoilt.

### After version 1.0

These parts of the goal of 2026-12-14 stay as later work with their reasons.

- The derivation trial is repeated in several runs on editions drawn with a seed from a public list, by a coding agent without prior knowledge that does not touch the core. The number of runs and the share that must succeed are fixed before the first run. Only repeated runs show whether the core is adaptable beyond the editions its developers chose.
- A comparison with the tools an edition team would otherwise use names what the editor can do and what it cannot, so that a team can choose with knowledge of the alternatives.
- The Hersch edition is set up on the core after the account book trial, and hersch-teiCrafter takes over the core with the agreement of its team.
- A person from outside repeats the opening of a file of their own by following the README.

## Users and uses

Edition teams work with the tool of their edition, and someone who builds or maintains such a tool works with this repository. Each use is accepted when the named observation can be made on the test edition and on one edition that the maintainers did not build.

1. An editor opens a TEI document, reads it as XML or as text without visible markup, and corrects it beside the facsimile. The saved file then differs from the opened file only in the corrected places and in the record of the editor, where one is configured.
2. A project sets its schema, its annotation actions, its registers and its image source in its edition folder. No file outside that folder changes.
3. Members of a team open files from their Git clone, save in place, see what changed since the last save and recognise a merge conflict in the file. `git diff` after saving shows only the edits, and a file with conflict markers is explained to the editor.
4. Annotations produced outside the editor, by a transcription pipeline, by rules or by an LLM agent, are loaded as a proposal file and accepted or rejected one by one. An undecided proposal never reaches the saved file, and an accepted one records the producing and the reviewing role.
5. Someone clones the repository, opens it with a coding agent and names their edition. The agent reads the instructions and the knowledge base, changes only the edition folder, and the fidelity check passes afterwards without private data.

The fourth use is optional per edition, because the Wenzelsbibel editor has removed proposals. The third does not apply to an edition whose working copies stay outside Git, as in the Hersch case.

## Public page

The maintainer decided on 2026-12-16 what the public address serves.

- The public address of this repository presents teiCrafter as the editor core. Visitors can open a TEI file of their own there through the default edition.
- The page lists editions built on the core and links each to its own published site. An edition is tried there and never inside the page of the core. The first entry is Stefan Zweig Digital with the [SZD editor](https://dhcraft.org/szd-teiCrafter/).
- Further editions of the maintainers can be added to the list. The Wenzelsbibel and the Hersch edition are not listed.

A visitor sees what the core is and tries it on a real edition, and the page agrees with the rule that no edition runs in this repository. This replaces the earlier proposal to serve the core together with an example edition. The present application under `docs/` leaves the address when version 1.0 is published. Publication, tags and repository settings are carried out by the maintainer.

## Boundaries

- No edition runs in this repository, and an edition changes only its own folder. A change to the core is made here and reaches the editions as a new core version.
- The browser calls no model service and takes no key. Model work is done by agents beside the editor, whose results arrive as proposal files.
- Research data whose licence does not permit redistribution stays out of the repository.
- The frozen application under `docs/` stays published and unchanged until version 1.0 replaces it, and the paused library under `src/` is not developed further ([frozen documents](INDEX.md#frozen-application-and-paused-library)).

## Fixed decisions

The maintainer took these decisions on 2026-12-14 and 2026-12-16. Their reasons beyond the table and the alternatives stand in the [decision record](variant-common-core.md).

| Point | Decision | Reason |
| --- | --- | --- |
| Origin of the core | The SZD editor, instead of extracting a core from `docs/` or resuming `src/` | The three editions already follow this architecture, and their teams can change a static application themselves |
| Opening a TEI document without an edition folder | Supported, through a default edition that uses TEI All and no registers | Visitors of the public page and workshop participants arrive with their own file |
| Save gate | Saving in every state with a visible working state. Acceptance requires the configured checks to pass | All three editions decided this way after working with real documents. The earlier recommendation to keep the output gate is withdrawn |
| Typing | No automatic closing of tags | The three editors closed tags automatically, which can change a document without a deliberate edit |
| Schema set | Every entry runs, with a setting that marks an entry as fallback | It covers both observed forms |
| Authority lookup from the browser | A setting of the edition, off by default. The mandatory check uses no service of a third party | One edition uses it, two exclude network services, and a check that depends on such a service stops when the service does |
| Creating TEI from plain text | One deterministic starter. No model service is called from the browser | The starter needs no service, and model work is done by agents beside the editor |
| Interface language | English by default, with labels that an edition overrides in its folder | The three editors are German, and the tool is offered to others |
| Browsers | Chromium-based browsers for saving in place, download elsewhere, and a check of the download path in Firefox | It matches what the editions rely on and keeps the second browser examined |
| Later changes of the core | An edition repository holds a copy of the core with its version and a hash list, replaces it as a whole and changes nothing in it | A partner can run it without a toolchain, and the rule prevents renewed drift |
| What this repository is | The knowledge about the software and the finished code of the core, to derive from | An edition team works with its own tool, and this repository serves whoever builds or maintains such a tool |
| Several files and the Wenzelsbibel | Work on several files in one editor state is not part of version 1.0. The Wenzelsbibel editor is a separate product that can take over the [library layer](architecture.md#library-layer) | It differs from the core in its word model and its file model, and the Hersch tool needs only read access to named files beside the document |
| Existing editions | The Wenzelsbibel editor is finished on its present code. A move of any edition to the core is agreed with its team | The Wenzelsbibel project has decided not to maintain a core shared with the SZD editor, and only its team can revise that |
| Version 1.0 without people from the editions | Examined completely before editors work with it | Their time goes into judgement |
| Breadth of the core (2026-12-16) | Any material that TEI can encode, see [Breadth](#breadth) | The core was too close to the SZD edition |
| Takeover by szd-teiCrafter (2026-12-16) | After the separation (step A of the [plan](plan.md#next-steps)), before the trials and the release | The same editor is not accepted twice |
| Public page (2026-12-16) | See [Public page](#public-page) | A real edition shows more than a constructed one |
| Proofs of version 1.0 (2026-12-16, evening) | See [Completion of version 1.0](#completion-of-version-10) | The proofs show the breadth on real material, and repeated drawn runs and the tool comparison can follow the release |
| Mobile phones (2026-12-16) | A reading version on small touch screens ([design](design.md#operator-feedback)) | The interface is too dense for editing on a phone |

## Decisions of the session

The session took these decisions on 2026-12-16 as reversible technical decisions within the breadth the maintainer set, on the evidence of the [conceptual model](architecture.md#conceptual-model) and its [report](../reports/core-model-inventory-2026-12-16.md). A trial or the maintainer can revise each.

| Point | Decision | Reason |
| --- | --- | --- |
| Selections across markup | An action may wrap any range in which every element is complete. An edition may restrict this, and the SZD edition keeps its rule (TC-EDT-03) | A name in a corpus spans several `w` elements, and wrapping complete elements keeps the document well-formed and its text unchanged |
| Table cells | A text role of their own with a visible separator. A grid waits for the account book trial (TC-EDT-05) | The cells of a row run together today, and only the trial shows whether checking columns against the page needs more |
| Registers in the document | `listPerson`, `listOrg`, `taxonomy` and `unitDecl` in the document's header count as registers beside register files and authority services (TC-REG-02) | Account books keep their persons, commodities and units there |
| Local page images | Shown from a folder the person editing opens, beside IIIF (TC-FAC-02) | An account book without IIIF cannot be compared with its pages otherwise, and the person decides which folder the page may read |
| `teiCorpus` | One document with one working state in the corpus header, until a trial needs more (TC-EDT-10) | One state per member would need several states in one editor, which version 1.0 leaves out |
| Runnable tree | Inside `docs/` of an edition repository as `core/`, `edition/` and `index.html`. This repository keeps the core under `core/` until the frozen application leaves `docs/` ([layout](architecture.md#layout-of-the-core)) | GitHub Pages serves a branch from its root or from `docs/`, and a tree at the root would publish `knowledge/` |
| Schema languages | Version 1.0 validates with RELAX NG, and XSD and Schematron come when an edition or a trial uses them. Every entry of a schema set runs (TC-VAL-02) | Nothing enters version 1.0 without a use |
| Enter | The indentation that Enter adds is a named exception of TC-FID-04, which closes milestone 1 | The person pressed the key, sees the result and can undo it |
| Second arm of the derivation trial | Dropped. The dry run and the maintainer's trial derive from the core alone | They answer whether someone can build an editor with the core, and a comparison with other ways belongs to the work [after version 1.0](#after-version-10) |
| Proposal format | `teicrafter-proposals/0.2` is the declared format of the core, extended by setting attributes on an existing element ([data](data.md#proposal-file)) | The SZD editor already reads it, and a tagger has to propose corrections of existing tokens |
| Design principles | The principles of the frozen application do not bind the core as a document. Those that hold for it stand in [design](design.md#design-attitude) | They describe another interface with other tokens |
