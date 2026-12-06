/**
 * ============================================================================
 * ระบบสุ่มข้อสอบฟิสิกส์ วิชาสามัญ & A-Level — Frontend Application Logic
 * รองรับ Safari (iPad / iPhone / Mac), Chrome, และเบราว์เซอร์ในแอป LINE
 * ไม่มีคำตอบที่ถูกและไม่มีรูปเฉลยเก็บไว้ในไฟล์นี้ (ดึงจากหลังบ้านหลังส่งข้อสอบเท่านั้น)
 * ============================================================================
 */

(function () {
  "use strict";

  const STORAGE_KEYS = {
    SESSION_TOKEN: "phys_alevel_session_token_v1",
    SESSION_EMAIL: "phys_alevel_session_email_v1",
    GAS_URL_OVERRIDE: "phys_alevel_gas_url_override_v2",
    CLIENT_ID_OVERRIDE: "phys_alevel_client_id_override_v2",
    EXAM_PREFIX: "phys_alevel_attempt_cache_",
  };

  const state = {
    sessionToken: localStorage.getItem(STORAGE_KEYS.SESSION_TOKEN) || "",
    email: localStorage.getItem(STORAGE_KEYS.SESSION_EMAIL) || "",
    googleHint: { firstName: "", lastName: "" },
    isRegistered: false,
    profile: null,
    attempts: [],
    activeAttempt: null,
    chapterStats: [],
    bankSummary: { totalQuestions: 0, newCurriculumCount: 0, oldCurriculumCount: 0 },

    exam: {
      isDemo: false,
      attemptId: "",
      examMode: "NEW_ONLY",
      questions: [],
      currentIndex: 0,
      answers: {},
      flags: {},
      deadlineMs: 0,
      timerInterval: null,
      warned15: false,
      warned5: false,
      isSubmitting: false,
    },

    review: {
      summary: null,
      chapterBreakdown: [],
      items: [],
      solutionImages: {},
      filter: "ALL",
    },
  };

  /* ==========================================================================
     1. Configuration & CORS-Safe API Layer
     ========================================================================== */

  function ingestUrlQueryOverrides() {
    try {
      localStorage.removeItem("phys_alevel_gas_url_override_v1");
      const params = new URLSearchParams(window.location.search);
      const apiParam = params.get("api");
      const cidParam = params.get("cid");
      const showSetup = params.get("setup") === "1";
      const cfg = window.APP_CONFIG || {};

      // ซ่อนปุ่มตั้งค่าระบบจากหน้าจอนักเรียนทั่วไปเมื่อผูก GAS_WEB_APP_URL ถาวรแล้ว (ครูเปิดได้ด้วย ?setup=1)
      const setupBtn = document.getElementById("btn-open-setup");
      if (setupBtn && cfg.GAS_WEB_APP_URL && !showSetup) {
        setupBtn.classList.add("hidden");
      }

      let updated = false;
      if (apiParam && apiParam.startsWith("https://script.google.com/")) {
        localStorage.setItem(STORAGE_KEYS.GAS_URL_OVERRIDE, apiParam.trim());
        updated = true;
      }
      if (cidParam) {
        localStorage.setItem(STORAGE_KEYS.CLIENT_ID_OVERRIDE, cidParam.trim());
        updated = true;
      }
      if (updated && window.history && window.history.replaceState) {
        const cleanUrl = window.location.origin + window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    } catch (_) {}
  }

  function getRuntimeConfig() {
    const cfg = window.APP_CONFIG || {};
    const gasUrl = (
      localStorage.getItem(STORAGE_KEYS.GAS_URL_OVERRIDE) ||
      cfg.GAS_WEB_APP_URL ||
      ""
    ).trim();
    const clientId = (
      localStorage.getItem(STORAGE_KEYS.CLIENT_ID_OVERRIDE) ||
      cfg.GOOGLE_CLIENT_ID ||
      ""
    ).trim();
    return { gasUrl, clientId };
  }

  async function callApi(action, payload = {}, customGasUrl = "") {
    const { gasUrl } = getRuntimeConfig();
    const endpoint = (customGasUrl || gasUrl || "").trim();
    if (!endpoint) {
      throw new Error("ยังไม่ได้ตั้งค่าลิงก์ Google Apps Script Web App URL");
    }

    let resp;
    if (action === "ping") {
      const sep = endpoint.indexOf("?") === -1 ? "?" : "&";
      resp = await fetch(endpoint + sep + "action=ping", {
        method: "GET",
        redirect: "follow",
        credentials: "omit",
      });
    } else {
      // ใช้ text/plain;charset=utf-8 และ credentials: omit เพื่อป้องกัน CORS OPTIONS preflight บน Safari 100%
      resp = await fetch(endpoint, {
        method: "POST",
        redirect: "follow",
        credentials: "omit",
        headers: {
          "Content-Type": "text/plain;charset=utf-8",
        },
        body: JSON.stringify({ action, ...payload }),
      });
    }

    if (!resp.ok) {
      throw new Error("เซิร์ฟเวอร์ตอบกลับสถานะผิดปกติ (" + resp.status + ")");
    }
    const data = await resp.json();
    if (!data || data.ok !== true) {
      throw new Error((data && data.error) || "เกิดข้อผิดพลาดในการเชื่อมต่อระบบหลังบ้าน");
    }
    return data;
  }

  /* ==========================================================================
     2. Math Rendering (KaTeX) & UI Helpers
     ========================================================================== */

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderMathInNode(el) {
    if (!el) return;
    if (typeof window.renderMathInElement === "function") {
      try {
        window.renderMathInElement(el, {
          delimiters: [
            { left: "$$", right: "$$", display: true },
            { left: "$", right: "$", display: false },
            { left: "\\(", right: "\\)", display: false },
            { left: "\\[", right: "\\]", display: true },
          ],
          throwOnError: false,
        });
      } catch (_) {}
    } else {
      setTimeout(function () {
        if (typeof window.renderMathInElement === "function") {
          renderMathInNode(el);
        }
      }, 250);
    }
  }

  function setMathText(el, rawText) {
    if (!el) return;
    const html = escapeHtml(rawText)
      .replace(
        /\[IMG:(https?:\/\/[^\]]+)\]/g,
        '<img src="$1" alt="ภาพประกอบข้อสอบ" class="inline-exam-img" style="max-width:100%; max-height:220px; height:auto; display:block; margin:8px 0; border-radius:6px; background:#fff;" />'
      )
      .replace(/\n/g, "<br>");
    el.innerHTML = html;
    if (el.id === "q-stem-text") {
      el.querySelectorAll("img.inline-exam-img").forEach(function (img) {
        img.style.maxHeight = "280px";
        img.style.cursor = "zoom-in";
        img.addEventListener("click", function () {
          openLightbox(img.src);
        });
      });
    }
    renderMathInNode(el);
  }

  function showToast(msg, type = "info", durationMs = 4500) {
    const stack = document.getElementById("toast-container");
    if (!stack) return;
    const item = document.createElement("div");
    item.className = "toast" + (type === "warn" ? " warn" : type === "danger" ? " danger" : "");
    item.textContent = msg;
    stack.appendChild(item);
    setTimeout(function () {
      item.remove();
    }, durationMs);
  }

  function showView(viewName) {
    const siteHeader = document.getElementById("site-header");
    const views = ["view-auth", "view-portal", "view-exam", "view-review"];
    views.forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.classList.toggle("hidden", id !== viewName);
    });

    if (siteHeader) {
      siteHeader.classList.toggle("hidden", viewName === "view-exam");
    }

    const isLogged = Boolean(state.sessionToken);
    document.getElementById("btn-edit-profile").classList.toggle("hidden", !isLogged || !state.isRegistered);
    document.getElementById("btn-logout").classList.toggle("hidden", !isLogged);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function openLightbox(src) {
    if (!src) return;
    const overlay = document.getElementById("lightbox-overlay");
    const img = document.getElementById("lightbox-img");
    img.src = src;
    overlay.classList.remove("hidden");
  }

  function closeLightbox() {
    const overlay = document.getElementById("lightbox-overlay");
    const img = document.getElementById("lightbox-img");
    overlay.classList.add("hidden");
    img.src = "";
  }

  function formatExamModeLabel(mode) {
    switch (mode) {
      case "NEW_ONLY":
        return "หลักสูตรใหม่ล้วน (2564–2569)";
      case "MIXED_IN_2560":
        return "ผสมใหม่+เก่า (เฉพาะในหลักสูตร 2560)";
      case "MIXED_ALL":
        return "ผสมใหม่+เก่า (รวมนอกหลักสูตร 2560)";
      default:
        return mode || "หลักสูตรใหม่";
    }
  }

  /* ==========================================================================
     3. Authentication & First-Time Profile Registration
     ========================================================================== */

  function refreshAuthScreenState() {
    const { gasUrl, clientId } = getRuntimeConfig();
    const unconfBanner = document.getElementById("unconfigured-banner");
    const gsiSection = document.getElementById("google-signin-section");
    const previewBox = document.getElementById("preview-email-login-box");
    const statusMsg = document.getElementById("auth-status-msg");

    if (!gasUrl) {
      unconfBanner.classList.remove("hidden");
      gsiSection.classList.add("hidden");
      previewBox.classList.add("hidden");
      statusMsg.textContent = "สถานะ: รอการเชื่อมลิงก์ Google Apps Script หลังบ้าน";
      return;
    }

    unconfBanner.classList.add("hidden");

    if (clientId) {
      gsiSection.classList.remove("hidden");
      previewBox.classList.add("hidden");
      statusMsg.textContent = "พร้อมใช้งาน • ยืนยันตัวตนปลอดภัยผ่าน Google Sign-In";
      renderGoogleSignInButton(clientId);
    } else {
      gsiSection.classList.add("hidden");
      previewBox.classList.remove("hidden");
      statusMsg.textContent = "เชื่อมต่อฐานข้อมูล Google Sheets สำเร็จแล้ว • สามารถล็อกอินด้วย Gmail เพื่อทดสอบได้ทันที";
    }
  }

  function renderGoogleSignInButton(clientId) {
    const target = document.getElementById("google-signin-button");
    if (!target) return;
    if (!window.google || !window.google.accounts || !window.google.accounts.id) {
      setTimeout(function () {
        renderGoogleSignInButton(clientId);
      }, 300);
      return;
    }
    target.innerHTML = "";
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: handleGoogleCredentialResponse,
      itp_support: true,
    });
    window.google.accounts.id.renderButton(target, {
      theme: "outline",
      size: "large",
      text: "signin_with",
      shape: "rectangular",
      logo_alignment: "left",
      width: 320,
    });
  }

  async function handleGoogleCredentialResponse(response) {
    if (!response || !response.credential) return;
    const statusMsg = document.getElementById("auth-status-msg");
    statusMsg.textContent = "กำลังตรวจสอบบัญชี Gmail และดึงประวัตินักเรียน...";
    try {
      const res = await callApi("authGoogle", { idToken: response.credential });
      applyAuthenticatedSession(res);
    } catch (err) {
      showToast(err.message, "danger");
      statusMsg.textContent = err.message;
    }
  }

  async function handlePreviewEmailLogin(ev) {
    ev.preventDefault();
    const input = document.getElementById("input-preview-email");
    const btn = document.getElementById("btn-preview-login-submit");
    const email = (input.value || "").trim().toLowerCase();
    if (!email) return;

    btn.disabled = true;
    btn.textContent = "กำลังเข้าสู่ระบบ...";
    try {
      const res = await callApi("authGoogle", { previewEmail: email });
      applyAuthenticatedSession(res);
    } catch (err) {
      showToast(err.message, "danger");
    } finally {
      btn.disabled = false;
      btn.textContent = "เข้าสู่ระบบด้วย Gmail";
    }
  }

  function applyAuthenticatedSession(data) {
    if (data.sessionToken) {
      state.sessionToken = data.sessionToken;
      localStorage.setItem(STORAGE_KEYS.SESSION_TOKEN, data.sessionToken);
    }
    if (data.email) {
      state.email = data.email;
      localStorage.setItem(STORAGE_KEYS.SESSION_EMAIL, data.email);
    }
    state.googleHint = data.googleHint || { firstName: "", lastName: "" };
    applyPortalPayload(data);

    if (!state.isRegistered) {
      showView("view-portal");
      openProfileModal(true);
    } else {
      showView("view-portal");
      showToast("ยินดีต้อนรับ " + state.profile.firstName + " " + state.profile.lastName);
    }
  }

  function applyPortalPayload(data) {
    state.isRegistered = Boolean(data.isRegistered);
    state.profile = data.profile || null;
    state.attempts = data.attempts || [];
    state.activeAttempt = data.activeAttempt || null;
    state.chapterStats = (data.chapterStats && data.chapterStats.chapters) || [];
    state.bankSummary = data.bankSummary || { totalQuestions: 0, newCurriculumCount: 0, oldCurriculumCount: 0 };
    renderPortalDashboard();
  }

  function openProfileModal(isFirstTime) {
    const modal = document.getElementById("modal-profile");
    const closeBtn = document.getElementById("btn-close-profile-modal");
    document.getElementById("profile-modal-email").textContent = state.email;
    closeBtn.classList.toggle("hidden", Boolean(isFirstTime));

    const p = state.profile || {};
    document.getElementById("prof-firstname").value = p.firstName || state.googleHint.firstName || "";
    document.getElementById("prof-lastname").value = p.lastName || state.googleHint.lastName || "";
    document.getElementById("prof-school").value = p.school || "";
    document.getElementById("prof-grade").value = p.gradeLevel || "";
    document.getElementById("prof-phone").value = p.phone || "";
    document.getElementById("prof-line").value = p.lineId || "";

    modal.classList.remove("hidden");
  }

  async function handleSaveProfileSubmit(ev) {
    ev.preventDefault();
    const btn = document.getElementById("btn-save-profile");
    const profilePayload = {
      firstName: document.getElementById("prof-firstname").value.trim(),
      lastName: document.getElementById("prof-lastname").value.trim(),
      school: document.getElementById("prof-school").value.trim(),
      gradeLevel: document.getElementById("prof-grade").value.trim(),
      phone: document.getElementById("prof-phone").value.trim(),
      lineId: document.getElementById("prof-line").value.trim(),
    };

    btn.disabled = true;
    btn.textContent = "กำลังบันทึกข้อมูล...";
    try {
      const res = await callApi("saveProfile", {
        sessionToken: state.sessionToken,
        profile: profilePayload,
      });
      state.isRegistered = true;
      state.profile = res.profile;
      document.getElementById("modal-profile").classList.add("hidden");
      document.getElementById("btn-edit-profile").classList.remove("hidden");
      renderPortalDashboard();
      showToast("บันทึกข้อมูลผู้เข้าสอบเรียบร้อยแล้ว");
    } catch (err) {
      showToast(err.message, "danger");
    } finally {
      btn.disabled = false;
      btn.textContent = "บันทึกข้อมูลและเข้าสู่หน้าเลือกโหมดสอบ";
    }
  }

  function handleLogout() {
    stopExamTimer();
    state.sessionToken = "";
    state.email = "";
    state.profile = null;
    state.isRegistered = false;
    localStorage.removeItem(STORAGE_KEYS.SESSION_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.SESSION_EMAIL);
    refreshAuthScreenState();
    showView("view-auth");
  }

  /* ==========================================================================
     4. Student Portal Rendering (Modes, 20 Chapters, Past Attempts)
     ========================================================================== */

  function renderPortalDashboard() {
    const p = state.profile;
    if (p) {
      document.getElementById("portal-student-name").textContent =
        p.firstName + " " + p.lastName + " (" + p.gradeLevel + ")";
      document.getElementById("portal-student-detail").textContent =
        p.school + " • บัญชี " + state.email + " • Line: " + p.lineId;
      document.getElementById("stat-total-attempts").textContent = String(p.totalAttempts || 0);
      document.getElementById("stat-highest-score").textContent = (p.highestScore || 0) + "/100";
      document.getElementById("stat-average-score").textContent = Number(p.averageScore || 0).toFixed(1);
    } else {
      document.getElementById("portal-student-name").textContent = "บัญชี " + state.email;
      document.getElementById("portal-student-detail").textContent = "กรุณากรอกข้อมูลทะเบียนผู้เข้าสอบครั้งแรก";
    }

    const bs = state.bankSummary;
    const bankEl = document.getElementById("bank-status-text");
    if (bs && bs.totalQuestions > 0) {
      bankEl.textContent =
        "คลังข้อสอบพร้อมใช้งาน " +
        bs.totalQuestions +
        " ข้อ • ชุดละ 30 ข้อ (100 คะแนน / 90 นาที)";
    }

    // Active attempt banner
    const activeBanner = document.getElementById("active-attempt-banner");
    if (state.activeAttempt && state.activeAttempt.remainingSeconds > 0) {
      const remMin = Math.ceil(state.activeAttempt.remainingSeconds / 60);
      document.getElementById("active-attempt-desc").textContent =
        "โหมด: " +
        formatExamModeLabel(state.activeAttempt.examMode) +
        " • เหลือเวลาทำข้อสอบอีกประมาณ " +
        remMin +
        " นาที";
      activeBanner.classList.remove("hidden");
    } else {
      activeBanner.classList.add("hidden");
    }

    render20ChaptersMatrix();
    renderAttemptsHistory();
  }

  function render20ChaptersMatrix() {
    const container = document.getElementById("chapters-accuracy-container");
    const groups = window.APP_CONFIG.GROUPS || [];
    const defaultChapters = window.APP_CONFIG.CHAPTERS || [];

    const statByNo = {};
    state.chapterStats.forEach(function (c) {
      statByNo[c.chapterNo] = c;
    });

    let html = "";
    groups.forEach(function (grp) {
      const grpChapters = defaultChapters.filter(function (c) {
        return c.groupNo === grp.groupNo;
      });
      html += '<div class="group-block">';
      html +=
        '<div class="group-heading"><span>กลุ่มที่ ' +
        grp.groupNo +
        ": " +
        escapeHtml(grp.name) +
        "</span><span>โควตา " +
        escapeHtml(grp.quotaDesc) +
        "</span></div>";

      grpChapters.forEach(function (ch) {
        const st = statByNo[ch.no] || { total: 0, correct: 0, accuracy: null };
        const hasDone = st.total > 0;
        const pct = hasDone ? st.accuracy : 0;
        let barColor = "hsl(215, 16%, 75%)";
        if (hasDone) {
          if (pct >= 75) barColor = "hsl(152, 68%, 32%)";
          else if (pct >= 50) barColor = "hsl(36, 90%, 44%)";
          else barColor = "hsl(0, 72%, 48%)";
        }
        html +=
          '<div class="chapter-row">' +
          "<div><strong>บทที่ " +
          ch.no +
          ".</strong> " +
          escapeHtml(ch.name) +
          "</div>" +
          '<div style="font-size:13px; color: var(--ink-muted); text-align:right;">' +
          (hasDone ? "ถูก " + st.correct + "/" + st.total + " ข้อ" : "ยังไม่เคยเจอ") +
          "</div>" +
          '<div class="acc-bar-wrap">' +
          '<div class="acc-track"><div class="acc-fill" style="width:' +
          (hasDone ? pct : 0) +
          "%; background:" +
          barColor +
          ';"></div></div>' +
          '<span class="acc-val">' +
          (hasDone ? pct.toFixed(0) + "%" : "—") +
          "</span>" +
          "</div>" +
          "</div>";
      });
      html += "</div>";
    });

    container.innerHTML = html;
  }

  function renderAttemptsHistory() {
    const container = document.getElementById("attempts-history-container");
    if (!state.attempts || state.attempts.length === 0) {
      container.innerHTML =
        '<div style="text-align:center; padding: 36px 16px; color: var(--ink-muted);">ยังไม่มีประวัติการทำข้อสอบ กดปุ่ม <strong>“เริ่มจับเวลาทำข้อสอบ”</strong> ทางด้านซ้ายเพื่อเริ่มฝึกชุดแรกได้เลย</div>';
      return;
    }

    let html = "";
    state.attempts.forEach(function (att) {
      const statusBadge =
        att.status === "TIMEOUT_SUBMITTED"
          ? '<span style="font-size:12px; color: var(--status-warn); font-weight:600;">(ครบเวลา 90 นาที)</span>'
          : "";
      html +=
        '<div class="attempt-item">' +
        "<div>" +
        '<div style="font-weight:700; font-size:15px;">' +
        escapeHtml(formatExamModeLabel(att.examMode)) +
        " " +
        statusBadge +
        "</div>" +
        '<div style="font-size:13px; color: var(--ink-secondary); margin-top:2px;">ส่งเมื่อ ' +
        escapeHtml(att.submittedAt) +
        " • เวลาที่ใช้ " +
        escapeHtml(att.durationDisplay) +
        "</div>" +
        '<div style="font-size:12.5px; color: var(--ink-muted); margin-top:4px;">ปรนัย ' +
        att.mcScore +
        "/75 • เติมคำ " +
        att.numScore +
        "/25</div>" +
        "</div>" +
        '<div style="display:flex; align-items:center; gap:14px;">' +
        '<div class="attempt-score-badge">' +
        att.totalScore +
        '<span style="font-size:13px; font-weight:500; color:var(--ink-muted);">/100</span></div>' +
        '<button type="button" class="btn btn-secondary btn-sm btn-open-review" data-attempt-id="' +
        escapeHtml(att.attemptId) +
        '">ดูใบตรวจ &amp; ภาพเฉลย</button>' +
        "</div>" +
        "</div>";
    });
    container.innerHTML = html;

    container.querySelectorAll(".btn-open-review").forEach(function (btn) {
      btn.addEventListener("click", function () {
        loadPastAttemptReview(btn.getAttribute("data-attempt-id"));
      });
    });
  }

  function getSelectedExamMode() {
    const mainRadio = document.querySelector('input[name="exam_mode_main"]:checked');
    if (!mainRadio || mainRadio.value === "NEW") {
      return "NEW_ONLY";
    }
    const subRadio = document.querySelector('input[name="exam_mode_sub"]:checked');
    return subRadio ? subRadio.value : "MIXED_IN_2560";
  }

  /* ==========================================================================
     5. Full-Screen Exam Engine (90-Min Timer, Auto-Save, _ _ _ _ . _ _)
     ========================================================================== */

  async function startOrResumeExam(forceNew) {
    if (!state.isRegistered) {
      openProfileModal(true);
      return;
    }

    const startBtn = document.getElementById("btn-start-exam");
    const resumeBtn = document.getElementById("btn-resume-exam");
    startBtn.disabled = true;
    if (resumeBtn) resumeBtn.disabled = true;
    const origText = startBtn.textContent;
    startBtn.textContent = "กำลังจัดชุดข้อสอบ 30 ข้อ...";

    try {
      const mode = getSelectedExamMode();
      const res = await callApi("startExam", {
        sessionToken: state.sessionToken,
        examMode: mode,
        forceNew: Boolean(forceNew),
      });
      launchExamSession({
        isDemo: false,
        attemptId: res.attemptId,
        examMode: res.examMode,
        questions: res.questions || [],
        remainingSeconds: res.remainingSeconds || window.APP_CONFIG.EXAM_DURATION_SECONDS,
        resumed: Boolean(res.resumed),
      });
    } catch (err) {
      showToast(err.message, "danger");
    } finally {
      startBtn.disabled = false;
      if (resumeBtn) resumeBtn.disabled = false;
      startBtn.textContent = origText;
    }
  }

  function launchUiDemoMode() {
    launchExamSession({
      isDemo: true,
      attemptId: "DEMO_SAFARI_PREVIEW",
      examMode: "NEW_ONLY",
      questions: window.APP_CONFIG.UI_DEMO_QUESTIONS || [],
      remainingSeconds: 90 * 60,
      resumed: false,
    });
  }

  function launchExamSession(opts) {
    stopExamTimer();

    state.exam.isDemo = Boolean(opts.isDemo);
    state.exam.attemptId = opts.attemptId;
    state.exam.examMode = opts.examMode;
    state.exam.questions = opts.questions;
    state.exam.currentIndex = 0;
    state.exam.answers = {};
    state.exam.flags = {};
    state.exam.visited = {};
    state.exam.warned15 = opts.remainingSeconds <= 15 * 60;
    state.exam.warned5 = opts.remainingSeconds <= 5 * 60;
    state.exam.isSubmitting = false;
    state.exam.deadlineMs = Date.now() + opts.remainingSeconds * 1000;

    // กู้คืนคำตอบชั่วคราวจาก localStorage (ป้องกันเน็ตหลุดหรือปิดแท็บ Safari)
    try {
      const savedRaw = localStorage.getItem(STORAGE_KEYS.EXAM_PREFIX + opts.attemptId);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        if (parsed && typeof parsed === "object") {
          state.exam.answers = parsed.answers || {};
          state.exam.flags = parsed.flags || {};
          state.exam.visited = parsed.visited || {};
          if (
            typeof parsed.currentIndex === "number" &&
            parsed.currentIndex >= 0 &&
            parsed.currentIndex < state.exam.questions.length
          ) {
            state.exam.currentIndex = parsed.currentIndex;
          }
        }
      }
    } catch (_) {}

    if (state.exam.questions[state.exam.currentIndex]) {
      state.exam.visited[state.exam.questions[state.exam.currentIndex].questionId] = true;
    }

    document.getElementById("demo-exam-banner").classList.toggle("hidden", !state.exam.isDemo);

    showView("view-exam");
    renderCurrentQuestion();
    renderExamPalettes();
    updateExamTimerTick();
    state.exam.timerInterval = setInterval(updateExamTimerTick, 500);

    if (opts.resumed) {
      showToast("กู้คืนกระดาษคำตอบและเวลาที่เหลือเรียบร้อยแล้ว");
    }
  }

  function persistLocalExamProgress() {
    if (!state.exam.attemptId) return;
    try {
      localStorage.setItem(
        STORAGE_KEYS.EXAM_PREFIX + state.exam.attemptId,
        JSON.stringify({
          answers: state.exam.answers,
          flags: state.exam.flags,
          visited: state.exam.visited || {},
          currentIndex: state.exam.currentIndex,
          savedAt: Date.now(),
        })
      );
    } catch (_) {}
  }

  function stopExamTimer() {
    if (state.exam.timerInterval) {
      clearInterval(state.exam.timerInterval);
      state.exam.timerInterval = null;
    }
  }

  function updateExamTimerTick() {
    const remSec = Math.max(0, Math.ceil((state.exam.deadlineMs - Date.now()) / 1000));
    const mm = String(Math.floor(remSec / 60)).padStart(2, "0");
    const ss = String(remSec % 60).padStart(2, "0");

    const display = document.getElementById("exam-timer-display");
    const box = document.getElementById("exam-timer-box");
    if (display) display.textContent = mm + ":" + ss;

    if (box) {
      box.classList.toggle("warn-5", remSec <= 300);
      box.classList.toggle("warn-15", remSec > 300 && remSec <= 900);
    }

    if (remSec <= 900 && remSec > 300 && !state.exam.warned15) {
      state.exam.warned15 = true;
      showToast("แจ้งเตือนเวลา: เหลือเวลาทำข้อสอบอีก 15 นาที", "warn", 6500);
    }
    if (remSec <= 300 && remSec > 0 && !state.exam.warned5) {
      state.exam.warned5 = true;
      showToast("แจ้งเตือนด่วน: เหลือเวลา 5 นาทีสุดท้าย กรุณาตรวจสอบกระดาษคำตอบ", "danger", 7500);
    }

    if (remSec <= 0 && !state.exam.isSubmitting) {
      stopExamTimer();
      if (state.exam.isDemo) {
        showToast("ครบกำหนดเวลา 90 นาทีแล้ว (โหมดจำลอง UI)", "warn");
      } else {
        showToast("หมดเวลา 90 นาทีแล้ว! ระบบกำลังล็อกกระดาษคำตอบและส่งตรวจทันที", "danger", 8000);
        submitExamPaper(true);
      }
    }
  }

  function renderCurrentQuestion() {
    const qs = state.exam.questions;
    if (!qs || qs.length === 0) return;
    const idx = state.exam.currentIndex;
    const q = qs[idx];
    if (!state.exam.visited) state.exam.visited = {};
    state.exam.visited[q.questionId] = true;

    document.getElementById("q-current-pill").textContent =
      "ข้อที่ " + q.seqNo + " / " + (state.exam.isDemo ? "30 (จำลอง)" : qs.length);

    document.getElementById("q-part-label").textContent =
      q.questionType === "MC"
        ? "ตอนที่ 1 : ปรนัย 5 ตัวเลือก (ข้อละ 3 คะแนน)"
        : "ตอนที่ 2 : อัตนัยเติมคำตอบตัวเลข (ข้อละ 5 คะแนน)";

    // Flag button
    const flagBtn = document.getElementById("btn-toggle-flag");
    const isFlagged = Boolean(state.exam.flags[q.questionId]);
    flagBtn.classList.toggle("flagged", isFlagged);
    flagBtn.textContent = isFlagged ? "ติดธงทบทวนแล้ว" : "ติดธงทบทวน";

    // Stem with KaTeX
    setMathText(document.getElementById("q-stem-text"), q.questionText);

    // Figure
    const figBox = document.getElementById("q-figure-box");
    const figImg = document.getElementById("q-figure-img");
    if (q.questionImageUrl) {
      figImg.src = q.questionImageUrl;
      figBox.classList.remove("hidden");
    } else {
      figImg.src = "";
      figBox.classList.add("hidden");
    }

    const mcContainer = document.getElementById("q-mc-container");
    const numContainer = document.getElementById("q-num-container");
    const clearMcBtn = document.getElementById("btn-clear-mc");

    if (q.questionType === "MC") {
      mcContainer.classList.remove("hidden");
      numContainer.classList.add("hidden");
      clearMcBtn.classList.remove("hidden");
      renderMcChoices(q);
    } else {
      mcContainer.classList.add("hidden");
      numContainer.classList.remove("hidden");
      clearMcBtn.classList.add("hidden");
      renderNumAnswerBox(q);
    }

    document.getElementById("btn-prev-q").disabled = idx === 0;
    const nextBtn = document.getElementById("btn-next-q");
    if (idx === qs.length - 1) {
      nextBtn.textContent = "ตรวจทานเพื่อส่งข้อสอบ";
    } else {
      nextBtn.textContent = "ข้อถัดไป →";
    }

    updateProgressCounter();
    persistLocalExamProgress();
  }

  function renderMcChoices(q) {
    const mcContainer = document.getElementById("q-mc-container");
    const selectedVal = state.exam.answers[q.questionId] || "";
    mcContainer.innerHTML = "";

    (q.choices || []).forEach(function (choiceText, cIdx) {
      const choiceKey = String(cIdx + 1);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-card" + (selectedVal === choiceKey ? " selected" : "");

      const badge = document.createElement("span");
      badge.className = "choice-index";
      badge.textContent = choiceKey;

      const content = document.createElement("span");
      content.className = "choice-content";
      setMathText(content, choiceText);

      btn.appendChild(badge);
      btn.appendChild(content);

      btn.addEventListener("click", function () {
        state.exam.answers[q.questionId] = choiceKey;
        renderMcChoices(q);
        renderExamPalettes();
        updateProgressCounter();
        persistLocalExamProgress();
      });

      mcContainer.appendChild(btn);
    });
  }

  /* ==========================================================================
     6. Numeric Input Widget (_ _ _ _ . _ _) Synchronization
     ========================================================================== */

  function normalizeNumberTo6Digits(rawVal) {
    const cleaned = String(rawVal || "").replace(/,/g, "").trim();
    if (cleaned === "") return "";
    const num = Number(cleaned);
    if (isNaN(num) || num < 0) return "";
    const clamped = Math.min(9999.99, Math.round(num * 100) / 100);
    const parts = clamped.toFixed(2).split(".");
    return parts[0].padStart(4, "0") + "." + parts[1];
  }

  function renderNumAnswerBox(q) {
    const saved = state.exam.answers[q.questionId] || "";
    const quickInput = document.getElementById("input-num-quick");
    const codePreview = document.getElementById("num-formatted-code");

    if (saved && /^\d{4}\.\d{2}$/.test(saved)) {
      const digitsOnly = saved.replace(".", "");
      for (let i = 0; i < 6; i++) {
        document.getElementById("digit-" + i).value = digitsOnly[i] || "";
      }
      quickInput.value = String(Number(saved));
      codePreview.textContent = saved;
    } else {
      for (let i = 0; i < 6; i++) {
        document.getElementById("digit-" + i).value = "";
      }
      quickInput.value = "";
      codePreview.textContent = "ยังไม่ได้ระบุคำตอบ";
    }
  }

  function syncFromDigitCells() {
    const q = state.exam.questions[state.exam.currentIndex];
    if (!q || q.questionType !== "NUM") return;

    const vals = [];
    let anyFilled = false;
    for (let i = 0; i < 6; i++) {
      const ch = document.getElementById("digit-" + i).value.replace(/\D/g, "").slice(0, 1);
      document.getElementById("digit-" + i).value = ch;
      if (ch !== "") anyFilled = true;
      vals.push(ch);
    }

    const codePreview = document.getElementById("num-formatted-code");
    const quickInput = document.getElementById("input-num-quick");

    if (!anyFilled) {
      delete state.exam.answers[q.questionId];
      codePreview.textContent = "ยังไม่ได้ระบุคำตอบ";
      quickInput.value = "";
    } else {
      const padded = vals.map(function (v) {
        return v === "" ? "0" : v;
      });
      const formatted = padded.slice(0, 4).join("") + "." + padded.slice(4, 6).join("");
      state.exam.answers[q.questionId] = formatted;
      codePreview.textContent = formatted;
      quickInput.value = String(Number(formatted));
    }

    renderExamPalettes();
    updateProgressCounter();
    persistLocalExamProgress();
  }

  function syncFromQuickNumberInput(fillCellsImmediately) {
    const q = state.exam.questions[state.exam.currentIndex];
    if (!q || q.questionType !== "NUM") return;

    const quickInput = document.getElementById("input-num-quick");
    const codePreview = document.getElementById("num-formatted-code");
    const raw = quickInput.value.replace(/[^0-9.]/g, "");

    if (raw.trim() === "") {
      delete state.exam.answers[q.questionId];
      for (let i = 0; i < 6; i++) {
        document.getElementById("digit-" + i).value = "";
      }
      codePreview.textContent = "ยังไม่ได้ระบุคำตอบ";
    } else {
      const formatted = normalizeNumberTo6Digits(raw);
      if (formatted) {
        state.exam.answers[q.questionId] = formatted;
        codePreview.textContent = formatted;
        const digitsOnly = formatted.replace(".", "");
        for (let i = 0; i < 6; i++) {
          document.getElementById("digit-" + i).value = digitsOnly[i];
        }
        if (fillCellsImmediately) {
          quickInput.value = String(Number(formatted));
        }
      }
    }

    renderExamPalettes();
    updateProgressCounter();
    persistLocalExamProgress();
  }

  function computeQuestionStatuses() {
    const qs = state.exam.questions || [];
    const visited = state.exam.visited || {};
    let highestAnsweredIdx = -1;
    qs.forEach(function (q, idx) {
      if (state.exam.answers[q.questionId]) {
        highestAnsweredIdx = idx;
      }
    });

    let answeredCount = 0;
    const skippedSeqs = [];
    const statuses = qs.map(function (q, idx) {
      const ans = state.exam.answers[q.questionId] || "";
      const isAns = Boolean(ans);
      const isCur = idx === state.exam.currentIndex;
      const isFlag = Boolean(state.exam.flags[q.questionId]);
      if (isAns) answeredCount++;

      // ข้อที่ข้ามมา: ยังไม่ได้ตอบ ไม่ใช่ข้อที่กำลังเปิดดูอยู่ และ (เคยเปิดผ่านแล้ว หรือ อยู่ก่อนหน้าข้อที่ตอบไปแล้ว)
      const isSkipped = !isAns && !isCur && (Boolean(visited[q.questionId]) || idx < highestAnsweredIdx);
      if (isSkipped) {
        skippedSeqs.push(q.seqNo);
      }
      return { q: q, idx: idx, ans: ans, isAns: isAns, isCur: isCur, isFlag: isFlag, isSkipped: isSkipped };
    });

    return {
      statuses: statuses,
      answeredCount: answeredCount,
      unansweredCount: qs.length - answeredCount,
      skippedSeqs: skippedSeqs,
    };
  }

  function jumpToNextUnanswered() {
    const info = computeQuestionStatuses();
    const list = info.statuses;
    if (list.length === 0) return;
    if (info.unansweredCount === 0) {
      showToast("คุณตอบครบทั้ง " + list.length + " ข้อเรียบร้อยแล้ว! สามารถตรวจทานหรือกดส่งข้อสอบได้เลย");
      return;
    }

    const cur = state.exam.currentIndex;
    // ให้ความสำคัญกับการกระโดดไปเก็บ "ข้อที่ข้ามมา" ก่อน หากไม่มีจึงไปข้อถัดไปที่ยังไม่ตอบ
    let targetIdx = -1;
    for (let step = 1; step <= list.length; step++) {
      const i = (cur + step) % list.length;
      if (list[i].isSkipped) {
        targetIdx = i;
        break;
      }
    }
    if (targetIdx === -1) {
      for (let step = 1; step <= list.length; step++) {
        const i = (cur + step) % list.length;
        if (!list[i].isAns) {
          targetIdx = i;
          break;
        }
      }
    }

    if (targetIdx !== -1) {
      state.exam.currentIndex = targetIdx;
      renderCurrentQuestion();
      renderExamPalettes();
      document.getElementById("modal-mobile-palette").classList.add("hidden");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function renderExamPalettes() {
    const info = computeQuestionStatuses();
    const containers = [
      { mc: document.getElementById("palette-grid-mc"), num: document.getElementById("palette-grid-num"), closeModal: false },
      { mc: document.getElementById("mobile-palette-mc"), num: document.getElementById("mobile-palette-num"), closeModal: true },
    ];

    // อัปเดตตัวเลขสรุปในแถบด้านข้างทั้ง Desktop/iPad และ Mobile Drawer
    ["side", "mob"].forEach(function (prefix) {
      const ansEl = document.getElementById(prefix + "-count-answered");
      const skipEl = document.getElementById(prefix + "-count-skipped");
      const leftEl = document.getElementById(prefix + "-count-unanswered");
      const alertBox = document.getElementById(prefix + "-skipped-alert");
      const alertTxt = document.getElementById(prefix + "-skipped-text");

      if (ansEl) ansEl.textContent = String(info.answeredCount);
      if (skipEl) skipEl.textContent = String(info.skippedSeqs.length);
      if (leftEl) leftEl.textContent = String(info.unansweredCount);

      if (alertBox && alertTxt) {
        if (info.skippedSeqs.length > 0) {
          const previewList =
            info.skippedSeqs.length <= 10
              ? info.skippedSeqs.join(", ")
              : info.skippedSeqs.slice(0, 10).join(", ") + " ฯลฯ";
          alertTxt.innerHTML =
            "<strong>ข้อที่ข้ามมายังไม่ได้ตอบ:</strong> ข้อ " + escapeHtml(previewList);
          alertBox.classList.remove("hidden");
        } else {
          alertBox.classList.add("hidden");
        }
      }
    });

    containers.forEach(function (pair) {
      if (!pair.mc || !pair.num) return;
      pair.mc.innerHTML = "";
      pair.num.innerHTML = "";

      info.statuses.forEach(function (st) {
        const q = st.q;
        const btn = document.createElement("button");
        btn.type = "button";

        btn.className =
          "pal-btn" +
          (st.isAns ? " answered" : st.isSkipped ? " skipped" : "") +
          (st.isCur ? " current" : "") +
          (st.isFlag ? " flagged" : "");

        let subLabel = "—";
        if (st.isAns) {
          subLabel = q.questionType === "MC" ? "ตอบ (" + st.ans + ")" : "✓ ตอบ";
        } else if (st.isSkipped) {
          subLabel = "ข้าม";
        } else if (st.isCur) {
          subLabel = "ทำอยู่";
        }

        btn.innerHTML =
          '<span class="pal-btn-seq">' +
          escapeHtml(String(q.seqNo)) +
          "</span>" +
          '<span class="pal-btn-sub">' +
          escapeHtml(subLabel) +
          "</span>";

        btn.addEventListener("click", function () {
          state.exam.currentIndex = st.idx;
          renderCurrentQuestion();
          renderExamPalettes();
          if (pair.closeModal) {
            document.getElementById("modal-mobile-palette").classList.add("hidden");
          }
          window.scrollTo({ top: 0, behavior: "smooth" });
        });

        if (q.questionType === "MC") pair.mc.appendChild(btn);
        else pair.num.appendChild(btn);
      });
    });

    updateProgressCounter();
  }

  function updateProgressCounter() {
    const info = computeQuestionStatuses();
    const total = (state.exam.questions || []).length;
    let txt = "ตอบแล้ว " + info.answeredCount + "/" + total;
    if (info.skippedSeqs.length > 0) {
      txt += " • ข้าม " + info.skippedSeqs.length + " ข้อ";
    }
    document.getElementById("exam-progress-text").textContent = txt;

    const floatBadge = document.getElementById("floating-unanswered-badge");
    if (floatBadge) {
      floatBadge.textContent = info.answeredCount + "/" + total;
    }
    const mobBtn = document.getElementById("btn-open-mobile-palette");
    if (mobBtn) {
      mobBtn.textContent =
        info.skippedSeqs.length > 0
          ? "เช็กข้อสอบ (ข้าม " + info.skippedSeqs.length + ")"
          : "เช็กข้อสอบ 1–30";
    }
  }

  function openConfirmSubmitModal() {
    if (state.exam.isDemo) {
      showToast("โหมดจำลอง UI ไม่มีเฉลยเก็บไว้บน GitHub กรุณาเชื่อม Google Apps Script เพื่อส่งตรวจจริง", "warn", 5500);
      return;
    }

    const qs = state.exam.questions || [];
    let answered = 0;
    let flagged = 0;
    const missingSeqs = [];
    qs.forEach(function (q) {
      if (state.exam.answers[q.questionId]) answered++;
      else missingSeqs.push(q.seqNo);
      if (state.exam.flags[q.questionId]) flagged++;
    });
    const unanswered = qs.length - answered;

    let msg = "คุณตอบข้อสอบไปแล้ว " + answered + " ข้อ จากทั้งหมด " + qs.length + " ข้อ";
    if (unanswered > 0) {
      msg += " (ยังไม่ได้ตอบอีก " + unanswered + " ข้อ ได้แก่ ข้อ " + missingSeqs.join(", ") + ")";
    }
    if (flagged > 0) {
      msg += " และมีข้อที่ติดธงทบทวนไว้ " + flagged + " ข้อ";
    }
    msg += " — เมื่อกดยืนยันส่งแล้วจะไม่สามารถกลับมาแก้ไขคำตอบได้อีก ต้องการส่งข้อสอบเพื่อตรวจคะแนนทันทีหรือไม่?";

    document.getElementById("confirm-submit-summary").textContent = msg;
    document.getElementById("modal-confirm-submit").classList.remove("hidden");
  }

  async function submitExamPaper(isTimeout) {
    if (state.exam.isSubmitting) return;
    state.exam.isSubmitting = true;
    stopExamTimer();
    document.getElementById("modal-confirm-submit").classList.add("hidden");

    const topSubmitBtn = document.getElementById("btn-submit-exam-top");
    topSubmitBtn.disabled = true;
    topSubmitBtn.textContent = "กำลังตรวจให้คะแนน...";

    try {
      const res = await callApi("submitExam", {
        sessionToken: state.sessionToken,
        attemptId: state.exam.attemptId,
        answers: state.exam.answers,
        isTimeout: Boolean(isTimeout),
      });

      // ลบ cache ชั่วคราวหลังส่งสำเร็จ
      localStorage.removeItem(STORAGE_KEYS.EXAM_PREFIX + state.exam.attemptId);

      if (res.portalUpdate) {
        applyPortalPayload(res.portalUpdate);
      }
      openReviewScreen(res);
    } catch (err) {
      state.exam.isSubmitting = false;
      showToast("ส่งกระดาษคำตอบไม่สำเร็จ: " + err.message + " (คำตอบยังถูกบันทึกไว้ กดส่งอีกครั้งได้)", "danger", 8000);
    } finally {
      topSubmitBtn.disabled = false;
      topSubmitBtn.textContent = "ส่งข้อสอบ";
    }
  }

  /* ==========================================================================
     7. Score Report & Lazy-Loaded Handwritten Solution Images
     ========================================================================== */

  async function loadPastAttemptReview(attemptId) {
    if (!attemptId) return;
    showToast("กำลังดึงใบตรวจและวิธีทำเฉลย...");
    try {
      const res = await callApi("getAttemptReview", {
        sessionToken: state.sessionToken,
        attemptId: attemptId,
      });
      openReviewScreen(res);
    } catch (err) {
      showToast(err.message, "danger");
    }
  }

  function openReviewScreen(reviewPayload) {
    state.review.summary = reviewPayload.summary;
    state.review.chapterBreakdown = reviewPayload.chapterBreakdown || [];
    state.review.items = reviewPayload.items || [];
    state.review.solutionImages = {};
    state.review.filter = "ALL";

    const s = state.review.summary;
    document.getElementById("review-total-score").textContent = String(s.totalScore);
    document.getElementById("review-headline").textContent =
      s.status === "TIMEOUT_SUBMITTED"
        ? "หมดเวลา 90 นาที — สรุปผลคะแนนสอบของคุณ"
        : "ส่งข้อสอบสำเร็จ — สรุปผลคะแนนสอบของคุณ";
    document.getElementById("review-submeta").textContent =
      "โหมด: " + formatExamModeLabel(s.examMode) + " • ส่งเมื่อ " + s.submittedAt;
    document.getElementById("review-mc-score").textContent = s.mcScore + " / 75";
    document.getElementById("review-num-score").textContent = s.numScore + " / 25";
    document.getElementById("review-duration").textContent = s.durationDisplay;
    document.getElementById("review-weak-chapters").textContent =
      "บทที่ควรทบทวนในชุดนี้: " + (s.weakChapters || "—");

    // Chapter breakdown cards
    const cbBox = document.getElementById("review-chapter-breakdown");
    cbBox.innerHTML = state.review.chapterBreakdown
      .map(function (c) {
        const full = c.correct === c.total;
        return (
          '<div style="padding:10px 14px; border-radius:10px; border:1px solid var(--border-subtle); background:' +
          (full ? "var(--status-success-bg)" : "var(--bg-elevated)") +
          '; display:flex; justify-content:space-between; align-items:center; font-size:14px;">' +
          "<span><strong>บทที่ " +
          c.chapterNo +
          "</strong> " +
          escapeHtml(c.chapterName) +
          "</span>" +
          '<strong style="font-family:var(--font-mono); color:' +
          (full ? "var(--status-success)" : "var(--ink-primary)") +
          ';">' +
          c.correct +
          "/" +
          c.total +
          "</strong></div>"
        );
      })
      .join("");

    // Reset filter buttons
    document.querySelectorAll(".filter-pill").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-filter") === "ALL");
    });

    renderReviewItems();
    showView("view-review");

    // โหลดภาพวิธีทำเฉลยลายมือจาก Google Drive เป็นชุดละ 6 ข้ออย่างลื่นไหล
    fetchAllSolutionImagesInBatches(s.attemptId, state.review.items);
  }

  function renderReviewItems() {
    const container = document.getElementById("review-items-container");
    container.innerHTML = "";

    const filtered = state.review.items.filter(function (it) {
      if (state.review.filter === "WRONG") return !it.isCorrect;
      if (state.review.filter === "CORRECT") return it.isCorrect;
      return true;
    });

    if (filtered.length === 0) {
      container.innerHTML =
        '<div class="card" style="text-align:center; color:var(--ink-muted);">ไม่มีข้อสอบในหมวดตัวกรองนี้</div>';
      return;
    }

    filtered.forEach(function (item) {
      const card = document.createElement("article");
      card.className = "review-card";

      const head = document.createElement("div");
      head.className = "q-meta-bar";
      head.innerHTML =
        '<div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">' +
        '<span class="q-num-pill">ข้อที่ ' +
        item.seqNo +
        "</span>" +
        '<span style="font-size:13.5px; font-weight:600; color:var(--brand-blue); background:var(--brand-blue-soft); padding:4px 10px; border-radius:6px;">บทที่ ' +
        item.chapterNo +
        " : " +
        escapeHtml(item.chapterName) +
        "</span>" +
        '<span style="font-size:12.5px; color:var(--ink-muted);">ปี ' +
        item.yearBE +
        " (" +
        escapeHtml(item.questionId) +
        ")</span>" +
        "</div>" +
        '<span class="' +
        (item.isCorrect ? "review-badge-correct" : "review-badge-wrong") +
        '">' +
        (item.isCorrect
          ? "✓ ตอบถูก (+" + item.scoreEarned + " คะแนน)"
          : item.studentAnswer
          ? "✗ ตอบผิด (0 คะแนน)"
          : "— ไม่ได้ตอบ (0 คะแนน)") +
        "</span>";
      card.appendChild(head);

      const stem = document.createElement("div");
      stem.className = "q-stem";
      setMathText(stem, item.questionText);
      card.appendChild(stem);

      if (item.questionImageUrl) {
        const fig = document.createElement("div");
        fig.className = "q-figure";
        const img = document.createElement("img");
        img.src = item.questionImageUrl;
        img.alt = "ภาพประกอบโจทย์ " + item.questionId;
        img.addEventListener("click", function () {
          openLightbox(item.questionImageUrl);
        });
        fig.appendChild(img);
        card.appendChild(fig);
      }

      if (item.questionType === "MC") {
        const choiceBox = document.createElement("div");
        (item.choices || []).forEach(function (chText, idx) {
          const key = String(idx + 1);
          const isRight = key === String(item.correctAnswer);
          const isPicked = key === String(item.studentAnswer);
          const row = document.createElement("div");
          row.className =
            "review-choice" +
            (isRight ? " is-correct" : isPicked && !isRight ? " is-student-wrong" : "");

          const tag = document.createElement("strong");
          tag.style.fontFamily = "var(--font-mono)";
          tag.textContent = "(" + key + ")";

          const bodySpan = document.createElement("span");
          bodySpan.style.flex = "1";
          setMathText(bodySpan, chText);

          const suffix = document.createElement("span");
          suffix.style.fontSize = "13px";
          suffix.style.fontWeight = "700";
          if (isRight && isPicked) suffix.textContent = "✓ คำตอบของคุณ (ถูกต้อง)";
          else if (isRight) suffix.textContent = "✓ คำตอบที่ถูกต้อง";
          else if (isPicked) suffix.textContent = "✗ คำตอบที่คุณเลือก";

          row.appendChild(tag);
          row.appendChild(bodySpan);
          row.appendChild(suffix);
          choiceBox.appendChild(row);
        });
        card.appendChild(choiceBox);
      } else {
        const numSummary = document.createElement("div");
        numSummary.style.cssText =
          "display:flex; gap:18px; flex-wrap:wrap; padding:14px 16px; border-radius:10px; background:var(--bg-subtle); font-size:15px;";
        numSummary.innerHTML =
          "<div>คำตอบของคุณ: <strong style='font-family:var(--font-mono);'>" +
          escapeHtml(item.studentAnswer || "ไม่ได้ตอบ") +
          "</strong></div>" +
          "<div>เฉลยที่ถูกต้อง: <strong style='font-family:var(--font-mono); color:var(--status-success);'>" +
          escapeHtml(item.correctAnswer) +
          "</strong></div>";
        card.appendChild(numSummary);
      }

      // กล่องแสดงคำอธิบายเสริม & ภาพวิธีทำเฉลยลายมือจาก Google Drive
      if (item.hasSolutionImage || item.solutionNote) {
        const solBox = document.createElement("div");
        solBox.className = "solution-box";

        const solTitle = document.createElement("div");
        solTitle.style.cssText = "font-weight:700; font-size:14.5px; margin-bottom:10px; color:var(--brand-navy);";
        solTitle.textContent = "วิธีทำและเฉลยละเอียด (แตะที่รูปเพื่อขยายเต็มจอ)";
        solBox.appendChild(solTitle);

        if (item.solutionNote) {
          const noteDiv = document.createElement("div");
          noteDiv.className = "solution-note-alert";
          setMathText(noteDiv, item.solutionNote);
          solBox.appendChild(noteDiv);
        }

        if (item.hasSolutionImage) {
          const imgWrap = document.createElement("div");
          imgWrap.className = "solution-img-wrap";
          imgWrap.id = "sol-img-slot-" + item.questionId;

          const loadedUri = state.review.solutionImages[item.questionId];
          if (loadedUri) {
            injectSolutionImageElement(imgWrap, loadedUri, item.questionId);
          } else {
            imgWrap.innerHTML =
              '<span style="font-size:13.5px; color:var(--ink-muted);">กำลังดึงภาพวิธีทำเฉลยลายมือจาก Google Drive...</span>';
          }
          solBox.appendChild(imgWrap);
        }

        card.appendChild(solBox);
      }

      container.appendChild(card);
    });
  }

  function injectSolutionImageElement(slotEl, dataUri, qid) {
    if (!slotEl) return;
    if (!dataUri) {
      slotEl.innerHTML = '<span style="font-size:13px; color:var(--ink-muted);">ไม่พบไฟล์ภาพเฉลยของข้อนี้</span>';
      return;
    }
    slotEl.innerHTML = "";
    const img = document.createElement("img");
    img.src = dataUri;
    img.alt = "วิธีทำเฉลยข้อ " + qid;
    img.loading = "lazy";
    img.addEventListener("click", function () {
      openLightbox(dataUri);
    });
    slotEl.appendChild(img);
  }

  async function fetchAllSolutionImagesInBatches(attemptId, items) {
    const qids = items
      .filter(function (it) {
        return it.hasSolutionImage;
      })
      .map(function (it) {
        return it.questionId;
      });

    const batchSize = 6;
    for (let i = 0; i < qids.length; i += batchSize) {
      // หยุดดึงหากผู้ใช้สลับไปดูใบตรวจชุดอื่นแล้ว
      if (!state.review.summary || state.review.summary.attemptId !== attemptId) return;
      const slice = qids.slice(i, i + batchSize);
      try {
        const res = await callApi("getSolutionImages", {
          sessionToken: state.sessionToken,
          attemptId: attemptId,
          questionIds: slice,
        });
        const imgs = res.images || {};
        Object.keys(imgs).forEach(function (qid) {
          state.review.solutionImages[qid] = imgs[qid];
          const slot = document.getElementById("sol-img-slot-" + qid);
          if (slot) injectSolutionImageElement(slot, imgs[qid], qid);
        });
      } catch (_) {}
    }
  }

  /* ==========================================================================
     8. Physics Constants Modal & Teacher Setup Modal
     ========================================================================== */

  function populateConstantsModal() {
    const tbody = document.getElementById("constants-table-body");
    if (!tbody) return;
    tbody.innerHTML = "";
    (window.APP_CONFIG.PHYSICS_CONSTANTS || []).forEach(function (c) {
      const tr = document.createElement("tr");
      const tdName = document.createElement("td");
      tdName.textContent = c.name;
      const tdVal = document.createElement("td");
      tdVal.style.textAlign = "right";
      setMathText(tdVal, "$" + c.latex + "$");
      tr.appendChild(tdName);
      tr.appendChild(tdVal);
      tbody.appendChild(tr);
    });
  }

  function openTeacherSetupModal() {
    const { gasUrl, clientId } = getRuntimeConfig();
    document.getElementById("setup-gas-url").value = gasUrl;
    document.getElementById("setup-client-id").value = clientId;
    document.getElementById("setup-ping-result").textContent = "";
    document.getElementById("modal-teacher-setup").classList.remove("hidden");
  }

  async function testTeacherGasConnection() {
    const url = document.getElementById("setup-gas-url").value.trim();
    const out = document.getElementById("setup-ping-result");
    if (!url) {
      out.style.color = "var(--status-danger)";
      out.textContent = "กรุณาวางลิงก์ Google Apps Script Web App URL ก่อนกดทดสอบ";
      return;
    }
    out.style.color = "var(--ink-secondary)";
    out.textContent = "กำลังทดสอบเชื่อมต่อไปยัง Google Sheets...";
    try {
      const res = await callApi("ping", {}, url);
      out.style.color = "var(--status-success)";
      out.textContent =
        "✓ เชื่อมต่อสำเร็จ! พบคลังข้อสอบใน Google Sheets จำนวน " +
        res.questionBankCount +
        " ข้อ";
    } catch (err) {
      out.style.color = "var(--status-danger)";
      const testHref = escapeHtml(url + (url.indexOf("?") === -1 ? "?" : "&") + "action=ping");
      out.innerHTML =
        "✗ เชื่อมต่อไม่สำเร็จ (" +
        escapeHtml(err.message) +
        ")<br><span style='color:var(--ink-secondary); font-size:12.5px;'>สาเหตุที่พบบ่อย: (1) ตอน Deploy ยังไม่ได้เลือก <strong>ผู้ที่มีสิทธิ์เข้าถึง = ทุกคน (Anyone)</strong> หรือ (2) ลิงก์ไม่ลงท้ายด้วย <code>/exec</code> — " +
        "<a href='" +
        testHref +
        "' target='_blank' rel='noopener' style='color:var(--brand-blue); text-decoration:underline;'>แตะที่นี่เพื่อเปิดดูผลลัพธ์ตรงจาก Apps Script</a></span>";
    }
  }

  /* ==========================================================================
     9. Event Wiring & Session Auto-Restore on Boot
     ========================================================================== */

  function bindEvents() {
    // Login & Setup
    document.getElementById("form-preview-login").addEventListener("submit", handlePreviewEmailLogin);
    document.getElementById("btn-launch-ui-demo").addEventListener("click", launchUiDemoMode);
    document.getElementById("btn-open-setup").addEventListener("click", openTeacherSetupModal);
    document.getElementById("btn-open-setup-inline").addEventListener("click", openTeacherSetupModal);
    document.getElementById("btn-close-setup").addEventListener("click", function () {
      document.getElementById("modal-teacher-setup").classList.add("hidden");
    });
    document.getElementById("btn-test-connection").addEventListener("click", testTeacherGasConnection);

    document.getElementById("form-teacher-setup").addEventListener("submit", function (ev) {
      ev.preventDefault();
      const gasUrl = document.getElementById("setup-gas-url").value.trim();
      const cid = document.getElementById("setup-client-id").value.trim();
      if (gasUrl) localStorage.setItem(STORAGE_KEYS.GAS_URL_OVERRIDE, gasUrl);
      else localStorage.removeItem(STORAGE_KEYS.GAS_URL_OVERRIDE);

      if (cid) localStorage.setItem(STORAGE_KEYS.CLIENT_ID_OVERRIDE, cid);
      else localStorage.removeItem(STORAGE_KEYS.CLIENT_ID_OVERRIDE);

      document.getElementById("modal-teacher-setup").classList.add("hidden");
      refreshAuthScreenState();
      showToast("บันทึกการตั้งค่าการเชื่อมต่อเรียบร้อยแล้ว");
    });

    document.getElementById("btn-reset-setup").addEventListener("click", function () {
      localStorage.removeItem(STORAGE_KEYS.GAS_URL_OVERRIDE);
      localStorage.removeItem(STORAGE_KEYS.CLIENT_ID_OVERRIDE);
      document.getElementById("setup-gas-url").value = "";
      document.getElementById("setup-client-id").value = "";
      refreshAuthScreenState();
      showToast("ล้างค่าที่บันทึกไว้ในเบราว์เซอร์แล้ว");
    });

    // Profile & Logout
    document.getElementById("form-student-profile").addEventListener("submit", handleSaveProfileSubmit);
    document.getElementById("btn-edit-profile").addEventListener("click", function () {
      openProfileModal(false);
    });
    document.getElementById("btn-close-profile-modal").addEventListener("click", function () {
      document.getElementById("modal-profile").classList.add("hidden");
    });
    document.getElementById("btn-logout").addEventListener("click", handleLogout);

    // Portal Modes & Tabs
    document.querySelectorAll('input[name="exam_mode_main"]').forEach(function (radio) {
      radio.addEventListener("change", function () {
        const isMixed = radio.value === "MIXED" && radio.checked;
        document.getElementById("mode-card-new").classList.toggle("selected", !isMixed);
        document.getElementById("mode-card-mixed").classList.toggle("selected", isMixed);
        document.getElementById("mixed-suboptions").classList.toggle("hidden", !isMixed);
      });
    });

    document.getElementById("tab-btn-chapters").addEventListener("click", function () {
      document.getElementById("tab-btn-chapters").classList.add("active");
      document.getElementById("tab-btn-history").classList.remove("active");
      document.getElementById("tab-panel-chapters").classList.remove("hidden");
      document.getElementById("tab-panel-history").classList.add("hidden");
    });

    document.getElementById("tab-btn-history").addEventListener("click", function () {
      document.getElementById("tab-btn-history").classList.add("active");
      document.getElementById("tab-btn-chapters").classList.remove("active");
      document.getElementById("tab-panel-history").classList.remove("hidden");
      document.getElementById("tab-panel-chapters").classList.add("hidden");
    });

    document.getElementById("btn-start-exam").addEventListener("click", function () {
      startOrResumeExam(false);
    });
    document.getElementById("btn-resume-exam").addEventListener("click", function () {
      startOrResumeExam(false);
    });
    document.getElementById("btn-discard-and-new").addEventListener("click", function () {
      startOrResumeExam(true);
    });

    // Exam controls
    document.getElementById("btn-exit-demo").addEventListener("click", function () {
      stopExamTimer();
      showView("view-auth");
    });

    document.getElementById("btn-toggle-flag").addEventListener("click", function () {
      const q = state.exam.questions[state.exam.currentIndex];
      if (!q) return;
      if (state.exam.flags[q.questionId]) delete state.exam.flags[q.questionId];
      else state.exam.flags[q.questionId] = true;
      renderCurrentQuestion();
      renderExamPalettes();
    });

    document.getElementById("btn-clear-mc").addEventListener("click", function () {
      const q = state.exam.questions[state.exam.currentIndex];
      if (!q) return;
      delete state.exam.answers[q.questionId];
      renderCurrentQuestion();
      renderExamPalettes();
    });

    document.getElementById("btn-prev-q").addEventListener("click", function () {
      if (state.exam.currentIndex > 0) {
        state.exam.currentIndex -= 1;
        renderCurrentQuestion();
        renderExamPalettes();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });

    document.getElementById("btn-next-q").addEventListener("click", function () {
      if (state.exam.currentIndex < state.exam.questions.length - 1) {
        state.exam.currentIndex += 1;
        renderCurrentQuestion();
        renderExamPalettes();
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        openConfirmSubmitModal();
      }
    });

    // Numeric 6-digit boxes & quick input
    for (let i = 0; i < 6; i++) {
      const cell = document.getElementById("digit-" + i);
      cell.addEventListener("input", function () {
        const clean = cell.value.replace(/\D/g, "").slice(0, 1);
        cell.value = clean;
        syncFromDigitCells();
        if (clean !== "" && i < 5) {
          document.getElementById("digit-" + (i + 1)).focus();
          document.getElementById("digit-" + (i + 1)).select();
        }
      });
      cell.addEventListener("keydown", function (ev) {
        if (ev.key === "Backspace" && cell.value === "" && i > 0) {
          const prev = document.getElementById("digit-" + (i - 1));
          prev.focus();
          prev.value = "";
          syncFromDigitCells();
          ev.preventDefault();
        }
      });
    }

    const quickInput = document.getElementById("input-num-quick");
    quickInput.addEventListener("input", function () {
      syncFromQuickNumberInput(false);
    });
    quickInput.addEventListener("blur", function () {
      syncFromQuickNumberInput(true);
    });
    document.getElementById("btn-clear-num").addEventListener("click", function () {
      quickInput.value = "";
      syncFromQuickNumberInput(true);
    });

    // Modals (Constants, Mobile Palette, Confirm Submit, Lightbox)
    document.getElementById("btn-open-constants").addEventListener("click", function () {
      populateConstantsModal();
      document.getElementById("modal-constants").classList.remove("hidden");
    });
    document.getElementById("btn-close-constants").addEventListener("click", function () {
      document.getElementById("modal-constants").classList.add("hidden");
    });

    document.getElementById("btn-open-mobile-palette").addEventListener("click", function () {
      document.getElementById("modal-mobile-palette").classList.remove("hidden");
    });
    document.getElementById("btn-floating-side-drawer").addEventListener("click", function () {
      document.getElementById("modal-mobile-palette").classList.remove("hidden");
    });
    document.getElementById("btn-close-mobile-palette").addEventListener("click", function () {
      document.getElementById("modal-mobile-palette").classList.add("hidden");
    });
    document.getElementById("modal-mobile-palette").addEventListener("click", function (ev) {
      if (ev.target.id === "modal-mobile-palette") {
        document.getElementById("modal-mobile-palette").classList.add("hidden");
      }
    });
    document.getElementById("btn-jump-unanswered-side").addEventListener("click", jumpToNextUnanswered);
    document.getElementById("btn-jump-unanswered-mob").addEventListener("click", jumpToNextUnanswered);

    document.getElementById("btn-submit-exam-top").addEventListener("click", openConfirmSubmitModal);
    document.getElementById("btn-cancel-submit").addEventListener("click", function () {
      document.getElementById("modal-confirm-submit").classList.add("hidden");
    });
    document.getElementById("btn-confirm-submit-now").addEventListener("click", function () {
      submitExamPaper(false);
    });

    document.getElementById("q-figure-img").addEventListener("click", function (ev) {
      openLightbox(ev.currentTarget.src);
    });
    document.getElementById("lightbox-overlay").addEventListener("click", function (ev) {
      if (ev.target.id === "lightbox-overlay" || ev.target.id === "btn-close-lightbox") {
        closeLightbox();
      }
    });

    // Review filters & navigation
    document.getElementById("btn-back-to-portal").addEventListener("click", function () {
      showView("view-portal");
    });
    document.querySelectorAll(".filter-pill").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.review.filter = btn.getAttribute("data-filter") || "ALL";
        document.querySelectorAll(".filter-pill").forEach(function (b) {
          b.classList.toggle("active", b === btn);
        });
        renderReviewItems();
      });
    });

    // Sync timer immediately when Safari wakes from background / tab switch
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && state.exam.timerInterval) {
        updateExamTimerTick();
      }
    });
  }

  async function boot() {
    ingestUrlQueryOverrides();
    bindEvents();
    refreshAuthScreenState();

    const { gasUrl } = getRuntimeConfig();
    if (gasUrl && state.sessionToken) {
      try {
        const res = await callApi("getPortalData", { sessionToken: state.sessionToken });
        applyPortalPayload(res);
        showView("view-portal");
        if (!state.isRegistered) openProfileModal(true);
        return;
      } catch (_) {
        localStorage.removeItem(STORAGE_KEYS.SESSION_TOKEN);
        state.sessionToken = "";
      }
    }
    showView("view-auth");
  }

  window.addEventListener("DOMContentLoaded", boot);
  window.addEventListener("load", function () {
    // Re-pass KaTeX once deferred scripts finish loading
    renderMathInNode(document.body);
  });
})();
