---
title: "Decision: one editor core for editions"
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
status: complete
created: 2026-12-14
updated: 2026-12-22
language: en
topics: ["[[Requirements Engineering]]", "[[TEI XML]]"]
related: [project, specification, architecture, derivation, journal]
---

# Decision: one editor core for editions

This document records, as of its date, the decision of 2026-12-14 that the product of this repository is one editor core formed from the SZD editor, with its reasons, the alternatives, the strongest objection and what was given up. The goal, the breadth, the uses and the fixed decisions of the core stand in the [project](project.md), its requirements in the [specification](specification.md) and its adaptation contract in [derivation](derivation.md#setting-up-an-edition). "Present" and "today" mean December 2026 before the change, and "the application" is the one that left the current state with version 0.2.0.

## Why the product changed

Three edition projects needed an editor in autumn 2026: Stefan Zweig Digital, the Wenzelsbibel and the Jeanne Hersch writings. None of them took a module of the application under `docs/`. The SZD editor was written as a small standalone application, and the other two editors each started from a copy of it ([derivation](derivation.md#observed-derivations)). The application under `docs/` is several times larger than the SZD editor.

The copies have been changed independently since. A correction made in one does not reach the others, and the same questions have been answered more than once in different ways. A person from outside who finds this repository meets the application that these three projects did not choose. Whether anyone outside the project uses that application cannot be established from the repositories.

On 2026-11-05 the application under `docs/` was confirmed as the product, because an audit had found it free of data loss and correctable. Two things have happened since. The Wenzelsbibel editor left the base one day later and restarted from the SZD editor, and a review of the repository from the position of an outside reader showed that the public documentation describes two products and a derivation model that no project practises.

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

The following capabilities of the present application are not in the SZD editor. Each is either rebuilt in the core, left to an edition, or given up, and the choice is part of the decision. The core has since regained opening any TEI document through the default edition (TC-EDN-03) and Schematron rules in a stated subset (TC-VAL-02). A download path for other browsers exists, but the check in Firefox is still missing (TC-NFR-02).

- Opening any TEI document without configuration and navigating it by its own structure, for example a dictionary, a play or a critical edition.
- Starters for several genres, the metadata view of the whole header, and stand-off spans for discontinuous selections.
- Recovery of unsaved work in the browser and the portable working copy, for users without Git or without in-place saving.
- The checked Firefox path. In-place saving in the three editors rests on a capability of Chromium-based browsers.
- XSD and Schematron in the validation runtime.
- The optional model draft and model proposals called from the browser.
- The import of PAGE XML, which the Wenzelsbibel still needs for books that are not yet in the codex.

The browser scenarios of the present base test its own modules and surface. The infrastructure for continuous integration and the independent Python comparison carry over. The scenarios themselves have to be written again for the core.

## Alternatives and choice

The operator chose the SZD editor as the origin of the core over both alternatives named above. The three editions already follow its architecture, and their teams can change a static application themselves. The cost is the generalisation that the differences require and the capabilities listed as lost. What version 1.0 leaves out stands in the [specification](specification.md#not-part-of-version-10).
