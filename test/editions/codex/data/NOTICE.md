# NOTICE: buch.tei.xml, kodex-buch.xml, kodex-kommentar.xml and their companion files

`buch.tei.xml` is an invented book of two pages that begins on the second surface of the facsimile it names, as a book cut from the middle of a codex does. Its `graphic/@url` name image files by eight digits, and its `lb/@facs` point to zones that stand in another document of the edition and not in this file. No image files lie beside it.

`kodex-buch.xml` is the same invented book as a book file with two companion files, which it names through `xi:include`: `kodex-buch.facs.xml` holds its facsimile with the surfaces, each with an extent of 100 by 100, and the zones of its lines in that extent, and `kodex-buch.app.xml` an invented apparatus in a `standOff`, whose entry points to an anchor in the book.

`kodex-kommentar.xml` is an invented page of the same kind whose comments stand in its companion `kodex-kommentar.app.xml`, a `standOff` with a `listApp` whose entries point with `@from` and `@to` to anchors in the text. The entries nest, one shares the notes of another through `@sameAs`, one has a type outside the list of the edition, and one points to an anchor that no file holds.

The texts are invented. Their encoding follows forms that editions of manuscripts use, a facsimile with zones and a stand-off apparatus with typed entries and notes in two languages.

## Rights

The texts and their encoding were made for this repository and stand under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Attribution: teiCrafter, Digital Humanities Craft OG.
