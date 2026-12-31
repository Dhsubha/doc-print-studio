/**
 * DocPrint Studio — Main Application Controller (100% Offline)
 */
(function () {
  "use strict";

  const CARD_PRESETS = {
    cr80: { w: 85.6, h: 54.0, label: "85.6 × 54 mm (Aadhaar Exact)" },
    laminate: { w: 88.0, h: 56.0, label: "88 × 56 mm (Lamination)" },
    voter: { w: 90.0, h: 58.0, label: "90 × 58 mm (Large ID)" },
  };

  const PAPER_SIZES = {
    a4: { w: 210, h: 297, label: "A4" },
    legal: { w: 215.9, h: 355.6, label: "Legal" },
    letter: { w: 215.9, h: 279.4, label: "Letter" },
  };

  function defaultSettings() {
    return {
      filter: "original",
      removeShadow: false,
      brightness: 0,
      contrast: 0,
      sharpness: 0,
    };
  }

  function defaultQuad() {
    return [
      { x: 0.0, y: 0.0 },
      { x: 1.0, y: 0.0 },
      { x: 1.0, y: 1.0 },
      { x: 0.0, y: 1.0 },
    ];
  }

  function cloneSettings(s) {
    return {
      filter: s.filter,
      removeShadow: Boolean(s.removeShadow),
      brightness: Number(s.brightness || 0),
      contrast: Number(s.contrast || 0),
      sharpness: Number(s.sharpness || 0),
    };
  }

  function createEmptyItem(name = "") {
    return {
      id: "img_" + Math.random().toString(36).slice(2, 10),
      name,
      img: null,
      rotation: 0,
      flipH: false,
      quad: defaultQuad(),
      settings: defaultSettings(),
      docScale: 100, // 15..100 %
      docCustomW: null, // optional explicit width in mm
      docCustomH: null, // optional explicit height in mm
      docPos: "center", // 'top' | 'center' | 'bottom'
      docBorder: "none", // 'none' | 'solid' | 'dashed'
      processedUrl: null,
      processedCanvas: null,
    };
  }

  function cloneItem(item) {
    if (!item) return createEmptyItem("");
    return {
      id: item.id,
      name: item.name,
      img: item.img,
      rotation: item.rotation || 0,
      flipH: Boolean(item.flipH),
      quad: item.quad ? item.quad.map((p) => ({ x: p.x, y: p.y })) : defaultQuad(),
      settings: cloneSettings(item.settings || defaultSettings()),
      docScale: Number(item.docScale || 100),
      docCustomW: item.docCustomW ?? null,
      docCustomH: item.docCustomH ?? null,
      docPos: item.docPos || "center",
      docBorder: item.docBorder || "none",
      processedUrl: item.processedUrl,
      processedCanvas: item.processedCanvas,
    };
  }

  // Application State
  const state = {
    mode: "id", // 'id' | 'doc'
    zoom: 0.62,
    activeSlot: "front", // 'front' | 'back'
    editingPairIndex: -1,
    docLockAspect: true,
    idCurrent: {
      front: createEmptyItem("Front"),
      back: createEmptyItem("Back"),
    },
    idPairs: [], // array of { id, frontDataUrl, backDataUrl, frontCanvas, backCanvas, frontItem, backItem }
    idLayout: {
      preset: "cr80",
      orient: "auto", // 'auto' | 'landscape' | 'portrait'
      fit: "contain", // 'contain' | 'fill'
      arrange: "side", // 'side' | 'stack'
      border: "dashed", // 'dashed' | 'solid' | 'none'
      gap: 6,
      foldLine: false,
      centerV: false,
    },
    autoCropOnLoad: true,
    docs: [], // array of items
    activeDocIndex: -1,
    docLayout: {
      paper: "a4",
      orient: "portrait",
      margin: 6,
      fit: "contain",
      perSheet: 1,
    },
  };

  // Undo / Redo History
  const undoStack = [];
  const redoStack = [];
  const MAX_HISTORY = 25;

  function captureSnapshot() {
    return {
      mode: state.mode,
      activeSlot: state.activeSlot,
      editingPairIndex: state.editingPairIndex,
      idCurrent: {
        front: cloneItem(state.idCurrent.front),
        back: cloneItem(state.idCurrent.back),
      },
      idPairs: state.idPairs.map((p) => ({
        id: p.id,
        frontDataUrl: p.frontDataUrl,
        backDataUrl: p.backDataUrl,
        frontCanvas: p.frontCanvas,
        backCanvas: p.backCanvas,
        frontItem: p.frontItem ? cloneItem(p.frontItem) : null,
        backItem: p.backItem ? cloneItem(p.backItem) : null,
      })),
      docs: state.docs.map(cloneItem),
      activeDocIndex: state.activeDocIndex,
    };
  }

  function restoreSnapshot(snap) {
    state.mode = snap.mode;
    state.activeSlot = snap.activeSlot;
    state.editingPairIndex = snap.editingPairIndex;
    state.idCurrent.front = cloneItem(snap.idCurrent.front);
    state.idCurrent.back = cloneItem(snap.idCurrent.back);
    state.idPairs = snap.idPairs.map((p) => ({ ...p }));
    state.docs = snap.docs.map(cloneItem);
    state.activeDocIndex = snap.activeDocIndex;
    el.modeIdBtn.classList.toggle("active", state.mode === "id");
    el.modeDocBtn.classList.toggle("active", state.mode === "doc");
    el.idPanel.classList.toggle("hidden", state.mode !== "id");
    el.docPanel.classList.toggle("hidden", state.mode !== "doc");
    updateHistoryButtons();
    renderAll();
  }

  function pushUndo() {
    undoStack.push(captureSnapshot());
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
    updateHistoryButtons();
  }

  function updateHistoryButtons() {
    if (el.undoBtn) el.undoBtn.disabled = undoStack.length === 0;
    if (el.redoBtn) el.redoBtn.disabled = redoStack.length === 0;
  }

  function doUndo() {
    if (!undoStack.length) return;
    redoStack.push(captureSnapshot());
    restoreSnapshot(undoStack.pop());
    showToast("↶ Undo হয়েছে");
  }

  function doRedo() {
    if (!redoStack.length) return;
    undoStack.push(captureSnapshot());
    restoreSnapshot(redoStack.pop());
    showToast("↷ Redo হয়েছে");
  }

  // DOM References
  const $ = (id) => document.getElementById(id);
  const el = {
    modeIdBtn: $("modeIdBtn"),
    modeDocBtn: $("modeDocBtn"),
    idPanel: $("idPanel"),
    docPanel: $("docPanel"),
    undoBtn: $("undoBtn"),
    redoBtn: $("redoBtn"),
    exportPngBtn: $("exportPngBtn"),
    exportPdfBtn: $("exportPdfBtn"),
    printBtn: $("printBtn"),

    // ID slots
    slotFront: $("slotFront"),
    slotBack: $("slotBack"),
    thumbFront: $("thumbFront"),
    thumbBack: $("thumbBack"),
    fileFront: $("fileFront"),
    fileBack: $("fileBack"),
    uploadFrontBtn: $("uploadFrontBtn"),
    uploadBackBtn: $("uploadBackBtn"),
    cropFrontBtn: $("cropFrontBtn"),
    cropBackBtn: $("cropBackBtn"),
    rotLeftBtn: $("rotLeftBtn"),
    rotRightBtn: $("rotRightBtn"),
    flipHBtn: $("flipHBtn"),
    swapBtn: $("swapBtn"),
    addPairBtn: $("addPairBtn"),
    cancelEditPairBtn: $("cancelEditPairBtn"),
    clearCurrentIdBtn: $("clearCurrentIdBtn"),
    pairQueueCard: $("pairQueueCard"),
    pairCount: $("pairCount"),
    pairList: $("pairList"),
    clearPairsBtn: $("clearPairsBtn"),

    // ID layout
    cardSizePreset: $("cardSizePreset"),
    idOrient: $("idOrient"),
    idFit: $("idFit"),
    autoCropChk: $("autoCropChk"),
    idArrange: $("idArrange"),
    idBorder: $("idBorder"),
    idGap: $("idGap"),
    idFoldLine: $("idFoldLine"),
    idCenterV: $("idCenterV"),

    // Docs
    docDropzone: $("docDropzone"),
    fileDocs: $("fileDocs"),
    docList: $("docList"),
    clearDocsBtn: $("clearDocsBtn"),
    docCropBtn: $("docCropBtn"),
    docRotLeftBtn: $("docRotLeftBtn"),
    docRotRightBtn: $("docRotRightBtn"),
    docFlipBtn: $("docFlipBtn"),
    docPaper: $("docPaper"),
    docOrient: $("docOrient"),
    docMargin: $("docMargin"),
    docFit: $("docFit"),
    docPerSheet: $("docPerSheet"),
    rangeDocScale: $("rangeDocScale"),
    valDocScale: $("valDocScale"),
    docSizeReadout: $("docSizeReadout"),
    docWidthMm: $("docWidthMm"),
    docHeightMm: $("docHeightMm"),
    docLockAspectBtn: $("docLockAspectBtn"),
    docScalePresets: $("docScalePresets"),
    docPos: $("docPos"),
    docBorder: $("docBorder"),
    applyDocLayoutAllBtn: $("applyDocLayoutAllBtn"),

    // Shared filters
    targetLabel: $("targetLabel"),
    applyAllBtn: $("applyAllBtn"),
    filterChips: $("filterChips"),
    removeShadowChk: $("removeShadowChk"),
    rangeBrightness: $("rangeBrightness"),
    rangeContrast: $("rangeContrast"),
    rangeSharpness: $("rangeSharpness"),
    valBrightness: $("valBrightness"),
    valContrast: $("valContrast"),
    valSharpness: $("valSharpness"),
    resetFiltersBtn: $("resetFiltersBtn"),

    // Stage
    stageStatus: $("stageStatus"),
    stageScroll: $("stageScroll"),
    sheetWrapper: $("sheetWrapper"),
    zoomOutBtn: $("zoomOutBtn"),
    zoomInBtn: $("zoomInBtn"),
    zoomFitBtn: $("zoomFitBtn"),
    zoomLabel: $("zoomLabel"),

    // Crop Modal
    cropModal: $("cropModal"),
    cropCanvas: $("cropCanvas"),
    cropOverlay: $("cropOverlay"),
    cropAutoBtn: $("cropAutoBtn"),
    cropChequeAutoBtn: $("cropChequeAutoBtn"),
    cropResetBtn: $("cropResetBtn"),
    cropCancelBtn: $("cropCancelBtn"),
    cropCancelBtn2: $("cropCancelBtn2"),
    cropApplyBtn: $("cropApplyBtn"),

    toast: $("toast"),
  };

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("show"), 2400);
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith("image/")) {
        reject(new Error("Please select an image file"));
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => resolve({ img, name: file.name || "pasted-image.png" });
        img.onerror = () => reject(new Error("Failed to load image"));
        img.src = e.target.result;
      };
      reader.onerror = () => reject(new Error("Failed to read file"));
      reader.readAsDataURL(file);
    });
  }

  function getActiveItem() {
    if (state.mode === "id") {
      return state.idCurrent[state.activeSlot];
    }
    if (state.activeDocIndex >= 0 && state.activeDocIndex < state.docs.length) {
      return state.docs[state.activeDocIndex];
    }
    return null;
  }

  function processItem(item) {
    if (!item || !item.img) {
      item.processedUrl = null;
      item.processedCanvas = null;
      return;
    }
    const maxDim = state.mode === "id" ? 1500 : 1900;
    const canvas = window.ImageOps.processImage(item.img, item, { maxDim });
    item.processedCanvas = canvas;
    item.processedUrl = canvas.toDataURL("image/jpeg", 0.94);
  }

  let sliderDebounce = null;
  function scheduleActiveProcess() {
    clearTimeout(sliderDebounce);
    sliderDebounce = setTimeout(() => {
      const item = getActiveItem();
      if (item && item.img) {
        processItem(item);
        renderAll();
      }
    }, 60);
  }

  function updateFilterUI() {
    const item = getActiveItem();
    if (state.mode === "id") {
      el.targetLabel.textContent = state.activeSlot === "front" ? "Front" : "Back";
    } else {
      el.targetLabel.textContent =
        state.activeDocIndex >= 0 ? `Page ${state.activeDocIndex + 1}` : "—";
    }

    const s = item ? item.settings : defaultSettings();
    el.filterChips.querySelectorAll(".chip").forEach((chip) => {
      chip.classList.toggle("active", chip.dataset.filter === s.filter);
    });
    el.removeShadowChk.checked = Boolean(s.removeShadow);
    el.rangeBrightness.value = s.brightness;
    el.rangeContrast.value = s.contrast;
    el.rangeSharpness.value = s.sharpness;
    el.valBrightness.textContent = s.brightness;
    el.valContrast.textContent = s.contrast;
    el.valSharpness.textContent = s.sharpness;
    updateDocLayoutUI();
  }

  function getDocPrintedDimsMm(doc) {
    const pInfo = PAPER_SIZES[state.docLayout.paper];
    const isLand = state.docLayout.orient === "landscape";
    const pw = isLand ? pInfo.h : pInfo.w;
    const ph = isLand ? pInfo.w : pInfo.h;
    const margin = Number(state.docLayout.margin || 0);
    const perSheet = Number(state.docLayout.perSheet || 1);
    const cols = perSheet === 4 ? 2 : 1;
    const rows = perSheet === 1 ? 1 : 2;
    const cellGap = perSheet === 1 ? 0 : 6;
    const availW = Math.max(10, (pw - margin * 2 - cellGap * (cols - 1)) / cols);
    const availH = Math.max(10, (ph - margin * 2 - cellGap * (rows - 1)) / rows);
    const scalePct = Math.max(15, Math.min(100, Number(doc && doc.docScale ? doc.docScale : 100))) / 100;

    if (doc && doc.docCustomW && doc.docCustomH) {
      return {
        w: Math.min(availW, Math.max(10, Number(doc.docCustomW))),
        h: Math.min(availH, Math.max(10, Number(doc.docCustomH))),
        pw, ph, margin, availW, availH,
      };
    }

    const boxW = availW * scalePct;
    const boxH = availH * scalePct;

    if (state.docLayout.fit === "fill" || state.docLayout.fit === "cover" || !doc || !doc.processedCanvas) {
      return { w: boxW, h: boxH, pw, ph, margin, availW, availH };
    }
    const iw = doc.processedCanvas.width;
    const ih = doc.processedCanvas.height;
    const s = Math.min(boxW / iw, boxH / ih);
    return { w: iw * s, h: ih * s, pw, ph, margin, availW, availH };
  }

  function updateDocLayoutUI() {
    const hasDoc = state.mode === "doc" && state.activeDocIndex >= 0 && state.docs[state.activeDocIndex];
    const doc = hasDoc ? state.docs[state.activeDocIndex] : null;
    const scaleVal = doc ? Number(doc.docScale || 100) : 100;
    const posVal = doc ? doc.docPos || "center" : "center";
    const borderVal = doc ? doc.docBorder || "none" : "none";

    el.rangeDocScale.disabled = !hasDoc;
    el.docWidthMm.disabled = !hasDoc;
    el.docHeightMm.disabled = !hasDoc;
    el.docLockAspectBtn.disabled = !hasDoc;
    el.docLockAspectBtn.textContent = state.docLockAspect ? "🔒" : "🔓";
    el.docPos.disabled = !hasDoc;
    el.docBorder.disabled = !hasDoc;
    el.applyDocLayoutAllBtn.disabled = !hasDoc || state.docs.length < 2;

    el.rangeDocScale.value = scaleVal;
    el.valDocScale.textContent = `${scaleVal}%`;
    el.docPos.value = posVal;
    el.docBorder.value = borderVal;

    el.docScalePresets.querySelectorAll(".chip").forEach((chip) => {
      chip.disabled = !hasDoc;
      chip.classList.toggle("active", hasDoc && !doc.docCustomW && Number(chip.dataset.scale) === scaleVal);
    });

    if (doc && doc.processedCanvas) {
      const dims = getDocPrintedDimsMm(doc);
      el.docSizeReadout.textContent = `Exact print size: ${dims.w.toFixed(1)} × ${dims.h.toFixed(1)} mm`;
      if (document.activeElement !== el.docWidthMm) el.docWidthMm.value = dims.w.toFixed(1);
      if (document.activeElement !== el.docHeightMm) el.docHeightMm.value = dims.h.toFixed(1);
    } else {
      el.docSizeReadout.textContent = "Exact print size: —";
      el.docWidthMm.value = "";
      el.docHeightMm.value = "";
    }
  }

  function renderIdSlots() {
    const f = state.idCurrent.front;
    const b = state.idCurrent.back;

    el.slotFront.classList.toggle("active-slot", state.activeSlot === "front");
    el.slotBack.classList.toggle("active-slot", state.activeSlot === "back");

    el.slotFront.querySelector(".slot-label span:last-child").textContent =
      state.activeSlot === "front" ? "Active" : "";
    el.slotBack.querySelector(".slot-label span:last-child").textContent =
      state.activeSlot === "back" ? "Active" : "";

    el.thumbFront.innerHTML = f.processedUrl
      ? `<img src="${f.processedUrl}" alt="Front" />`
      : `<span>Click / Drop<br/>অথবা Ctrl+V</span>`;
    el.thumbBack.innerHTML = b.processedUrl
      ? `<img src="${b.processedUrl}" alt="Back" />`
      : `<span>Click / Drop<br/>অথবা Ctrl+V</span>`;

    el.cropFrontBtn.disabled = !f.img;
    el.cropBackBtn.disabled = !b.img;
    const isEditing = state.editingPairIndex >= 0;
    el.addPairBtn.disabled = !(f.img || b.img) || (!isEditing && state.idPairs.length >= 4);
    el.addPairBtn.textContent = isEditing
      ? `💾 Pair #${state.editingPairIndex + 1} আপডেট করুন`
      : "➕ এই জোড়াটি A4 শীটে যোগ করুন (Max 4 Pairs)";
    el.cancelEditPairBtn.classList.toggle("hidden", !isEditing);

    // Saved Pairs Queue
    if (state.idPairs.length > 0) {
      el.pairQueueCard.style.display = "flex";
      el.pairCount.textContent = String(state.idPairs.length);
      el.pairList.innerHTML = state.idPairs
        .map(
          (p, i) => `
          <div class="pair-item ${state.editingPairIndex === i ? "editing" : ""}" data-edit-pair="${i}" title="Edit করতে ক্লিক করুন">
            <div class="pair-thumbs">
              <strong style="margin-right:4px; color:#94a3b8;">#${i + 1}</strong>
              ${p.frontDataUrl ? `<img src="${p.frontDataUrl}" alt="F" />` : `<div style="width:44px;height:28px;border:1px dashed #475569;border-radius:3px;"></div>`}
              ${p.backDataUrl ? `<img src="${p.backDataUrl}" alt="B" />` : `<div style="width:44px;height:28px;border:1px dashed #475569;border-radius:3px;"></div>`}
              <span style="font-size:10px; color:#93c5fd; margin-left:4px;">${state.editingPairIndex === i ? "Editing..." : "Edit"}</span>
            </div>
            <button class="btn btn-sm btn-danger" data-remove-pair="${i}">✕</button>
          </div>`
        )
        .join("");

      el.pairList.querySelectorAll("[data-edit-pair]").forEach((row) => {
        row.addEventListener("click", (e) => {
          if (e.target.closest("[data-remove-pair]")) return;
          const idx = Number(row.dataset.editPair);
          const pair = state.idPairs[idx];
          if (!pair) return;
          state.editingPairIndex = idx;
          state.idCurrent.front = pair.frontItem ? cloneItem(pair.frontItem) : createEmptyItem("Front");
          state.idCurrent.back = pair.backItem ? cloneItem(pair.backItem) : createEmptyItem("Back");
          state.activeSlot = state.idCurrent.front.img ? "front" : "back";
          renderAll();
          showToast(`Pair #${idx + 1} এডিটের জন্য লোড হয়েছে!`);
        });
      });

      el.pairList.querySelectorAll("[data-remove-pair]").forEach((btn) => {
        btn.addEventListener("click", () => {
          pushUndo();
          const idx = Number(btn.dataset.removePair);
          state.idPairs.splice(idx, 1);
          if (state.editingPairIndex === idx) {
            state.editingPairIndex = -1;
            state.idCurrent.front = createEmptyItem("Front");
            state.idCurrent.back = createEmptyItem("Back");
          } else if (state.editingPairIndex > idx) {
            state.editingPairIndex--;
          }
          renderAll();
        });
      });
    } else {
      el.pairQueueCard.style.display = "none";
    }
  }

  function renderDocList() {
    const hasActive = state.activeDocIndex >= 0 && state.docs[state.activeDocIndex];
    el.docCropBtn.disabled = !hasActive;
    el.docRotLeftBtn.disabled = !hasActive;
    el.docRotRightBtn.disabled = !hasActive;
    el.docFlipBtn.disabled = !hasActive;

    el.docList.innerHTML = state.docs
      .map(
        (doc, idx) => `
        <div class="doc-item ${idx === state.activeDocIndex ? "active" : ""}" data-doc-idx="${idx}" draggable="true">
          <img src="${doc.processedUrl}" alt="Page ${idx + 1}" />
          <div class="doc-meta">
            <strong>Page ${idx + 1}: ${escapeHtml(doc.name)}</strong>
            <span>${doc.settings.filter.toUpperCase()} • ${doc.docCustomW ? `${Number(doc.docCustomW).toFixed(0)}mm` : `${doc.docScale || 100}%`}</span>
          </div>
          <div class="doc-btns">
            <button class="btn btn-sm" data-move-up="${idx}" ${idx === 0 ? "disabled" : ""} title="Move Up">↑</button>
            <button class="btn btn-sm" data-move-dn="${idx}" ${idx === state.docs.length - 1 ? "disabled" : ""} title="Move Down">↓</button>
            <button class="btn btn-sm btn-danger" data-del-doc="${idx}" title="Delete">✕</button>
          </div>
        </div>`
      )
      .join("");

    let dragFromIdx = -1;
    el.docList.querySelectorAll(".doc-item").forEach((row) => {
      const idx = Number(row.dataset.docIdx);
      row.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        state.activeDocIndex = idx;
        updateFilterUI();
        renderDocList();
        const targetSlot = el.sheetWrapper.querySelector(`[data-doc-slot="${idx}"]`);
        if (targetSlot) targetSlot.scrollIntoView({ behavior: "smooth", block: "center" });
      });

      row.addEventListener("dragstart", (e) => {
        dragFromIdx = idx;
        row.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
      });
      row.addEventListener("dragover", (e) => {
        e.preventDefault();
        if (dragFromIdx !== idx) row.classList.add("drop-target");
      });
      row.addEventListener("dragleave", () => row.classList.remove("drop-target"));
      row.addEventListener("drop", (e) => {
        e.preventDefault();
        row.classList.remove("drop-target");
        if (dragFromIdx >= 0 && dragFromIdx !== idx) {
          pushUndo();
          const moved = state.docs.splice(dragFromIdx, 1)[0];
          state.docs.splice(idx, 0, moved);
          state.activeDocIndex = idx;
          renderAll();
          showToast("পেজ অর্ডার পরিবর্তন হয়েছে!");
        }
      });
      row.addEventListener("dragend", () => {
        dragFromIdx = -1;
        el.docList.querySelectorAll(".doc-item").forEach((r) => r.classList.remove("dragging", "drop-target"));
      });
    });

    el.docList.querySelectorAll("[data-move-up]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.moveUp);
        if (i > 0) {
          pushUndo();
          [state.docs[i - 1], state.docs[i]] = [state.docs[i], state.docs[i - 1]];
          if (state.activeDocIndex === i) state.activeDocIndex = i - 1;
          else if (state.activeDocIndex === i - 1) state.activeDocIndex = i;
          renderAll();
        }
      });
    });

    el.docList.querySelectorAll("[data-move-dn]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.moveDn);
        if (i < state.docs.length - 1) {
          pushUndo();
          [state.docs[i + 1], state.docs[i]] = [state.docs[i], state.docs[i + 1]];
          if (state.activeDocIndex === i) state.activeDocIndex = i + 1;
          else if (state.activeDocIndex === i + 1) state.activeDocIndex = i;
          renderAll();
        }
      });
    });

    el.docList.querySelectorAll("[data-del-doc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        pushUndo();
        const i = Number(btn.dataset.delDoc);
        state.docs.splice(i, 1);
        if (state.docs.length === 0) state.activeDocIndex = -1;
        else if (state.activeDocIndex >= state.docs.length) state.activeDocIndex = state.docs.length - 1;
        renderAll();
      });
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getBorderClass() {
    if (state.idLayout.border === "dashed") return "has-border-dashed";
    if (state.idLayout.border === "solid") return "has-border-solid";
    return "";
  }

  function getCardDimsMm(canvas, preset, orientMode) {
    const mode = orientMode || "auto";
    if (mode === "portrait") {
      return { w: preset.h, h: preset.w };
    }
    if (mode === "landscape") {
      return { w: preset.w, h: preset.h };
    }
    // Auto: detect portrait card cleanly from image aspect
    if (canvas && canvas.height > canvas.width * 1.06) {
      return { w: preset.h, h: preset.w };
    }
    return { w: preset.w, h: preset.h };
  }

  function renderSheets() {
    if (state.mode === "id") {
      const preset = CARD_PRESETS[state.idLayout.preset];
      const borderCls = getBorderClass();
      const fitCls = state.idLayout.fit === "fill" ? "fit-fill" : "";
      const stacked = state.idLayout.arrange === "stack";
      const gapMm = Number(state.idLayout.gap || 0);

      const pairsToShow = [...state.idPairs];
      const curF = state.idCurrent.front.processedUrl;
      const curB = state.idCurrent.back.processedUrl;
      if ((curF || curB) && state.editingPairIndex < 0 && pairsToShow.length < 4) {
        pairsToShow.push({
          frontDataUrl: curF,
          backDataUrl: curB,
          frontCanvas: state.idCurrent.front.processedCanvas,
          backCanvas: state.idCurrent.back.processedCanvas,
          isLive: true,
        });
      } else if (state.editingPairIndex >= 0 && pairsToShow[state.editingPairIndex]) {
        pairsToShow[state.editingPairIndex] = {
          ...pairsToShow[state.editingPairIndex],
          frontDataUrl: curF,
          backDataUrl: curB,
          frontCanvas: state.idCurrent.front.processedCanvas,
          backCanvas: state.idCurrent.back.processedCanvas,
        };
      }

      if (pairsToShow.length === 0) {
        const emptyDims = getCardDimsMm(null, preset, state.idLayout.orient);
        el.sheetWrapper.innerHTML = `
          <div class="print-sheet paper-a4">
            <div class="id-sheet-inner ${state.idLayout.centerV ? "valign-center" : ""}">
              <div class="id-pair-row ${stacked ? "stacked" : ""}" style="gap:${gapMm}mm;">
                <div class="id-card-box empty-card" style="width:${emptyDims.w}mm;height:${emptyDims.h}mm;">
                  ID Front (${emptyDims.w} × ${emptyDims.h} mm)<br/>ছবি দিন বা Ctrl+V চাপুন
                </div>
                ${state.idLayout.foldLine ? (stacked ? `<div class="fold-line-h" style="width:${emptyDims.w}mm;"></div>` : `<div class="fold-line-v" style="height:${emptyDims.h}mm;"></div>`) : ""}
                <div class="id-card-box empty-card" style="width:${emptyDims.w}mm;height:${emptyDims.h}mm;">
                  ID Back (${emptyDims.w} × ${emptyDims.h} mm)<br/>ছবি দিন বা Ctrl+V চাপুন
                </div>
              </div>
            </div>
          </div>`;
      } else {
        const rowsHtml = pairsToShow
          .map((pair) => {
            // Keep pair card orientation consistent (if either side is portrait, use portrait box for pair)
            const refCvs = pair.frontCanvas || pair.backCanvas;
            const dFront = getCardDimsMm(pair.frontCanvas || refCvs, preset, state.idLayout.orient);
            const dBack = getCardDimsMm(pair.backCanvas || refCvs, preset, state.idLayout.orient);
            const foldW = Math.max(dFront.w, dBack.w);
            const foldH = Math.max(dFront.h, dBack.h);

            const frontHtml = pair.frontDataUrl
              ? `<div class="id-card-box ${borderCls} ${fitCls}" style="width:${dFront.w}mm;height:${dFront.h}mm;"><img src="${pair.frontDataUrl}" alt="Front" /></div>`
              : `<div class="id-card-box empty-card" style="width:${dFront.w}mm;height:${dFront.h}mm;">Front খালি</div>`;
            const backHtml = pair.backDataUrl
              ? `<div class="id-card-box ${borderCls} ${fitCls}" style="width:${dBack.w}mm;height:${dBack.h}mm;"><img src="${pair.backDataUrl}" alt="Back" /></div>`
              : `<div class="id-card-box empty-card" style="width:${dBack.w}mm;height:${dBack.h}mm;">Back খালি</div>`;
            const foldHtml = state.idLayout.foldLine
              ? stacked
                ? `<div class="fold-line-h" style="width:${foldW}mm;"></div>`
                : `<div class="fold-line-v" style="height:${foldH}mm;"></div>`
              : "";
            return `<div class="id-pair-row ${stacked ? "stacked" : ""}" style="gap:${gapMm}mm;">${frontHtml}${foldHtml}${backHtml}</div>`;
          })
          .join("");

        el.sheetWrapper.innerHTML = `
          <div class="print-sheet paper-a4">
            <div class="id-sheet-inner ${state.idLayout.centerV ? "valign-center" : ""}" style="gap:${stacked ? 6 : 8}mm;">
              ${rowsHtml}
            </div>
          </div>`;
      }

      const orientLabel = state.idLayout.orient === "auto" ? "Auto" : state.idLayout.orient === "portrait" ? "Portrait" : "Landscape";
      el.stageStatus.textContent = `A4 Preview • ${preset.label} (${orientLabel}) • ${pairsToShow.length || 1} Pair`;
      updateDynamicPageStyle("A4 portrait");
    } else {
      const pInfo = PAPER_SIZES[state.docLayout.paper];
      const orientCls = state.docLayout.orient === "landscape" ? "landscape" : "";
      const marginMm = Number(state.docLayout.margin || 0);
      const fitCls =
        state.docLayout.fit === "fill"
          ? "fit-fill"
          : state.docLayout.fit === "cover"
          ? "fit-cover"
          : "";

      const perSheet = Number(state.docLayout.perSheet || 1);
      const multiCls = perSheet === 2 ? "multi-2" : perSheet === 4 ? "multi-4" : "";

      if (state.docs.length === 0) {
        el.sheetWrapper.innerHTML = `
          <div class="print-sheet paper-${state.docLayout.paper} ${orientCls}">
            <div class="sheet-empty-state">
              <div>
                <h3>কোনো ডকুমেন্ট যোগ করা হয়নি</h3>
                <p>বাম পাশে ক্লিক করে ছবি আপলোড করুন, Drag &amp; Drop করুন,<br/>অথবা WhatsApp Web থেকে কপি করে <strong>Ctrl+V</strong> চাপুন।</p>
              </div>
            </div>
          </div>`;
      } else {
        const sheetsHtml = [];
        for (let sStart = 0; sStart < state.docs.length; sStart += perSheet) {
          const chunk = state.docs.slice(sStart, sStart + perSheet);
          const posCls =
            perSheet === 1
              ? chunk[0].docPos === "top"
                ? "pos-top"
                : chunk[0].docPos === "bottom"
                ? "pos-bottom"
                : ""
              : "";
          const slotsHtml = chunk
            .map((doc, offset) => {
              const idx = sStart + offset;
              const dims = getDocPrintedDimsMm(doc);
              const borderCls =
                doc.docBorder === "solid"
                  ? "doc-border-solid"
                  : doc.docBorder === "dashed"
                  ? "doc-border-dashed"
                  : "";
              const selCls = idx === state.activeDocIndex ? "selected-slot" : "";
              return `
                <div class="doc-slot ${selCls}" data-doc-slot="${idx}">
                  <img src="${doc.processedUrl}" alt="Page ${idx + 1}" class="${borderCls}" style="width:${dims.w.toFixed(2)}mm;height:${dims.h.toFixed(2)}mm;" />
                  <div class="doc-resize-handle" data-resize-doc="${idx}" title="টেনে ছোট/বড় করুন"></div>
                </div>`;
            })
            .join("");

          sheetsHtml.push(`
            <div class="print-sheet paper-${state.docLayout.paper} ${orientCls}" data-sheet-idx="${Math.floor(sStart / perSheet)}">
              <div class="doc-sheet-inner ${fitCls} ${posCls} ${multiCls}" style="padding:${marginMm}mm;">
                ${slotsHtml}
              </div>
            </div>`);
        }
        el.sheetWrapper.innerHTML = sheetsHtml.join("");
        bindPreviewResizeHandles();
      }

      const sheetCount = state.docs.length ? Math.ceil(state.docs.length / perSheet) : 0;
      el.stageStatus.textContent = `${pInfo.label} (${state.docLayout.orient}) • ${state.docs.length} Doc(s) • ${sheetCount} Sheet(s)${perSheet > 1 ? ` (${perSheet}-Up)` : ""}`;
      updateDynamicPageStyle(`${pInfo.label} ${state.docLayout.orient}`);
    }

    applyZoom();
  }

  let dynamicPrintStyle = null;
  function updateDynamicPageStyle(sizeDecl) {
    if (!dynamicPrintStyle) {
      dynamicPrintStyle = document.createElement("style");
      document.head.appendChild(dynamicPrintStyle);
    }
    dynamicPrintStyle.textContent = `@media print { @page { size: ${sizeDecl}; margin: 0; } }`;
  }

  function applyZoom() {
    el.sheetWrapper.style.transform = `scale(${state.zoom})`;
    el.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
  }

  function fitZoom() {
    const availW = el.stageScroll.clientWidth - 64;
    const isLandscape = state.mode === "doc" && state.docLayout.orient === "landscape";
    const paperWmm =
      state.mode === "id"
        ? 210
        : isLandscape
        ? PAPER_SIZES[state.docLayout.paper].h
        : PAPER_SIZES[state.docLayout.paper].w;
    const pxW = (paperWmm / 25.4) * 96;
    state.zoom = Math.max(0.3, Math.min(1.2, availW / pxW));
    applyZoom();
  }

  function renderAll() {
    updateFilterUI();
    renderIdSlots();
    renderDocList();
    renderSheets();
  }

  // Handle Loading Images into ID Slot or Doc List
  function tryAutoDetectQuad(item) {
    if (!state.autoCropOnLoad || !item || !item.img) return false;
    try {
      const oriented = window.ImageOps.createOrientedCanvas(item.img, item.rotation, item.flipH);
      const detected = window.ImageOps.detectDocumentQuad(oriented);
      if (detected) {
        item.quad = detected;
        return true;
      }
    } catch (err) {
      console.warn("Auto-crop skipped:", err);
    }
    return false;
  }

  async function loadIntoIdSlot(slot, file) {
    try {
      const { img, name } = await loadImageFromFile(file);
      const item = createEmptyItem(name);
      item.img = img;
      const autoFound = tryAutoDetectQuad(item);
      state.idCurrent[slot] = item;
      state.activeSlot = slot;
      processItem(item);
      renderAll();
      showToast(
        autoFound
          ? `${slot === "front" ? "Front" : "Back"} লোড + অটো ক্রপ হয়েছে! (Crop দিয়ে ঠিক করতে পারেন)`
          : `${slot === "front" ? "Front" : "Back"} ছবি লোড হয়েছে!`
      );
    } catch (err) {
      showToast(err.message);
    }
  }

  async function loadIntoDocs(files) {
    let added = 0;
    let autoCount = 0;
    for (const file of files) {
      if (!file.type.startsWith("image/")) continue;
      try {
        const { img, name } = await loadImageFromFile(file);
        const item = createEmptyItem(name);
        item.img = img;
        if (tryAutoDetectQuad(item)) autoCount++;
        processItem(item);
        state.docs.push(item);
        state.activeDocIndex = state.docs.length - 1;
        added++;
      } catch (err) {
        console.error(err);
      }
    }
    if (added > 0) {
      renderAll();
      showToast(
        autoCount > 0
          ? `${added}টি পেজ যোগ হয়েছে (${autoCount}টি অটো ক্রপ)!`
          : `${added}টি ডকুমেন্ট পেজ যোগ হয়েছে!`
      );
    }
  }

  // Global Ctrl+V Paste Handler (Works directly from WhatsApp Web!)
  window.addEventListener("paste", async (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    const imageFiles = [];
    for (const item of items) {
      if (item.type && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length === 0) return;
    e.preventDefault();

    if (state.mode === "id") {
      const slot = state.activeSlot;
      await loadIntoIdSlot(slot, imageFiles[0]);
      // Convenient auto-advance: after pasting Front, jump to Back automatically
      if (slot === "front" && !state.idCurrent.back.img) {
        state.activeSlot = "back";
        renderIdSlots();
        updateFilterUI();
      }
    } else {
      await loadIntoDocs(imageFiles);
    }
  });

  // Mode Switch
  function setMode(mode) {
    state.mode = mode;
    el.modeIdBtn.classList.toggle("active", mode === "id");
    el.modeDocBtn.classList.toggle("active", mode === "doc");
    el.idPanel.classList.toggle("hidden", mode !== "id");
    el.docPanel.classList.toggle("hidden", mode !== "doc");
    renderAll();
    fitZoom();
  }
  el.modeIdBtn.addEventListener("click", () => setMode("id"));
  el.modeDocBtn.addEventListener("click", () => setMode("doc"));

  // ID Slot Interactions
  function setupSlotEvents(slotName, slotEl, fileInput, uploadBtn, cropBtn) {
    slotEl.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      state.activeSlot = slotName;
      if (!state.idCurrent[slotName].img) {
        fileInput.click();
      }
      renderIdSlots();
      updateFilterUI();
    });

    uploadBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.activeSlot = slotName;
      fileInput.click();
    });

    fileInput.addEventListener("change", () => {
      if (fileInput.files && fileInput.files[0]) {
        loadIntoIdSlot(slotName, fileInput.files[0]);
        fileInput.value = "";
      }
    });

    cropBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.activeSlot = slotName;
      if (state.idCurrent[slotName].img) openCropModal(state.idCurrent[slotName]);
    });

    slotEl.addEventListener("dragover", (e) => {
      e.preventDefault();
      slotEl.classList.add("drag-over");
    });
    slotEl.addEventListener("dragleave", () => slotEl.classList.remove("drag-over"));
    slotEl.addEventListener("drop", (e) => {
      e.preventDefault();
      slotEl.classList.remove("drag-over");
      const file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) loadIntoIdSlot(slotName, file);
    });
  }

  setupSlotEvents("front", el.slotFront, el.fileFront, el.uploadFrontBtn, el.cropFrontBtn);
  setupSlotEvents("back", el.slotBack, el.fileBack, el.uploadBackBtn, el.cropBackBtn);

  // ID Quick Tools
  el.rotLeftBtn.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item || !item.img) return;
    item.rotation = (item.rotation - 90 + 360) % 360;
    item.quad = defaultQuad();
    processItem(item);
    renderAll();
  });
  el.rotRightBtn.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item || !item.img) return;
    item.rotation = (item.rotation + 90) % 360;
    item.quad = defaultQuad();
    processItem(item);
    renderAll();
  });
  el.flipHBtn.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item || !item.img) return;
    item.flipH = !item.flipH;
    processItem(item);
    renderAll();
  });
  el.swapBtn.addEventListener("click", () => {
    [state.idCurrent.front, state.idCurrent.back] = [state.idCurrent.back, state.idCurrent.front];
    renderAll();
    showToast("Front এবং Back অদলবদল হয়েছে");
  });

  el.clearCurrentIdBtn.addEventListener("click", () => {
    state.idCurrent.front = createEmptyItem("Front");
    state.idCurrent.back = createEmptyItem("Back");
    state.activeSlot = "front";
    renderAll();
  });

  el.addPairBtn.addEventListener("click", () => {
    const f = state.idCurrent.front;
    const b = state.idCurrent.back;
    if (!f.img && !b.img) return;
    if (state.editingPairIndex < 0 && state.idPairs.length >= 4) {
      showToast("একটি A4 পেজে সর্বোচ্চ ৪ জোড়া (৮টি কার্ড) ধরে");
      return;
    }

    pushUndo();
    const pairObj = {
      id: state.editingPairIndex >= 0 ? state.idPairs[state.editingPairIndex].id : "pair_" + Date.now(),
      frontDataUrl: f.processedUrl,
      backDataUrl: b.processedUrl,
      frontCanvas: f.processedCanvas,
      backCanvas: b.processedCanvas,
      frontItem: cloneItem(f),
      backItem: cloneItem(b),
    };

    if (state.editingPairIndex >= 0) {
      state.idPairs[state.editingPairIndex] = pairObj;
      const updatedNum = state.editingPairIndex + 1;
      state.editingPairIndex = -1;
      state.idCurrent.front = createEmptyItem("Front");
      state.idCurrent.back = createEmptyItem("Back");
      state.activeSlot = "front";
      renderAll();
      showToast(`Pair #${updatedNum} আপডেট হয়েছে!`);
    } else {
      state.idPairs.push(pairObj);
      state.idCurrent.front = createEmptyItem("Front");
      state.idCurrent.back = createEmptyItem("Back");
      state.activeSlot = "front";
      renderAll();
      showToast("জোড়াটি A4 শীটে যোগ হয়েছে! পরের কার্ড দিন।");
    }
  });

  el.cancelEditPairBtn.addEventListener("click", () => {
    state.editingPairIndex = -1;
    state.idCurrent.front = createEmptyItem("Front");
    state.idCurrent.back = createEmptyItem("Back");
    state.activeSlot = "front";
    renderAll();
  });

  el.clearPairsBtn.addEventListener("click", () => {
    if (!state.idPairs.length) return;
    pushUndo();
    state.idPairs = [];
    state.editingPairIndex = -1;
    renderAll();
  });

  // ID Layout Controls
  el.cardSizePreset.addEventListener("change", () => {
    state.idLayout.preset = el.cardSizePreset.value;
    renderSheets();
  });
  el.idOrient.addEventListener("change", () => {
    state.idLayout.orient = el.idOrient.value;
    renderSheets();
  });
  el.idFit.addEventListener("change", () => {
    state.idLayout.fit = el.idFit.value;
    renderSheets();
  });
  el.autoCropChk.addEventListener("change", () => {
    state.autoCropOnLoad = el.autoCropChk.checked;
  });
  el.idArrange.addEventListener("change", () => {
    state.idLayout.arrange = el.idArrange.value;
    renderSheets();
  });
  el.idBorder.addEventListener("change", () => {
    state.idLayout.border = el.idBorder.value;
    renderSheets();
  });
  el.idGap.addEventListener("input", () => {
    state.idLayout.gap = Number(el.idGap.value || 0);
    renderSheets();
  });
  el.idFoldLine.addEventListener("change", () => {
    state.idLayout.foldLine = el.idFoldLine.checked;
    renderSheets();
  });
  el.idCenterV.addEventListener("change", () => {
    state.idLayout.centerV = el.idCenterV.checked;
    renderSheets();
  });

  // Document Dropzone & Tools
  el.docDropzone.addEventListener("click", () => el.fileDocs.click());
  el.fileDocs.addEventListener("change", () => {
    if (el.fileDocs.files.length) {
      loadIntoDocs(Array.from(el.fileDocs.files));
      el.fileDocs.value = "";
    }
  });
  el.docDropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    el.docDropzone.classList.add("drag-over");
  });
  el.docDropzone.addEventListener("dragleave", () => el.docDropzone.classList.remove("drag-over"));
  el.docDropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    el.docDropzone.classList.remove("drag-over");
    if (e.dataTransfer.files.length) loadIntoDocs(Array.from(e.dataTransfer.files));
  });

  el.clearDocsBtn.addEventListener("click", () => {
    state.docs = [];
    state.activeDocIndex = -1;
    renderAll();
  });
  el.docCropBtn.addEventListener("click", () => {
    const item = getActiveItem();
    if (item && item.img) openCropModal(item);
  });
  el.docRotLeftBtn.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item || !item.img) return;
    item.rotation = (item.rotation - 90 + 360) % 360;
    item.quad = defaultQuad();
    processItem(item);
    renderAll();
  });
  el.docRotRightBtn.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item || !item.img) return;
    item.rotation = (item.rotation + 90) % 360;
    item.quad = defaultQuad();
    processItem(item);
    renderAll();
  });
  el.docFlipBtn.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item || !item.img) return;
    item.flipH = !item.flipH;
    processItem(item);
    renderAll();
  });

  // Document Layout Controls
  el.docPaper.addEventListener("change", () => {
    state.docLayout.paper = el.docPaper.value;
    updateDocLayoutUI();
    renderSheets();
    fitZoom();
  });
  el.docOrient.addEventListener("change", () => {
    state.docLayout.orient = el.docOrient.value;
    updateDocLayoutUI();
    renderSheets();
    fitZoom();
  });
  el.docMargin.addEventListener("change", () => {
    state.docLayout.margin = Number(el.docMargin.value);
    updateDocLayoutUI();
    renderSheets();
  });
  el.docFit.addEventListener("change", () => {
    state.docLayout.fit = el.docFit.value;
    updateDocLayoutUI();
    renderSheets();
  });

  el.docPerSheet.addEventListener("change", () => {
    state.docLayout.perSheet = Number(el.docPerSheet.value);
    updateDocLayoutUI();
    renderSheets();
  });

  el.rangeDocScale.addEventListener("input", () => {
    const doc = state.docs[state.activeDocIndex];
    if (!doc) return;
    doc.docCustomW = null;
    doc.docCustomH = null;
    doc.docScale = Number(el.rangeDocScale.value);
    updateDocLayoutUI();
    renderSheets();
  });

  el.docScalePresets.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const doc = state.docs[state.activeDocIndex];
      if (!doc) return;
      pushUndo();
      doc.docCustomW = null;
      doc.docCustomH = null;
      doc.docScale = Number(chip.dataset.scale);
      updateDocLayoutUI();
      renderSheets();
    });
  });

  el.docLockAspectBtn.addEventListener("click", () => {
    state.docLockAspect = !state.docLockAspect;
    updateDocLayoutUI();
  });

  function applyCustomMmInput(changed) {
    const doc = state.docs[state.activeDocIndex];
    if (!doc || !doc.processedCanvas) return;
    const dims = getDocPrintedDimsMm(doc);
    const aspect = doc.processedCanvas.width / doc.processedCanvas.height;
    let wVal = parseFloat(el.docWidthMm.value);
    let hVal = parseFloat(el.docHeightMm.value);
    if (changed === "w" && isFinite(wVal) && wVal > 10) {
      wVal = Math.min(dims.availW, Math.max(15, wVal));
      hVal = state.docLockAspect ? Math.min(dims.availH, wVal / aspect) : dims.h;
      if (state.docLockAspect) wVal = hVal * aspect;
    } else if (changed === "h" && isFinite(hVal) && hVal > 10) {
      hVal = Math.min(dims.availH, Math.max(15, hVal));
      wVal = state.docLockAspect ? Math.min(dims.availW, hVal * aspect) : dims.w;
      if (state.docLockAspect) hVal = wVal / aspect;
    } else {
      return;
    }
    doc.docCustomW = Number(wVal.toFixed(1));
    doc.docCustomH = Number(hVal.toFixed(1));
    doc.docScale = Math.max(15, Math.min(100, Math.round(Math.max(wVal / dims.availW, hVal / dims.availH) * 100)));
    el.docSizeReadout.textContent = `Exact print size: ${doc.docCustomW.toFixed(1)} × ${doc.docCustomH.toFixed(1)} mm`;
    el.rangeDocScale.value = doc.docScale;
    el.valDocScale.textContent = `${doc.docScale}%`;
    if (changed === "w") el.docHeightMm.value = doc.docCustomH.toFixed(1);
    else el.docWidthMm.value = doc.docCustomW.toFixed(1);
    renderSheets();
  }

  el.docWidthMm.addEventListener("input", () => applyCustomMmInput("w"));
  el.docHeightMm.addEventListener("input", () => applyCustomMmInput("h"));

  function bindPreviewResizeHandles() {
    el.sheetWrapper.querySelectorAll("[data-doc-slot]").forEach((slot) => {
      slot.addEventListener("mousedown", (e) => {
        if (e.target.closest(".doc-resize-handle")) return;
        const idx = Number(slot.dataset.docSlot);
        if (idx !== state.activeDocIndex) {
          state.activeDocIndex = idx;
          updateFilterUI();
          renderDocList();
          el.sheetWrapper.querySelectorAll(".doc-slot").forEach((s) => {
            s.classList.toggle("selected-slot", Number(s.dataset.docSlot) === idx);
          });
        }
      });
    });

    el.sheetWrapper.querySelectorAll(".doc-resize-handle").forEach((handle) => {
      handle.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const idx = Number(handle.dataset.resizeDoc);
        const doc = state.docs[idx];
        if (!doc) return;
        pushUndo();
        state.activeDocIndex = idx;
        const startX = e.clientX;
        const startY = e.clientY;
        const startDims = getDocPrintedDimsMm(doc);
        const startScale = Number(doc.docScale || 100);
        const pxPerMm = (96 / 25.4) * state.zoom;

        const onMove = (ev) => {
          const dxMm = (ev.clientX - startX) / pxPerMm;
          const dyMm = (ev.clientY - startY) / pxPerMm;
          const deltaMm = Math.abs(dxMm) >= Math.abs(dyMm) ? dxMm : dyMm;
          const baseMm = Math.abs(dxMm) >= Math.abs(dyMm) ? startDims.availW : startDims.availH;
          const newScale = Math.max(15, Math.min(100, Math.round(startScale + (deltaMm / baseMm) * 100)));
          doc.docCustomW = null;
          doc.docCustomH = null;
          doc.docScale = newScale;
          const d = getDocPrintedDimsMm(doc);
          const img = handle.parentElement.querySelector("img");
          if (img) {
            img.style.width = `${d.w.toFixed(2)}mm`;
            img.style.height = `${d.h.toFixed(2)}mm`;
          }
          updateDocLayoutUI();
        };

        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          renderDocList();
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      });
    });
  }

  el.docPos.addEventListener("change", () => {
    const doc = state.docs[state.activeDocIndex];
    if (!doc) return;
    pushUndo();
    doc.docPos = el.docPos.value;
    renderSheets();
  });

  el.docBorder.addEventListener("change", () => {
    const doc = state.docs[state.activeDocIndex];
    if (!doc) return;
    pushUndo();
    doc.docBorder = el.docBorder.value;
    renderSheets();
  });

  el.applyDocLayoutAllBtn.addEventListener("click", () => {
    const srcDoc = state.docs[state.activeDocIndex];
    if (!srcDoc) return;
    pushUndo();
    state.docs.forEach((doc) => {
      doc.docScale = srcDoc.docScale;
      doc.docCustomW = srcDoc.docCustomW;
      doc.docCustomH = srcDoc.docCustomH;
      doc.docPos = srcDoc.docPos;
      doc.docBorder = srcDoc.docBorder;
    });
    renderAll();
    showToast("এই সাইজ ও পজিশন সব পেজে প্রয়োগ হয়েছে!");
  });

  // Shared Filter Controls
  el.filterChips.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const item = getActiveItem();
      if (!item || !item.img) {
        showToast("আগে একটি ছবি যোগ করুন");
        return;
      }
      pushUndo();
      item.settings.filter = chip.dataset.filter;
      // Helpful default: auto-enable shadow removal on smart scan filters
      if (["magic", "bw", "idbw", "cheque"].includes(chip.dataset.filter)) {
        item.settings.removeShadow = true;
      }
      processItem(item);
      renderAll();
    });
  });

  el.removeShadowChk.addEventListener("change", () => {
    const item = getActiveItem();
    if (!item || !item.img) return;
    item.settings.removeShadow = el.removeShadowChk.checked;
    processItem(item);
    renderAll();
  });

  [
    [el.rangeBrightness, el.valBrightness, "brightness"],
    [el.rangeContrast, el.valContrast, "contrast"],
    [el.rangeSharpness, el.valSharpness, "sharpness"],
  ].forEach(([input, label, key]) => {
    input.addEventListener("input", () => {
      label.textContent = input.value;
      const item = getActiveItem();
      if (!item) return;
      item.settings[key] = Number(input.value);
      scheduleActiveProcess();
    });
  });

  el.resetFiltersBtn.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item) return;
    item.settings = defaultSettings();
    processItem(item);
    renderAll();
  });

  el.applyAllBtn.addEventListener("click", () => {
    const src = getActiveItem();
    if (!src) return;
    const copied = cloneSettings(src.settings);
    if (state.mode === "id") {
      ["front", "back"].forEach((k) => {
        if (state.idCurrent[k].img) {
          state.idCurrent[k].settings = cloneSettings(copied);
          processItem(state.idCurrent[k]);
        }
      });
    } else {
      state.docs.forEach((doc) => {
        doc.settings = cloneSettings(copied);
        processItem(doc);
      });
    }
    renderAll();
    showToast("ফিল্টার সব ছবিতে প্রয়োগ হয়েছে!");
  });

  // Zoom Controls
  el.zoomOutBtn.addEventListener("click", () => {
    state.zoom = Math.max(0.25, state.zoom - 0.1);
    applyZoom();
  });
  el.zoomInBtn.addEventListener("click", () => {
    state.zoom = Math.min(1.5, state.zoom + 0.1);
    applyZoom();
  });
  el.zoomFitBtn.addEventListener("click", fitZoom);

  // Undo / Redo Buttons & Shortcuts
  el.undoBtn.addEventListener("click", doUndo);
  el.redoBtn.addEventListener("click", doRedo);
  window.addEventListener("keydown", (e) => {
    const tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) doRedo();
      else doUndo();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      doRedo();
    }
  });

  // Print Button
  el.printBtn.addEventListener("click", () => {
    window.print();
  });

  // Unified 300 DPI Sheet Canvas Builder (shared by PNG & direct offline PDF export)
  function buildExportSheets(dpi = 300) {
    const mm = (v) => Math.round(window.ImageOps.mmToPx(v, dpi));

    if (state.mode === "id") {
      const pairs = [...state.idPairs];
      const curF = state.idCurrent.front.processedCanvas;
      const curB = state.idCurrent.back.processedCanvas;
      if ((curF || curB) && state.editingPairIndex < 0 && pairs.length < 4) {
        pairs.push({ frontCanvas: curF, backCanvas: curB });
      } else if (state.editingPairIndex >= 0 && pairs[state.editingPairIndex]) {
        pairs[state.editingPairIndex] = { ...pairs[state.editingPairIndex], frontCanvas: curF, backCanvas: curB };
      }
      if (pairs.length === 0) return [];

      const sheet = document.createElement("canvas");
      sheet.width = mm(210);
      sheet.height = mm(297);
      const ctx = sheet.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, sheet.width, sheet.height);

      const preset = CARD_PRESETS[state.idLayout.preset];
      const gap = mm(Number(state.idLayout.gap || 0));
      const stacked = state.idLayout.arrange === "stack";
      const rowGap = mm(stacked ? 6 : 8);

      const pairMetrics = pairs.map((p) => {
        const ref = p.frontCanvas || p.backCanvas;
        const df = getCardDimsMm(p.frontCanvas || ref, preset, state.idLayout.orient);
        const db = getCardDimsMm(p.backCanvas || ref, preset, state.idLayout.orient);
        const fw = mm(df.w), fh = mm(df.h);
        const bw = mm(db.w), bh = mm(db.h);
        const pairW = stacked ? Math.max(fw, bw) : fw + bw + gap;
        const pairH = stacked ? fh + bh + gap : Math.max(fh, bh);
        return { p, fw, fh, bw, bh, pairW, pairH };
      });

      const totalH = pairMetrics.reduce((s, m) => s + m.pairH, 0) + (pairMetrics.length - 1) * rowGap;
      let y = state.idLayout.centerV ? Math.round((sheet.height - totalH) / 2) : mm(12);

      const drawCard = (cvs, x, yPos, w, h) => {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x, yPos, w, h);
        if (cvs) {
          if (state.idLayout.fit === "fill") {
            ctx.drawImage(cvs, x, yPos, w, h);
          } else {
            const scale = Math.min(w / cvs.width, h / cvs.height);
            const dw = cvs.width * scale;
            const dh = cvs.height * scale;
            ctx.drawImage(cvs, x + (w - dw) / 2, yPos + (h - dh) / 2, dw, dh);
          }
        }
        if (state.idLayout.border !== "none") {
          ctx.save();
          ctx.strokeStyle = state.idLayout.border === "dashed" ? "#64748b" : "#334155";
          ctx.lineWidth = mm(0.35);
          if (state.idLayout.border === "dashed") ctx.setLineDash([mm(2), mm(1.5)]);
          ctx.strokeRect(x, yPos, w, h);
          ctx.restore();
        }
      };

      pairMetrics.forEach(({ p, fw, fh, bw, bh, pairW, pairH }) => {
        const x0 = Math.round((sheet.width - pairW) / 2);
        if (stacked) {
          const fx = x0 + Math.round((pairW - fw) / 2);
          const bx = x0 + Math.round((pairW - bw) / 2);
          if (p.frontCanvas) drawCard(p.frontCanvas, fx, y, fw, fh);
          if (state.idLayout.foldLine) {
            ctx.save();
            ctx.strokeStyle = "#94a3b8";
            ctx.lineWidth = mm(0.25);
            ctx.setLineDash([mm(1), mm(1.2)]);
            ctx.beginPath();
            ctx.moveTo(x0, y + fh + gap / 2);
            ctx.lineTo(x0 + pairW, y + fh + gap / 2);
            ctx.stroke();
            ctx.restore();
          }
          if (p.backCanvas) drawCard(p.backCanvas, bx, y + fh + gap, bw, bh);
        } else {
          const fy = y + Math.round((pairH - fh) / 2);
          const by = y + Math.round((pairH - bh) / 2);
          if (p.frontCanvas) drawCard(p.frontCanvas, x0, fy, fw, fh);
          if (state.idLayout.foldLine) {
            ctx.save();
            ctx.strokeStyle = "#94a3b8";
            ctx.lineWidth = mm(0.25);
            ctx.setLineDash([mm(1), mm(1.2)]);
            ctx.beginPath();
            ctx.moveTo(x0 + fw + gap / 2, y);
            ctx.lineTo(x0 + fw + gap / 2, y + pairH);
            ctx.stroke();
            ctx.restore();
          }
          if (p.backCanvas) drawCard(p.backCanvas, x0 + fw + gap, by, bw, bh);
        }
        y += pairH + rowGap;
      });

      return [{ canvas: sheet, widthMm: 210, heightMm: 297 }];
    }

    // Document Mode (supports 1-up, 2-up, 4-up)
    if (state.docs.length === 0) return [];
    const pInfo = PAPER_SIZES[state.docLayout.paper];
    const isLand = state.docLayout.orient === "landscape";
    const widthMm = isLand ? pInfo.h : pInfo.w;
    const heightMm = isLand ? pInfo.w : pInfo.h;
    const pw = mm(widthMm);
    const ph = mm(heightMm);
    const margin = mm(Number(state.docLayout.margin || 0));
    const perSheet = Number(state.docLayout.perSheet || 1);
    const cols = perSheet === 4 ? 2 : 1;
    const rows = perSheet === 1 ? 1 : 2;
    const cellGap = perSheet === 1 ? 0 : mm(6);
    const cellW = (pw - margin * 2 - cellGap * (cols - 1)) / cols;
    const cellH = (ph - margin * 2 - cellGap * (rows - 1)) / rows;

    const pages = [];
    for (let sStart = 0; sStart < state.docs.length; sStart += perSheet) {
      const chunk = state.docs.slice(sStart, sStart + perSheet);
      const sheet = document.createElement("canvas");
      sheet.width = pw;
      sheet.height = ph;
      const ctx = sheet.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, pw, ph);

      chunk.forEach((doc, offset) => {
        if (!doc.processedCanvas) return;
        const r = Math.floor(offset / cols);
        const c = offset % cols;
        const cx = margin + c * (cellW + cellGap);
        const cy = margin + r * (cellH + cellGap);

        const dims = getDocPrintedDimsMm(doc);
        const drawW = mm(dims.w);
        const drawH = mm(dims.h);
        const x = Math.round(cx + (cellW - drawW) / 2);
        let y;
        if (perSheet === 1 && doc.docPos === "top") y = margin;
        else if (perSheet === 1 && doc.docPos === "bottom") y = ph - margin - drawH;
        else y = Math.round(cy + (cellH - drawH) / 2);

        const src = doc.processedCanvas;
        if (state.docLayout.fit === "cover") {
          const scale = Math.max(drawW / src.width, drawH / src.height);
          const dw = src.width * scale;
          const dh = src.height * scale;
          ctx.save();
          ctx.beginPath();
          ctx.rect(x, y, drawW, drawH);
          ctx.clip();
          ctx.drawImage(src, x + (drawW - dw) / 2, y + (drawH - dh) / 2, dw, dh);
          ctx.restore();
        } else {
          ctx.drawImage(src, x, y, drawW, drawH);
        }

        if (doc.docBorder === "solid" || doc.docBorder === "dashed") {
          ctx.save();
          ctx.strokeStyle = "#64748b";
          ctx.lineWidth = mm(doc.docBorder === "dashed" ? 0.35 : 0.3);
          if (doc.docBorder === "dashed") ctx.setLineDash([mm(2), mm(1.5)]);
          ctx.strokeRect(x, y, drawW, drawH);
          ctx.restore();
        }
      });

      pages.push({ canvas: sheet, widthMm, heightMm });
    }
    return pages;
  }

  // 300 DPI PNG Export
  el.exportPngBtn.addEventListener("click", () => {
    const pages = buildExportSheets(300);
    if (pages.length === 0) {
      showToast(state.mode === "id" ? "আগে ID কার্ডের ছবি দিন" : "আগে একটি ডকুমেন্ট যোগ করুন");
      return;
    }
    if (state.mode === "id") {
      downloadCanvas(pages[0].canvas, `id-card-a4-300dpi-${Date.now()}.png`);
      showToast("300 DPI A4 PNG ডাউনলোড হয়েছে!");
    } else {
      const perSheet = Number(state.docLayout.perSheet || 1);
      const sheetIdx = Math.max(0, Math.floor(Math.max(0, state.activeDocIndex) / perSheet));
      const p = pages[Math.min(sheetIdx, pages.length - 1)];
      downloadCanvas(p.canvas, `document-sheet-${sheetIdx + 1}-300dpi.png`);
      showToast(`Sheet ${sheetIdx + 1} (300 DPI PNG) ডাউনলোড হয়েছে!`);
    }
  });

  // One-Click Offline 300 DPI Multi-Page PDF Export
  el.exportPdfBtn.addEventListener("click", () => {
    const pages = buildExportSheets(300);
    if (pages.length === 0) {
      showToast(state.mode === "id" ? "আগে ID কার্ডের ছবি দিন" : "আগে একটি ডকুমেন্ট যোগ করুন");
      return;
    }
    try {
      const fname =
        state.mode === "id"
          ? `id-card-a4-300dpi-${Date.now()}.pdf`
          : `documents-${state.docLayout.paper}-${Date.now()}.pdf`;
      const bytes = window.PdfExporter.downloadPdf(pages, fname, 0.92);
      showToast(`PDF ডাউনলোড হয়েছে! (${pages.length} page, ${Math.round(bytes / 1024)} KB)`);
    } catch (err) {
      console.error(err);
      showToast("PDF তৈরি করতে সমস্যা হয়েছে: " + err.message);
    }
  });

  function downloadCanvas(canvas, filename) {
    const a = document.createElement("a");
    a.download = filename;
    a.href = canvas.toDataURL("image/png");
    a.click();
  }

  // ==================== 4-POINT PERSPECTIVE CROP MODAL ====================
  let cropTarget = null;
  let cropPts = defaultQuad();
  let draggingIdx = -1;

  function openCropModal(item) {
    cropTarget = item;
    cropPts = item.quad.map((p) => ({ x: p.x, y: p.y }));

    const oriented = window.ImageOps.createOrientedCanvas(item.img, item.rotation, item.flipH);
    const maxDisplay = 900;
    let w = oriented.width;
    let h = oriented.height;
    if (Math.max(w, h) > maxDisplay) {
      const s = maxDisplay / Math.max(w, h);
      w = Math.round(w * s);
      h = Math.round(h * s);
    }

    el.cropCanvas.width = w;
    el.cropCanvas.height = h;
    el.cropCanvas.getContext("2d").drawImage(oriented, 0, 0, w, h);

    el.cropOverlay.width = w;
    el.cropOverlay.height = h;
    el.cropModal.classList.add("open");
    drawCropOverlay();
  }

  function closeCropModal() {
    el.cropModal.classList.remove("open");
    cropTarget = null;
    draggingIdx = -1;
  }

  function drawCropOverlay() {
    const cvs = el.cropOverlay;
    const ctx = cvs.getContext("2d");
    const w = cvs.width;
    const h = cvs.height;
    ctx.clearRect(0, 0, w, h);

    const pts = cropPts.map((p) => ({ x: p.x * w, y: p.y * h }));

    // Darken outside quad
    ctx.save();
    ctx.fillStyle = "rgba(2, 6, 23, 0.55)";
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.closePath();
    ctx.fill("evenodd");
    ctx.restore();

    // Quad outline
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = Math.max(2, w / 280);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.closePath();
    ctx.stroke();

    // Corner handles
    const r = Math.max(10, Math.min(18, w / 48));
    pts.forEach((p, idx) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = idx === draggingIdx ? "#10b981" : "#3b82f6";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    });

    // Zoom Magnifier Loupe when dragging a corner handle
    if (draggingIdx >= 0) {
      const p = pts[draggingIdx];
      const zoom = 2.6;
      const loupeR = Math.max(48, Math.min(76, Math.min(w, h) * 0.14));
      const margin = 16;

      // Place loupe on the opposite quadrant so it never blocks the corner being dragged
      const lx = p.x < w / 2 ? w - loupeR - margin : loupeR + margin;
      const ly = p.y < h / 2 ? h - loupeR - margin : loupeR + margin;

      const srcHalf = loupeR / zoom;
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.65)";
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(lx, ly, loupeR, 0, Math.PI * 2);
      ctx.fillStyle = "#0f172a";
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.beginPath();
      ctx.arc(lx, ly, loupeR, 0, Math.PI * 2);
      ctx.clip();

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        el.cropCanvas,
        p.x - srcHalf,
        p.y - srcHalf,
        srcHalf * 2,
        srcHalf * 2,
        lx - loupeR,
        ly - loupeR,
        loupeR * 2,
        loupeR * 2
      );

      // Draw exact quad corner guide lines inside loupe
      const nextPt = pts[(draggingIdx + 1) % 4];
      const prevPt = pts[(draggingIdx + 3) % 4];
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lx + (prevPt.x - p.x) * zoom, ly + (prevPt.y - p.y) * zoom);
      ctx.lineTo(lx, ly);
      ctx.lineTo(lx + (nextPt.x - p.x) * zoom, ly + (nextPt.y - p.y) * zoom);
      ctx.stroke();

      // Crosshair at exact center
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lx - 12, ly);
      ctx.lineTo(lx + 12, ly);
      ctx.moveTo(lx, ly - 12);
      ctx.lineTo(lx, ly + 12);
      ctx.stroke();
      ctx.restore();

      // Crisp outer ring
      ctx.beginPath();
      ctx.arc(lx, ly, loupeR, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    }
  }

  function getPointerNorm(e) {
    const rect = el.cropOverlay.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  }

  function startDrag(e) {
    const p = getPointerNorm(e);
    let best = -1;
    let bestD = 0.08;
    cropPts.forEach((pt, idx) => {
      const d = Math.hypot(pt.x - p.x, pt.y - p.y);
      if (d < bestD) {
        bestD = d;
        best = idx;
      }
    });
    if (best >= 0) {
      draggingIdx = best;
      e.preventDefault();
      drawCropOverlay();
    }
  }

  function moveDrag(e) {
    if (draggingIdx < 0) return;
    e.preventDefault();
    const p = getPointerNorm(e);
    cropPts[draggingIdx] = p;
    drawCropOverlay();
  }

  function endDrag() {
    if (draggingIdx >= 0) {
      draggingIdx = -1;
      drawCropOverlay();
    }
  }

  el.cropOverlay.addEventListener("mousedown", startDrag);
  window.addEventListener("mousemove", moveDrag);
  window.addEventListener("mouseup", endDrag);

  el.cropOverlay.addEventListener("touchstart", startDrag, { passive: false });
  window.addEventListener("touchmove", moveDrag, { passive: false });
  window.addEventListener("touchend", endDrag);

  el.cropAutoBtn.addEventListener("click", () => {
    if (!cropTarget) return;
    const detected = window.ImageOps.detectDocumentQuad(el.cropCanvas);
    if (detected) {
      cropPts = detected;
      drawCropOverlay();
      showToast("অটো ৪-কোনা পাওয়া গেছে! দরকার হলে একটু টেনে ঠিক করুন।");
    } else {
      showToast("কোনা পরিষ্কারভাবে পাওয়া যায়নি — হাত দিয়ে টেনে বসান।");
    }
  });
  el.cropChequeAutoBtn.addEventListener("click", () => {
    if (!cropTarget) return;
    const detected = window.ImageOps.detectChequeQuad(el.cropCanvas);
    if (detected) {
      cropPts = detected;
      drawCropOverlay();
      showToast("চেক লিফের ৪-কোনা ও বাম tear-line পাওয়া গেছে!");
    } else {
      showToast("চেকের কোনা পরিষ্কার পাওয়া যায়নি — হাত দিয়ে টেনে বসান।");
    }
  });
  el.cropResetBtn.addEventListener("click", () => {
    cropPts = defaultQuad();
    drawCropOverlay();
  });
  el.cropCancelBtn.addEventListener("click", closeCropModal);
  el.cropCancelBtn2.addEventListener("click", closeCropModal);

  el.cropApplyBtn.addEventListener("click", () => {
    if (!cropTarget) return;
    pushUndo();
    cropTarget.quad = cropPts.map((p) => ({ x: p.x, y: p.y }));
    processItem(cropTarget);
    closeCropModal();
    renderAll();
    showToast("ছবি সোজা করা হয়েছে!");
  });

  // Initial render
  window.addEventListener("resize", () => fitZoom());
  renderAll();
  setTimeout(fitZoom, 50);
})();
