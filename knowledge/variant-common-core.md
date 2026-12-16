---
title: "Variant: one editor core for editions"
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
created: 2026-12-14
updated: 2026-12-16
language: en
topics: ["[[Requirements Engineering]]", "[[TEI XML]]"]
related: [plan, project, specification, architecture, derivation, testing, journal]
---

# Variant: one editor core for editions

This document describes a change of direction. The maintainer adopted its main point on 2026-12-14: the product is formed from the SZD editor, and the starting state lies under [`core/`](../core/README.md). The [decisions](#decisions) taken with it and the points still [open](#open) stand below. The requirements of the core now stand in the [specification](specification.md), its structure in the [architecture](architecture.md) and the order of work in the [plan](plan.md#milestones-of-version-10). This document keeps the reasons for the change, the goal with its completion criteria and the decisions.

## Why a variant

Three edition projects needed an editor in autumn 2026: Stefan Zweig Digital, the Wenzelsbibel and the Jeanne Hersch writings. None of them took a module of the application under `docs/`. The SZD editor was written as a small standalone application, and the other two editors each started from a copy of it ([derivation](derivation.md#case-register)). The application under `docs/` is several times larger than the SZD editor.

The copies have been changed independently since. A correction made in one does not reach the others, and the same questions have been answered more than once in different ways. A person from outside who finds this repository meets the application that these three projects did not choose. Whether anyone outside the project uses that application cannot be established from the repositories.

On 2026-11-05 the application under `docs/` was confirmed as the product, because an audit had found it free of data loss and correctable. Two things have happened since. The Wenzelsbibel editor left the base one day later and restarted from the SZD editor, and a review of the repository from the position of an outside reader showed that the public documentation describes two products and a derivation model that no project practises.

## Goal and completion

teiCrafter is an editor core with which edition teams correct and annotate machine-produced TEI beside the facsimile, which an edition sets up in one folder, and which people outside the project can take over with a coding agent and without help from the maintainers. This repository holds the knowledge about the software and the finished code of the core, from which the tool of an edition is derived. The editions are tools of their own in repositories of their own, among them szd-teiCrafter and hersch-teiCrafter, and no edition runs in this repository. The starting point is the SZD editor. The corrections of the Hersch editor and the configuration points worked out for the Wenzelsbibel go into it, and the fidelity checks of the present base secure it. It is neither a general XML editor nor a publication system.

The maintainer set this goal and the criteria below on 2026-12-14 and decided that version 1.0 is finished without people from the editions. Each criterion is fixed before its check runs, and a check is carried out by someone who did not build what it examines.

1. Over a corpus of public TEI files, chosen beforehand across genres, sizes, encodings and line endings, opening and saving returns the same bytes and a correction returns exactly its difference. An independent program compares, and the check is shown to fail on faults introduced on purpose.
2. The SZD edition and the Hersch edition are set up on the core in trial copies without a change to a core file. The tools themselves, szd-teiCrafter and hersch-teiCrafter, each in its own repository, take over the core, the SZD tool before the release and the Hersch tool after it with the agreement of its team. The Wenzelsbibel editor stays a separate product.
3. For several editions from outside, drawn with a seed from a public list, a coding agent without prior knowledge sets up the edition in repeated runs without touching the core. Failed runs are counted, and the number of runs and the share that must succeed are fixed before the first run.
4. A coding agent without prior knowledge has a file of its own open by following the README alone. A person from outside repeats this after version 1.0.
5. The required check runs on a clean checkout without private data and without services of third parties, and publication depends on it.
6. A comparison with the tools an edition team would otherwise use names what the editor can do and what it cannot.
7. Every public statement about the editor points to its evidence, and the limits in document size, browsers and work on several files stand beside it with their measured values.

Criteria 6 and 7 are deliverables of the release. They are met by existing and measure nothing.

The examiner of the criteria is an LLM agent in a fresh context. That separates examining from building and does not replace an examiner from outside, because builder and examiner can share a misreading of the specification. Three measures narrow this: a run of the same scripted edits against the SZD editor, expected files written from the description of an operation and not from its code, and a hand sample of fixed size by the maintainer.

For version 1.0 the work of editors is examined by simulated editors who complete fixed tasks on the test edition, by a walk through each task and by a review against usability heuristics. The obstacles found this way are a list of work and no evidence that editors work well with the editor. That judgement comes from the editions afterwards. The [Wenzelsbibel editor](derivation.md#wenzelsbibel-standalone-editor) is finished on its own code and by its own criteria, so its evidence supports the concept and not the core. Passing these checks shows that the editor fits the examined tasks, which is less than perfection.

## What people do with it

Each use is accepted when the named observation can be made on the test edition and on one edition that the maintainers did not build.

1. An editor opens a TEI document, reads it as XML or as text without visible markup, and corrects it beside the facsimile. The saved file then differs from the opened file only in the corrected places and in the record of the editor, where one is configured.
2. A project sets its schema, its annotation actions, its registers and its image source in its edition folder. No file outside that folder changes.
3. Members of a team open files from their Git clone, save in place, see what changed since the last save and recognise a merge conflict in the file. `git diff` after saving shows only the edits, and a file with conflict markers is explained to the editor.
4. Annotations produced outside the editor, by a transcription pipeline, by rules or by an LLM agent, are loaded as a proposal file and accepted or rejected one by one. An undecided proposal never reaches the saved file, and an accepted one records the producing and the reviewing role.
5. Someone clones the repository, opens it with a coding agent and names their edition. The agent reads the instructions and the knowledge base, changes only the edition folder, and the fidelity check passes afterwards without private data.

The fourth use is optional per edition, because the Wenzelsbibel editor has removed proposals. The third does not apply to an edition whose working copies stay outside Git, as in the Hersch case.

## What the three editors share

- The raw XML string is canonical, only UTF-8 opens, and saving preserves every byte outside deliberate edits, including line endings and a byte order mark.
- The XML source and the text view are two presentations of one editor state in CodeMirror.
- Saving is possible in every state, and a working state shows what has been checked.
- Validation runs locally with the pinned TEI All available.
- No model service is called from the browser and no key is entered there.
- All three run today as static files without a build step.

Two of the three editors are copies of the first, so this agreement is partly inherited and is weaker evidence than three independent choices would be.

## Where they differ

These differences are the actual work of forming a common core. Each needs a rule in the core or a setting in the edition folder.

| Point | Observed difference |
| --- | --- |
| Schema set | The SZD and Hersch editors validate against the first schema that loads. The Wenzelsbibel editor also takes the first schema that loads and then runs the editing phase of its project Schematron from a fixed path. No editor runs every entry of a set yet |
| Acceptance | The editors differ in whether existing reference problems block acceptance and in the order of acceptance and validation. The Wenzelsbibel editor counts no open work yet |
| Proposals | The SZD and Hersch editors review proposals. The Wenzelsbibel editor has removed them |
| Authority lookup | The SZD editor queries an authority service from the browser on request. The other two query none |
| Selections across markup | The SZD editor refuses them. The Wenzelsbibel editor needs them, because every word of the codex is markup |
| Several files | The Wenzelsbibel editor works on book files with companion documents. The other two work on one file |
| References | The SZD and Hersch editors check references inside the open document. The Wenzelsbibel editor and the present base check across files, with different rules for blocking |
| Build step | The Wenzelsbibel project has left open whether it introduces one |

A core that covers all of these will be larger than the SZD editor is today.

## The strongest objection

The present application already has what a common core must first acquire: a declarative project manifest, a registry for project code, navigation by the structure a document actually encodes, and a broad set of checks in two browsers. The variant exchanges a large, generic and widely checked application for a small, specific one that still has to be generalised, and the generalisation needs the same kind of configuration machinery.

Two alternatives follow from this objection. The first keeps `docs/` as the product and extracts a smaller core from it. Against it stands that no edition chose `docs/`, that the edition teams want to change their editor without a toolchain, and that its shell is one very large file. The second resumes the paused rebuild under `src/`, which follows the same view model as the three editors and is typed and tested. Against it stands that it has no application shell and needs a build step for TypeScript.

## What is lost

The following capabilities of the present application are not in the SZD editor. Each is either rebuilt in the core, left to an edition, or given up, and the choice is part of the decision.

- Opening any TEI document without configuration and navigating it by its own structure, for example a dictionary, a play or a critical edition.
- Starters for several genres, the metadata view of the whole header, and stand-off spans for discontinuous selections.
- Recovery of unsaved work in the browser and the portable working copy, for users without Git or without in-place saving.
- The checked Firefox path. In-place saving in the three editors rests on a capability of Chromium-based browsers.
- XSD and Schematron in the validation runtime.
- The optional model draft and model proposals called from the browser.
- The import of PAGE XML, which the Wenzelsbibel still needs for books that are not yet in the codex.

The browser scenarios of the present base test its own modules and surface. The infrastructure for continuous integration and the independent Python comparison carry over. The scenarios themselves have to be written again for the core.

## The adaptation contract

An edition is one folder with its configuration, its action registry, its registers and its data. The repository carries four things for someone who adapts it.

- An agent instruction that says where edition specifics belong and which files of the core are not changed.
- The edition folder as the only place of adaptation.
- A check that runs in a short time on a clean checkout without private data and shows that the editor still saves byte-exactly.
- A small test edition with freely licensed data whose provenance is marked. It serves the checks and is not presented on the public page. The worked example for people is the SZD edition in its own repository.

The contract is not reached yet. The Hersch editor had to change several modules outside its configuration, and the Wenzelsbibel editor replaced or removed parts of the copied code that the SZD editor still needs. The contract also needs a rule that the copies lacked: an edition changes only its folder, and a change to the core is made in this repository and reaches the editions as a new core version. Without that rule the copies drift apart again.

## Decisions

The maintainer took these decisions on 2026-12-14.

| Point | Decision | Reason |
| --- | --- | --- |
| Origin of the core | The SZD editor, instead of extracting a core from `docs/` or resuming `src/` | The three editions already follow this architecture, and their teams can change a static application themselves. The cost is the generalisation named above and the capabilities listed as lost |
| Opening a TEI document without an edition folder | Supported, through a default edition that uses TEI All and no registers | Visitors of the public page and workshop participants arrive with their own file |
| Save gate | Saving in every state with a visible working state. Acceptance requires the configured checks to pass | All three editions decided this way after working with real documents. The earlier recommendation to keep the output gate is withdrawn |
| Typing | No automatic closing of tags | The three editors close tags automatically today, which can change a document without a deliberate edit |
| Schema set | Every entry runs, with a setting that marks an entry as fallback | It covers both observed forms |
| Authority lookup from the browser | A setting of the edition, off by default. The required check uses no service of a third party | One edition uses it, two exclude network services, and a check that depends on such a service stops when the service does |
| Creating TEI from plain text | One deterministic starter. No model service is called from the browser | The starter needs no service, and model work is done by agents beside the editor |
| Interface language | English by default, with labels that an edition overrides in its folder | The three editors are German, and the tool is offered to others |
| Browsers | Chromium-based browsers for saving in place, download elsewhere, and a check of the download path in Firefox | It matches what the editions rely on and keeps the second browser examined |
| Later changes of the core | An edition repository holds a copy of the core with its version and a hash list, replaces it as a whole and changes nothing in it | A partner can run it without a toolchain, and the rule prevents renewed drift |
| What this repository is | The knowledge about the software and the finished code of the core, to derive from. szd-teiCrafter and hersch-teiCrafter stay tools of their own in their repositories | An edition team works with its own tool, and this repository serves whoever builds or maintains such a tool |
| Several files and the Wenzelsbibel | Work on several files in one editor state is not part of version 1.0. The Wenzelsbibel editor is a separate product that can take over the [library layer](architecture.md#library-layer) | It differs from the core in its word model and its file model, and the Hersch tool needs only read access to named files beside the document |
| Existing editions | The Wenzelsbibel editor is finished on its present code. A move of any edition to the core is agreed with its team | The Wenzelsbibel project has decided not to maintain a core shared with the SZD editor, and only its team can revise that |

### Breadth of the core

The maintainer stated on 2026-12-16 what the core has to be general enough for. It is the basic equipment for editors of any material that TEI can encode, with historical account books and a language corpus as examples beside letters. Someone takes teiCrafter and a set of texts, builds an editor for them with a coding agent, works with it and returns what was missing to the core.

- The core works on the structures of XML and TEI in general and makes no assumption about a genre. What the SZD edition brought as an assumption is examined as such, among them four fixed kinds of annotation, one authority service and open work recognised by the markers of handwritten text recognition.
- Any TEI document opens as XML, is validated and is saved byte-exactly. A reading view and annotation actions that suit a genre are set up by its edition. The generality of the core therefore lies in what an edition can set, and the core does not promise a finished view for every genre.
- Letters, an account book and a language corpus are the trial genres. They put different demands on the model: tables with amounts and units in an account book, and in a corpus files in which every word is an element, annotations on words and many texts in one file. Selections across markup, which the SZD editor refuses, are therefore a question for the core and no longer a peculiarity of the Wenzelsbibel.
- The SZD edition takes over the core as soon as the edition is separated from it and the checks pass, before the release, so that the same editor is not accepted twice.

### Public page

The maintainer decided on 2026-12-16 what the public address serves.

- The public address of this repository presents teiCrafter as the editor core. Visitors can open a TEI file of their own there through the default edition.
- The page lists editions built on the core and links each to its own published site. An edition is tried there and never inside the page of the core. The first entry is Stefan Zweig Digital with the [SZD editor](https://dhcraft.org/szd-teiCrafter/).
- Further editions of the maintainers can be added to the list. The Wenzelsbibel and the Hersch edition are not listed.

The reason is that a visitor sees what the core is and tries it on a real edition, and that the page agrees with the rule that no edition runs in this repository. It replaces the earlier proposal to serve the core together with an example edition. The present application leaves the address when version 1.0 is published. Publication, tags and repository settings are carried out by the maintainer.

## Open

- The removal of `src/`, `public/` and of the knowledge documents that describe them and the frozen application. Their findings are harvested first, and each deletion needs an explicit yes.

## Order of work

The reproduced defects of the starting state are corrected first. The SZD edition then leaves the core, and the Hersch edition and two editions from outside are derived in trial copies. Every place where a derivation has to change the core goes back into the core as a slot or a correction. The SZD tool takes over the core after the separation, the Hersch tool after the release. Publication with a tagged release closes the change. The [plan](plan.md#milestones-of-version-10) holds the packages.
