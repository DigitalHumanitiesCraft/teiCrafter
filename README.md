# teiCrafter

teiCrafter is an open source editor for TEI XML that runs in the browser. You use it to correct and annotate texts. When you save, only the passages you edited change in the file, and the rest of your encoding stays as it was, byte for byte.

[Website](https://dhcraft.org/teiCrafter/) | [Demo](https://dhcraft.org/szd-teiCrafter/?doc=data/o_szd.1222.tei.xml) | [Build your editor](guide.md) | [Knowledge base](knowledge/INDEX.md)

<a href="https://dhcraft.org/szd-teiCrafter/?doc=data/o_szd.1222.tei.xml"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/site/editor-wide-dark.webp"><img src="docs/site/editor-wide.webp" width="900" alt="The editor with a letter by Stefan Zweig from 1935. A passage is selected, and a menu offers to mark it as person, place, organisation or date."></picture></a>

Example: the editor of Stefan Zweig Digital, with page images and a German interface. Source and licence of the picture stand in [its notice](docs/site/NOTICE.md).

## Build your editor

Each edition sets up its own version of the editor. A coding agent does this with you, a Large Language Model (LLM) running in an AI harness such as Claude Code or Google Antigravity, a program that lets the model read and write files and run commands on your computer. You do not need to program, but you should know your sources and the basics of TEI. The finished editor works without the agent.

The [guide](guide.md) leads from your sources to a running editor and holds the prompt with which you start. The files the agent reads are sent to the provider of the LLM, so check first whether you may share them.

## What is fixed and what an edition decides

Every editor built with teiCrafter contains the same core. The core opens a TEI file, shows it as XML and as text, offers the marks of the edition for a selected passage, checks the file against the schema and saves it.

An edition decides

- which TEI elements and attributes the editor offers, and what they mean in its texts
- which schema a file is checked against, TEI All or a schema of its own
- whether page images appear beside the text, which requires that the TEI files name them
- whether marks refer to registers, such as a list of persons or places
- whether the interface is in English or German

## State of version 0.3.0

Version 0.3.0 is a research preview, developed with LLM agents. No edition team has worked with it yet, so it is not known how well it serves editors in practice. Check results before any scholarly reuse, and report problems in the [issues](https://github.com/DigitalHumanitiesCraft/teiCrafter/issues).

The automated tests cover the core and the editor in Chromium, the browser engine of Chrome and Edge. Other browsers, saving through the real file system and very large documents are not tested. What is tested and what is not stands in [testing](knowledge/testing.md#not-checked-today), what was checked for this version in the [changelog](CHANGELOG.md), and what version 1.0 requires in the [project](knowledge/project.md#completion-of-version-10).

## Try it locally

You need [Node.js](https://nodejs.org/), a program that runs JavaScript on your computer, and a clone of this repository, a copy made with Git. A coding agent can set up both. In the folder of the clone, run

```
node test/serve.mjs
```

It answers with a line that begins `http://127.0.0.1:8000/ serves docs/core`. Open that address in Chrome or Edge. The page says that no document is open, and “Choose from the collections” offers the poem “Song” by William Wordsworth from `docs/data/wordsworth-song.tei.xml`. You see the right result when the poem opens and a selected line offers only stanza, verse line and person, because the example edition marks nothing else. Its interface is English. A TEI file of your own opens with “Open TEI file” and is checked against TEI All.

Saving in place needs a Chromium-based browser, such as Chrome or Edge, and the page served over https or from localhost. In other browsers the code opens a file through the file dialog and saves it as a download that does not replace the original. That path is not yet tested in any browser other than Chromium and is to be confirmed.

## For developers

The [knowledge base](knowledge/INDEX.md) describes the core, its architecture, the settings an edition fills and the checks. The Stefan Zweig Digital edition serves as the larger test edition under `test/editions/szd/`, and its [own editor](https://dhcraft.org/szd-teiCrafter/) runs on this core.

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

An edition repository takes `docs/core/` unchanged and replaces `docs/edition/` and `docs/data/` ([architecture](knowledge/architecture.md#layout-of-the-core)).

## Licence

The code is under the [MIT licence](LICENSE). Vendored libraries and the TEI schema under `docs/core/vendor/` and `docs/core/schemas/` keep their own licences. Each folder of documents carries a notice with source and rights, as [`docs/data/NOTICE.md`](docs/data/NOTICE.md) does for the example poem, which is in the public domain and whose transcription and encoding stand under CC BY 4.0. How to report a vulnerability and which data the editor sends where stands in [SECURITY.md](SECURITY.md).

## Citation

The repository carries its citation metadata in [CITATION.cff](CITATION.cff). For academic work, please cite

> Pollin, C., Fischer, F., Sahle, P., Scholger, M., & Vogeler, G. (2025). When it was 2024 – Generative AI in the Field of Digital Scholarly Editions. *Zeitschrift für digitale Geisteswissenschaften*, 10. https://doi.org/10.17175/2025_008

The original prototype and idea are described in

> Pollin, C., Steiner, C., & Zach, C. (2023). New Ways of Creating Research Data: Conversion of Unstructured Text to TEI XML Using GPT on the Correspondence of Hugo Schuchardt with a Web Prototype for Prompt Engineering. FORGE 2023, Tübingen. https://doi.org/10.5281/zenodo.8425163
