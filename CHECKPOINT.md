# AM Analysis Suite checkpoint — 2026-12-13

## Suite home page

- `index.html` is now the AM Analysis Suite landing page. It groups planned tools under **Materials & Metallurgy** (Grain Size Analysis, Phase Detection, Porosity Quantification) and **Electronics** (SolderScope and a future-tools placeholder).
- Header has the rounded AM Analysis Suite logo on the left and a dropdown menu on the right. The left-side text wordmark was removed. The menu links to the subject sections and tool entries. The logo is 135 × 79 px with 12 px rounded corners and vertical breathing room in a 100 px header.
- The main page styling follows SolderScope: same centered content width, light gray background, navy accent, and Arial/Consolas typography. SolderScope's subpage header uses the same logo dimensions, rounding, and 100 px height. Section headings use 22 px Consolas styling; Materials subtitle is “Microstructure and materials characterization”; Electronics subtitle is “Electronics and PCB component evaluation.”
- `suite.css` contains landing-page styles.

## SolderScope

- Existing solder analyzer is preserved at `solder-scope.html`; its `app.js`, `initial-model.js`, and `styles.css` workflow remains unchanged. The suite landing page opens it from the SolderScope card/menu.
- Frontend-only; processing runs locally in the browser, without login, server, or database.
- Supports one or more cross-section images, including folder selection. Corrections can be made with **Guide this image** click-to-outline for solder, voids, and cracks.
- **Save data** exports a side-by-side original/segmented/findings PNG at 300 DPI plus JSON. For one image, files download separately; for multiple images, a ZIP contains comparison PNGs and JSON. The JSON embeds source images for future model updates.
- Branding and the existing navy/light-gray visual theme, report and segmentation behavior are unchanged.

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
- `assets/brand-logo.png`, `assets/logo-mark.png` — logo lockup and mark.
- `README.md` — run instructions and behavior notes.

## Later model update

Collect and review more images, then provide the JSON export or batch ZIP from **Save data**. Use reviewed examples to update `initial-model.js` and inspect predictions across representative profiles. Add crack examples if crack detection should be learned rather than remain heuristic-based.
