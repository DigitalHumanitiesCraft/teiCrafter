---
title: Annotation
project:
  name: teiCrafter example edition
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
status: draft
language: en
created: 2026-12-16
updated: 2026-12-16
authors: [Christopher Pollin]
generated-with: Claude Code (Claude Opus 5.5)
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

## Practice

### Normalisation

Words, spelling, capitals and punctuation follow the 1800 print, including the capitals of `Maid`, `Violet`, `Eye` and `Grave` and the apostrophe `’` (U+2019) in `th’`, `liv’d` and `ceas’d`. The space the print sets before `!` and `;` in lines 6, 8, 10 and 11 is not reproduced.

### Hyphenation

No word of the poem is divided at the end of a line. `Half-hidden` (line 6) is a compound and keeps its hyphen.

### Correction

Not applicable. The text is transcribed without correction.

### Interpretation

Beyond verse lines and stanzas, only the name of a person is marked, and it is linked to the person it names inside the poem. Who that person may have been outside the poem is not interpreted. Typography is not encoded ([D3](decisions.md#d3-typography-is-not-encoded)).

## Entries

### `lg[@type="stanza"]`

- Guidelines: https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/ref-lg.html
- Meaning here: Groups the four lines that the print sets as one stanza, separated from the next by blank space.
- Applies to: each of the three four-line groups of the poem.
- Does not apply to: the poem as a whole, which is the `body` and gets no `lg` of its own.
- Attribute `rhyme`: gives the rhyme scheme of the stanza, one letter for each line, such as `abab`. It is set on a stanza that already stands in the text, and no stanza of the poem carries it yet.
- Example: `She dwelt among th’ untrodden ways` to `And very few to love.` (stanza 1, lines 1–4)
- Counter-example: the indentation of lines 2 and 4 (stanza 1), which is typography of the print and forms no group.
- Decided by: proposed by an LLM agent, 2026-12-16, not yet confirmed by a person

### `l`

- Guidelines: https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/ref-l.html
- Meaning here: Holds one verse line as the print sets it, which in this poem is also one metrical line ([Core Tags for Verse](https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/CO.html#COVE)).
- Applies to: every printed line of the three stanzas.
- Does not apply to: the heading `SONG.` on page 52, which is no verse line and is not encoded in the body ([D3](decisions.md#d3-typography-is-not-encoded)).
- Attribute `n`: numbers the line within the poem, counted from 1 through all three stanzas, so that a line is cited by its number alone.
- Example: `Beside the springs of Dove,` (line 2)
- Counter-example: `SONG.` (heading on page 52), see D3.
- Borderline: line 7 opens with a dash, `— Fair, as a star when only one`. Decision: the dash belongs to the line as the print sets it and stays inside `l`.
- Decided by: proposed by an LLM agent, 2026-12-16, not yet confirmed by a person

### `persName`

- Guidelines: https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/ref-persName.html
- Meaning here: Marks a name by which the poem refers to a person.
- Applies to: the personal name `Lucy`.
- Does not apply to: descriptions and pronouns that refer to the same person, and capitalised common nouns.
- Attribute `ref`: points to the person the name refers to.
  - Register: the `listPerson` in the document's own `standOff`, one `person` with `xml:id` for each person ([D4](decisions.md#d4-persons-stand-in-the-documents-standoff)).
- Example: `Lucy` (line 10), written `<persName ref="#lucy">Lucy</persName>`.
- Counter-example: `Dove` (line 2), which the phrase `springs of Dove` gives as a place and not as a person.
- Counter-example: `A Maid` (line 3) and `She` (lines 1 and 9), which refer to the same person without naming her.
- Counter-example: `Violet` (line 5), a capitalised common noun used as an image.
- Borderline: Lucy is a figure of the poem, and the source identifies her with no historical person. Decision: the name is marked and points to a `person` that records only the name and the line, without an authority identifier. The Guidelines mark a figure of myth in the same way, `Hercules` in an example of [14.3.4.1 Varieties of Location](https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/ND.html#NDGEOGva).
- Decided by: proposed by an LLM agent, 2026-12-16, not yet confirmed by a person

## Form of an entry

A script reads this document, so headings and field names stay as they are.

- An entry is headed `### ` and the key in backticks. The key is the element name, followed by attribute values in the form `[@type="stanza"]` where they define the kind of mark.
- Each field is one line, `- Field: text`.
- Mandatory are `Guidelines`, `Meaning here`, `Applies to` and one `Example` with its location in the sources.
- The other fields are `Does not apply to`, `Attribute`, `Counter-example`, `Borderline` and `Decided by`. They are written when the texts need them.
- `Attribute` carries the attribute name in backticks. Beneath it, indented by two spaces, stands one `- Value` line per allowed value, or `- Register:` with the list a reference points into. Without value lines every value the schema allows is accepted.
- `Attribute`, `Example`, `Counter-example` and `Borderline` may repeat.
- Under `## Practice` each of the four headings is followed by at least one sentence or by `Not applicable.`
