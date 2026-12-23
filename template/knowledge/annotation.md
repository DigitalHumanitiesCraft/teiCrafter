---
title: Annotation
project:
  name: [Project name]
  repository: [Repository URL]
status: draft
language: en
created: [YYYY-MM-DD]
updated: [YYYY-MM-DD]
authors: [People responsible for the content]
generated-with: [Harness (LLM), if an LLM helped]
method:
  name: Promptotyping
  url: https://dhcraft.org/Promptotyping/
template:
  name: Domain knowledge template
  version: 0.3
  url: https://dhcraft.org/Promptotyping/templates/domain-knowledge.md
knowledge-sources:
  standards:
    TEI P5 Guidelines 4.11.0: https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/
related: [sources, decisions]
---

# Annotation

This document states which TEI elements and attributes the edition marks, what each means in these texts and where its borders lie. `docs/edition/` is set up from it, and a check compares the two. The fixed form of an entry is described [at the end](#form-of-an-entry).

<!-- The agent looks at the sources, proposes entries from real passages and looks up each chosen element in the Guidelines, and the people of the project decide. An element the texts do not need gets no entry. Each entry needs a real example with its location, and a counter-example shows the border. A borderline case is written with its decision. -->

## Practice

<!-- Answer each question for the whole edition, or write "Not applicable." -->

### Normalisation

<!-- Are spelling, punctuation, capitals, abbreviations and special characters kept as in the source or normalised? Which characters are written how? -->

[...]

### Hyphenation

<!-- Are words divided at the end of a line kept, joined or marked? Where every word is an element, which elements inside a word must no edit remove, and which attributes stay whole when a word is split? -->

[...]

### Correction

<!-- Are errors of the source corrected, and if so, is the correction recorded? -->

[...]

### Interpretation

<!-- How far does markup go beyond the text: which kinds of meaning are marked, which are not? -->

[...]

## Entries

<!-- One entry per key. Copy the block, delete the lines a key does not need, keep the field names exactly. -->

### `[element]`

- Guidelines: [link to ref-ELEMENT.html of the versioned Guidelines]
- Meaning here: [Verb ... one sentence]
- Applies to: [what in these texts is marked with it]
- Does not apply to: [what looks similar and is not marked]
- Attribute `[name]`: [meaning here]
  - Value `[value]`: [meaning here]
- Example: `[text as in the source]` ([location])
- Counter-example: `[text as in the source]` ([location]), [why not]
- Borderline: [case and location]. Decision: [what is done and why]
- Decided by: [role], [YYYY-MM-DD]

## Form of an entry

A script reads this document, so headings and field names stay as they are.

- An entry is headed `### ` and the key in backticks. The key is the element name, followed by attribute values in the form `[@type="stanza"]` where they define the kind of mark.
- Each field is one line, `- Field: text`.
- Mandatory are `Guidelines`, `Meaning here`, `Applies to` and one `Example` with its location in the sources.
- The other fields are `Does not apply to`, `Attribute`, `Counter-example`, `Borderline` and `Decided by`. They are written when the texts need them.
- `Attribute` carries the attribute name in backticks. Beneath it, indented by two spaces, stands one `- Value` line per allowed value, or `- Register:` with the list a reference points into. Without value lines every value the schema allows is accepted.
- `Attribute`, `Example`, `Counter-example` and `Borderline` may repeat.
- Under `## Practice` each of the four headings is followed by at least one sentence or by `Not applicable.`
