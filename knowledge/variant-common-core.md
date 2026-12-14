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
status: draft
created: 2026-12-14
updated: 2026-12-14
language: en
topics: ["[[Requirements Engineering]]", "[[TEI XML]]"]
related: [plan, project, specification, derivation, testing, journal]
---

# Variant: one editor core for editions

This document describes a change of direction. The maintainer adopted its main point on 2026-12-14: the product is formed from the SZD editor, and the starting state lies under [`core/`](../core/README.md). The further [decisions](#decisions-for-the-maintainer) are open. Until the specification of the core replaces this document, it is the working description of the target.

## Why a variant

Three edition projects needed an editor in autumn 2026: Stefan Zweig Digital, the Wenzelsbibel and the Jeanne Hersch writings. None of them took a module of the application under `docs/`. The SZD editor was written as a small standalone application, and the other two editors each started from a copy of it ([derivation](derivation.md#case-register)). The application under `docs/` is several times larger than the SZD editor.

The copies have been changed independently since. A correction made in one does not reach the others, and the same questions have been answered more than once in different ways. A person from outside who finds this repository meets the application that these three projects did not choose. Whether anyone outside the project uses that application cannot be established from the repositories.

On 2026-11-05 the application under `docs/` was confirmed as the product, because an audit had found it free of data loss and correctable. Two things have happened since. The Wenzelsbibel editor left the base one day later and restarted from the SZD editor, and a review of the repository from the position of an outside reader showed that the public documentation describes two products and a derivation model that no project practises.

## Target

teiCrafter becomes one editor core, maintained in this repository, that an edition configures in one folder. The starting point is the SZD editor. The corrections of the Hersch editor and the configuration points worked out for the Wenzelsbibel go into it, and the fidelity checks of the present base secure it. The three existing editors become editions on this core.

## What people do with it

Each use is accepted when the named observation can be made on the example edition and on one edition that the maintainers did not build.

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
| Schema set | The SZD and Hersch editors validate against the first schema that loads. The Wenzelsbibel editor runs every entry, including a Schematron with a phase |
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
- An example edition with freely licensed data whose provenance is marked.

The contract is not reached yet. The Hersch editor had to change several modules outside its configuration, and the Wenzelsbibel editor replaced or removed parts of the copied code that the SZD editor still needs. The contract also needs a rule that the copies lacked: an edition changes only its folder, and a change to the core is made in this repository and reaches the editions as a new core version. Without that rule the copies drift apart again.

## Decisions for the maintainer

| Decision | Recommendation | Reason |
| --- | --- | --- |
| Adopt this variant instead of extracting a core from `docs/` or resuming `src/` | Adopted by the maintainer on 2026-12-14 | The three editions already follow this architecture, and their teams can change a static application themselves. The cost is the generalisation named above and the capabilities listed as lost |
| Whether the tool still opens any TEI document without an edition folder | Yes, with a default edition that uses TEI All and no registers | Visitors of the public page and workshop participants arrive with their own file |
| Save gate | Saving in every state with a visible working state, which reverses the present recommendation to keep the output gate | All three editions decided this way after working with real documents |
| Typing | No automatic closing of tags, as the base specification requires | The three editors close tags automatically today, which can change a document without a deliberate edit |
| Schema set | Every entry runs, with a setting for the fallback | It covers both observed forms |
| Authority lookup from the browser | Allowed as a setting of the edition, off by default | One edition uses it, two exclude network services |
| Creating TEI from plain text | Keep one deterministic starter, drop the model call from the browser | The starter needs no service |
| Browser scope | Chromium-based browsers for in-place saving, download elsewhere, and a check in Firefox for the download path | It matches what the editions rely on and keeps the second browser honest |
| Several files as a concern of the core | Decide after the core carries the single-file case | It determines the file model and should not be guessed |
| How an edition receives later changes of the core | A versioned copy of the core in the edition repository, replaced as a whole, with no local changes to it | A partner can run it without a toolchain, and the rule above prevents renewed drift |
| What the public address serves, and what becomes of the separate SZD repository | The core with the example edition at the public address, the present application under a tag, the SZD repository as the SZD edition on the core | One public tool under one name |
| Removal of `src/`, `public/` and of the knowledge documents that describe them | After their findings are harvested, and only with an explicit yes | Deletion of knowledge is the maintainer's decision |

Moving an existing edition to the core is decided with the team of that edition. The Wenzelsbibel project has decided not to maintain a core shared with the SZD editor, and that decision would have to be revised together with its team.

## Order of work

The core is formed first and proven on a neutral example edition. Its adaptability is then tested by a coding agent without prior knowledge on an edition from outside, and every place where that agent has to change the core goes back into the core. The existing editions move afterwards, the SZD edition first. Publication with a tagged release closes the change.
