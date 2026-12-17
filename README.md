# teiCrafter

teiCrafter is the core of an editor for TEI XML, the part that is the same for every edition. The editor runs in the browser and saves a document byte for byte, so the saved file changes only where a person edited it. An edition project builds its own editor from the core with a coding agent, an AI program that works in a folder on the project's computer when asked in plain language. The project chooses from the TEI Guidelines the elements and attributes its texts need, and its editor then offers exactly those for marking a passage. Its interface speaks English or German, as the edition chooses.

It serves two groups. People of an edition project who know their sources and TEI and do not program set up an editor for their texts. Developers in the Digital Humanities read, maintain and extend the core. Basic knowledge of TEI is assumed for both.

## State of version 0.3.0

Version 0.3.0 is a research preview from which a project builds its editor. It is developed with LLM (Large Language Model) agents and has not yet been used by an edition team, so how well editors work with it is not shown. Results need checking before any scholarly reuse, and feedback belongs in the [issues](https://github.com/DigitalHumanitiesCraft/teiCrafter/issues). What was checked for this version and by whom stands in the [changelog](CHANGELOG.md).

- Tested on every push are the unit tests of the core, browser cases that drive the editor with real keys in Chromium, the browser engine of Chrome and Edge, and an independent program in Python that compares the bytes of an unedited save with the file over a small set of TEI files and fails when a change such as rewritten line endings is planted on purpose.
- Not tested are browsers other than Chromium, saving through the real file system of the computer, input methods on a real keyboard and very large documents ([testing](knowledge/testing.md#not-checked-today)).
- No edition team has worked with this version. The Stefan Zweig Digital edition serves as the larger test edition under `test/editions/szd/`, and its own editor at [dhcraft.org/szd-teiCrafter](https://dhcraft.org/szd-teiCrafter/) runs on this core.

Version 1.0 is to be the finished and fully tested version, bound to the proofs named in the [project](knowledge/project.md#completion-of-version-10).

## Two entrances

- [Build your editor](guide.md) follows the work of an edition project from its sources to a running editor, for people who do not program and the coding agent that works with them.
- The [knowledge base](knowledge/INDEX.md) describes the core, its architecture, the slots an edition fills, its checks and how a correction returns into the core, for developers and agents.

## Try it locally

You need [Node.js](https://nodejs.org/), a program that runs JavaScript on your computer, and a clone of this repository, a copy made with Git. A coding agent can set up both. In the folder of the clone, run

```
node test/serve.mjs
```

It answers with a line that begins `http://127.0.0.1:8000/ serves docs/core`. Open that address in Chrome or Edge. The page says that no document is open, and “Choose from the collections” offers the poem “Song” by William Wordsworth from `docs/data/wordsworth-song.tei.xml`. You see the right result when the poem opens and a selected line offers only stanza, verse line and person, because the example edition marks nothing else. Its interface is English. A TEI file of your own opens with “Open TEI file” and is checked against TEI All.

Saving in place needs a Chromium-based browser, such as Chrome or Edge, and the page served over https or from localhost. In other browsers the code opens a file through the file dialog and saves it as a download that does not replace the original. That path is not yet tested in any browser other than Chromium and is to be confirmed.

## Layout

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
