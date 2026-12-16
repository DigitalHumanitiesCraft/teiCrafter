# Fidelity comparison (TC-FID-01)

This folder holds an independent check of requirement TC-FID-01 of the [specification](../../knowledge/specification.md#fidelity): a UTF-8 TEI file opened and saved without an edit is byte-identical, including a byte order mark, line endings, the final line break, character references, quoting and the form of empty elements.

The judge is `fidelity.py`, a Python program that uses the standard library and lxml and shares no code with the editor. The editor's own code opens and saves every file: `test/fidelity/bind.mjs` starts the editor of `docs/core/` with the SZD edition of `test/editions/szd/` in Chromium through Playwright, opens each file through the address parameter `?doc=`, and clicks save without an edit. The binding records the bytes the save handed to the file handle and the text the editor holds. The judge compares both with the bytes of the file. For every file it also establishes which features of the [feature matrix](CORPUS.md#feature-matrix) the file shows, and it reports which features the corpus shows and which it does not.

## Run

Once, at the repository root: `npm ci` and, where Chromium for Playwright is missing, `npx playwright install chromium`. Then, from the repository root:

```
python tools/fidelity/fidelity.py
```

The run prints the result of each file, the feature matrix, every difference with its file, byte offset and feature, and a summary with the files compared, the features shown and not shown, the SHA-256 of `manifest.json` and the commit. It exits with 1 on any difference, on any file it could not process, on a page error the editor raised while a file was open or saved, which fails that file and is named, on a corpus file whose hash differs from the manifest, and on a feature of the matrix that no file shows, which is named as not shown. The matrix marks a feature that only derived variants show as `derived`, and the summary lists these features.

## Coverage by real files and by derived variants

The real files of the first corpus show the XML declaration, LF line endings, the final line break, predefined entity references, double quotes, empty elements written as `<x/>`, the default namespace, `xml:` attributes and all three size classes. Every other feature of the matrix is shown only by derived variants: the byte order mark, CRLF, CR and mixed line endings, a missing final line break, decimal and hexadecimal character references, a reference in an attribute value, a declared entity, the document type declaration with its internal subset, single quotes, white space around `=`, empty elements written as `<x />` and `<x></x>`, CDATA sections, comments, a comment with markup, processing instructions, prefixed elements and attributes, `xi:include`, characters outside the Basic Multilingual Plane, text not in normalisation form C, bidirectional and zero-width characters, and a very long line. The derived variants are the first coverage of these features; which real files from outside replace them is a decision of the maintainer. The run prints the current list, so this paragraph and the corpus can be compared.

- `--work DIR` keeps the corpus and the saved files in `DIR` instead of a new temporary folder.
- `--plant KIND` plants a normalisation into the binding, to show that the comparison fails on it. `KIND` is `line-endings` (every CRLF and CR becomes LF), `char-ref` (numeric character references are resolved), `empty-element` (`<x/>` becomes `<x></x>`) or `bom` (the byte order mark is dropped). The plant changes the text the page hands to its UTF-8 encoder, the last step of a save, and leaves the editor's code as it is.

The tests of the judge, without a browser:

```
python -m unittest discover -s tools/fidelity -p "test_*.py"
```

## Files

- [CORPUS.md](CORPUS.md): the selection rule and the feature matrix.
- [manifest.json](manifest.json): every corpus file with its source, licence, notice, import day and SHA-256, and every derived variant with its base, its rule and its SHA-256. The run regenerates the variants with `derive` in `fidelity.py` and checks their hashes, so no variant is stored.
- `fidelity.py`: the corpus check, the lexer and the lxml profile, the derivation rules, the comparison and the report.
- `test_fidelity.py`: the tests of the judge.

## What the check does not cover

- The binding opens through `?doc=`, which fetches the bytes. It does not open through the file picker or a dropped file. A document opened through the picker and saved without an edit is not written at all (TC-SAV-02), which the browser cases under `test/browser/` test.
- The save writes into a stubbed file handle whose disk is a byte array in the page. Real handles of the origin private file system or of a disk are the check `fidelity-handles` of the [mandatory check](../../knowledge/specification.md#mandatory-check).
- Files that must be refused (TC-FID-03) and edits (TC-FID-02) are other checks.
