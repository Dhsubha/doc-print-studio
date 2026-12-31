/**
 * DocPrint Studio — 100% Offline Pure-JS PDF 1.4 Exporter
 * Zero external libraries or internet required.
 * Embeds each HTMLCanvasElement page as a crisp DCTDecode JPEG at exact physical mm size.
 */
window.PdfExporter = (function () {
  "use strict";

  const MM_TO_PT = 72 / 25.4;

  function dataUrlToBytes(dataUrl) {
    const base64 = dataUrl.split(",")[1];
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function encodeAscii(str) {
    const arr = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) arr[i] = str.charCodeAt(i) & 0xff;
    return arr;
  }

  function concatBytes(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }

  /**
   * Build a multi-page PDF Blob from page specs:
   *   pages: [{ canvas, widthMm, heightMm }]
   */
  function buildPdfBlob(pages, quality = 0.92) {
    if (!pages || pages.length === 0) {
      throw new Error("No pages to export");
    }

    const objects = [];
    const pushObj = (contentBytes) => {
      objects.push(contentBytes);
      return objects.length; // 1-indexed PDF object ID
    };

    // Reserve object 1 (Catalog) and 2 (Pages)
    pushObj(new Uint8Array(0));
    pushObj(new Uint8Array(0));

    const pageObjIds = [];

    for (const p of pages) {
      const cvs = p.canvas;
      const wPt = (p.widthMm * MM_TO_PT).toFixed(2);
      const hPt = (p.heightMm * MM_TO_PT).toFixed(2);
      const jpegBytes = dataUrlToBytes(cvs.toDataURL("image/jpeg", quality));

      const imgHeader = encodeAscii(
        `<< /Type /XObject /Subtype /Image /Width ${cvs.width} /Height ${cvs.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
      );
      const imgFooter = encodeAscii("\nendstream");
      const imgId = pushObj(concatBytes([imgHeader, jpegBytes, imgFooter]));

      const contentStream = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;
      const contentBytes = encodeAscii(
        `<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream`
      );
      const contentId = pushObj(contentBytes);

      const pageDict = encodeAscii(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] ` +
        `/Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`
      );
      pageObjIds.push(pushObj(pageDict));
    }

    // Fill Catalog (1) and Pages (2)
    objects[0] = encodeAscii("<< /Type /Catalog /Pages 2 0 R >>");
    objects[1] = encodeAscii(
      `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjIds.length} >>`
    );

    const chunks = [];
    const offsets = [0];
    chunks.push(encodeAscii("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n"));
    let pos = chunks[0].length;

    for (let i = 0; i < objects.length; i++) {
      offsets.push(pos);
      const head = encodeAscii(`${i + 1} 0 obj\n`);
      const tail = encodeAscii("\nendobj\n");
      chunks.push(head, objects[i], tail);
      pos += head.length + objects[i].length + tail.length;
    }

    const xrefPos = pos;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    }
    xref +=
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n` +
      `startxref\n${xrefPos}\n%%EOF\n`;
    chunks.push(encodeAscii(xref));

    return new Blob([concatBytes(chunks)], { type: "application/pdf" });
  }

  function downloadPdf(pages, filename, quality = 0.92) {
    const blob = buildPdfBlob(pages, quality);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return blob.size;
  }

  return {
    buildPdfBlob,
    downloadPdf,
  };
})();
