/**
 * โมดูลถามผู้สอนผ่าน LINE Official Account (@671lilio • Physics by K.C)
 * พร้อมสร้างลิงก์ 1-คลิก (?ask=...) ให้ครูเปิดดูโจทย์และเฉลยข้อนั้นได้ทันที
 * หมายเหตุ: ไม่ต้องแก้ Google Apps Script และไม่มีเฉลยหลุดให้ฝั่งนักเรียน
 */
(function () {
  "use strict";

  const PENDING_ASK_STORAGE_KEY = "phys_pending_ask_v1";

  let activeAskContext = null;
  let pendingAskTarget = null;
  let modalEventsBound = false;
  let viewerEventsBound = false;
  let viewerLoadToken = 0;

  function getBridge() {
    return window.__PHYSICS_APP_BRIDGE__ || null;
  }

  function getLineConfig() {
    const cfg = (window.APP_CONFIG && window.APP_CONFIG.LINE_OA_CONFIG) || {};
    const rawId = String(cfg.BASIC_ID || "@671lilio").trim();
    const basicId = rawId.startsWith("@") ? rawId : "@" + rawId;
    const displayName = String(cfg.DISPLAY_NAME || "Physics by K.C").trim();
    const appBaseUrl = String(
      cfg.APP_BASE_URL || (window.location.origin + window.location.pathname)
    ).trim();
    return {
      basicId: basicId,
      displayName: displayName,
      appBaseUrl: appBaseUrl,
    };
  }

  function toast(msg, type, duration) {
    const bridge = getBridge();
    if (bridge && typeof bridge.showToast === "function") {
      bridge.showToast(msg, type || "info", duration || 4000);
    }
  }

  function parseAskToken(raw) {
    const s = String(raw || "").trim();
    if (!s || s.length > 200) return null;

    // Format 1: qbank:<chapterNo>:<questionId>
    const mQb = s.match(/^qbank:(\d{1,2}):([A-Za-z0-9._-]+)$/);
    if (mQb) {
      const chNo = Number(mQb[1]);
      if (Number.isFinite(chNo) && chNo >= 1 && chNo <= 30) {
        return {
          kind: "qbank",
          chapterNo: chNo,
          questionId: mQb[2],
          raw: s,
        };
      }
      return null;
    }

    // Format 2: set:<setId>:<questionId>
    const firstColon = s.indexOf(":");
    const secondColon = firstColon !== -1 ? s.indexOf(":", firstColon + 1) : -1;
    if (firstColon > 0 && secondColon > firstColon + 1) {
      const kind = s.slice(0, firstColon);
      if (kind === "set") {
        const setId = s.slice(firstColon + 1, secondColon).trim();
        const questionId = s.slice(secondColon + 1).trim();
        if (
          setId &&
          questionId &&
          /^[A-Za-z0-9._-]+$/.test(setId) &&
          /^[A-Za-z0-9._-]+$/.test(questionId)
        ) {
          return {
            kind: "set",
            setId: setId,
            questionId: questionId,
            raw: s,
          };
        }
      }
    }
    return null;
  }

  function savePendingAsk(parsed) {
    pendingAskTarget = parsed;
    try {
      if (parsed) {
        sessionStorage.setItem(PENDING_ASK_STORAGE_KEY, JSON.stringify(parsed));
      } else {
        sessionStorage.removeItem(PENDING_ASK_STORAGE_KEY);
      }
    } catch (_) {}
  }

  function loadPendingAsk() {
    if (pendingAskTarget) return pendingAskTarget;
    try {
      const raw = sessionStorage.getItem(PENDING_ASK_STORAGE_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (obj && obj.raw) {
        const verified = parseAskToken(obj.raw);
        pendingAskTarget = verified;
        return verified;
      }
    } catch (_) {}
    return null;
  }

  function updateAuthAskBanner(visible) {
    const banner = document.getElementById("auth-ask-banner");
    if (!banner) return;
    if (visible) {
      banner.textContent =
        "💬 เปิดจากลิงก์คำถาม LINE — กรุณาเข้าสู่ระบบด้วยบัญชี Google เพื่อดูโจทย์และเฉลยข้อนี้ทันที";
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }

  function stripAskParamFromUrl() {
    try {
      if (!window.history || !window.history.replaceState) return;
      const url = new URL(window.location.href);
      const hasAsk = url.searchParams.has("ask");
      const hasExt = url.searchParams.has("openExternalBrowser");
      if (!hasAsk && !hasExt) return;
      url.searchParams.delete("ask");
      url.searchParams.delete("openExternalBrowser");
      const nextSearch = url.searchParams.toString();
      const nextUrl =
        url.origin + url.pathname + (nextSearch ? "?" + nextSearch : "") + url.hash;
      window.history.replaceState({}, document.title, nextUrl);
    } catch (_) {}
  }

  function captureAskParamFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const askRaw = params.get("ask");
      if (askRaw) {
        const parsed = parseAskToken(askRaw);
        if (parsed) {
          savePendingAsk(parsed);
          updateAuthAskBanner(true);
          return parsed;
        }
      }
      const existing = loadPendingAsk();
      updateAuthAskBanner(Boolean(existing));
      return existing;
    } catch (_) {
      return null;
    }
  }

  function hasPendingAsk() {
    return Boolean(loadPendingAsk());
  }

  function buildAskDeepLink(ctx) {
    const cfg = getLineConfig();
    let base = cfg.appBaseUrl || window.location.origin + window.location.pathname;
    if (base.indexOf("?") !== -1) base = base.split("?")[0];
    if (base.indexOf("#") !== -1) base = base.split("#")[0];

    let token = "";
    if (ctx && ctx.sourceView === "QBANK") {
      const chNo = Number(ctx.chapterNo || 0);
      token = "qbank:" + chNo + ":" + String(ctx.questionId || "").trim();
    } else {
      token =
        "set:" +
        String((ctx && ctx.setId) || "").trim() +
        ":" +
        String((ctx && ctx.questionId) || "").trim();
    }
    return base + "?ask=" + encodeURIComponent(token) + "&openExternalBrowser=1";
  }

  function getAskerDisplayLabel() {
    const bridge = getBridge();
    const st = (bridge && bridge.state) || {};
    const prof = st.profile || {};
    const fullName = [prof.firstName, prof.lastName]
      .map(function (x) {
        return String(x || "").trim();
      })
      .filter(Boolean)
      .join(" ");

    let classPart = "";
    if (bridge && typeof bridge.formatStudentClassBadge === "function") {
      const badge = String(bridge.formatStudentClassBadge(prof) || "").trim();
      if (badge && badge !== "-") classPart = " (" + badge + ")";
    } else {
      const grade = String(prof.grade || "").trim();
      const room = String(prof.room || "").trim();
      if (grade && room) classPart = " (" + grade + "/" + room + ")";
      else if (grade) classPart = " (" + grade + ")";
    }

    if (fullName) return fullName + classPart;
    if (st.email) return String(st.email).trim();
    return "นักเรียน";
  }

  function getQuestionOrderLabel(ctx) {
    if (!ctx) return "-";
    if (Number(ctx.questionOrder || 0) > 0) return "ข้อที่ " + Number(ctx.questionOrder);
    if (Number(ctx.seqNo || 0) > 0) return "ข้อที่ " + Number(ctx.seqNo);
    return String(ctx.questionId || "-");
  }

  function buildLineMessage(ctx, extraNote) {
    const asker = getAskerDisplayLabel();
    const setTitle = String((ctx && (ctx.setTitle || ctx.setId)) || "แบบฝึกหัดฟิสิกส์").trim();
    const qLabel = getQuestionOrderLabel(ctx);
    const qId = String((ctx && ctx.questionId) || "").trim();
    const deepLink = buildAskDeepLink(ctx);
    const cleanNote = String(extraNote || "").trim();

    return [
      "สอบถามโจทย์ฟิสิกส์ครับ/ค่ะ",
      "👤 ผู้ถาม: " + asker,
      "📚 หมวด: " + setTitle + " — " + qLabel + " (รหัส " + qId + ")",
      deepLink,
      "❓ สิ่งที่สงสัย: " + cleanNote,
    ].join("\n");
  }

  function buildLineOaUrl(messageText) {
    const cfg = getLineConfig();
    // หมายเหตุ: ห้าม percent-encode เครื่องหมาย @ หน้า Basic ID เพื่อให้ LINE เปิดห้องแชท OA ถูกต้อง 100%
    return (
      "https://line.me/R/oaMessage/" +
      cfg.basicId +
      "/?" +
      encodeURIComponent(String(messageText || ""))
    );
  }

  function isDesktopDevice() {
    try {
      const ua = String(navigator.userAgent || "");
      const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
      const isIpadOs =
        navigator.platform === "MacIntel" && Number(navigator.maxTouchPoints || 0) > 1;
      return !isMobileUa && !isIpadOs;
    } catch (_) {
      return false;
    }
  }

  function buildLineDesktopAppUrl(messageText) {
    const cfg = getLineConfig();
    // ใช้ scheme line:// เพื่อเปิดแอป LINE Desktop โดยตรงไม่ผ่านหน้าเว็บ line.me
    return (
      "line://oaMessage/" +
      cfg.basicId +
      "/?" +
      encodeURIComponent(String(messageText || ""))
    );
  }

  let qrLibPromise = null;
  let qrDebounceTimer = null;

  function ensureQrLib() {
    if (typeof window.qrcode === "function") return Promise.resolve();
    if (qrLibPromise) return qrLibPromise;
    qrLibPromise = new Promise(function (resolve, reject) {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js";
      script.async = true;
      script.crossOrigin = "anonymous";
      script.onload = function () {
        if (typeof window.qrcode === "function") {
          resolve();
        } else {
          qrLibPromise = null;
          reject(new Error("QR library loaded without window.qrcode"));
        }
      };
      script.onerror = function () {
        qrLibPromise = null;
        reject(new Error("Failed to load QR generator library"));
      };
      document.head.appendChild(script);
    });
    return qrLibPromise;
  }

  function renderDesktopQrCode(mobileOaUrl) {
    if (!isDesktopDevice()) return;
    const canvas = document.getElementById("lineask-qr-canvas");
    const statusEl = document.getElementById("lineask-qr-status");
    if (!canvas) return;

    const showQrStatus = function (text) {
      if (statusEl) {
        statusEl.textContent = text;
        statusEl.classList.remove("hidden");
      }
      canvas.classList.add("hidden");
    };

    const showQrCanvas = function () {
      if (statusEl) statusEl.classList.add("hidden");
      canvas.classList.remove("hidden");
    };

    ensureQrLib()
      .then(function () {
        const qr = window.qrcode(0, "L");
        qr.addData(String(mobileOaUrl || ""));
        qr.make();
        const count = qr.getModuleCount();
        const quiet = 2;
        const totalModules = count + quiet * 2;
        const displaySize = 144;
        const dpr = 2;
        const pxSize = displaySize * dpr;
        canvas.width = pxSize;
        canvas.height = pxSize;
        canvas.style.width = displaySize + "px";
        canvas.style.height = displaySize + "px";

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, pxSize, pxSize);
        const cell = pxSize / totalModules;
        ctx.fillStyle = "#111827";
        for (let r = 0; r < count; r++) {
          for (let c = 0; c < count; c++) {
            if (qr.isDark(r, c)) {
              const x = Math.floor((c + quiet) * cell);
              const y = Math.floor((r + quiet) * cell);
              const w = Math.ceil((c + quiet + 1) * cell) - x;
              const h = Math.ceil((r + quiet + 1) * cell) - y;
              ctx.fillRect(x, y, w, h);
            }
          }
        }
        showQrCanvas();
      })
      .catch(function () {
        showQrStatus("ไม่สามารถสร้าง QR ได้ (ข้อความยาวเกินไปหรือเชื่อมต่อไม่ได้) กรุณากดเปิดแอป LINE หรือคัดลอกข้อความแทน");
      });
  }

  function getChatSvgIconHtml() {
    return '<svg class="q-action-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';
  }

  function copyTextToClipboard(text) {
    const value = String(text || "");
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(value).then(
        function () {
          return true;
        },
        function () {
          return fallbackCopyText(value);
        }
      );
    }
    return Promise.resolve(fallbackCopyText(value));
  }

  function fallbackCopyText(text) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "readonly");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return Boolean(ok);
    } catch (_) {
      return false;
    }
  }

  function syncAskModalPreview(immediateQr) {
    if (!activeAskContext) return;
    const noteEl = document.getElementById("lineask-note-input");
    const previewEl = document.getElementById("lineask-msg-preview");
    const openBtn = document.getElementById("btn-lineask-open-line");
    const qrPanel = document.getElementById("lineask-desktop-qr-panel");
    const extraNote = noteEl ? noteEl.value : "";
    const msg = buildLineMessage(activeAskContext, extraNote);
    const mobileUrl = buildLineOaUrl(msg);
    const desktopUrl = buildLineDesktopAppUrl(msg);
    const desktop = isDesktopDevice();

    if (previewEl) previewEl.value = msg;
    if (qrPanel) qrPanel.classList.toggle("hidden", !desktop);

    if (openBtn) {
      if (desktop) {
        openBtn.setAttribute("href", desktopUrl);
        openBtn.removeAttribute("target");
        openBtn.removeAttribute("rel");
        openBtn.innerHTML = getChatSvgIconHtml() + "<span>เปิดแอป LINE บนคอม</span>";
      } else {
        openBtn.setAttribute("href", mobileUrl);
        openBtn.setAttribute("target", "_blank");
        openBtn.setAttribute("rel", "noopener noreferrer");
        openBtn.innerHTML = getChatSvgIconHtml() + "<span>เปิดแชท LINE ถามครู</span>";
      }
    }

    if (desktop) {
      clearTimeout(qrDebounceTimer);
      if (immediateQr) {
        renderDesktopQrCode(mobileUrl);
      } else {
        qrDebounceTimer = setTimeout(function () {
          renderDesktopQrCode(mobileUrl);
        }, 150);
      }
    }
  }

  function closeAskModal() {
    clearTimeout(qrDebounceTimer);
    const modal = document.getElementById("modal-ask-teacher");
    if (modal) modal.classList.add("hidden");
    activeAskContext = null;
  }

  function bindAskModalEvents() {
    if (modalEventsBound) return;
    const modal = document.getElementById("modal-ask-teacher");
    if (!modal) return;
    modalEventsBound = true;

    const closeBtn = document.getElementById("btn-close-lineask-modal");
    const cancelBtn = document.getElementById("btn-cancel-lineask-modal");
    const noteEl = document.getElementById("lineask-note-input");
    const copyBtn = document.getElementById("btn-lineask-copy-msg");
    const openBtn = document.getElementById("btn-lineask-open-line");
    const dlImgBtn = document.getElementById("btn-lineask-download-img");

    if (closeBtn) closeBtn.addEventListener("click", closeAskModal);
    if (cancelBtn) cancelBtn.addEventListener("click", closeAskModal);
    modal.addEventListener("click", function (ev) {
      if (ev.target === modal) closeAskModal();
    });

    if (noteEl) {
      noteEl.addEventListener("input", function () {
        syncAskModalPreview(false);
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        if (!activeAskContext) return;
        const cfg = getLineConfig();
        const extra = noteEl ? noteEl.value : "";
        const msg = buildLineMessage(activeAskContext, extra);
        copyTextToClipboard(msg).then(function (ok) {
          if (ok) {
            toast(
              "คัดลอกข้อความเรียบร้อย — นำไปวางใน LINE " + cfg.basicId + " ได้เลยครับ",
              "success",
              4500
            );
          } else {
            toast("คัดลอกอัตโนมัติไม่สำเร็จ กรุณากดคัดลอกจากกล่องตัวอย่างข้อความ", "warning", 4500);
          }
        });
      });
    }

    if (openBtn) {
      openBtn.addEventListener("click", function () {
        if (!activeAskContext) return;
        const cfg = getLineConfig();
        const extra = noteEl ? noteEl.value : "";
        const msg = buildLineMessage(activeAskContext, extra);
        const desktop = isDesktopDevice();
        if (desktop) {
          openBtn.setAttribute("href", buildLineDesktopAppUrl(msg));
          openBtn.removeAttribute("target");
          openBtn.removeAttribute("rel");
          copyTextToClipboard(msg).catch(function () {});
          toast(
            "กำลังเปิดแอป LINE บนคอม และคัดลอกข้อความไว้แล้ว — หากข้อความไม่ขึ้นอัตโนมัติ กดวาง (Ctrl+V / ⌘+V) ในห้อง " +
              cfg.basicId +
              " ได้เลยครับ",
            "success",
            6000
          );
        } else {
          openBtn.setAttribute("href", buildLineOaUrl(msg));
          openBtn.setAttribute("target", "_blank");
          openBtn.setAttribute("rel", "noopener noreferrer");
          copyTextToClipboard(msg).catch(function () {});
          toast(
            "กำลังเปิดแชท LINE " + cfg.displayName + " (" + cfg.basicId + ") พร้อมเติมข้อความให้แล้ว",
            "success",
            4500
          );
        }
      });
    }

    if (dlImgBtn) {
      dlImgBtn.addEventListener("click", function () {
        const fn = activeAskContext && activeAskContext.downloadTriggerFn;
        closeAskModal();
        if (typeof fn === "function") fn();
      });
    }
  }

  function openAskModal(ctx) {
    bindAskModalEvents();
    if (!ctx || !ctx.questionId) {
      toast("ไม่พบข้อมูลโจทย์ที่จะสอบถามผู้สอน", "warning");
      return;
    }
    const bridge = getBridge();
    const st = (bridge && bridge.state) || {};
    if (st.exam && st.exam.isDemo && ctx.sourceView === "EXAM") {
      toast("โหมดตัวอย่าง (Demo) ไม่สามารถเชื่อมข้อมูลข้อสอบจริงได้ กรุณาเข้าสู่ระบบก่อน", "warning");
      return;
    }

    activeAskContext = ctx;
    const cfg = getLineConfig();

    const titleEl = document.getElementById("modal-lineask-title");
    if (titleEl) {
      titleEl.textContent = "ถามผู้สอนทาง LINE • " + cfg.displayName;
    }

    const sumEl = document.getElementById("lineask-target-summary");
    if (sumEl) {
      const qLabel = getQuestionOrderLabel(ctx);
      const setLabel = ctx.setTitle || ctx.setId || "ชุดข้อสอบ";
      sumEl.textContent = setLabel + " • " + qLabel + " (รหัส: " + ctx.questionId + ")";
    }

    const noteEl = document.getElementById("lineask-note-input");
    if (noteEl) noteEl.value = "";

    const dlImgBtn = document.getElementById("btn-lineask-download-img");
    if (dlImgBtn) {
      const canDownload =
        typeof ctx.downloadTriggerFn === "function" &&
        (!bridge || typeof bridge.isDownloadAllowed !== "function" || bridge.isDownloadAllowed());
      dlImgBtn.classList.toggle("hidden", !canDownload);
    }

    syncAskModalPreview(true);

    const modal = document.getElementById("modal-ask-teacher");
    if (modal) modal.classList.remove("hidden");
  }

  function closeTeacherViewerModal() {
    viewerLoadToken += 1;
    const modal = document.getElementById("modal-teacher-ask-viewer");
    if (modal) modal.classList.add("hidden");
  }

  function bindTeacherViewerEvents() {
    if (viewerEventsBound) return;
    const modal = document.getElementById("modal-teacher-ask-viewer");
    if (!modal) return;
    viewerEventsBound = true;

    const closeBtn = document.getElementById("btn-close-tav-modal");
    const closeFooterBtn = document.getElementById("btn-tav-close-footer");
    if (closeBtn) closeBtn.addEventListener("click", closeTeacherViewerModal);
    if (closeFooterBtn) closeFooterBtn.addEventListener("click", closeTeacherViewerModal);
    modal.addEventListener("click", function (ev) {
      if (ev.target === modal) closeTeacherViewerModal();
    });
  }

  function openTeacherSetQuestionViewer(setId, questionId) {
    bindTeacherViewerEvents();
    const bridge = getBridge();
    const modal = document.getElementById("modal-teacher-ask-viewer");
    const titleEl = document.getElementById("tav-title");
    const subEl = document.getElementById("tav-subtitle");
    const bodyEl = document.getElementById("tav-body");
    if (!modal || !bodyEl || !bridge) return;

    const myToken = ++viewerLoadToken;
    const setObjLocal =
      typeof bridge.getExamSetObj === "function" ? bridge.getExamSetObj(setId) : null;
    if (titleEl) {
      titleEl.textContent = "🔍 โจทย์และเฉลยจากคำถาม LINE";
    }
    if (subEl) {
      subEl.textContent =
        (setObjLocal && setObjLocal.title ? setObjLocal.title : setId) +
        " • รหัสโจทย์ " +
        questionId;
    }
    bodyEl.innerHTML =
      '<div class="tav-loading">⏳ กำลังโหลดโจทย์และเฉลยข้อ ' +
      bridge.escapeHtml(questionId) +
      "...</div>";
    modal.classList.remove("hidden");

    bridge
      .callApi("adminGetSetQuestions", {
        sessionToken: bridge.state.sessionToken,
        setId: setId,
      })
      .then(function (res) {
        if (myToken !== viewerLoadToken) return;
        const setObj = res.set || setObjLocal || { setId: setId, title: setId };
        const questions = Array.isArray(res.questions) ? res.questions : [];
        let foundIdx = -1;
        for (let i = 0; i < questions.length; i++) {
          if (String(questions[i].questionId || "").trim() === String(questionId || "").trim()) {
            foundIdx = i;
            break;
          }
        }
        if (foundIdx === -1) {
          bodyEl.innerHTML =
            '<div class="tav-error">ไม่พบโจทย์รหัส <strong>' +
            bridge.escapeHtml(questionId) +
            "</strong> ในชุด <strong>" +
            bridge.escapeHtml(setObj.title || setId) +
            "</strong><br><span style='font-size:12.5px; opacity:0.85;'>อาจมีการลบหรือเปลี่ยนรหัสข้อสอบไปแล้ว</span></div>";
          return;
        }

        const q = questions[foundIdx];
        if (subEl) {
          subEl.textContent =
            (setObj.title || setId) +
            " • ลำดับข้อที่ " +
            (foundIdx + 1) +
            " / " +
            questions.length +
            " • รหัส " +
            q.questionId;
        }

        bodyEl.innerHTML = "";

        // Meta bar
        const metaRow = document.createElement("div");
        metaRow.className = "tav-meta-row";
        const typeLabel = q.questionType === "NUM" ? "อัตนัยเติมคำ" : "ปรนัย MC";
        metaRow.innerHTML =
          '<span class="q-num-pill">ข้อที่ ' +
          (foundIdx + 1) +
          "</span>" +
          '<span class="tav-chip">' +
          bridge.escapeHtml(q.questionId) +
          "</span>" +
          '<span class="tav-chip is-type">' +
          bridge.escapeHtml(typeLabel) +
          "</span>" +
          (Number(q.chapterNo || 0) > 0
            ? '<span class="tav-chip">บทที่ ' + Number(q.chapterNo) + "</span>"
            : "") +
          '<span class="tav-chip">' +
          bridge.escapeHtml(String(q.effectivePoints || q.points || 0)) +
          " คะแนน</span>";
        bodyEl.appendChild(metaRow);

        // Question section
        const qSec = document.createElement("div");
        qSec.className = "tav-section";
        const qHead = document.createElement("div");
        qHead.className = "tav-section-head";
        qHead.textContent = "โจทย์คำถาม";
        qSec.appendChild(qHead);

        const stem = document.createElement("div");
        stem.className = "q-stem tav-stem";
        if (String(q.questionText || "").trim()) {
          bridge.setMathText(stem, q.questionText);
        } else {
          stem.innerHTML =
            '<span style="color:var(--ink-muted); font-style:italic;">(โจทย์แสดงด้วยรูปภาพประกอบด้านล่าง)</span>';
        }
        qSec.appendChild(stem);

        const normQImg = bridge.normalizeClientImageUrl(q.questionImageUrl);
        if (normQImg) {
          const fig = document.createElement("div");
          fig.className = "q-figure tav-figure";
          const img = document.createElement("img");
          img.src = normQImg;
          img.alt = "ภาพประกอบโจทย์ " + q.questionId;
          bridge.attachImageErrorFallback(img, normQImg, { lazy: false });
          img.addEventListener("click", function () {
            bridge.openLightbox(normQImg);
          });
          fig.appendChild(img);
          qSec.appendChild(fig);
        }

        // Choices or numeric answer key
        if (q.questionType === "NUM") {
          const numSpec = bridge.getNumericFormatSpec(setObj && setObj.category);
          const parsedNum = bridge.parseClientNumericAnswerKey(
            q.correctAnswer,
            Object.assign({}, numSpec, { allowMulti: true }),
            false
          );
          const labels = Array.isArray(q.answerLabels) ? q.answerLabels : [];
          const ansWrap = document.createElement("div");
          ansWrap.className = "tav-num-ans-box";
          if (!parsedNum.slots.length) {
            ansWrap.textContent = "✓ เฉลยตัวเลข: ยังไม่ระบุ";
          } else if (parsedNum.slots.length === 1) {
            const alts = parsedNum.slots[0];
            const lbl = String(labels[0] || "").trim();
            const pre = document.createElement("strong");
            pre.textContent = "✓ เฉลยตัวเลข";
            ansWrap.appendChild(pre);
            if (lbl) {
              ansWrap.appendChild(document.createTextNode(" ["));
              const lblSpan = document.createElement("span");
              bridge.setMathText(lblSpan, lbl);
              ansWrap.appendChild(lblSpan);
              ansWrap.appendChild(document.createTextNode("]"));
            }
            const valSpan = document.createElement("span");
            valSpan.className = "tav-num-val";
            valSpan.textContent =
              ": " +
              bridge.formatDisplayAlternatives(alts) +
              (alts.length === 1 ? " (" + alts[0] + ")" : "");
            ansWrap.appendChild(valSpan);
          } else {
            const headLbl = document.createElement("strong");
            headLbl.style.display = "block";
            headLbl.style.marginBottom = "6px";
            headLbl.textContent = "✓ เฉลยตัวเลข (" + parsedNum.slots.length + " คำตอบ):";
            ansWrap.appendChild(headLbl);
            parsedNum.slots.forEach(function (alts, si) {
              const row = document.createElement("div");
              row.className = "tav-num-slot";
              const stTitle = document.createElement("strong");
              stTitle.textContent = "ช่องที่ " + (si + 1);
              row.appendChild(stTitle);
              const lbl = String(labels[si] || "").trim();
              if (lbl) {
                row.appendChild(document.createTextNode(" ("));
                const ls = document.createElement("span");
                bridge.setMathText(ls, lbl);
                row.appendChild(ls);
                row.appendChild(document.createTextNode(")"));
              }
              const vs = document.createElement("span");
              vs.className = "tav-num-val";
              vs.textContent = ": " + bridge.formatDisplayAlternatives(alts);
              row.appendChild(vs);
              ansWrap.appendChild(row);
            });
          }
          qSec.appendChild(ansWrap);
        } else {
          const chGrid = document.createElement("div");
          chGrid.className = "tav-choices-grid";
          const chs = Array.isArray(q.choices) ? q.choices : [];
          const chImgs = Array.isArray(q.choiceImages) ? q.choiceImages : [];
          const count = Math.max(chs.length, chImgs.length);
          for (let ci = 0; ci < count; ci++) {
            const isAns = String(ci + 1) === String(q.correctAnswer || "").trim();
            const row = document.createElement("div");
            row.className = "tav-choice-row" + (isAns ? " is-correct" : "");

            const numSpan = document.createElement("span");
            numSpan.className = "tav-choice-num";
            numSpan.textContent = "(" + (ci + 1) + ")";

            const bodySpan = document.createElement("div");
            bodySpan.style.flex = "1";
            bodySpan.style.minWidth = "0";
            if (String(chs[ci] || "").trim()) {
              const txtDiv = document.createElement("div");
              bridge.setMathText(txtDiv, chs[ci]);
              bodySpan.appendChild(txtDiv);
            }
            const normCImg = bridge.normalizeClientImageUrl(chImgs[ci]);
            if (normCImg) {
              const cImg = document.createElement("img");
              cImg.src = normCImg;
              cImg.alt = "ภาพตัวเลือก " + (ci + 1);
              cImg.className = "review-choice-img tav-choice-img";
              bridge.attachImageErrorFallback(cImg, normCImg, { lazy: false });
              cImg.addEventListener("click", function () {
                bridge.openLightbox(normCImg);
              });
              bodySpan.appendChild(cImg);
            }
            if (!String(chs[ci] || "").trim() && !normCImg) {
              bodySpan.innerHTML = '<span style="color:var(--ink-muted);">— ว่าง —</span>';
            }

            row.appendChild(numSpan);
            row.appendChild(bodySpan);
            if (isAns) {
              const okTag = document.createElement("span");
              okTag.className = "tav-correct-pill";
              okTag.textContent = "✓ เฉลย";
              row.appendChild(okTag);
            }
            chGrid.appendChild(row);
          }
          qSec.appendChild(chGrid);
        }
        bodyEl.appendChild(qSec);

        // Solution section (always expanded for teacher)
        const solSec = document.createElement("div");
        solSec.className = "tav-section tav-sol-box";
        const solHead = document.createElement("div");
        solHead.className = "tav-section-head";
        solHead.textContent = "เฉลยละเอียด (แสดงเฉพาะบัญชีผู้สอน)";
        solSec.appendChild(solHead);

        const hasNote = Boolean(String(q.solutionNote || "").trim());
        const hasDriveImg = Boolean(String(q.solutionDriveId || "").trim());
        const hasVideo = Boolean(String(q.solutionVideoUrl || "").trim());

        if (hasNote) {
          const noteDiv = document.createElement("div");
          noteDiv.className = "tav-sol-note";
          bridge.setMathText(noteDiv, q.solutionNote);
          solSec.appendChild(noteDiv);
        }

        if (hasDriveImg) {
          const imgSlot = document.createElement("div");
          imgSlot.className = "tav-sol-img-slot";
          imgSlot.innerHTML = '<div class="tav-loading-inline">⏳ กำลังดึงภาพเฉลยจาก Google Drive...</div>';
          solSec.appendChild(imgSlot);

          bridge
            .callApi("adminGetSolutionImage", {
              sessionToken: bridge.state.sessionToken,
              driveId: q.solutionDriveId,
            })
            .then(function (imgRes) {
              if (myToken !== viewerLoadToken) return;
              if (imgRes && imgRes.dataUri) {
                imgSlot.innerHTML = "";
                const img = document.createElement("img");
                img.src = imgRes.dataUri;
                img.alt = "ภาพเฉลย " + q.questionId;
                img.className = "tav-sol-img";
                img.addEventListener("click", function () {
                  bridge.openLightbox(imgRes.dataUri);
                });
                imgSlot.appendChild(img);
              } else {
                imgSlot.innerHTML =
                  '<div class="tav-empty-note">ไม่พบข้อมูลภาพเฉลยใน Google Drive</div>';
              }
            })
            .catch(function (err) {
              if (myToken !== viewerLoadToken) return;
              imgSlot.innerHTML =
                '<div class="tav-error-inline">โหลดภาพเฉลยไม่สำเร็จ: ' +
                bridge.escapeHtml((err && err.message) || String(err)) +
                "</div>";
            });
        }

        if (hasVideo) {
          const ytInfo =
            typeof bridge.parseYoutubeVideoInfo === "function"
              ? bridge.parseYoutubeVideoInfo(q.solutionVideoUrl)
              : null;
          const ytWrap = document.createElement("div");
          ytWrap.className = "tav-sol-video";
          const playerEl =
            typeof bridge.buildYoutubeSolutionPlayerEl === "function"
              ? bridge.buildYoutubeSolutionPlayerEl(q.solutionVideoUrl, { compactTitle: true })
              : null;
          if (playerEl) ytWrap.appendChild(playerEl);
          if (ytInfo && ytInfo.watchUrl) {
            const linkRow = document.createElement("div");
            linkRow.style.marginTop = "8px";
            const a = document.createElement("a");
            a.href = ytInfo.watchUrl;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            a.className = "btn btn-secondary btn-xs";
            a.textContent = "↗ เปิดคลิปเฉลยบน YouTube";
            linkRow.appendChild(a);
            ytWrap.appendChild(linkRow);
          }
          solSec.appendChild(ytWrap);
        }

        if (!hasNote && !hasDriveImg && !hasVideo) {
          const emptyDiv = document.createElement("div");
          emptyDiv.className = "tav-empty-note";
          emptyDiv.textContent =
            "ข้อนี้มีเฉพาะเฉลยคำตอบด้านบน (ยังไม่มีภาพ/คำอธิบายเฉลยเพิ่มเติม)";
          solSec.appendChild(emptyDiv);
        }

        bodyEl.appendChild(solSec);
      })
      .catch(function (err) {
        if (myToken !== viewerLoadToken) return;
        bodyEl.innerHTML =
          '<div class="tav-error">โหลดข้อมูลโจทย์ไม่สำเร็จ: ' +
          bridge.escapeHtml((err && err.message) || String(err)) +
          "</div>";
      });
  }

  function handlePendingAskDeepLink() {
    const target = loadPendingAsk();
    if (!target) return false;

    const bridge = getBridge();
    if (!bridge || !bridge.state) return false;

    savePendingAsk(null);
    stripAskParamFromUrl();
    updateAuthAskBanner(false);

    if (target.kind === "qbank") {
      if (window.QBankModule && typeof window.QBankModule.openChapter === "function") {
        window.QBankModule.openChapter(target.chapterNo, {
          questionId: target.questionId,
          autoOpenSolution: Boolean(bridge.state.isAdmin),
          fromLineAsk: true,
        });
        return true;
      }
      return false;
    }

    if (target.kind === "set") {
      if (bridge.state.isAdmin) {
        openTeacherSetQuestionViewer(target.setId, target.questionId);
        return true;
      }
      toast("🔗 ลิงก์ดูเฉลยนี้สำหรับผู้สอน — กำลังพาไปยังชุดข้อสอบ...", "info", 5000);
      const setObj =
        typeof bridge.getExamSetObj === "function" ? bridge.getExamSetObj(target.setId) : null;
      if (setObj && typeof bridge.startOrResumeExam === "function") {
        bridge.startOrResumeExam(target.setId, false);
        return true;
      }
      return false;
    }

    return false;
  }

  window.LineAskModule = {
    captureAskParamFromUrl: captureAskParamFromUrl,
    hasPendingAsk: hasPendingAsk,
    buildAskDeepLink: buildAskDeepLink,
    buildLineMessage: buildLineMessage,
    buildLineOaUrl: buildLineOaUrl,
    openAskModal: openAskModal,
    handlePendingAskDeepLink: handlePendingAskDeepLink,
    openTeacherSetQuestionViewer: openTeacherSetQuestionViewer,
  };
})();
