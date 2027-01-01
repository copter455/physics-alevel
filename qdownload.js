/**
 * โมดูลดาวน์โหลดโจทย์ฟิสิกส์ (เฉพาะตัวโจทย์เท่านั้น ไม่มีเฉลย 100%)
 * รองรับ PDF (A4 จัดหน้าอัตโนมัติ) และรูปภาพ PNG / .zip (ไม่โดน Safari บล็อก)
 * พร้อมลายน้ำอีเมลผู้โหลดและการเรนเดอร์ทีละข้อเพื่อประหยัด RAM บน iPad/iPhone Safari
 */
(function () {
  "use strict";

  const CROP_X_START = 0.065;
  const CROP_X_END = 0.955;

  const CDN_LIBS = {
    jspdf: {
      url: "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js",
      ready: function () {
        return Boolean(window.jspdf && window.jspdf.jsPDF);
      },
    },
    jszip: {
      url: "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js",
      ready: function () {
        return Boolean(window.JSZip);
      },
    },
    html2canvas: {
      url: "https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js",
      ready: function () {
        return Boolean(window.html2canvas);
      },
    },
  };

  const libPromises = {};
  const qdlMediaCache = {};
  let mediaProxyUnsupported = false;

  const dlState = {
    ctx: null,
    scope: "SINGLE", // SINGLE | RANGE | ALL
    format: "PDF", // PDF | IMAGE
    rangeFrom: 1,
    rangeTo: 1,
    running: false,
    cancelled: false,
    eventsBound: false,
  };

  function getBridge() {
    return window.__PHYSICS_APP_BRIDGE__ || null;
  }

  function isAllowed() {
    const bridge = getBridge();
    if (bridge && typeof bridge.isDownloadAllowed === "function") {
      return Boolean(bridge.isDownloadAllowed());
    }
    return true;
  }

  function getUserEmail() {
    const bridge = getBridge();
    const em = bridge && bridge.state && bridge.state.email;
    return String(em || "ผู้ใช้งานระบบ").trim();
  }

  function isAdminBlockedHint() {
    const bridge = getBridge();
    if (!bridge || !bridge.state) return false;
    const st = bridge.state;
    return Boolean(st.isAdmin && st.systemStatus && st.systemStatus.allowQuestionDownload === false);
  }

  function syncVisibility() {
    const allowed = isAllowed();
    const adminHint = isAdminBlockedHint();
    document.querySelectorAll("[data-download-trigger]").forEach(function (el) {
      el.classList.toggle("hidden", !allowed);
      if (adminHint) {
        const baseTitle = el.getAttribute("data-base-title") || el.getAttribute("title") || "ดาวน์โหลดโจทย์";
        if (!el.getAttribute("data-base-title")) {
          el.setAttribute("data-base-title", baseTitle);
        }
        el.setAttribute("title", baseTitle + " (สิทธิ์ผู้ดูแลระบบ: ขณะนี้ปิดดาวน์โหลดสำหรับนักเรียน)");
      } else if (el.getAttribute("data-base-title")) {
        el.setAttribute("title", el.getAttribute("data-base-title"));
      }
    });
  }

  function ensureLib(key) {
    const meta = CDN_LIBS[key];
    if (!meta) return Promise.reject(new Error("ไม่พบไลบรารี: " + key));
    if (meta.ready()) return Promise.resolve();
    if (libPromises[key]) return libPromises[key];

    libPromises[key] = new Promise(function (resolve, reject) {
      const script = document.createElement("script");
      script.src = meta.url;
      script.async = true;
      script.crossOrigin = "anonymous";
      script.onload = function () {
        if (meta.ready()) {
          resolve();
        } else {
          delete libPromises[key];
          reject(new Error("โหลดเครื่องมือสร้างไฟล์ไม่สมบูรณ์ กรุณาลองใหม่"));
        }
      };
      script.onerror = function () {
        delete libPromises[key];
        reject(new Error("ไม่สามารถโหลดเครื่องมือสร้างไฟล์ได้ กรุณาตรวจสอบอินเทอร์เน็ต"));
      };
      document.head.appendChild(script);
    });
    return libPromises[key];
  }

  function yieldFrame(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms == null ? 15 : ms);
    });
  }

  function disposeCanvas(c) {
    if (!c) return;
    try {
      c.width = 0;
      c.height = 0;
    } catch (_) {}
  }

  function sanitizeFilename(raw) {
    return String(raw || "physics_questions")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 64) || "physics_questions";
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 1000);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 15000);
  }

  function showToast(msg, type) {
    const bridge = getBridge();
    if (bridge && typeof bridge.showToast === "function") {
      bridge.showToast(msg, type);
    }
  }

  function getDifficultyText(d) {
    const level = Number(d);
    if (level === 1) return "ระดับ: ง่าย";
    if (level === 3) return "ระดับ: ยาก";
    return "ระดับ: ปานกลาง";
  }

  function formatThaiDateShort() {
    try {
      return new Date().toLocaleDateString("th-TH", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    } catch (_) {
      return new Date().toISOString().slice(0, 10);
    }
  }

  function drawWatermarkAndFooter(ctx, w, h, email, pageLabel) {
    const wmText = String(email || "ผู้ใช้งานระบบ");

    // ลายน้ำแนวทแยงจาง ๆ ทั่วทั้งหน้า
    ctx.save();
    ctx.globalAlpha = 0.085;
    ctx.fillStyle = "#334155";
    ctx.font = '600 18px "IBM Plex Sans Thai", "Sarabun", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const stepX = Math.max(280, Math.round(wmText.length * 14 + 130));
    const stepY = 175;
    ctx.translate(w / 2, h / 2);
    ctx.rotate((-28 * Math.PI) / 180);
    const diag = Math.sqrt(w * w + h * h);
    for (let y = -diag; y <= diag; y += stepY) {
      for (let x = -diag; x <= diag; x += stepX) {
        const offset = (Math.round(y / stepY) % 2 === 0 ? 0 : stepX / 2);
        ctx.fillText(wmText, x + offset, y);
      }
    }
    ctx.restore();

    // แถบด้านล่างแสดงอีเมลผู้โหลด + ข้อความระบุชัดเจนว่าไม่มีเฉลย
    const footerH = Math.max(28, Math.round(w * 0.025));
    const footY = h - footerH;
    ctx.save();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(24, footY);
    ctx.lineTo(w - 24, footY);
    ctx.stroke();

    const fontPx = Math.max(11, Math.min(14, Math.round(w * 0.0115)));
    ctx.font = '500 ' + fontPx + 'px "IBM Plex Sans Thai", "Sarabun", sans-serif';
    ctx.fillStyle = "#64748b";
    ctx.textBaseline = "middle";

    ctx.textAlign = "left";
    ctx.fillText("สำหรับใช้งานส่วนตัว: " + wmText + " • เฉพาะโจทย์ (ไม่มีเฉลย)", 26, footY + footerH / 2);

    if (pageLabel) {
      ctx.textAlign = "right";
      ctx.fillText(pageLabel, w - 26, footY + footerH / 2);
    }
    ctx.restore();
  }

  function canvasToBlobPromise(canvas, mime, quality) {
    return new Promise(function (resolve, reject) {
      try {
        canvas.toBlob(
          function (blob) {
            if (blob) resolve(blob);
            else reject(new Error("แปลงภาพไม่สำเร็จ"));
          },
          mime || "image/png",
          quality
        );
      } catch (err) {
        reject(err);
      }
    });
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  /* ==========================================================================
     QBANK RENDERER (Question-ONLY: uses ONLY item.b and item.q — NEVER solutions)
     ========================================================================== */

  async function getScratchQBankPage(getPdfDocFn, bookId, pageIdx, renderScale, scratchCache) {
    const key = bookId + ":" + pageIdx + ":" + renderScale.toFixed(2);
    if (scratchCache.key === key && scratchCache.canvas) {
      return scratchCache.canvas;
    }
    if (scratchCache.canvas) {
      disposeCanvas(scratchCache.canvas);
      scratchCache.canvas = null;
      scratchCache.key = "";
    }
    const pdfDoc = await getPdfDocFn(bookId);
    const page = await pdfDoc.getPage(pageIdx + 1);
    const viewport = page.getViewport({ scale: renderScale });
    const off = document.createElement("canvas");
    off.width = Math.max(10, Math.floor(viewport.width));
    off.height = Math.max(10, Math.floor(viewport.height));
    const ctx = off.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, off.width, off.height);
    await page.render({ canvasContext: ctx, viewport: viewport }).promise;
    scratchCache.key = key;
    scratchCache.canvas = off;
    return off;
  }

  async function renderQBankQuestionCanvas(item, displayNo, ctxObj, renderScale, scratchCache, includeFooterSpace) {
    const regions = item && Array.isArray(item.q) ? item.q : [];
    if (!regions.length || !item.b) {
      const emptyC = document.createElement("canvas");
      emptyC.width = 960;
      emptyC.height = 140;
      const ectx = emptyC.getContext("2d", { alpha: false });
      ectx.fillStyle = "#ffffff";
      ectx.fillRect(0, 0, emptyC.width, emptyC.height);
      ectx.fillStyle = "#64748b";
      ectx.font = '500 20px "IBM Plex Sans Thai", "Sarabun", sans-serif';
      ectx.fillText("ข้อที่ " + displayNo + " — ไม่พบกรอบภาพโจทย์", 28, 70);
      return emptyC;
    }

    // ตัดเฉพาะกรอบโจทย์ item.q ลงบนแคนวาสชั่วคราว (ไม่แตะต้องเฉลยใด ๆ)
    const parts = [];
    let maxW = 0;
    let totalH = 0;

    for (let i = 0; i < regions.length; i++) {
      const reg = regions[i];
      const fullCanvas = await getScratchQBankPage(ctxObj.getQBankPdfDoc, item.b, reg[0], renderScale, scratchCache);
      const y0 = Math.max(0, Math.min(1, reg[1]));
      const y1 = Math.max(y0 + 0.01, Math.min(1, reg[2]));
      const has2D = reg.length >= 5;
      const x0 = has2D ? Math.max(0, Math.min(1, reg[3])) : CROP_X_START;
      const x1 = has2D ? Math.max(x0 + 0.02, Math.min(1, reg[4])) : CROP_X_END;

      const sx = Math.floor(fullCanvas.width * x0);
      const sw = Math.max(10, Math.floor(fullCanvas.width * (x1 - x0)));
      const sy = Math.floor(fullCanvas.height * y0);
      const sh = Math.max(10, Math.floor(fullCanvas.height * (y1 - y0)));
      const defaultW = Math.max(10, Math.floor(fullCanvas.width * (CROP_X_END - CROP_X_START)));
      const partW = Math.max(sw, defaultW);

      const slice = document.createElement("canvas");
      slice.width = partW;
      slice.height = sh;
      const sctx = slice.getContext("2d", { alpha: false });
      sctx.fillStyle = "#ffffff";
      sctx.fillRect(0, 0, partW, sh);
      sctx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      if (
        item.nm &&
        Array.isArray(item.nm) &&
        item.nm.length >= 5 &&
        Number(item.nm[0]) === Number(reg[0])
      ) {
        const rx0 = Math.floor(fullCanvas.width * item.nm[1]) - sx;
        const ry0 = Math.floor(fullCanvas.height * item.nm[2]) - sy;
        const rx1 = Math.ceil(fullCanvas.width * item.nm[3]) - sx;
        const ry1 = Math.ceil(fullCanvas.height * item.nm[4]) - sy;
        const cx0 = Math.max(0, Math.min(sw, rx0));
        const cy0 = Math.max(0, Math.min(sh, ry0));
        const cx1 = Math.max(cx0, Math.min(sw, rx1));
        const cy1 = Math.max(cy0, Math.min(sh, ry1));
        if (cx1 > cx0 && cy1 > cy0) {
          sctx.fillStyle = "#ffffff";
          sctx.fillRect(cx0, cy0, cx1 - cx0, cy1 - cy0);
        }
      }

      parts.push(slice);
      if (partW > maxW) maxW = partW;
      totalH += sh;
    }

    const padX = 24;
    const headerH = 44;
    const padBottom = includeFooterSpace ? 44 : 18;
    const gapBetween = 8;
    const contentGapTotal = Math.max(0, parts.length - 1) * gapBetween;
    const outW = maxW + padX * 2;
    const outH = headerH + totalH + contentGapTotal + padBottom;

    const out = document.createElement("canvas");
    out.width = outW;
    out.height = outH;
    const octx = out.getContext("2d", { alpha: false });
    octx.fillStyle = "#ffffff";
    octx.fillRect(0, 0, outW, outH);

    // แถบหัวข้อกะทัดรัด (ข้อที่ + ระดับ + ที่มา)
    octx.save();
    const badgeLabel = "ข้อที่ " + displayNo;
    octx.font = '700 17px "IBM Plex Sans Thai", "Sarabun", sans-serif';
    const bW = Math.ceil(octx.measureText(badgeLabel).width) + 24;
    octx.fillStyle = "#1d4ed8";
    roundRectPath(octx, padX, 10, bW, 26, 6);
    octx.fill();
    octx.fillStyle = "#ffffff";
    octx.textBaseline = "middle";
    octx.fillText(badgeLabel, padX + 12, 23);

    let cursorX = padX + bW + 10;
    const diffText = getDifficultyText(item.d);
    octx.font = '600 15px "IBM Plex Sans Thai", "Sarabun", sans-serif';
    octx.fillStyle = Number(item.d) === 1 ? "#15803d" : Number(item.d) === 3 ? "#b91c1c" : "#b45309";
    octx.fillText(diffText, cursorX, 23);
    cursorX += Math.ceil(octx.measureText(diffText).width) + 12;

    if (item.src) {
      octx.font = '500 14px "IBM Plex Sans Thai", "Sarabun", sans-serif';
      octx.fillStyle = "#475569";
      octx.fillText("• " + String(item.src), cursorX, 23);
    }

    if (ctxObj.qbankChapterLabel) {
      octx.font = '500 13px "IBM Plex Sans Thai", "Sarabun", sans-serif';
      octx.fillStyle = "#64748b";
      octx.textAlign = "right";
      octx.fillText(String(ctxObj.qbankChapterLabel), outW - padX, 23);
      octx.textAlign = "left";
    }
    octx.restore();

    let curY = headerH;
    for (let i = 0; i < parts.length; i++) {
      octx.drawImage(parts[i], padX, curY);
      curY += parts[i].height + gapBetween;
      disposeCanvas(parts[i]);
    }

    return out;
  }

  /* ==========================================================================
     EXAM RENDERER (หมวด 1 & 2 — Question-ONLY HTML/KaTeX + Drive Image Proxy)
     ========================================================================== */

  function extractDriveFileId(url) {
    const s = String(url || "").trim();
    if (!s) return "";
    const m = s.match(/(?:\/d\/|[?&]id=)([a-zA-Z0-9_-]{15,})/);
    return m && m[1] ? m[1] : "";
  }

  function isSameOriginUrl(url) {
    const s = String(url || "").trim();
    if (!s) return false;
    if (s.indexOf("data:") === 0 || s.indexOf("blob:") === 0) return true;
    try {
      const parsed = new URL(s, window.location.href);
      return parsed.origin === window.location.origin;
    } catch (_) {
      return false;
    }
  }

  async function prefetchExamMedia(sliceItems, onStatus) {
    const bridge = getBridge();
    const map = {};
    if (!bridge || !sliceItems || !sliceItems.length) return map;

    const urlToId = {};
    const neededIds = [];
    const seen = {};

    function registerUrl(rawUrl) {
      const s = String(rawUrl || "").trim();
      if (!s) return;
      const norm = typeof bridge.normalizeClientImageUrl === "function" ? bridge.normalizeClientImageUrl(s) : s;
      if (isSameOriginUrl(norm) || norm.indexOf("/r2/q/") !== -1) {
        map[s] = norm;
        map[norm] = norm;
        return;
      }
      const fid = extractDriveFileId(s) || extractDriveFileId(norm);
      if (!fid) return;
      urlToId[s] = fid;
      urlToId[norm] = fid;
      if (qdlMediaCache[fid] !== undefined) {
        map[s] = qdlMediaCache[fid];
        map[norm] = qdlMediaCache[fid];
        return;
      }
      if (!seen[fid]) {
        seen[fid] = true;
        neededIds.push(fid);
      }
    }

    sliceItems.forEach(function (q) {
      if (!q) return;
      registerUrl(q.questionImageUrl);
      if (Array.isArray(q.choiceImages)) {
        q.choiceImages.forEach(registerUrl);
      }
    });

    if (neededIds.length > 0 && !mediaProxyUnsupported) {
      const token = bridge.state && bridge.state.sessionToken;
      if (token && typeof bridge.callApi === "function") {
        const batchSize = 15;
        for (let i = 0; i < neededIds.length; i += batchSize) {
          if (dlState.cancelled) break;
          const batch = neededIds.slice(i, i + batchSize);
          if (typeof onStatus === "function") {
            onStatus("กำลังเตรียมภาพประกอบโจทย์ " + Math.min(i + batch.length, neededIds.length) + " / " + neededIds.length + " ภาพ...");
          }
          try {
            const res = await bridge.callApi("getQuestionMediaImages", {
              sessionToken: token,
              fileIds: batch,
            });
            if (res && res.ok && res.images) {
              batch.forEach(function (fid) {
                qdlMediaCache[fid] = res.images[fid] || "";
              });
            }
          } catch (err) {
            const msg = String(err && err.message ? err.message : err);
            if (msg.indexOf("getQuestionMediaImages") !== -1 || msg.indexOf("ไม่พบคำสั่ง API") !== -1) {
              mediaProxyUnsupported = true;
              break;
            }
            if (msg.indexOf("ปิดการดาวน์โหลดโจทย์") !== -1) {
              throw err;
            }
          }
        }
      }
    }

    Object.keys(urlToId).forEach(function (u) {
      const fid = urlToId[u];
      if (qdlMediaCache[fid]) {
        map[u] = qdlMediaCache[fid];
      }
    });

    return map;
  }

  function resolveSafeImgSrc(rawUrl, mediaMap) {
    const bridge = getBridge();
    const s = String(rawUrl || "").trim();
    if (!s) return "";
    const norm = bridge && typeof bridge.normalizeClientImageUrl === "function" ? bridge.normalizeClientImageUrl(s) : s;
    let chosen = "";
    if (mediaMap[s]) chosen = mediaMap[s];
    else if (mediaMap[norm]) chosen = mediaMap[norm];
    else if (isSameOriginUrl(norm) || norm.indexOf("/r2/q/") !== -1) chosen = norm;
    if (!chosen) return "";
    if (chosen.indexOf("/r2/q/") !== -1 && !/[?&]cors=1/.test(chosen)) {
      chosen += (chosen.indexOf("?") === -1 ? "?" : "&") + "cors=1";
    }
    return chosen;
  }

  function getOrCreateRenderStage() {
    let stage = document.getElementById("qdl-offscreen-stage");
    if (!stage) {
      stage = document.createElement("div");
      stage.id = "qdl-offscreen-stage";
      stage.className = "qdl-render-stage";
      document.body.appendChild(stage);
    }
    return stage;
  }

  function waitForImages(container) {
    const imgs = Array.from(container.querySelectorAll("img"));
    if (!imgs.length) return Promise.resolve();
    return Promise.all(
      imgs.map(function (img) {
        if (img.complete) return Promise.resolve();
        return new Promise(function (resolve) {
          const timer = setTimeout(resolve, 6000);
          img.onload = function () {
            clearTimeout(timer);
            resolve();
          };
          img.onerror = function () {
            clearTimeout(timer);
            resolve();
          };
        });
      })
    );
  }

  function appendSafeQuestionImage(parent, rawUrl, altText, className, mediaMap) {
    const safeSrc = resolveSafeImgSrc(rawUrl, mediaMap);
    if (safeSrc) {
      const img = document.createElement("img");
      img.className = className;
      img.alt = altText;
      if (!isSameOriginUrl(safeSrc) && !/^data:/i.test(safeSrc)) {
        img.crossOrigin = "anonymous";
      }
      img.src = safeSrc;
      parent.appendChild(img);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "qdl-img-fallback";
      placeholder.textContent = "[" + altText + " — ดูภาพคมชัดในระบบออนไลน์]";
      parent.appendChild(placeholder);
    }
  }

  async function renderExamQuestionCanvas(q, displayNo, ctxObj, mediaMap, scale, includeFooterSpace) {
    const bridge = getBridge();
    const stage = getOrCreateRenderStage();
    stage.innerHTML = "";
    stage.style.paddingBottom = includeFooterSpace ? "46px" : "20px";

    const card = document.createElement("div");
    card.className = "qdl-exam-card";

    // Header badge
    const head = document.createElement("div");
    head.className = "qdl-exam-head";
    const numPill = document.createElement("span");
    numPill.className = "qdl-exam-num-pill";
    numPill.textContent = "ข้อที่ " + displayNo;
    head.appendChild(numPill);

    const partPill = document.createElement("span");
    partPill.className = "qdl-exam-part-pill";
    const ptsLabel = q.points ? " (" + q.points + " คะแนน)" : "";
    partPill.textContent = (q.questionType === "MC" ? "ปรนัย" : "อัตนัย / เติมคำตอบ") + ptsLabel;
    head.appendChild(partPill);

    if (q.sourceLabel) {
      const srcPill = document.createElement("span");
      srcPill.className = "qdl-exam-src-pill";
      srcPill.textContent = String(q.sourceLabel);
      head.appendChild(srcPill);
    }

    if (q.isOutOfScope) {
      const outPill = document.createElement("span");
      outPill.className = "qdl-exam-out-pill";
      outPill.textContent = "นอกหลักสูตร 2560";
      head.appendChild(outPill);
    }

    card.appendChild(head);

    // Stem (Question Text + KaTeX ONLY)
    const stemEl = document.createElement("div");
    stemEl.className = "qdl-exam-stem";
    if (bridge && typeof bridge.setMathText === "function") {
      bridge.setMathText(stemEl, q.questionText || "");
    } else {
      stemEl.textContent = String(q.questionText || "");
    }
    card.appendChild(stemEl);

    // Question image
    if (q.questionImageUrl) {
      const figWrap = document.createElement("div");
      figWrap.className = "qdl-exam-fig";
      appendSafeQuestionImage(figWrap, q.questionImageUrl, "ภาพประกอบโจทย์", "qdl-exam-fig-img", mediaMap);
      card.appendChild(figWrap);
    }

    // Neutral choices or blank answer lines (ZERO solution or selection hints!)
    if (q.questionType === "MC" && Array.isArray(q.choices) && q.choices.length > 0) {
      const choicesWrap = document.createElement("div");
      choicesWrap.className = "qdl-exam-choices";
      q.choices.forEach(function (choiceText, cIdx) {
        const row = document.createElement("div");
        row.className = "qdl-exam-choice";

        const badge = document.createElement("span");
        badge.className = "qdl-exam-choice-idx";
        badge.textContent = String(cIdx + 1);
        row.appendChild(badge);

        const body = document.createElement("div");
        body.className = "qdl-exam-choice-body";
        if (bridge && typeof bridge.setMathText === "function") {
          bridge.setMathText(body, choiceText || "");
        } else {
          body.textContent = String(choiceText || "");
        }
        const rawCImg = Array.isArray(q.choiceImages) ? q.choiceImages[cIdx] : "";
        if (rawCImg) {
          appendSafeQuestionImage(
            body,
            rawCImg,
            "ภาพตัวเลือก " + (cIdx + 1),
            "qdl-exam-choice-img",
            mediaMap
          );
        }
        row.appendChild(body);
        choicesWrap.appendChild(row);
      });
      card.appendChild(choicesWrap);
    } else {
      const ansWrap = document.createElement("div");
      ansWrap.className = "qdl-exam-num-box";
      const subCount = Math.max(1, Number(q.numericSubCount || 1));
      const subLabels = Array.isArray(q.numericSubLabels) ? q.numericSubLabels : [];
      if (subCount > 1) {
        for (let s = 0; s < subCount; s++) {
          const line = document.createElement("div");
          line.className = "qdl-exam-num-line";
          const lbl = subLabels[s] ? String(subLabels[s]) : "คำตอบที่ " + (s + 1);
          line.textContent = lbl + " :  ____________________________________";
          ansWrap.appendChild(line);
        }
      } else {
        const line = document.createElement("div");
        line.className = "qdl-exam-num-line";
        line.textContent = "คำตอบ :  ____________________________________";
        ansWrap.appendChild(line);
      }
      card.appendChild(ansWrap);
    }

    stage.appendChild(card);

    if (document.fonts && document.fonts.ready) {
      try {
        await document.fonts.ready;
      } catch (_) {}
    }
    await waitForImages(stage);

    const rendered = await window.html2canvas(stage, {
      scale: scale,
      backgroundColor: "#ffffff",
      useCORS: true,
      logging: false,
    });
    stage.innerHTML = "";
    return rendered;
  }

  /* ==========================================================================
     PDF & ZIP EXPORT RUNNERS (Sequential & Memory-Safe for Safari iPad/iPhone)
     ========================================================================== */

  function drawPdfPageHeader(ctx, pageW, title, rangeText, isFirstPage, count) {
    const padX = 48;
    ctx.save();
    if (isFirstPage) {
      ctx.fillStyle = "#eff6ff";
      ctx.strokeStyle = "#bfdbfe";
      ctx.lineWidth = 2;
      roundRectPath(ctx, padX, 34, pageW - padX * 2, 108, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#1e3a8a";
      ctx.font = '700 28px "IBM Plex Sans Thai", "Sarabun", sans-serif';
      ctx.textBaseline = "top";
      ctx.fillText(title, padX + 22, 52, pageW - padX * 2 - 44);

      ctx.fillStyle = "#334155";
      ctx.font = '500 18px "IBM Plex Sans Thai", "Sarabun", sans-serif';
      ctx.fillText(
        rangeText + " (รวม " + count + " ข้อ)  •  เฉพาะโจทย์ (ไม่มีเฉลย)  •  " + formatThaiDateShort(),
        padX + 22,
        96,
        pageW - padX * 2 - 44
      );
      ctx.restore();
      return 162;
    }

    ctx.fillStyle = "#64748b";
    ctx.font = '600 16px "IBM Plex Sans Thai", "Sarabun", sans-serif';
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(title, padX, 46, pageW * 0.65);
    ctx.textAlign = "right";
    ctx.fillText(rangeText + " • เฉพาะโจทย์ (ไม่มีเฉลย)", pageW - padX, 46);
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, 66);
    ctx.lineTo(pageW - padX, 66);
    ctx.stroke();
    ctx.restore();
    return 82;
  }

  function setProgressUI(pct, text) {
    const fill = document.getElementById("qdl-progress-fill");
    const statusEl = document.getElementById("qdl-progress-text");
    if (fill) fill.style.width = Math.max(0, Math.min(100, Math.round(pct))) + "%";
    if (statusEl && text) statusEl.textContent = text;
  }

  async function runExport() {
    if (dlState.running || !dlState.ctx) return;
    if (!isAllowed()) {
      showToast("คุณครูได้ปิดการดาวน์โหลดโจทย์ชั่วคราว", "warn");
      syncVisibility();
      return;
    }

    const ctxObj = dlState.ctx;
    const total = ctxObj.items.length;
    if (!total) {
      showToast("ไม่พบข้อสอบสำหรับดาวน์โหลด", "warn");
      return;
    }

    const sel = getSelectedRange();
    const fromNo = sel.from;
    const toNo = sel.to;
    const count = toNo - fromNo + 1;
    const slice = ctxObj.items.slice(fromNo - 1, toNo);
    const email = getUserEmail();
    const isSingle = count === 1;
    const rangeTag = isSingle ? "ข้อ" + fromNo : "ข้อ" + fromNo + "-" + toNo;
    const filePrefix = sanitizeFilename(ctxObj.filePrefix || ctxObj.title);
    const rangeLabel = isSingle ? "ข้อที่ " + fromNo : "ข้อที่ " + fromNo + "–" + toNo;

    dlState.running = true;
    dlState.cancelled = false;
    updateModalRunningUI(true);
    setProgressUI(4, "กำลังเตรียมเครื่องมือสร้างไฟล์...");

    const scratchPageCache = { key: "", canvas: null };
    let a4Canvas = null;

    try {
      const libs = [];
      if (dlState.format === "PDF") libs.push(ensureLib("jspdf"));
      if (dlState.format === "IMAGE" && !isSingle) libs.push(ensureLib("jszip"));
      if (ctxObj.mode === "EXAM") libs.push(ensureLib("html2canvas"));
      await Promise.all(libs);

      let mediaMap = {};
      if (ctxObj.mode === "EXAM") {
        mediaMap = await prefetchExamMedia(slice, function (msg) {
          setProgressUI(10, msg);
        });
      }
      if (dlState.cancelled) throw new Error("__CANCELLED__");

      const renderQuestion = async function (item, displayNo, renderScale, includeFooterSpace) {
        if (ctxObj.mode === "QBANK") {
          return renderQBankQuestionCanvas(
            item,
            displayNo,
            ctxObj,
            renderScale,
            scratchPageCache,
            includeFooterSpace
          );
        }
        return renderExamQuestionCanvas(
          item,
          displayNo,
          ctxObj,
          mediaMap,
          renderScale,
          includeFooterSpace
        );
      };

      // ---- CASE 1: Single Question PNG ----
      if (dlState.format === "IMAGE" && isSingle) {
        setProgressUI(45, "กำลังสร้างไฟล์ภาพโจทย์ข้อที่ " + fromNo + "...");
        const qCanvas = await renderQuestion(slice[0], fromNo, 2.0, true);
        if (dlState.cancelled) {
          disposeCanvas(qCanvas);
          throw new Error("__CANCELLED__");
        }
        const qCtx = qCanvas.getContext("2d");
        drawWatermarkAndFooter(qCtx, qCanvas.width, qCanvas.height, email, "ข้อที่ " + fromNo);
        setProgressUI(90, "กำลังบันทึกไฟล์ภาพ...");
        const blob = await canvasToBlobPromise(qCanvas, "image/png");
        disposeCanvas(qCanvas);
        triggerBlobDownload(blob, filePrefix + "_" + rangeTag + ".png");
        setProgressUI(100, "ดาวน์โหลดเสร็จสิ้น!");
        showToast("ดาวน์โหลดภาพโจทย์ข้อที่ " + fromNo + " สำเร็จ");
        closeModal(true);
        return;
      }

      // ---- CASE 2: Multi-Question Images packaged in a single .ZIP ----
      if (dlState.format === "IMAGE" && !isSingle) {
        const zip = new window.JSZip();
        const useJpeg = count > 60;
        const mime = useJpeg ? "image/jpeg" : "image/png";
        const ext = useJpeg ? "jpg" : "png";
        const quality = useJpeg ? 0.92 : undefined;
        const scale = ctxObj.mode === "QBANK" ? (useJpeg ? 1.55 : 1.7) : 1.8;

        for (let i = 0; i < slice.length; i++) {
          if (dlState.cancelled) throw new Error("__CANCELLED__");
          const displayNo = fromNo + i;
          setProgressUI(
            12 + ((i + 0.5) / slice.length) * 76,
            "กำลังสร้างภาพโจทย์ข้อที่ " + displayNo + " (" + (i + 1) + "/" + slice.length + ")..."
          );
          const qCanvas = await renderQuestion(slice[i], displayNo, scale, true);
          if (dlState.cancelled) {
            disposeCanvas(qCanvas);
            throw new Error("__CANCELLED__");
          }
          const qCtx = qCanvas.getContext("2d");
          drawWatermarkAndFooter(qCtx, qCanvas.width, qCanvas.height, email, "ข้อที่ " + displayNo);
          const blob = await canvasToBlobPromise(qCanvas, mime, quality);
          disposeCanvas(qCanvas);
          zip.file("ข้อที่_" + String(displayNo).padStart(3, "0") + "." + ext, blob, {
            compression: "STORE",
          });
          await yieldFrame(12);
        }

        if (dlState.cancelled) throw new Error("__CANCELLED__");
        setProgressUI(92, "กำลังรวมไฟล์รูปภาพทั้งหมดเป็น .zip...");
        const zipBlob = await zip.generateAsync({ type: "blob", compression: "STORE" });
        triggerBlobDownload(zipBlob, filePrefix + "_" + rangeTag + ".zip");
        setProgressUI(100, "ดาวน์โหลดเสร็จสิ้น!");
        showToast("ดาวน์โหลดไฟล์รูปภาพ " + count + " ข้อ (.zip) สำเร็จ");
        closeModal(true);
        return;
      }

      // ---- CASE 3: PDF (Single or Multi-Question, A4 Pagination) ----
      const A4_W = 1240;
      const A4_H = 1754;
      const PAD_X = 48;
      const CONTENT_W = A4_W - PAD_X * 2;
      const FOOTER_SAFE_H = 54;
      const Q_GAP = 22;

      const doc = new window.jspdf.jsPDF({
        orientation: "p",
        unit: "mm",
        format: "a4",
        compress: true,
      });

      a4Canvas = document.createElement("canvas");
      a4Canvas.width = A4_W;
      a4Canvas.height = A4_H;
      const a4Ctx = a4Canvas.getContext("2d", { alpha: false });

      let pageNo = 1;
      let pageHasQuestion = false;
      let curY = 0;

      const startNewPage = function (isFirst) {
        a4Ctx.fillStyle = "#ffffff";
        a4Ctx.fillRect(0, 0, A4_W, A4_H);
        curY = drawPdfPageHeader(a4Ctx, A4_W, ctxObj.title || "แบบฝึกหัดฟิสิกส์", rangeLabel, isFirst, count);
        pageHasQuestion = false;
      };

      const flushPage = function (isLast) {
        drawWatermarkAndFooter(a4Ctx, A4_W, A4_H, email, "หน้า " + pageNo);
        const dataUrl = a4Canvas.toDataURL("image/jpeg", 0.86);
        doc.addImage(dataUrl, "JPEG", 0, 0, 210, 297);
        if (!isLast) {
          doc.addPage();
          pageNo += 1;
        }
      };

      startNewPage(true);
      const qScale = ctxObj.mode === "QBANK" ? (isSingle ? 2.0 : 1.65) : (isSingle ? 2.0 : 1.75);

      for (let i = 0; i < slice.length; i++) {
        if (dlState.cancelled) throw new Error("__CANCELLED__");
        const displayNo = fromNo + i;
        setProgressUI(
          12 + ((i + 0.5) / slice.length) * 78,
          "กำลังจัดหน้า PDF ข้อที่ " + displayNo + " (" + (i + 1) + "/" + slice.length + ")..."
        );

        const qCanvas = await renderQuestion(slice[i], displayNo, qScale, false);
        if (dlState.cancelled) {
          disposeCanvas(qCanvas);
          throw new Error("__CANCELLED__");
        }

        // Fit width to printable A4 area
        let drawW = CONTENT_W;
        let drawH = (qCanvas.height * drawW) / Math.max(1, qCanvas.width);
        let maxAvail = A4_H - FOOTER_SAFE_H - curY;

        if (drawH > maxAvail && pageHasQuestion) {
          flushPage(false);
          startNewPage(false);
          maxAvail = A4_H - FOOTER_SAFE_H - curY;
        }

        // If a single question is taller than full printable A4 height, scale proportionally
        const fullBodyMax = A4_H - FOOTER_SAFE_H - 82;
        if (drawH > fullBodyMax) {
          const ratio = fullBodyMax / drawH;
          drawW = Math.round(drawW * ratio);
          drawH = Math.round(drawH * ratio);
        }

        if (pageHasQuestion) {
          a4Ctx.save();
          a4Ctx.strokeStyle = "#e2e8f0";
          a4Ctx.lineWidth = 1.5;
          a4Ctx.beginPath();
          a4Ctx.moveTo(PAD_X, curY - Q_GAP / 2);
          a4Ctx.lineTo(A4_W - PAD_X, curY - Q_GAP / 2);
          a4Ctx.stroke();
          a4Ctx.restore();
        }

        const drawX = PAD_X + Math.round((CONTENT_W - drawW) / 2);
        a4Ctx.drawImage(qCanvas, drawX, curY, drawW, drawH);
        disposeCanvas(qCanvas);

        curY += drawH + Q_GAP;
        pageHasQuestion = true;
        await yieldFrame(12);
      }

      if (dlState.cancelled) throw new Error("__CANCELLED__");
      setProgressUI(94, "กำลังบันทึกไฟล์ PDF...");
      flushPage(true);
      const pdfBlob = doc.output("blob");
      triggerBlobDownload(pdfBlob, filePrefix + "_" + rangeTag + ".pdf");
      setProgressUI(100, "ดาวน์โหลดเสร็จสิ้น!");
      showToast("ดาวน์โหลดไฟล์ PDF (" + count + " ข้อ, " + pageNo + " หน้า) สำเร็จ");
      closeModal(true);
    } catch (err) {
      if (err && err.message === "__CANCELLED__") {
        showToast("ยกเลิกการดาวน์โหลดแล้ว", "warn");
      } else {
        showToast("ดาวน์โหลดไม่สำเร็จ: " + (err && err.message ? err.message : err), "danger");
      }
      updateModalRunningUI(false);
    } finally {
      if (scratchPageCache.canvas) {
        disposeCanvas(scratchPageCache.canvas);
        scratchPageCache.canvas = null;
      }
      if (a4Canvas) {
        disposeCanvas(a4Canvas);
        a4Canvas = null;
      }
      dlState.running = false;
      dlState.cancelled = false;
    }
  }

  /* ==========================================================================
     MODAL UI CONTROLLER
     ========================================================================== */

  function getSelectedRange() {
    const total = (dlState.ctx && dlState.ctx.items.length) || 0;
    const curNo = Math.max(1, Math.min(total, ((dlState.ctx && dlState.ctx.currentIndex) || 0) + 1));
    if (dlState.scope === "SINGLE") {
      return { from: curNo, to: curNo };
    }
    if (dlState.scope === "ALL") {
      return { from: 1, to: total };
    }
    let from = Math.max(1, Math.min(total, Number(dlState.rangeFrom) || 1));
    let to = Math.max(1, Math.min(total, Number(dlState.rangeTo) || total));
    if (from > to) {
      const tmp = from;
      from = to;
      to = tmp;
    }
    return { from: from, to: to };
  }

  function updateModalUI() {
    if (!dlState.ctx) return;
    const total = dlState.ctx.items.length;
    const curNo = Math.max(1, Math.min(total, (dlState.ctx.currentIndex || 0) + 1));

    const titleEl = document.getElementById("qdl-modal-subtitle");
    if (titleEl) {
      titleEl.textContent = dlState.ctx.title + " • ทั้งหมด " + total + " ข้อ";
    }

    const singleSub = document.getElementById("qdl-scope-single-sub");
    if (singleSub) singleSub.textContent = "ข้อที่ " + curNo;
    const allSub = document.getElementById("qdl-scope-all-sub");
    if (allSub) allSub.textContent = "ข้อที่ 1–" + total + " (" + total + " ข้อ)";

    document.querySelectorAll("[data-qdl-scope]").forEach(function (btn) {
      const sc = btn.getAttribute("data-qdl-scope");
      btn.classList.toggle("active", sc === dlState.scope);
    });
    document.querySelectorAll("[data-qdl-format]").forEach(function (btn) {
      const fm = btn.getAttribute("data-qdl-format");
      btn.classList.toggle("active", fm === dlState.format);
    });

    const rangeWrap = document.getElementById("qdl-range-panel");
    if (rangeWrap) rangeWrap.classList.toggle("hidden", dlState.scope !== "RANGE");

    const fromInp = document.getElementById("qdl-range-from");
    const toInp = document.getElementById("qdl-range-to");
    if (fromInp) {
      fromInp.max = String(total);
      if (document.activeElement !== fromInp) fromInp.value = String(dlState.rangeFrom);
    }
    if (toInp) {
      toInp.max = String(total);
      if (document.activeElement !== toInp) toInp.value = String(dlState.rangeTo);
    }

    // Quick preset range chips
    const chipsEl = document.getElementById("qdl-range-chips");
    if (chipsEl) {
      if (total > 50) {
        let html = "";
        for (let start = 1; start <= total; start += 50) {
          const end = Math.min(total, start + 49);
          const isAct = dlState.rangeFrom === start && dlState.rangeTo === end;
          html +=
            '<button type="button" class="qdl-chip' +
            (isAct ? " active" : "") +
            '" data-qdl-chip-from="' +
            start +
            '" data-qdl-chip-to="' +
            end +
            '">' +
            start +
            "–" +
            end +
            "</button>";
        }
        chipsEl.innerHTML = html;
        chipsEl.querySelectorAll("[data-qdl-chip-from]").forEach(function (chip) {
          chip.addEventListener("click", function () {
            dlState.rangeFrom = Number(chip.getAttribute("data-qdl-chip-from"));
            dlState.rangeTo = Number(chip.getAttribute("data-qdl-chip-to"));
            updateModalUI();
          });
        });
        chipsEl.classList.remove("hidden");
      } else {
        chipsEl.innerHTML = "";
        chipsEl.classList.add("hidden");
      }
    }

    const sel = getSelectedRange();
    const count = sel.to - sel.from + 1;

    const imgSub = document.getElementById("qdl-format-image-sub");
    if (imgSub) {
      imgSub.textContent =
        count <= 1
          ? "ได้ไฟล์ภาพ .png คมชัด 1 ไฟล์"
          : "รวม " + count + " ข้อในไฟล์ .zip เดียว (ไม่โดน Safari บล็อก)";
    }

    const warnEl = document.getElementById("qdl-memory-warn");
    if (warnEl) {
      if (count > 100) {
        warnEl.textContent =
          "⚠️ เลือกจำนวนมาก (" +
          count +
          " ข้อ) บน iPad/มือถือ แนะนำให้แบ่งดาวน์โหลดทีละ 50–100 ข้อ เพื่อป้องกัน Safari แรมเต็ม";
        warnEl.classList.remove("hidden");
      } else {
        warnEl.classList.add("hidden");
      }
    }

    const startBtn = document.getElementById("btn-qdl-start");
    if (startBtn && !dlState.running) {
      const targetExt = dlState.format === "PDF" ? "PDF" : count <= 1 ? "PNG" : "ZIP รูปภาพ";
      startBtn.textContent = "⬇ ดาวน์โหลด " + count + " ข้อ (" + targetExt + ")";
    }

    const wmEl = document.getElementById("qdl-watermark-email");
    if (wmEl) wmEl.textContent = getUserEmail();
  }

  function updateModalRunningUI(isRunning) {
    const controls = document.getElementById("qdl-controls-wrap");
    const progress = document.getElementById("qdl-progress-wrap");
    const startBtn = document.getElementById("btn-qdl-start");
    const cancelBtn = document.getElementById("btn-qdl-cancel");
    const closeBtn = document.getElementById("btn-qdl-close");
    if (controls) controls.classList.toggle("is-disabled", isRunning);
    if (progress) progress.classList.toggle("hidden", !isRunning);
    if (startBtn) startBtn.classList.toggle("hidden", isRunning);
    if (closeBtn) closeBtn.disabled = isRunning;
    if (cancelBtn) {
      cancelBtn.textContent = isRunning ? "ยกเลิกการสร้างไฟล์" : "ปิดหน้าต่าง";
    }
  }

  function openModal(ctxObj) {
    bindEvents();
    if (!isAllowed()) {
      showToast("คุณครูได้ปิดการดาวน์โหลดโจทย์ชั่วคราว", "warn");
      syncVisibility();
      return;
    }
    if (!ctxObj || !Array.isArray(ctxObj.items) || ctxObj.items.length === 0) {
      showToast("ไม่มีข้อสอบให้ดาวน์โหลดในขณะนี้", "warn");
      return;
    }

    const modal = document.getElementById("modal-question-download");
    if (!modal) return;

    const total = ctxObj.items.length;
    dlState.ctx = ctxObj;
    dlState.running = false;
    dlState.cancelled = false;
    dlState.scope = ctxObj.defaultScope || (total === 1 ? "SINGLE" : "RANGE");
    if (dlState.scope === "RANGE" && total <= 50) {
      dlState.rangeFrom = 1;
      dlState.rangeTo = total;
    } else {
      dlState.rangeFrom = 1;
      dlState.rangeTo = Math.min(total, 50);
    }
    dlState.format =
      ctxObj.defaultFormat === "IMAGE" || ctxObj.defaultFormat === "PDF"
        ? ctxObj.defaultFormat
        : "PDF";

    updateModalRunningUI(false);
    updateModalUI();
    modal.classList.remove("hidden");
  }

  function closeModal(force) {
    if (dlState.running && !force) {
      dlState.cancelled = true;
      return;
    }
    const modal = document.getElementById("modal-question-download");
    if (modal) modal.classList.add("hidden");
  }

  function bindEvents() {
    if (dlState.eventsBound) return;
    const modal = document.getElementById("modal-question-download");
    if (!modal) return;
    dlState.eventsBound = true;

    modal.addEventListener("click", function (ev) {
      if (ev.target === modal && !dlState.running) closeModal(true);
    });

    const closeBtn = document.getElementById("btn-qdl-close");
    if (closeBtn) {
      closeBtn.addEventListener("click", function () {
        if (!dlState.running) closeModal(true);
      });
    }

    const cancelBtn = document.getElementById("btn-qdl-cancel");
    if (cancelBtn) {
      cancelBtn.addEventListener("click", function () {
        if (dlState.running) {
          dlState.cancelled = true;
        } else {
          closeModal(true);
        }
      });
    }

    const startBtn = document.getElementById("btn-qdl-start");
    if (startBtn) startBtn.addEventListener("click", runExport);

    modal.querySelectorAll("[data-qdl-scope]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (dlState.running) return;
        dlState.scope = btn.getAttribute("data-qdl-scope") || "SINGLE";
        updateModalUI();
      });
    });

    modal.querySelectorAll("[data-qdl-format]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (dlState.running) return;
        dlState.format = btn.getAttribute("data-qdl-format") || "PDF";
        updateModalUI();
      });
    });

    const fromInp = document.getElementById("qdl-range-from");
    const toInp = document.getElementById("qdl-range-to");
    if (fromInp) {
      fromInp.addEventListener("input", function () {
        dlState.rangeFrom = Number(fromInp.value) || 1;
        updateModalUI();
      });
    }
    if (toInp) {
      toInp.addEventListener("input", function () {
        dlState.rangeTo = Number(toInp.value) || 1;
        updateModalUI();
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      bindEvents();
      syncVisibility();
    });
  } else {
    bindEvents();
    syncVisibility();
  }

  window.QuestionDownloader = {
    openModal: openModal,
    closeModal: closeModal,
    syncVisibility: syncVisibility,
    isAllowed: isAllowed,
  };
})();
