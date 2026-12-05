#!/usr/bin/env bash
# Rebuild every PDF into pdf/:  bash tools/pdf/build.sh   (needs pandoc, pdflatex+bibtex with IEEEtran/tikz/pgfplots, Node + Playwright Chromium)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; OUT="$ROOT/pdf"; T="$(mktemp -d)"; mkdir -p "$OUT"
CSS="$ROOT/tools/pdf/doc.css"
md2html () { # $1 = output html, $2 = title, rest = markdown files (each starts a new part)
  local out="$1" title="$2"; shift 2; local body="$T/body.$$.html"; : > "$body"; local first=1
  for f in "$@"; do
    if [ $first -eq 0 ]; then echo '<div class="part"></div>' >> "$body"; fi; first=0
    pandoc "$f" -f gfm -t html5 >> "$body"
  done
  { echo "<!doctype html><html><head><meta charset=utf-8><title>$title</title><style>$(cat "$CSS")</style></head><body>"
    cat "$T/cover.html" 2>/dev/null || true; cat "$body"; echo "</body></html>"; } > "$out"; rm -f "$T/cover.html"
}
cover () { echo "<div class=cover><h1>$1</h1><div class=sub>$2</div><div class=meta>TrackerWave Sentinel v4 &middot; generated $(date -u +%Y-%m-%d)</div><div class=warn>$3</div></div>" > "$T/cover.html"; }

# 1. Paper (IEEEtran)
cp -r "$ROOT/paper/." "$T/paper/" 2>/dev/null || { mkdir -p "$T/paper"; cp -r "$ROOT/paper/." "$T/paper/"; }
( cd "$T/paper" && pdflatex -interaction=nonstopmode main.tex >/dev/null && bibtex main >/dev/null && pdflatex -interaction=nonstopmode main.tex >/dev/null && pdflatex -interaction=nonstopmode main.tex >/dev/null )
cp "$T/paper/main.pdf" "$OUT/1_Paper_Draft_IEEE.pdf"

# 2. Provisional patent specification (Form 2 draft)
mkdir -p "$T/pat"; cp "$ROOT/docs/patent/"* "$T/pat/"
( cd "$T/pat" && pdflatex -interaction=nonstopmode provisional_specification.tex >/dev/null && pdflatex -interaction=nonstopmode provisional_specification.tex >/dev/null )
cp "$T/pat/provisional_specification.pdf" "$OUT/2_Draft_Provisional_Patent_Specification.pdf"

# 3. Patent & publication scope
cover "Patent and Publication Scope" "Candidate inventions, prior art to check, venues, and what to settle before filing" "Not legal advice. Prepared to brief a patent agent and the university IPR cell."
md2html "$T/scope.html" "Patent and Publication Scope" "$ROOT/docs/PATENT_AND_PUBLICATION_SCOPE.md"

# 4. Technical report
cover "TrackerWave Sentinel v4 &mdash; Technical Report" "Architecture, algorithms, evaluation, security and API" "All evaluation results come from a digital-twin simulator, not from a hospital. See the threats to validity."
md2html "$T/report.html" "Sentinel Technical Report" "$ROOT/README.md" "$ROOT/docs/ARCHITECTURE.md" "$ROOT/docs/ALGORITHMS.md" "$ROOT/docs/EVALUATION.md" "$ROOT/experiments/results/summary-test.md" "$ROOT/docs/SECURITY_AND_PRIVACY.md" "$ROOT/docs/API.md"

# 5. Dashboard walkthrough
node "$ROOT/tools/pdf/walkthrough.js" "$ROOT/docs/screenshots" "$T/walk.html" "$CSS"

node "$ROOT/tools/pdf/print.js" "$T/scope.html" "$OUT/3_Patent_and_Publication_Scope.pdf" \
  "$T/report.html" "$OUT/4_Technical_Report.pdf" "$T/walk.html" "$OUT/5_Dashboard_Walkthrough.pdf"
rm -rf "$T"; ls -la "$OUT"
