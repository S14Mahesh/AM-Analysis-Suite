# AM Analysis Suite

Open `index.html` for the suite home page. Select **SolderScope** for solder cross-section review or **Grain Size Analysis** for ASTM E112 intercept measurements.

The SolderScope app is preserved in `solder-scope.html`; its analysis code and behavior remain in `app.js`, `initial-model.js`, and `styles.css`.

## Grain Size Analysis

Open `grain-size.html`, add metallographic images, and calibrate each image from its embedded scale bar: enter the known bar length in µm, choose **Calibrate from image**, then click the bar's two endpoints. The app calculates µm/pixel for that image. Select the number of parallel test lines per direction; the app detects candidate grain-boundary intersections along the horizontal and vertical lines and marks them on the image. Review the marks, remove false hits, add missed hits by clicking on a test line, and set the selected hit weight. Tangencies count once, triple junctions count as 1.5, and endpoints exactly touching a boundary count as 0.5. Results include calibration, total test-line length, intersections per mm, mean lineal intercept, and ASTM grain size number. **Save report (PDF)** exports the original and annotated images with calibration, corrected counts, and calculation details.

The calculation uses the ASTM E112 intercept relationship `G = 6.643856 log10(P_L) - 3.288`, where `P_L` is boundary intersections per mm; mean intercept is `1/P_L`. The reviewer supplies the intersection counts and image calibration. Choose representative fields and orientations and review current ASTM E112 requirements for sampling, weighting, and reporting; the tool does not establish conformance.

## SolderScope

A simple frontend-only solder cross-section screening app. Open `index.html` in a modern browser, choose image files or a folder, adjust segmentation, and inspect the overlays. Use **Save data** to download the side-by-side comparison report and training JSON.

All processing runs locally in the browser. There is no login, server, database, or external service.

Blue marks solder; red marks voids; amber marks crack-like features. The automatic detector is a first-pass visual heuristic and should be reviewed.

Results use percentages: net solder area is 100% minus the combined void and crack-like area; the displayed void area includes both. Crack-like feature is Yes/No. The Class 3 check is Yes at or below 25% combined defect area and No above 25%; this is the requested screening rule, not an official IPC-A-610 cross-section acceptance decision.

For hard images, expand **Guide this image** and choose **Outline solder**. Click around the solder edge between the two copper pads, then click **Close region**. Switch to **Mark void** or **Mark crack** and outline each defect before choosing **Apply outlines**. This click-to-outline workflow directly measures your marked regions and keeps the component, pads, and PCB outside the solder boundary. You can undo individual points or clear the outlines. Without manual outlines, the automatic image heuristic is used. Review all results; images and annotations stay in browser memory and are not uploaded.

The app includes a local pixel model trained on the first supplied example (`trial1.png`). It learns solder, void, and background; no crack examples were present, so crack-like features still use the image heuristic. Model features use a local contrast window proportional to image dimensions, so source images do not need a fixed resolution. To update the model over time, export reviewed training examples and provide them for the next model update.

To grow the dataset, outline and review images, then click **Save data**. For one image, it downloads the comparison PNG and JSON separately. For multiple images, it creates a ZIP containing the comparison PNGs and JSON only. The comparison PNG shows original, segmented image, and metrics at 300 DPI. The JSON embeds the original images and includes dimensions, solder/void/crack polygon annotations, and percentage results. The model is a lightweight histogram classifier over grayscale and local contrast features. This first model is a baseline from one image and should be treated as experimental until checked against additional labeled images from different assemblies and imaging conditions.

Segmentation combines the active local classifier, connected-region cleanup, explicit polygon outlines, and heuristic crack screening when there are no crack training examples. Review every overlay. The reported percentages are image-area estimates, not physical dimensions.
