# teiCrafter

teiCrafter is an open source editor for TEI XML that runs in the browser. It is built for edition teams who correct and annotate texts, with the page images beside them where the edition has any. When you save, only the passages you edited change, and the rest of the file stays the same byte for byte. If your edition records who edited a file or which parts are accepted, the editor updates these records in the header of the file too.

teiCrafter is a research preview. No edition team has worked with it yet ([state](#state)). It is developed by agentic engineering, which means that LLM agents write the code and a person directs the work ([how it is developed](#how-teicrafter-is-developed)).

[Website](https://dhcraft.org/teiCrafter/) | [Demo](https://dhcraft.org/szd-teiCrafter/?doc=data/o_szd.1222.tei.xml) | [Build your editor](guide.md) | [Take part](#take-part) | [Knowledge base](knowledge/INDEX.md)

<a href="https://dhcraft.org/szd-teiCrafter/?doc=data/o_szd.1222.tei.xml"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/site/editor-wide-dark.webp"><img src="docs/site/editor-wide.webp" width="900" alt="The editor with a letter by Stefan Zweig from 1935. A passage is selected, and a menu offers to mark it as person, place, organisation or date."></picture></a>

Example: the editor of Stefan Zweig Digital, with page images and a German interface. An LLM transcribed the letter, and a person accepted the annotations that LLM agents had proposed. The demo opens the letter before annotation. Source and licence are given in the [notice](docs/site/NOTICE.md).

## Build your editor

teiCrafter combines a locked, updatable core (`docs/core/`) with a knowledge skeleton (`template/knowledge/`) and a declarative edition contract (`docs/edition/`). You adapt an edition iteratively with a coding agent through Promptotyping, exploring your sources, distilling editorial rules into `knowledge/`, configuring `docs/edition/` and curating findings back. A coding agent is a Large Language Model (LLM) in an AI harness such as Claude Code or Google Antigravity that reads and writes files and runs commands on your computer, while the finished editor runs completely without the agent.

You do not need to program, though you should know your sources and the basics of TEI. The [guide](guide.md) leads through the steps and gives you the prompt to start with. The agent sends the files it reads to the provider of the LLM, so check first whether you may share them. Using the agent may cost money.

## What the core does and what an edition decides

Every editor built with teiCrafter contains the same core. The core opens a TEI file, shows it as XML and as text without visible markup, offers the annotations of the edition for a selected passage, checks the file against the schema and saves it.

An edition decides

- which TEI elements and attributes the editor offers, and what they mean in its texts
- which schema a file is checked against, TEI All or a schema of its own
- where page images come from when the TEI files do not name them, such as IIIF manifests found by the identifier of a document
- whether annotations refer to registers, such as a list of persons or places
- whether rules of the project, written in Schematron for XSLT 1.0, are checked beside the schema (rules for XSLT 2.0 are refused)
- whether a text and the files it includes with `xi:include` from the same folder, such as its apparatus, open and save as one document
- whether the interface is in English or German

The browser calls no LLM. An edition can load annotations that an LLM agent or a script has proposed from a file, and a person accepts or rejects each one.

## State

Version 0.4.0 was checked by automated tests and by LLM agents. How well it serves editors in practice is not known, because no edition team has worked with it yet. No edition uses the abilities added in version 0.4.0 so far. Check the results before you reuse them in research.

The automated tests run in Chromium, the browser engine of Chrome and Edge. Other browsers, saving through the real file system and very large documents are not tested. The knowledge base lists [what is not tested](knowledge/testing.md#not-checked-today) and [what version 1.0 requires](knowledge/project.md#completion-of-version-10), and the [changelog](CHANGELOG.md) describes each version.

## The Crafter family

teiCrafter belongs to the [Crafter family](https://dhcraft.org/en/fancy-research-tools/#crafter), a set of open templates for research software. Each template shares the reasoning behind earlier project decisions so that another team can see which assumptions fit its own sources.

With [Promptotyping](https://dhcraft.org/Promptotyping/), you work through an example with a coding agent, test the proposed solution on your material and record what you learn in the project knowledge base.

For example, can your team mark a place name before it knows which place the author meant? Try both an unambiguous and an ambiguous name before adopting an encoding rule.

Explore the other templates in the family.

- [slrCrafter](https://github.com/DigitalHumanitiesCraft/slrCrafter) for exploratory screening, systematic literature reviews and evidence synthesis.
- [curationCrafter](https://github.com/DigitalHumanitiesCraft/curationCrafter) for reviewing proposed claims in a knowledge graph against their sources.

## How teiCrafter is developed

teiCrafter is developed by agentic engineering, the practice of directing LLM agents in an AI harness and of checking what they produce. Coding agents write the code, the tests and most of the documentation. A person, called the operator in the knowledge base, decides on direction, acceptance and publication.

The repository is set up for this way of working.

- [AGENTS.md](AGENTS.md) holds the rules and commands that an agent reads before it changes anything.
- The [knowledge base](knowledge/INDEX.md) records requirements, decisions with their reasons, and open points, so that a new agent or a new person can continue the work.
- Automated tests check every push. Among them, a separate program checks that a file saved without an edit is identical to the original, byte for byte.
- A second agent that has not seen the work before reads each change that affects when or where the editor writes to a file.

These checks do not replace a review by people who know the code or the editorial work. No complete review of the code by a person is recorded. Take this into account when you decide what to use teiCrafter for.

## Try it locally

You need [Node.js](https://nodejs.org/), a program that runs JavaScript on your computer, and a clone of this repository, a copy made with Git. A coding agent can set up both. In the folder of the clone, run

```
node test/serve.mjs
```

It answers with a line that begins `http://127.0.0.1:8000/ serves docs/core`. Open that address in Chrome or Edge. The page says that no document is open, and “Choose from the collections” offers the poem “Song” by William Wordsworth from `docs/data/wordsworth-song.tei.xml`. You see the right result when the poem opens and a selected line offers only stanza, verse line and person, because the example edition marks nothing else. Its interface is English. A TEI file of your own opens with “Open TEI file” and is checked against TEI All.

Saving in place needs a Chromium-based browser, such as Chrome or Edge, and the page served over https or from localhost. In other browsers the code opens a file through the file dialog and saves it as a download that does not replace the original. That path is not yet tested in any browser other than Chromium and is to be confirmed.

## Take part

You can help without programming. Reports from people who work with TEI are needed most.

- Open a TEI file of your own in the [general editor](https://dhcraft.org/teiCrafter/editor.html), correct something and save it. Use a copy, or keep the file in Git, so that you can compare it with the original. Report any change you did not make, because this kind of error is treated with priority.
- Build an editor for a small set of your texts with the [guide](guide.md). Tell us where the guide misled you or the agent, and what your edition needed and could not set.
- Describe an encoding the editor does not handle well, with a short TEI example and the result you expect.
- Try the editor in Firefox or Safari, which the automated tests do not cover.
- Point out wording in the interface, the guide or this page that is wrong or hard to understand, in English or German.

Please report what you find as an [issue](https://github.com/DigitalHumanitiesCraft/teiCrafter/issues/new/choose), in English or German. Name your browser, the steps that led to the problem and the version, which stands in [VERSION.json](https://dhcraft.org/teiCrafter/core/VERSION.json) for the public editor and in `docs/core/VERSION.json` for an editor of your own. Issues are public, so attach only material you may publish. Report a security problem by e-mail as described in [SECURITY.md](SECURITY.md).

If you want to change code, open an issue before you write a pull request, so that we can settle whether the change belongs in the core or in an edition. The core takes up what more than one kind of material can need, and what only one edition needs stays in the folder of that edition. Corrections of typing errors and broken links can come directly as a pull request. You may work with a coding agent or without one. If you use one, start it in your clone so that it reads AGENTS.md, say so in the pull request, and check the result yourself before you send it. Please be respectful and keep to the matter.

## For developers

Read [AGENTS.md](AGENTS.md) for the rules and commands, which apply to people and coding agents alike, and the [knowledge base](knowledge/INDEX.md) for the architecture, the settings of an edition and the checks. A correction comes with a test that failed before it. After `npm ci`, `npm run unit` runs the quick tests and `npm run check` all of them, which also needs Chromium for Playwright and Python with lxml.

```
docs/            the runnable editor, static files without a build step, served by GitHub Pages
  index.html     the start page of dhcraft.org/teiCrafter, with its styles and images in site/
  editor.html    starts the editor, loads core/js/boot.js
  core/          the core, copied unchanged into an edition repository
  edition/       the only folder a project adapts
  data/          the documents of the edition
template/        the knowledge skeleton a project copies, with the poem filled in as example
test/            unit tests, browser cases, fidelity binding and the test editions
tools/           document index, hash list of the core, edition check, core update and fidelity comparison
knowledge/       the knowledge base about the core
```

An edition repository takes `docs/core/` unchanged and replaces `docs/edition/` and `docs/data/` ([architecture](knowledge/architecture.md#layout-of-the-core)). The Stefan Zweig Digital edition serves as the larger test edition under `test/editions/szd/`, and its [own editor](https://dhcraft.org/szd-teiCrafter/) runs on a copy of the core.

## Licence

The code is under the [MIT licence](LICENSE). The libraries under `docs/core/vendor/` and the TEI schema under `docs/core/schemas/` keep their own licences. Each folder of documents has a notice with source and rights. The example poem is in the public domain, and its transcription and encoding are under CC BY 4.0 ([notice](docs/data/NOTICE.md)).

## Citation

Please cite the software with the version you used.

> Pollin, C. (2026). *teiCrafter* (Version 0.4.0) [Computer software]. Digital Humanities Craft. https://github.com/DigitalHumanitiesCraft/teiCrafter

The idea and the first prototype, which converted plain text to TEI with an LLM, are described in

> Pollin, C., Steiner, C., & Zach, C. (2023). New Ways of Creating Research Data: Conversion of Unstructured Text to TEI XML Using GPT on the Correspondence of Hugo Schuchardt with a Web Prototype for Prompt Engineering. FORGE 2023, Tübingen. https://doi.org/10.5281/zenodo.8425163

The following survey places that earlier tool in the field of digital scholarly editions. It does not describe the present editor.

> Pollin, C., Fischer, F., Sahle, P., Scholger, M., & Vogeler, G. (2025). When it was 2024 – Generative AI in the Field of Digital Scholarly Editions. *Zeitschrift für digitale Geisteswissenschaften*, 10. https://doi.org/10.17175/2025_008

The metadata for reference managers are in [CITATION.cff](CITATION.cff).
