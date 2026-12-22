/**
 * คลังข้อสอบฟิสิกส์ สสวท. 20 บทเรียน (v3.21.0)
 * แสดงโจทย์แยกตามบทเรียน พร้อมปุ่มเปิด-ซ่อนเฉลยละเอียดรายข้อ (ไม่มีตัวเลือกกดตอบ ไม่มีคะแนน ไม่มีจับเวลา)
 * ใช้ PDF.js เรนเดอร์โจทย์และเฉลยแบบคมชัดระดับเวกเตอร์บน Safari (iPad/iPhone/Mac) และคอมพิวเตอร์
 */
(function () {
  "use strict";

  const PDFJS_WORKER_SRC =
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
  const PAGE_SIZE = 10;
  // ตัดขอบขาวซ้าย-ขวาของหน้า A4 ออกอย่างพอดีเพื่อให้ตัวอักษรใหญ่และอ่านง่ายเต็มจอบนมือถือ/iPad
  const CROP_X_START = 0.068;
  const CROP_X_END = 0.940;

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
    onlyWithSolution: false,
    currentPage: 1,
    openSolutions: {}, // item.id -> true
    observer: null,
    renderToken: 0,
  };

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getChaptersConfig() {
    return (window.APP_CONFIG && window.APP_CONFIG.CHAPTERS) || [];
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
    const v = (window.APP_CONFIG && window.APP_CONFIG.ASSET_VERSION) || "3.21.0";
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
    const v = (window.APP_CONFIG && window.APP_CONFIG.ASSET_VERSION) || "3.21.0";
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
        if (!res || !res.ok || !res.base64) {
          const msg = (res && res.error) || "โหลดไฟล์คลังข้อสอบจาก Google Drive ไม่สำเร็จ";
          if (msg.indexOf("getQBankPdf") !== -1) {
            throw new Error("กรุณาอัปเดตและ Deploy Apps Script เวอร์ชัน v3.17 ก่อนใช้งานคลังข้อสอบ");
          }
          throw new Error(msg);
        }
        const lib = ensurePdfJs();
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

  function renderRegionsIntoContainer(containerEl, bookId, regions, token) {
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

          const sx = Math.floor(full.width * CROP_X_START);
          const sw = Math.max(10, Math.floor(full.width * (CROP_X_END - CROP_X_START)));
          const sy = Math.floor(full.height * y0);
          const sh = Math.max(10, Math.floor(full.height * (y1 - y0)));

          const out = document.createElement("canvas");
          out.className = "qbank-region-canvas";
          out.width = sw;
          out.height = sh;
          const octx = out.getContext("2d", { alpha: false });
          octx.fillStyle = "#ffffff";
          octx.fillRect(0, 0, sw, sh);
          octx.drawImage(full, sx, sy, sw, sh, 0, 0, sw, sh);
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
            renderRegionsIntoContainer(containerEl, bookId, regions, token);
          });
        }
      });
  }

  function updateHubSummaryPill() {
    const el = document.getElementById("pillar-meta-QBANK");
    if (!el) return;
    if (qState.indexData) {
      el.textContent =
        "ครบ 20 บท สสวท. • " +
        Number(qState.indexData.totalQuestions || 0).toLocaleString("th-TH") +
        " ข้อ";
    } else {
      el.textContent = "ครบ 20 บท สสวท.";
    }
  }

  function getSummaryText() {
    if (qState.indexData) {
      return (
        "ครบ 20 บท สสวท. • " +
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
        const label = ("บทที่ " + ch.no + " " + ch.name).toLowerCase();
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
        " บท • " +
        grpTotal.toLocaleString("th-TH") +
        " ข้อ</span>" +
        "</div>" +
        '<div class="qbank-chapter-grid">';

      chInGrp.forEach(function (ch) {
        totalShown += 1;
        const meta = countMap[ch.no] || { count: 0, solCount: 0 };
        html +=
          '<button type="button" class="qbank-chapter-card" data-qbank-ch="' +
          ch.no +
          '">' +
          '<div class="qbank-ch-top">' +
          '<span class="qbank-ch-badge">บทที่ ' +
          ch.no +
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
          Number(meta.solCount).toLocaleString("th-TH") +
          " ข้อ</span>" +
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
          ">บทที่ " +
          ch.no +
          ": " +
          escapeHtml(ch.name) +
          cnt +
          "</option>"
        );
      })
      .join("");
  }

  function openChapter(chNo) {
    qState.currentChapter = Number(chNo);
    qState.searchQuery = "";
    qState.onlyWithSolution = false;
    qState.currentPage = 1;
    qState.openSolutions = {};

    const searchInp = document.getElementById("qbank-search-input");
    if (searchInp) searchInp.value = "";
    const solOnlyChk = document.getElementById("qbank-only-sol");
    if (solOnlyChk) solOnlyChk.checked = false;
    const jumpInp = document.getElementById("qbank-jump-input");
    if (jumpInp) jumpInp.value = "";

    const chInfo = getChapterInfo(chNo);
    const titleEl = document.getElementById("qbank-view-title");
    const subEl = document.getElementById("qbank-view-subtitle");
    if (titleEl) titleEl.textContent = "บทที่ " + chInfo.no + " • " + chInfo.name;
    if (subEl) subEl.textContent = "กำลังโหลดรายการโจทย์และเฉลย...";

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
        '<div class="card" style="text-align:center;padding:36px;">กำลังโหลดโจทย์บทที่ ' +
        chNo +
        "...</div>";
    }

    Promise.all([loadIndex(), loadChapterData(chNo)])
      .then(function (res) {
        const chData = res[1];
        populateChapterSwitcher(chNo);
        qState.allItems = (chData && chData.items) || [];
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

  function applyFiltersAndRender() {
    const q = String(qState.searchQuery || "").trim().toLowerCase();
    const onlySol = Boolean(qState.onlyWithSolution);

    qState.filteredItems = qState.allItems.filter(function (item, idx) {
      if (onlySol && (!item.s || !item.s.length)) return false;
      if (!q) return true;
      const hay = (
        "ข้อ " +
        (idx + 1) +
        " " +
        (item.id || "") +
        " " +
        (item.src || "") +
        " " +
        (item.p || "")
      ).toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    const totalPages = Math.max(1, Math.ceil(qState.filteredItems.length / PAGE_SIZE));
    if (qState.currentPage > totalPages) qState.currentPage = totalPages;
    if (qState.currentPage < 1) qState.currentPage = 1;

    const solCount = qState.allItems.filter(function (x) {
      return x.s && x.s.length > 0;
    }).length;
    const subEl = document.getElementById("qbank-view-subtitle");
    if (subEl) {
      const showingText =
        qState.filteredItems.length !== qState.allItems.length
          ? " • แสดงตามตัวกรอง " + qState.filteredItems.length + " ข้อ"
          : "";
      subEl.textContent =
        "ทั้งหมด " +
        qState.allItems.length +
        " ข้อ (มีเฉลย " +
        solCount +
        " ข้อ)" +
        showingText +
        " • กดปุ่ม “ดูเฉลย” เพื่อเปิดดูวิธีทำรายข้อได้ทันที";
    }

    renderCurrentPage();
  }

  function renderPaginationControls(containerId, totalPages) {
    const el = document.getElementById(containerId);
    if (!el) return;
    if (totalPages <= 1) {
      el.innerHTML = "";
      return;
    }
    const cur = qState.currentPage;
    const pages = [];
    const addPage = function (p) {
      if (pages.indexOf(p) === -1) pages.push(p);
    };
    addPage(1);
    for (let p = Math.max(2, cur - 2); p <= Math.min(totalPages - 1, cur + 2); p++) {
      addPage(p);
    }
    addPage(totalPages);
    pages.sort(function (a, b) {
      return a - b;
    });

    let html =
      '<button type="button" class="btn btn-secondary btn-sm qbank-pg-btn" data-pg="' +
      (cur - 1) +
      '"' +
      (cur <= 1 ? " disabled" : "") +
      ">← ก่อนหน้า</button><div class=\"qbank-pg-numbers\">";

    let prevP = 0;
    pages.forEach(function (p) {
      if (prevP && p - prevP > 1) {
        html += '<span class="qbank-pg-ellipsis">…</span>';
      }
      html +=
        '<button type="button" class="qbank-pg-num' +
        (p === cur ? " active" : "") +
        '" data-pg="' +
        p +
        '">' +
        p +
        "</button>";
      prevP = p;
    });

    html +=
      '</div><button type="button" class="btn btn-secondary btn-sm qbank-pg-btn" data-pg="' +
      (cur + 1) +
      '"' +
      (cur >= totalPages ? " disabled" : "") +
      ">ถัดไป →</button>";

    el.innerHTML = html;
    el.querySelectorAll("[data-pg]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const target = Number(btn.getAttribute("data-pg"));
        if (target >= 1 && target <= totalPages && target !== qState.currentPage) {
          qState.currentPage = target;
          renderCurrentPage();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    });
  }

  function renderCurrentPage() {
    qState.renderToken += 1;
    const token = qState.renderToken;
    if (qState.observer) {
      qState.observer.disconnect();
      qState.observer = null;
    }

    const listEl = document.getElementById("qbank-questions-list");
    if (!listEl) return;

    const total = qState.filteredItems.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    renderPaginationControls("qbank-pagination-top", totalPages);
    renderPaginationControls("qbank-pagination-bottom", totalPages);

    if (total === 0) {
      listEl.innerHTML =
        '<div class="card" style="text-align:center;padding:32px;color:var(--ink-secondary);">ไม่พบโจทย์ที่ตรงกับเงื่อนไขการค้นหา</div>';
      return;
    }

    const startIdx = (qState.currentPage - 1) * PAGE_SIZE;
    const pageItems = qState.filteredItems.slice(startIdx, startIdx + PAGE_SIZE);
    const chInfo = getChapterInfo(qState.currentChapter);

    let html = "";
    pageItems.forEach(function (item, i) {
      const displayNo = startIdx + i + 1;
      const hasSol = Boolean(item.s && item.s.length > 0);
      const isOpen = Boolean(qState.openSolutions[item.id]);
      const srcBadge = item.src
        ? '<span class="qbank-src-pill">' + escapeHtml(item.src) + "</span>"
        : "";
      const bookMeta =
        qState.indexData && qState.indexData.books && qState.indexData.books[item.b];
      const refHint =
        "รหัส " + escapeHtml(item.id) + (bookMeta ? " • " + escapeHtml(bookMeta.label) : "");

      html +=
        '<article class="card qbank-question-card" data-qid="' +
        escapeHtml(item.id) +
        '">' +
        '<div class="qbank-card-header">' +
        '<div class="qbank-card-title-row">' +
        '<span class="qbank-num-pill">ข้อที่ ' +
        displayNo +
        "</span>" +
        srcBadge +
        '<span class="qbank-ref-code">' +
        refHint +
        "</span>" +
        "</div>" +
        '<button type="button" class="btn-report-question qbank-report-btn" data-report-idx="' +
        i +
        '" title="แจ้งโจทย์ผิดหรือเฉลยคลาดเคลื่อน">🚩 แจ้งโจทย์ผิด</button>' +
        "</div>" +
        '<div class="qbank-canvas-wrap qbank-canvas-loading" data-q-canvas="' +
        i +
        '">' +
        '<div class="qbank-skeleton">กำลังดึงโจทย์อย่างปลอดภัย ข้อที่ ' +
        displayNo +
        "...</div>" +
        "</div>" +
        '<div class="qbank-card-actions">' +
        (hasSol
          ? '<button type="button" class="btn ' +
            (isOpen ? "btn-secondary" : "btn-primary") +
            ' qbank-toggle-sol-btn" data-sol-idx="' +
            i +
            '" aria-expanded="' +
            (isOpen ? "true" : "false") +
            '">' +
            (isOpen ? "🙈 ซ่อนเฉลย" : "👁️ ดูเฉลยข้อนี้") +
            "</button>"
          : '<span class="qbank-no-sol-badge">ข้อนี้ยังไม่มีเฉลยในเอกสารต้นฉบับ</span>') +
        "</div>" +
        (hasSol
          ? '<div class="qbank-solution-box' +
            (isOpen ? "" : " hidden") +
            '" data-sol-box="' +
            i +
            '">' +
            '<div class="qbank-solution-head">เฉลยละเอียด • ข้อที่ ' +
            displayNo +
            "</div>" +
            '<div class="qbank-canvas-wrap qbank-canvas-loading" data-s-canvas="' +
            i +
            '">' +
            '<div class="qbank-skeleton">กำลังโหลดเฉลย...</div>' +
            "</div>" +
            "</div>"
          : "") +
        "</article>";
    });

    listEl.innerHTML = html;

    // Bind toggle solution & report buttons
    pageItems.forEach(function (item, i) {
      const toggleBtn = listEl.querySelector('[data-sol-idx="' + i + '"]');
      const solBox = listEl.querySelector('[data-sol-box="' + i + '"]');
      const sCanvasWrap = listEl.querySelector('[data-s-canvas="' + i + '"]');
      if (toggleBtn && solBox && sCanvasWrap) {
        if (qState.openSolutions[item.id]) {
          renderRegionsIntoContainer(sCanvasWrap, item.b, item.s, token);
        }
        toggleBtn.addEventListener("click", function () {
          const nowOpen = solBox.classList.toggle("hidden") === false;
          if (nowOpen) {
            qState.openSolutions[item.id] = true;
            toggleBtn.textContent = "🙈 ซ่อนเฉลย";
            toggleBtn.classList.remove("btn-primary");
            toggleBtn.classList.add("btn-secondary");
            toggleBtn.setAttribute("aria-expanded", "true");
            renderRegionsIntoContainer(sCanvasWrap, item.b, item.s, token);
          } else {
            delete qState.openSolutions[item.id];
            toggleBtn.textContent = "👁️ ดูเฉลยข้อนี้";
            toggleBtn.classList.remove("btn-secondary");
            toggleBtn.classList.add("btn-primary");
            toggleBtn.setAttribute("aria-expanded", "false");
          }
        });
      }

      const repBtn = listEl.querySelector('[data-report-idx="' + i + '"]');
      if (repBtn) {
        repBtn.addEventListener("click", function () {
          if (
            typeof window.__openQuestionReportModal === "function") {
            window.__openQuestionReportModal({
              questionId: item.id,
              questionOrder: startIdx + i + 1,
              qNo: startIdx + i + 1,
              setId: "QBANK_CH" + String(qState.currentChapter).padStart(2, "0"),
              setTitle: "คลังข้อสอบ • บทที่ " + chInfo.no + " " + chInfo.name,
              chapter: "บทที่ " + chInfo.no + " " + chInfo.name,
              attemptId: "",
              sourceView: "QBANK",
            });
          }
        });
      }
    });

    // Lazy-render question canvases when near viewport
    const qWraps = Array.from(listEl.querySelectorAll("[data-q-canvas]"));
    if ("IntersectionObserver" in window) {
      qState.observer = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            const wrap = entry.target;
            const idx = Number(wrap.getAttribute("data-q-canvas"));
            const item = pageItems[idx];
            if (item) {
              renderRegionsIntoContainer(wrap, item.b, item.q, token);
            }
            if (qState.observer) qState.observer.unobserve(wrap);
          });
        },
        { rootMargin: "450px 0px" }
      );
      qWraps.forEach(function (w) {
        qState.observer.observe(w);
      });
    } else {
      qWraps.forEach(function (w) {
        const idx = Number(w.getAttribute("data-q-canvas"));
        const item = pageItems[idx];
        if (item) renderRegionsIntoContainer(w, item.b, item.q, token);
      });
    }
  }

  function toggleAllSolutionsOnPage(openAll) {
    const startIdx = (qState.currentPage - 1) * PAGE_SIZE;
    const pageItems = qState.filteredItems.slice(startIdx, startIdx + PAGE_SIZE);
    pageItems.forEach(function (item) {
      if (openAll && item.s && item.s.length > 0) {
        qState.openSolutions[item.id] = true;
      } else {
        delete qState.openSolutions[item.id];
      }
    });
    renderCurrentPage();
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
          qState.currentPage = 1;
          applyFiltersAndRender();
        }, 180);
      });
    }

    const onlySolChk = document.getElementById("qbank-only-sol");
    if (onlySolChk) {
      onlySolChk.addEventListener("change", function () {
        qState.onlyWithSolution = Boolean(onlySolChk.checked);
        qState.currentPage = 1;
        applyFiltersAndRender();
      });
    }

    const jumpBtn = document.getElementById("btn-qbank-jump");
    const jumpInp = document.getElementById("qbank-jump-input");
    const doJump = function () {
      if (!jumpInp) return;
      const n = Number(jumpInp.value);
      if (!n || n < 1 || n > qState.filteredItems.length) return;
      const targetPage = Math.ceil(n / PAGE_SIZE);
      qState.currentPage = targetPage;
      renderCurrentPage();
      const targetItem = qState.filteredItems[n - 1];
      setTimeout(function () {
        const card = targetItem
          ? document.querySelector('.qbank-question-card[data-qid="' + targetItem.id + '"]')
          : null;
        if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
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

    const showAllBtn = document.getElementById("btn-qbank-show-all-sol");
    if (showAllBtn) {
      showAllBtn.addEventListener("click", function () {
        toggleAllSolutionsOnPage(true);
      });
    }

    const hideAllBtn = document.getElementById("btn-qbank-hide-all-sol");
    if (hideAllBtn) {
      hideAllBtn.addEventListener("click", function () {
        toggleAllSolutionsOnPage(false);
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
