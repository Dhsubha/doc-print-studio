/**
 * DocPrint Studio — Pure JS Canvas Image Processing Engine (100% Offline)
 * Features:
 *  - 3x3 Homography solver & bilinear perspective warp (4-point straightening)
 *  - Shadow removal (local illumination normalization via fast downscaled box blur)
 *  - Enhancement modes: Original, Magic Color, Clean B&W (Xerox), Grayscale
 *  - Brightness, Contrast, Sharpness adjustments
 *  - Rotation (0/90/180/270) and Horizontal/Vertical flip
 */

window.ImageOps = (function () {
  "use strict";

  function clamp(v, min = 0, max = 255) {
    return v < min ? min : v > max ? max : v;
  }

  /**
   * Solve an 8x8 linear system A * x = b using Gaussian elimination with partial pivoting.
   */
  function solve8x8(A, b) {
    const n = 8;
    const M = A.map((row, i) => row.concat([b[i]]));

    for (let col = 0; col < n; col++) {
      let maxRow = col;
      let maxVal = Math.abs(M[col][col]);
      for (let r = col + 1; r < n; r++) {
        const val = Math.abs(M[r][col]);
        if (val > maxVal) {
          maxVal = val;
          maxRow = r;
        }
      }
      if (maxVal < 1e-12) return null;
      if (maxRow !== col) {
        const tmp = M[col];
        M[col] = M[maxRow];
        M[maxRow] = tmp;
      }

      const pivot = M[col][col];
      for (let r = col + 1; r < n; r++) {
        const factor = M[r][col] / pivot;
        if (factor === 0) continue;
        for (let c = col; c <= n; c++) {
          M[r][c] -= factor * M[col][c];
        }
      }
    }

    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let sum = M[r][n];
      for (let c = r + 1; c < n; c++) {
        sum -= M[r][c] * x[c];
      }
      x[r] = sum / M[r][r];
    }
    return x;
  }

  /**
   * Compute 3x3 homography mapping destination (dx,dy) -> source (sx,sy).
   * Using inverse mapping ensures zero holes in the output image.
   */
  function computeHomography(dstPts, srcPts) {
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const dx = dstPts[i].x;
      const dy = dstPts[i].y;
      const sx = srcPts[i].x;
      const sy = srcPts[i].y;
      A.push([dx, dy, 1, 0, 0, 0, -dx * sx, -dy * sx]);
      b.push(sx);
      A.push([0, 0, 0, dx, dy, 1, -dx * sy, -dy * sy]);
      b.push(sy);
    }
    const h = solve8x8(A, b);
    if (!h) return null;
    return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  }

  function dist(p, q) {
    return Math.hypot(p.x - q.x, p.y - q.y);
  }

  /**
   * Load an image element / bitmap / canvas and produce a rotated/flipped source canvas.
   */
  function createOrientedCanvas(source, rotationDeg = 0, flipH = false) {
    const sw = source.naturalWidth || source.width;
    const sh = source.naturalHeight || source.height;
    const rot = ((rotationDeg % 360) + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const cw = swap ? sh : sw;
    const ch = swap ? sw : sh;

    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");

    ctx.translate(cw / 2, ch / 2);
    if (rot !== 0) ctx.rotate((rot * Math.PI) / 180);
    if (flipH) ctx.scale(-1, 1);
    ctx.drawImage(source, -sw / 2, -sh / 2, sw, sh);
    return canvas;
  }

  /**
   * Perspective-warp a quadrilateral from sourceCanvas to a flat rectangle.
   * quadPts: array of 4 normalized points [{x,y}] in [0..1] ordered: TL, TR, BR, BL.
   * If targetAspect (w/h) is provided (e.g. 85.6/54 for ID card), output fits nicely without stretching.
   * maxDim caps output dimension to keep editing snappy while preserving crisp print quality.
   */
  function warpPerspective(sourceCanvas, quadPts, options = {}) {
    const sw = sourceCanvas.width;
    const sh = sourceCanvas.height;
    const maxDim = options.maxDim || 2000;

    // Default full image if no quad
    const pts = (quadPts && quadPts.length === 4)
      ? quadPts.map((p) => ({ x: p.x * sw, y: p.y * sh }))
      : [
          { x: 0, y: 0 },
          { x: sw, y: 0 },
          { x: sw, y: sh },
          { x: 0, y: sh },
        ];

    // Check if quad is essentially the full un-rotated image
    const isIdentity =
      pts[0].x <= 1 && pts[0].y <= 1 &&
      pts[1].x >= sw - 1 && pts[1].y <= 1 &&
      pts[2].x >= sw - 1 && pts[2].y >= sh - 1 &&
      pts[3].x <= 1 && pts[3].y >= sh - 1;

    if (isIdentity && !options.forceWarp) {
      let dw = sw;
      let dh = sh;
      if (Math.max(dw, dh) > maxDim) {
        const scale = maxDim / Math.max(dw, dh);
        dw = Math.round(dw * scale);
        dh = Math.round(dh * scale);
      }
      const out = document.createElement("canvas");
      out.width = dw;
      out.height = dh;
      out.getContext("2d").drawImage(sourceCanvas, 0, 0, dw, dh);
      return out;
    }

    const topW = dist(pts[0], pts[1]);
    const botW = dist(pts[3], pts[2]);
    const leftH = dist(pts[0], pts[3]);
    const rightH = dist(pts[1], pts[2]);

    let dw = Math.max(100, Math.round(Math.max(topW, botW)));
    let dh = Math.max(100, Math.round(Math.max(leftH, rightH)));

    if (options.targetAspect && options.targetAspect > 0) {
      // Gently preserve requested card aspect while keeping best resolution
      const currentAspect = dw / dh;
      if (currentAspect > options.targetAspect) {
        dh = Math.round(dw / options.targetAspect);
      } else {
        dw = Math.round(dh * options.targetAspect);
      }
    }

    if (Math.max(dw, dh) > maxDim) {
      const scale = maxDim / Math.max(dw, dh);
      dw = Math.max(100, Math.round(dw * scale));
      dh = Math.max(100, Math.round(dh * scale));
    }

    const dstPts = [
      { x: 0, y: 0 },
      { x: dw - 1, y: 0 },
      { x: dw - 1, y: dh - 1 },
      { x: 0, y: dh - 1 },
    ];

    const H = computeHomography(dstPts, pts);
    if (!H) {
      const fallback = document.createElement("canvas");
      fallback.width = dw;
      fallback.height = dh;
      fallback.getContext("2d").drawImage(sourceCanvas, 0, 0, dw, dh);
      return fallback;
    }

    const srcCtx = sourceCanvas.getContext("2d", { willReadFrequently: true });
    const srcImg = srcCtx.getImageData(0, 0, sw, sh);
    const sData = srcImg.data;

    const out = document.createElement("canvas");
    out.width = dw;
    out.height = dh;
    const dstCtx = out.getContext("2d");
    const dstImg = dstCtx.createImageData(dw, dh);
    const dData = dstImg.data;

    const h0 = H[0], h1 = H[1], h2 = H[2];
    const h3 = H[3], h4 = H[4], h5 = H[5];
    const h6 = H[6], h7 = H[7], h8 = H[8];

    const sw1 = sw - 1;
    const sh1 = sh - 1;

    for (let y = 0; y < dh; y++) {
      const rowOffset = y * dw * 4;
      const y1 = h1 * y + h2;
      const y4 = h4 * y + h5;
      const y7 = h7 * y + h8;

      for (let x = 0; x < dw; x++) {
        const w = h6 * x + y7;
        const sx = (h0 * x + y1) / w;
        const sy = (h3 * x + y4) / w;
        const di = rowOffset + x * 4;

        if (sx < 0 || sy < 0 || sx > sw1 || sy > sh1) {
          dData[di] = 255;
          dData[di + 1] = 255;
          dData[di + 2] = 255;
          dData[di + 3] = 255;
          continue;
        }

        const x0 = sx | 0;
        const y0 = sy | 0;
        const x1 = x0 < sw1 ? x0 + 1 : sw1;
        const y1i = y0 < sh1 ? y0 + 1 : sh1;
        const fx = sx - x0;
        const fy = sy - y0;
        const ifx = 1 - fx;
        const ify = 1 - fy;

        const w00 = ifx * ify;
        const w10 = fx * ify;
        const w01 = ifx * fy;
        const w11 = fx * fy;

        const i00 = (y0 * sw + x0) * 4;
        const i10 = (y0 * sw + x1) * 4;
        const i01 = (y1i * sw + x0) * 4;
        const i11 = (y1i * sw + x1) * 4;

        dData[di] = sData[i00] * w00 + sData[i10] * w10 + sData[i01] * w01 + sData[i11] * w11;
        dData[di + 1] = sData[i00 + 1] * w00 + sData[i10 + 1] * w10 + sData[i01 + 1] * w01 + sData[i11 + 1] * w11;
        dData[di + 2] = sData[i00 + 2] * w00 + sData[i10 + 2] * w10 + sData[i01 + 2] * w01 + sData[i11 + 2] * w11;
        dData[di + 3] = 255;
      }
    }

    dstCtx.putImageData(dstImg, 0, 0);
    return out;
  }

  /**
   * Compute a fast smooth illumination map (estimated background lighting/shadows)
   * by downscaling the canvas, running a small separable box blur, and reading back.
   */
  function estimateBackgroundMap(srcCanvas, targetW, targetH, radiusRatio = 0.04) {
    const scale = 10;
    const bw = Math.max(16, Math.round(targetW / scale));
    const bh = Math.max(16, Math.round(targetH / scale));

    const bg = document.createElement("canvas");
    bg.width = bw;
    bg.height = bh;
    const bctx = bg.getContext("2d", { willReadFrequently: true });
    bctx.drawImage(srcCanvas, 0, 0, bw, bh);

    // Local bright-envelope blur: 2 passes of separable box blur after grayscale max-push
    const img = bctx.getImageData(0, 0, bw, bh);
    const data = img.data;
    const lum = new Float32Array(bw * bh);
    for (let i = 0; i < bw * bh; i++) {
      const p = i * 4;
      lum[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    }

    // Dilation pass so dark text doesn't pull the estimated paper brightness down
    const radius = Math.max(2, Math.round(Math.min(bw, bh) * radiusRatio));
    const dilH = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        let m = 0;
        const xStart = Math.max(0, x - radius);
        const xEnd = Math.min(bw - 1, x + radius);
        for (let kx = xStart; kx <= xEnd; kx++) {
          const v = lum[y * bw + kx];
          if (v > m) m = v;
        }
        dilH[y * bw + x] = m;
      }
    }
    const dil = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        let m = 0;
        const yStart = Math.max(0, y - radius);
        const yEnd = Math.min(bh - 1, y + radius);
        for (let ky = yStart; ky <= yEnd; ky++) {
          const v = dilH[ky * bw + x];
          if (v > m) m = v;
        }
        dil[y * bw + x] = m;
      }
    }

    // Smooth box blur pass
    const blurR = Math.max(2, Math.round(radius * 1.4));
    const tmp = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        let sum = 0;
        let cnt = 0;
        const xStart = Math.max(0, x - blurR);
        const xEnd = Math.min(bw - 1, x + blurR);
        for (let kx = xStart; kx <= xEnd; kx++) {
          sum += dil[y * bw + kx];
          cnt++;
        }
        tmp[y * bw + x] = sum / cnt;
      }
    }
    const smooth = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        let sum = 0;
        let cnt = 0;
        const yStart = Math.max(0, y - blurR);
        const yEnd = Math.min(bh - 1, y + blurR);
        for (let ky = yStart; ky <= yEnd; ky++) {
          sum += tmp[ky * bw + x];
          cnt++;
        }
        smooth[y * bw + x] = Math.max(60, sum / cnt);
      }
    }

    // Upscale back to (targetW x targetH) via canvas smooth interpolation
    const out = img;
    for (let i = 0; i < bw * bh; i++) {
      const v = clamp(Math.round(smooth[i]));
      const p = i * 4;
      out.data[p] = v;
      out.data[p + 1] = v;
      out.data[p + 2] = v;
      out.data[p + 3] = 255;
    }
    bctx.putImageData(out, 0, 0);

    const fullBg = document.createElement("canvas");
    fullBg.width = targetW;
    fullBg.height = targetH;
    const fctx = fullBg.getContext("2d", { willReadFrequently: true });
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = "high";
    fctx.drawImage(bg, 0, 0, targetW, targetH);
    return fctx.getImageData(0, 0, targetW, targetH).data;
  }

  /**
   * Apply unsharp-mask style sharpening in place on ImageData.
   */
  function applySharpen(imgData, amount) {
    if (!amount || amount <= 0) return;
    const w = imgData.width;
    const h = imgData.height;
    const src = new Uint8ClampedArray(imgData.data);
    const dst = imgData.data;
    const strength = Math.min(2.0, amount / 50);

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        const up = ((y - 1) * w + x) * 4;
        const dn = ((y + 1) * w + x) * 4;
        const lt = (y * w + (x - 1)) * 4;
        const rt = (y * w + (x + 1)) * 4;

        for (let c = 0; c < 3; c++) {
          const center = src[i + c];
          const avg = (src[up + c] + src[dn + c] + src[lt + c] + src[rt + c]) * 0.25;
          dst[i + c] = clamp(center + (center - avg) * strength);
        }
      }
    }
  }

  /**
   * Main processing pipeline:
   *  - filter: 'original' | 'magic' | 'bw' | 'gray'
   *  - brightness: -50..50
   *  - contrast: -50..50
   *  - sharpness: 0..100
   *  - removeShadow: boolean
   */
  function enhanceCanvas(warpedCanvas, settings = {}) {
    const filter = settings.filter || "original";
    const brightness = Number(settings.brightness || 0);
    const contrast = Number(settings.contrast || 0);
    const sharpness = Number(settings.sharpness || 0);
    const removeShadow = Boolean(settings.removeShadow);

    const w = warpedCanvas.width;
    const h = warpedCanvas.height;

    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    const ctx = out.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(warpedCanvas, 0, 0);

    const needsPixelPass =
      filter !== "original" ||
      removeShadow ||
      brightness !== 0 ||
      contrast !== 0 ||
      sharpness > 0;

    if (!needsPixelPass) return out;

    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;

    let bgData = null;
    if (removeShadow || filter === "magic" || filter === "bw" || filter === "idbw" || filter === "cheque") {
      // Larger envelope radius on ID cards prevents washing out portrait faces
      const rRatio = filter === "idbw" ? 0.095 : filter === "cheque" ? 0.05 : 0.04;
      bgData = estimateBackgroundMap(warpedCanvas, w, h, rRatio);
    }

    // Contrast factor (-50..50)
    const cVal = contrast * 2.55;
    const contrastFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));
    const brightOffset = brightness * 1.8;

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];

      if (bgData && (removeShadow || filter === "magic" || filter === "bw" || filter === "idbw" || filter === "cheque")) {
        const bg = bgData[i]; // R=G=B
        const scale = 248 / bg;
        if (filter === "magic") {
          r = clamp(r * scale);
          g = clamp(g * scale);
          b = clamp(b * scale);
          // Soft document whitening & vibrant ink/photo boost
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum > 188) {
            const push = (lum - 188) / 67;
            r = r + (255 - r) * push * 0.85;
            g = g + (255 - g) * push * 0.85;
            b = b + (255 - b) * push * 0.85;
          } else {
            // Boost color slightly on dark/mid details (stamps, photos, logos)
            const sat = 1.18;
            r = clamp(lum + (r - lum) * sat);
            g = clamp(lum + (g - lum) * sat);
            b = clamp(lum + (b - lum) * sat);
            // Deepen ink slightly
            r = clamp(r * 0.92);
            g = clamp(g * 0.92);
            b = clamp(b * 0.92);
          }
        } else if (filter === "idbw") {
          // ID Card B&W: preserves portrait photo midtones, faint text, and barcodes cleanly
          const nr = clamp(r * scale);
          const ng = clamp(g * scale);
          const nb = clamp(b * scale);
          const lum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
          const st = Math.max(0, Math.min(1, (lum - 68) / (236 - 68)));
          let outL = Math.pow(st, 2.15) * 255;
          if (outL > 205) {
            const a = Math.min(1, (outL - 205) / 26);
            outL = outL * (1 - a) + 255 * a;
          }
          r = g = b = clamp(outL);
        } else if (filter === "cheque") {
          // Bank Cheque B&W: red-channel blend boosts blue pen ink & bank logo while fading blue tint
          const nr = clamp(r * scale);
          const ng = clamp(g * scale);
          const nb = clamp(b * scale);
          const baseL = 0.299 * nr + 0.587 * ng + 0.114 * nb;
          const inkL = 0.55 * nr + 0.45 * baseL;
          const st = Math.max(0, Math.min(1, (inkL - 112) / (226 - 112)));
          let outL = Math.pow(st, 1.55) * 255;
          if (outL > 196) {
            const a = Math.min(1, (outL - 196) / 24);
            outL = outL * (1 - a) + 255 * a;
          }
          r = g = b = clamp(outL);
        } else if (filter === "bw") {
          const nr = clamp(r * scale);
          const ng = clamp(g * scale);
          const nb = clamp(b * scale);
          const lum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
          // Crisp Xerox S-curve (keeps thin strokes readable, pure white paper)
          let outL;
          if (lum > 175) {
            outL = 255;
          } else if (lum < 95) {
            outL = clamp((lum / 95) * 40);
          } else {
            const t = (lum - 95) / 80;
            outL = clamp(40 + t * t * 215);
          }
          r = g = b = outL;
        } else if (removeShadow) {
          r = clamp(r * scale);
          g = clamp(g * scale);
          b = clamp(b * scale);
        }
      }

      if (filter === "gray") {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        r = g = b = lum;
      }

      if (contrast !== 0) {
        r = contrastFactor * (r - 128) + 128;
        g = contrastFactor * (g - 128) + 128;
        b = contrastFactor * (b - 128) + 128;
      }

      if (brightness !== 0) {
        r += brightOffset;
        g += brightOffset;
        b += brightOffset;
      }

      d[i] = clamp(r);
      d[i + 1] = clamp(g);
      d[i + 2] = clamp(b);
    }

    if (sharpness > 0) {
      applySharpen(imgData, sharpness);
    }

    ctx.putImageData(imgData, 0, 0);
    return out;
  }

  /**
   * Full pipeline from an HTMLImageElement to a ready-to-print canvas.
   */
  function processImage(imgEl, state, options = {}) {
    const oriented = createOrientedCanvas(imgEl, state.rotation || 0, state.flipH || false);
    const warped = warpPerspective(oriented, state.quad, {
      maxDim: options.maxDim || 1800,
      targetAspect: options.targetAspect || null,
    });
    return enhanceCanvas(warped, state.settings || {});
  }

  /**
   * Convert mm to pixels at a given DPI.
   */
  function mmToPx(mm, dpi = 300) {
    return (mm / 25.4) * dpi;
  }

  /**
   * Detect the 4 corners (TL, TR, BR, BL normalized 0..1) of a document/ID card
   * photographed on a contrasting background (table, desk, cloth, hand, etc.).
   * Fast pure-JS algorithm:
   *  1. Downscale to <=320px
   *  2. Estimate background color from outer border pixels
   *  3. Build foreground mask (color distance from background + luminance/edge boost)
   *  4. Find largest connected component's extreme corners (x+y / x-y)
   *  5. Validate area & convexity; return null if low confidence.
   */
  function detectDocumentQuad(sourceCanvas) {
    const sw = sourceCanvas.width;
    const sh = sourceCanvas.height;
    if (sw < 40 || sh < 40) return null;

    const maxS = 320;
    const scale = Math.min(1, maxS / Math.max(sw, sh));
    const w = Math.max(32, Math.round(sw * scale));
    const h = Math.max(32, Math.round(sh * scale));

    const tmp = document.createElement("canvas");
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(sourceCanvas, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    // 1. Sample border pixels to estimate median-like background RGB
    const borderSamplesR = [];
    const borderSamplesG = [];
    const borderSamplesB = [];
    const step = Math.max(1, Math.floor(Math.min(w, h) / 40));
    const pad = Math.max(2, Math.floor(Math.min(w, h) * 0.02));

    for (let x = pad; x < w - pad; x += step) {
      for (const y of [pad, h - 1 - pad]) {
        const i = (y * w + x) * 4;
        borderSamplesR.push(data[i]);
        borderSamplesG.push(data[i + 1]);
        borderSamplesB.push(data[i + 2]);
      }
    }
    for (let y = pad; y < h - pad; y += step) {
      for (const x of [pad, w - 1 - pad]) {
        const i = (y * w + x) * 4;
        borderSamplesR.push(data[i]);
        borderSamplesG.push(data[i + 1]);
        borderSamplesB.push(data[i + 2]);
      }
    }

    const median = (arr) => {
      const s = arr.slice().sort((a, b) => a - b);
      return s[s.length >> 1] || 0;
    };
    const bgR = median(borderSamplesR);
    const bgG = median(borderSamplesG);
    const bgB = median(borderSamplesB);
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

    // Compute color distance of every pixel from background
    const dists = new Float32Array(w * h);
    let maxDist = 0;
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      const dr = data[p] - bgR;
      const dg = data[p + 1] - bgG;
      const db = data[p + 2] - bgB;
      const d = Math.hypot(dr, dg, db);
      dists[i] = d;
      if (d > maxDist) maxDist = d;
    }

    // If background and foreground are nearly identical, don't force a bad crop
    if (maxDist < 55) return null;

    // Threshold: adapt gently to image contrast
    const thresh = Math.max(30, Math.min(75, maxDist * 0.24));
    const mask = new Uint8Array(w * h);
    let fgCount = 0;
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      const lum = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      // Document/card on darker table OR strongly different color
      const isFg = dists[i] > thresh || (bgLum < 120 && lum > bgLum + 55);
      if (isFg) {
        mask[i] = 1;
        fgCount++;
      }
    }

    // If foreground covers almost nothing or almost everything, skip auto crop
    const totalPx = w * h;
    if (fgCount < totalPx * 0.12 || fgCount > totalPx * 0.94) {
      return null;
    }

    // Simple 1-pass erosion (3x3) to kill thin table speckles/noise
    const clean = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        let sum = 0;
        for (let ky = -1; ky <= 1; ky++) {
          const row = (y + ky) * w + x;
          sum += mask[row - 1] + mask[row] + mask[row + 1];
        }
        if (sum >= 6) clean[y * w + x] = 1;
      }
    }

    // Find extreme corners of the largest connected component using BFS
    const visited = new Uint8Array(w * h);
    let bestSize = 0;
    let bestPts = null;

    const queue = new Int32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const start = y * w + x;
        if (!clean[start] || visited[start]) continue;

        let head = 0;
        let tail = 0;
        queue[tail++] = start;
        visited[start] = 1;

        let minSum = Infinity, maxSum = -Infinity;
        let minDiff = Infinity, maxDiff = -Infinity;
        let tl = { x, y }, br = { x, y }, tr = { x, y }, bl = { x, y };

        while (head < tail) {
          const idx = queue[head++];
          const cy = (idx / w) | 0;
          const cx = idx - cy * w;

          const s = cx + cy;
          const df = cx - cy;
          if (s < minSum) { minSum = s; tl = { x: cx, y: cy }; }
          if (s > maxSum) { maxSum = s; br = { x: cx, y: cy }; }
          if (df > maxDiff) { maxDiff = df; tr = { x: cx, y: cy }; }
          if (df < minDiff) { minDiff = df; bl = { x: cx, y: cy }; }

          // 4-neighbors
          if (cx > 0) {
            const ni = idx - 1;
            if (clean[ni] && !visited[ni]) { visited[ni] = 1; queue[tail++] = ni; }
          }
          if (cx < w - 1) {
            const ni = idx + 1;
            if (clean[ni] && !visited[ni]) { visited[ni] = 1; queue[tail++] = ni; }
          }
          if (cy > 0) {
            const ni = idx - w;
            if (clean[ni] && !visited[ni]) { visited[ni] = 1; queue[tail++] = ni; }
          }
          if (cy < h - 1) {
            const ni = idx + w;
            if (clean[ni] && !visited[ni]) { visited[ni] = 1; queue[tail++] = ni; }
          }
        }

        if (tail > bestSize) {
          bestSize = tail;
          bestPts = [tl, tr, br, bl];
        }
      }
    }

    if (!bestPts || bestSize < totalPx * 0.14) return null;

    // Validate quad area (shoelace formula)
    const area =
      0.5 *
      Math.abs(
        bestPts[0].x * bestPts[1].y - bestPts[1].x * bestPts[0].y +
        bestPts[1].x * bestPts[2].y - bestPts[2].x * bestPts[1].y +
        bestPts[2].x * bestPts[3].y - bestPts[3].x * bestPts[2].y +
        bestPts[3].x * bestPts[0].y - bestPts[0].x * bestPts[3].y
      );

    if (area < totalPx * 0.16 || area > totalPx * 0.96) return null;

    // Normalize to 0..1 with tiny outward breathing margin (1%) so card borders never clip
    const cxMean = (bestPts[0].x + bestPts[1].x + bestPts[2].x + bestPts[3].x) / 4;
    const cyMean = (bestPts[0].y + bestPts[1].y + bestPts[2].y + bestPts[3].y) / 4;

    return bestPts.map((p) => {
      const px = p.x + (p.x - cxMean) * 0.015;
      const py = p.y + (p.y - cyMean) * 0.015;
      return {
        x: Math.max(0, Math.min(1, px / (w - 1))),
        y: Math.max(0, Math.min(1, py / (h - 1))),
      };
    });
  }

  /**
   * Detect a bank cheque leaf quad, excluding patterned cloth/desk background
   * and the left perforation tear stub.
   */
  function detectChequeQuad(sourceCanvas) {
    const sw = sourceCanvas.width;
    const sh = sourceCanvas.height;
    if (sw < 100 || sh < 60) return null;

    const maxS = 640;
    const scale = Math.min(1, maxS / Math.max(sw, sh));
    const w = Math.max(64, Math.round(sw * scale));
    const h = Math.max(40, Math.round(sh * scale));

    const tmp = document.createElement("canvas");
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(sourceCanvas, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;

    const lumAt = (x, y) => {
      const i = (y * w + x) * 4;
      return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    };
    const satAt = (x, y) => {
      const i = (y * w + x) * 4;
      const mx = Math.max(d[i], d[i + 1], d[i + 2]);
      const mn = Math.min(d[i], d[i + 1], d[i + 2]);
      return mx === 0 ? 0 : ((mx - mn) / mx) * 255;
    };

    const fitLine = (pts) => {
      const solve = (arr) => {
        let sx = 0, sy = 0, sxx = 0, sxy = 0;
        for (const p of arr) { sx += p[0]; sy += p[1]; sxx += p[0] * p[0]; sxy += p[0] * p[1]; }
        const n = arr.length;
        const den = n * sxx - sx * sx;
        if (Math.abs(den) < 1e-6) return { m: 0, b: sy / n };
        const m = (n * sxy - sx * sy) / den;
        return { m, b: (sy - m * sx) / n };
      };
      let line = solve(pts);
      const res = pts.map((p) => Math.abs(p[1] - (line.m * p[0] + line.b)));
      const sorted = res.slice().sort((a, b) => a - b);
      const thr = (sorted[Math.floor(sorted.length * 0.75)] || 0) + 4;
      const inliers = pts.filter((p, i) => res[i] <= thr);
      if (inliers.length >= 5) line = solve(inliers);
      return line;
    };

    // Detect top & bottom paper edges across sampled columns
    const tops = [];
    const bots = [];
    for (let k = 0; k < 36; k++) {
      const x = Math.round(w * (0.12 + (0.8 * k) / 35));
      let topY = -1;
      let botY = -1;
      for (let y = 0; y < h; y++) {
        if (lumAt(x, y) > 90 && satAt(x, y) < 115) {
          topY = y;
          break;
        }
      }
      for (let y = h - 1; y >= 0; y--) {
        if (lumAt(x, y) > 90 && satAt(x, y) < 115) {
          botY = y;
          break;
        }
      }
      if (topY >= 0 && botY - topY > h * 0.35) {
        tops.push([x, topY]);
        bots.push([x, botY]);
      }
    }

    if (tops.length < 6 || bots.length < 6) return detectDocumentQuad(sourceCanvas);
    const topL = fitLine(tops);
    const botL = fitLine(bots);

    // Detect left perforation tear seam (strong vertical edge in 1.5%..12% width)
    const xStart = Math.max(2, Math.floor(w * 0.015));
    const xEnd = Math.min(w - 2, Math.floor(w * 0.12));
    const yStart = Math.floor(h * 0.15);
    const yEnd = Math.floor(h * 0.85);
    let bestX = xStart;
    let bestScore = -1;
    for (let x = xStart; x <= xEnd; x++) {
      let score = 0;
      for (let y = yStart; y < yEnd; y += 2) {
        score += Math.abs(lumAt(Math.min(w - 1, x + 1), y) - lumAt(Math.max(0, x - 1), y));
      }
      if (score > bestScore) { bestScore = score; bestX = x; }
    }

    // Refine tilted perforation line across Y
    const perfPts = [];
    for (let k = 0; k < 16; k++) {
      const y = Math.round(h * (0.12 + (0.76 * k) / 15));
      let px = bestX;
      let ps = -1;
      for (let x = Math.max(1, bestX - 16); x <= Math.min(w - 2, bestX + 16); x++) {
        const sc = Math.abs(lumAt(x + 1, y) - lumAt(x - 1, y));
        if (sc > ps) { ps = sc; px = x; }
      }
      perfPts.push([y, px]);
    }
    const leftL = fitLine(perfPts);
    const avgGap = (bestScore / ((yEnd - yStart) / 2));
    const useLeft = avgGap > 10;

    const yTL0 = topL.m * bestX + topL.b;
    const yBL0 = botL.m * bestX + botL.b;
    const xTL = useLeft ? Math.max(0, leftL.m * yTL0 + leftL.b + 3) : 0;
    const xBL = useLeft ? Math.max(0, leftL.m * yBL0 + leftL.b + 3) : 0;
    const xTR = w - 1;
    const xBR = w - 1;

    return [
      { x: Math.max(0, Math.min(1, xTL / (w - 1))), y: Math.max(0, Math.min(1, (topL.m * xTL + topL.b + 2) / (h - 1))) },
      { x: Math.max(0, Math.min(1, xTR / (w - 1))), y: Math.max(0, Math.min(1, (topL.m * xTR + topL.b + 2) / (h - 1))) },
      { x: Math.max(0, Math.min(1, xBR / (w - 1))), y: Math.max(0, Math.min(1, (botL.m * xBR + botL.b - 2) / (h - 1))) },
      { x: Math.max(0, Math.min(1, xBL / (w - 1))), y: Math.max(0, Math.min(1, (botL.m * xBL + botL.b - 2) / (h - 1))) },
    ];
  }

  return {
    createOrientedCanvas,
    warpPerspective,
    enhanceCanvas,
    processImage,
    detectDocumentQuad,
    detectChequeQuad,
    mmToPx,
  };
})();
