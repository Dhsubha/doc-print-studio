# DocPrint Studio

A **100% offline, privacy-first** browser tool (`HTML/CSS/JS`) for print shops and personal use to crop, straighten, clean, resize, arrange, and print **ID cards** (Aadhaar, Voter, PAN, DL, NID) and **documents / bank cheques**.

All image processing runs locally inside the browser — no server, no internet, no uploads.

## Features (v3)

- **Zero Setup & 100% Offline:** Open `index.html` directly in Chrome or Edge.
- **Fast Input:** Upload via click, Drag & Drop, or direct `Ctrl+V` paste (works directly from WhatsApp Web).
- **4-Corner Perspective Crop & Auto Edge Detection:**
  - Straighten tilted phone photos with a zoom magnifier loupe.
  - Dedicated **Cheque Auto-Crop** that trims left perforation tear stubs.
- **Printable Filters:**
  - **Magic Color** — Shadow removal + crisp paper whitening while keeping stamps/photos vibrant.
  - **Xerox B&W** — High-contrast photocopy look.
  - **ID B&W** — Preserves portrait midtones, faint text, and barcodes.
  - **Cheque B&W** — Red-channel ink boost to darken blue pen writing and logos while removing flash glare and blue security tints.
  - **Grayscale** + Brightness, Contrast, Sharpness sliders.
- **ID Card Mode (Front + Back):**
  - Exact CR80 / Aadhaar sizing (`85.6 × 54 mm`), Lamination (`88 × 56 mm`), or Large ID (`90 × 58 mm`).
  - Auto Portrait/Landscape orientation.
  - Queue up to 4 pairs (8 cards) per A4 sheet with **click-to-edit** pair updates, dashed cut borders, and optional fold line.
- **Document Mode (A4 / Legal / Letter):**
  - **Resize Controls:** `15%–100%` slider, presets (`25%`, `50%`, `75%`, `100%`), exact `Width (mm)` / `Height (mm)` input with aspect lock, and direct corner drag handle on the preview.
  - **Multi-Up Layout:** Print `1`, `2`, or `4` documents per sheet.
  - Position (`Top` / `Center` / `Bottom`), Border (`None` / `Solid` / `Dashed`), and **Drag-to-Reorder** pages.
- **Undo / Redo:** `Ctrl+Z` / `Ctrl+Y` (and toolbar buttons).
- **Export & Print:**
  - One-click **Direct Offline 300 DPI Multi-Page PDF** export (`pdf-export.js`).
  - **300 DPI PNG** export.
  - Exact `mm` CSS `@media print` rules for Chrome Print.

## Usage

1. Download or clone this repository.
2. Double-click `index.html` to open it in Chrome or Edge.
3. For exact physical sizing when using browser Print (`Ctrl+P`), set:
   - **Paper size:** A4 (or matching Legal/Letter)
   - **Scale:** `100%` (Default)
   - **Margins:** `None`

## Project Structure

- `index.html` — Main UI, modes, controls, and crop modal
- `styles.css` — Studio theme and exact `@media print` layout rules
- `image-ops.js` — Homography perspective warp, auto-crop, cheque crop, and filters
- `pdf-export.js` — Pure-JS offline PDF 1.4 generator
- `app.js` — State, drag/drop, `Ctrl+V` paste, resize handles, undo/redo, and export
- `DESIGN.md` — Architecture and design notes
- `README.txt` — Quick Bengali offline guide
