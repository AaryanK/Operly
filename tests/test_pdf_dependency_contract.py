from __future__ import annotations

import unittest
from io import BytesIO

from pypdf import PdfReader, PdfWriter
from reportlab.pdfgen.canvas import Canvas


class PdfDependencyContract(unittest.TestCase):
    """Synthetic PDF roundtrip to qualify the pypdf security dependency update."""

    def test_generate_extract_copy_and_reopen(self) -> None:
        source = BytesIO()
        canvas = Canvas(source)
        canvas.drawString(72, 720, "Operly synthetic PDF regression")
        canvas.showPage()
        canvas.save()
        source.seek(0)
        original = PdfReader(source)
        self.assertEqual(len(original.pages), 1)
        self.assertIn("Operly synthetic PDF regression", original.pages[0].extract_text())

        output = BytesIO()
        writer = PdfWriter()
        writer.add_page(original.pages[0])
        writer.add_metadata({"/Title": "Operly synthetic PDF"})
        writer.write(output)
        output.seek(0)
        reopened = PdfReader(output)
        self.assertEqual(len(reopened.pages), 1)
        self.assertEqual(reopened.metadata.title, "Operly synthetic PDF")
        self.assertIn("Operly synthetic PDF regression", reopened.pages[0].extract_text())
