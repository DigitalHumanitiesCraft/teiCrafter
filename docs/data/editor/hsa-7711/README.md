# HSA sample letter (project folder demo)

## Try the letter locally

1. With Python 3 available, run `python -m http.server 8000 --bind 127.0.0.1 --directory docs` at the repository root and open `http://127.0.0.1:8000/editor.html` in a Chromium browser with folder access. This route needs no npm installation, model or account. The [development guide](../../../../README.md#development-and-verification) also describes the Vite option.
2. In an empty working folder, place the supplied `.txt` transcription, `teicrafter.project.json` and `mapping.md` together. The manifest assigns the source and its expected XML filename to the document type `letter`. The mapping is configuration, not a document to edit.
3. Choose Load... > Open project folder... and grant read and write access to the working folder, not the repository. The transcription opens automatically. Check that the Project panel shows Letter. A single file opened outside the folder does not load the manifest.
4. Select Wien in the first line and choose new place. Save creates an XML file beside the unchanged text. Click that XML in Project and check Index for Wien with the local identifier `plc_wien`. Download should reproduce the saved XML. Schema success does not mark the page as reviewed.

For another transcription, edit the `files` keys in the working copy of the [manifest](teicrafter.project.json) to match both the text and XML filenames. Keep the type key `letter` if its markup fits. When an XML filename is occupied, first save can choose an unused name only without an attached collection and when renaming is safe for self-links. A numbered filename needs its own mapping if it is to retain that type on reopening.

## Source

Source: Friedrich August Otto Benndorf to Hugo Schuchardt (02-00932), Vienna,
1879-02-14. Edited by Hubert Szemethy (2022). In: Bernhard Hurch (ed.):
Hugo Schuchardt Archiv. https://gams.uni-graz.at/o:hsa.letter.7711
Handle: hdl.handle.net/11471/518.10.1.7711

The letter text itself (1879; Benndorf died 1907) is in the public domain.
The plaintext here carries the letter text only; the footnote numerals of the
web presentation were removed, the page marker |2| was kept. The edition's
editorial apparatus (footnote texts) is NOT included in the repository; a
local-only target-reference.xml (gitignored) holds the edition's body markup
as the annotation target for the workflow walkthrough.
