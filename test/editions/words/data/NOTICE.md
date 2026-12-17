# NOTICE: words.tei.xml, speech.tei.xml and reserved.json

`words.tei.xml` is an invented passage of three paragraphs, written for the tests of teiCrafter. Every word is a `w` with `xml:id` and `@lemma`, words are separated by `pc` and white space, line breaks carry `@facs`, one breaks a word with `@break="no"`, a comment anchor stands between two words, one word stands inside a `hi`, and the last paragraph holds a date written as three words.

`speech.tei.xml` is an invented Spanish sentence of one speech, written for the tests of teiCrafter in the manner of a parliamentary corpus and taken from no corpus: every token stands on a line of its own, every word is a `w` with `@lemma` and `@pos`, two words stand inside a `name`, a contraction holds two empty `w` with the readings of its parts, and `@join="right"` marks the words that a punctuation mark follows without a space.

`reserved.json` names, under `tokens`, the number from which the identifiers `w<n>` of a divided word start, as a file beside a book names the indices other files of a project use. Its number was chosen for the tests.

## Rights

The texts and their encoding were made for this repository and stand under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Attribution: teiCrafter, Digital Humanities Craft OG.
