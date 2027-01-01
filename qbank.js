/**
 * คลังข้อสอบฟิสิกส์ สสวท. 20 บทเรียน + 2 บทเสริม (v3.121.0)
 * แสดงโจทย์แยกตามบทเรียน เรียงจากง่ายไปยาก พร้อมปุ่มเปิด-ซ่อนเฉลยละเอียดรายข้อ (ไม่มีตัวเลือก ไม่มีคะแนน ไม่มีจับเวลา)
 * ใช้ PDF.js เรนเดอร์โจทย์และเฉลยแบบคมชัดระดับเวกเตอร์บน Safari (iPad/iPhone/Mac) และคอมพิวเตอร์
 */
(function () {
  "use strict";

  const PDFJS_WORKER_SRC =
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
  const PAGE_SIZE = 10;
  // ตัดขอบขาวซ้าย-ขวาของหน้า A4 ออกอย่างพอดีเพื่อให้ตัวอักษรใหญ่และอ่านง่ายเต็มจอบนมือถือ/iPad
  const CROP_X_START = 0.065;
  const CROP_X_END = 0.955;

  const qState = {
    indexData: null,
    indexPromise: null,
    chapterCache: {}, // chNo -> chapter JSON
    pdfCache: {}, // bookId -> Promise<PDFDocumentProxy>
    pageCanvasCache: new Map(), // "bookId:pageIdx:scaleKey" -> Promise<HTMLCanvasElement>
    currentChapter: null,
    allItems: [],
    filteredItems: [],
    searchQuery: "",
    scopeFilter: "ALL",
    difficultyFilter: "ALL",
    onlyWithSolution: false,
    currentIndex: 0,
    visitedIds: {},
    openSolutions: {}, // item.id -> true
    observer: null,
    renderToken: 0,
  };

  function getChapterBadge(ch) {
    if (ch && ch.badgeLabel) return ch.badgeLabel;
    return "บทที่ " + (ch && ch.no != null ? ch.no : "");
  }

  function getDifficultyMeta(d) {
    const level = Number(d);
    if (level === 1) return { level: 1, short: "ง่าย", label: "ระดับ: ง่าย", cls: "diff-1" };
    if (level === 3) return { level: 3, short: "ยาก", label: "ระดับ: ยาก", cls: "diff-3" };
    return { level: 2, short: "ปานกลาง", label: "ระดับ: ปานกลาง", cls: "diff-2" };
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getChaptersConfig() {
    const base = (window.APP_CONFIG && window.APP_CONFIG.CHAPTERS) || [];
    const extra = (window.APP_CONFIG && window.APP_CONFIG.QBANK_EXTRA_CHAPTERS) || [];
    return base.concat(extra);
  }

  function getGroupsConfig() {
    return (window.APP_CONFIG && window.APP_CONFIG.GROUPS) || [];
  }

  function getChapterInfo(chNo) {
    const list = getChaptersConfig();
    for (let i = 0; i < list.length; i++) {
      if (Number(list[i].no) === Number(chNo)) return list[i];
    }
    return { no: chNo, groupNo: 1, name: "บทที่ " + chNo };
  }

  function loadIndex() {
    if (qState.indexData) return Promise.resolve(qState.indexData);
    if (qState.indexPromise) return qState.indexPromise;
    const v = (window.APP_CONFIG && window.APP_CONFIG.ASSET_VERSION) || "3.121.0";
    qState.indexPromise = fetch("data/qbank/index.json?v=" + encodeURIComponent(v))
      .then(function (res) {
        if (!res.ok) throw new Error("โหลดข้อมูลคลังข้อสอบไม่สำเร็จ (HTTP " + res.status + ")");
        return res.json();
      })
      .then(function (data) {
        qState.indexData = data;
        updateHubSummaryPill();
        return data;
      })
      .catch(function (err) {
        qState.indexPromise = null;
        throw err;
      });
    return qState.indexPromise;
  }

  function loadChapterData(chNo) {
    const key = String(chNo);
    if (qState.chapterCache[key]) return Promise.resolve(qState.chapterCache[key]);
    const pad = String(chNo).padStart(2, "0");
    const v = (window.APP_CONFIG && window.APP_CONFIG.ASSET_VERSION) || "3.121.0";
    return fetch("data/qbank/ch" + pad + ".json?v=" + encodeURIComponent(v))
      .then(function (res) {
        if (!res.ok) throw new Error("โหลดโจทย์บทที่ " + chNo + " ไม่สำเร็จ");
        return res.json();
      })
      .then(function (data) {
        qState.chapterCache[key] = data;
        return data;
      });
  }

  function ensurePdfJs() {
    const lib = window.pdfjsLib;
    if (!lib) {
      throw new Error("ไม่พบตัวแสดงผล PDF.js กรุณารีเฟรชหน้าเว็บอีกครั้ง");
    }
    if (!lib.GlobalWorkerOptions.workerSrc) {
      lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_SRC;
    }
    return lib;
  }

  function base64ToUint8Array(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function loadPdfDocument(bookId) {
    if (qState.pdfCache[bookId]) return qState.pdfCache[bookId];
    const p = Promise.resolve()
      .then(function () {
        const bridge = window.__PHYSICS_APP_BRIDGE__;
        const token = bridge && bridge.state && bridge.state.sessionToken;
        if (!token) {
          throw new Error("กรุณาเข้าสู่ระบบด้วย Google ก่อนเปิดดูคลังข้อสอบ");
        }
        if (!bridge || typeof bridge.callApi !== "function") {
          throw new Error("ระบบเชื่อมต่อหลังบ้านยังไม่พร้อม กรุณารีเฟรชหน้าเว็บ");
        }
        return bridge.callApi("getQBankPdf", {
          sessionToken: token,
          bookId: String(bookId),
        });
      })
      .then(function (res) {
        if (!res || !res.ok || (!res.pdfUrl && !res.base64)) {
          const msg = (res && res.error) || "โหลดไฟล์คลังข้อสอบไม่สำเร็จ";
          if (msg.indexOf("getQBankPdf") !== -1) {
            throw new Error("กรุณาอัปเดตและ Deploy หลังบ้านก่อนใช้งานคลังข้อสอบ");
          }
          if (msg.indexOf("ไม่พบชุดคลังข้อสอบที่ระบุ") !== -1) {
            throw new Error("ไม่พบไฟล์คลังข้อสอบในระบบจัดเก็บ (" + bookId + ")");
          }
          throw new Error(msg);
        }
        const lib = ensurePdfJs();
        if (res.pdfUrl) {
          const task = lib.getDocument({
            url: res.pdfUrl,
            cMapUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/",
            cMapPacked: true,
          });
          return task.promise;
        }
        const bytes = base64ToUint8Array(res.base64);
        const task = lib.getDocument({
          data: bytes,
          cMapUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/",
          cMapPacked: true,
        });
        return task.promise;
      })
      .catch(function (err) {
        delete qState.pdfCache[bookId];
        throw err;
      });
    qState.pdfCache[bookId] = p;
    return p;
  }

  function getCachedRenderedPage(bookId, pageIdx, renderScale) {
    const scaleKey = renderScale.toFixed(2);
    const cacheKey = bookId + ":" + pageIdx + ":" + scaleKey;
    if (qState.pageCanvasCache.has(cacheKey)) {
      return qState.pageCanvasCache.get(cacheKey);
    }
    // จำกัดแคชไว้ไม่เกิน 28 หน้าเพื่อประหยัด RAM บน iPad/iPhone Safari
    if (qState.pageCanvasCache.size >= 28) {
      const oldestKey = qState.pageCanvasCache.keys().next().value;
      qState.pageCanvasCache.delete(oldestKey);
    }
    const promise = loadPdfDocument(bookId)
      .then(function (pdfDoc) {
        return pdfDoc.getPage(pageIdx + 1); // PDF.js uses 1-based page numbers
      })
      .then(function (page) {
        const viewport = page.getViewport({ scale: renderScale });
        const off = document.createElement("canvas");
        off.width = Math.floor(viewport.width);
        off.height = Math.floor(viewport.height);
        const ctx = off.getContext("2d", { alpha: false });
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, off.width, off.height);
        return page
          .render({ canvasContext: ctx, viewport: viewport })
          .promise.then(function () {
            return off;
          });
      })
      .catch(function (err) {
        qState.pageCanvasCache.delete(cacheKey);
        throw err;
      });
    qState.pageCanvasCache.set(cacheKey, promise);
    return promise;
  }

  function renderRegionsIntoContainer(containerEl, bookId, regions, token, maskRect) {
    if (!containerEl || !regions || !regions.length) return;
    if (containerEl.getAttribute("data-rendered") === "1") return;
    containerEl.setAttribute("data-rendered", "loading");

    const dpr = Math.min(2.25, Math.max(1.4, window.devicePixelRatio || 1.5));
    const containerW = containerEl.clientWidth || 720;
    // A4 width ~595pt, cropped width ~85% = ~506pt -> calculate sharp scale
    const desiredScale = Math.min(2.4, Math.max(1.5, (containerW * dpr) / 506));

    const promises = regions.map(function (reg) {
      return getCachedRenderedPage(bookId, reg[0], desiredScale).then(function (fullCanvas) {
        return { reg: reg, fullCanvas: fullCanvas };
      });
    });

    Promise.all(promises)
      .then(function (parts) {
        if (token !== qState.renderToken) return;
        containerEl.innerHTML = "";
        parts.forEach(function (part) {
          const full = part.fullCanvas;
          const y0 = Math.max(0, Math.min(1, part.reg[1]));
          const y1 = Math.max(y0 + 0.01, Math.min(1, part.reg[2]));

          const has2D = part.reg.length >= 5;
          const x0 = has2D ? Math.max(0, Math.min(1, part.reg[3])) : CROP_X_START;
          const x1 = has2D ? Math.max(x0 + 0.02, Math.min(1, part.reg[4])) : CROP_X_END;

          const sx = Math.floor(full.width * x0);
          const sw = Math.max(10, Math.floor(full.width * (x1 - x0)));
          const sy = Math.floor(full.height * y0);
          const sh = Math.max(10, Math.floor(full.height * (y1 - y0)));

          // คงความกว้างมาตรฐานของหน้ากระดาษไว้เสมอ เพื่อให้ฟอนต์ของส่วนที่ครอปซ้าย/ขวา (side-by-side)
          // มีขนาดตัวอักษรเท่ากับบรรทัดบน-ล่างแบบ 1:1 ไม่ขยายใหญ่ผิดสัดส่วน
          const defaultW = Math.max(10, Math.floor(full.width * (CROP_X_END - CROP_X_START)));
          const canvasW = Math.max(sw, defaultW);

          const out = document.createElement("canvas");
          out.className = "qbank-region-canvas";
          out.width = canvasW;
          out.height = sh;
          const octx = out.getContext("2d", { alpha: false });
          octx.fillStyle = "#ffffff";
          octx.fillRect(0, 0, canvasW, sh);
          octx.drawImage(full, sx, sy, sw, sh, 0, 0, sw, sh);
          if (
            maskRect &&
            Array.isArray(maskRect) &&
            maskRect.length >= 5 &&
            Number(maskRect[0]) === Number(part.reg[0])
          ) {
            const rx0 = Math.floor(full.width * maskRect[1]) - sx;
            const ry0 = Math.floor(full.height * maskRect[2]) - sy;
            const rx1 = Math.ceil(full.width * maskRect[3]) - sx;
            const ry1 = Math.ceil(full.height * maskRect[4]) - sy;
            const cx0 = Math.max(0, Math.min(sw, rx0));
            const cy0 = Math.max(0, Math.min(sh, ry0));
            const cx1 = Math.max(cx0, Math.min(sw, rx1));
            const cy1 = Math.max(cy0, Math.min(sh, ry1));
            if (cx1 > cx0 && cy1 > cy0) {
              octx.fillStyle = "#ffffff";
              octx.fillRect(cx0, cy0, cx1 - cx0, cy1 - cy0);
            }
          }
          containerEl.appendChild(out);
        });
        containerEl.setAttribute("data-rendered", "1");
        containerEl.classList.remove("qbank-canvas-loading");
      })
      .catch(function (err) {
        if (token !== qState.renderToken) return;
        containerEl.setAttribute("data-rendered", "err");
        containerEl.classList.remove("qbank-canvas-loading");
        containerEl.innerHTML =
          '<div class="qbank-render-error">ไม่สามารถแสดงภาพโจทย์/เฉลยได้ชั่วคราว (' +
          escapeHtml(err && err.message ? err.message : "โปรดลองใหม่") +
          ') <button type="button" class="btn btn-secondary btn-sm qbank-retry-btn" style="margin-left:8px;">ลองโหลดใหม่</button></div>';
        const retryBtn = containerEl.querySelector(".qbank-retry-btn");
        if (retryBtn) {
          retryBtn.addEventListener("click", function () {
            containerEl.removeAttribute("data-rendered");
            containerEl.classList.add("qbank-canvas-loading");
            containerEl.innerHTML = '<div class="qbank-skeleton">กำลังโหลด...</div>';
            renderRegionsIntoContainer(containerEl, bookId, regions, token, maskRect);
          });
        }
      });
  }

  function updateHubSummaryPill() {
    const el = document.getElementById("pillar-meta-QBANK");
    if (!el) return;
    if (qState.indexData) {
      el.textContent =
        "20 บท สสวท. + 2 บทเสริม • " +
        Number(qState.indexData.totalQuestions || 0).toLocaleString("th-TH") +
        " ข้อ";
    } else {
      el.textContent = "20 บท สสวท. + 2 บทเสริม";
    }
  }

  function getSummaryText() {
    if (qState.indexData) {
      return (
        "20 บท สสวท. + 2 บทเสริม • " +
        Number(qState.indexData.totalQuestions || 0).toLocaleString("th-TH") +
        " ข้อ"
      );
    }
    loadIndex().catch(function () {});
    return "กำลังโหลดคลังข้อสอบ...";
  }

  function renderChapterCatalog(gridEl, groupFilter, searchStr) {
    if (!gridEl) return;
    if (!qState.indexData) {
      gridEl.innerHTML =
        '<div class="exam-set-card" style="grid-column:1/-1;text-align:center;padding:28px;">กำลังโหลดรายการบทเรียนคลังข้อสอบ...</div>';
      loadIndex()
        .then(function () {
          renderChapterCatalog(gridEl, groupFilter, searchStr);
        })
        .catch(function (err) {
          gridEl.innerHTML =
            '<div class="exam-set-card" style="grid-column:1/-1;text-align:center;padding:28px;color:var(--danger);">' +
            escapeHtml(err && err.message ? err.message : "โหลดคลังข้อสอบไม่สำเร็จ") +
            "</div>";
        });
      return;
    }

    const groups = getGroupsConfig();
    const chapters = getChaptersConfig();
    const countMap = {};
    (qState.indexData.chapters || []).forEach(function (c) {
      countMap[Number(c.no)] = c;
    });

    const q = String(searchStr || "").trim().toLowerCase();
    const gFilter = String(groupFilter || "ALL");

    let html = "";
    let totalShown = 0;

    groups.forEach(function (grp) {
      if (gFilter !== "ALL" && String(grp.groupNo) !== gFilter) return;
      const chInGrp = chapters.filter(function (ch) {
        if (Number(ch.groupNo) !== Number(grp.groupNo)) return false;
        if (!q) return true;
        const badge = getChapterBadge(ch);
        const label = (badge + " บทที่ " + ch.no + " " + ch.name + (ch.isExtra ? " เสริม absolute" : "")).toLowerCase();
        return label.indexOf(q) !== -1;
      });
      if (!chInGrp.length) return;

      const grpTotal = chInGrp.reduce(function (acc, ch) {
        return acc + ((countMap[ch.no] && countMap[ch.no].count) || 0);
      }, 0);

      html +=
        '<div class="topic-group-section" style="grid-column:1/-1;">' +
        '<div class="topic-group-header">' +
        '<h3 class="topic-group-title">กลุ่มสาระที่ ' +
        grp.groupNo +
        ": " +
        escapeHtml(grp.name) +
        "</h3>" +
        '<span class="topic-group-count">' +
        chInGrp.length +
        " บท</span>" +
        "</div>" +
        '<div class="qbank-chapter-grid">';

      chInGrp.forEach(function (ch) {
        totalShown += 1;
        const meta = countMap[ch.no] || { count: 0, solCount: 0 };
        const isExtra = Boolean(ch.isExtra);
        const badgeText = getChapterBadge(ch);
        html +=
          '<button type="button" class="qbank-chapter-card' +
          (isExtra ? " is-extra" : "") +
          '" data-qbank-ch="' +
          ch.no +
          '">' +
          '<div class="qbank-ch-top">' +
          '<span class="qbank-ch-badge' +
          (isExtra ? " is-extra" : "") +
          '">' +
          escapeHtml(badgeText) +
          "</span>" +
          '<span class="qbank-ch-count">' +
          Number(meta.count).toLocaleString("th-TH") +
          " ข้อ</span>" +
          "</div>" +
          '<div class="qbank-ch-name">' +
          escapeHtml(ch.name) +
          "</div>" +
          '<div class="qbank-ch-foot">' +
          '<span class="qbank-ch-sol-pill">มีเฉลย ' +
          Number(meta.solCount || 0).toLocaleString("th-TH") +
          " ข้อ</span>" +
          (!isExtra && Number(meta.extraCount || 0) > 0
            ? '<span class="qbank-ch-extra-pill" title="มีโจทย์เสริม (ไม่อยู่ในหลักสูตรปัจจุบัน) ' +
              Number(meta.extraCount).toLocaleString("th-TH") +
              ' ข้อ">เสริม ' +
              Number(meta.extraCount).toLocaleString("th-TH") +
              " ข้อ</span>"
            : "") +
          '<span class="qbank-ch-order-pill">📶 ง่าย→ยาก</span>' +
          '<span class="qbank-ch-cta">เปิดดูโจทย์ →</span>' +
          "</div>" +
          "</button>";
      });

      html += "</div></div>";
    });

    if (totalShown === 0) {
      gridEl.innerHTML =
        '<div class="exam-set-card" style="grid-column:1/-1;text-align:center;padding:28px;color:var(--ink-secondary);">ไม่พบบทเรียนที่ตรงกับคำค้นหา "' +
        escapeHtml(searchStr) +
        '"</div>';
      return;
    }

    gridEl.innerHTML = html;
    gridEl.querySelectorAll("[data-qbank-ch]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const chNo = Number(btn.getAttribute("data-qbank-ch"));
        if (chNo) openChapter(chNo);
      });
    });
  }

  function populateChapterSwitcher(activeChNo) {
    const sel = document.getElementById("qbank-chapter-select");
    if (!sel) return;
    const chapters = getChaptersConfig();
    const countMap = {};
    if (qState.indexData && qState.indexData.chapters) {
      qState.indexData.chapters.forEach(function (c) {
        countMap[Number(c.no)] = c.count;
      });
    }
    sel.innerHTML = chapters
      .map(function (ch) {
        const cnt = countMap[ch.no] ? " (" + countMap[ch.no] + " ข้อ)" : "";
        const selected = Number(ch.no) === Number(activeChNo) ? " selected" : "";
        return (
          '<option value="' +
          ch.no +
          '"' +
          selected +
          ">" +
          escapeHtml(getChapterBadge(ch)) +
          ": " +
          escapeHtml(ch.name) +
          cnt +
          "</option>"
        );
      })
      .join("");
  }

  function syncDiffFilterButtons() {
    const wrap = document.getElementById("qbank-diff-filter");
    if (!wrap) return;
    wrap.querySelectorAll("[data-qbank-diff]").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-qbank-diff") === qState.difficultyFilter);
    });
  }

  function syncScopeFilterButtons() {
    const wrap = document.getElementById("qbank-scope-filter");
    if (!wrap) return;
    const all = qState.allItems || [];
    let coreTotal = 0;
    let extraTotal = 0;
    for (let i = 0; i < all.length; i++) {
      if (all[i] && all[i].ex) extraTotal++;
      else coreTotal++;
    }
    if (extraTotal === 0) {
      wrap.classList.add("hidden");
      qState.scopeFilter = "ALL";
      return;
    }
    wrap.classList.remove("hidden");
    wrap.querySelectorAll("[data-qbank-scope]").forEach(function (btn) {
      const mode = btn.getAttribute("data-qbank-scope") || "ALL";
      if (mode === "ALL") btn.textContent = "ทั้งหมด (" + all.length + ")";
      else if (mode === "CORE") btn.textContent = "ตามหลักสูตร (" + coreTotal + ")";
      else if (mode === "EXTRA") btn.textContent = "โจทย์เสริม (ไม่อยู่ในหลักสูตรปัจจุบัน) (" + extraTotal + ")";
      btn.classList.toggle("active", mode === qState.scopeFilter);
    });
  }

  function openChapter(chNo, opts) {
    const options = opts && typeof opts === "object" ? opts : {};
    qState.currentChapter = Number(chNo);
    qState.searchQuery = "";
    qState.scopeFilter = "ALL";
    qState.difficultyFilter = "ALL";
    qState.onlyWithSolution = false;
    qState.currentIndex = 0;
    qState.visitedIds = {};
    qState.openSolutions = {};

    const searchInp = document.getElementById("qbank-search-input");
    if (searchInp) searchInp.value = "";
    syncDiffFilterButtons();
    const scopeWrap = document.getElementById("qbank-scope-filter");
    if (scopeWrap) scopeWrap.classList.add("hidden");
    const solOnlyChk = document.getElementById("qbank-only-sol");
    if (solOnlyChk) solOnlyChk.checked = false;
    const jumpInp = document.getElementById("qbank-jump-input");
    if (jumpInp) jumpInp.value = "";

    const chInfo = getChapterInfo(chNo);
    const titleEl = document.getElementById("qbank-view-title");
    const subEl = document.getElementById("qbank-view-subtitle");
    if (titleEl) titleEl.textContent = getChapterBadge(chInfo) + " • " + chInfo.name;
    if (subEl) subEl.textContent = "เรียงจากง่ายไปยาก • กำลังโหลดรายการโจทย์และเฉลย...";

    const bridge = window.__PHYSICS_APP_BRIDGE__;
    if (bridge && typeof bridge.showView === "function") {
      bridge.showView("view-qbank");
    } else {
      ["view-auth", "view-profile", "view-portal", "view-qbank", "view-exam", "view-review", "view-admin"].forEach(function (vid) {
        const el = document.getElementById(vid);
        if (el) el.classList.toggle("hidden", vid !== "view-qbank");
      });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });

    const listEl = document.getElementById("qbank-questions-list");
    if (listEl) {
      listEl.innerHTML =
        '<div class="card" style="text-align:center;padding:36px;">กำลังโหลดโจทย์' +
        escapeHtml(getChapterBadge(chInfo)) +
        "...</div>";
    }

    Promise.all([loadIndex(), loadChapterData(chNo)])
      .then(function (res) {
        const chData = res[1];
        populateChapterSwitcher(chNo);
        qState.allItems = (chData && chData.items) || [];

        if (options.questionId) {
          const targetId = String(options.questionId).trim();
          let foundIdx = -1;
          for (let i = 0; i < qState.allItems.length; i++) {
            if (String(qState.allItems[i].id || "").trim() === targetId) {
              foundIdx = i;
              break;
            }
          }
          if (foundIdx !== -1) {
            qState.currentIndex = foundIdx;
            const foundItem = qState.allItems[foundIdx];
            if (options.autoOpenSolution && foundItem.s && foundItem.s.length > 0) {
              qState.openSolutions[foundItem.id] = true;
              if (bridge && typeof bridge.showToast === "function") {
                bridge.showToast(
                  "💬 เปิดโจทย์จาก LINE พร้อมกางเฉลยให้แล้ว (" + foundItem.id + ")",
                  "success",
                  5000
                );
              }
            } else if (bridge && typeof bridge.showToast === "function") {
              bridge.showToast(
                "💬 เปิดโจทย์คลังข้อสอบรหัส " + foundItem.id + " เรียบร้อย",
                "info",
                4500
              );
            }
          } else if (bridge && typeof bridge.showToast === "function") {
            bridge.showToast(
              "ไม่พบรหัสโจทย์ " + targetId + " ในบทนี้ (แสดงข้อแรกแทน)",
              "warning",
              5500
            );
          }
        }

        applyFiltersAndRender();
      })
      .catch(function (err) {
        if (listEl) {
          listEl.innerHTML =
            '<div class="card" style="text-align:center;padding:32px;color:var(--danger);">' +
            escapeHtml(err && err.message ? err.message : "โหลดข้อสอบไม่สำเร็จ") +
            "</div>";
        }
      });
  }

  function shortSourceLabel(src) {
    const s = String(src || "").trim();
    if (!s) return "";
    // ย่อป้ายที่มาให้พอดีช่องปุ่ม เช่น "PAT2 มี.ค. 52" -> "PAT2 52", "Ent'31" -> "Ent'31"
    const mPat = s.match(/^(PAT\s*\d).*?(\d{2})$/i);
    if (mPat) return mPat[1].replace(/\s+/g, "") + " " + mPat[2];
    const mYear = s.match(/(?:A-Level|สามัญ|9\s*วิชา|วิชาสามัญ).*?(\d{2,4})/i);
    if (mYear) return "ปี " + mYear[1].slice(-2);
    return s.length > 9 ? s.slice(0, 8) + "…" : s;
  }

  function applyFiltersAndRender() {
    syncScopeFilterButtons();
    const q = String(qState.searchQuery || "").trim().toLowerCase();
    const onlySol = Boolean(qState.onlyWithSolution);
    const diffFilter = String(qState.difficultyFilter || "ALL");
    const scopeFilter = String(qState.scopeFilter || "ALL");

    let coreTotal = 0;
    let extraTotal = 0;
    qState.allItems.forEach(function (x) {
      if (x && x.ex) extraTotal++;
      else coreTotal++;
    });

    qState.filteredItems = qState.allItems.filter(function (item, idx) {
      if (onlySol && (!item.s || !item.s.length)) return false;
      if (scopeFilter === "CORE" && item.ex) return false;
      if (scopeFilter === "EXTRA" && !item.ex) return false;
      if (diffFilter !== "ALL" && String(item.d || 2) !== diffFilter) return false;
      if (!q) return true;
      const dMeta = getDifficultyMeta(item.d);
      const hay = (
        "ข้อ " +
        (idx + 1) +
        " " +
        (item.id || "") +
        " " +
        (item.src || "") +
        " " +
        dMeta.short +
        " " +
        (item.ex ? "โจทย์เสริม นอกหลักสูตร " + (item.exTopic || "") + " " : "") +
        (item.p || "")
      ).toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    if (qState.currentIndex >= qState.filteredItems.length) {
      qState.currentIndex = Math.max(0, qState.filteredItems.length - 1);
    }
    if (qState.currentIndex < 0) qState.currentIndex = 0;

    const solCount = qState.allItems.filter(function (x) {
      return x.s && x.s.length > 0;
    }).length;
    const subEl = document.getElementById("qbank-view-subtitle");
    if (subEl) {
      const showingText =
        qState.filteredItems.length !== qState.allItems.length
          ? " • แสดงตามตัวกรอง " + qState.filteredItems.length + " ข้อ"
          : "";
      if (extraTotal > 0) {
        subEl.textContent =
          "เรียงจากง่ายไปยาก • ตามหลักสูตร " +
          coreTotal +
          " ข้อ • โจทย์เสริม (ไม่อยู่ในหลักสูตรปัจจุบัน) " +
          extraTotal +
          " ข้อ (มีเฉลย " +
          solCount +
          " ข้อ)" +
          showingText +
          " • เลือกเลขข้อจากแถบด้านขวาแล้วกด “ดูเฉลยข้อนี้” ได้ทันที";
      } else {
        subEl.textContent =
          "เรียงจากง่ายไปยาก • ทั้งหมด " +
          qState.allItems.length +
          " ข้อ (มีเฉลย " +
          solCount +
          " ข้อ)" +
          showingText +
          " • เลือกเลขข้อจากแถบด้านขวาแล้วกด “ดูเฉลยข้อนี้” ได้ทันที";
      }
    }

    renderCurrentQuestion();
  }

  function renderPalette() {
    const items = qState.filteredItems || [];
    const total = items.length;
    let solOpenedCnt = 0;
    let seenOnlyCnt = 0;
    items.forEach(function (it) {
      if (qState.openSolutions[it.id]) {
        solOpenedCnt++;
      } else if (qState.visitedIds[it.id]) {
        seenOnlyCnt++;
      }
    });
    const unseenCnt = Math.max(0, total - solOpenedCnt - seenOnlyCnt);

    const elSol = document.getElementById("qbank-stat-sol");
    const elSeen = document.getElementById("qbank-stat-seen");
    const elUnseen = document.getElementById("qbank-stat-unseen");
    if (elSol) elSol.textContent = String(solOpenedCnt);
    if (elSeen) elSeen.textContent = String(seenOnlyCnt);
    if (elUnseen) elUnseen.textContent = String(unseenCnt);

    const capEl = document.getElementById("qbank-palette-caption");
    if (capEl) capEl.textContent = "เลือกข้อในบทนี้ • เรียงจากง่ายไปยาก (ทั้งหมด " + total + " ข้อ)";

    const mobPos = document.getElementById("qbank-mob-pos-text");
    if (mobPos) mobPos.textContent = total > 0 ? (qState.currentIndex + 1) + "/" + total : "0/0";

    const buildGridHtml = function () {
      if (total === 0) {
        return '<div style="grid-column:1/-1;text-align:center;color:var(--ink-muted);font-size:13px;padding:12px;">ไม่มีข้อสอบ</div>';
      }
      let coreCnt = 0;
      let extraCnt = 0;
      for (let i = 0; i < total; i++) {
        if (items[i] && items[i].ex) extraCnt++;
        else coreCnt++;
      }
      const showHeaders = extraCnt > 0;
      let emittedCoreHeader = false;
      let emittedExtraHeader = false;
      let html = "";
      for (let i = 0; i < total; i++) {
        const it = items[i];
        const isExtraIt = Boolean(it.ex);
        if (showHeaders && !isExtraIt && !emittedCoreHeader) {
          html +=
            '<div class="qbank-pal-sec-head is-core"><span>📘 โจทย์ตามหลักสูตร สสวท. 2560</span><span class="qbank-pal-sec-cnt">' +
            coreCnt +
            " ข้อ</span></div>";
          emittedCoreHeader = true;
        }
        if (showHeaders && isExtraIt && !emittedExtraHeader) {
          html +=
            '<div class="qbank-pal-sec-head is-extra"><span>📙 โจทย์เสริม (ไม่อยู่ในหลักสูตรปัจจุบัน)</span><span class="qbank-pal-sec-cnt">' +
            extraCnt +
            " ข้อ</span></div>";
          emittedExtraHeader = true;
        }
        const isCur = i === qState.currentIndex;
        const isSol = Boolean(qState.openSolutions[it.id]);
        const isSeen = !isSol && Boolean(qState.visitedIds[it.id]);
        const sub = shortSourceLabel(it.src);
        const dMeta = getDifficultyMeta(it.d);
        const cls =
          "qbank-pal-btn" +
          (isExtraIt ? " is-extra-item" : "") +
          (isSol ? " is-sol" : isSeen ? " is-seen" : "") +
          (isCur ? " is-current" : "");
        const titleTxt =
          "ข้อที่ " +
          (i + 1) +
          " • " +
          dMeta.label +
          (isExtraIt
            ? " • โจทย์เสริม (ไม่อยู่ในหลักสูตรปัจจุบัน)" + (it.exTopic ? ": " + it.exTopic : "")
            : "") +
          (it.src ? " • " + it.src : "");
        html +=
          '<button type="button" class="' +
          cls +
          '" data-qbank-idx="' +
          i +
          '" title="' +
          escapeHtml(titleTxt) +
          '">' +
          '<span class="qbank-pal-no">' +
          (i + 1) +
          "</span>" +
          (sub ? '<span class="qbank-pal-sub">' + escapeHtml(sub) + "</span>" : "") +
          "</button>";
      }
      return html;
    };

    const gridHtml = buildGridHtml();
    ["qbank-palette-grid", "qbank-mob-palette-grid"].forEach(function (gridId) {
      const g = document.getElementById(gridId);
      if (!g) return;
      g.innerHTML = gridHtml;
      g.querySelectorAll("[data-qbank-idx]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const idx = Number(btn.getAttribute("data-qbank-idx"));
          if (!isNaN(idx) && idx >= 0 && idx < qState.filteredItems.length) {
            qState.currentIndex = idx;
            const mobModal = document.getElementById("modal-qbank-palette");
            if (mobModal) mobModal.classList.add("hidden");
            renderCurrentQuestion();
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        });
      });
      // เลื่อนให้ปุ่มข้อปัจจุบันอยู่ในมุมมองของแถบเลือกข้อ
      const curBtn = g.querySelector(".qbank-pal-btn.is-current");
      if (curBtn && typeof curBtn.scrollIntoView === "function") {
        try {
          curBtn.scrollIntoView({ block: "nearest", inline: "nearest" });
        } catch (_) {}
      }
    });
  }

  function preloadNextQuestionPdf(nextIdx) {
    const items = qState.filteredItems || [];
    if (nextIdx < 0 || nextIdx >= items.length) return;
    const nextItem = items[nextIdx];
    if (!nextItem || !nextItem.b || !nextItem.q || !nextItem.q.length) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const desiredScale = Math.min(2.4, Math.max(1.6, 1.8 * dpr));
    getCachedRenderedPage(nextItem.b, nextItem.q[0][0], desiredScale).catch(function () {});
  }

  function renderCurrentQuestion() {
    qState.renderToken += 1;
    const token = qState.renderToken;
    const listEl = document.getElementById("qbank-questions-list");
    const navFooter = document.getElementById("qbank-nav-footer");
    if (!listEl) return;

    const total = qState.filteredItems.length;
    if (total === 0) {
      listEl.innerHTML =
        '<div class="card" style="text-align:center;padding:32px;color:var(--ink-secondary);">ไม่พบโจทย์ที่ตรงกับเงื่อนไขการค้นหา</div>';
      if (navFooter) navFooter.classList.add("hidden");
      renderPalette();
      return;
    }

    const idx = Math.max(0, Math.min(qState.currentIndex, total - 1));
    qState.currentIndex = idx;
    const item = qState.filteredItems[idx];
    qState.visitedIds[item.id] = true;

    const displayNo = idx + 1;
    const hasSol = Boolean(item.s && item.s.length > 0);
    const isOpen = Boolean(qState.openSolutions[item.id]);
    const chInfo = getChapterInfo(qState.currentChapter);
    const dMeta = getDifficultyMeta(item.d);
    const diffBadge =
      '<span class="qbank-diff-pill ' +
      dMeta.cls +
      '">' +
      escapeHtml(dMeta.label) +
      "</span>";
    const isExtraItem = Boolean(item.ex);
    const extraBadge = isExtraItem
      ? '<span class="qbank-extra-pill" title="หัวข้อเสริมนอกหลักสูตร สสวท. 2560">📙 โจทย์เสริม (ไม่อยู่ในหลักสูตรปัจจุบัน)</span>'
      : "";
    const extraBannerHtml = isExtraItem
      ? '<div class="qbank-extra-banner" role="note">📙 <strong>โจทย์เสริม (ไม่อยู่ในหลักสูตรปัจจุบัน)</strong>' +
        (item.exTopic ? " • หัวข้อ: " + escapeHtml(item.exTopic) : "") +
        "</div>"
      : "";
    const srcBadge = item.src
      ? '<span class="qbank-src-pill">' + escapeHtml(item.src) + "</span>"
      : "";
    const bookMeta =
      qState.indexData && qState.indexData.books && qState.indexData.books[item.b];
    const refHint =
      "รหัส " + escapeHtml(item.id) + (bookMeta ? " • " + escapeHtml(bookMeta.label) : "");
    const noSolText = "ข้อนี้ยังไม่มีเฉลยในเอกสารต้นฉบับ";

    listEl.innerHTML =
      '<article class="card qbank-question-card" data-qid="' +
      escapeHtml(item.id) +
      '">' +
      '<div class="qbank-card-header">' +
      '<div class="qbank-card-title-row">' +
      '<span class="qbank-num-pill">ข้อที่ ' +
      displayNo +
      " / " +
      total +
      "</span>" +
      diffBadge +
      extraBadge +
      srcBadge +
      '<span class="qbank-ref-code">' +
      refHint +
      "</span>" +
      "</div>" +
      '<div class="qbank-card-head-actions">' +
      '<button type="button" class="q-action-pill qbank-download-btn qdl-trigger-btn" id="btn-qbank-download-cur" data-download-trigger="1" title="ดาวน์โหลดโจทย์ข้อนี้เป็น PDF หรือรูปภาพ"><svg class="q-action-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg><span>โหลดข้อนี้</span></button>' +
      '<button type="button" class="q-action-pill qbank-ask-btn lineask-btn" id="btn-qbank-report-cur" title="สอบถามโจทย์ข้อนี้กับผู้สอนทาง LINE (Physics by K.C)"><svg class="q-action-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg><span>ถามผู้สอน</span></button>' +
      "</div>" +
      "</div>" +
      extraBannerHtml +
      '<div class="qbank-canvas-wrap qbank-canvas-loading" id="qbank-cur-q-canvas">' +
      '<div class="qbank-skeleton">กำลังดึงโจทย์อย่างปลอดภัย ข้อที่ ' +
      displayNo +
      "...</div>" +
      "</div>" +
      '<div class="qbank-card-actions">' +
      (hasSol
        ? '<button type="button" class="btn ' +
          (isOpen ? "btn-secondary" : "btn-primary") +
          ' qbank-toggle-sol-btn" id="btn-qbank-toggle-cur-sol" aria-expanded="' +
          (isOpen ? "true" : "false") +
          '">' +
          (isOpen ? "🙈 ซ่อนเฉลย" : "👁️ ดูเฉลยข้อนี้") +
          "</button>"
        : '<span class="qbank-no-sol-badge">' + noSolText + "</span>") +
      "</div>" +
      (hasSol
        ? '<div class="qbank-solution-box' +
          (isOpen ? "" : " hidden") +
          '" id="qbank-cur-sol-box">' +
          '<div class="qbank-solution-head">เฉลยละเอียด • ข้อที่ ' +
          displayNo +
          "</div>" +
          '<div class="qbank-canvas-wrap qbank-canvas-loading" id="qbank-cur-s-canvas">' +
          '<div class="qbank-skeleton">กำลังโหลดเฉลย...</div>' +
          "</div>" +
          "</div>"
        : "") +
      "</article>";

    // Render question canvas immediately
    const qWrap = document.getElementById("qbank-cur-q-canvas");
    if (qWrap) {
      renderRegionsIntoContainer(qWrap, item.b, item.q, token, item.nm || null);
    }

    // Bind solution toggle (รองรับแยกไฟล์เฉลย PDF ในอนาคตผ่าน item.sb)
    const solBookId = item.sb || item.b;
    const toggleBtn = document.getElementById("btn-qbank-toggle-cur-sol");
    const solBox = document.getElementById("qbank-cur-sol-box");
    const sWrap = document.getElementById("qbank-cur-s-canvas");
    if (toggleBtn && solBox && sWrap) {
      if (isOpen) {
        renderRegionsIntoContainer(sWrap, solBookId, item.s, token);
      }
      toggleBtn.addEventListener("click", function () {
        const nowOpen = solBox.classList.toggle("hidden") === false;
        if (nowOpen) {
          qState.openSolutions[item.id] = true;
          toggleBtn.textContent = "🙈 ซ่อนเฉลย";
          toggleBtn.classList.remove("btn-primary");
          toggleBtn.classList.add("btn-secondary");
          toggleBtn.setAttribute("aria-expanded", "true");
          renderRegionsIntoContainer(sWrap, solBookId, item.s, token);
        } else {
          delete qState.openSolutions[item.id];
          toggleBtn.textContent = "👁️ ดูเฉลยข้อนี้";
          toggleBtn.classList.remove("btn-secondary");
          toggleBtn.classList.add("btn-primary");
          toggleBtn.setAttribute("aria-expanded", "false");
        }
        renderPalette();
      });
    }

    // Bind single-question download button (Question-ONLY: never passes solutions)
    const dlCurBtn = document.getElementById("btn-qbank-download-cur");
    if (dlCurBtn) {
      dlCurBtn.addEventListener("click", function () {
        if (window.QuestionDownloader && typeof window.QuestionDownloader.openModal === "function") {
          const chBadge = getChapterBadge(chInfo);
          window.QuestionDownloader.openModal({
            mode: "QBANK",
            title: "คลังข้อสอบ • " + chBadge + " " + chInfo.name,
            filePrefix: "คลังข้อสอบ_" + chBadge,
            items: qState.filteredItems,
            currentIndex: idx,
            defaultScope: "SINGLE",
            getQBankPdfDoc: loadPdfDocument,
            qbankChapterLabel: chBadge + " " + chInfo.name,
          });
        }
      });
    }

    // Bind Ask Teacher (LINE OA) button
    const repBtn = document.getElementById("btn-qbank-report-cur");
    if (repBtn) {
      repBtn.addEventListener("click", function () {
        const chBadge = getChapterBadge(chInfo);
        const ctx = {
          questionId: item.id,
          questionOrder: displayNo,
          qNo: displayNo,
          chapterNo: qState.currentChapter,
          setId: "QBANK_CH" + String(qState.currentChapter).padStart(2, "0"),
          setTitle: "คลังข้อสอบ • " + chBadge + " " + chInfo.name,
          chapter: chBadge + " " + chInfo.name,
          attemptId: "",
          sourceView: "QBANK",
          downloadTriggerFn: function () {
            if (window.QuestionDownloader && typeof window.QuestionDownloader.openModal === "function") {
              window.QuestionDownloader.openModal({
                mode: "QBANK",
                title: "คลังข้อสอบ • " + chBadge + " " + chInfo.name,
                filePrefix: "คลังข้อสอบ_" + chBadge,
                items: qState.filteredItems,
                currentIndex: idx,
                defaultScope: "SINGLE",
                defaultFormat: "IMAGE",
                getQBankPdfDoc: loadPdfDocument,
                qbankChapterLabel: chBadge + " " + chInfo.name,
              });
            }
          },
        };
        if (window.LineAskModule && typeof window.LineAskModule.openAskModal === "function") {
          window.LineAskModule.openAskModal(ctx);
        } else if (typeof window.__openQuestionReportModal === "function") {
          window.__openQuestionReportModal(ctx);
        }
      });
    }

    // Update footer prev/next controls
    if (navFooter) {
      navFooter.classList.remove("hidden");
      const prevBtn = document.getElementById("btn-qbank-prev");
      const nextBtn = document.getElementById("btn-qbank-next");
      const cntEl = document.getElementById("qbank-nav-counter");
      if (prevBtn) prevBtn.disabled = idx <= 0;
      if (nextBtn) nextBtn.disabled = idx >= total - 1;
      if (cntEl) cntEl.textContent = "ข้อที่ " + displayNo + " / " + total;
    }

    renderPalette();
    if (window.QuestionDownloader && typeof window.QuestionDownloader.syncVisibility === "function") {
      window.QuestionDownloader.syncVisibility();
    }
    // แอบโหลดหน้าถัดไปล่วงหน้าให้กดข้อถัดไปขึ้นทันที
    setTimeout(function () {
      if (token === qState.renderToken) preloadNextQuestionPdf(idx + 1);
    }, 350);
  }

  function initEvents() {
    const backBtn = document.getElementById("btn-qbank-back-chapters");
    if (backBtn) {
      backBtn.addEventListener("click", function () {
        const bridge = window.__PHYSICS_APP_BRIDGE__;
        if (bridge && typeof bridge.showView === "function") {
          bridge.showView("view-portal");
          if (typeof bridge.openPortalPillar === "function") {
            bridge.openPortalPillar("QBANK");
          }
        } else {
          ["view-auth", "view-profile", "view-portal", "view-qbank", "view-exam", "view-review", "view-admin"].forEach(function (vid) {
            const el = document.getElementById(vid);
            if (el) el.classList.toggle("hidden", vid !== "view-portal");
          });
        }
      });
    }

    const chSel = document.getElementById("qbank-chapter-select");
    if (chSel) {
      chSel.addEventListener("change", function () {
        const nextCh = Number(chSel.value);
        if (nextCh && nextCh !== qState.currentChapter) {
          openChapter(nextCh);
        }
      });
    }

    const searchInp = document.getElementById("qbank-search-input");
    if (searchInp) {
      let timer = null;
      searchInp.addEventListener("input", function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          qState.searchQuery = searchInp.value || "";
          qState.currentIndex = 0;
          applyFiltersAndRender();
        }, 180);
      });
    }

    const onlySolChk = document.getElementById("qbank-only-sol");
    if (onlySolChk) {
      onlySolChk.addEventListener("change", function () {
        qState.onlyWithSolution = Boolean(onlySolChk.checked);
        qState.currentIndex = 0;
        applyFiltersAndRender();
      });
    }

    const scopeFilterWrap = document.getElementById("qbank-scope-filter");
    if (scopeFilterWrap) {
      scopeFilterWrap.querySelectorAll("[data-qbank-scope]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const nextScope = btn.getAttribute("data-qbank-scope") || "ALL";
          if (nextScope === qState.scopeFilter) return;
          qState.scopeFilter = nextScope;
          syncScopeFilterButtons();
          qState.currentIndex = 0;
          applyFiltersAndRender();
        });
      });
    }

    const diffFilterWrap = document.getElementById("qbank-diff-filter");
    if (diffFilterWrap) {
      diffFilterWrap.querySelectorAll("[data-qbank-diff]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const nextDiff = btn.getAttribute("data-qbank-diff") || "ALL";
          if (nextDiff === qState.difficultyFilter) return;
          qState.difficultyFilter = nextDiff;
          syncDiffFilterButtons();
          qState.currentIndex = 0;
          applyFiltersAndRender();
        });
      });
    }

    const jumpBtn = document.getElementById("btn-qbank-jump");
    const jumpInp = document.getElementById("qbank-jump-input");
    const doJump = function () {
      if (!jumpInp) return;
      const n = Number(jumpInp.value);
      if (!n || n < 1 || n > qState.filteredItems.length) return;
      qState.currentIndex = n - 1;
      renderCurrentQuestion();
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    if (jumpBtn) jumpBtn.addEventListener("click", doJump);
    if (jumpInp) {
      jumpInp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          doJump();
        }
      });
    }

    const prevBtn = document.getElementById("btn-qbank-prev");
    if (prevBtn) {
      prevBtn.addEventListener("click", function () {
        if (qState.currentIndex > 0) {
          qState.currentIndex -= 1;
          renderCurrentQuestion();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    }

    const nextBtn = document.getElementById("btn-qbank-next");
    if (nextBtn) {
      nextBtn.addEventListener("click", function () {
        if (qState.currentIndex < qState.filteredItems.length - 1) {
          qState.currentIndex += 1;
          renderCurrentQuestion();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    }

    const nextUnseenBtn = document.getElementById("btn-qbank-next-unseen");
    if (nextUnseenBtn) {
      nextUnseenBtn.addEventListener("click", function () {
        const items = qState.filteredItems || [];
        if (!items.length) return;
        for (let offset = 1; offset <= items.length; offset++) {
          const cand = (qState.currentIndex + offset) % items.length;
          if (!qState.visitedIds[items[cand].id]) {
            qState.currentIndex = cand;
            renderCurrentQuestion();
            window.scrollTo({ top: 0, behavior: "smooth" });
            return;
          }
        }
      });
    }

    const dlSetBtn = document.getElementById("btn-qbank-download-set");
    if (dlSetBtn) {
      dlSetBtn.addEventListener("click", function () {
        if (!window.QuestionDownloader || typeof window.QuestionDownloader.openModal !== "function") return;
        const chInfo = getChapterInfo(qState.currentChapter);
        const chBadge = getChapterBadge(chInfo);
        window.QuestionDownloader.openModal({
          mode: "QBANK",
          title: "คลังข้อสอบ • " + chBadge + " " + chInfo.name,
          filePrefix: "คลังข้อสอบ_" + chBadge,
          items: qState.filteredItems,
          currentIndex: qState.currentIndex,
          defaultScope: "RANGE",
          getQBankPdfDoc: loadPdfDocument,
          qbankChapterLabel: chBadge + " " + chInfo.name,
        });
      });
    }

    const mobOpenBtn = document.getElementById("btn-qbank-open-mob-palette");
    const mobCloseBtn = document.getElementById("btn-qbank-close-mob-palette");
    const mobModal = document.getElementById("modal-qbank-palette");
    if (mobOpenBtn && mobModal) {
      mobOpenBtn.addEventListener("click", function () {
        mobModal.classList.remove("hidden");
      });
    }
    if (mobCloseBtn && mobModal) {
      mobCloseBtn.addEventListener("click", function () {
        mobModal.classList.add("hidden");
      });
    }
    if (mobModal) {
      mobModal.addEventListener("click", function (ev) {
        if (ev.target === mobModal) mobModal.classList.add("hidden");
      });
    }

    // Preload lightweight index.json in background
    loadIndex().catch(function () {});
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initEvents);
  } else {
    initEvents();
  }

  window.QBankModule = {
    loadIndex: loadIndex,
    getSummaryText: getSummaryText,
    renderChapterCatalog: renderChapterCatalog,
    openChapter: openChapter,
  };
})();
