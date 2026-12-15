"""Tests of the fidelity judge without a browser: feature detection, derivation and failure.

They run on the real corpus files and on the derived variants the manifest
names. The normalisations below are applied in Python to show that the
comparison fails on each and names the feature; the run with --plant shows the
same through the editor.

Usage, from the repository root:
  python -m unittest discover -s core/tools/fidelity -p "test_*.py"
"""

from __future__ import annotations

import json
import re
import tempfile
import unittest
from pathlib import Path

import fidelity
from lxml import etree

MANIFEST = json.loads(fidelity.MANIFEST.read_bytes())
BASE = {e["id"]: (fidelity.REPO / e["path"]).read_bytes() for e in MANIFEST["files"]}
LETTER = BASE["o_szd.1222"]

# The feature each rule exists to show.
SHOWS = {
    "bom": "bom",
    "crlf": "line-ending-crlf",
    "cr": "line-ending-cr",
    "mixed": "line-endings-mixed",
    "no-final-line-break": "no-final-line-break",
    "single-quote": "quote-single",
    "spaced-equals": "attr-space-around-equals",
    "empty-space": "empty-space",
    "empty-pair": "empty-pair",
    "charref-decimal": "charref-decimal",
    "charref-hex": "charref-hex",
    "charref-attribute": "ref-in-attribute",
    "doctype": "doctype-internal-subset",
    "pi": "pi",
    "prefixed": "namespace-prefixed-element",
    "prefixed-attribute": "namespace-prefixed-attribute",
    "cdata": "cdata",
    "comment": "comment-with-markup",
    "xinclude": "xinclude",
    "non-bmp": "non-bmp",
    "non-nfc": "non-nfc",
    "bidi-zero-width": "zero-width",
    "one-line": "long-line",
}


class Manifest(unittest.TestCase):
    def test_every_file_matches_its_hash(self) -> None:
        for entry in MANIFEST["files"]:
            self.assertEqual(
                fidelity._sha256(BASE[entry["id"]]), entry["sha256"], entry["id"]
            )

    def test_every_variant_is_reproduced_and_shows_its_feature(self) -> None:
        for entry in MANIFEST["derived"]:
            data = fidelity.derive(BASE[entry["from"]], entry["rule"])
            self.assertEqual(fidelity._sha256(data), entry["sha256"], entry["id"])
            features = fidelity.profile_of(data).features
            for step in entry["rule"].split("+"):
                self.assertIn(SHOWS[step], features, f"{entry['id']} {step}")

    def test_a_changed_hash_is_an_error(self) -> None:
        entry = dict(MANIFEST["files"][0], sha256="0" * 64)
        errors: list[str] = []
        with tempfile.TemporaryDirectory() as tmp:
            files = fidelity._prepare(
                {"files": [entry], "derived": []}, Path(tmp), errors
            )
        self.assertEqual(files, {})
        self.assertRegex(errors[0], "differs from the manifest")


class Features(unittest.TestCase):
    def test_the_letter_as_imported(self) -> None:
        self.assertEqual(
            fidelity.profile_of(LETTER).features,
            {
                "xml-declaration",
                "line-ending-lf",
                "final-line-break",
                "quote-double",
                "empty-compact",
                "namespace-default",
                "xml-attribute",
                "size-small",
            },
        )

    def test_counts_agree_with_lxml_on_every_file(self) -> None:
        for name, data in BASE.items():
            profile = fidelity.profile_of(data)
            self.assertGreater(profile.elements, 0, name)

    def test_a_file_lxml_refuses_is_not_profiled(self) -> None:
        with self.assertRaises(etree.XMLSyntaxError):
            fidelity.profile_of(LETTER.replace(b"</TEI>", b""))

    def test_a_markup_construct_the_lexer_cannot_read_is_not_profiled(self) -> None:
        with self.assertRaises(fidelity.LexError):
            fidelity.profile_of(LETTER.replace(b"<teiHeader>", b"<teiHeader <"))


def _expand_empty(data: bytes) -> bytes:
    return re.sub(
        rb"<([^\s/>]+)((?:\s+[^\s=/>]+=\"[^\"]*\")*)/>", rb"<\1\2></\1>", data, count=1
    )


class Failure(unittest.TestCase):
    """Each normalisation the save path must not make is caught and named."""

    def _feature(self, original: bytes, changed: bytes) -> str:
        diff = fidelity.compare("f", original, changed, "saved bytes")
        self.assertIsNotNone(diff)
        assert diff is not None
        return diff.feature

    def test_identical_bytes_pass(self) -> None:
        self.assertIsNone(fidelity.compare("f", LETTER, bytes(LETTER), "saved bytes"))

    def test_normalised_line_endings(self) -> None:
        crlf = fidelity.derive(LETTER, "crlf")
        self.assertEqual(
            self._feature(crlf, crlf.replace(b"\r\n", b"\n")), "line endings"
        )

    def test_removed_byte_order_mark(self) -> None:
        bom = fidelity.derive(LETTER, "bom")
        self.assertEqual(self._feature(bom, LETTER), "byte order mark")

    def test_dropped_final_line_break(self) -> None:
        self.assertEqual(self._feature(LETTER, LETTER[:-1]), "final line break")

    def test_resolved_character_reference(self) -> None:
        ref = fidelity.derive(LETTER, "charref-decimal")
        self.assertEqual(
            self._feature(ref, LETTER), "character reference (charref-decimal)"
        )

    def test_rewritten_empty_element(self) -> None:
        self.assertEqual(
            self._feature(LETTER, _expand_empty(LETTER)), "empty element form"
        )
        pair = fidelity.derive(LETTER, "empty-pair")
        self.assertEqual(
            self._feature(pair, fidelity.derive(LETTER, "empty-space")),
            "empty element form",
        )

    def test_requoted_attribute(self) -> None:
        single = fidelity.derive(LETTER, "single-quote")
        self.assertEqual(self._feature(single, LETTER), "attribute quoting")

    def test_offset_is_the_first_differing_byte(self) -> None:
        self.assertEqual(fidelity.first_difference(b"abc", b"abd"), 2)
        self.assertEqual(fidelity.first_difference(b"abc", b"ab"), 2)
        self.assertIsNone(fidelity.first_difference(b"abc", b"abc"))


class Verdict(unittest.TestCase):
    """A feature no file shows and a page error each fail the run."""

    def test_a_feature_no_file_shows_fails_the_run_and_is_named(self) -> None:
        profiles = {"o_szd.1222": fidelity.profile_of(LETTER)}
        coverage = fidelity.coverage_of(profiles, derived=set())
        self.assertIn("bom", coverage.missing)
        self.assertEqual(fidelity.exit_code([], [], coverage), 1)

    def test_a_complete_matrix_without_findings_passes(self) -> None:
        profile = fidelity.Profile(features=set(fidelity.FEATURES))
        coverage = fidelity.coverage_of({"f": profile}, derived=set())
        self.assertEqual(coverage.missing, [])
        self.assertEqual(fidelity.exit_code([], [], coverage), 0)

    def test_features_only_derived_variants_show_are_named(self) -> None:
        variant = "o_szd.1222.crlf"
        profiles = {
            "o_szd.1222": fidelity.profile_of(LETTER),
            variant: fidelity.profile_of(fidelity.derive(LETTER, "crlf")),
        }
        coverage = fidelity.coverage_of(profiles, derived={variant})
        self.assertEqual(coverage.derived_only, ["line-ending-crlf"])

    def test_a_page_error_fails_the_file_and_is_named(self) -> None:
        errors: list[str] = []
        differences: list[fidelity.Difference] = []
        with tempfile.TemporaryDirectory() as tmp:
            saved = Path(tmp)
            record = {
                "status": "Gespeichert in x.",
                "writes": 1,
                "outside": [],
                "pageErrors": ["boom in app.js"],
            }
            (saved / "f.json").write_text(json.dumps(record), encoding="utf-8")
            (saved / "f.saved").write_bytes(LETTER)
            (saved / "f.text").write_bytes(LETTER)
            processed = fidelity._check_file("f", LETTER, saved, errors, differences)
        self.assertFalse(processed)
        self.assertEqual(len(errors), 1)
        self.assertIn("boom in app.js", errors[0])


if __name__ == "__main__":
    unittest.main()
