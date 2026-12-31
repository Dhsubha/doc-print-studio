# DocPrint Studio — Design Spec

## Intent & Why
A **100% offline, privacy-first browser tool** (`HTML/CSS/JS`) built for a print shop / cyber cafe where phone-photographed ID cards (Aadhaar, Voter, PAN, DL) and documents are cleaned, straightened, arranged, and printed every day. All image processing happens locally inside Chrome — customer documents never leave the computer.

## Goals
- **Zero setup / 100% offline:** Double-click `index.html` to run. No server, no internet, no external CDN dependencies.
- **Fast shop workflow:** Upload via click, Drag & Drop, or direct `Ctrl+V` paste (ideal for WhatsApp Web screenshots/photos).
- **Real-world exact ID card sizing:** Default Aadhaar / standard CR80 card size (`85.6 mm × 54 mm`) with optional lamination bleed (`88 mm × 56 mm`).
- **4-corner perspective straightening:** Drag 4 corners on any tilted phone photo to flatten it into a straight rectangle.
- **Phone photo cleanup:** Shadow removal (background flattening), **Magic Color**, **Clean B&W (Xerox)**, **Grayscale**, plus Brightness, Contrast, and Sharpness sliders.
- **Two main print modes:**
  1. **ID Card Mode (Front & Back):** Pair Front + Back side-by-side or stacked; print 1 pair or up to 4 pairs (8 cards) on a single A4 sheet with optional dashed cut marks and fold line.
  2. **Document Mode:** Multi-page document cleaner & A4/Legal/Letter print layout (Portrait/Landscape, margins, reorder/delete pages).
- **Print & Export:** Exact `mm` CSS `@media print` layout for 1-click Chrome Print / Save as PDF, plus direct **Download Sheet (300 DPI PNG)**.

## Non-Goals / Anti-Goals
- No cloud upload, accounts, analytics, or external libraries requiring internet.
- No server setup in v1 (separate from the existing `subha-print-server` folder).
- No blurry CSS-only scaling on export — final output uses high-res Canvas rendering.

## Constraints
- Runs natively in modern Chromium browsers (Chrome / Edge) from `file://`.
- Exact physical print scale (`100%` / `Default` margins off in Chrome print dialog).
- Bengali + English friendly UI (uses Hind Siliguri if installed/cached, falls back cleanly to system UI fonts offline).

## Approaches Considered
1. **100% Offline Browser App (Vanilla HTML/CSS/JS + Canvas) — *Selected***
   - Zero setup, zero server, total customer privacy, exact CSS `mm` print preview, instant `Ctrl+V` paste from WhatsApp Web.
2. **Browser App + Local QR Bridge (Python/Node)**
   - Adds direct phone-to-PC photo push over Wi-Fi, but requires running a background server. Can be added later if needed.
3. **Python Desktop App (Tkinter/PyQt + OpenCV)**
   - Requires installation/packaging and has less flexible A4 print previewing than Chrome.

## Architecture & Files
All files live in a standalone folder `doc-print-studio/`:
- `index.html` — Two-mode shop UI (ID Card mode, Document mode), interactive crop modal, live A4 print preview.
- `styles.css` — Clean dark/light studio UI + exact `@media print` A4/Legal/Letter rules.
- `image-ops.js` — Pure JS Canvas image engine: 3×3 homography perspective warp, local illumination/shadow removal, Magic Color, adaptive B&W, sharpen, rotation/flip.
- `app.js` — State management, drag/drop & `Ctrl+V` paste handling, multi-pair ID sheet builder, multi-page document manager, print & 300 DPI PNG export.
