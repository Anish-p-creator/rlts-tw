#!/usr/bin/env bash
# Builds paper/Sentinel_Paper.docx (journal format, single column, Times New Roman 12 pt).
# Needs: pandoc, python3 + python-docx (+ matplotlib for charts.py, playwright for shot.js).
set -e
cd "$(dirname "$0")"
OUT=${OUT:-.}
python3 charts.py 2>/dev/null || echo "charts.py skipped (matplotlib missing); using committed figs/"
pandoc -o ref-default.docx --print-default-data-file reference.docx
python3 mkref.py
pandoc paper.md -f markdown+tex_math_dollars -t docx --reference-doc=reference.docx --resource-path=. -o raw.docx
python3 post.py raw.docx ../../paper/Sentinel_Paper.docx
zip -d ../../paper/Sentinel_Paper.docx '*/' >/dev/null 2>&1 || true
rm -f ref-default.docx reference.docx raw.docx
echo "wrote paper/Sentinel_Paper.docx"
