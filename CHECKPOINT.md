# AM Analysis Suite checkpoint — 2026-12-13

## Suite home page

- `index.html` is now the AM Analysis Suite landing page. It groups tools under **Materials & Metallurgy** (Grain Size Analysis, Phase Detection, Porosity Quantification, Inclusion Rating) and **Electronics** (SolderScope and a future-tools placeholder).
- Header has the rounded AM Analysis Suite logo on the left and a dropdown menu on the right. The left-side text wordmark was removed. The menu links to the subject sections and tool entries. The logo is 135 × 79 px with 12 px rounded corners and vertical breathing room in a 100 px header. The header stays sticky during scrolling.
- The SolderScope card description is “Screen cross-section images of the solder for voids and crack-like features.” Inclusion Rating is a planned Materials & Metallurgy card.
- Main-page tool-card headings use uppercase, spaced Consolas styling. The main “AM Analysis Suite” heading is back to its original Arial title-case styling.
- The main page styling follows SolderScope: same centered content width, light gray background, navy accent, and Arial/Consolas typography. SolderScope's subpage header uses the same logo dimensions, rounding, and 100 px height. Section headings use 22 px Consolas styling; Materials subtitle is “Microstructure and materials characterization”; Electronics subtitle is “Electronics and PCB component evaluation.”
- `suite.css` contains landing-page styles.

## SolderScope

- Existing solder analyzer is preserved at `solder-scope.html`; its `app.js`, `initial-model.js`, and `styles.css` workflow remains unchanged. The suite landing page opens it from the SolderScope card/menu.
- The AM Analysis Suite logo on the SolderScope page links to `index.html`.
- Frontend-only; processing runs locally in the browser, without login, server, or database.
- Supports one or more cross-section images, including folder selection. Corrections can be made with **Guide this image** click-to-outline for solder, voids, and cracks.
- **Save data** exports a side-by-side original/segmented/findings PNG at 300 DPI plus JSON. For one image, files download separately; for multiple images, a ZIP contains comparison PNGs and JSON. The JSON embeds source images for future model updates.
- Branding and the existing navy/light-gray visual theme, report and segmentation behavior are unchanged.

## Grain Size Analysis

- `grain-size.html` is available from the Materials & Metallurgy card on the suite home page. It follows the same local-browser workflow and visual style as the other suite pages.
- Per-image calibration uses the visible scale bar: enter its known length and click its endpoints. Grain-size calculations use the resulting µm/pixel scale.
- The ASTM E112 lineal-intercept workflow overlays configurable horizontal and vertical test lines. A local first-pass image heuristic detects candidate boundary intersections and marks them on the image. Users can inspect markers, remove false detections, add missed hits, and assign 0.5, 1, or 1.5 weights. Review is required because detection is heuristic.
- Results include the reviewed weighted intersection count, total test-line length, intersections per millimetre, mean lineal intercept, and ASTM grain-size number. Test-line length assumes the displayed lines span the full image dimensions. Each image is reported separately; users should follow ASTM E112 for field combination, precision, and reporting.
- **Save report (PDF)** replaces CSV export. It creates a multi-page PDF with one page per analyzed image, showing the original image, annotated test lines and points, calibration details, corrected count, calculation steps, and method notes.
- The user guide is at the bottom of the page and includes original diagrams for scale-bar calibration, all four intersection scoring cases, and result interpretation. Triple junctions score 1.5; tangencies score 1; endpoints exactly touching a boundary score 0.5.
- Per-image zoom runs from 50% to 400%, with a Fit image reset and a scrollable viewer. The viewer has a moderate responsive height, and the image keeps its original aspect ratio. The subpage logo uses the same 135 × 79 px sizing and contained scaling as the suite home page. Subpage headers are sticky as well.
- The PDF export and automated point detection were added in the current working tree; no tests have been run for these changes.

## Current model and reporting

- `initial-model.js` contains a baseline histogram pixel classifier trained from one labeled cross-section (`trial1.png` from `solderscope-training-2026-12-13.json`). It uses grayscale and local contrast features and supports variable image dimensions.
- Labeled classes include solder, void, and background; no crack-labeled examples exist, so crack-like findings still use a heuristic. Treat the model as experimental and review masks.
- Solder area (%) is 100% minus combined void and crack area. Void area (%) is combined defect area divided by total solder region. Crack-like feature is Yes/No. The user-configured Class 3 screening check is Yes at or below 25% combined defect area and No above 25%; missing solder mask shows Review mask.
- This is not an official IPC-A-610 cross-section acceptance decision. Percentages are image-area estimates.
- Model updates are currently done manually with Codex from future **Save data** exports; no model training or backup controls are exposed in the app.

## Key files

- `index.html` — suite home page.
- `suite.css` — suite home page styles.
- `solder-scope.html` — SolderScope module page.
- `app.js` — SolderScope analysis, guidance workflow, results, and exports.
- `styles.css` — SolderScope styling.
- `initial-model.js` — current baseline model.
- `grain-size.html` — Grain Size Analysis page and user guide.
- `grain-size.js` — calibration, candidate detection and correction, results, and PDF generation.
- `grain-size.css` — Grain Size Analysis layout and responsive styling.
- `assets/grain-guide-calibration.svg`, `assets/grain-guide-intersections.svg`, `assets/grain-guide-results.svg` — original step-guide diagrams.
- `assets/brand-logo.png`, `assets/logo-mark.png` — logo lockup and mark.
- `README.md` — run instructions and behavior notes.

## Later model update

Collect and review more images, then provide the JSON export or batch ZIP from **Save data**. Use reviewed examples to update `initial-model.js` and inspect predictions across representative profiles. Add crack examples if crack detection should be learned rather than remain heuristic-based.
