/**
 * ============================================================================
 * ระบบฝึกทำข้อสอบฟิสิกส์ A-Level, วิชาสามัญ & ทบทวนกลางภาค/ปลายภาค — Frontend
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
    isAdmin: false,
    adminRequiresPin: false,
    authMethod: "preview",
    apiVersion: "",
    currentView: "view-auth",
    profileReturnView: "view-portal",
    systemStatus: { isOpen: true, closedMessage: "" },
    googleHint: { firstName: "", lastName: "" },
    isRegistered: false,
    profile: null,
    attempts: [],
    activeAttempt: null,
    activeAttempts: [],
    activeAttemptsBySet: {},
    chapterStats: [],
    examSets: [],
    portalPillar: null,
    portalCategory: "ALEVEL",
    portalTopicSearch: "",
    portalGroupFilter: "ALL",
    portalAdminVisFilter: "VISIBLE",
    pendingStartSetId: "",
    bankSummary: {
      totalQuestions: 0,
      totalSets: 0,
      alevelQuestionCount: 0,
      samanQuestionCount: 0,
      reviewQuestionCount: 0,
    },

    exam: {
      isDemo: false,
      attemptId: "",
      setId: "",
      setTitle: "",
      category: "ALEVEL",
      sampleCount: 0,
      passScorePercent: 0,
      questions: [],
      currentIndex: 0,
      answers: {},
      flags: {},
      visited: {},
      durationLimitSeconds: 5400,
      isUntimed: false,
      deadlineMs: 0,
      startedAtMs: 0,
      timerInterval: null,
      draftSyncTimer: null,
      draftDirty: false,
      warned15: false,
      warned5: false,
      isSubmitting: false,
    },

    review: {
      returnView: "view-portal",
      summary: null,
      chapterBreakdown: [],
      items: [],
      solutionImages: {},
      filter: "ALL",
    },

    admin: {
      loaded: false,
      loading: false,
      needsBackendUpgrade: false,
      data: null,
      availableQuestionSheets: [],
      activeTab: "overview",
      filters: {
        category: "ALL",
        setId: "ALL",
        grade: "ALL",
        room: "ALL",
        excludeAdmin: false,
        autoInitializedExclude: false,
      },
      chapterSort: "chapterNo",
      attemptsSearch: "",
      attemptsStatus: "ALL",
      selectedAttemptIds: {},
      studentsSearch: "",
      studentsSort: "avgDesc",
      setsCatFilter: "ALL",
      editingSetOriginalId: "",
      addQuestionSetId: "",
      editingQuestionId: "",
      manageQuestionsSetId: "",
      manageQuestionsSet: null,
      manageQuestionsList: [],
      manageQuestionsOriginalIds: [],
      manageQuestionsDirtyOrder: false,
      manageQuestionsLoading: false,
      uploadingImagesCount: 0,
      detailStudentEmail: "",
      confirmCallback: null,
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
    state.currentView = viewName;
    const siteHeader = document.getElementById("site-header");
    const views = ["view-auth", "view-profile", "view-portal", "view-exam", "view-review", "view-admin"];
    views.forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.classList.toggle("hidden", id !== viewName);
    });

    if (siteHeader) {
      siteHeader.classList.toggle("hidden", viewName === "view-exam");
    }

    const isLogged = Boolean(state.sessionToken);
    const editBtn = document.getElementById("btn-edit-profile");
    const logoutBtn = document.getElementById("btn-logout");
    const navAdminBtn = document.getElementById("btn-nav-admin");
    const navStudentBtn = document.getElementById("btn-nav-student");

    if (editBtn) editBtn.classList.toggle("hidden", !isLogged || !state.isRegistered || viewName === "view-profile");
    if (logoutBtn) logoutBtn.classList.toggle("hidden", !isLogged);
    if (navAdminBtn) {
      navAdminBtn.classList.toggle("hidden", !isLogged || !state.isAdmin);
      navAdminBtn.classList.toggle("btn-primary", viewName === "view-admin");
      navAdminBtn.classList.toggle("btn-secondary", viewName !== "view-admin");
    }
    if (navStudentBtn) {
      navStudentBtn.classList.toggle("hidden", !isLogged || !state.isAdmin);
      navStudentBtn.classList.toggle("btn-primary", viewName === "view-portal");
      navStudentBtn.classList.toggle("btn-secondary", viewName !== "view-portal");
    }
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

  function getCategoryMeta(cat) {
    const c = String(cat || "").toUpperCase();
    const cats = (window.APP_CONFIG && window.APP_CONFIG.EXAM_CATEGORIES) || {};
    if (cats[c]) return cats[c];
    if (c === "LEGACY_RANDOM") {
      return { id: "LEGACY_RANDOM", label: "ประวัติระบบเดิม", shortLabel: "ระบบเดิม", badgeClass: "cat-legacy" };
    }
    return { id: c || "OTHER", label: c || "อื่นๆ", shortLabel: c || "อื่นๆ", badgeClass: "cat-alevel" };
  }

  function getExamSetObj(setId) {
    const key = String(setId || "").trim();
    if (!key) return null;
    const sources = [
      (state.admin && state.admin.data && state.admin.data.examSets) || [],
      state.examSets || [],
    ];
    for (let sIdx = 0; sIdx < sources.length; sIdx++) {
      const list = sources[sIdx];
      for (let i = 0; i < list.length; i++) {
        if (list[i].setId === key) return list[i];
      }
    }
    return null;
  }

  function getAllExamSetsList() {
    const adminSets =
      state.admin && state.admin.data && Array.isArray(state.admin.data.examSets)
        ? state.admin.data.examSets
        : [];
    if (adminSets.length > 0) return adminSets;
    return Array.isArray(state.examSets) ? state.examSets : [];
  }

  function getExamSetLabel(setIdOrLegacy, optTitle) {
    if (optTitle) return optTitle;
    const key = String(setIdOrLegacy || "").trim();
    const found = getExamSetObj(key);
    if (found && found.title) return found.title;
    if (key === "NEW_ONLY") return "ประวัติเดิม: หลักสูตรใหม่ (2564–2569)";
    if (key === "MIXED_IN_2560") return "ประวัติเดิม: ผสมใหม่+เก่า (ในหลักสูตร 2560)";
    if (key === "MIXED_ALL") return "ประวัติเดิม: ผสมใหม่+เก่า (รวมนอกหลักสูตร 2560)";
    return key || "ชุดข้อสอบฟิสิกส์";
  }

  /* ==========================================================================
     3. Authentication & First-Time Profile Registration
     ========================================================================== */

  function renderAuthClosedBanner() {
    const banner = document.getElementById("system-closed-auth-banner");
    const msgEl = document.getElementById("system-closed-auth-msg");
    if (!banner || !msgEl) return;
    const isOpen = !state.systemStatus || state.systemStatus.isOpen !== false;
    if (isOpen) {
      banner.classList.add("hidden");
      msgEl.textContent = "";
    } else {
      msgEl.textContent =
        state.systemStatus.closedMessage ||
        "ขณะนี้ระบบสอบปิดปรับปรุงชั่วคราว กรุณากลับมาใหม่อีกครั้งในภายหลัง";
      banner.classList.remove("hidden");
    }
  }

  async function refreshPublicSystemPing() {
    const { gasUrl } = getRuntimeConfig();
    if (!gasUrl) return;
    try {
      const res = await callApi("ping", {}, gasUrl);
      if (res && typeof res.systemOpen === "boolean") {
        state.systemStatus = {
          isOpen: res.systemOpen,
          closedMessage: res.closedMessage || "",
        };
        renderAuthClosedBanner();
      }
    } catch (_) {}
  }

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
      renderAuthClosedBanner();
      return;
    }

    unconfBanner.classList.add("hidden");
    renderAuthClosedBanner();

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
    state.pendingStartSetId = "";
    state.portalPillar = null;
    state.portalTopicSearch = "";
    state.portalGroupFilter = "ALL";
    state.portalAdminVisFilter = "VISIBLE";
    state.googleHint = data.googleHint || { firstName: "", lastName: "" };
    applyPortalPayload(data);

    if (state.isAdmin) {
      showView("view-admin");
      if (state.adminRequiresPin) {
        openAdminPinModal();
      } else {
        openAdminDashboard(true);
      }
      showToast("เข้าสู่ระบบสิทธิ์ผู้ดูแลระบบ (" + state.email + ")");
      return;
    }

    if (!state.isRegistered) {
      openProfileView(true);
    } else {
      showView("view-portal");
      showToast("ยินดีต้อนรับ " + state.profile.firstName + " " + state.profile.lastName);
    }
  }

  function normalizeClientImageUrl(rawUrl) {
    const s = String(rawUrl || "").trim();
    if (!s || !/^https?:\/\//i.test(s)) return "";
    if (s.indexOf("drive.google.com") !== -1) {
      let m = s.match(/\/file\/d\/([A-Za-z0-9_-]+)/);
      if (m && m[1]) return "https://lh3.googleusercontent.com/d/" + m[1];
      m = s.match(/[?&]id=([A-Za-z0-9_-]+)/);
      if (m && m[1]) return "https://lh3.googleusercontent.com/d/" + m[1];
    }
    return s;
  }

  function parseYoutubeTimeToSeconds(raw) {
    const t = String(raw || "").trim();
    if (!t) return 0;
    if (/^\d+s?$/i.test(t)) {
      const n = parseInt(t, 10);
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
    const hm = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
    if (hm && (hm[1] || hm[2] || hm[3])) {
      const total =
        Number(hm[1] || 0) * 3600 +
        Number(hm[2] || 0) * 60 +
        Number(hm[3] || 0);
      return Number.isFinite(total) && total > 0 ? total : 0;
    }
    return 0;
  }

  function formatYoutubeStartLabel(sec) {
    const total = Math.max(0, Math.floor(Number(sec || 0)));
    if (!total) return "";
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad2 = function (v) {
      return v < 10 ? "0" + v : String(v);
    };
    if (h > 0) {
      return h + ":" + pad2(m) + ":" + pad2(s);
    }
    return m + ":" + pad2(s);
  }

  function parseYoutubeVideoInfo(rawUrl) {
    let s = String(rawUrl || "").trim();
    if (!s || /\s/.test(s)) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:\/\//i.test(s)) {
      return null;
    }
    if (/^\/\//.test(s)) {
      s = "https:" + s;
    } else if (!/^https?:\/\//i.test(s)) {
      s = "https://" + s.replace(/^\/+/, "");
    }

    const m = s.match(/^https?:\/\/([^/?#]+)(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i);
    if (!m) return null;
    const rawHost = m[1] || "";
    if (rawHost.indexOf("@") !== -1) return null;
    const host = rawHost.toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "");
    const path = m[2] || "";
    const query = m[3] || "";
    const hash = m[4] || "";

    const isYoutuBe = host === "youtu.be";
    const isYouTube =
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtube-nocookie.com";
    if (!isYoutuBe && !isYouTube) return null;

    let videoId = "";
    if (isYoutuBe) {
      const pm = path.match(/^\/([^/?#]+)/);
      if (pm && /^[A-Za-z0-9_-]{6,20}$/.test(pm[1])) {
        videoId = pm[1];
      }
    } else if (/^\/watch(?:\/|$)/i.test(path)) {
      const qm = query.match(/(?:^\?|&)v=([^&#]+)/i);
      if (qm) {
        let cand = "";
        try {
          cand = decodeURIComponent(qm[1]);
        } catch (_) {
          cand = qm[1];
        }
        if (/^[A-Za-z0-9_-]{6,20}$/.test(cand)) videoId = cand;
      }
    } else {
      const pm = path.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/i);
      if (pm && /^[A-Za-z0-9_-]{6,20}$/.test(pm[1])) {
        videoId = pm[1];
      }
    }
    if (!videoId) return null;

    let startSeconds = 0;
    const tMatch = (query + "&" + hash).match(/(?:^\?|&|#)(?:t|start)=([0-9hmsHMS]+)/i);
    if (tMatch && tMatch[1]) {
      startSeconds = parseYoutubeTimeToSeconds(tMatch[1]);
    }

    return {
      videoId: videoId,
      startSeconds: startSeconds,
      watchUrl:
        "https://www.youtube.com/watch?v=" +
        videoId +
        (startSeconds > 0 ? "&t=" + startSeconds + "s" : ""),
      embedUrl:
        "https://www.youtube-nocookie.com/embed/" +
        videoId +
        "?autoplay=1&rel=0" +
        (startSeconds > 0 ? "&start=" + startSeconds : ""),
      thumbUrl: "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg",
    };
  }

  function buildYoutubeSolutionPlayerEl(rawUrl, opts) {
    const info = parseYoutubeVideoInfo(rawUrl);
    if (!info) return null;

    const startLabel = formatYoutubeStartLabel(info.startSeconds);

    const facadeBtn = document.createElement("button");
    facadeBtn.type = "button";
    facadeBtn.className = "yt-facade-box";
    facadeBtn.setAttribute("aria-label", "เล่นคลิปวิดีโอเฉลย YouTube");

    const thumb = document.createElement("img");
    thumb.className = "yt-facade-thumb";
    thumb.src = info.thumbUrl;
    thumb.alt = "ภาพตัวอย่างคลิปเฉลย YouTube";
    thumb.loading = "lazy";

    const pill = document.createElement("span");
    pill.className = "yt-play-pill";
    pill.textContent =
      "▶ กดเล่นคลิปเฉลย" + (startLabel ? " (เริ่ม " + startLabel + ")" : "");

    facadeBtn.appendChild(thumb);
    facadeBtn.appendChild(pill);

    facadeBtn.addEventListener("click", function () {
      const playerHost = document.createElement("div");
      playerHost.className = "yt-facade-box";
      playerHost.style.cursor = "default";

      const iframe = document.createElement("iframe");
      iframe.className = "yt-embed-iframe";
      iframe.src = info.embedUrl;
      iframe.title = "คลิปวิดีโอเฉลย YouTube";
      iframe.allow =
        "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
      iframe.referrerPolicy = "strict-origin-when-cross-origin";
      iframe.allowFullscreen = true;

      playerHost.appendChild(iframe);
      if (facadeBtn.parentNode) {
        facadeBtn.parentNode.replaceChild(playerHost, facadeBtn);
      }
    });

    if (opts && opts.compactTitle) {
      return facadeBtn;
    }

    const wrap = document.createElement("div");
    wrap.className = "solution-video-wrap";

    const head = document.createElement("div");
    head.className = "solution-video-head";

    const titleSpan = document.createElement("span");
    titleSpan.className = "solution-video-head-title";
    titleSpan.textContent =
      "🎬 คลิปวิดีโออธิบายวิธีทำ" + (startLabel ? " • เริ่ม " + startLabel : "");

    const openLink = document.createElement("a");
    openLink.href = info.watchUrl;
    openLink.target = "_blank";
    openLink.rel = "noopener noreferrer";
    openLink.className = "btn btn-secondary btn-xs";
    openLink.textContent = "↗ เปิดบน YouTube";

    head.appendChild(titleSpan);
    head.appendChild(openLink);
    wrap.appendChild(head);
    wrap.appendChild(facadeBtn);
    return wrap;
  }

  function updateAddQuestionYoutubePreview(optVal) {
    const previewEl = document.getElementById("addq-sol-video-preview");
    if (!previewEl) return;

    const inp = document.getElementById("addq-sol-video-url");
    const rawVal = optVal !== undefined ? String(optVal || "") : (inp ? String(inp.value || "") : "");
    const trimmed = rawVal.trim();

    if (!trimmed) {
      previewEl.classList.add("hidden");
      previewEl.classList.remove("is-error");
      previewEl.innerHTML = "";
      return;
    }

    const info = parseYoutubeVideoInfo(trimmed);
    previewEl.classList.remove("hidden");
    previewEl.innerHTML = "";

    if (!info) {
      previewEl.classList.add("is-error");
      const errSpan = document.createElement("span");
      errSpan.style.cssText = "font-size:13px; font-weight:600;";
      errSpan.textContent =
        "⚠️ รูปแบบลิงก์ YouTube ไม่ถูกต้อง กรุณาใช้ลิงก์ https://www.youtube.com/watch?v=... หรือ https://youtu.be/...";
      previewEl.appendChild(errSpan);
      return;
    }

    previewEl.classList.remove("is-error");
    const thumb = document.createElement("img");
    thumb.className = "addq-yt-preview-thumb";
    thumb.src = info.thumbUrl;
    thumb.alt = "ตัวอย่างคลิปเฉลย YouTube";
    thumb.loading = "lazy";

    const infoCol = document.createElement("div");
    infoCol.style.cssText = "display:flex; flex-direction:column; gap:6px; flex:1; min-width:180px;";

    const statusLine = document.createElement("div");
    statusLine.style.cssText = "font-size:13px; font-weight:700; color:var(--status-success);";
    const startLabel = formatYoutubeStartLabel(info.startSeconds);
    statusLine.textContent =
      "พร้อมแสดงคลิปเฉลย YouTube ✓ (" +
      info.videoId +
      (startLabel ? " • เริ่ม " + startLabel : "") +
      ")";

    const testLink = document.createElement("a");
    testLink.href = info.watchUrl;
    testLink.target = "_blank";
    testLink.rel = "noopener noreferrer";
    testLink.className = "btn btn-secondary btn-xs";
    testLink.style.alignSelf = "flex-start";
    testLink.textContent = "↗ ทดสอบเปิดคลิป";

    infoCol.appendChild(statusLine);
    infoCol.appendChild(testLink);
    previewEl.appendChild(thumb);
    previewEl.appendChild(infoCol);
  }

  function getAttemptDraftSummary(att) {
    if (!att) return { answeredCount: 0, totalQuestions: 0 };
    const totalQuestions = Number(att.totalQuestions || 0);
    let bestAnswers =
      att.draftState && att.draftState.answers && typeof att.draftState.answers === "object"
        ? att.draftState.answers
        : null;
    let bestTs =
      att.draftState && Number(att.draftState.savedAt || 0) ? Number(att.draftState.savedAt) : 0;

    if (att.attemptId) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.EXAM_PREFIX + att.attemptId);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.answers && typeof parsed.answers === "object") {
            const localTs = Number(parsed.savedAt || 0);
            if (!bestAnswers || localTs >= bestTs) {
              bestAnswers = parsed.answers;
              bestTs = localTs;
            }
          }
        }
      } catch (_) {}
    }

    let answeredCount = Number(att.answeredCount || 0);
    if (bestAnswers) {
      let cnt = 0;
      Object.keys(bestAnswers).forEach(function (k) {
        if (hasAnyQuestionAnswer(bestAnswers[k])) cnt++;
      });
      answeredCount = cnt;
    }

    return {
      answeredCount: answeredCount,
      totalQuestions: totalQuestions,
    };
  }

  function applyPortalPayload(data) {
    if (typeof data.isAdmin === "boolean") state.isAdmin = data.isAdmin;
    if (typeof data.adminRequiresPin === "boolean") state.adminRequiresPin = data.adminRequiresPin;
    if (data.authMethod) state.authMethod = data.authMethod;
    if (data.apiVersion !== undefined) state.apiVersion = data.apiVersion || "";
    if (data.systemStatus && typeof data.systemStatus === "object") {
      state.systemStatus = {
        isOpen: data.systemStatus.isOpen !== false,
        closedMessage: data.systemStatus.closedMessage || "",
      };
    }
    state.isRegistered = Boolean(data.isRegistered);
    state.profile = data.profile || null;
    state.attempts = data.attempts || [];

    const rawActives = Array.isArray(data.activeAttempts)
      ? data.activeAttempts
      : data.activeAttempt
      ? [data.activeAttempt]
      : [];
    state.activeAttempts = rawActives.filter(function (a) {
      return a && a.attemptId;
    });
    const bySet = {};
    if (data.activeAttemptsBySet && typeof data.activeAttemptsBySet === "object") {
      Object.keys(data.activeAttemptsBySet).forEach(function (sid) {
        if (data.activeAttemptsBySet[sid]) bySet[sid] = data.activeAttemptsBySet[sid];
      });
    }
    state.activeAttempts.forEach(function (a) {
      if (a && a.setId && !bySet[a.setId]) {
        bySet[a.setId] = a;
      }
    });
    state.activeAttemptsBySet = bySet;
    state.activeAttempt = data.activeAttempt || state.activeAttempts[0] || null;

    state.chapterStats = (data.chapterStats && data.chapterStats.chapters) || [];
    state.examSets = Array.isArray(data.examSets) ? data.examSets : [];
    state.bankSummary = data.bankSummary || {
      totalQuestions: 0,
      totalSets: state.examSets.length,
      alevelQuestionCount: 0,
      samanQuestionCount: 0,
      reviewQuestionCount: 0,
      retakeQuestionCount: 0,
    };

    const upBanner = document.getElementById("portal-backend-upgrade-banner");
    if (upBanner) {
      const hasV310 = String(state.apiVersion || "").startsWith("3.10");
      const needsUpgrade = Boolean(state.isAdmin && !hasV310);
      upBanner.classList.toggle("hidden", !needsUpgrade);
    }

    renderPortalDashboard();
  }

  function openProfileView(isFirstTime, returnView) {
    state.profileReturnView = isFirstTime ? "view-portal" : (returnView || "view-portal");
    const emailEl = document.getElementById("profile-view-email");
    const cancelBtn = document.getElementById("btn-cancel-profile-view");
    const kickerEl = document.getElementById("profile-page-kicker");
    const titleEl = document.getElementById("profile-page-title");
    const saveBtn = document.getElementById("btn-save-profile");
    const noteEl = document.getElementById("profile-firsttime-note");

    if (emailEl) emailEl.textContent = state.email;
    if (cancelBtn) cancelBtn.classList.toggle("hidden", Boolean(isFirstTime));
    if (kickerEl) kickerEl.textContent = isFirstTime ? "ขั้นตอนการลงทะเบียนครั้งแรก" : "แก้ไขข้อมูลส่วนตัว";
    if (titleEl) titleEl.textContent = isFirstTime ? "ข้อมูลส่วนตัวนักเรียน" : "แก้ไขข้อมูลส่วนตัวนักเรียน";
    if (saveBtn) saveBtn.textContent = isFirstTime ? "บันทึกข้อมูลและเข้าสู่หน้าหลัก" : "บันทึกการแก้ไขข้อมูล";
    if (noteEl) noteEl.classList.toggle("hidden", !isFirstTime);

    const p = state.profile || {};
    document.getElementById("prof-firstname").value = p.firstName || state.googleHint.firstName || "";
    document.getElementById("prof-lastname").value = p.lastName || state.googleHint.lastName || "";
    document.getElementById("prof-phone").value = p.phone || "";
    document.getElementById("prof-line").value = p.lineId || "";
    document.getElementById("prof-student-id").value = p.studentId || "";
    document.getElementById("prof-grade").value =
      ["ม.4", "ม.5", "ม.6"].indexOf(p.gradeLevel) !== -1 ? p.gradeLevel : "";
    const rn = Number(p.room);
    document.getElementById("prof-room").value =
      p.room && Number.isInteger(rn) && rn >= 1 && rn <= 20 ? String(rn) : "";

    showView("view-profile");
  }

  async function handleSaveProfileSubmit(ev) {
    ev.preventDefault();
    const btn = document.getElementById("btn-save-profile");
    const origBtnText = btn ? btn.textContent : "บันทึกข้อมูล";
    const profilePayload = {
      firstName: document.getElementById("prof-firstname").value.trim(),
      lastName: document.getElementById("prof-lastname").value.trim(),
      phone: document.getElementById("prof-phone").value.trim(),
      lineId: document.getElementById("prof-line").value.trim(),
      studentId: document.getElementById("prof-student-id").value.trim(),
      gradeLevel: document.getElementById("prof-grade").value.trim(),
      room: document.getElementById("prof-room").value.trim(),
    };

    if (!profilePayload.firstName || !profilePayload.lastName || !profilePayload.phone || !profilePayload.lineId) {
      showToast("กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน (ชื่อ, นามสกุล, เบอร์โทร และ ID Line)", "danger");
      if (!profilePayload.firstName) document.getElementById("prof-firstname").focus();
      else if (!profilePayload.lastName) document.getElementById("prof-lastname").focus();
      else if (!profilePayload.phone) document.getElementById("prof-phone").focus();
      else document.getElementById("prof-line").focus();
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = "กำลังบันทึกข้อมูล...";
    }
    try {
      const res = await callApi("saveProfile", {
        sessionToken: state.sessionToken,
        profile: profilePayload,
      });
      state.isRegistered = true;
      state.profile = res.profile;
      state.admin.loaded = false;
      renderPortalDashboard();
      showToast("บันทึกข้อมูลส่วนตัวเรียบร้อยแล้ว");

      if (state.pendingStartSetId) {
        const nextSetId = state.pendingStartSetId;
        state.pendingStartSetId = "";
        showView("view-portal");
        requestStartExamSet(nextSetId);
      } else {
        showView(state.profileReturnView || "view-portal");
      }
    } catch (err) {
      const msg = String((err && err.message) || err || "");
      if (msg.indexOf("ทั้ง 6 ช่อง") !== -1) {
        showToast(
          "หลังบ้าน Apps Script ยังเป็นเวอร์ชันเดิม กรุณาให้ครูผู้สอนอัปเดตโค้ดเป็นเวอร์ชัน 3.10-moveq แล้ว Deploy เวอร์ชันใหม่",
          "danger",
          7000
        );
      } else {
        showToast(msg, "danger");
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origBtnText;
      }
    }
  }

  function handleLogout() {
    stopExamTimer();
    state.sessionToken = "";
    state.email = "";
    state.isAdmin = false;
    state.adminRequiresPin = false;
    state.authMethod = "preview";
    state.apiVersion = "";
    state.profile = null;
    state.isRegistered = false;
    state.attempts = [];
    state.activeAttempt = null;
    state.activeAttempts = [];
    state.activeAttemptsBySet = {};
    state.examSets = [];
    state.portalPillar = null;
    state.portalTopicSearch = "";
    state.portalGroupFilter = "ALL";
    state.portalAdminVisFilter = "VISIBLE";
    state.pendingStartSetId = "";
    state.exam.attemptId = "";
    state.exam.draftDirty = false;
    state.admin.loaded = false;
    state.admin.data = null;
    state.admin.availableQuestionSheets = [];
    state.admin.selectedAttemptIds = {};
    state.admin.uploadingImagesCount = 0;
    state.admin.editingQuestionId = "";
    state.admin.manageQuestionsSetId = "";
    state.admin.manageQuestionsSet = null;
    state.admin.manageQuestionsList = [];
    state.admin.manageQuestionsOriginalIds = [];
    state.admin.manageQuestionsDirtyOrder = false;
    state.admin.manageQuestionsLoading = false;
    state.admin.filters.autoInitializedExclude = false;
    localStorage.removeItem(STORAGE_KEYS.SESSION_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.SESSION_EMAIL);
    [
      "modal-admin-pin",
      "modal-admin-confirm",
      "modal-admin-student-detail",
      "modal-admin-set-editor",
      "modal-admin-set-questions",
      "modal-admin-add-question",
    ].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.classList.add("hidden");
    });
    refreshAuthScreenState();
    refreshPublicSystemPing();
    showView("view-auth");
  }

  /* ==========================================================================
     4. Student Portal Rendering (Exam Sets Catalog, 20 Chapters, Past Attempts)
     ========================================================================== */

  function formatStudentClassBadge(obj) {
    if (!obj) return "";
    const g = String(obj.gradeLevel || "").trim();
    const r = String(obj.room || "").trim();
    if (g && r) return g + "/" + r;
    if (g) return g;
    if (r) return "ห้อง " + r;
    return "";
  }

  function renderPortalDashboard() {
    const p = state.profile;
    const distinctSets = {};
    (state.attempts || []).forEach(function (a) {
      const sid = a.setId || a.examMode;
      if (sid) distinctSets[sid] = true;
    });
    const setsDoneEl = document.getElementById("stat-sets-done");
    if (setsDoneEl) setsDoneEl.textContent = String(Object.keys(distinctSets).length);

    if (p) {
      const clsBadge = formatStudentClassBadge(p);
      document.getElementById("portal-student-name").textContent =
        p.firstName + " " + p.lastName + (clsBadge ? " (" + clsBadge + ")" : "");
      const detailParts = [
        p.studentId ? "รหัส " + p.studentId : "",
        "บัญชี " + state.email,
        p.phone ? "โทร " + p.phone : "",
        p.lineId ? "Line: " + p.lineId : "",
      ].filter(Boolean);
      document.getElementById("portal-student-detail").textContent = detailParts.join(" • ");
      document.getElementById("stat-total-attempts").textContent = String(p.totalAttempts || 0);
      const hi = Number(p.highestScore || 0);
      document.getElementById("stat-highest-score").textContent =
        (Number.isInteger(hi) ? String(hi) : hi.toFixed(1)) + "%";
      document.getElementById("stat-average-score").textContent =
        Number(p.averageScore || 0).toFixed(1) + "%";
    } else {
      document.getElementById("portal-student-name").textContent =
        (state.isAdmin ? "[Admin Test Mode] " : "") + "บัญชี " + state.email;
      document.getElementById("portal-student-detail").textContent = state.isAdmin
        ? "ยังไม่ได้ลงทะเบียนข้อมูลผู้เข้าสอบ (เลือกชุดข้อสอบเพื่อกรอกข้อมูลทดสอบได้ทันที)"
        : "กรุณากรอกข้อมูลทะเบียนผู้เข้าสอบครั้งแรก";
    }

    const bs = state.bankSummary;
    const bankEl = document.getElementById("bank-status-text");
    if (bankEl && bs && bs.totalQuestions > 0) {
      bankEl.textContent =
        "คลังข้อสอบพร้อมใช้งาน " +
        (state.examSets.length || bs.totalSets || 0) +
        " ชุด (" +
        bs.totalQuestions +
        " ข้อ) • เลือกทำข้อสอบตามปีหรือชุดทบทวนก่อนสอบได้ทันที";
    }

    // System closed status enforcement
    const isSystemOpen = !state.systemStatus || state.systemStatus.isOpen !== false;
    const closedStudentBanner = document.getElementById("portal-closed-student-banner");
    const closedStudentMsg = document.getElementById("portal-closed-student-msg");
    const closedAdminBanner = document.getElementById("portal-closed-admin-banner");

    if (!isSystemOpen && !state.isAdmin) {
      if (closedStudentMsg) {
        closedStudentMsg.textContent =
          state.systemStatus.closedMessage ||
          "ขณะนี้ระบบปิดปรับปรุงชั่วคราว กรุณากลับมาใหม่อีกครั้งในภายหลัง";
      }
      if (closedStudentBanner) closedStudentBanner.classList.remove("hidden");
      if (closedAdminBanner) closedAdminBanner.classList.add("hidden");
    } else {
      if (closedStudentBanner) closedStudentBanner.classList.add("hidden");
      if (closedAdminBanner) {
        closedAdminBanner.classList.toggle("hidden", isSystemOpen || !state.isAdmin);
      }
    }

    // Active attempts banner (รองรับทำค้างหลายชุดแยกอิสระ)
    const activeBanner = document.getElementById("active-attempt-banner");
    const activeListEl = document.getElementById("active-attempts-list");
    const rawActiveList =
      Array.isArray(state.activeAttempts) && state.activeAttempts.length > 0
        ? state.activeAttempts
        : state.activeAttempt
        ? [state.activeAttempt]
        : [];
    const validActives = rawActiveList.filter(function (att) {
      return att && (att.isUntimed || Number(att.remainingSeconds || 0) > 0);
    });
    if (validActives.length > 0 && (isSystemOpen || state.isAdmin)) {
      if (activeListEl) {
        activeListEl.innerHTML = validActives
          .map(function (att) {
            const d = getAttemptDraftSummary(att);
            const setLabel = getExamSetLabel(att.setId || att.examMode, att.setTitle);
            const timeNote = att.isUntimed
              ? "ไม่จำกัดเวลา"
              : "เหลือเวลาอีกประมาณ " + Math.ceil(Number(att.remainingSeconds || 0) / 60) + " นาที";
            const totalQ = d.totalQuestions > 0 ? d.totalQuestions : Number(att.totalQuestions || 0);
            const progNote =
              totalQ > 0 ? "ตอบแล้ว " + d.answeredCount + "/" + totalQ + " ข้อ" : "ตอบแล้ว " + d.answeredCount + " ข้อ";
            return (
              '<div class="active-attempt-row">' +
              '<div class="active-attempt-info">' +
              '<div style="font-weight:700; color:var(--brand-navy); font-size:14.5px;">' +
              escapeHtml(setLabel) +
              "</div>" +
              '<div style="font-size:13px; color:var(--ink-secondary); margin-top:2px;">' +
              escapeHtml(progNote + " • " + timeNote) +
              "</div>" +
              "</div>" +
              '<div class="active-attempt-actions">' +
              '<button type="button" class="btn btn-primary btn-sm" data-resume-set-id="' +
              escapeHtml(att.setId || "") +
              '">ทำต่อ</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-abandon-att-id="' +
              escapeHtml(att.attemptId || "") +
              '" data-abandon-set-id="' +
              escapeHtml(att.setId || "") +
              '">สละสิทธิ์</button>' +
              "</div>" +
              "</div>"
            );
          })
          .join("");
      }
      if (activeBanner) activeBanner.classList.remove("hidden");
    } else {
      if (activeListEl) activeListEl.innerHTML = "";
      if (activeBanner) activeBanner.classList.add("hidden");
    }

    renderExamSetsCatalog();
    render20ChaptersMatrix();
    renderAttemptsHistory();
  }

  async function toggleExamSetVisibility(setId, triggerBtn) {
    const setObj = getExamSetObj(setId);
    if (!setObj) return;
    const nextStatus = setObj.status === "OPEN" ? "HIDDEN" : "OPEN";
    const origHtml = triggerBtn ? triggerBtn.innerHTML : "";
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = "กำลังบันทึก...";
    }
    try {
      const res = await callApi("adminSaveExamSet", {
        sessionToken: state.sessionToken,
        isNew: false,
        examSet: { ...setObj, status: nextStatus },
      });
      if (Array.isArray(res.examSets)) {
        state.examSets = res.examSets;
        if (state.admin.data) {
          state.admin.data.examSets = res.examSets;
        }
      }
      renderPortalDashboard();
      if (state.admin.loaded) {
        renderAllAdminDashboardViews();
      }
      showToast(
        nextStatus === "OPEN"
          ? '👁️ เปิดแสดง "' + setObj.title + '" ให้นักเรียนเห็นแล้ว'
          : '🙈 ซ่อน "' + setObj.title + '" จากนักเรียนแล้ว'
      );
    } catch (err) {
      if (triggerBtn) triggerBtn.innerHTML = origHtml;
      const msg = String((err && err.message) || err || "");
      if (msg.indexOf("ADMIN_PIN_REQUIRED") !== -1) {
        state.adminRequiresPin = true;
        openAdminPinModal();
      } else {
        showToast(msg, "danger");
      }
    } finally {
      if (triggerBtn && document.body.contains(triggerBtn)) {
        triggerBtn.disabled = false;
      }
    }
  }

  function resolveSetIpstGroupNo(s) {
    if (!s) return 0;
    const chList = (window.APP_CONFIG && window.APP_CONFIG.CHAPTERS) || [];
    const idMatch = String(s.setId || "").match(/REVIEW_CH(\d+)/i);
    const titleMatch = String((s.title || "") + " " + (s.notes || "")).match(/บทที่\s*(\d{1,2})/);
    const chNo = idMatch ? Number(idMatch[1]) : titleMatch ? Number(titleMatch[1]) : 0;
    if (chNo >= 1 && chNo <= 20) {
      const found = chList.find(function (c) {
        return Number(c.no) === chNo;
      });
      if (found && found.groupNo) return Number(found.groupNo);
    }
    const metaText = String((s.subtitle || "") + " " + (s.notes || "")).toLowerCase();
    if (metaText.indexOf("กลศาสตร์") !== -1) return 1;
    if (metaText.indexOf("คลื่นกลและแสง") !== -1) return 2;
    if (metaText.indexOf("ฟิสิกส์แผนใหม่") !== -1) return 5;
    if (metaText.indexOf("ความร้อน") !== -1) return 4;
    if (metaText.indexOf("ไฟฟ้า") !== -1) return 3;
    return 0;
  }

  function openPortalPillar(pillarId) {
    if (!pillarId) return;
    state.portalPillar = pillarId;
    state.portalTopicSearch = "";
    state.portalGroupFilter = "ALL";
    const sInp = document.getElementById("portal-topic-search");
    if (sInp) sInp.value = "";

    if (pillarId === "RETAKE") {
      state.portalCategory = "RETAKE";
    } else if (pillarId === "REVIEW") {
      state.portalCategory = "ALL";
    } else {
      state.portalCategory = "ALEVEL";
    }

    if (state.isAdmin && (pillarId === "RETAKE" || pillarId === "REVIEW")) {
      const pillarCats = pillarId === "RETAKE" ? ["RETAKE"] : ["LESSON", "MIDTERM", "FINAL"];
      const hasVisible = (state.examSets || []).some(function (s) {
        return pillarCats.indexOf(s.category) !== -1 && s.status !== "HIDDEN";
      });
      state.portalAdminVisFilter = hasVisible ? "VISIBLE" : "ALL";
    }

    renderExamSetsCatalog();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closePortalPillar() {
    state.portalPillar = null;
    state.portalTopicSearch = "";
    state.portalGroupFilter = "ALL";
    renderExamSetsCatalog();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updatePortalPillarSummaries(sets) {
    const pillars = (window.APP_CONFIG && window.APP_CONFIG.PORTAL_PILLARS) || {
      RETAKE: { categories: ["RETAKE"] },
      REVIEW: { categories: ["MIDTERM", "FINAL", "LESSON"] },
      COMPETITION: { categories: ["ALEVEL", "SAMAN", "COMPETITION"] },
    };
    const hasV3 = String(state.apiVersion || "").startsWith("3.");

    Object.keys(pillars).forEach(function (pid) {
      const el = document.getElementById("pillar-meta-" + pid);
      if (!el) return;

      if (!state.apiVersion || (sets.length === 0 && !hasV3)) {
        el.textContent = "รอเชื่อมต่อคลังข้อสอบ";
        return;
      }

      const cats = pillars[pid].categories || [];
      let totalVisible = 0;
      let hiddenSets = 0;
      let openReadySets = 0;
      let openQuestions = 0;
      sets.forEach(function (s) {
        if (cats.indexOf(s.category) === -1) return;
        if (s.status === "HIDDEN") {
          hiddenSets += 1;
          return;
        }
        totalVisible += 1;
        const qCount = Number(s.questionCount || 0);
        if (s.status === "OPEN" && qCount > 0) {
          openReadySets += 1;
          openQuestions += qCount;
        }
      });

      const isTopicMode = pid === "RETAKE" || pid === "REVIEW";
      const unitLabel = isTopicMode ? "เรื่อง" : "ชุด";
      let summaryText = "";
      if (openReadySets > 0) {
        summaryText =
          (isTopicMode ? "เปิดอยู่ " : "พร้อมสอบ ") +
          openReadySets +
          " " +
          unitLabel +
          " • " +
          openQuestions +
          " ข้อ";
      } else if (totalVisible > 0) {
        summaryText = "เตรียมเปิด " + totalVisible + " " + unitLabel;
      } else {
        summaryText = isTopicMode ? "ยังไม่มีเรื่องที่เปิดแสดง" : "รอครูเพิ่มชุดข้อสอบ";
      }
      if (state.isAdmin && hiddenSets > 0) {
        summaryText += " (ซ่อน " + hiddenSets + ")";
      }
      el.textContent = summaryText;
    });
  }

  function renderExamSetsCatalog() {
    const sets = state.examSets || [];
    const isSystemOpen = !state.systemStatus || state.systemStatus.isOpen !== false;
    const hasV3 = String(state.apiVersion || "").startsWith("3.");

    updatePortalPillarSummaries(sets);

    const hubStage = document.getElementById("portal-hub-stage");
    const detailStage = document.getElementById("portal-detail-stage");
    const statsSection = document.getElementById("portal-stats-section");

    if (!state.portalPillar) {
      if (hubStage) hubStage.classList.remove("hidden");
      if (statsSection) statsSection.classList.remove("hidden");
      if (detailStage) detailStage.classList.add("hidden");
      return;
    }

    if (hubStage) hubStage.classList.add("hidden");
    if (statsSection) statsSection.classList.add("hidden");
    if (detailStage) detailStage.classList.remove("hidden");

    const pillarId = state.portalPillar;
    const pillarsCfg = (window.APP_CONFIG && window.APP_CONFIG.PORTAL_PILLARS) || {};
    const pMeta = pillarsCfg[pillarId] || {
      kicker: pillarId,
      title: pillarId,
      subtitle: "",
    };

    document.querySelectorAll(".pillar-quick-btn").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-quick-pillar") === pillarId);
    });

    const bannerEl = document.getElementById("portal-detail-banner");
    if (bannerEl) {
      bannerEl.className =
        "portal-detail-banner " +
        (pillarId === "RETAKE"
          ? "banner-retake"
          : pillarId === "REVIEW"
          ? "banner-review"
          : "banner-competition");
    }
    const kickerEl = document.getElementById("portal-detail-kicker");
    const titleEl = document.getElementById("portal-detail-title");
    const subEl = document.getElementById("portal-detail-subtitle");
    if (kickerEl) kickerEl.textContent = pMeta.kicker || "";
    if (titleEl) titleEl.textContent = pMeta.title || "ชุดข้อสอบ";
    if (subEl) subEl.textContent = pMeta.subtitle || "";

    const subTabsEl = document.getElementById("portal-sub-tabs");
    const searchWrap = document.getElementById("portal-topic-search-wrap");
    const searchInput = document.getElementById("portal-topic-search");
    const groupChipsEl = document.getElementById("portal-group-chips");
    const groupFilter = state.portalGroupFilter || "ALL";
    const cat = state.portalCategory || "ALEVEL";
    const qStr = String(state.portalTopicSearch || "").trim().toLowerCase();
    let filtered = [];

    if (pillarId === "RETAKE" || pillarId === "REVIEW") {
      const pillarCats = pillarId === "RETAKE" ? ["RETAKE"] : ["LESSON", "MIDTERM", "FINAL"];
      const poolSets = sets.filter(function (s) {
        return pillarCats.indexOf(s.category) !== -1 && (state.isAdmin || s.status !== "HIDDEN");
      });

      let visFiltered = poolSets;
      if (state.isAdmin) {
        const visFilter = state.portalAdminVisFilter || "VISIBLE";
        const visCnt = poolSets.filter(function (s) {
          return s.status !== "HIDDEN";
        }).length;
        const hidCnt = poolSets.filter(function (s) {
          return s.status === "HIDDEN";
        }).length;
        const adminVisTabs = [
          { val: "VISIBLE", label: "👁️ เปิดให้นักเรียนเห็น", count: visCnt },
          { val: "HIDDEN", label: "🙈 ซ่อนจากนักเรียน", count: hidCnt },
          { val: "ALL", label: "ทั้งหมด", count: poolSets.length },
        ];
        if (subTabsEl) {
          subTabsEl.classList.remove("hidden");
          subTabsEl.innerHTML =
            adminVisTabs
              .map(function (t) {
                const active = visFilter === t.val;
                return (
                  '<button type="button" class="catalog-cat-btn' +
                  (active ? " active" : "") +
                  '" role="tab" data-sub-mode="vis" data-sub-val="' +
                  escapeHtml(t.val) +
                  '" aria-selected="' +
                  (active ? "true" : "false") +
                  '"><span>' +
                  escapeHtml(t.label) +
                  '</span><span class="tab-badge">' +
                  t.count +
                  "</span></button>"
                );
              })
              .join("") +
            '<button type="button" class="btn btn-secondary btn-sm" style="margin-left:auto;" data-sub-action="open-admin-sets">⚙️ จัดการ / เพิ่มเรื่อง</button>';
        }
        visFiltered = poolSets.filter(function (s) {
          if (visFilter === "VISIBLE") return s.status !== "HIDDEN";
          if (visFilter === "HIDDEN") return s.status === "HIDDEN";
          return true;
        });
      } else {
        if (subTabsEl) {
          subTabsEl.innerHTML = "";
          subTabsEl.classList.add("hidden");
        }
      }

      const rawVisCount = visFiltered.length;
      if (pillarId === "REVIEW") {
        const gCounts = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };
        visFiltered.forEach(function (s) {
          const g = resolveSetIpstGroupNo(s);
          if (g >= 1 && g <= 5) gCounts[String(g)]++;
        });
        if (groupChipsEl) {
          const showGroups = rawVisCount >= 4 || groupFilter !== "ALL";
          groupChipsEl.classList.toggle("hidden", !showGroups);
          if (showGroups) {
            const groupDefs = [
              { val: "ALL", label: "ทุกกลุ่มสาระ (" + rawVisCount + ")" },
              { val: "1", label: "1. กลศาสตร์ (" + gCounts["1"] + ")" },
              { val: "2", label: "2. คลื่นและแสง (" + gCounts["2"] + ")" },
              { val: "3", label: "3. ไฟฟ้าและแม่เหล็ก (" + gCounts["3"] + ")" },
              { val: "4", label: "4. ความร้อนและสสาร (" + gCounts["4"] + ")" },
              { val: "5", label: "5. ฟิสิกส์แผนใหม่ (" + gCounts["5"] + ")" },
            ].filter(function (g) {
              return g.val === "ALL" || state.isAdmin || gCounts[g.val] > 0 || groupFilter === g.val;
            });
            groupChipsEl.innerHTML = groupDefs
              .map(function (g) {
                const active = groupFilter === g.val;
                return (
                  '<button type="button" class="grade-chip' +
                  (active ? " active" : "") +
                  '" data-group-filter="' +
                  escapeHtml(g.val) +
                  '">' +
                  escapeHtml(g.label) +
                  "</button>"
                );
              })
              .join("");
          } else {
            groupChipsEl.innerHTML = "";
          }
        }
        if (groupFilter !== "ALL") {
          visFiltered = visFiltered.filter(function (s) {
            return String(resolveSetIpstGroupNo(s)) === groupFilter;
          });
        }
      } else if (groupChipsEl) {
        groupChipsEl.classList.add("hidden");
        groupChipsEl.innerHTML = "";
      }

      if (searchWrap) {
        const showSearch = rawVisCount >= 4 || Boolean(qStr);
        searchWrap.classList.toggle("hidden", !showSearch);
      }
      if (searchInput && searchInput.value !== (state.portalTopicSearch || "")) {
        searchInput.value = state.portalTopicSearch || "";
      }

      filtered = qStr
        ? visFiltered.filter(function (s) {
            const hay = (
              String(s.title || "") +
              " " +
              String(s.subtitle || "") +
              " " +
              String(s.notes || "") +
              " " +
              String(s.sourceSheet || "")
            ).toLowerCase();
            return hay.indexOf(qStr) !== -1;
          })
        : visFiltered;
    } else {
      const compExtraCount = sets.filter(function (s) {
        return s.category === "COMPETITION" && (state.isAdmin || s.status !== "HIDDEN");
      }).length;
      const compCats = [
        { val: "ALEVEL", label: "ข้อสอบ A-Level (2564–2569)" },
        { val: "SAMAN", label: "ข้อสอบวิชาสามัญ (2556–2563)" },
      ];
      if (compExtraCount > 0 || cat === "COMPETITION") {
        compCats.push({ val: "COMPETITION", label: "ข้อสอบแข่งขันอื่น ๆ" });
      }
      if (["ALEVEL", "SAMAN", "COMPETITION"].indexOf(cat) === -1) {
        state.portalCategory = "ALEVEL";
      }
      const activeCompCat = state.portalCategory;
      if (subTabsEl) {
        subTabsEl.classList.remove("hidden");
        subTabsEl.innerHTML = compCats
          .map(function (t) {
            const cnt = sets.filter(function (s) {
              return s.category === t.val && (state.isAdmin || s.status !== "HIDDEN");
            }).length;
            const active = activeCompCat === t.val;
            return (
              '<button type="button" class="catalog-cat-btn' +
              (active ? " active" : "") +
              '" role="tab" data-sub-mode="cat" data-sub-val="' +
              escapeHtml(t.val) +
              '" aria-selected="' +
              (active ? "true" : "false") +
              '"><span>' +
              escapeHtml(t.label) +
              '</span><span class="tab-badge">' +
              cnt +
              "</span></button>"
            );
          })
          .join("");
      }
      if (groupChipsEl) {
        groupChipsEl.classList.add("hidden");
        groupChipsEl.innerHTML = "";
      }
      if (searchWrap) {
        searchWrap.classList.add("hidden");
      }
      filtered = sets.filter(function (s) {
        return s.category === activeCompCat && (state.isAdmin || s.status !== "HIDDEN");
      });
    }

    const grid = document.getElementById("exam-sets-grid");
    if (!grid) return;

    if (sets.length === 0) {
      grid.innerHTML =
        '<div style="grid-column:1/-1; text-align:center; padding:32px 16px; color:var(--ink-muted); background:var(--bg-elevated); border-radius:12px;">' +
        (!hasV3
          ? "รออัปเดตโค้ดหลังบ้าน Google Apps Script เพื่อโหลดรายการชุดข้อสอบ"
          : "ยังไม่มีชุดข้อสอบในระบบ") +
        "</div>";
      return;
    }

    if (filtered.length === 0) {
      const emptyMsg =
        pillarId === "RETAKE" || pillarId === "REVIEW"
          ? qStr
            ? 'ไม่พบเรื่องที่ตรงกับคำค้น "' + escapeHtml(state.portalTopicSearch.trim()) + '"'
            : state.isAdmin
            ? "ยังไม่มีเรื่องในตัวกรองนี้ — สามารถกดปุ่ม จัดการ / เพิ่มเรื่อง หรือสลับแท็บ ซ่อนจากนักเรียน ด้านบน"
            : "ขณะนี้ยังไม่มีเรื่องที่เปิดให้ทำในหมวดนี้ (รอครูผู้สอนเปิดหัวข้อ)"
          : "ยังไม่มีชุดข้อสอบในหมวดย่อยที่เลือก";
      grid.innerHTML =
        '<div style="grid-column:1/-1; text-align:center; padding:32px 16px; color:var(--ink-muted); background:var(--bg-elevated); border-radius:12px;">' +
        emptyMsg +
        "</div>";
      return;
    }

    grid.innerHTML = filtered
      .map(function (s) {
        const cMeta = getCategoryMeta(s.category);
        const activeForSet = (state.activeAttemptsBySet && state.activeAttemptsBySet[s.setId]) || null;
        const isActiveHere = Boolean(
          activeForSet && (activeForSet.isUntimed || Number(activeForSet.remainingSeconds || 0) > 0)
        );
        const draftSummary = isActiveHere ? getAttemptDraftSummary(activeForSet) : null;

        const isDone = Number(s.myAttemptsCount || 0) > 0;
        const isComing = s.status === "COMING_SOON";
        const isHiddenSet = s.status === "HIDDEN";
        const sampleCount = Number(s.sampleCount || 0);
        const passThreshold = Number(s.passScorePercent || 0);
        const poolCount = Number(s.poolQuestionCount !== undefined ? s.poolQuestionCount : s.questionCount || 0);
        const drawnCount = Number(
          s.effectiveQuestionCount !== undefined
            ? s.effectiveQuestionCount
            : sampleCount > 0 && poolCount > 0
            ? Math.min(sampleCount, poolCount)
            : poolCount
        );
        const isRandomSet = sampleCount > 0;
        const isRetake = s.category === "RETAKE";
        const hasPassed = Boolean(
          s.myPassed || (passThreshold > 0 && isDone && Number(s.myBestPercent || 0) >= passThreshold)
        );

        let statusPill = "";
        if (isActiveHere) {
          statusPill = '<span class="set-status-pill active">⏳ กำลังทำค้างอยู่</span>';
        } else if (passThreshold > 0 && isDone) {
          if (hasPassed) {
            statusPill = '<span class="set-status-pill passed">✓ ผ่านเกณฑ์แล้ว (' + s.myAttemptsCount + " ครั้ง)</span>";
          } else {
            statusPill = '<span class="set-status-pill retry">↻ ยังไม่ผ่าน (' + s.myAttemptsCount + " ครั้ง)</span>";
          }
        } else if (isDone) {
          statusPill = '<span class="set-status-pill done">✓ ทำแล้ว ' + s.myAttemptsCount + " ครั้ง</span>";
        } else if (isComing) {
          statusPill = '<span class="set-status-pill coming">🔜 เร็วๆ นี้</span>';
        } else if (isHiddenSet) {
          statusPill = '<span class="set-status-pill hidden-pill">👁️ ซ่อนจากนักเรียน</span>';
        }

        const qPartText =
          poolCount === 0
            ? "รอเพิ่มโจทย์"
            : s.mcCount > 0 && s.numCount > 0
            ? "ปรนัย " + s.mcCount + " + เติมคำ " + s.numCount
            : s.mcCount > 0
            ? "ปรนัยล้วน " + s.mcCount + " ข้อ"
            : "เติมคำล้วน " + s.numCount + " ข้อ";

        const timeChip =
          Number(s.durationMinutes || 0) > 0
            ? "⏱ " + s.durationMinutes + " นาที"
            : "∞ ไม่จำกัดเวลา";

        const gradeChip =
          (s.category === "ALEVEL" || s.category === "SAMAN" || s.category === "COMPETITION") &&
          s.gradeLevel
            ? '<span class="set-meta-chip">' +
              escapeHtml(s.gradeLevel + (s.term && s.term !== "-" ? " " + s.term : "")) +
              "</span>"
            : "";

        const countMetaHtml =
          isRandomSet && poolCount > 0
            ? '<span class="set-meta-chip">🎲 สุ่มทำ ' + drawnCount + " ข้อ (คลัง " + poolCount + " ข้อ)</span>"
            : '<span class="set-meta-chip">' +
              escapeHtml(poolCount > 0 ? poolCount + " ข้อ" : "0 ข้อ") +
              "</span>" +
              (poolCount > 0 ? '<span class="set-meta-chip">' + escapeHtml(qPartText) + "</span>" : "");

        const passMetaHtml =
          passThreshold > 0
            ? '<span class="set-meta-chip">🎯 เกณฑ์ผ่าน ' + passThreshold + "%</span>"
            : "";

        let scoreHtml = "";
        if (isDone) {
          if (passThreshold > 0 && hasPassed) {
            scoreHtml =
              '<div class="set-my-score" style="color: hsl(152, 74%, 24%);">✓ ผ่านเกณฑ์ ' +
              passThreshold +
              "% • คะแนนสูงสุด: " +
              s.myBestScore +
              "/" +
              (s.myBestMaxScore || s.maxScore) +
              " (" +
              Number(s.myBestPercent || 0).toFixed(1) +
              "%)</div>";
          } else if (passThreshold > 0) {
            scoreHtml =
              '<div class="set-my-score" style="color: hsl(32, 86%, 30%);">↻ คะแนนสูงสุด: ' +
              s.myBestScore +
              "/" +
              (s.myBestMaxScore || s.maxScore) +
              " (" +
              Number(s.myBestPercent || 0).toFixed(1) +
              "%) • เกณฑ์ผ่าน " +
              passThreshold +
              "%</div>";
          } else {
            scoreHtml =
              '<div class="set-my-score">คะแนนสูงสุดของคุณ: ' +
              s.myBestScore +
              "/" +
              (s.myBestMaxScore || s.maxScore) +
              " (" +
              Number(s.myBestPercent || 0).toFixed(1) +
              "%)</div>";
          }
        } else if (isComing && s.notes) {
          scoreHtml =
            '<div style="font-size:12px; color:var(--ink-muted);">' + escapeHtml(s.notes) + "</div>";
        }

        if (isActiveHere && draftSummary) {
          const draftTot = draftSummary.totalQuestions > 0 ? draftSummary.totalQuestions : drawnCount;
          scoreHtml +=
            '<div style="font-size:12px; color:var(--brand-navy); font-weight:600;">💾 บันทึกร่างค้างไว้: ตอบแล้ว ' +
            draftSummary.answeredCount +
            (draftTot > 0 ? "/" + draftTot : "") +
            " ข้อ</div>";
        }

        let btnLabel = isDone ? "ทำซ้ำอีกครั้ง" : "เริ่มทำข้อสอบ";
        let btnClass = isDone ? "btn btn-secondary" : "btn btn-primary";
        let disabledAttr = "";

        if (isRetake || isRandomSet) {
          if (isDone && passThreshold > 0 && !hasPassed) {
            btnLabel = "สุ่มสอบซ่อมรอบใหม่";
            btnClass = "btn btn-primary";
          } else if (isDone) {
            btnLabel = "สุ่มทำซ้ำอีกครั้ง";
            btnClass = "btn btn-secondary";
          } else {
            btnLabel = "เริ่มสุ่มทำข้อสอบ";
            btnClass = "btn btn-primary";
          }
        }

        if (isActiveHere) {
          const dAns = draftSummary ? draftSummary.answeredCount : 0;
          const dTot = draftSummary && draftSummary.totalQuestions > 0 ? draftSummary.totalQuestions : drawnCount;
          btnLabel =
            dTot > 0
              ? "ทำต่อทันที (ตอบแล้ว " + dAns + "/" + dTot + " ข้อ)"
              : "ทำต่อทันที (ตอบแล้ว " + dAns + " ข้อ)";
          btnClass = "btn btn-accent";
        } else if (!isSystemOpen && !state.isAdmin) {
          btnLabel = "ปิดระบบสอบชั่วคราว";
          btnClass = "btn btn-secondary";
          disabledAttr = " disabled";
        } else if (!state.isAdmin && s.status !== "OPEN") {
          btnLabel = isComing ? "ครูผู้สอนกำลังเตรียมโจทย์" : "ยังไม่เปิดให้สอบ";
          btnClass = "btn btn-secondary";
          disabledAttr = " disabled";
        } else if (poolCount === 0) {
          btnLabel = state.isAdmin ? "ยังไม่มีโจทย์ในชุดนี้" : "ยังไม่มีโจทย์";
          btnClass = "btn btn-secondary";
          disabledAttr = " disabled";
        }

        const cardCls =
          "exam-set-card" +
          (isActiveHere ? " is-active" : isDone ? " is-done" : "") +
          (isComing ? " is-coming-soon" : "") +
          (isHiddenSet ? " is-hidden-set" : "");

        return (
          '<article class="' +
          cardCls +
          '">' +
          '<div style="display:flex; flex-direction:column; gap:10px;">' +
          '<div class="set-card-top">' +
          '<span class="set-cat-badge ' +
          escapeHtml(cMeta.badgeClass) +
          '">' +
          escapeHtml(cMeta.shortLabel) +
          "</span>" +
          statusPill +
          "</div>" +
          "<div>" +
          '<h3 class="set-card-title">' +
          escapeHtml(s.title) +
          "</h3>" +
          (s.subtitle ? '<p class="set-card-sub">' + escapeHtml(s.subtitle) + "</p>" : "") +
          "</div>" +
          '<div class="set-meta-strip">' +
          gradeChip +
          countMetaHtml +
          (s.maxScore > 0 ? '<span class="set-meta-chip">เต็ม ' + s.maxScore + " คะแนน</span>" : "") +
          passMetaHtml +
          '<span class="set-meta-chip">' +
          escapeHtml(timeChip) +
          "</span>" +
          "</div>" +
          "</div>" +
          '<div class="set-card-footer">' +
          scoreHtml +
          '<button type="button" class="' +
          btnClass +
          ' btn-start-set" style="width:100%;" data-set-id="' +
          escapeHtml(s.setId) +
          '"' +
          disabledAttr +
          ">" +
          escapeHtml(btnLabel) +
          "</button>" +
          (state.isAdmin
            ? '<button type="button" class="admin-vis-toggle-btn ' +
              (s.status === "OPEN"
                ? "is-visible"
                : s.status === "COMING_SOON"
                ? "is-coming"
                : "is-hidden") +
              ' btn-portal-vis-toggle" data-toggle-vis-set-id="' +
              escapeHtml(s.setId) +
              '">' +
              escapeHtml(
                s.status === "OPEN"
                  ? "👁️ นักเรียนเห็นอยู่ • คลิกเพื่อซ่อน"
                  : s.status === "COMING_SOON"
                  ? "🔜 เร็วๆ นี้ • คลิกเพื่อเปิดให้ทำ"
                  : "🙈 ซ่อนจากนักเรียน • คลิกเพื่อเปิดแสดง"
              ) +
              "</button>"
            : "") +
          "</div>" +
          "</article>"
        );
      })
      .join("");

    grid.querySelectorAll(".btn-start-set").forEach(function (btn) {
      btn.addEventListener("click", function () {
        requestStartExamSet(btn.getAttribute("data-set-id"));
      });
    });

    grid.querySelectorAll(".btn-portal-vis-toggle").forEach(function (btn) {
      btn.addEventListener("click", function () {
        toggleExamSetVisibility(btn.getAttribute("data-toggle-vis-set-id"), btn);
      });
    });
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
        "</span><span>" +
        grpChapters.length +
        " บทเรียน</span></div>";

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
          (hasDone ? "ถูก " + st.correct + "/" + st.total + " ข้อ" : "ยังไม่เคยทำ") +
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
        '<div style="text-align:center; padding: 36px 16px; color: var(--ink-muted);">ยังไม่มีประวัติการทำข้อสอบ เลือกชุดข้อสอบด้านบนเพื่อเริ่มฝึกชุดแรกได้เลย</div>';
      return;
    }

    let html = "";
    state.attempts.forEach(function (att) {
      const cMeta = getCategoryMeta(att.category);
      const setLabel = getExamSetLabel(att.setId || att.examMode, att.setTitle);
      const statusBadge =
        att.status === "TIMEOUT_SUBMITTED"
          ? '<span style="font-size:12px; color: var(--status-warn); font-weight:600;">(ครบเวลา)</span>'
          : "";
      const maxSc = Number(att.maxScore || 100);
      const pct = Number(att.scorePercent !== undefined ? att.scorePercent : (maxSc > 0 ? (att.totalScore * 100) / maxSc : 0));

      const partDetails = [];
      if (Number(att.mcMaxScore || 0) > 0 || Number(att.numMaxScore || 0) === 0) {
        partDetails.push("ปรนัย " + att.mcScore + "/" + (att.mcMaxScore || maxSc));
      }
      if (Number(att.numMaxScore || 0) > 0) {
        partDetails.push("เติมคำ " + att.numScore + "/" + att.numMaxScore);
      }
      partDetails.push("คิดเป็น " + pct.toFixed(1) + "%");

      html +=
        '<div class="attempt-item">' +
        "<div>" +
        '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-weight:700; font-size:15px;">' +
        '<span class="set-cat-badge ' +
        escapeHtml(cMeta.badgeClass) +
        '">' +
        escapeHtml(cMeta.shortLabel) +
        "</span>" +
        "<span>" +
        escapeHtml(setLabel) +
        "</span> " +
        statusBadge +
        "</div>" +
        '<div style="font-size:13px; color: var(--ink-secondary); margin-top:4px;">ส่งเมื่อ ' +
        escapeHtml(att.submittedAt) +
        " • เวลาที่ใช้ " +
        escapeHtml(att.durationDisplay) +
        "</div>" +
        '<div style="font-size:12.5px; color: var(--ink-muted); margin-top:4px;">' +
        escapeHtml(partDetails.join(" • ")) +
        "</div>" +
        "</div>" +
        '<div style="display:flex; align-items:center; gap:14px;">' +
        '<div class="attempt-score-badge">' +
        att.totalScore +
        '<span style="font-size:13px; font-weight:500; color:var(--ink-muted);">/' +
        maxSc +
        "</span></div>" +
        '<button type="button" class="btn btn-secondary btn-sm btn-open-review" data-attempt-id="' +
        escapeHtml(att.attemptId) +
        '">ดูใบตรวจ &amp; ภาพเฉลย</button>' +
        "</div>" +
        "</div>";
    });
    container.innerHTML = html;

    container.querySelectorAll(".btn-open-review").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.review.returnView = "view-portal";
        loadPastAttemptReview(btn.getAttribute("data-attempt-id"));
      });
    });
  }

  /* ==========================================================================
     5. Full-Screen Exam Engine (Fixed Sets, Timed/Untimed, _ _ _ _ . _ _)
     ========================================================================== */

  function requestStartExamSet(setId) {
    if (!setId) return;
    if (!state.isRegistered) {
      state.pendingStartSetId = setId;
      openProfileView(true);
      return;
    }

    startOrResumeExam(setId, false);
  }

  async function startOrResumeExam(setId, forceNew) {
    if (!state.isRegistered) {
      if (setId) state.pendingStartSetId = setId;
      openProfileView(true);
      return;
    }

    const targetSetId = setId || (state.activeAttempt && state.activeAttempt.setId) || "";
    if (!targetSetId) return;
    const clickedBtn = document.querySelector('.btn-start-set[data-set-id="' + targetSetId + '"]');

    const origBtnText = clickedBtn ? clickedBtn.textContent : "";
    if (clickedBtn) {
      clickedBtn.disabled = true;
      clickedBtn.textContent = "กำลังโหลดชุดข้อสอบ...";
    }

    try {
      const res = await callApi("startExam", {
        sessionToken: state.sessionToken,
        setId: targetSetId,
        forceNew: Boolean(forceNew),
      });
      state.admin.loaded = false;
      launchExamSession({
        isDemo: false,
        attemptId: res.attemptId,
        setId: res.setId || targetSetId,
        setTitle: res.setTitle || getExamSetLabel(targetSetId),
        category: res.category || "ALEVEL",
        sampleCount: Number(res.sampleCount || 0),
        passScorePercent: Number(res.passScorePercent || 0),
        draftState: res.draftState || null,
        questions: res.questions || [],
        durationSeconds: Number(res.durationSeconds || 0),
        remainingSeconds: Number(res.remainingSeconds || 0),
        elapsedSeconds: Number(res.elapsedSeconds || 0),
        isUntimed: Boolean(res.isUntimed),
        resumed: Boolean(res.resumed),
      });
    } catch (err) {
      showToast(err.message, "danger", 6000);
      if (state.sessionToken) {
        callApi("getPortalData", { sessionToken: state.sessionToken })
          .then(applyPortalPayload)
          .catch(function () {});
      }
    } finally {
      if (clickedBtn) {
        clickedBtn.disabled = false;
        clickedBtn.textContent = origBtnText;
      }
    }
  }

  async function abandonActiveAttempt(attemptId, setId, btnEl) {
    if (!state.sessionToken) return;
    const btn = btnEl || null;
    if (btn) btn.disabled = true;
    try {
      const matchedAtt =
        (setId && state.activeAttemptsBySet && state.activeAttemptsBySet[setId]) ||
        (attemptId &&
          (state.activeAttempts || []).find(function (a) {
            return a.attemptId === attemptId;
          })) ||
        state.activeAttempt;
      const oldId = attemptId || (matchedAtt && matchedAtt.attemptId) || "";
      const targetSetId = setId || (matchedAtt && matchedAtt.setId) || "";
      const res = await callApi("abandonActiveAttempt", {
        sessionToken: state.sessionToken,
        attemptId: oldId,
        setId: targetSetId,
      });
      if (oldId) {
        try {
          localStorage.removeItem(STORAGE_KEYS.EXAM_PREFIX + oldId);
        } catch (_) {}
      }
      if (targetSetId && state.activeAttemptsBySet) {
        delete state.activeAttemptsBySet[targetSetId];
      }
      if (Array.isArray(state.activeAttempts)) {
        state.activeAttempts = state.activeAttempts.filter(function (a) {
          if (!a) return false;
          if (oldId && a.attemptId === oldId) return false;
          if (targetSetId && a.setId === targetSetId) return false;
          return true;
        });
        state.activeAttempt = state.activeAttempts[0] || null;
      }
      state.admin.loaded = false;
      if (res.portalUpdate) {
        applyPortalPayload(res.portalUpdate);
      } else {
        renderPortalDashboard();
        if (state.portalPillar) renderExamSetsCatalog();
      }
      showToast("ยกเลิกชุดข้อสอบที่ทำค้างไว้เรียบร้อยแล้ว");
    } catch (err) {
      showToast(err.message, "danger");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function launchUiDemoMode() {
    launchExamSession({
      isDemo: true,
      attemptId: "DEMO_SAFARI_PREVIEW",
      setId: "ALEVEL_2567",
      setTitle: "ตัวอย่างหน้าจอสอบ A-Level",
      category: "ALEVEL",
      questions: window.APP_CONFIG.UI_DEMO_QUESTIONS || [],
      durationSeconds: 90 * 60,
      remainingSeconds: 90 * 60,
      elapsedSeconds: 0,
      isUntimed: false,
      resumed: false,
    });
  }

  function launchExamSession(opts) {
    stopExamTimer();

    const durLimit = Number(opts.durationSeconds || 0);
    const isUntimed = Boolean(opts.isUntimed) || durLimit === 0;
    const remSec = Number(opts.remainingSeconds || 0);

    state.exam.isDemo = Boolean(opts.isDemo);
    state.exam.attemptId = opts.attemptId;
    state.exam.setId = opts.setId || "";
    state.exam.setTitle = opts.setTitle || getExamSetLabel(opts.setId);
    state.exam.category = opts.category || "ALEVEL";
    state.exam.sampleCount = Number(opts.sampleCount || 0);
    state.exam.passScorePercent = Number(opts.passScorePercent || 0);
    state.exam.draftDirty = false;
    state.exam.questions = opts.questions || [];
    state.exam.currentIndex = 0;
    state.exam.answers = {};
    state.exam.flags = {};
    state.exam.visited = {};
    state.exam.durationLimitSeconds = durLimit;
    state.exam.isUntimed = isUntimed;
    state.exam.warned15 = isUntimed || durLimit < 1800 || remSec <= 15 * 60;
    state.exam.warned5 = isUntimed || durLimit < 600 || remSec <= 5 * 60;
    state.exam.isSubmitting = false;
    state.exam.deadlineMs = isUntimed ? 0 : Date.now() + remSec * 1000;
    state.exam.startedAtMs = Date.now() - Number(opts.elapsedSeconds || 0) * 1000;

    // กู้คืนคำตอบชั่วคราวโดยเทียบระหว่างร่างบนเซิร์ฟเวอร์กับ localStorage (เลือกชุดที่ใหม่กว่า)
    try {
      let localParsed = null;
      const savedRaw = localStorage.getItem(STORAGE_KEYS.EXAM_PREFIX + opts.attemptId);
      if (savedRaw) {
        try {
          localParsed = JSON.parse(savedRaw);
        } catch (_) {
          localParsed = null;
        }
      }
      const serverDraft =
        opts.draftState && typeof opts.draftState === "object" ? opts.draftState : null;
      const localTs = localParsed && Number(localParsed.savedAt || 0) ? Number(localParsed.savedAt) : 0;
      const serverTs = serverDraft && Number(serverDraft.savedAt || 0) ? Number(serverDraft.savedAt) : 0;
      const parsed =
        serverDraft && (!localParsed || serverTs > localTs) ? serverDraft : localParsed;
      if (parsed) {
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

    const titleBadge = document.getElementById("exam-set-title-badge");
    if (titleBadge) {
      titleBadge.textContent = state.exam.setTitle || "";
      titleBadge.classList.toggle("hidden", !state.exam.setTitle);
    }

    document.getElementById("demo-exam-banner").classList.toggle("hidden", !state.exam.isDemo);
    const exitMenuBtn = document.getElementById("btn-exit-to-menu");
    if (exitMenuBtn) exitMenuBtn.classList.toggle("hidden", state.exam.isDemo);

    showView("view-exam");
    renderCurrentQuestion();
    renderExamPalettes();
    updateExamTimerTick();
    state.exam.timerInterval = setInterval(updateExamTimerTick, 500);

    if (opts.resumed) {
      showToast("กู้คืนกระดาษคำตอบและเวลาเรียบร้อยแล้ว");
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
    state.exam.draftDirty = true;
    scheduleDraftServerSync();
  }

  function scheduleDraftServerSync() {
    if (state.exam.isDemo || !state.exam.attemptId || !state.sessionToken) return;
    if (state.exam.draftSyncTimer) {
      clearTimeout(state.exam.draftSyncTimer);
    }
    state.exam.draftSyncTimer = setTimeout(function () {
      state.exam.draftSyncTimer = null;
      flushExamDraftToServer(false);
    }, 15000);
  }

  async function flushExamDraftToServer(force) {
    if (state.exam.isDemo || !state.exam.attemptId || !state.sessionToken || state.exam.isSubmitting) {
      return { ok: true, skipped: true };
    }
    if (!force && !state.exam.draftDirty) {
      return { ok: true, skipped: true };
    }
    const attId = state.exam.attemptId;
    const payload = {
      sessionToken: state.sessionToken,
      attemptId: attId,
      answers: state.exam.answers || {},
      flags: state.exam.flags || {},
      visited: state.exam.visited || {},
      currentIndex: Number(state.exam.currentIndex || 0),
    };
    try {
      const res = await callApi("saveExamDraft", payload);
      if (state.exam.attemptId === attId) {
        state.exam.draftDirty = false;
      }
      return res;
    } catch (_) {
      return { ok: false };
    }
  }

  function stopExamTimer() {
    if (state.exam.timerInterval) {
      clearInterval(state.exam.timerInterval);
      state.exam.timerInterval = null;
    }
    if (state.exam.draftSyncTimer) {
      clearTimeout(state.exam.draftSyncTimer);
      state.exam.draftSyncTimer = null;
    }
  }

  async function exitExamToMenu() {
    if (state.exam.isSubmitting) return;
    const exitBtn = document.getElementById("btn-exit-to-menu");
    const origHtml = exitBtn ? exitBtn.innerHTML : "";
    if (exitBtn) {
      if (exitBtn.disabled) return;
      exitBtn.disabled = true;
      exitBtn.textContent = "กำลังบันทึก...";
    }

    let answeredCount = 0;
    const totalQuestions = (state.exam.questions || []).length;

    try {
      if (!state.exam.isDemo && state.exam.attemptId) {
        persistLocalExamProgress();
        await flushExamDraftToServer(true);

        const answersObj = state.exam.answers || {};
        Object.keys(answersObj).forEach(function (k) {
          if (String(answersObj[k] || "").trim() !== "") answeredCount++;
        });

        const setId = state.exam.setId || "";
        const remSec = state.exam.isUntimed
          ? 0
          : Math.max(0, Math.ceil((state.exam.deadlineMs - Date.now()) / 1000));
        const draftSnapshot = {
          answers: Object.assign({}, state.exam.answers || {}),
          flags: Object.assign({}, state.exam.flags || {}),
          visited: Object.assign({}, state.exam.visited || {}),
          currentIndex: Number(state.exam.currentIndex || 0),
          savedAt: Date.now(),
        };
        const prevAtt =
          (setId && state.activeAttemptsBySet && state.activeAttemptsBySet[setId]) ||
          (state.activeAttempts || []).find(function (a) {
            return a.attemptId === state.exam.attemptId;
          }) ||
          {};
        const updatedAtt = Object.assign({}, prevAtt, {
          attemptId: state.exam.attemptId,
          setId: setId,
          setTitle: state.exam.setTitle || prevAtt.setTitle || getExamSetLabel(setId),
          category: state.exam.category || prevAtt.category || "ALEVEL",
          isUntimed: Boolean(state.exam.isUntimed),
          remainingSeconds: remSec,
          totalQuestions: totalQuestions,
          answeredCount: answeredCount,
          draftState: draftSnapshot,
        });
        if (!state.activeAttemptsBySet || typeof state.activeAttemptsBySet !== "object") {
          state.activeAttemptsBySet = {};
        }
        if (setId) {
          state.activeAttemptsBySet[setId] = updatedAtt;
        }
        const nextList = [updatedAtt];
        (state.activeAttempts || []).forEach(function (a) {
          if (!a) return;
          if (a.attemptId === updatedAtt.attemptId) return;
          if (setId && a.setId === setId) return;
          nextList.push(a);
        });
        state.activeAttempts = nextList;
        state.activeAttempt = nextList[0] || updatedAtt;
      }
    } finally {
      stopExamTimer();
      const mobModal = document.getElementById("modal-mobile-palette");
      if (mobModal) mobModal.classList.add("hidden");
      const confirmModal = document.getElementById("modal-confirm-submit");
      if (confirmModal) confirmModal.classList.add("hidden");
      if (exitBtn) {
        exitBtn.disabled = false;
        exitBtn.innerHTML = origHtml;
      }
    }

    if (state.exam.isDemo && !state.sessionToken) {
      showView("view-auth");
    } else {
      renderPortalDashboard();
      if (state.portalPillar) renderExamSetsCatalog();
      showView("view-portal");
    }
    if (state.exam.isDemo) {
      showToast("ออกจากโหมดทดลองทำแล้ว กลับสู่หน้าเมนูหลัก");
    } else {
      showToast(
        "บันทึกคำตอบไว้แล้ว (" +
          answeredCount +
          "/" +
          totalQuestions +
          " ข้อ) สามารถกลับมาทำต่อได้ทุกเมื่อ"
      );
    }
  }

  function updateExamTimerTick() {
    const display = document.getElementById("exam-timer-display");
    const box = document.getElementById("exam-timer-box");

    if (state.exam.isUntimed) {
      const elapsedSec = Math.max(0, Math.floor((Date.now() - state.exam.startedAtMs) / 1000));
      const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
      const ss = String(elapsedSec % 60).padStart(2, "0");
      if (display) display.textContent = "∞ " + mm + ":" + ss;
      if (box) {
        box.classList.add("untimed");
        box.classList.remove("warn-5", "warn-15");
      }
      return;
    }

    if (box) box.classList.remove("untimed");
    const remSec = Math.max(0, Math.ceil((state.exam.deadlineMs - Date.now()) / 1000));
    const mm = String(Math.floor(remSec / 60)).padStart(2, "0");
    const ss = String(remSec % 60).padStart(2, "0");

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
      const totalMin = Math.round((state.exam.durationLimitSeconds || 5400) / 60);
      if (state.exam.isDemo) {
        showToast("ครบกำหนดเวลา " + totalMin + " นาทีแล้ว (โหมดจำลอง UI)", "warn");
      } else {
        showToast("หมดเวลา " + totalMin + " นาทีแล้ว! ระบบกำลังล็อกกระดาษคำตอบและส่งตรวจทันที", "danger", 8000);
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

    const pts = Number(q.points || (q.questionType === "NUM" ? 5 : 3));
    const choiceCnt = (q.choices && q.choices.length) || 5;
    const numSlotCount = Math.max(1, Number(q.numSlotCount || 1));
    document.getElementById("q-part-label").textContent =
      q.questionType === "MC"
        ? "ปรนัย " + choiceCnt + " ตัวเลือก (" + pts + " คะแนน)"
        : numSlotCount > 1
        ? "อัตนัยเติมคำตอบตัวเลข " + numSlotCount + " ช่อง (" + pts + " คะแนน)"
        : "อัตนัยเติมคำตอบตัวเลข (" + pts + " คะแนน)";

    const numHelp = document.getElementById("q-num-help");
    if (numHelp) {
      const numSpec = getCurrentExamNumericSpec();
      if (numSlotCount > 1) {
        numHelp.innerHTML =
          "<strong>คำชี้แจงการกรอกคำตอบอัตนัย (" +
          numSlotCount +
          " ช่อง • ข้อละ " +
          pts +
          " คะแนน):</strong> กรอกตัวเลขครบทั้ง " +
          numSlotCount +
          " ช่อง (แต่ละช่องจำนวนเต็มสูงสุด " +
          numSpec.intDigits +
          " หลัก และทศนิยม " +
          numSpec.decDigits +
          " ตำแหน่ง <code>" +
          numSpec.patternLabel +
          "</code>) ต้องตอบถูกครบทุกช่องจึงจะได้คะแนนข้อนี้";
      } else {
        numHelp.innerHTML = numSpec.isReview
          ? "<strong>คำชี้แจงการกรอกคำตอบอัตนัย (ข้อละ " +
            pts +
            " คะแนน):</strong> กรอกตัวเลขจำนวนเต็มสูงสุด 8 หลัก และทศนิยมสูงสุด 3 ตำแหน่ง (<code>_ _ _ _ _ _ _ _ . _ _ _</code>) สามารถพิมพ์ตัวเลขปกติในช่องด่วน หรือพิมพ์ทีละหลักก็ได้"
          : "<strong>คำชี้แจงการกรอกคำตอบอัตนัย (ข้อละ " +
            pts +
            " คะแนน):</strong> กรอกตัวเลขจำนวนเต็มสูงสุด 4 หลัก และทศนิยม 2 ตำแหน่ง (<code>_ _ _ _ . _ _</code>) สามารถพิมพ์ตัวเลขปกติในช่องด่วน หรือพิมพ์ทีละหลักก็ได้";
      }
    }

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
    const normQImg = normalizeClientImageUrl(q.questionImageUrl);
    if (normQImg) {
      q.questionImageUrl = normQImg;
      figImg.src = normQImg;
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
      const rawChoiceImg = Array.isArray(q.choiceImages) ? q.choiceImages[cIdx] : "";
      const choiceImgUrl = normalizeClientImageUrl(rawChoiceImg);
      if (choiceImgUrl) {
        const imgWrap = document.createElement("span");
        imgWrap.className = "choice-img-wrap";
        const cImg = document.createElement("img");
        cImg.src = choiceImgUrl;
        cImg.alt = "ภาพตัวเลือก " + (cIdx + 1);
        cImg.className = "choice-img";
        cImg.loading = "lazy";
        const zoomBtn = document.createElement("button");
        zoomBtn.type = "button";
        zoomBtn.className = "choice-zoom-btn";
        zoomBtn.textContent = "🔍 ขยายรูป";
        zoomBtn.addEventListener("click", function (ev) {
          ev.stopPropagation();
          openLightbox(choiceImgUrl);
        });
        imgWrap.appendChild(cImg);
        imgWrap.appendChild(zoomBtn);
        content.appendChild(imgWrap);
      }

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
     6. Numeric Input Widget (_ _ _ _ . _ _ & Retake/Review 8.3 + Multi-Answer)
     ========================================================================== */

  function isReviewNumericCategory(category) {
    const cat = String(category || "").trim().toUpperCase();
    return cat === "LESSON" || cat === "MIDTERM" || cat === "FINAL" || cat === "RETAKE";
  }

  function getNumericFormatSpec(category) {
    if (isReviewNumericCategory(category)) {
      return {
        isReview: true,
        allowMulti: true,
        modeKey: "review11",
        intDigits: 8,
        decDigits: 3,
        totalDigits: 11,
        scale: 1000,
        maxValue: 99999999.999,
        step: "0.001",
        patternLabel: "_ _ _ _ _ _ _ _ . _ _ _",
      };
    }
    return {
      isReview: false,
      allowMulti: false,
      modeKey: "standard6",
      intDigits: 4,
      decDigits: 2,
      totalDigits: 6,
      scale: 100,
      maxValue: 9999.99,
      step: "0.01",
      patternLabel: "_ _ _ _ . _ _",
    };
  }

  function getCurrentExamNumericSpec() {
    return getNumericFormatSpec(state.exam && state.exam.category);
  }

  function normalizeNumericAnswer(rawVal, spec) {
    const activeSpec = spec || getNumericFormatSpec("ALEVEL");
    const cleaned = String(rawVal || "").replace(/,/g, "").trim();
    if (cleaned === "") return "";
    const num = Number(cleaned);
    if (isNaN(num) || num < 0) return "";
    const clamped = Math.min(activeSpec.maxValue, Math.round(num * activeSpec.scale) / activeSpec.scale);
    const parts = clamped.toFixed(activeSpec.decDigits).split(".");
    return parts[0].padStart(activeSpec.intDigits, "0") + "." + parts[1];
  }

  function normalizeNumberTo6Digits(rawVal) {
    return normalizeNumericAnswer(rawVal, getNumericFormatSpec("ALEVEL"));
  }

  function formatHumanNumeric(val) {
    const cleaned = String(val || "").replace(/^'/, "").replace(/,/g, "").trim();
    if (!cleaned) return "";
    const num = Number(cleaned);
    if (isNaN(num)) return cleaned;
    return String(num);
  }

  function parseClientNumericAnswerKey(raw, spec, strict) {
    const MAX_SLOTS = 6;
    const MAX_ALTS = 8;
    const activeSpec = spec || getNumericFormatSpec("ALEVEL");
    const cleaned = String(raw || "").replace(/^'/, "").trim();
    const errRange = activeSpec.isReview
      ? "คำตอบเติมคำต้องเป็นตัวเลขตั้งแต่ 0 ถึง 99,999,999.999 (สูงสุด 8 หลัก ทศนิยม 3 ตำแหน่ง)"
      : "คำตอบเติมคำต้องเป็นตัวเลขตั้งแต่ 0 ถึง 9999.99";

    if (!cleaned) {
      return strict
        ? { ok: false, slots: [], canonical: "", error: errRange }
        : { ok: true, slots: [], canonical: "" };
    }

    if (!activeSpec.allowMulti) {
      const hasMultiSyntax = cleaned.indexOf(";") !== -1 || /\||\s+(?:หรือ|or)\s+/i.test(cleaned);
      if (hasMultiSyntax) {
        if (strict) {
          return {
            ok: false,
            slots: [],
            canonical: "",
            error: "ข้อสอบหมวดนี้รองรับคำตอบอัตนัย 1 ช่อง 1 คำตอบ (0 ถึง 9999.99) เท่านั้น",
          };
        }
        const firstPart = cleaned.split(";")[0].split(/\||\s+(?:หรือ|or)\s+/i)[0].replace(/,/g, "").trim();
        const firstNum = Number(firstPart);
        if (!firstPart || isNaN(firstNum) || firstNum < 0 || firstNum > activeSpec.maxValue) {
          return { ok: true, slots: [], canonical: "" };
        }
        const fSingle = normalizeNumericAnswer(firstPart, activeSpec);
        return { ok: true, slots: [[fSingle]], canonical: fSingle };
      }
      const tok = cleaned.replace(/,/g, "").trim();
      const num = Number(tok);
      if (!tok || isNaN(num) || num < 0 || num > activeSpec.maxValue) {
        return strict
          ? { ok: false, slots: [], canonical: "", error: errRange }
          : { ok: true, slots: [], canonical: "" };
      }
      const fmt = normalizeNumericAnswer(tok, activeSpec);
      return { ok: true, slots: [[fmt]], canonical: fmt };
    }

    const rawSlots = cleaned.split(";");
    if (strict && rawSlots.length > MAX_SLOTS) {
      return {
        ok: false,
        slots: [],
        canonical: "",
        error: "คำตอบอัตนัย 1 ข้อรองรับได้สูงสุด " + MAX_SLOTS + " ช่องคำตอบ",
      };
    }

    const slots = [];
    for (let s = 0; s < rawSlots.length; s++) {
      const slotRaw = String(rawSlots[s] || "").trim();
      if (!slotRaw) {
        if (strict) {
          return {
            ok: false,
            slots: [],
            canonical: "",
            error: "กรุณากรอกคำตอบในช่องที่ " + (s + 1) + " ให้ครบถ้วน (หรือลบเครื่องหมาย ; ส่วนเกิน)",
          };
        }
        continue;
      }

      const rawAlts = slotRaw.split(/\||\s+(?:หรือ|or)\s+/i);
      if (strict && rawAlts.length > MAX_ALTS) {
        return {
          ok: false,
          slots: [],
          canonical: "",
          error: "ช่องคำตอบที่ " + (s + 1) + " รองรับคำตอบที่เป็นไปได้สูงสุด " + MAX_ALTS + " ค่า",
        };
      }

      const slotVals = [];
      const seen = {};
      for (let a = 0; a < rawAlts.length; a++) {
        const tok = String(rawAlts[a] || "").replace(/,/g, "").trim();
        if (!tok) {
          if (strict) {
            return {
              ok: false,
              slots: [],
              canonical: "",
              error: "พบคำตอบว่างคั่นด้วยเครื่องหมาย | ในช่องคำตอบที่ " + (s + 1),
            };
          }
          continue;
        }
        const num = Number(tok);
        if (isNaN(num) || num < 0 || num > activeSpec.maxValue) {
          if (strict) {
            return { ok: false, slots: [], canonical: "", error: errRange };
          }
          continue;
        }
        const fmt = normalizeNumericAnswer(tok, activeSpec);
        if (!seen[fmt]) {
          seen[fmt] = true;
          slotVals.push(fmt);
        }
        if (slotVals.length >= MAX_ALTS) break;
      }

      if (!slotVals.length) {
        if (strict) {
          return { ok: false, slots: [], canonical: "", error: errRange };
        }
        continue;
      }
      slots.push(slotVals);
      if (slots.length >= MAX_SLOTS) break;
    }

    if (!slots.length) {
      return strict
        ? { ok: false, slots: [], canonical: "", error: errRange }
        : { ok: true, slots: [], canonical: "" };
    }

    const canonical = slots
      .map(function (alts) {
        return alts.join("|");
      })
      .join(";");
    return { ok: true, slots: slots, canonical: canonical };
  }

  function formatReadableNumericKey(raw, spec) {
    const activeSpec = spec || getNumericFormatSpec("RETAKE");
    const parsed = parseClientNumericAnswerKey(raw, { ...activeSpec, allowMulti: true }, false);
    return parsed.slots
      .map(function (alts) {
        return alts.map(formatHumanNumeric).join(" | ");
      })
      .join("; ");
  }

  function formatDisplayAlternatives(alts) {
    return (Array.isArray(alts) ? alts : [])
      .map(formatHumanNumeric)
      .filter(Boolean)
      .join(" หรือ ");
  }

  function hasAnyQuestionAnswer(rawAns) {
    return String(rawAns || "").replace(/;/g, "").trim() !== "";
  }

  function isQuestionFullyAnswered(q, rawAns) {
    if (!q) return false;
    if (q.questionType === "NUM") {
      const slotCount = Math.max(1, Number(q.numSlotCount || 1));
      if (slotCount <= 1) return hasAnyQuestionAnswer(rawAns);
      const raw = String(rawAns || "");
      if (!raw) return false;
      const parts = raw.split(";");
      if (parts.length < slotCount) return false;
      for (let i = 0; i < slotCount; i++) {
        if (!String(parts[i] || "").trim()) return false;
      }
      return true;
    }
    return String(rawAns || "").trim() !== "";
  }

  function ensureDigitGridForSpec(spec) {
    const grid = document.getElementById("digit-grid-row");
    const quickInput = document.getElementById("input-num-quick");
    const activeSpec = spec || getCurrentExamNumericSpec();
    if (quickInput) {
      quickInput.placeholder = activeSpec.isReview
        ? "พิมพ์ตัวเลข เช่น 25.125 หรือ 12500000 แล้วจัดรูปแบบอัตโนมัติ"
        : "พิมพ์ตัวเลข เช่น 25.5 หรือ 120 แล้วจัดรูปแบบอัตโนมัติ";
    }
    if (!grid) return;

    const currentMode = grid.dataset.mode || "standard6";
    grid.classList.toggle("is-extended", Boolean(activeSpec.isReview));
    grid.setAttribute(
      "aria-label",
      activeSpec.isReview ? "ช่องตัวเลข 8 หลัก ทศนิยม 3 ตำแหน่ง" : "ช่องตัวเลข 6 หลัก"
    );
    if (currentMode === activeSpec.modeKey && grid.querySelectorAll(".digit-cell").length === activeSpec.totalDigits) {
      return;
    }

    const intLabels = activeSpec.isReview
      ? ["หลักสิบล้าน", "หลักล้าน", "หลักแสน", "หลักหมื่น", "หลักพัน", "หลักร้อย", "หลักสิบ", "หลักหน่วย"]
      : ["หลักพัน", "หลักร้อย", "หลักสิบ", "หลักหน่วย"];
    const parts = [];
    for (let i = 0; i < activeSpec.intDigits; i++) {
      parts.push(
        '<input id="digit-' +
          i +
          '" data-digit-idx="' +
          i +
          '" class="digit-cell" type="text" inputmode="numeric" maxlength="1" aria-label="' +
          escapeHtml(intLabels[i] || "หลักที่ " + (i + 1)) +
          '" />'
      );
    }
    parts.push('<span class="digit-dot" aria-hidden="true">.</span>');
    for (let d = 0; d < activeSpec.decDigits; d++) {
      const idx = activeSpec.intDigits + d;
      parts.push(
        '<input id="digit-' +
          idx +
          '" data-digit-idx="' +
          idx +
          '" class="digit-cell" type="text" inputmode="numeric" maxlength="1" aria-label="ทศนิยมตำแหน่งที่ ' +
          (d + 1) +
          '" />'
      );
    }
    grid.innerHTML = parts.join("");
    grid.dataset.mode = activeSpec.modeKey;
  }

  function getMultiNumSlotValues(q, spec) {
    const activeSpec = spec || getCurrentExamNumericSpec();
    const slotCount = Math.max(1, Number((q && q.numSlotCount) || 1));
    const raw = String((q && state.exam.answers[q.questionId]) || "");
    const parts = raw === "" ? [] : raw.split(";");
    const vals = [];
    for (let i = 0; i < slotCount; i++) {
      const p = String(parts[i] || "").trim();
      vals.push(p && /^\d+(?:\.\d+)?$/.test(p) ? normalizeNumericAnswer(p, activeSpec) : "");
    }
    return vals;
  }

  function writeMultiNumSlotValues(q, values) {
    if (!q) return;
    const anyFilled = values.some(function (v) {
      return Boolean(v);
    });
    if (anyFilled) {
      state.exam.answers[q.questionId] = values.join(";");
    } else {
      delete state.exam.answers[q.questionId];
    }
  }

  function updateMultiNumProgressUI(q, values) {
    const wrap = document.getElementById("q-num-multi-wrap");
    if (!wrap || !q) return;
    const slotCount = Math.max(1, Number(q.numSlotCount || 1));
    let filledCount = 0;
    for (let i = 0; i < slotCount; i++) {
      const val = values[i] || "";
      if (val) filledCount++;
      const card = wrap.querySelector('.num-slot-card[data-slot-idx="' + i + '"]');
      const statusEl = card ? card.querySelector(".num-slot-status") : null;
      if (statusEl) {
        statusEl.classList.toggle("is-filled", Boolean(val));
        statusEl.textContent = val ? "✓ " + val : "ยังไม่ได้ตอบ";
      }
    }
    const progEl = wrap.querySelector(".num-multi-progress");
    if (progEl) {
      progEl.classList.toggle("is-complete", filledCount === slotCount);
      progEl.classList.toggle("is-partial", filledCount > 0 && filledCount < slotCount);
      progEl.textContent =
        filledCount === slotCount
          ? "✓ กรอกครบทั้ง " + slotCount + " ช่องแล้ว"
          : "กรอกแล้ว " + filledCount + " / " + slotCount + " ช่อง";
    }
  }

  function renderMultiNumAnswerBoxes(q, spec) {
    const wrap = document.getElementById("q-num-multi-wrap");
    if (!wrap || !q) return;
    const activeSpec = spec || getCurrentExamNumericSpec();
    const slotCount = Math.max(2, Number(q.numSlotCount || 2));
    const labels = Array.isArray(q.numSlotLabels) ? q.numSlotLabels : [];
    const savedVals = getMultiNumSlotValues(q, activeSpec);
    writeMultiNumSlotValues(q, savedVals);

    wrap.innerHTML = "";
    const listEl = document.createElement("div");
    listEl.className = "num-multi-slots-list";

    const intLabels = activeSpec.isReview
      ? ["หลักสิบล้าน", "หลักล้าน", "หลักแสน", "หลักหมื่น", "หลักพัน", "หลักร้อย", "หลักสิบ", "หลักหน่วย"]
      : ["หลักพัน", "หลักร้อย", "หลักสิบ", "หลักหน่วย"];

    for (let si = 0; si < slotCount; si++) {
      const val = savedVals[si] || "";
      const card = document.createElement("div");
      card.className = "num-slot-card";
      card.setAttribute("data-slot-idx", String(si));

      const head = document.createElement("div");
      head.className = "num-slot-head";

      const titleEl = document.createElement("div");
      titleEl.className = "num-slot-title";
      const baseSpan = document.createElement("span");
      baseSpan.textContent = "ช่องคำตอบที่ " + (si + 1);
      titleEl.appendChild(baseSpan);
      const lbl = String(labels[si] || "").trim();
      if (lbl) {
        titleEl.appendChild(document.createTextNode(" : "));
        const lblSpan = document.createElement("span");
        setMathText(lblSpan, lbl);
        titleEl.appendChild(lblSpan);
      }

      const statusEl = document.createElement("span");
      statusEl.className = "num-slot-status" + (val ? " is-filled" : "");
      statusEl.textContent = val ? "✓ " + val : "ยังไม่ได้ตอบ";

      head.appendChild(titleEl);
      head.appendChild(statusEl);
      card.appendChild(head);

      const quickRow = document.createElement("div");
      quickRow.className = "num-slot-quick-row";

      const quickInp = document.createElement("input");
      quickInp.type = "text";
      quickInp.inputMode = "decimal";
      quickInp.className = "form-input num-slot-quick-input";
      quickInp.setAttribute("data-slot-idx", String(si));
      quickInp.placeholder = activeSpec.isReview
        ? "พิมพ์ตัวเลขช่องที่ " + (si + 1) + " เช่น 25.125"
        : "พิมพ์ตัวเลขช่องที่ " + (si + 1) + " เช่น 25.5";
      quickInp.setAttribute("aria-label", "พิมพ์คำตอบช่องที่ " + (si + 1));
      quickInp.value = val ? formatHumanNumeric(val) : "";

      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "btn btn-secondary btn-sm btn-clear-num-slot";
      clearBtn.setAttribute("data-slot-idx", String(si));
      clearBtn.textContent = "ล้างช่องนี้";

      quickRow.appendChild(quickInp);
      quickRow.appendChild(clearBtn);
      card.appendChild(quickRow);

      const gridRow = document.createElement("div");
      gridRow.className = "digit-grid-row" + (activeSpec.isReview ? " is-extended" : "");
      gridRow.setAttribute("role", "group");
      gridRow.setAttribute("aria-label", "ช่องตัวเลขช่องที่ " + (si + 1));

      const digitsOnly = val ? val.replace(".", "") : "";
      for (let i = 0; i < activeSpec.intDigits; i++) {
        const dInp = document.createElement("input");
        dInp.type = "text";
        dInp.inputMode = "numeric";
        dInp.maxLength = 1;
        dInp.className = "digit-cell num-slot-digit-cell";
        dInp.setAttribute("data-slot-idx", String(si));
        dInp.setAttribute("data-digit-idx", String(i));
        dInp.setAttribute("aria-label", "ช่องที่ " + (si + 1) + " " + (intLabels[i] || "หลักที่ " + (i + 1)));
        dInp.value = digitsOnly ? digitsOnly[i] || "" : "";
        gridRow.appendChild(dInp);
      }

      const dotSpan = document.createElement("span");
      dotSpan.className = "digit-dot";
      dotSpan.setAttribute("aria-hidden", "true");
      dotSpan.textContent = ".";
      gridRow.appendChild(dotSpan);

      for (let d = 0; d < activeSpec.decDigits; d++) {
        const idx = activeSpec.intDigits + d;
        const dInp = document.createElement("input");
        dInp.type = "text";
        dInp.inputMode = "numeric";
        dInp.maxLength = 1;
        dInp.className = "digit-cell num-slot-digit-cell";
        dInp.setAttribute("data-slot-idx", String(si));
        dInp.setAttribute("data-digit-idx", String(idx));
        dInp.setAttribute("aria-label", "ช่องที่ " + (si + 1) + " ทศนิยมตำแหน่งที่ " + (d + 1));
        dInp.value = digitsOnly ? digitsOnly[idx] || "" : "";
        gridRow.appendChild(dInp);
      }

      card.appendChild(gridRow);
      listEl.appendChild(card);
    }

    const footer = document.createElement("div");
    footer.className = "num-multi-footer";
    const progSpan = document.createElement("span");
    progSpan.className = "num-multi-progress";
    const clearAllBtn = document.createElement("button");
    clearAllBtn.type = "button";
    clearAllBtn.className = "btn btn-ghost btn-sm btn-clear-all-num-slots";
    clearAllBtn.textContent = "ล้างคำตอบทุกช่อง";

    footer.appendChild(progSpan);
    footer.appendChild(clearAllBtn);

    wrap.appendChild(listEl);
    wrap.appendChild(footer);
    updateMultiNumProgressUI(q, savedVals);
  }

  function syncMultiNumSlotFromDigits(slotIdx) {
    const q = state.exam.questions[state.exam.currentIndex];
    if (!q || q.questionType !== "NUM") return;
    const spec = getCurrentExamNumericSpec();
    const wrap = document.getElementById("q-num-multi-wrap");
    const card = wrap ? wrap.querySelector('.num-slot-card[data-slot-idx="' + slotIdx + '"]') : null;
    if (!card) return;

    const vals = [];
    let anyFilled = false;
    for (let i = 0; i < spec.totalDigits; i++) {
      const cell = card.querySelector('.num-slot-digit-cell[data-digit-idx="' + i + '"]');
      const ch = cell ? cell.value.replace(/\D/g, "").slice(0, 1) : "";
      if (cell) cell.value = ch;
      if (ch !== "") anyFilled = true;
      vals.push(ch);
    }

    const slotVals = getMultiNumSlotValues(q, spec);
    const quickInp = card.querySelector(".num-slot-quick-input");
    if (!anyFilled) {
      slotVals[slotIdx] = "";
      if (quickInp) quickInp.value = "";
    } else {
      const padded = vals.map(function (v) {
        return v === "" ? "0" : v;
      });
      const formatted =
        padded.slice(0, spec.intDigits).join("") +
        "." +
        padded.slice(spec.intDigits, spec.totalDigits).join("");
      slotVals[slotIdx] = formatted;
      if (quickInp) quickInp.value = formatHumanNumeric(formatted);
    }

    writeMultiNumSlotValues(q, slotVals);
    updateMultiNumProgressUI(q, slotVals);
    renderExamPalettes();
    updateProgressCounter();
    persistLocalExamProgress();
  }

  function syncMultiNumSlotFromInput(slotIdx, fillCellsImmediately) {
    const q = state.exam.questions[state.exam.currentIndex];
    if (!q || q.questionType !== "NUM") return;
    const spec = getCurrentExamNumericSpec();
    const wrap = document.getElementById("q-num-multi-wrap");
    const card = wrap ? wrap.querySelector('.num-slot-card[data-slot-idx="' + slotIdx + '"]') : null;
    const quickInp = card ? card.querySelector(".num-slot-quick-input") : null;
    if (!card || !quickInp) return;

    const raw = quickInp.value.replace(/[^0-9.]/g, "");
    const slotVals = getMultiNumSlotValues(q, spec);
    if (raw.trim() === "") {
      slotVals[slotIdx] = "";
      for (let i = 0; i < spec.totalDigits; i++) {
        const cell = card.querySelector('.num-slot-digit-cell[data-digit-idx="' + i + '"]');
        if (cell) cell.value = "";
      }
      if (fillCellsImmediately) quickInp.value = "";
    } else {
      const formatted = normalizeNumericAnswer(raw, spec);
      if (formatted) {
        slotVals[slotIdx] = formatted;
        const digitsOnly = formatted.replace(".", "");
        for (let i = 0; i < spec.totalDigits; i++) {
          const cell = card.querySelector('.num-slot-digit-cell[data-digit-idx="' + i + '"]');
          if (cell) cell.value = digitsOnly[i] || "";
        }
        if (fillCellsImmediately) {
          quickInp.value = formatHumanNumeric(formatted);
        }
      }
    }

    writeMultiNumSlotValues(q, slotVals);
    updateMultiNumProgressUI(q, slotVals);
    renderExamPalettes();
    updateProgressCounter();
    persistLocalExamProgress();
  }

  function clearMultiNumSlot(slotIdx) {
    const q = state.exam.questions[state.exam.currentIndex];
    if (!q || q.questionType !== "NUM") return;
    const spec = getCurrentExamNumericSpec();
    const wrap = document.getElementById("q-num-multi-wrap");
    const card = wrap ? wrap.querySelector('.num-slot-card[data-slot-idx="' + slotIdx + '"]') : null;
    if (!card) return;
    const quickInp = card.querySelector(".num-slot-quick-input");
    if (quickInp) quickInp.value = "";
    card.querySelectorAll(".num-slot-digit-cell").forEach(function (c) {
      c.value = "";
    });
    const slotVals = getMultiNumSlotValues(q, spec);
    slotVals[slotIdx] = "";
    writeMultiNumSlotValues(q, slotVals);
    updateMultiNumProgressUI(q, slotVals);
    renderExamPalettes();
    updateProgressCounter();
    persistLocalExamProgress();
  }

  function clearAllMultiNumSlots() {
    const q = state.exam.questions[state.exam.currentIndex];
    if (!q || q.questionType !== "NUM") return;
    const spec = getCurrentExamNumericSpec();
    const wrap = document.getElementById("q-num-multi-wrap");
    if (wrap) {
      wrap.querySelectorAll(".num-slot-quick-input").forEach(function (inp) {
        inp.value = "";
      });
      wrap.querySelectorAll(".num-slot-digit-cell").forEach(function (c) {
        c.value = "";
      });
    }
    const slotCount = Math.max(1, Number(q.numSlotCount || 1));
    const emptyVals = [];
    for (let i = 0; i < slotCount; i++) emptyVals.push("");
    writeMultiNumSlotValues(q, emptyVals);
    updateMultiNumProgressUI(q, emptyVals);
    renderExamPalettes();
    updateProgressCounter();
    persistLocalExamProgress();
  }

  function renderNumAnswerBox(q) {
    const spec = getCurrentExamNumericSpec();
    const slotCount = Math.max(1, Number((q && q.numSlotCount) || 1));
    const labels = Array.isArray(q && q.numSlotLabels) ? q.numSlotLabels : [];
    const singleWrap = document.getElementById("q-num-single-wrap");
    const multiWrap = document.getElementById("q-num-multi-wrap");

    if (slotCount > 1 && multiWrap) {
      if (singleWrap) singleWrap.classList.add("hidden");
      multiWrap.classList.remove("hidden");
      renderMultiNumAnswerBoxes(q, spec);
      return;
    }

    if (singleWrap) singleWrap.classList.remove("hidden");
    if (multiWrap) {
      multiWrap.classList.add("hidden");
      multiWrap.innerHTML = "";
    }

    const singleLabelEl = document.getElementById("q-num-single-label");
    if (singleLabelEl) {
      const lbl = String(labels[0] || "").trim();
      if (lbl) {
        setMathText(singleLabelEl, lbl);
        singleLabelEl.classList.remove("hidden");
      } else {
        singleLabelEl.textContent = "";
        singleLabelEl.classList.add("hidden");
      }
    }

    ensureDigitGridForSpec(spec);
    const rawSaved = String(state.exam.answers[q.questionId] || "").split(";")[0].trim();
    const quickInput = document.getElementById("input-num-quick");
    const codePreview = document.getElementById("num-formatted-code");
    const normalizedSaved =
      rawSaved && /^\d+(?:\.\d+)?$/.test(rawSaved)
        ? normalizeNumericAnswer(rawSaved, spec)
        : "";

    if (normalizedSaved) {
      state.exam.answers[q.questionId] = normalizedSaved;
      const digitsOnly = normalizedSaved.replace(".", "");
      for (let i = 0; i < spec.totalDigits; i++) {
        const cell = document.getElementById("digit-" + i);
        if (cell) cell.value = digitsOnly[i] || "";
      }
      quickInput.value = formatHumanNumeric(normalizedSaved);
      codePreview.textContent = normalizedSaved;
    } else {
      for (let i = 0; i < spec.totalDigits; i++) {
        const cell = document.getElementById("digit-" + i);
        if (cell) cell.value = "";
      }
      quickInput.value = "";
      codePreview.textContent = "ยังไม่ได้ระบุคำตอบ";
    }
  }

  function syncFromDigitCells() {
    const q = state.exam.questions[state.exam.currentIndex];
    if (!q || q.questionType !== "NUM") return;

    const spec = getCurrentExamNumericSpec();
    ensureDigitGridForSpec(spec);

    const vals = [];
    let anyFilled = false;
    for (let i = 0; i < spec.totalDigits; i++) {
      const cell = document.getElementById("digit-" + i);
      const ch = cell ? cell.value.replace(/\D/g, "").slice(0, 1) : "";
      if (cell) cell.value = ch;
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
      const formatted =
        padded.slice(0, spec.intDigits).join("") +
        "." +
        padded.slice(spec.intDigits, spec.totalDigits).join("");
      state.exam.answers[q.questionId] = formatted;
      codePreview.textContent = formatted;
      quickInput.value = formatHumanNumeric(formatted);
    }

    renderExamPalettes();
    updateProgressCounter();
    persistLocalExamProgress();
  }

  function syncFromQuickNumberInput(fillCellsImmediately) {
    const q = state.exam.questions[state.exam.currentIndex];
    if (!q || q.questionType !== "NUM") return;

    const spec = getCurrentExamNumericSpec();
    ensureDigitGridForSpec(spec);

    const quickInput = document.getElementById("input-num-quick");
    const codePreview = document.getElementById("num-formatted-code");
    const raw = quickInput.value.replace(/[^0-9.]/g, "");

    if (raw.trim() === "") {
      delete state.exam.answers[q.questionId];
      for (let i = 0; i < spec.totalDigits; i++) {
        const cell = document.getElementById("digit-" + i);
        if (cell) cell.value = "";
      }
      codePreview.textContent = "ยังไม่ได้ระบุคำตอบ";
    } else {
      const formatted = normalizeNumericAnswer(raw, spec);
      if (formatted) {
        state.exam.answers[q.questionId] = formatted;
        codePreview.textContent = formatted;
        const digitsOnly = formatted.replace(".", "");
        for (let i = 0; i < spec.totalDigits; i++) {
          const cell = document.getElementById("digit-" + i);
          if (cell) cell.value = digitsOnly[i] || "";
        }
        if (fillCellsImmediately) {
          quickInput.value = formatHumanNumeric(formatted);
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
      if (isQuestionFullyAnswered(q, state.exam.answers[q.questionId] || "")) {
        highestAnsweredIdx = idx;
      }
    });

    let answeredCount = 0;
    const skippedSeqs = [];
    const statuses = qs.map(function (q, idx) {
      const ans = state.exam.answers[q.questionId] || "";
      const isAns = isQuestionFullyAnswered(q, ans);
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
    const mcStatuses = info.statuses.filter(function (st) {
      return st.q.questionType === "MC";
    });
    const numStatuses = info.statuses.filter(function (st) {
      return st.q.questionType !== "MC";
    });

    const containers = [
      {
        mc: document.getElementById("palette-grid-mc"),
        mcLbl: document.getElementById("side-label-mc"),
        num: document.getElementById("palette-grid-num"),
        numLbl: document.getElementById("side-label-num"),
        closeModal: false,
      },
      {
        mc: document.getElementById("mobile-palette-mc"),
        mcLbl: document.getElementById("mob-label-mc"),
        num: document.getElementById("mobile-palette-num"),
        numLbl: document.getElementById("mob-label-num"),
        closeModal: true,
      },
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

    const mobTitleEl = document.getElementById("modal-palette-title");
    if (mobTitleEl) {
      mobTitleEl.textContent = "สถานะกระดาษคำตอบ (" + info.statuses.length + " ข้อ)";
    }

    containers.forEach(function (pair) {
      if (!pair.mc || !pair.num) return;
      pair.mc.innerHTML = "";
      pair.num.innerHTML = "";

      pair.mc.classList.toggle("hidden", mcStatuses.length === 0);
      if (pair.mcLbl) {
        pair.mcLbl.classList.toggle("hidden", mcStatuses.length === 0);
        if (mcStatuses.length > 0) {
          const firstMc = mcStatuses[0].q.seqNo;
          const lastMc = mcStatuses[mcStatuses.length - 1].q.seqNo;
          pair.mcLbl.textContent =
            numStatuses.length > 0
              ? "ตอนที่ 1 : ปรนัย (ข้อ " + firstMc + "–" + lastMc + ")"
              : "ข้อสอบปรนัย (ข้อ " + firstMc + "–" + lastMc + ")";
        }
      }

      pair.num.classList.toggle("hidden", numStatuses.length === 0);
      if (pair.numLbl) {
        pair.numLbl.classList.toggle("hidden", numStatuses.length === 0);
        if (numStatuses.length > 0) {
          const firstNum = numStatuses[0].q.seqNo;
          const lastNum = numStatuses[numStatuses.length - 1].q.seqNo;
          pair.numLbl.textContent =
            mcStatuses.length > 0
              ? "ตอนที่ 2 : เติมคำตอบตัวเลข (ข้อ " + firstNum + "–" + lastNum + ")"
              : "เติมคำตอบตัวเลข (ข้อ " + firstNum + "–" + lastNum + ")";
        }
      }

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
          : "เช็กข้อสอบ (" + total + " ข้อ)";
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
      state.admin.loaded = false;
      state.review.returnView = "view-portal";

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
    const backBtn = document.getElementById("btn-back-to-portal");
    if (backBtn) {
      backBtn.textContent =
        state.review.returnView === "view-admin"
          ? "← กลับหน้าแดชบอร์ดครู (Admin)"
          : "← กลับหน้าแดชบอร์ดนักเรียน";
    }

    const stuBadge = document.getElementById("review-student-badge");
    if (stuBadge) {
      const isOtherStudent =
        s.studentEmail &&
        s.studentEmail.toLowerCase() !== String(state.email || "").toLowerCase();
      if (isOtherStudent || state.review.returnView === "view-admin") {
        stuBadge.textContent =
          "ผู้เข้าสอบ: " + (s.studentName || s.studentEmail || "นักเรียน") + " (" + (s.studentEmail || "") + ")";
        stuBadge.classList.remove("hidden");
      } else {
        stuBadge.classList.add("hidden");
      }
    }

    const maxScore = Number(s.maxScore || 100);
    const pct = Number(s.scorePercent !== undefined ? s.scorePercent : (maxScore > 0 ? (s.totalScore * 100) / maxScore : 0));
    const mcMax = s.mcMaxScore !== undefined ? Number(s.mcMaxScore) : 75;
    const numMax = s.numMaxScore !== undefined ? Number(s.numMaxScore) : 25;

    document.getElementById("review-total-score").textContent = String(s.totalScore);
    const maxLbl = document.getElementById("review-max-score-label");
    if (maxLbl) {
      maxLbl.textContent = "เต็ม " + maxScore + " คะแนน (" + pct.toFixed(1) + "%)";
    }

    const durMinLabel = s.durationLimitSeconds > 0 ? Math.round(s.durationLimitSeconds / 60) + " นาที" : "";
    document.getElementById("review-headline").textContent =
      s.status === "TIMEOUT_SUBMITTED"
        ? "หมดเวลา" + (durMinLabel ? " " + durMinLabel : "") + " — สรุปผลคะแนนสอบ"
        : "ส่งข้อสอบสำเร็จ — สรุปผลคะแนนสอบ";
    document.getElementById("review-submeta").textContent =
      "ชุดข้อสอบ: " + getExamSetLabel(s.setId || s.examMode, s.setTitle) + " • ส่งเมื่อ " + s.submittedAt;

    const mcChip = document.getElementById("review-mc-chip");
    const numChip = document.getElementById("review-num-chip");
    if (mcChip) mcChip.classList.toggle("hidden", mcMax <= 0);
    if (numChip) numChip.classList.toggle("hidden", numMax <= 0);
    document.getElementById("review-mc-score").textContent = s.mcScore + " / " + mcMax;
    document.getElementById("review-num-score").textContent = s.numScore + " / " + numMax;
    document.getElementById("review-duration").textContent = s.durationDisplay;
    document.getElementById("review-weak-chapters").textContent =
      "บทที่ควรทบทวนในชุดนี้: " + (s.weakChapters || "—");

    const rTargetSetId = s.setId || s.examMode || "";
    const rSetObj = (state.examSets || []).find(function (x) {
      return x.setId === rTargetSetId;
    }) || null;
    const rPassThreshold = Number(s.passScorePercent || (rSetObj && rSetObj.passScorePercent) || 0);
    const rSampleCount = Number(s.sampleCount || (rSetObj && rSetObj.sampleCount) || 0);
    const rMaxScore = Number(s.maxScore || 0);
    const rTotalScore = Number(s.totalScore || 0);
    const rPercent = rMaxScore > 0 ? Math.round((rTotalScore / rMaxScore) * 1000) / 10 : Number(s.percent || 0);
    const rAttemptPassed =
      typeof s.passed === "boolean" ? s.passed : rPassThreshold > 0 ? rPercent >= rPassThreshold : false;
    const rBestPct = rSetObj && rSetObj.myBestPercent !== undefined ? Number(rSetObj.myBestPercent || 0) : rPercent;
    const rEverPassed = Boolean(
      (rSetObj && rSetObj.myPassed) || rAttemptPassed || (rPassThreshold > 0 && rBestPct >= rPassThreshold)
    );

    const passBanner = document.getElementById("review-pass-banner");
    if (passBanner) {
      if (rPassThreshold > 0) {
        passBanner.className = "review-pass-banner " + (rAttemptPassed ? "is-passed" : "is-not-passed");
        const bestNote =
          rSetObj && Number(rSetObj.myAttemptsCount || 0) > 1
            ? " • คะแนนสูงสุดสะสมของบัญชีนี้: " +
              (rSetObj.myBestScore || 0) +
              "/" +
              (rSetObj.myBestMaxScore || rMaxScore) +
              " (" +
              rBestPct +
              "%)"
            : "";
        if (rAttemptPassed) {
          passBanner.innerHTML =
            "<strong>🎉 ผ่านเกณฑ์สอบซ่อมแล้ว!</strong> รอบนี้ทำได้ " +
            rPercent +
            "% (เกณฑ์ผ่าน " +
            rPassThreshold +
            "%) ระบบบันทึกสถานะ <strong>ผ่านแล้ว</strong> ผูกกับบัญชี " +
            escapeHtml(state.email || "") +
            escapeHtml(bestNote);
        } else if (rEverPassed) {
          passBanner.innerHTML =
            "<strong>ℹ️ รอบนี้ได้ " +
            rPercent +
            "% (ยังไม่ถึงเกณฑ์ " +
            rPassThreshold +
            "%)</strong> — บัญชีนี้เคยสอบผ่านแล้วด้วยคะแนนสูงสุด " +
            rBestPct +
            "% สามารถสุ่มทำเพิ่มได้ตลอด";
        } else {
          passBanner.innerHTML =
            "<strong>⏳ ยังไม่ผ่านเกณฑ์ (ได้ " +
            rPercent +
            "% / เกณฑ์ผ่าน " +
            rPassThreshold +
            "%)</strong> — กดปุ่มทำรอบใหม่เพื่อสุ่มโจทย์ทำได้ไม่จำกัดครั้งจนกว่าจะผ่าน" +
            escapeHtml(bestNote);
        }
      } else {
        passBanner.className = "review-pass-banner hidden";
        passBanner.innerHTML = "";
      }
    }

    const retryBtn = document.getElementById("btn-retry-exam-set");
    if (retryBtn) {
      const canRetry =
        state.review.returnView !== "view-admin" &&
        Boolean(rTargetSetId) &&
        (state.isAdmin || (state.systemStatus && state.systemStatus.isOpen)) &&
        (!rSetObj || rSetObj.isOpen !== false);
      retryBtn.classList.toggle("hidden", !canRetry);
      retryBtn.setAttribute("data-set-id", rTargetSetId);
      const isRetakeStyle = rSampleCount > 0 || (s.category || (rSetObj && rSetObj.category)) === "RETAKE";
      retryBtn.textContent = isRetakeStyle ? "↻ สุ่มทำสอบซ่อมรอบใหม่" : "↻ ทำชุดข้อสอบนี้อีกครั้ง";
    }

    // Chapter breakdown cards
    const cbBox = document.getElementById("review-chapter-breakdown");
    cbBox.innerHTML = state.review.chapterBreakdown
      .map(function (c) {
        const full = c.correct === c.total;
        return (
          '<div style="padding:10px 14px; border-radius:10px; border:1px solid var(--border-subtle); background:' +
          (full ? "var(--status-success-bg)" : "var(--bg-elevated)") +
          '; display:flex; justify-content:space-between; align-items:center; font-size:14px;">' +
          "<span>" +
          (Number(c.chapterNo || 0) > 0
            ? "<strong>บทที่ " + c.chapterNo + "</strong> " + escapeHtml(c.chapterName)
            : "<strong>" + escapeHtml(c.chapterName || "แบบทดสอบ") + "</strong>") +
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

      const yearTag = item.yearBE ? "ปี " + item.yearBE + " • " : "";
      const outScopeTag =
        item.in2560Scope === false
          ? '<span style="font-size:11.5px; font-weight:700; color:var(--status-warn); background:var(--status-warn-bg); padding:2px 8px; border-radius:6px;">นอกหลักสูตร 2560</span>'
          : "";

      const head = document.createElement("div");
      head.className = "q-meta-bar";
      head.innerHTML =
        '<div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">' +
        '<span class="q-num-pill">ข้อที่ ' +
        item.seqNo +
        "</span>" +
        '<span style="font-size:13.5px; font-weight:600; color:var(--brand-blue); background:var(--brand-blue-soft); padding:4px 10px; border-radius:6px;">' +
        (Number(item.chapterNo || 0) > 0
          ? "บทที่ " + item.chapterNo + " : " + escapeHtml(item.chapterName)
          : escapeHtml(item.chapterName || "แบบทดสอบ")) +
        "</span>" +
        outScopeTag +
        '<span style="font-size:12.5px; color:var(--ink-muted);">' +
        escapeHtml(yearTag + item.questionId) +
        "</span>" +
        "</div>" +
        '<span class="' +
        (item.isCorrect ? "review-badge-correct" : "review-badge-wrong") +
        '">' +
        (item.isCorrect
          ? "✓ ตอบถูก (+" + item.scoreEarned + " คะแนน)"
          : hasAnyQuestionAnswer(item.studentAnswer)
          ? "✗ ตอบผิด (0/" + (item.maxScore || 3) + ")"
          : "— ไม่ได้ตอบ (0/" + (item.maxScore || 3) + ")") +
        "</span>";
      card.appendChild(head);

      const stem = document.createElement("div");
      stem.className = "q-stem";
      setMathText(stem, item.questionText);
      card.appendChild(stem);

      const normReviewQImg = normalizeClientImageUrl(item.questionImageUrl);
      if (normReviewQImg) {
        item.questionImageUrl = normReviewQImg;
        const fig = document.createElement("div");
        fig.className = "q-figure";
        const img = document.createElement("img");
        img.src = normReviewQImg;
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
          const rawChoiceImg = Array.isArray(item.choiceImages) ? item.choiceImages[idx] : "";
          const choiceImgUrl = normalizeClientImageUrl(rawChoiceImg);
          if (choiceImgUrl) {
            const cImg = document.createElement("img");
            cImg.src = choiceImgUrl;
            cImg.alt = "ภาพตัวเลือก " + (idx + 1);
            cImg.className = "review-choice-img";
            cImg.loading = "lazy";
            cImg.addEventListener("click", function () {
              openLightbox(choiceImgUrl);
            });
            bodySpan.appendChild(cImg);
          }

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
        const revCat = (state.review.summary && state.review.summary.category) || state.exam.category;
        const revSpec = getNumericFormatSpec(revCat);
        const parsedCorr = parseClientNumericAnswerKey(item.correctAnswer, { ...revSpec, allowMulti: true }, false);
        const slotCount = Math.max(1, Number(item.numSlotCount || 0), parsedCorr.slots.length);
        const slotLabels = Array.isArray(item.numSlotLabels) ? item.numSlotLabels : [];
        const slotResults = Array.isArray(item.numSlotResults) ? item.numSlotResults : [];
        const rawStuStr = String(item.studentAnswer || "");
        const stuParts = rawStuStr === "" ? [] : rawStuStr.split(";");

        if (slotCount <= 1) {
          const numSummary = document.createElement("div");
          numSummary.style.cssText =
            "display:flex; flex-direction:column; gap:8px; padding:14px 16px; border-radius:10px; background:var(--bg-subtle); font-size:15px;";

          const lbl = String(slotLabels[0] || "").trim();
          if (lbl) {
            const lblDiv = document.createElement("div");
            lblDiv.style.cssText = "font-weight:700; color:var(--brand-navy); font-size:14px;";
            setMathText(lblDiv, lbl);
            numSummary.appendChild(lblDiv);
          }

          const rowLine = document.createElement("div");
          rowLine.style.cssText = "display:flex; gap:18px; flex-wrap:wrap;";
          const stuVal = String(stuParts[0] || "").trim();
          const stuDisplay = stuVal ? formatHumanNumeric(stuVal) + " (" + stuVal + ")" : "ไม่ได้ตอบ";
          const accepted = parsedCorr.slots[0] || [];
          const corrLabel = accepted.length > 1 ? "เฉลยที่ยอมรับ" : "เฉลยที่ถูกต้อง";
          const corrDisplay =
            accepted.length > 1
              ? formatDisplayAlternatives(accepted)
              : accepted[0]
              ? formatHumanNumeric(accepted[0]) + " (" + accepted[0] + ")"
              : String(item.correctAnswer || "-");

          rowLine.innerHTML =
            "<div>คำตอบของคุณ: <strong style='font-family:var(--font-mono);'>" +
            escapeHtml(stuDisplay) +
            "</strong></div>" +
            "<div>" +
            corrLabel +
            ": <strong style='font-family:var(--font-mono); color:var(--status-success);'>" +
            escapeHtml(corrDisplay) +
            "</strong></div>";
          numSummary.appendChild(rowLine);
          card.appendChild(numSummary);
        } else {
          const multiList = document.createElement("div");
          multiList.className = "review-num-multi-list";
          let anyRight = false;

          for (let si = 0; si < slotCount; si++) {
            const accepted = parsedCorr.slots[si] || [];
            const stuVal = String(stuParts[si] || "").trim();
            const isSlotOk =
              slotResults[si] !== undefined
                ? Boolean(slotResults[si])
                : Boolean(stuVal && accepted.some(function (c) { return Number(c) === Number(stuVal); }));
            if (isSlotOk) anyRight = true;

            const row = document.createElement("div");
            row.className = "review-num-slot-row " + (isSlotOk ? "is-correct" : "is-wrong");

            const infoCol = document.createElement("div");
            infoCol.style.cssText = "display:flex; flex-direction:column; gap:4px; flex:1; min-width:200px;";

            const titleLine = document.createElement("div");
            titleLine.style.cssText = "font-weight:700; color:var(--brand-navy);";
            const chTitle = document.createElement("span");
            chTitle.textContent = "ช่องคำตอบที่ " + (si + 1);
            titleLine.appendChild(chTitle);
            const lbl = String(slotLabels[si] || "").trim();
            if (lbl) {
              titleLine.appendChild(document.createTextNode(" : "));
              const lblSpan = document.createElement("span");
              setMathText(lblSpan, lbl);
              titleLine.appendChild(lblSpan);
            }
            infoCol.appendChild(titleLine);

            const ansLine = document.createElement("div");
            ansLine.style.cssText = "display:flex; gap:16px; flex-wrap:wrap; font-size:13.5px;";
            const stuDisplay = stuVal ? formatHumanNumeric(stuVal) + " (" + stuVal + ")" : "ไม่ได้ตอบ";
            const corrDisplay = accepted.length
              ? formatDisplayAlternatives(accepted)
              : "-";
            ansLine.innerHTML =
              "<span>คำตอบของคุณ: <strong style='font-family:var(--font-mono);'>" +
              escapeHtml(stuDisplay) +
              "</strong></span>" +
              "<span>เฉลยที่ยอมรับ: <strong style='font-family:var(--font-mono); color:var(--status-success);'>" +
              escapeHtml(corrDisplay) +
              "</strong></span>";
            infoCol.appendChild(ansLine);

            const badge = document.createElement("span");
            badge.className = "review-num-slot-badge";
            badge.textContent = isSlotOk ? "✓ ถูก" : "✗ ผิด";

            row.appendChild(infoCol);
            row.appendChild(badge);
            multiList.appendChild(row);
          }

          if (!item.isCorrect && anyRight) {
            const noteEl = document.createElement("div");
            noteEl.style.cssText = "font-size:12.5px; color:var(--status-danger); font-weight:600; padding:4px 2px;";
            noteEl.textContent = "※ ตอบถูกบางช่องยังไม่นับคะแนน (ต้องตอบถูกครบทั้ง " + slotCount + " ช่องจึงจะได้คะแนนข้อนี้)";
            multiList.appendChild(noteEl);
          }

          card.appendChild(multiList);
        }
      }

      // กล่องแสดงคำอธิบายเสริม, ภาพวิธีทำเฉลยจาก Google Drive และคลิปอธิบาย YouTube
      if (item.hasSolutionImage || item.solutionNote || item.solutionVideoUrl) {
        const solBox = document.createElement("div");
        solBox.className = "solution-box";

        const solTitle = document.createElement("div");
        solTitle.style.cssText = "font-weight:700; font-size:14.5px; margin-bottom:10px; color:var(--brand-navy);";
        if (item.hasSolutionImage) {
          solTitle.textContent = "วิธีทำและเฉลยละเอียด (แตะที่รูปเพื่อขยายเต็มจอ)";
        } else if (item.solutionVideoUrl) {
          solTitle.textContent = "วิธีทำและคลิปวิดีโอเฉลยละเอียด";
        } else {
          solTitle.textContent = "วิธีทำและเฉลยละเอียด";
        }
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

        if (item.solutionVideoUrl) {
          const ytPlayer = buildYoutubeSolutionPlayerEl(item.solutionVideoUrl);
          if (ytPlayer) solBox.appendChild(ytPlayer);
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
     8B. Admin Panel & Student Analytics Dashboard Engine
     ========================================================================== */

  function openAdminPinModal() {
    const inp = document.getElementById("input-admin-pin");
    if (inp) inp.value = "";
    document.getElementById("modal-admin-pin").classList.remove("hidden");
    if (inp) setTimeout(function () { inp.focus(); }, 60);
  }

  async function handleAdminPinSubmit(ev) {
    ev.preventDefault();
    const inp = document.getElementById("input-admin-pin");
    const btn = document.getElementById("btn-submit-admin-pin");
    const pin = (inp.value || "").trim();
    if (!pin) return;

    btn.disabled = true;
    btn.textContent = "กำลังตรวจสอบ...";
    try {
      const res = await callApi("adminVerifyPin", {
        sessionToken: state.sessionToken,
        pin: pin,
      });
      if (res.sessionToken) {
        state.sessionToken = res.sessionToken;
        localStorage.setItem(STORAGE_KEYS.SESSION_TOKEN, res.sessionToken);
      }
      state.adminRequiresPin = false;
      document.getElementById("modal-admin-pin").classList.add("hidden");
      showToast("ปลดล็อกสิทธิ์ผู้ดูแลระบบเรียบร้อยแล้ว");
      openAdminDashboard(true);
    } catch (err) {
      showToast(err.message, "danger");
    } finally {
      btn.disabled = false;
      btn.textContent = "ปลดล็อกแดชบอร์ดครู";
    }
  }

  function openAdminConfirmModal(title, descHtml, okText, okBtnClass, onConfirm) {
    document.getElementById("admin-confirm-title").textContent = title || "ยืนยันการดำเนินการ";
    document.getElementById("admin-confirm-desc").innerHTML = descHtml || "";
    const okBtn = document.getElementById("btn-admin-confirm-ok");
    okBtn.textContent = okText || "ยืนยัน";
    okBtn.className = "btn " + (okBtnClass || "btn-danger");
    state.admin.confirmCallback = onConfirm;
    document.getElementById("modal-admin-confirm").classList.remove("hidden");
  }

  function closeAdminConfirmModal() {
    state.admin.confirmCallback = null;
    document.getElementById("modal-admin-confirm").classList.add("hidden");
  }

  async function openAdminDashboard(forceReload) {
    if (!state.isAdmin) {
      showToast("บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ", "danger");
      return;
    }
    showView("view-admin");
    if (state.adminRequiresPin) {
      openAdminPinModal();
      return;
    }
    renderAdminHeroAndSystemStatus();

    if (state.admin.loading) return;
    if (state.admin.loaded && !forceReload && state.admin.data) {
      renderAllAdminDashboardViews();
      return;
    }

    state.admin.loading = true;
    state.admin.needsBackendUpgrade = false;
    const upgradeBanner = document.getElementById("admin-backend-upgrade-banner");
    if (upgradeBanner) upgradeBanner.classList.add("hidden");
    document.getElementById("admin-subtitle").textContent =
      "บัญชีแอดมิน: " + state.email + " • กำลังโหลดข้อมูลจาก Google Sheets...";

    try {
      const res = await callApi("adminGetDashboard", { sessionToken: state.sessionToken });
      state.admin.data = res;
      state.admin.loaded = true;
      if (res.apiVersion !== undefined) state.apiVersion = res.apiVersion || "";
      if (Array.isArray(res.examSets)) {
        state.examSets = res.examSets;
      }
      state.admin.availableQuestionSheets = Array.isArray(res.availableQuestionSheets)
        ? res.availableQuestionSheets
        : [];
      const hasV310 = String(res.apiVersion || "").startsWith("3.10");
      if (!res.apiVersion || !Array.isArray(res.examSets)) {
        state.admin.needsBackendUpgrade = true;
      }
      if (upgradeBanner) upgradeBanner.classList.toggle("hidden", hasV310);
      if (res.systemStatus) {
        state.systemStatus = {
          isOpen: res.systemStatus.isOpen !== false,
          closedMessage: res.systemStatus.closedMessage || "",
        };
      }
      if (!state.admin.filters.autoInitializedExclude) {
        const hasNonAdminSubmitted = (res.attempts || []).some(function (a) {
          return !a.isAdminAccount && (a.status === "SUBMITTED" || a.status === "TIMEOUT_SUBMITTED");
        });
        state.admin.filters.excludeAdmin = hasNonAdminSubmitted;
        state.admin.filters.autoInitializedExclude = true;
      }
      state.admin.selectedAttemptIds = {};
      renderAdminFilterOptions();
      renderAllAdminDashboardViews();
      renderPortalDashboard();
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      if (msg.indexOf("ADMIN_PIN_REQUIRED") !== -1) {
        state.adminRequiresPin = true;
        openAdminPinModal();
      } else if (msg.indexOf("ไม่พบคำสั่ง API") !== -1) {
        state.admin.needsBackendUpgrade = true;
        if (upgradeBanner) upgradeBanner.classList.remove("hidden");
        document.getElementById("admin-subtitle").textContent =
          "รออัปเดตโค้ด Google Apps Script เป็นเวอร์ชัน 3.10-moveq (ดูขั้นตอนด้านบน)";
        showToast("หลังบ้าน Apps Script ยังเป็นเวอร์ชันเดิม กรุณาอัปเดตโค้ดก่อนใช้งานหน้า Admin", "warn", 6500);
      } else {
        showToast("โหลดแดชบอร์ดครูไม่สำเร็จ: " + msg, "danger");
        document.getElementById("admin-subtitle").textContent = "โหลดข้อมูลไม่สำเร็จ: " + msg;
      }
    } finally {
      state.admin.loading = false;
    }
  }

  function renderAdminHeroAndSystemStatus() {
    const isOpen = !state.systemStatus || state.systemStatus.isOpen !== false;
    const pill = document.getElementById("admin-system-status-pill");
    const toggleBtn = document.getElementById("btn-admin-toggle-system");
    const subEl = document.getElementById("admin-subtitle");

    if (pill) {
      pill.className = isOpen ? "status-pill-open" : "status-pill-closed";
      pill.textContent = isOpen ? "🟢 เปิดระบบให้นักเรียนสอบอยู่" : "🔴 ปิดระบบสอบชั่วคราว (เฉพาะ Admin สอบทดสอบได้)";
    }
    if (toggleBtn) {
      toggleBtn.className = isOpen ? "btn btn-danger btn-sm" : "btn btn-primary btn-sm";
      toggleBtn.textContent = isOpen ? "ปิดระบบชั่วคราว" : "เปิดระบบให้นักเรียนสอบ";
    }
    if (subEl && state.admin.data) {
      const bs = state.admin.data.bankSummary || state.bankSummary || {};
      const setsCount = bs.totalSets || (state.admin.data.examSets || []).length;
      subEl.textContent =
        "บัญชีแอดมิน: " +
        state.email +
        " • คลังข้อสอบ " +
        setsCount +
        " ชุด (" +
        (bs.totalQuestions || 0) +
        " ข้อ) • อัปเดตเมื่อ " +
        (state.admin.data.serverTime || "เมื่อสักครู่");
    }
  }

  function renderAdminFilterOptions() {
    const data = state.admin.data;
    if (!data) return;

    const catSel = document.getElementById("admin-filter-category");
    const setSel = document.getElementById("admin-filter-set");
    const gradeSel = document.getElementById("admin-filter-grade");
    const roomSel = document.getElementById("admin-filter-room");

    const curCat = state.admin.filters.category || "ALL";
    if (catSel) catSel.value = curCat;

    // Populate Exam Sets cascading by selected Category
    if (setSel) {
      const setMap = {};
      const setList = [];
      (data.examSets || []).forEach(function (s) {
        if (curCat !== "ALL" && s.category !== curCat) return;
        setMap[s.setId] = s.title;
        setList.push({ id: s.setId, title: s.title });
      });
      (data.attempts || []).forEach(function (a) {
        const sid = a.setId || a.examMode;
        const cat = a.category || "LEGACY_RANDOM";
        if (!sid || setMap[sid]) return;
        if (curCat !== "ALL" && cat !== curCat) return;
        const lbl = getExamSetLabel(sid, a.setTitle);
        setMap[sid] = lbl;
        setList.push({ id: sid, title: lbl });
      });

      const opts = ['<option value="ALL">ทุกชุดข้อสอบ</option>'];
      setList.forEach(function (item) {
        opts.push('<option value="' + escapeHtml(item.id) + '">' + escapeHtml(item.title) + "</option>");
      });
      setSel.innerHTML = opts.join("");
      const curSet = state.admin.filters.setId || "ALL";
      setSel.value = setMap[curSet] ? curSet : "ALL";
      state.admin.filters.setId = setSel.value;
    }

    const gradeSet = {};
    const roomSet = {};
    (data.students || []).forEach(function (st) {
      if (st.gradeLevel) gradeSet[st.gradeLevel] = true;
      if (st.room) roomSet[String(st.room).trim()] = true;
    });
    (data.attempts || []).forEach(function (a) {
      if (a.gradeLevel) gradeSet[a.gradeLevel] = true;
      if (a.room) roomSet[String(a.room).trim()] = true;
    });

    const curGrade = state.admin.filters.grade;
    const curRoom = state.admin.filters.room;

    if (gradeSel) {
      const opts = ['<option value="ALL">ทุกระดับชั้น</option>'];
      Object.keys(gradeSet).sort().forEach(function (g) {
        opts.push('<option value="' + escapeHtml(g) + '">' + escapeHtml(g) + "</option>");
      });
      gradeSel.innerHTML = opts.join("");
      gradeSel.value = gradeSet[curGrade] ? curGrade : "ALL";
      state.admin.filters.grade = gradeSel.value;
    }

    if (roomSel) {
      const opts = ['<option value="ALL">ทุกห้อง</option>'];
      Object.keys(roomSet)
        .sort(function (a, b) {
          return Number(a) - Number(b);
        })
        .forEach(function (rm) {
          opts.push('<option value="' + escapeHtml(rm) + '">ห้อง ' + escapeHtml(rm) + "</option>");
        });
      roomSel.innerHTML = opts.join("");
      roomSel.value = roomSet[curRoom] ? curRoom : "ALL";
      state.admin.filters.room = roomSel.value;
    }

    const exclChk = document.getElementById("admin-filter-exclude-admin");
    if (exclChk) exclChk.checked = Boolean(state.admin.filters.excludeAdmin);
  }

  function switchAdminTab(tabKey) {
    state.admin.activeTab = tabKey;
    document.querySelectorAll("[data-admin-tab]").forEach(function (btn) {
      const active = btn.getAttribute("data-admin-tab") === tabKey;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    ["overview", "chapters", "attempts", "students", "sets", "settings"].forEach(function (k) {
      const panel = document.getElementById("admin-tab-" + k);
      if (panel) panel.classList.toggle("hidden", k !== tabKey);
    });
  }

  function getAttemptPercent(a) {
    if (a.scorePercent !== undefined && a.scorePercent !== null && a.scorePercent !== "") {
      return Number(a.scorePercent);
    }
    const maxSc = Number(a.maxScore || 100);
    return maxSc > 0 ? Math.round((Number(a.totalScore || 0) * 1000) / maxSc) / 10 : 0;
  }

  function getFilteredAdminAnalytics() {
    const data = state.admin.data;
    if (!data) return null;
    const f = state.admin.filters;

    const filteredStudents = (data.students || []).filter(function (st) {
      if (f.excludeAdmin && st.isAdmin) return false;
      if (f.grade !== "ALL" && st.gradeLevel !== f.grade) return false;
      if (f.room !== "ALL" && String(st.room || "") !== f.room) return false;
      return true;
    });

    const filteredAttempts = (data.attempts || []).filter(function (a) {
      if (f.excludeAdmin && a.isAdminAccount) return false;
      const cat = a.category || "LEGACY_RANDOM";
      const sid = a.setId || a.examMode || "";
      if (f.category !== "ALL" && cat !== f.category) return false;
      if (f.setId !== "ALL" && sid !== f.setId) return false;
      if (f.grade !== "ALL" && a.gradeLevel !== f.grade) return false;
      if (f.room !== "ALL" && String(a.room || "") !== f.room) return false;
      return true;
    });

    const submitted = filteredAttempts.filter(function (a) {
      return a.status === "SUBMITTED" || a.status === "TIMEOUT_SUBMITTED";
    });
    const inProgress = filteredAttempts.filter(function (a) {
      return a.status === "IN_PROGRESS";
    });

    const activeStudentEmails = {};
    let sumPct = 0;
    let sumDur = 0;
    const pctScores = [];
    const submittedIdSet = {};

    submitted.forEach(function (a) {
      const pct = getAttemptPercent(a);
      activeStudentEmails[a.gmail] = true;
      submittedIdSet[a.attemptId] = true;
      sumPct += pct;
      sumDur += Number(a.durationSeconds || 0);
      pctScores.push(pct);
    });

    const nSub = submitted.length;
    const sortedScores = pctScores.slice().sort(function (x, y) { return x - y; });
    let medianScore = 0;
    if (nSub > 0) {
      const mid = Math.floor(nSub / 2);
      medianScore = nSub % 2 === 1 ? sortedScores[mid] : (sortedScores[mid - 1] + sortedScores[mid]) / 2;
    }

    // Score distribution 10 buckets (0-9% .. 90-100%)
    const distLabels = ["0-9", "10-19", "20-29", "30-39", "40-49", "50-59", "60-69", "70-79", "80-89", "90-100"];
    const distCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    pctScores.forEach(function (sc) {
      const idx = sc >= 100 ? 9 : Math.max(0, Math.min(9, Math.floor(sc / 10)));
      distCounts[idx] += 1;
    });

    // Chronological trend (oldest -> newest, up to 40)
    const trendPoints = submitted
      .slice()
      .reverse()
      .slice(-40)
      .map(function (a) {
        return {
          attemptId: a.attemptId,
          studentName: a.studentFullName,
          submittedAt: a.submittedAt || a.startedAt,
          totalScore: getAttemptPercent(a),
          rawScore: Number(a.totalScore || 0),
          maxScore: Number(a.maxScore || 100),
          setTitle: getExamSetLabel(a.setId || a.examMode, a.setTitle),
        };
      });

    // Chapter & Subject Group Aggregation
    const chapterMap = {};
    (window.APP_CONFIG.CHAPTERS || []).forEach(function (ch) {
      chapterMap[ch.no] = {
        chapterNo: ch.no,
        groupNo: ch.groupNo,
        chapterName: ch.name,
        total: 0,
        correct: 0,
        accuracy: null,
      };
    });
    chapterMap[21] = {
      chapterNo: 21,
      groupNo: 6,
      chapterName: "หัวข้อเสริมหลักสูตรเก่า (นอกหลักสูตร 2560)",
      total: 0,
      correct: 0,
      accuracy: null,
    };

    const aggByAttempt = data.attemptChapterAgg || {};
    submitted.forEach(function (a) {
      const attCh = aggByAttempt[a.attemptId];
      if (!attCh) return;
      Object.keys(attCh).forEach(function (chKey) {
        const chNo = Number(chKey);
        const pair = attCh[chKey];
        if (chapterMap[chNo] && Array.isArray(pair)) {
          chapterMap[chNo].total += Number(pair[0] || 0);
          chapterMap[chNo].correct += Number(pair[1] || 0);
        }
      });
    });

    const chaptersList = Object.keys(chapterMap)
      .map(function (k) {
        const c = chapterMap[k];
        if (c.total > 0) {
          c.accuracy = Math.round((c.correct * 1000) / c.total) / 10;
        }
        return c;
      })
      .filter(function (c) {
        return c.chapterNo <= 20 || c.total > 0;
      });

    const groupsList = (window.APP_CONFIG.GROUPS || []).map(function (g) {
      let gTotal = 0;
      let gCorrect = 0;
      chaptersList.forEach(function (c) {
        if (c.groupNo === g.groupNo) {
          gTotal += c.total;
          gCorrect += c.correct;
        }
      });
      return {
        groupNo: g.groupNo,
        name: g.name,
        total: gTotal,
        correct: gCorrect,
        accuracy: gTotal > 0 ? Math.round((gCorrect * 1000) / gTotal) / 10 : null,
      };
    });

    const testedChapters = chaptersList.filter(function (c) {
      return c.chapterNo <= 20 && c.total > 0;
    });
    const weakestChapters = testedChapters
      .slice()
      .sort(function (a, b) {
        if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy;
        return b.total - a.total;
      })
      .slice(0, 5);
    const strongestChapters = testedChapters
      .slice()
      .sort(function (a, b) {
        if (a.accuracy !== b.accuracy) return b.accuracy - a.accuracy;
        return b.total - a.total;
      })
      .slice(0, 5);

    // Top 15 Hardest Questions + Most Common Wrong Distractor
    const qStats = {};
    (data.itemLogsCompact || []).forEach(function (rec) {
      const attId = rec[0];
      if (!submittedIdSet[attId]) return;
      const qid = rec[1];
      const ans = rec[2];
      const ok = rec[3] === 1;
      if (!qStats[qid]) {
        qStats[qid] = { total: 0, correct: 0, wrongCounts: {} };
      }
      qStats[qid].total += 1;
      if (ok) {
        qStats[qid].correct += 1;
      } else {
        const wKey = ans === "" ? "__BLANK__" : String(ans);
        qStats[qid].wrongCounts[wKey] = (qStats[qid].wrongCounts[wKey] || 0) + 1;
      }
    });

    const qMeta = data.questionMeta || {};
    const hardestQuestions = Object.keys(qStats)
      .map(function (qid) {
        const st = qStats[qid];
        const wrongTotal = st.total - st.correct;
        if (wrongTotal <= 0) return null;
        const meta = qMeta[qid] || { setId: "", setTitle: "", yearBE: "", chapterNo: 0, chapterName: "", questionType: "MC" };
        let topWrongKey = "";
        let topWrongCnt = 0;
        Object.keys(st.wrongCounts).forEach(function (wk) {
          if (st.wrongCounts[wk] > topWrongCnt) {
            topWrongCnt = st.wrongCounts[wk];
            topWrongKey = wk;
          }
        });
        let wrongLabel = "—";
        if (topWrongKey === "__BLANK__") {
          wrongLabel = "ไม่ตอบ (" + topWrongCnt + " ครั้ง)";
        } else if (topWrongKey) {
          wrongLabel =
            meta.questionType === "MC"
              ? "ตัวเลือก " + topWrongKey + " (" + topWrongCnt + " ครั้ง)"
              : "คำตอบ " + topWrongKey + " (" + topWrongCnt + " ครั้ง)";
        }
        return {
          questionId: qid,
          setId: meta.setId || "",
          setTitle: meta.setTitle || "",
          yearBE: meta.yearBE || "",
          chapterNo: meta.chapterNo,
          chapterName: meta.chapterName,
          questionType: meta.questionType,
          total: st.total,
          correct: st.correct,
          wrong: wrongTotal,
          accuracy: Math.round((st.correct * 1000) / st.total) / 10,
          wrongRate: wrongTotal / st.total,
          topWrongLabel: wrongLabel,
        };
      })
      .filter(Boolean)
      .sort(function (a, b) {
        if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy;
        return b.wrong - a.wrong;
      })
      .slice(0, 15);

    return {
      students: filteredStudents,
      attempts: filteredAttempts,
      submitted: submitted,
      inProgressCount: inProgress.length,
      kpis: {
        totalRegistered: filteredStudents.length,
        activeStudents: Object.keys(activeStudentEmails).length,
        submittedCount: nSub,
        avgTotal: nSub > 0 ? sumPct / nSub : 0,
        maxScore: nSub > 0 ? Math.max.apply(null, pctScores) : 0,
        minScore: nSub > 0 ? Math.min.apply(null, pctScores) : 0,
        medianScore: medianScore,
        avgDurationSec: nSub > 0 ? Math.round(sumDur / nSub) : 0,
        weakestChapter: weakestChapters[0] || null,
      },
      distLabels: distLabels,
      distCounts: distCounts,
      trendPoints: trendPoints,
      groupsList: groupsList,
      chaptersList: chaptersList,
      weakestChapters: weakestChapters,
      strongestChapters: strongestChapters,
      hardestQuestions: hardestQuestions,
      logsTruncated: Boolean(data.logsTruncated),
    };
  }

  function formatSecThaiMin(sec) {
    const s = Math.max(0, Math.round(Number(sec || 0)));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return String(m).padStart(2, "0") + ":" + String(rem).padStart(2, "0") + " นาที";
  }

  function renderAllAdminDashboardViews() {
    renderAdminHeroAndSystemStatus();
    const analytics = getFilteredAdminAnalytics();
    if (!analytics) return;

    const noteEl = document.getElementById("admin-filter-note");
    if (noteEl) {
      noteEl.textContent =
        "พบข้อมูลตามตัวกรอง: ส่งแล้ว " +
        analytics.submitted.length +
        " ครั้ง (ทั้งหมดในระบบ " +
        (state.admin.data.attempts || []).length +
        " รอบ)";
    }
    document.getElementById("admin-attempts-count-badge").textContent = String((state.admin.data.attempts || []).length);
    document.getElementById("admin-students-count-badge").textContent = String((state.admin.data.students || []).length);
    const setsBadge = document.getElementById("admin-sets-count-badge");
    if (setsBadge) setsBadge.textContent = String((state.admin.data.examSets || []).length);

    renderAdminOverviewTab(analytics);
    renderAdminChaptersTab(analytics);
    renderAdminAttemptsTab();
    renderAdminStudentsTab();
    renderAdminSetsTab();
    renderAdminSettingsTab();
  }

  function renderAdminOverviewTab(analytics) {
    const k = analytics.kpis;
    const weakCh = k.weakestChapter;

    document.getElementById("admin-kpi-grid").innerHTML =
      '<div class="kpi-card">' +
      '<p class="kpi-label">นักเรียนลงทะเบียน (ตามตัวกรอง)</p>' +
      '<p class="kpi-value">' + k.totalRegistered + "</p>" +
      '<p class="kpi-sub">เข้าสอบแล้ว ' + k.activeStudents + " คน</p>" +
      "</div>" +
      '<div class="kpi-card">' +
      '<p class="kpi-label">ส่งข้อสอบสำเร็จ</p>' +
      '<p class="kpi-value">' + k.submittedCount + "</p>" +
      '<p class="kpi-sub">กำลังทำค้างอยู่ ' + analytics.inProgressCount + " รอบ</p>" +
      "</div>" +
      '<div class="kpi-card">' +
      '<p class="kpi-label">คะแนนเฉลี่ยรวม (%)</p>' +
      '<p class="kpi-value">' + (k.submittedCount > 0 ? k.avgTotal.toFixed(1) + "%" : "—") + "</p>" +
      '<p class="kpi-sub">คิดเป็นเปอร์เซ็นต์เทียบคะแนนเต็มของแต่ละชุด</p>' +
      "</div>" +
      '<div class="kpi-card">' +
      '<p class="kpi-label">สูงสุด / มัธยฐาน / ต่ำสุด</p>' +
      '<p class="kpi-value">' + (k.submittedCount > 0 ? k.maxScore.toFixed(1) + "%" : "—") + "</p>" +
      '<p class="kpi-sub">มัธยฐาน ' + (k.submittedCount > 0 ? k.medianScore.toFixed(1) + "%" : "—") + " • ต่ำสุด " + (k.submittedCount > 0 ? k.minScore.toFixed(1) + "%" : "—") + "</p>" +
      "</div>" +
      '<div class="kpi-card">' +
      '<p class="kpi-label">เวลาทำข้อสอบเฉลี่ย</p>' +
      '<p class="kpi-value" style="font-size:22px;">' + (k.submittedCount > 0 ? formatSecThaiMin(k.avgDurationSec) : "—") + "</p>" +
      '<p class="kpi-sub">เฉลี่ยจากชุดข้อสอบที่ส่งตรวจแล้ว</p>' +
      "</div>" +
      '<div class="kpi-card">' +
      '<p class="kpi-label">บทที่ควรเร่งทบทวนที่สุด</p>' +
      '<p class="kpi-value" style="font-size:22px; color:var(--status-danger);">' + (weakCh ? weakCh.accuracy.toFixed(1) + "%" : "—") + "</p>" +
      '<p class="kpi-sub">' + (weakCh ? "บทที่ " + weakCh.chapterNo + " " + escapeHtml(weakCh.chapterName) : "ยังไม่มีข้อมูลรายบท") + "</p>" +
      "</div>";

    // Score Distribution Histogram
    const distBox = document.getElementById("admin-score-dist-chart");
    if (k.submittedCount === 0) {
      distBox.innerHTML = '<div style="text-align:center; padding:42px 12px; color:var(--ink-muted); font-size:14px;">ยังไม่มีชุดข้อสอบที่ส่งตรวจตามตัวกรองที่เลือก</div>';
    } else {
      const maxCnt = Math.max.apply(null, analytics.distCounts.concat([1]));
      let dHtml = '<div class="dist-chart">';
      for (let i = 0; i < 10; i++) {
        const cnt = analytics.distCounts[i];
        const hPct = cnt === 0 ? 0 : Math.max(8, Math.round((cnt / maxCnt) * 100));
        const fillColor =
          i >= 7 ? "var(--status-success)" : i >= 5 ? "var(--brand-blue)" : i >= 3 ? "var(--status-warn)" : "var(--status-danger)";
        dHtml +=
          '<div class="dist-col" title="ช่วง ' + analytics.distLabels[i] + "%: " + cnt + ' ครั้ง">' +
          '<span class="dist-count">' + (cnt > 0 ? cnt : "") + "</span>" +
          '<div class="dist-bar-track"><div class="dist-bar-fill" style="height:' + hPct + "%; background:" + fillColor + ';"></div></div>' +
          '<span class="dist-label">' + analytics.distLabels[i] + "</span>" +
          "</div>";
      }
      dHtml += "</div>";
      distBox.innerHTML = dHtml;
    }

    // 5 Subject Groups Bar Chart
    const grpBox = document.getElementById("admin-group-bars-chart");
    let gHtml = '<div class="group-bar-list">';
    analytics.groupsList.forEach(function (g) {
      const hasData = g.total > 0;
      const acc = hasData ? g.accuracy : 0;
      const color = !hasData
        ? "hsl(215,16%,78%)"
        : acc >= 70
        ? "var(--status-success)"
        : acc >= 50
        ? "var(--brand-blue)"
        : "var(--status-danger)";
      gHtml +=
        '<div class="group-bar-row">' +
        '<div class="group-bar-head">' +
        "<span><strong>กลุ่ม " + g.groupNo + ":</strong> " + escapeHtml(g.name) + "</span>" +
        '<strong style="font-family:var(--font-mono);">' + (hasData ? acc.toFixed(1) + "% (" + g.correct + "/" + g.total + ")" : "—") + "</strong>" +
        "</div>" +
        '<div class="group-bar-track"><div class="group-bar-fill" style="width:' + (hasData ? acc : 0) + "%; background:" + color + ';"></div></div>' +
        "</div>";
    });
    gHtml += "</div>";
    grpBox.innerHTML = gHtml;

    // Chronological Score Trend SVG
    const trendBox = document.getElementById("admin-score-trend-chart");
    trendBox.innerHTML = buildScoreTrendSvgHtml(analytics.trendPoints);

    // Weakest & Strongest 5 Chapters
    renderInsightChapterList("admin-weakest-chapters", analytics.weakestChapters, "ไม่มีข้อมูลการสอบ");
    renderInsightChapterList("admin-strongest-chapters", analytics.strongestChapters, "ไม่มีข้อมูลการสอบ");
  }

  function renderInsightChapterList(containerId, list, emptyMsg) {
    const el = document.getElementById(containerId);
    if (!el) return;
    if (!list || list.length === 0) {
      el.innerHTML = '<div style="color:var(--ink-muted); font-size:14px; padding:14px 0;">' + escapeHtml(emptyMsg) + "</div>";
      return;
    }
    el.innerHTML =
      '<div class="insight-list">' +
      list
        .map(function (c) {
          const accColor = c.accuracy >= 70 ? "var(--status-success)" : c.accuracy >= 50 ? "var(--status-warn)" : "var(--status-danger)";
          return (
            '<div class="insight-row">' +
            '<div><strong>บทที่ ' + c.chapterNo + ".</strong> " + escapeHtml(c.chapterName) + "</div>" +
            '<div style="text-align:right; white-space:nowrap;">' +
            '<strong style="font-family:var(--font-mono); color:' + accColor + ';">' + c.accuracy.toFixed(1) + "%</strong>" +
            '<div style="font-size:11.5px; color:var(--ink-muted);">ถูก ' + c.correct + "/" + c.total + " ข้อ</div>" +
            "</div></div>"
          );
        })
        .join("") +
      "</div>";
  }

  function buildScoreTrendSvgHtml(points) {
    if (!points || points.length === 0) {
      return '<div style="text-align:center; padding:34px 12px; color:var(--ink-muted); font-size:14px;">ยังไม่มีประวัติการส่งข้อสอบสำหรับวาดกราฟแนวโน้ม</div>';
    }
    const W = 740;
    const H = 220;
    const padL = 42;
    const padR = 24;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    let svg = '<div class="trend-svg-wrap"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="กราฟแนวโน้มคะแนนสอบ">';
    [0, 25, 50, 75, 100].forEach(function (val) {
      const y = padT + plotH - (val / 100) * plotH;
      svg += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="#dce4f0" stroke-dasharray="' + (val === 0 ? "" : "4 4") + '" />';
      svg += '<text x="' + (padL - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="#64748b" font-family="JetBrains Mono, monospace">' + val + "</text>";
    });

    const coords = points.map(function (pt, idx) {
      const x = points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
      const y = padT + plotH - (Math.max(0, Math.min(100, pt.totalScore)) / 100) * plotH;
      return { x: x, y: y, pt: pt, idx: idx };
    });

    if (coords.length > 1) {
      const polyPts = coords.map(function (c) { return c.x.toFixed(1) + "," + c.y.toFixed(1); }).join(" ");
      svg += '<polyline fill="none" stroke="#1860c8" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="' + polyPts + '" />';
    }

    coords.forEach(function (c) {
      const rawTxt = c.pt.rawScore !== undefined && c.pt.maxScore ? " (" + c.pt.rawScore + "/" + c.pt.maxScore + ")" : "";
      const tip = (c.pt.studentName || "") + (c.pt.setTitle ? " • " + c.pt.setTitle : "") + " • " + Number(c.pt.totalScore).toFixed(1) + "%" + rawTxt + " (" + (c.pt.submittedAt || "") + ")";
      svg +=
        '<circle cx="' + c.x.toFixed(1) + '" cy="' + c.y.toFixed(1) + '" r="4.5" fill="#183059" stroke="#ffffff" stroke-width="1.8">' +
        "<title>" + escapeHtml(tip) + "</title></circle>";
      if (coords.length <= 15 || c.idx === 0 || c.idx === coords.length - 1) {
        const lbl = Number.isInteger(c.pt.totalScore) ? String(c.pt.totalScore) : Number(c.pt.totalScore).toFixed(0);
        svg += '<text x="' + c.x.toFixed(1) + '" y="' + Math.max(12, c.y - 8).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="#183059" font-family="JetBrains Mono, monospace">' + lbl + "%</text>";
      }
    });

    const firstLbl = (points[0].submittedAt || "แรกสุด").slice(0, 10);
    const lastLbl = (points[points.length - 1].submittedAt || "ล่าสุด").slice(0, 10);
    svg += '<text x="' + padL + '" y="' + (H - 8) + '" font-size="11" fill="#64748b">เก่าสุด (' + escapeHtml(firstLbl) + ")</text>";
    svg += '<text x="' + (W - padR) + '" y="' + (H - 8) + '" text-anchor="end" font-size="11" fill="#64748b">ล่าสุด (' + escapeHtml(lastLbl) + ")</text>";
    svg += "</svg></div>";
    return svg;
  }

  function renderAdminChaptersTab(analytics) {
    const chBox = document.getElementById("admin-chapters-table-wrap");
    const sortMode = state.admin.chapterSort || "chapterNo";
    const rows = analytics.chaptersList.slice();
    rows.sort(function (a, b) {
      if (sortMode === "accAsc") {
        if (a.accuracy === null && b.accuracy === null) return a.chapterNo - b.chapterNo;
        if (a.accuracy === null) return 1;
        if (b.accuracy === null) return -1;
        return a.accuracy - b.accuracy || b.total - a.total;
      }
      if (sortMode === "accDesc") {
        if (a.accuracy === null && b.accuracy === null) return a.chapterNo - b.chapterNo;
        if (a.accuracy === null) return 1;
        if (b.accuracy === null) return -1;
        return b.accuracy - a.accuracy || b.total - a.total;
      }
      return a.chapterNo - b.chapterNo;
    });

    let cHtml =
      '<table class="admin-table"><thead><tr>' +
      "<th>บทที่</th><th>ชื่อบทเรียน</th><th>จำนวนครั้งที่ทำ</th><th>ตอบถูก</th><th>ตอบผิด</th><th style=\"min-width:170px;\">% ความแม่นยำ</th>" +
      "</tr></thead><tbody>";
    rows.forEach(function (c) {
      const has = c.total > 0;
      const acc = has ? c.accuracy : 0;
      const barColor = !has ? "#cbd5e1" : acc >= 70 ? "var(--status-success)" : acc >= 50 ? "var(--status-warn)" : "var(--status-danger)";
      cHtml +=
        "<tr>" +
        '<td style="font-family:var(--font-mono); font-weight:700;">' + c.chapterNo + "</td>" +
        "<td>" + escapeHtml(c.chapterName) + "</td>" +
        '<td style="font-family:var(--font-mono);">' + c.total + "</td>" +
        '<td style="font-family:var(--font-mono); color:var(--status-success); font-weight:600;">' + c.correct + "</td>" +
        '<td style="font-family:var(--font-mono); color:var(--status-danger);">' + (c.total - c.correct) + "</td>" +
        '<td><div class="acc-bar-wrap"><div class="acc-track"><div class="acc-fill" style="width:' + (has ? acc : 0) + "%; background:" + barColor + ';"></div></div><span class="acc-val">' + (has ? acc.toFixed(1) + "%" : "—") + "</span></div></td>" +
        "</tr>";
    });
    cHtml += "</tbody></table>";
    chBox.innerHTML = cHtml;

    // Hardest Questions Table
    const hardBox = document.getElementById("admin-hardest-questions-wrap");
    if (!analytics.hardestQuestions || analytics.hardestQuestions.length === 0) {
      hardBox.innerHTML = '<div style="padding:24px; text-align:center; color:var(--ink-muted);">ยังไม่มีข้อมูลข้อที่ตอบผิดตามตัวกรองที่เลือก</div>';
      return;
    }
    let hHtml = analytics.logsTruncated
      ? '<div style="padding:10px 14px; background:var(--status-warn-bg); font-size:12.5px; color:var(--status-warn); border-bottom:1px solid var(--border-subtle);">หมายเหตุ: วิเคราะห์จากบันทึกรายข้อ 15,000 รายการล่าสุด</div>'
      : "";
    hHtml +=
      '<table class="admin-table"><thead><tr>' +
      "<th>อันดับ</th><th>รหัสข้อสอบ</th><th>ชุด / ปี</th><th>บทเรียน</th><th>รูปแบบ</th><th>ทำทั้งหมด</th><th>ตอบถูก / ผิด</th><th>% ตอบถูก</th><th>คำตอบผิดยอดนิยม</th>" +
      "</tr></thead><tbody>";
    analytics.hardestQuestions.forEach(function (q, idx) {
      const setOrYr = q.setTitle || (q.yearBE ? "ปี " + q.yearBE : "—");
      hHtml +=
        "<tr>" +
        '<td style="font-family:var(--font-mono); font-weight:700;">' + (idx + 1) + "</td>" +
        '<td style="font-family:var(--font-mono); font-weight:700;">' + escapeHtml(q.questionId) + "</td>" +
        '<td style="font-size:12.5px;">' + escapeHtml(setOrYr) + "</td>" +
        "<td>บทที่ " + q.chapterNo + " " + escapeHtml(q.chapterName) + "</td>" +
        "<td>" + (q.questionType === "NUM" ? "เติมคำ" : "ปรนัย") + "</td>" +
        '<td style="font-family:var(--font-mono);">' + q.total + "</td>" +
        '<td style="font-family:var(--font-mono);"><span style="color:var(--status-success);">' + q.correct + '</span> / <span style="color:var(--status-danger); font-weight:700;">' + q.wrong + "</span></td>" +
        '<td style="font-family:var(--font-mono); font-weight:700; color:var(--status-danger);">' + q.accuracy.toFixed(1) + "%</td>" +
        "<td>" + escapeHtml(q.topWrongLabel) + "</td>" +
        "</tr>";
    });
    hHtml += "</tbody></table>";
    hardBox.innerHTML = hHtml;
  }

  function getStatusBadgeHtml(status) {
    if (status === "SUBMITTED") return '<span class="status-badge submitted">ส่งแล้ว</span>';
    if (status === "TIMEOUT_SUBMITTED") return '<span class="status-badge timeout">หมดเวลาสอบ</span>';
    if (status === "IN_PROGRESS") return '<span class="status-badge inprogress">กำลังทำอยู่</span>';
    if (status === "ABANDONED") return '<span class="status-badge abandoned">ยกเลิกกลางคัน</span>';
    return '<span class="status-badge abandoned">' + escapeHtml(status) + "</span>";
  }

  function renderAdminAttemptsTab() {
    const data = state.admin.data;
    const wrap = document.getElementById("admin-attempts-table-wrap");
    if (!data || !wrap) return;

    const q = (state.admin.attemptsSearch || "").toLowerCase().trim();
    const stFilter = state.admin.attemptsStatus || "ALL";
    const f = state.admin.filters;

    const rows = (data.attempts || []).filter(function (a) {
      if (f.excludeAdmin && a.isAdminAccount) return false;
      const cat = a.category || "LEGACY_RANDOM";
      const sid = a.setId || a.examMode || "";
      if (f.category !== "ALL" && cat !== f.category) return false;
      if (f.setId !== "ALL" && sid !== f.setId) return false;
      if (f.grade !== "ALL" && a.gradeLevel !== f.grade) return false;
      if (f.room !== "ALL" && String(a.room || "") !== f.room) return false;

      if (stFilter === "SUBMITTED_ALL" && a.status !== "SUBMITTED" && a.status !== "TIMEOUT_SUBMITTED") return false;
      if (stFilter !== "ALL" && stFilter !== "SUBMITTED_ALL" && a.status !== stFilter) return false;

      if (q) {
        const setLabel = getExamSetLabel(sid, a.setTitle);
        const hay = (a.studentFullName + " " + a.gmail + " " + a.attemptId + " " + (a.studentId || "") + " " + (a.gradeLevel || "") + " " + (a.room || "") + " " + setLabel + " " + sid).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    updateBulkDeleteButtonState(rows);

    if (rows.length === 0) {
      wrap.innerHTML = '<div style="padding:28px; text-align:center; color:var(--ink-muted);">ไม่พบรายการสอบที่ตรงกับเงื่อนไข</div>';
      return;
    }

    let html =
      '<table class="admin-table"><thead><tr>' +
      '<th style="width:36px;">เลือก</th><th>วันเวลา (เริ่ม / ส่ง)</th><th>ผู้เข้าสอบ</th><th>ชุดข้อสอบ</th><th>สถานะ</th><th>คะแนน</th><th>เวลาที่ใช้</th><th>จัดการ</th>' +
      "</tr></thead><tbody>";
    rows.forEach(function (a) {
      const checked = state.admin.selectedAttemptIds[a.attemptId] ? " checked" : "";
      const isSubmitted = a.status === "SUBMITTED" || a.status === "TIMEOUT_SUBMITTED";
      const cMeta = getCategoryMeta(a.category);
      const setLabel = getExamSetLabel(a.setId || a.examMode, a.setTitle);
      const maxSc = Number(a.maxScore || 100);
      const pct = getAttemptPercent(a);
      const clsBadge = formatStudentClassBadge(a);
      const stuMeta = [a.gmail, clsBadge, a.studentId ? "รหัส " + a.studentId : ""].filter(Boolean).join(" • ");

      html +=
        "<tr>" +
        '<td><input type="checkbox" class="adm-att-chk" data-att-id="' + escapeHtml(a.attemptId) + '"' + checked + " /></td>" +
        '<td style="font-size:12.5px;">' +
        '<div style="font-family:var(--font-mono); color:var(--ink-primary);">' + escapeHtml(a.submittedAt || a.startedAt) + "</div>" +
        '<div style="font-family:var(--font-mono); color:var(--ink-muted); font-size:11px;">' + escapeHtml(a.attemptId) + "</div>" +
        "</td>" +
        "<td>" +
        '<div style="font-weight:700;">' + escapeHtml(a.studentFullName) + (a.isAdminAccount ? '<span class="admin-tag-pill">Admin</span>' : "") + "</div>" +
        '<div style="font-size:12px; color:var(--ink-muted);">' + escapeHtml(stuMeta) + "</div>" +
        "</td>" +
        '<td style="font-size:12.5px;">' +
        '<div style="margin-bottom:3px;"><span class="set-cat-badge ' + escapeHtml(cMeta.badgeClass) + '">' + escapeHtml(cMeta.shortLabel) + "</span></div>" +
        '<div style="font-weight:600; color:var(--ink-primary);">' + escapeHtml(setLabel) + "</div>" +
        "</td>" +
        "<td>" + getStatusBadgeHtml(a.status) + "</td>" +
        '<td style="font-family:var(--font-mono);">' +
        (isSubmitted
          ? '<strong style="font-size:15px; color:var(--brand-navy);">' + a.totalScore + "</strong>/" + maxSc +
            '<div style="font-size:11px; color:var(--ink-muted);">(' + pct.toFixed(1) + "%) • ปรนัย " + a.mcScore + " • เติม " + a.numScore +
            (Number(a.passScorePercent || 0) > 0
              ? (a.passed ? ' <span style="color:var(--status-success); font-weight:700;">• ผ่าน</span>' : ' <span style="color:var(--status-warn); font-weight:700;">• ไม่ผ่าน</span>')
              : "") +
            "</div>"
          : "—") +
        "</td>" +
        '<td style="font-size:12.5px; font-family:var(--font-mono);">' + escapeHtml(a.durationDisplay || "—") + "</td>" +
        "<td><div style=\"display:flex; gap:6px; flex-wrap:wrap;\">" +
        (isSubmitted
          ? '<button type="button" class="btn btn-secondary btn-sm btn-adm-view-review" data-att-id="' + escapeHtml(a.attemptId) + '">ดูใบตรวจ</button>'
          : "") +
        '<button type="button" class="btn btn-danger btn-sm btn-adm-del-att" data-att-id="' + escapeHtml(a.attemptId) + '" data-att-label="' + escapeHtml(a.studentFullName + " (" + (a.submittedAt || a.startedAt) + ")") + '">ลบ</button>' +
        "</div></td>" +
        "</tr>";
    });
    html += "</tbody></table>";
    wrap.innerHTML = html;

    wrap.querySelectorAll(".adm-att-chk").forEach(function (chk) {
      chk.addEventListener("change", function () {
        const id = chk.getAttribute("data-att-id");
        if (chk.checked) state.admin.selectedAttemptIds[id] = true;
        else delete state.admin.selectedAttemptIds[id];
        updateBulkDeleteButtonState(rows);
      });
    });

    wrap.querySelectorAll(".btn-adm-view-review").forEach(function (btn) {
      btn.addEventListener("click", function () {
        loadAttemptReviewFromAdmin(btn.getAttribute("data-att-id"));
      });
    });

    wrap.querySelectorAll(".btn-adm-del-att").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.getAttribute("data-att-id");
        const label = btn.getAttribute("data-att-label");
        confirmDeleteAttempts([id], "คุณต้องการลบประวัติการสอบ <strong>" + escapeHtml(label) + "</strong> (รหัส <code>" + escapeHtml(id) + "</code>) รวมถึงบันทึกรายข้อทั้งหมดของรอบนี้ใช่หรือไม่?<br><br>เมื่อลบแล้วระบบจะคำนวณสถิติเฉลี่ยของนักเรียนและแดชบอร์ดใหม่อัตโนมัติ (ไม่สามารถกู้คืนได้)");
      });
    });
  }

  function updateBulkDeleteButtonState(visibleRows) {
    const selectedIds = Object.keys(state.admin.selectedAttemptIds);
    const bulkBtn = document.getElementById("btn-admin-bulk-delete");
    if (bulkBtn) {
      bulkBtn.disabled = selectedIds.length === 0;
      bulkBtn.textContent = "ลบรายการที่เลือก (" + selectedIds.length + ")";
    }
    const selectAllChk = document.getElementById("admin-select-all-attempts");
    if (selectAllChk && Array.isArray(visibleRows)) {
      selectAllChk.checked =
        visibleRows.length > 0 &&
        visibleRows.every(function (r) {
          return Boolean(state.admin.selectedAttemptIds[r.attemptId]);
        });
    }
  }

  function renderAdminStudentsTab() {
    const data = state.admin.data;
    const wrap = document.getElementById("admin-students-table-wrap");
    if (!data || !wrap) return;

    const q = (state.admin.studentsSearch || "").toLowerCase().trim();
    const sortBy = state.admin.studentsSort || "avgDesc";
    const f = state.admin.filters;

    const submittedByEmail = {};
    (data.attempts || []).forEach(function (a) {
      if (a.status === "SUBMITTED" || a.status === "TIMEOUT_SUBMITTED") {
        if (!submittedByEmail[a.gmail]) submittedByEmail[a.gmail] = [];
        submittedByEmail[a.gmail].push(a);
      }
    });

    const list = (data.students || []).filter(function (st) {
      if (f.excludeAdmin && st.isAdmin) return false;
      if (f.grade !== "ALL" && st.gradeLevel !== f.grade) return false;
      if (f.room !== "ALL" && String(st.room || "") !== f.room) return false;
      if (q) {
        const hay = (
          st.firstName + " " + st.lastName + " " +
          (st.studentId || "") + " " + (st.gradeLevel || "") + " " + (st.room || "") + " " +
          st.gmail + " " + st.lineId + " " + st.phone
        ).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    list.sort(function (a, b) {
      if (sortBy === "avgAsc") return a.averageScore - b.averageScore;
      if (sortBy === "attemptsDesc") return b.totalAttempts - a.totalAttempts || b.averageScore - a.averageScore;
      if (sortBy === "recentDesc") return String(b.updatedAt).localeCompare(String(a.updatedAt));
      return b.averageScore - a.averageScore || b.totalAttempts - a.totalAttempts;
    });

    if (list.length === 0) {
      wrap.innerHTML = '<div style="padding:28px; text-align:center; color:var(--ink-muted);">ไม่พบข้อมูลนักเรียนที่ตรงกับเงื่อนไข</div>';
      return;
    }

    let html =
      '<table class="admin-table"><thead><tr>' +
      "<th>ชื่อ-สกุล / อีเมล</th><th>รหัส / ชั้น-ห้อง</th><th>ติดต่อ</th><th>สอบแล้ว</th><th>สูงสุด (%)</th><th>เฉลี่ย (%)</th><th>ล่าสุด</th><th>จัดการ</th>" +
      "</tr></thead><tbody>";

    list.forEach(function (st) {
      const attList = submittedByEmail[st.gmail] || [];
      let latestHtml = "—";
      if (attList.length > 0) {
        const latest = attList[0];
        const latestPct = getAttemptPercent(latest);
        const maxSc = Number(latest.maxScore || 100);
        let deltaHtml = "";
        if (attList.length > 1) {
          const prevPct = getAttemptPercent(attList[1]);
          const diff = Math.round((latestPct - prevPct) * 10) / 10;
          if (diff > 0) deltaHtml = ' <span style="color:var(--status-success); font-size:12px; font-weight:700;">(+▲' + diff + "%)</span>";
          else if (diff < 0) deltaHtml = ' <span style="color:var(--status-danger); font-size:12px; font-weight:700;">(▼' + diff + "%)</span>";
        }
        latestHtml = '<strong style="font-family:var(--font-mono);">' + latest.totalScore + "/" + maxSc + "</strong> (" + latestPct.toFixed(1) + "%)" + deltaHtml;
      }

      const fullName = (st.firstName + " " + st.lastName).trim() || st.gmail;
      const clsBadge = formatStudentClassBadge(st);
      html +=
        "<tr>" +
        "<td>" +
        '<div style="font-weight:700;">' + escapeHtml(fullName) + (st.isAdmin ? '<span class="admin-tag-pill">Admin</span>' : "") + "</div>" +
        '<div style="font-size:12px; color:var(--ink-muted);">' + escapeHtml(st.gmail) + "</div>" +
        "</td>" +
        "<td><div>" + escapeHtml(clsBadge || "—") + '</div><div style="font-size:12px; color:var(--ink-muted);">' + escapeHtml(st.studentId ? "รหัส " + st.studentId : "ไม่ระบุรหัสนักเรียน") + "</div></td>" +
        '<td style="font-size:12px;"><div>Line: ' + escapeHtml(st.lineId || "—") + '</div><div style="color:var(--ink-muted);">' + escapeHtml(st.phone || "—") + "</div></td>" +
        '<td style="font-family:var(--font-mono);">' + st.totalAttempts + " ครั้ง</td>" +
        '<td style="font-family:var(--font-mono);">' + Number(st.highestScore || 0).toFixed(1) + "%</td>" +
        '<td style="font-family:var(--font-mono); font-weight:700; color:var(--brand-navy);">' + Number(st.averageScore || 0).toFixed(1) + "%</td>" +
        "<td>" + latestHtml + "</td>" +
        '<td><div style="display:flex; gap:6px; flex-wrap:wrap;">' +
        '<button type="button" class="btn btn-secondary btn-sm btn-adm-student-detail" data-email="' + escapeHtml(st.gmail) + '">วิเคราะห์</button>' +
        '<button type="button" class="btn btn-danger btn-sm btn-adm-del-student" data-email="' + escapeHtml(st.gmail) + '" data-name="' + escapeHtml(fullName) + '">ลบบัญชี</button>' +
        "</div></td>" +
        "</tr>";
    });
    html += "</tbody></table>";
    wrap.innerHTML = html;

    wrap.querySelectorAll(".btn-adm-student-detail").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openStudentDetailModal(btn.getAttribute("data-email"));
      });
    });

    wrap.querySelectorAll(".btn-adm-del-student").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const em = btn.getAttribute("data-email");
        const nm = btn.getAttribute("data-name");
        confirmDeleteStudent(em, nm);
      });
    });
  }

  function openStudentDetailModal(gmail) {
    const data = state.admin.data;
    if (!data) return;
    const target = String(gmail || "").toLowerCase().trim();
    const stu = (data.students || []).find(function (s) { return s.gmail === target; });
    const stuAttempts = (data.attempts || []).filter(function (a) { return a.gmail === target; });
    const submitted = stuAttempts.filter(function (a) { return a.status === "SUBMITTED" || a.status === "TIMEOUT_SUBMITTED"; });

    const fullName = stu ? (stu.firstName + " " + stu.lastName).trim() : target;
    document.getElementById("student-detail-title").textContent = "วิเคราะห์ผลรายบุคคล: " + fullName;

    const aggByAtt = data.attemptChapterAgg || {};
    const chTotals = {};
    submitted.forEach(function (a) {
      const m = aggByAtt[a.attemptId];
      if (!m) return;
      Object.keys(m).forEach(function (chKey) {
        const chNo = Number(chKey);
        if (!chTotals[chNo]) chTotals[chNo] = [0, 0];
        chTotals[chNo][0] += Number(m[chKey][0] || 0);
        chTotals[chNo][1] += Number(m[chKey][1] || 0);
      });
    });

    const trendPts = submitted
      .slice()
      .reverse()
      .map(function (a) {
        return {
          attemptId: a.attemptId,
          studentName: fullName,
          submittedAt: a.submittedAt || a.startedAt,
          totalScore: getAttemptPercent(a),
          rawScore: Number(a.totalScore || 0),
          maxScore: Number(a.maxScore || 100),
          setTitle: getExamSetLabel(a.setId || a.examMode, a.setTitle),
        };
      });

    let chHtml = '<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(230px, 1fr)); gap:8px; margin-bottom:20px;">';
    (window.APP_CONFIG.CHAPTERS || []).forEach(function (ch) {
      const pair = chTotals[ch.no] || [0, 0];
      const has = pair[0] > 0;
      const acc = has ? (pair[1] * 100) / pair[0] : 0;
      const bg = !has ? "var(--bg-elevated)" : acc >= 70 ? "var(--status-success-bg)" : acc >= 50 ? "var(--status-warn-bg)" : "var(--status-danger-bg)";
      chHtml +=
        '<div style="padding:8px 12px; border-radius:8px; border:1px solid var(--border-subtle); background:' + bg + '; display:flex; justify-content:space-between; align-items:center; font-size:13px;">' +
        "<span><strong>บท " + ch.no + "</strong> " + escapeHtml(ch.name) + "</span>" +
        '<strong style="font-family:var(--font-mono); margin-left:8px;">' + (has ? acc.toFixed(0) + "% (" + pair[1] + "/" + pair[0] + ")" : "—") + "</strong>" +
        "</div>";
    });
    chHtml += "</div>";

    let attRowsHtml = "";
    if (stuAttempts.length === 0) {
      attRowsHtml = '<div style="color:var(--ink-muted); padding:14px 0;">ยังไม่มีประวัติการทำข้อสอบ</div>';
    } else {
      attRowsHtml =
        '<div class="admin-table-wrap"><table class="admin-table" style="min-width:520px;"><thead><tr><th>วันที่</th><th>ชุดข้อสอบ</th><th>สถานะ</th><th>คะแนน</th><th>จัดการ</th></tr></thead><tbody>' +
        stuAttempts
          .map(function (a) {
            const isSub = a.status === "SUBMITTED" || a.status === "TIMEOUT_SUBMITTED";
            const maxSc = Number(a.maxScore || 100);
            const pct = getAttemptPercent(a);
            return (
              "<tr>" +
              '<td style="font-family:var(--font-mono); font-size:12.5px;">' + escapeHtml(a.submittedAt || a.startedAt) + "</td>" +
              '<td style="font-size:12.5px;">' + escapeHtml(getExamSetLabel(a.setId || a.examMode, a.setTitle)) + "</td>" +
              "<td>" + getStatusBadgeHtml(a.status) + "</td>" +
              '<td style="font-family:var(--font-mono);">' + (isSub ? "<strong>" + a.totalScore + "</strong>/" + maxSc + " (" + pct.toFixed(1) + "%)" : "—") + "</td>" +
              '<td><div style="display:flex; gap:6px;">' +
              (isSub
                ? '<button type="button" class="btn btn-secondary btn-sm btn-stu-view-rev" data-att-id="' + escapeHtml(a.attemptId) + '">ดูใบตรวจ</button>'
                : "") +
              '<button type="button" class="btn btn-danger btn-sm btn-stu-del-att" data-att-id="' + escapeHtml(a.attemptId) + '">ลบ</button>' +
              "</div></td></tr>"
            );
          })
          .join("") +
        "</tbody></table></div>";
    }

    const clsBadge = formatStudentClassBadge(stu);
    const body = document.getElementById("student-detail-body");
    body.innerHTML =
      '<div style="background:var(--bg-elevated); border:1px solid var(--border-subtle); border-radius:10px; padding:14px 16px; margin-bottom:18px; font-size:14px;">' +
      "<div><strong>อีเมล:</strong> " + escapeHtml(target) + " • <strong>รหัสนักเรียน:</strong> " + escapeHtml(stu && stu.studentId ? stu.studentId : "—") + " • <strong>ชั้น/ห้อง:</strong> " + escapeHtml(clsBadge || "—") + "</div>" +
      '<div style="margin-top:4px;"><strong>เบอร์โทร:</strong> ' + escapeHtml(stu && stu.phone ? stu.phone : "—") + " • <strong>Line ID:</strong> " + escapeHtml(stu && stu.lineId ? stu.lineId : "—") + "</div>" +
      '<div style="margin-top:8px; display:flex; gap:16px; flex-wrap:wrap; font-family:var(--font-mono);">' +
      "<span>สอบแล้ว: <strong>" + submitted.length + " ครั้ง</strong></span>" +
      "<span>สูงสุด: <strong>" + (stu ? Number(stu.highestScore || 0).toFixed(1) : "0.0") + "%</strong></span>" +
      "<span>เฉลี่ย: <strong>" + (stu ? Number(stu.averageScore || 0).toFixed(1) : "0.0") + "%</strong></span>" +
      "</div></div>" +
      '<h4 style="margin:0 0 8px 0; font-size:15px;">กราฟพัฒนาการคะแนน (% คะแนนเต็ม)</h4>' +
      buildScoreTrendSvgHtml(trendPts) +
      '<h4 style="margin:18px 0 10px 0; font-size:15px;">ความแม่นยำสะสมรายบท (20 บท)</h4>' +
      chHtml +
      '<h4 style="margin:12px 0 10px 0; font-size:15px;">ประวัติการทำข้อสอบทั้งหมด</h4>' +
      attRowsHtml;

    document.getElementById("modal-admin-student-detail").classList.remove("hidden");

    body.querySelectorAll(".btn-stu-view-rev").forEach(function (btn) {
      btn.addEventListener("click", function () {
        document.getElementById("modal-admin-student-detail").classList.add("hidden");
        loadAttemptReviewFromAdmin(btn.getAttribute("data-att-id"));
      });
    });
    body.querySelectorAll(".btn-stu-del-att").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.getAttribute("data-att-id");
        document.getElementById("modal-admin-student-detail").classList.add("hidden");
        confirmDeleteAttempts([id], "คุณต้องการลบประวัติการสอบรหัส <code>" + escapeHtml(id) + "</code> ของ <strong>" + escapeHtml(fullName) + "</strong> ใช่หรือไม่?");
      });
    });
  }

  /* ---------- Admin Tab 6: Exam Sets & Question Management ---------- */

  function renderAdminSetsTab() {
    const data = state.admin.data;
    const wrap = document.getElementById("admin-sets-table-wrap");
    if (!data || !wrap) return;

    const catFilter = state.admin.setsCatFilter || "ALL";
    const sets = (data.examSets || []).filter(function (s) {
      return catFilter === "ALL" || s.category === catFilter;
    });

    if (sets.length === 0) {
      wrap.innerHTML = '<div style="padding:28px; text-align:center; color:var(--ink-muted);">ยังไม่มีชุดข้อสอบในหมวดหมู่ที่เลือก</div>';
      return;
    }

    let html =
      '<table class="admin-table"><thead><tr>' +
      "<th>รหัสชุด / หมวด</th><th>ชื่อเรื่อง / ชุดข้อสอบ</th><th>จำนวนข้อ</th><th>เวลา</th><th>คะแนนเต็ม</th><th>แสดงให้นักเรียนเห็น</th><th>จัดการ</th>" +
      "</tr></thead><tbody>";

    sets.forEach(function (s) {
      const cMeta = getCategoryMeta(s.category);
      const durText = Number(s.durationMinutes || 0) > 0 ? s.durationMinutes + " นาที" : "ไม่จับเวลา";
      const sc = Number(s.sampleCount || 0);
      const effCnt = Number(s.effectiveQuestionCount || (sc > 0 ? Math.min(sc, s.questionCount) : s.questionCount));
      const qBreakdown =
        s.questionCount === 0
          ? '<span style="color:var(--status-warn); font-weight:600;">0 ข้อ (รอเพิ่มโจทย์)</span>'
          : (sc > 0
              ? "<strong>สุ่ม " + effCnt + "/" + s.questionCount + " ข้อ</strong>"
              : "<strong>" + s.questionCount + " ข้อ</strong>") +
            "<div style='font-size:11px; color:var(--ink-muted);'>ปรนัย " + s.mcCount + " • เติม " + s.numCount + (Number(s.passScorePercent || 0) > 0 ? " • ผ่าน ≥ " + s.passScorePercent + "%" : "") + "</div>";

      const subParts = [];
      if (s.gradeLevel) {
        subParts.push(s.gradeLevel + (s.term && s.term !== "-" ? " • " + s.term : ""));
      }
      if (s.subtitle) subParts.push(s.subtitle);

      const visBtnCls =
        s.status === "OPEN"
          ? "admin-vis-toggle-btn is-visible"
          : s.status === "COMING_SOON"
          ? "admin-vis-toggle-btn is-coming"
          : "admin-vis-toggle-btn is-hidden";
      const visBtnLabel =
        s.status === "OPEN"
          ? "👁️ เปิดแสดง"
          : s.status === "COMING_SOON"
          ? "🔜 เร็วๆ นี้"
          : "🙈 ซ่อนอยู่";

      html +=
        "<tr>" +
        "<td>" +
        '<div style="margin-bottom:4px;"><span class="set-cat-badge ' + escapeHtml(cMeta.badgeClass) + '">' + escapeHtml(cMeta.shortLabel) + "</span></div>" +
        '<div style="font-family:var(--font-mono); font-size:12px; font-weight:700;">' + escapeHtml(s.setId) + "</div>" +
        "</td>" +
        "<td>" +
        '<div style="font-weight:700;">' + escapeHtml(s.title) + "</div>" +
        (subParts.length > 0
          ? '<div style="font-size:12px; color:var(--ink-muted);">' + escapeHtml(subParts.join(" — ")) + "</div>"
          : "") +
        (s.sourceSheet
          ? '<div style="font-size:11.5px; color:var(--brand-blue); font-weight:600; margin-top:2px;">📄 ชีต: ' +
            escapeHtml(s.sourceSheet) +
            "</div>"
          : "") +
        "</td>" +
        '<td style="font-family:var(--font-mono); font-size:12.5px;">' + qBreakdown + "</td>" +
        '<td style="font-family:var(--font-mono); font-size:12.5px;">' + escapeHtml(durText) + "</td>" +
        '<td style="font-family:var(--font-mono); font-size:12.5px;">' +
        "<strong>" + (s.maxScore || 0) + "</strong>" +
        '<div style="font-size:11px; color:var(--ink-muted);">MC:' + s.mcPoints + " NUM:" + s.numPoints + "</div>" +
        "</td>" +
        "<td>" +
        '<div style="display:flex; flex-direction:column; gap:5px; min-width:136px;">' +
        '<button type="button" class="' + visBtnCls + ' adm-vis-toggle-btn" data-set-id="' + escapeHtml(s.setId) + '">' +
        escapeHtml(visBtnLabel) +
        "</button>" +
        '<select class="form-select adm-set-status-sel" data-set-id="' + escapeHtml(s.setId) + '" style="min-height:30px; padding:2px 6px; font-size:11.5px; width:100%;">' +
        '<option value="OPEN"' + (s.status === "OPEN" ? " selected" : "") + ">OPEN (เปิดทำ)</option>" +
        '<option value="HIDDEN"' + (s.status === "HIDDEN" ? " selected" : "") + ">HIDDEN (ซ่อน)</option>" +
        '<option value="COMING_SOON"' + (s.status === "COMING_SOON" ? " selected" : "") + ">COMING_SOON (เร็วๆ นี้)</option>" +
        "</select>" +
        "</div>" +
        "</td>" +
        '<td><div style="display:flex; gap:6px; flex-wrap:wrap;">' +
        '<button type="button" class="btn btn-secondary btn-sm btn-adm-view-qs" data-set-id="' + escapeHtml(s.setId) + '">📋 ดูโจทย์ (' + (s.questionCount || 0) + ')</button>' +
        '<button type="button" class="btn btn-secondary btn-sm btn-adm-edit-set" data-set-id="' + escapeHtml(s.setId) + '">แก้ไขชุด</button>' +
        '<button type="button" class="btn btn-primary btn-sm btn-adm-add-q" data-set-id="' + escapeHtml(s.setId) + '">+ เพิ่มโจทย์</button>' +
        "</div></td>" +
        "</tr>";
    });
    html += "</tbody></table>";
    wrap.innerHTML = html;

    wrap.querySelectorAll(".adm-vis-toggle-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        toggleExamSetVisibility(btn.getAttribute("data-set-id"), btn);
      });
    });

    wrap.querySelectorAll(".adm-set-status-sel").forEach(function (sel) {
      sel.addEventListener("change", async function () {
        const sid = sel.getAttribute("data-set-id");
        const setObj = getExamSetObj(sid);
        if (!setObj) return;
        const nextStatus = sel.value;
        sel.disabled = true;
        try {
          const res = await callApi("adminSaveExamSet", {
            sessionToken: state.sessionToken,
            isNew: false,
            examSet: { ...setObj, status: nextStatus },
          });
          if (Array.isArray(res.examSets) && state.admin.data) {
            state.admin.data.examSets = res.examSets;
            state.examSets = res.examSets;
          }
          renderAllAdminDashboardViews();
          renderPortalDashboard();
          showToast("เปลี่ยนสถานะชุด " + sid + " เป็น " + nextStatus + " เรียบร้อยแล้ว");
        } catch (err) {
          sel.value = setObj.status;
          showToast(err.message, "danger");
        } finally {
          sel.disabled = false;
        }
      });
    });

    wrap.querySelectorAll(".btn-adm-view-qs").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openAdminSetQuestionsModal(btn.getAttribute("data-set-id"));
      });
    });

    wrap.querySelectorAll(".btn-adm-edit-set").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const s = getExamSetObj(btn.getAttribute("data-set-id"));
        if (s) openExamSetEditorModal(s);
      });
    });

    wrap.querySelectorAll(".btn-adm-add-q").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openAddQuestionModal(btn.getAttribute("data-set-id"));
      });
    });
  }

  function openExamSetEditorModal(setObj) {
    const isNew = !setObj;
    state.admin.editingSetOriginalId = isNew ? "" : setObj.setId;
    document.getElementById("admin-set-editor-title").textContent = isNew
      ? "สร้างชุดข้อสอบใหม่"
      : "แก้ไขชุดข้อสอบ: " + setObj.setId;

    const idInput = document.getElementById("seted-id");
    idInput.value = isNew ? "" : setObj.setId;
    idInput.readOnly = !isNew;
    idInput.style.background = isNew ? "" : "var(--bg-subtle)";

    const defaultCat =
      isNew && state.admin.setsCatFilter && state.admin.setsCatFilter !== "ALL"
        ? state.admin.setsCatFilter
        : "LESSON";
    const defaultDur =
      defaultCat === "RETAKE" || defaultCat === "LESSON"
        ? 0
        : defaultCat === "ALEVEL" || defaultCat === "SAMAN" || defaultCat === "COMPETITION"
        ? 90
        : 60;
    document.getElementById("seted-category").value = isNew ? defaultCat : setObj.category;
    document.getElementById("seted-title").value = isNew ? "" : setObj.title;
    document.getElementById("seted-subtitle").value = isNew ? "" : setObj.subtitle;
    document.getElementById("seted-grade").value = isNew ? "" : (setObj.gradeLevel || "");
    document.getElementById("seted-term").value = isNew ? "-" : (setObj.term || "-");
    document.getElementById("seted-year").value = isNew || !setObj.yearBE ? "" : setObj.yearBE;
    document.getElementById("seted-duration").value = isNew ? defaultDur : setObj.durationMinutes;
    document.getElementById("seted-mc-pts").value = isNew ? 1 : setObj.mcPoints;
    document.getElementById("seted-num-pts").value = isNew ? 2 : setObj.numPoints;
    document.getElementById("seted-status").value = isNew ? "OPEN" : setObj.status;
    document.getElementById("seted-sort").value = isNew ? 350 : setObj.sortOrder;
    document.getElementById("seted-sample-count").value = isNew ? (defaultCat === "RETAKE" ? 10 : 0) : Number(setObj.sampleCount || 0);
    document.getElementById("seted-pass-percent").value = isNew ? (defaultCat === "RETAKE" ? 60 : 0) : Number(setObj.passScorePercent || 0);
    const sourceSel = document.getElementById("seted-source-sheet");
    if (sourceSel) {
      const currentVal = isNew ? "" : String(setObj.sourceSheet || "").trim();
      const opts = ['<option value="">Questions_Bank (คลังข้อสอบรวมมาตรฐาน)</option>'];
      const seen = {};
      (state.admin.availableQuestionSheets || []).forEach(function (sh) {
        if (!sh || !sh.name || seen[sh.name]) return;
        seen[sh.name] = true;
        opts.push(
          '<option value="' +
            escapeHtml(sh.name) +
            '">' +
            escapeHtml(sh.name + " (" + Number(sh.rowCount || 0) + " ข้อ)") +
            "</option>"
        );
      });
      if (currentVal && currentVal !== "Questions_Bank" && !seen[currentVal]) {
        opts.push(
          '<option value="' +
            escapeHtml(currentVal) +
            '">' +
            escapeHtml(currentVal) +
            "</option>"
        );
      }
      sourceSel.innerHTML = opts.join("");
      sourceSel.value = currentVal === "Questions_Bank" ? "" : currentVal;
    }
    document.getElementById("seted-notes").value = isNew ? "" : setObj.notes;

    document.getElementById("modal-admin-set-editor").classList.remove("hidden");
  }

  async function handleSaveExamSetSubmit(ev) {
    ev.preventDefault();
    const isNew = !state.admin.editingSetOriginalId;
    const btn = document.getElementById("btn-save-set-editor");
    const sourceSel = document.getElementById("seted-source-sheet");
    const examSet = {
      setId: isNew ? document.getElementById("seted-id").value.trim() : state.admin.editingSetOriginalId,
      category: document.getElementById("seted-category").value,
      title: document.getElementById("seted-title").value.trim(),
      subtitle: document.getElementById("seted-subtitle").value.trim(),
      gradeLevel: document.getElementById("seted-grade").value.trim(),
      term: document.getElementById("seted-term").value.trim(),
      yearBE: document.getElementById("seted-year").value.trim(),
      durationMinutes: Number(document.getElementById("seted-duration").value || 0),
      mcPoints: Number(document.getElementById("seted-mc-pts").value || 0),
      numPoints: Number(document.getElementById("seted-num-pts").value || 0),
      status: document.getElementById("seted-status").value,
      sortOrder: Number(document.getElementById("seted-sort").value || 350),
      sampleCount: Number(document.getElementById("seted-sample-count").value || 0),
      passScorePercent: Number(document.getElementById("seted-pass-percent").value || 0),
      sourceSheet: sourceSel ? sourceSel.value.trim() : "",
      notes: document.getElementById("seted-notes").value.trim(),
    };

    btn.disabled = true;
    btn.textContent = "กำลังบันทึก...";
    try {
      const res = await callApi("adminSaveExamSet", {
        sessionToken: state.sessionToken,
        isNew: isNew,
        examSet: examSet,
      });
      if (Array.isArray(res.examSets) && state.admin.data) {
        state.admin.data.examSets = res.examSets;
        state.examSets = res.examSets;
      }
      if (Array.isArray(res.availableQuestionSheets)) {
        state.admin.availableQuestionSheets = res.availableQuestionSheets;
      }
      document.getElementById("modal-admin-set-editor").classList.add("hidden");
      renderAdminFilterOptions();
      renderAllAdminDashboardViews();
      renderPortalDashboard();
      showToast((isNew ? "สร้างชุดข้อสอบ " : "บันทึกชุดข้อสอบ ") + examSet.setId + " เรียบร้อยแล้ว");
    } catch (err) {
      showToast(err.message, "danger");
    } finally {
      btn.disabled = false;
      btn.textContent = "บันทึกข้อมูลชุดข้อสอบ";
    }
  }

  function populateAddQuestionChapters() {
    const sel = document.getElementById("addq-chapter");
    if (!sel || sel.options.length > 0) return;
    const opts = (window.APP_CONFIG.CHAPTERS || []).map(function (c) {
      return '<option value="' + c.no + '">บทที่ ' + c.no + ": " + escapeHtml(c.name) + "</option>";
    });
    opts.push('<option value="21">บทที่ 21: หัวข้อเสริมหลักสูตรเก่า (นอกหลักสูตร 2560)</option>');
    sel.innerHTML = opts.join("");
  }

  function updateAddQuestionTypeVisibility() {
    const qType = document.getElementById("addq-type").value;
    const isMc = qType === "MC";
    document.getElementById("addq-choices-box").classList.toggle("hidden", !isMc);
    document.getElementById("addq-num-box").classList.toggle("hidden", isMc);
  }

  function resolveSetChapterNo(setObj, setId) {
    if (setObj && Number(setObj.chapterNo) >= 1 && Number(setObj.chapterNo) <= 21) {
      return Number(setObj.chapterNo);
    }
    const idCandidates = [
      String((setObj && setObj.setId) || "").trim(),
      String(setId || "").trim(),
    ];
    for (let i = 0; i < idCandidates.length; i++) {
      const idStr = idCandidates[i];
      if (!idStr) continue;
      const mCh = idStr.match(/(?:^|[_-])CH0?(\d{1,2})(?:$|[_-])/i);
      if (mCh) {
        const ch = Number(mCh[1]);
        if (ch >= 1 && ch <= 21) return ch;
      }
    }

    const title = String((setObj && setObj.title) || "").trim();
    const mTitleCh = title.match(/บทที่\s*0?(\d{1,2})/);
    if (mTitleCh) {
      const ch = Number(mTitleCh[1]);
      if (ch >= 1 && ch <= 21) return ch;
    }

    const haystack = [
      title,
      String((setObj && setObj.subtitle) || ""),
      String((setObj && setObj.sourceSheet) || ""),
      String(setId || ""),
    ]
      .join(" ")
      .toLowerCase();

    const chapters = ((window.APP_CONFIG && window.APP_CONFIG.CHAPTERS) || []).slice().sort(function (a, b) {
      return String(b.name || "").length - String(a.name || "").length;
    });
    for (let i = 0; i < chapters.length; i++) {
      const cName = String(chapters[i].name || "").toLowerCase().trim();
      if (cName && haystack.indexOf(cName) !== -1) {
        return Number(chapters[i].no);
      }
    }

    const keywordMap = [
      { kw: "คลื่นแม่เหล็กไฟฟ้า", no: 16 },
      { kw: "ฟิสิกส์นิวเคลียร์", no: 20 },
      { kw: "ฟิสิกส์อนุภาค", no: 20 },
      { kw: "กัมมันต", no: 20 },
      { kw: "ฟิสิกส์อะตอม", no: 19 },
      { kw: "อะตอม", no: 19 },
      { kw: "ฮาร์มอนิก", no: 8 },
      { kw: "shm", no: 8 },
      { kw: "โพรเจกไทล์", no: 7 },
      { kw: "โปรเจกไทล์", no: 7 },
      { kw: "แนวโค้ง", no: 7 },
      { kw: "การชน", no: 6 },
      { kw: "โมเมนตัม", no: 6 },
      { kw: "งานและพลังงาน", no: 5 },
      { kw: "สมดุล", no: 4 },
      { kw: "กฎการเคลื่อนที่", no: 3 },
      { kw: "แนวตรง", no: 2 },
      { kw: "ธรรมชาติและพัฒนาการ", no: 1 },
      { kw: "เสียง", no: 12 },
      { kw: "แสงเชิงคลื่น", no: 10 },
      { kw: "แทรกสอด", no: 10 },
      { kw: "เลี้ยวเบน", no: 10 },
      { kw: "แสงเชิงรังสี", no: 11 },
      { kw: "เลนส์", no: 11 },
      { kw: "กระจก", no: 11 },
      { kw: "แสง", no: 11 },
      { kw: "คลื่น", no: 9 },
      { kw: "ไฟฟ้าสถิต", no: 13 },
      { kw: "ไฟฟ้ากระแส", no: 14 },
      { kw: "แม่เหล็ก", no: 15 },
      { kw: "ของแข็ง", no: 18 },
      { kw: "ของไหล", no: 18 },
      { kw: "ความร้อน", no: 17 },
      { kw: "แก๊ส", no: 17 },
    ];
    for (let i = 0; i < keywordMap.length; i++) {
      if (haystack.indexOf(keywordMap[i].kw) !== -1) {
        return keywordMap[i].no;
      }
    }
    return 1;
  }

  function updateAddQuestionUploadLock() {
    const btn = document.getElementById("btn-save-add-question");
    if (!btn || btn.dataset.submitting === "1") return;
    const busy = Number(state.admin.uploadingImagesCount || 0) > 0;
    btn.disabled = busy;
    btn.textContent = busy ? "กำลังอัปโหลดรูปภาพ..." : "บันทึกข้อสอบลงคลัง";
  }

  function prepareImageFileForUpload(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        reject(new Error("ไม่พบไฟล์รูปภาพ"));
        return;
      }
      const mime = String(file.type || "").toLowerCase();
      const name = String(file.name || "image.png");
      const extOk = /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(name);
      if (mime && mime.indexOf("image/") !== 0 && !extOk) {
        reject(new Error("กรุณาเลือกไฟล์รูปภาพเท่านั้น (PNG, JPG, WebP หรือ GIF)"));
        return;
      }

      const directAllowed =
        mime === "image/png" ||
        mime === "image/jpeg" ||
        mime === "image/jpg" ||
        mime === "image/webp" ||
        mime === "image/gif";

      if (directAllowed && Number(file.size || 0) <= 450 * 1024) {
        const reader = new FileReader();
        reader.onload = function () {
          const dataUrl = String(reader.result || "");
          resolve({
            base64Data: dataUrl,
            mimeType: mime === "image/jpg" ? "image/jpeg" : mime,
            fileName: name,
            previewDataUrl: dataUrl,
          });
        };
        reader.onerror = function () {
          reject(new Error("ไม่สามารถอ่านไฟล์รูปภาพได้"));
        };
        reader.readAsDataURL(file);
        return;
      }

      const objUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        try {
          URL.revokeObjectURL(objUrl);
          const origW = img.naturalWidth || img.width || 800;
          const origH = img.naturalHeight || img.height || 600;
          const encodeAt = function (maxDim, quality) {
            const scale = Math.min(1, maxDim / Math.max(origW, origH));
            const w = Math.max(1, Math.round(origW * scale));
            const h = Math.max(1, Math.round(origH * scale));
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            return canvas.toDataURL("image/jpeg", quality);
          };

          let dataUrl = encodeAt(1600, 0.86);
          if (dataUrl.length > 4.5 * 1024 * 1024) {
            dataUrl = encodeAt(1280, 0.72);
          }
          const jpgName = name.replace(/\.[^.\\/]+$/, "") + ".jpg";
          resolve({
            base64Data: dataUrl,
            mimeType: "image/jpeg",
            fileName: jpgName,
            previewDataUrl: dataUrl,
          });
        } catch (err) {
          reject(new Error("ย่อขนาดรูปภาพไม่สำเร็จ: " + (err && err.message ? err.message : err)));
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(objUrl);
        reject(new Error("เบราว์เซอร์ไม่สามารถถอดรหัสไฟล์ภาพนี้ได้ (แนะนำใช้ PNG หรือ JPG)"));
      };
      img.src = objUrl;
    });
  }

  function renderDropzonePreview(dz, previewSrc, statusText, mode) {
    if (!dz) return;
    dz.classList.remove("is-uploading", "is-ready", "is-error");
    if (mode === "uploading") dz.classList.add("is-uploading");
    else if (mode === "ready") dz.classList.add("is-ready");
    else if (mode === "error") dz.classList.add("is-error");

    const previewBox = dz.querySelector(".img-dropzone-preview");
    const thumb = dz.querySelector(".img-dropzone-thumb");
    const statusEl = dz.querySelector(".img-dropzone-status");
    const hasContent = Boolean(previewSrc || statusText || mode === "uploading" || mode === "error");
    if (previewBox) {
      previewBox.classList.toggle("hidden", !hasContent);
    }
    if (thumb) {
      if (previewSrc) {
        thumb.src = previewSrc;
        thumb.classList.remove("hidden");
      } else {
        thumb.removeAttribute("src");
        thumb.classList.add("hidden");
      }
    }
    if (statusEl) {
      statusEl.textContent = statusText || "";
    }
  }

  function syncDropzoneFromInput(dz) {
    if (!dz) return;
    const inputId = dz.getAttribute("data-target-input") || "";
    const purpose = dz.getAttribute("data-purpose") || "question";
    const input = inputId ? document.getElementById(inputId) : null;
    const val = input ? String(input.value || "").trim() : "";
    if (!val) {
      renderDropzonePreview(dz, "", "", "idle");
      return;
    }
    if (purpose === "solution") {
      renderDropzonePreview(dz, "", "ใช้ภาพเฉลยส่วนตัวจาก Drive ID: " + val, "ready");
      return;
    }
    const norm = normalizeClientImageUrl(val);
    if (norm) {
      renderDropzonePreview(dz, norm, "พร้อมแสดงรูปภาพประกอบ ✓", "ready");
    } else {
      renderDropzonePreview(dz, "", "กรุณาตรวจสอบรูปแบบลิงก์ (ต้องขึ้นต้นด้วย https://)", "error");
    }
  }

  function resetAllAddQuestionDropzones() {
    state.admin.uploadingImagesCount = 0;
    const modal = document.getElementById("modal-admin-add-question");
    if (modal) {
      modal.querySelectorAll("[data-img-dropzone]").forEach(function (dz) {
        dz.dataset.uploadGen = String(Number(dz.dataset.uploadGen || 0) + 1);
        dz.classList.remove("is-dragover");
        const fileInp = dz.querySelector(".img-dropzone-file");
        if (fileInp) fileInp.value = "";
        renderDropzonePreview(dz, "", "", "idle");
      });
    }
    updateAddQuestionUploadLock();
  }

  async function handleDropzoneImageFile(dz, file) {
    if (!dz || !file) return;
    if (state.admin.needsBackendUpgrade) {
      showToast("กรุณาอัปเดตโค้ดหลังบ้าน Google Apps Script เป็นเวอร์ชัน 3.10-moveq ก่อนอัปโหลดรูปภาพ", "warn", 6000);
      return;
    }

    const purpose = dz.getAttribute("data-purpose") || "question";
    const targetId = dz.getAttribute("data-target-input") || "";
    const myGen = String(Number(dz.dataset.uploadGen || 0) + 1);
    dz.dataset.uploadGen = myGen;

    state.admin.uploadingImagesCount = Number(state.admin.uploadingImagesCount || 0) + 1;
    updateAddQuestionUploadLock();
    renderDropzonePreview(dz, "", "กำลังเตรียมและย่อขนาดรูปภาพ...", "uploading");

    try {
      const prepared = await prepareImageFileForUpload(file);
      if (dz.dataset.uploadGen !== myGen) return;
      renderDropzonePreview(dz, prepared.previewDataUrl, "กำลังอัปโหลดขึ้น Google Drive...", "uploading");

      const res = await callApi("adminUploadImage", {
        sessionToken: state.sessionToken,
        purpose: purpose,
        setId: state.admin.addQuestionSetId || "",
        fileName: prepared.fileName,
        mimeType: prepared.mimeType,
        base64Data: prepared.base64Data,
      });
      if (dz.dataset.uploadGen !== myGen) return;

      const targetInput = targetId ? document.getElementById(targetId) : null;
      if (purpose === "solution") {
        if (targetInput) targetInput.value = res.fileId || "";
        renderDropzonePreview(
          dz,
          prepared.previewDataUrl,
          "อัปโหลดภาพเฉลยส่วนตัวลง Drive สำเร็จ ✓ (ID: " + (res.fileId || "-") + ")",
          "ready"
        );
      } else {
        if (targetInput) targetInput.value = res.imageUrl || "";
        renderDropzonePreview(
          dz,
          prepared.previewDataUrl || res.imageUrl || "",
          "อัปโหลดขึ้น " + (res.folderName || "Google Drive") + " สำเร็จ ✓",
          "ready"
        );
      }
      showToast("อัปโหลดรูปภาพลง Google Drive เรียบร้อยแล้ว");
    } catch (err) {
      if (dz.dataset.uploadGen === myGen) {
        const rawMsg = String((err && err.message) || err || "เกิดข้อผิดพลาด");
        let friendlyMsg = rawMsg;
        if (rawMsg.indexOf("ไม่พบคำสั่ง API") !== -1) {
          friendlyMsg = "หลังบ้านยังเป็นเวอร์ชันเดิม กรุณา Deploy Apps Script เวอร์ชัน 3.10-moveq ก่อน";
        } else if (
          (rawMsg.indexOf("googleapis.com/auth/drive") !== -1 ||
            rawMsg.indexOf("You do not have permission to call DriveApp") !== -1) &&
          rawMsg.indexOf("authorizeDriveUpload") === -1
        ) {
          friendlyMsg =
            "ยังไม่ได้อนุญาตสิทธิ์เขียน Google Drive กรุณาอัปเดตโค้ด Apps Script เป็น v3.10-moveq แล้วเลือกฟังก์ชัน authorizeDriveUpload กด Run เพื่ออนุญาตสิทธิ์ 1 ครั้ง ก่อน Deploy เวอร์ชันใหม่";
        }
        renderDropzonePreview(dz, "", "อัปโหลดไม่สำเร็จ: " + friendlyMsg, "error");
        showToast("อัปโหลดรูปภาพไม่สำเร็จ: " + friendlyMsg, "danger", 6000);
      }
    } finally {
      state.admin.uploadingImagesCount = Math.max(0, Number(state.admin.uploadingImagesCount || 0) - 1);
      updateAddQuestionUploadLock();
    }
  }

  function initAddQuestionDropzones() {
    const modal = document.getElementById("modal-admin-add-question");
    if (!modal || modal.dataset.dropzonesReady === "1") return;
    modal.dataset.dropzonesReady = "1";

    modal.addEventListener("dragover", function (ev) {
      ev.preventDefault();
    });
    modal.addEventListener("drop", function (ev) {
      if (!ev.target.closest("[data-img-dropzone]")) {
        ev.preventDefault();
      }
    });

    modal.querySelectorAll("[data-img-dropzone]").forEach(function (dz) {
      const fileInp = dz.querySelector(".img-dropzone-file");
      const pickBtn = dz.querySelector(".btn-pick-dropzone");
      const clearBtn = dz.querySelector(".btn-clear-dropzone");
      const headEl = dz.querySelector(".img-dropzone-head");
      const thumbEl = dz.querySelector(".img-dropzone-thumb");
      const targetId = dz.getAttribute("data-target-input") || "";
      const targetInput = targetId ? document.getElementById(targetId) : null;

      if (pickBtn && fileInp) {
        pickBtn.addEventListener("click", function (ev) {
          ev.stopPropagation();
          fileInp.click();
        });
      }
      if (headEl && fileInp) {
        headEl.addEventListener("click", function (ev) {
          if (ev.target.closest("button")) return;
          fileInp.click();
        });
      }
      if (fileInp) {
        fileInp.addEventListener("change", function () {
          const f = fileInp.files && fileInp.files[0];
          fileInp.value = "";
          if (f) handleDropzoneImageFile(dz, f);
        });
      }
      if (clearBtn) {
        clearBtn.addEventListener("click", function (ev) {
          ev.stopPropagation();
          dz.dataset.uploadGen = String(Number(dz.dataset.uploadGen || 0) + 1);
          if (targetInput) targetInput.value = "";
          if (fileInp) fileInp.value = "";
          renderDropzonePreview(dz, "", "", "idle");
        });
      }
      if (thumbEl) {
        thumbEl.addEventListener("click", function (ev) {
          ev.stopPropagation();
          if (thumbEl.src) openLightbox(thumbEl.src);
        });
      }
      if (targetInput) {
        targetInput.addEventListener("input", function () {
          dz.dataset.uploadGen = String(Number(dz.dataset.uploadGen || 0) + 1);
          syncDropzoneFromInput(dz);
        });
      }

      dz.addEventListener("dragenter", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        dz.classList.add("is-dragover");
      });
      dz.addEventListener("dragover", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
        dz.classList.add("is-dragover");
      });
      dz.addEventListener("dragleave", function (ev) {
        if (!dz.contains(ev.relatedTarget)) {
          dz.classList.remove("is-dragover");
        }
      });
      dz.addEventListener("drop", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        dz.classList.remove("is-dragover");
        const files = ev.dataTransfer && ev.dataTransfer.files;
        let droppedFile = files && files[0];
        if (!droppedFile && ev.dataTransfer && ev.dataTransfer.items) {
          for (let i = 0; i < ev.dataTransfer.items.length; i++) {
            const it = ev.dataTransfer.items[i];
            if (it.kind === "file") {
              droppedFile = it.getAsFile();
              if (droppedFile) break;
            }
          }
        }
        if (droppedFile) {
          handleDropzoneImageFile(dz, droppedFile);
        }
      });
    });

    modal.addEventListener("paste", function (ev) {
      if (modal.classList.contains("hidden")) return;
      const cd = ev.clipboardData;
      if (!cd) return;
      let pastedImg = null;
      if (cd.items) {
        for (let i = 0; i < cd.items.length; i++) {
          const item = cd.items[i];
          if (item && item.type && item.type.indexOf("image/") === 0) {
            pastedImg = item.getAsFile();
            if (pastedImg) break;
          }
        }
      }
      if (!pastedImg && cd.files && cd.files[0] && String(cd.files[0].type || "").indexOf("image/") === 0) {
        pastedImg = cd.files[0];
      }
      if (!pastedImg) return;

      let targetDz = ev.target && ev.target.closest ? ev.target.closest("[data-img-dropzone]") : null;
      if (!targetDz && document.activeElement && document.activeElement.closest) {
        targetDz = document.activeElement.closest("[data-img-dropzone]");
      }
      if (!targetDz) {
        targetDz = modal.querySelector('[data-upload-slot="question"]');
      }
      if (!targetDz || targetDz.closest(".hidden")) return;

      ev.preventDefault();
      handleDropzoneImageFile(targetDz, pastedImg);
    });
  }

  function configureAddQuestionNumericFields(setObj) {
    const numSpec = getNumericFormatSpec(setObj && setObj.category);
    const numTypeOpt = document.getElementById("addq-type-num-opt");
    if (numTypeOpt) {
      numTypeOpt.textContent = numSpec.allowMulti
        ? "อัตนัยเติมคำตอบตัวเลข (" + numSpec.patternLabel + " • หลายคำตอบ/หลายช่อง)"
        : "อัตนัยเติมคำตอบตัวเลข (" + numSpec.patternLabel + ")";
    }
    const singleSec = document.getElementById("addq-num-single-section");
    const multiSec = document.getElementById("addq-num-multi-section");
    if (singleSec) singleSec.classList.toggle("hidden", Boolean(numSpec.allowMulti));
    if (multiSec) multiSec.classList.toggle("hidden", !numSpec.allowMulti);

    const ansNumLbl = document.getElementById("addq-answer-num-label");
    if (ansNumLbl) {
      ansNumLbl.textContent = numSpec.isReview
        ? "เฉลยคำตอบตัวเลข (0 ถึง 99,999,999.999 • สูงสุด 8 หลัก ทศนิยม 3 ตำแหน่ง) *"
        : "เฉลยคำตอบตัวเลข (0 ถึง 9999.99) *";
    }
    const ansNumInp = document.getElementById("addq-answer-num");
    if (ansNumInp) {
      ansNumInp.step = numSpec.step;
      ansNumInp.min = "0";
      ansNumInp.max = String(numSpec.maxValue);
      ansNumInp.placeholder = numSpec.isReview ? "เช่น 25.125 หรือ 12500000" : "เช่น 25.5 หรือ 120";
    }
  }

  function refreshAddQuestionNumSlotHeaders() {
    const listEl = document.getElementById("addq-num-slots-list");
    if (!listEl) return;
    const rows = listEl.querySelectorAll(".addq-num-slot-row");
    rows.forEach(function (row, idx) {
      const titleEl = row.querySelector(".addq-num-slot-title");
      if (titleEl) {
        titleEl.textContent = "ช่องคำตอบที่ " + (idx + 1);
      }
      const rmBtn = row.querySelector(".addq-slot-remove-btn");
      if (rmBtn) {
        rmBtn.classList.toggle("hidden", rows.length <= 1);
      }
    });
    const addBtn = document.getElementById("btn-add-num-slot");
    if (addBtn) {
      addBtn.disabled = rows.length >= 6;
    }
  }

  function updateAddQuestionNumSlotPreview(row, spec) {
    if (!row) return;
    const activeSpec = spec || getNumericFormatSpec("RETAKE");
    const valsInp = row.querySelector(".addq-slot-vals-input");
    const prevEl = row.querySelector(".addq-num-slot-preview");
    if (!valsInp || !prevEl) return;
    const raw = String(valsInp.value || "").trim();
    if (!raw) {
      prevEl.textContent = "";
      prevEl.classList.add("hidden");
      prevEl.classList.remove("is-error");
      return;
    }
    prevEl.classList.remove("hidden");
    if (raw.indexOf(";") !== -1) {
      prevEl.classList.add("is-error");
      prevEl.textContent = "⚠️ หากต้องการเพิ่มหลายช่องคำตอบ ให้กดปุ่ม '+ เพิ่มช่องคำตอบย่อย' ด้านล่างแทนการใช้เครื่องหมาย ;";
      return;
    }
    const parsed = parseClientNumericAnswerKey(raw, { ...activeSpec, allowMulti: true }, true);
    if (!parsed.ok) {
      prevEl.classList.add("is-error");
      prevEl.textContent = "⚠️ " + (parsed.error || "รูปแบบตัวเลขไม่ถูกต้อง");
      return;
    }
    prevEl.classList.remove("is-error");
    const alts = parsed.slots[0] || [];
    prevEl.textContent =
      "✓ ยอมรับ: " +
      formatDisplayAlternatives(alts) +
      (alts.length === 1 ? " (รหัส " + alts[0] + ")" : " (" + alts.length + " ค่า)");
  }

  function createAddQuestionNumSlotRow(labelVal, valsStr, spec) {
    const activeSpec = spec || getNumericFormatSpec("RETAKE");
    const row = document.createElement("div");
    row.className = "addq-num-slot-row";

    const head = document.createElement("div");
    head.className = "addq-num-slot-head";
    const titleEl = document.createElement("strong");
    titleEl.className = "addq-num-slot-title";
    titleEl.style.cssText = "font-size:13.5px; color:var(--brand-navy);";
    titleEl.textContent = "ช่องคำตอบที่ 1";

    const rmBtn = document.createElement("button");
    rmBtn.type = "button";
    rmBtn.className = "btn btn-ghost btn-xs addq-slot-remove-btn";
    rmBtn.style.color = "var(--status-danger)";
    rmBtn.textContent = "ลบช่องนี้";
    rmBtn.addEventListener("click", function () {
      const listEl = document.getElementById("addq-num-slots-list");
      if (listEl && listEl.children.length > 1) {
        row.remove();
        refreshAddQuestionNumSlotHeaders();
      }
    });
    head.appendChild(titleEl);
    head.appendChild(rmBtn);
    row.appendChild(head);

    const fields = document.createElement("div");
    fields.className = "addq-num-slot-fields";

    const lblGrp = document.createElement("div");
    const lblTitle = document.createElement("label");
    lblTitle.className = "form-label";
    lblTitle.style.fontSize = "12.5px";
    lblTitle.textContent = "ป้ายชื่อค่า (ไม่บังคับ รองรับ $...$)";
    const lblInp = document.createElement("input");
    lblInp.type = "text";
    lblInp.className = "form-input addq-slot-label-input";
    lblInp.placeholder = "เช่น ก) ความเร็ว (m/s)";
    lblInp.value = String(labelVal || "");
    lblGrp.appendChild(lblTitle);
    lblGrp.appendChild(lblInp);

    const valGrp = document.createElement("div");
    const valTitle = document.createElement("label");
    valTitle.className = "form-label";
    valTitle.style.fontSize = "12.5px";
    valTitle.textContent = "คำตอบที่ยอมรับ (คั่นหลายค่าด้วย | ) *";
    const valInp = document.createElement("input");
    valInp.type = "text";
    valInp.className = "form-input addq-slot-vals-input";
    valInp.style.fontFamily = "var(--font-mono)";
    valInp.placeholder = "เช่น 9.8 หรือ 9.8 | 10";
    valInp.value = String(valsStr || "");
    valGrp.appendChild(valTitle);
    valGrp.appendChild(valInp);

    fields.appendChild(lblGrp);
    fields.appendChild(valGrp);
    row.appendChild(fields);

    const prev = document.createElement("div");
    prev.className = "addq-num-slot-preview hidden";
    row.appendChild(prev);

    valInp.addEventListener("input", function () {
      const s = getExamSetObj(state.admin.addQuestionSetId) || state.admin.manageQuestionsSet;
      updateAddQuestionNumSlotPreview(row, getNumericFormatSpec(s && s.category));
    });

    if (valsStr) {
      updateAddQuestionNumSlotPreview(row, activeSpec);
    }
    return row;
  }

  function populateAddQuestionNumBuilder(correctAnswer, answerLabels, spec) {
    const listEl = document.getElementById("addq-num-slots-list");
    if (!listEl) return;
    const activeSpec = spec || getNumericFormatSpec("RETAKE");
    listEl.innerHTML = "";
    const parsed = parseClientNumericAnswerKey(correctAnswer, { ...activeSpec, allowMulti: true }, false);
    const labels = Array.isArray(answerLabels) ? answerLabels : [];

    if (!parsed.slots.length) {
      listEl.appendChild(createAddQuestionNumSlotRow(labels[0] || "", "", activeSpec));
    } else {
      parsed.slots.forEach(function (alts, idx) {
        const readable = alts.map(formatHumanNumeric).join(" | ");
        listEl.appendChild(createAddQuestionNumSlotRow(labels[idx] || "", readable, activeSpec));
      });
    }
    refreshAddQuestionNumSlotHeaders();
  }

  function collectAddQuestionNumBuilder(spec) {
    const listEl = document.getElementById("addq-num-slots-list");
    if (!listEl) return { ok: false, error: "ไม่พบช่องคำตอบอัตนัย" };
    const rows = listEl.querySelectorAll(".addq-num-slot-row");
    if (!rows.length || rows.length > 6) {
      return { ok: false, error: "คำตอบอัตนัยต้องมีตั้งแต่ 1 ถึง 6 ช่องคำตอบ" };
    }
    const activeSpec = spec || getNumericFormatSpec("RETAKE");
    const slotCanonicals = [];
    const labels = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const lblInp = row.querySelector(".addq-slot-label-input");
      const valInp = row.querySelector(".addq-slot-vals-input");
      const rawVals = valInp ? String(valInp.value || "").trim() : "";
      if (!rawVals) {
        return {
          ok: false,
          error: "กรุณากรอกคำตอบในช่องคำตอบที่ " + (i + 1),
          focusEl: valInp,
        };
      }
      if (rawVals.indexOf(";") !== -1) {
        return {
          ok: false,
          error: "หากต้องการเพิ่มหลายช่องคำตอบ กรุณากดปุ่ม '+ เพิ่มช่องคำตอบย่อย' ด้านล่างแทนการใช้เครื่องหมาย ;",
          focusEl: valInp,
        };
      }
      const parsed = parseClientNumericAnswerKey(rawVals, { ...activeSpec, allowMulti: true }, true);
      if (!parsed.ok || !parsed.slots.length) {
        return {
          ok: false,
          error: "ช่องคำตอบที่ " + (i + 1) + ": " + (parsed.error || "รูปแบบตัวเลขไม่ถูกต้อง"),
          focusEl: valInp,
        };
      }
      slotCanonicals.push(parsed.slots[0].join("|"));
      labels.push(lblInp ? String(lblInp.value || "").trim() : "");
    }

    return {
      ok: true,
      canonical: slotCanonicals.join(";"),
      labels: labels,
    };
  }

  function populateAddQuestionTargetSets(currentSetId) {
    const sel = document.getElementById("addq-target-set");
    if (!sel) return;
    const allSets = getAllExamSetsList().filter(function (item) {
      return !item.sourceSheet || item.sourceSheet === "Questions_Bank";
    });
    const catLabels = {
      RETAKE: "ซ่อมสอบ",
      LESSON: "ทบทวนบทเรียน",
      MIDTERM: "กลางภาค",
      FINAL: "ปลายภาค",
      ALEVEL: "A-Level",
      SAMAN: "วิชาสามัญ",
      COMPETITION: "ข้อสอบแข่งขัน",
    };
    sel.innerHTML = "";
    allSets.forEach(function (item) {
      const opt = document.createElement("option");
      opt.value = item.setId;
      const catTxt = catLabels[item.category] || item.category || "";
      opt.textContent = "[" + catTxt + "] " + item.title + " (" + item.setId + ")";
      sel.appendChild(opt);
    });
    if (currentSetId) {
      const hasCurrent = allSets.some(function (item) {
        return item.setId === currentSetId;
      });
      if (!hasCurrent) {
        const fallbackOpt = document.createElement("option");
        fallbackOpt.value = currentSetId;
        fallbackOpt.textContent = currentSetId;
        sel.appendChild(fallbackOpt);
      }
      sel.value = currentSetId;
    }
    sel.dataset.manualOverride = "";
  }

  function updateAddQuestionTargetSetHint(isAutoMatched) {
    const sel = document.getElementById("addq-target-set");
    const hintEl = document.getElementById("addq-target-set-hint");
    if (!sel || !hintEl) return;
    const destId = String(sel.value || "").trim();
    const origId = String(state.admin.addQuestionSetId || "").trim();
    if (!destId || destId === origId) {
      hintEl.classList.add("hidden");
      hintEl.textContent = "";
      return;
    }
    const destObj = getExamSetObj(destId);
    hintEl.style.color = "var(--brand-blue)";
    hintEl.classList.remove("hidden");
    hintEl.textContent =
      (isAutoMatched
        ? "✓ ระบบเลือกย้ายโจทย์นี้ไปยังหัวข้อ \""
        : "✓ เมื่อกดบันทึก ระบบจะย้ายโจทย์นี้ไปยังหัวข้อ \"") +
      (destObj ? destObj.title : destId) +
      "\" (" +
      destId +
      ")";
  }

  function syncTargetSetFromChapterChange() {
    if (!state.admin.editingQuestionId) return;
    const groupEl = document.getElementById("addq-target-set-group");
    const sel = document.getElementById("addq-target-set");
    const chSel = document.getElementById("addq-chapter");
    if (!groupEl || groupEl.classList.contains("hidden") || !sel || !chSel) return;
    if (sel.dataset.manualOverride === "1") return;

    const newChNo = Number(chSel.value || 0);
    if (!newChNo) return;

    const origSetObj = getExamSetObj(state.admin.addQuestionSetId) || state.admin.manageQuestionsSet;
    if (!origSetObj) return;
    const origSetCh = resolveSetChapterNo(origSetObj, origSetObj.setId);
    if (origSetCh < 1 || origSetCh > 20) return;

    if (newChNo === origSetCh) {
      sel.value = origSetObj.setId;
      updateAddQuestionTargetSetHint(false);
      configureAddQuestionNumericFields(origSetObj);
      return;
    }

    const allSets = getAllExamSetsList().filter(function (item) {
      return !item.sourceSheet || item.sourceSheet === "Questions_Bank";
    });
    const match = allSets.find(function (item) {
      return item.category === origSetObj.category && resolveSetChapterNo(item, item.setId) === newChNo;
    });
    if (match) {
      sel.value = match.setId;
      updateAddQuestionTargetSetHint(true);
      configureAddQuestionNumericFields(match);
    }
  }

  function openAddQuestionModal(setId) {
    const s = getExamSetObj(setId) || state.admin.manageQuestionsSet;
    state.admin.addQuestionSetId = setId;
    state.admin.editingQuestionId = "";
    populateAddQuestionChapters();

    const targetGroup = document.getElementById("addq-target-set-group");
    const targetHint = document.getElementById("addq-target-set-hint");
    if (targetGroup) targetGroup.classList.add("hidden");
    if (targetHint) {
      targetHint.classList.add("hidden");
      targetHint.textContent = "";
    }

    document.getElementById("addq-modal-title").textContent = "เพิ่มข้อสอบใหม่ลงในชุด";
    document.getElementById("addq-set-title").textContent =
      "ชุดข้อสอบปลายทาง: " +
      (s ? s.title : setId) +
      " (" +
      setId +
      ")" +
      (s && s.sourceSheet ? " • ชีต: " + s.sourceSheet : "");
    document.getElementById("form-admin-add-question").reset();
    resetAllAddQuestionDropzones();
    const typeSel = document.getElementById("addq-type");
    typeSel.value = "MC";
    typeSel.disabled = false;

    const resolvedCh = resolveSetChapterNo(s, setId);
    const chSel = document.getElementById("addq-chapter");
    if (chSel) {
      const candidateVal = String(resolvedCh || 1);
      const hasOpt = Array.prototype.some.call(chSel.options, function (opt) {
        return opt.value === candidateVal;
      });
      chSel.value = hasOpt ? candidateVal : "1";
    }
    configureAddQuestionNumericFields(s);
    populateAddQuestionNumBuilder("", [], getNumericFormatSpec(s && s.category));
    updateAddQuestionTypeVisibility();
    document.getElementById("addq-preview").textContent = "พิมพ์โจทย์ด้านบนเพื่อดูตัวอย่างการแสดงผล...";
    updateAddQuestionYoutubePreview("");
    document.getElementById("btn-save-add-question").textContent = "บันทึกข้อสอบลงคลัง";
    document.getElementById("modal-admin-add-question").classList.remove("hidden");
  }

  function openEditQuestionModal(setId, qObj) {
    if (!qObj) return;
    const s = getExamSetObj(setId) || state.admin.manageQuestionsSet;
    state.admin.addQuestionSetId = setId;
    state.admin.editingQuestionId = qObj.questionId;
    populateAddQuestionChapters();

    document.getElementById("addq-modal-title").textContent =
      "แก้ไขโจทย์และเฉลย (" + qObj.questionId + ")";
    document.getElementById("addq-set-title").textContent =
      "ชุดข้อสอบ: " +
      (s ? s.title : setId) +
      " (" +
      setId +
      ")" +
      (s && s.sourceSheet ? " • ชีต: " + s.sourceSheet : "");

    document.getElementById("form-admin-add-question").reset();
    resetAllAddQuestionDropzones();

    const targetGroup = document.getElementById("addq-target-set-group");
    const targetHint = document.getElementById("addq-target-set-hint");
    if (targetGroup) {
      if (qObj.isCustomSheet) {
        targetGroup.classList.add("hidden");
      } else {
        populateAddQuestionTargetSets(setId);
        targetGroup.classList.remove("hidden");
      }
    }
    if (targetHint) {
      targetHint.classList.add("hidden");
      targetHint.textContent = "";
    }

    const typeSel = document.getElementById("addq-type");
    typeSel.value = qObj.questionType === "NUM" ? "NUM" : "MC";
    typeSel.disabled = Boolean(qObj.isCustomSheet);

    const chSel = document.getElementById("addq-chapter");
    if (chSel) {
      const chCandidate = String(
        Number(qObj.chapterNo || 0) > 0 ? qObj.chapterNo : resolveSetChapterNo(s, setId)
      );
      const hasOpt = Array.prototype.some.call(chSel.options, function (opt) {
        return opt.value === chCandidate;
      });
      chSel.value = hasOpt ? chCandidate : "1";
    }

    if (!qObj.isCustomSheet && s && targetHint) {
      const origSetCh = resolveSetChapterNo(s, setId);
      const currentCh = Number(chSel ? chSel.value : 0);
      if (origSetCh >= 1 && origSetCh <= 20 && currentCh >= 1 && currentCh <= 20 && currentCh !== origSetCh) {
        const allSets = getAllExamSetsList().filter(function (item) {
          return !item.sourceSheet || item.sourceSheet === "Questions_Bank";
        });
        const match = allSets.find(function (item) {
          return item.category === s.category && resolveSetChapterNo(item, item.setId) === currentCh;
        });
        if (match) {
          targetHint.style.color = "var(--status-warning, #b45309)";
          targetHint.textContent =
            "⚠️ โจทย์ข้อนี้ระบุเป็นบทที่ " +
            currentCh +
            " แต่ยังเก็บอยู่ใน \"" +
            s.title +
            "\" — หากต้องการย้าย ให้เลือก \"" +
            match.title +
            "\" ในช่องหัวข้อด้านบนแล้วกดบันทึก";
          targetHint.classList.remove("hidden");
        }
      }
    }

    configureAddQuestionNumericFields(s);
    updateAddQuestionTypeVisibility();

    document.getElementById("addq-order").value = qObj.questionOrder ? String(qObj.questionOrder) : "";
    document.getElementById("addq-points").value = Number(qObj.points || 0) > 0 ? String(qObj.points) : "";
    document.getElementById("addq-text").value = qObj.questionText || "";
    const previewEl = document.getElementById("addq-preview");
    if ((qObj.questionText || "").trim()) {
      setMathText(previewEl, qObj.questionText);
    } else {
      previewEl.textContent = "พิมพ์โจทย์ด้านบนเพื่อดูตัวอย่างการแสดงผล...";
    }

    document.getElementById("addq-image-url").value = qObj.questionImageUrl || "";
    const choices = Array.isArray(qObj.choices) ? qObj.choices : [];
    const choiceImgs = Array.isArray(qObj.choiceImages) ? qObj.choiceImages : [];
    for (let i = 0; i < 5; i++) {
      document.getElementById("addq-choice-" + (i + 1)).value = choices[i] || "";
      document.getElementById("addq-choice-img-" + (i + 1)).value = choiceImgs[i] || "";
    }

    const editNumSpec = getNumericFormatSpec(s && s.category);
    if (qObj.questionType === "NUM") {
      if (editNumSpec.allowMulti) {
        populateAddQuestionNumBuilder(qObj.correctAnswer || "", qObj.answerLabels || [], editNumSpec);
      } else {
        const rawAns = String(qObj.correctAnswer || "").trim();
        const numVal = rawAns !== "" && !isNaN(Number(rawAns)) ? String(Number(rawAns)) : rawAns;
        document.getElementById("addq-answer-num").value = numVal;
      }
    } else {
      if (editNumSpec.allowMulti) {
        populateAddQuestionNumBuilder("", [], editNumSpec);
      }
      const mcSel = document.getElementById("addq-answer-mc");
      const ansKey = String(qObj.correctAnswer || "1").trim();
      mcSel.value = ["1", "2", "3", "4", "5"].indexOf(ansKey) !== -1 ? ansKey : "1";
    }

    document.getElementById("addq-sol-drive-id").value = qObj.solutionDriveId || "";
    document.getElementById("addq-sol-note").value = qObj.solutionNote || "";
    const solVideoInp = document.getElementById("addq-sol-video-url");
    if (solVideoInp) {
      solVideoInp.value = qObj.solutionVideoUrl || "";
    }
    updateAddQuestionYoutubePreview(qObj.solutionVideoUrl || "");

    const modal = document.getElementById("modal-admin-add-question");
    if (modal) {
      modal.querySelectorAll("[data-img-dropzone]").forEach(function (dz) {
        syncDropzoneFromInput(dz);
      });
    }

    document.getElementById("btn-save-add-question").textContent = "บันทึกการแก้ไขโจทย์";
    modal.classList.remove("hidden");
  }

  async function handleAddQuestionSubmit(ev) {
    ev.preventDefault();
    if (Number(state.admin.uploadingImagesCount || 0) > 0) {
      showToast("กรุณารอให้อัปโหลดรูปภาพเสร็จสิ้นก่อนบันทึกข้อสอบ", "warn");
      return;
    }
    const btn = document.getElementById("btn-save-add-question");
    const isEdit = Boolean(state.admin.editingQuestionId);
    const editQid = state.admin.editingQuestionId;
    const qType = document.getElementById("addq-type").value;
    const choices = [
      document.getElementById("addq-choice-1").value.trim(),
      document.getElementById("addq-choice-2").value.trim(),
      document.getElementById("addq-choice-3").value.trim(),
      document.getElementById("addq-choice-4").value.trim(),
      document.getElementById("addq-choice-5").value.trim(),
    ];
    const choiceImages = [
      document.getElementById("addq-choice-img-1").value.trim(),
      document.getElementById("addq-choice-img-2").value.trim(),
      document.getElementById("addq-choice-img-3").value.trim(),
      document.getElementById("addq-choice-img-4").value.trim(),
      document.getElementById("addq-choice-img-5").value.trim(),
    ];
    const questionText = document.getElementById("addq-text").value.trim();
    const questionImageUrl = document.getElementById("addq-image-url").value.trim();

    if (!questionText && !questionImageUrl) {
      showToast("กรุณาระบุข้อความโจทย์ หรืออัปโหลด/ใส่ลิงก์รูปภาพประกอบโจทย์", "danger");
      document.getElementById("addq-text").focus();
      return;
    }
    if (qType === "MC") {
      let activeCount = 0;
      for (let ci = 0; ci < 5; ci++) {
        if (choices[ci] || choiceImages[ci]) activeCount++;
      }
      if (activeCount < 2) {
        showToast("ข้อสอบปรนัยต้องมีตัวเลือกอย่างน้อย 2 ตัวเลือก (ข้อความหรือรูปภาพ)", "danger");
        return;
      }
    }

    let correctAnswer =
      qType === "MC"
        ? document.getElementById("addq-answer-mc").value
        : document.getElementById("addq-answer-num").value.trim();
    let answerLabelsPayload = [];

    const targetSetGroup = document.getElementById("addq-target-set-group");
    const targetSetSel = document.getElementById("addq-target-set");
    const targetSetId =
      isEdit && targetSetGroup && !targetSetGroup.classList.contains("hidden") && targetSetSel && targetSetSel.value
        ? targetSetSel.value.trim()
        : state.admin.addQuestionSetId;

    const addSetObj = getExamSetObj(targetSetId) || getExamSetObj(state.admin.addQuestionSetId) || state.admin.manageQuestionsSet;
    if (qType === "NUM") {
      const numSpec = getNumericFormatSpec(addSetObj && addSetObj.category);
      if (numSpec.allowMulti) {
        const collected = collectAddQuestionNumBuilder(numSpec);
        if (!collected.ok) {
          showToast(collected.error || "กรุณาตรวจสอบรูปแบบคำตอบอัตนัย", "danger");
          if (collected.focusEl) collected.focusEl.focus();
          return;
        }
        correctAnswer = collected.canonical;
        answerLabelsPayload = collected.labels;
      } else {
        const cleanedAns = String(correctAnswer || "").replace(/,/g, "").trim();
        const numAns = Number(cleanedAns);
        if (!cleanedAns || isNaN(numAns) || numAns < 0 || numAns > numSpec.maxValue) {
          showToast("คำตอบเติมคำต้องเป็นตัวเลขตั้งแต่ 0 ถึง 9999.99", "danger");
          document.getElementById("addq-answer-num").focus();
          return;
        }
      }
    }

    const solVideoEl = document.getElementById("addq-sol-video-url");
    const rawSolVideoUrl = solVideoEl ? solVideoEl.value.trim() : "";
    const ytParsed = rawSolVideoUrl ? parseYoutubeVideoInfo(rawSolVideoUrl) : null;
    if (rawSolVideoUrl && !ytParsed) {
      showToast(
        "ลิงก์วิดีโอเฉลยต้องเป็นลิงก์ YouTube ที่ถูกต้อง เช่น https://www.youtube.com/watch?v=... หรือ https://youtu.be/...",
        "danger"
      );
      if (solVideoEl) solVideoEl.focus();
      return;
    }

    const questionPayload = {
      setId: state.admin.addQuestionSetId,
      targetSetId: isEdit ? targetSetId : state.admin.addQuestionSetId,
      questionId: editQid || "",
      questionType: qType,
      chapterNo: Number(document.getElementById("addq-chapter").value || 1),
      questionOrder: document.getElementById("addq-order").value.trim(),
      points: document.getElementById("addq-points").value.trim(),
      questionText: questionText,
      questionImageUrl: questionImageUrl,
      choices: choices,
      choiceImages: choiceImages,
      correctAnswer: correctAnswer,
      answerLabels: answerLabelsPayload,
      solutionDriveId: document.getElementById("addq-sol-drive-id").value.trim(),
      solutionNote: document.getElementById("addq-sol-note").value.trim(),
      solutionVideoUrl: ytParsed ? ytParsed.watchUrl : "",
    };

    btn.dataset.submitting = "1";
    btn.disabled = true;
    btn.textContent = isEdit ? "กำลังบันทึกการแก้ไข..." : "กำลังบันทึกโจทย์...";
    try {
      const res = isEdit
        ? await callApi("adminUpdateQuestion", {
            sessionToken: state.sessionToken,
            setId: state.admin.addQuestionSetId,
            targetSetId: targetSetId,
            questionId: editQid,
            question: questionPayload,
          })
        : await callApi("adminAddQuestion", {
            sessionToken: state.sessionToken,
            question: questionPayload,
          });

      state.admin.editingQuestionId = "";
      resetAllAddQuestionDropzones();
      updateAddQuestionYoutubePreview("");
      document.getElementById("modal-admin-add-question").classList.add("hidden");
      const requestedMove = Boolean(isEdit && targetSetId && targetSetId !== state.admin.addQuestionSetId);
      const movedDestObj = res.movedToSetId ? getExamSetObj(res.movedToSetId) : null;
      if (requestedMove && !res.movedToSetId) {
        const wantedDestObj = getExamSetObj(targetSetId);
        showToast(
          "บันทึกข้อมูลแล้ว แต่ระบบหลังบ้านยังไม่ย้ายหัวข้อไป \"" +
            (wantedDestObj ? wantedDestObj.title : targetSetId) +
            "\" กรุณาอัปเดตและ Deploy Apps Script เวอร์ชัน 3.10-moveq ก่อน",
          "warn"
        );
      } else {
        showToast(
          res.movedToSetId
            ? "บันทึกและย้ายข้อสอบ " +
              (res.questionId || editQid) +
              " ไปยังหัวข้อ \"" +
              (movedDestObj ? movedDestObj.title : res.movedToSetId) +
              "\" เรียบร้อยแล้ว"
            : isEdit
            ? "บันทึกการแก้ไขข้อสอบ " + (res.questionId || editQid) + " เรียบร้อยแล้ว"
            : "เพิ่มข้อสอบรหัส " + res.questionId + " (ลำดับข้อ " + res.questionOrder + ") เรียบร้อยแล้ว"
        );
      }

      if (Array.isArray(res.examSets) && state.admin.data) {
        state.admin.data.examSets = res.examSets;
        state.examSets = res.examSets;
        renderAdminSetsTab();
        renderPortalDashboard();
      }

      const qmModal = document.getElementById("modal-admin-set-questions");
      if (qmModal && !qmModal.classList.contains("hidden") && state.admin.manageQuestionsSetId === state.admin.addQuestionSetId) {
        if (Array.isArray(res.questions)) {
          state.admin.manageQuestionsList = res.questions;
          state.admin.manageQuestionsOriginalIds = res.questions.map(function (q) {
            return q.questionId;
          });
          state.admin.manageQuestionsDirtyOrder = false;
          renderAdminSetQuestionsList();
        } else {
          openAdminSetQuestionsModal(state.admin.manageQuestionsSetId);
        }
      }
      await openAdminDashboard(true);
    } catch (err) {
      showToast(err.message, "danger");
    } finally {
      delete btn.dataset.submitting;
      btn.disabled = false;
      btn.textContent = state.admin.editingQuestionId ? "บันทึกการแก้ไขโจทย์" : "บันทึกข้อสอบลงคลัง";
      updateAddQuestionUploadLock();
    }
  }

  function updateAdminReorderBanner() {
    const bar = document.getElementById("adm-qm-reorder-bar");
    const msgEl = document.getElementById("adm-qm-reorder-msg");
    if (!bar) return;
    const isDirty = Boolean(state.admin.manageQuestionsDirtyOrder);
    bar.classList.toggle("hidden", !isDirty);
    if (msgEl && isDirty) {
      msgEl.textContent = "มีการสลับลำดับข้อสอบในรายการ (กดปุ่ม 'บันทึกลำดับโจทย์ใหม่' เพื่อบันทึกถาวร)";
    }
  }

  function recomputeManageQuestionsDirtyFlag() {
    const orig = state.admin.manageQuestionsOriginalIds || [];
    const cur = (state.admin.manageQuestionsList || []).map(function (q) {
      return q.questionId;
    });
    let changed = orig.length !== cur.length;
    if (!changed) {
      for (let i = 0; i < cur.length; i++) {
        if (cur[i] !== orig[i]) {
          changed = true;
          break;
        }
      }
    }
    state.admin.manageQuestionsDirtyOrder = changed;
    updateAdminReorderBanner();
  }

  function moveAdminQuestion(fromIdx, toIdx) {
    const list = state.admin.manageQuestionsList || [];
    if (fromIdx < 0 || fromIdx >= list.length || toIdx < 0 || toIdx >= list.length || fromIdx === toIdx) {
      return;
    }
    const copy = list.slice();
    const moved = copy.splice(fromIdx, 1)[0];
    copy.splice(toIdx, 0, moved);
    state.admin.manageQuestionsList = copy;
    recomputeManageQuestionsDirtyFlag();
    renderAdminSetQuestionsList();
  }

  function resetAdminQuestionsOrder() {
    const orig = state.admin.manageQuestionsOriginalIds || [];
    const byId = {};
    (state.admin.manageQuestionsList || []).forEach(function (q) {
      byId[q.questionId] = q;
    });
    const restored = [];
    orig.forEach(function (qid) {
      if (byId[qid]) restored.push(byId[qid]);
    });
    (state.admin.manageQuestionsList || []).forEach(function (q) {
      if (orig.indexOf(q.questionId) === -1) restored.push(q);
    });
    state.admin.manageQuestionsList = restored;
    state.admin.manageQuestionsDirtyOrder = false;
    updateAdminReorderBanner();
    renderAdminSetQuestionsList();
  }

  async function saveAdminQuestionsOrder() {
    const setId = state.admin.manageQuestionsSetId;
    const list = state.admin.manageQuestionsList || [];
    if (!setId || list.length === 0) return;
    const saveBtn = document.getElementById("btn-adm-qm-save-order");
    const resetBtn = document.getElementById("btn-adm-qm-reset-order");
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = "กำลังบันทึกลำดับ...";
    }
    if (resetBtn) resetBtn.disabled = true;

    try {
      const orderedIds = list.map(function (q) {
        return q.questionId;
      });
      const res = await callApi("adminReorderQuestions", {
        sessionToken: state.sessionToken,
        setId: setId,
        orderedQuestionIds: orderedIds,
      });
      if (Array.isArray(res.questions)) {
        state.admin.manageQuestionsList = res.questions;
        state.admin.manageQuestionsOriginalIds = res.questions.map(function (q) {
          return q.questionId;
        });
      }
      state.admin.manageQuestionsDirtyOrder = false;
      if (Array.isArray(res.examSets) && state.admin.data) {
        state.admin.data.examSets = res.examSets;
        state.examSets = res.examSets;
        renderAdminSetsTab();
        renderPortalDashboard();
      }
      renderAdminSetQuestionsList();
      showToast("บันทึกลำดับข้อสอบใหม่เรียบร้อยแล้ว");
    } catch (err) {
      showToast("บันทึกลำดับไม่สำเร็จ: " + err.message, "danger");
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = "💾 บันทึกลำดับโจทย์ใหม่";
      }
      if (resetBtn) resetBtn.disabled = false;
    }
  }

  async function saveAdminQuickAnswer(qObj, newVal, btnEl) {
    if (!qObj || !state.admin.manageQuestionsSetId) return;
    const setId = state.admin.manageQuestionsSetId;
    const setObj = state.admin.manageQuestionsSet || getExamSetObj(setId);
    const cleaned = String(newVal || "").trim();
    let payloadCorrect = cleaned;

    if (qObj.questionType === "NUM") {
      const numSpec = getNumericFormatSpec(setObj && setObj.category);
      const parsed = parseClientNumericAnswerKey(cleaned, numSpec, true);
      if (!parsed.ok) {
        showToast(parsed.error || "รูปแบบเฉลยตัวเลขไม่ถูกต้อง", "danger", 5000);
        return;
      }
      payloadCorrect = parsed.canonical;
    }

    const origText = btnEl ? btnEl.textContent : "";
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = "กำลังบันทึก...";
    }
    try {
      const res = await callApi("adminUpdateQuestion", {
        sessionToken: state.sessionToken,
        setId: setId,
        questionId: qObj.questionId,
        quickAnswerOnly: true,
        correctAnswer: payloadCorrect,
      });
      if (Array.isArray(res.questions)) {
        const orderByQid = {};
        (state.admin.manageQuestionsList || []).forEach(function (it, idx) {
          orderByQid[it.questionId] = idx;
        });
        const merged = res.questions.slice();
        if (state.admin.manageQuestionsDirtyOrder) {
          merged.sort(function (a, b) {
            const ia = orderByQid[a.questionId] !== undefined ? orderByQid[a.questionId] : 999999;
            const ib = orderByQid[b.questionId] !== undefined ? orderByQid[b.questionId] : 999999;
            return ia - ib;
          });
        } else {
          state.admin.manageQuestionsOriginalIds = merged.map(function (q) {
            return q.questionId;
          });
        }
        state.admin.manageQuestionsList = merged;
      }
      if (Array.isArray(res.examSets) && state.admin.data) {
        state.admin.data.examSets = res.examSets;
        state.examSets = res.examSets;
        renderAdminSetsTab();
      }
      renderAdminSetQuestionsList();
      showToast("อัปเดตเฉลยข้อ " + qObj.questionId + " เรียบร้อยแล้ว");
    } catch (err) {
      showToast("บันทึกเฉลยไม่สำเร็จ: " + err.message, "danger");
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = origText;
      }
    }
  }

  async function previewAdminSolutionImage(driveId, btnEl, slotEl) {
    if (!driveId || !slotEl) return;
    if (slotEl.dataset.loaded === "1") {
      slotEl.classList.toggle("hidden");
      return;
    }
    const origText = btnEl ? btnEl.textContent : "";
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = "กำลังโหลดรูปเฉลย...";
    }
    try {
      const res = await callApi("adminGetSolutionImage", {
        sessionToken: state.sessionToken,
        driveId: driveId,
      });
      if (res.dataUri) {
        slotEl.innerHTML = "";
        const img = document.createElement("img");
        img.src = res.dataUri;
        img.alt = "ภาพเฉลยส่วนตัว";
        img.className = "adm-q-sol-preview-img";
        img.addEventListener("click", function () {
          openLightbox(res.dataUri);
        });
        slotEl.appendChild(img);
        slotEl.dataset.loaded = "1";
        slotEl.classList.remove("hidden");
      }
    } catch (err) {
      showToast("โหลดภาพเฉลยไม่สำเร็จ: " + err.message, "danger");
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = origText;
      }
    }
  }

  function confirmDeleteAdminQuestion(qObj) {
    if (!qObj || !state.admin.manageQuestionsSetId) return;
    const setId = state.admin.manageQuestionsSetId;
    openAdminConfirmModal(
      "ยืนยันการลบข้อสอบ",
      "ต้องการลบข้อสอบรหัส <strong>" +
        escapeHtml(qObj.questionId) +
        "</strong> ออกจากชุดนี้ใช่หรือไม่?<br><span style='font-size:13px; color:var(--status-danger);'>การลบจะลบแถวโจทย์ใน Google Sheets และจัดเรียงลำดับข้อที่เหลือใหม่</span>",
      "ยืนยันการลบข้อสอบ",
      "btn-danger",
      async function () {
        const res = await callApi("adminDeleteQuestion", {
          sessionToken: state.sessionToken,
          setId: setId,
          questionId: qObj.questionId,
        });
        if (Array.isArray(res.questions)) {
          state.admin.manageQuestionsList = res.questions;
          state.admin.manageQuestionsOriginalIds = res.questions.map(function (q) {
            return q.questionId;
          });
          state.admin.manageQuestionsDirtyOrder = false;
        }
        if (Array.isArray(res.examSets) && state.admin.data) {
          state.admin.data.examSets = res.examSets;
          state.examSets = res.examSets;
          renderAdminSetsTab();
          renderPortalDashboard();
        }
        renderAdminSetQuestionsList();
        showToast("ลบข้อสอบ " + qObj.questionId + " เรียบร้อยแล้ว");
      }
    );
  }

  async function openAdminSetQuestionsModal(setId) {
    const s = getExamSetObj(setId);
    state.admin.manageQuestionsSetId = setId;
    state.admin.manageQuestionsSet = s;
    state.admin.manageQuestionsList = [];
    state.admin.manageQuestionsOriginalIds = [];
    state.admin.manageQuestionsDirtyOrder = false;
    state.admin.manageQuestionsLoading = true;

    document.getElementById("adm-qm-title").textContent =
      "จัดการโจทย์ในหัวข้อ: " + (s ? s.title : setId);
    document.getElementById("adm-qm-subtitle").textContent =
      setId +
      (s && s.sourceSheet ? " • ชีต: " + s.sourceSheet : " • คลังหลัก Questions_Bank");
    updateAdminReorderBanner();
    document.getElementById("adm-qm-list").innerHTML =
      '<div style="padding:36px; text-align:center; color:var(--ink-muted);">⏳ กำลังโหลดรายการโจทย์และเฉลย...</div>';
    document.getElementById("modal-admin-set-questions").classList.remove("hidden");

    try {
      const res = await callApi("adminGetSetQuestions", {
        sessionToken: state.sessionToken,
        setId: setId,
      });
      state.admin.manageQuestionsSet = res.set || s;
      state.admin.manageQuestionsList = Array.isArray(res.questions) ? res.questions : [];
      state.admin.manageQuestionsOriginalIds = state.admin.manageQuestionsList.map(function (q) {
        return q.questionId;
      });
      state.admin.manageQuestionsDirtyOrder = false;
      renderAdminSetQuestionsList();
    } catch (err) {
      const msg = String((err && err.message) || err || "");
      const friendly =
        msg.indexOf("ไม่พบคำสั่ง API") !== -1
          ? "หลังบ้าน Apps Script ยังเป็นเวอร์ชันเดิม กรุณาอัปเดตเป็นเวอร์ชัน 3.10-moveq และ Deploy New version ก่อนใช้งาน"
          : msg;
      document.getElementById("adm-qm-list").innerHTML =
        '<div style="padding:24px; text-align:center; color:var(--status-danger); font-weight:600;">โหลดโจทย์ไม่สำเร็จ: ' +
        escapeHtml(friendly) +
        "</div>";
      showToast("โหลดรายการโจทย์ไม่สำเร็จ: " + friendly, "danger", 6000);
    } finally {
      state.admin.manageQuestionsLoading = false;
    }
  }

  function renderAdminSetQuestionsList() {
    const listEl = document.getElementById("adm-qm-list");
    if (!listEl) return;
    const setId = state.admin.manageQuestionsSetId;
    const setObj = state.admin.manageQuestionsSet || getExamSetObj(setId);
    const list = state.admin.manageQuestionsList || [];

    updateAdminReorderBanner();

    if (list.length === 0) {
      listEl.innerHTML =
        '<div style="padding:36px; text-align:center; color:var(--ink-muted); border:1px dashed var(--border-strong); border-radius:12px;">' +
        'ยังไม่มีโจทย์ในชุดนี้ — กดปุ่ม <strong>+ เพิ่มโจทย์ใหม่</strong> ด้านบนเพื่อเพิ่มข้อแรกได้เลย</div>';
      return;
    }

    listEl.innerHTML = "";
    let dragSrcIdx = -1;

    list.forEach(function (q, idx) {
      const card = document.createElement("article");
      card.className = "adm-q-card";
      card.draggable = true;
      card.setAttribute("data-q-idx", String(idx));

      // Head row
      const head = document.createElement("div");
      head.className = "adm-q-card-head";

      const headLeft = document.createElement("div");
      headLeft.className = "adm-q-head-left";
      headLeft.innerHTML =
        '<span class="adm-q-drag-handle" title="ลากเพื่อสลับลำดับ">⋮⋮</span>' +
        '<span class="adm-q-order-badge">ลำดับ #' +
        (idx + 1) +
        "</span>" +
        '<span style="font-family:var(--font-mono); font-size:12px; color:var(--ink-muted);">' +
        escapeHtml(q.questionId) +
        "</span>" +
        '<span class="set-cat-badge ' +
        (q.questionType === "NUM" ? "cat-final" : "cat-lesson") +
        '">' +
        (q.questionType === "NUM" ? "อัตนัยเติมคำ" : "ปรนัย MC") +
        "</span>" +
        (Number(q.chapterNo || 0) > 0
          ? '<span style="font-size:12px; color:var(--ink-secondary);">บทที่ ' + q.chapterNo + "</span>"
          : "") +
        '<span style="font-size:12px; color:var(--ink-muted);">(' +
        (q.effectivePoints || 0) +
        " คะแนน)</span>";

      const moveGroup = document.createElement("div");
      moveGroup.className = "adm-q-move-group";

      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "btn btn-secondary btn-xs adm-q-move-btn";
      upBtn.title = "เลื่อนขึ้น";
      upBtn.textContent = "▲";
      upBtn.disabled = idx === 0;
      upBtn.addEventListener("click", function () {
        moveAdminQuestion(idx, idx - 1);
      });

      const downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "btn btn-secondary btn-xs adm-q-move-btn";
      downBtn.title = "เลื่อนลง";
      downBtn.textContent = "▼";
      downBtn.disabled = idx === list.length - 1;
      downBtn.addEventListener("click", function () {
        moveAdminQuestion(idx, idx + 1);
      });

      moveGroup.appendChild(upBtn);
      moveGroup.appendChild(downBtn);
      head.appendChild(headLeft);
      head.appendChild(moveGroup);
      card.appendChild(head);

      // Stem
      const stem = document.createElement("div");
      stem.className = "adm-q-stem";
      if ((q.questionText || "").trim()) {
        setMathText(stem, q.questionText);
      } else {
        stem.innerHTML = '<span style="color:var(--ink-muted); font-style:italic;">(โจทย์แสดงด้วยรูปภาพประกอบด้านล่าง)</span>';
      }
      card.appendChild(stem);

      const normQImg = normalizeClientImageUrl(q.questionImageUrl);
      if (normQImg) {
        const img = document.createElement("img");
        img.src = normQImg;
        img.alt = "ภาพโจทย์ " + q.questionId;
        img.className = "adm-q-img-thumb";
        img.loading = "lazy";
        img.addEventListener("click", function () {
          openLightbox(normQImg);
        });
        card.appendChild(img);
      }

      // Choices or Numeric Answer Display
      if (q.questionType === "NUM") {
        const numSpec = getNumericFormatSpec(setObj && setObj.category);
        const parsedNum = parseClientNumericAnswerKey(q.correctAnswer, { ...numSpec, allowMulti: true }, false);
        const labels = Array.isArray(q.answerLabels) ? q.answerLabels : [];
        if (!parsedNum.slots.length) {
          const numBadge = document.createElement("div");
          numBadge.className = "adm-q-num-badge";
          numBadge.textContent = "✓ เฉลยตัวเลข: ยังไม่ระบุ";
          card.appendChild(numBadge);
        } else if (parsedNum.slots.length === 1) {
          const numBadge = document.createElement("div");
          numBadge.className = "adm-q-num-badge";
          const alts = parsedNum.slots[0];
          const lbl = String(labels[0] || "").trim();
          const prefixSpan = document.createElement("span");
          prefixSpan.textContent = "✓ เฉลยตัวเลข";
          numBadge.appendChild(prefixSpan);
          if (lbl) {
            const lblWrap = document.createElement("span");
            lblWrap.style.fontWeight = "600";
            lblWrap.appendChild(document.createTextNode(" ["));
            const lblMath = document.createElement("span");
            setMathText(lblMath, lbl);
            lblWrap.appendChild(lblMath);
            lblWrap.appendChild(document.createTextNode("]"));
            numBadge.appendChild(lblWrap);
          }
          const valSpan = document.createElement("span");
          valSpan.textContent =
            ": " +
            formatDisplayAlternatives(alts) +
            (alts.length === 1 ? " (" + alts[0] + ")" : "");
          numBadge.appendChild(valSpan);
          card.appendChild(numBadge);
        } else {
          const multiList = document.createElement("div");
          multiList.className = "adm-q-num-multi-list";
          parsedNum.slots.forEach(function (alts, si) {
            const chip = document.createElement("div");
            chip.className = "adm-q-num-slot-chip";
            const chTitle = document.createElement("strong");
            chTitle.textContent = "ช่องที่ " + (si + 1);
            chip.appendChild(chTitle);
            const lbl = String(labels[si] || "").trim();
            if (lbl) {
              chip.appendChild(document.createTextNode(" ("));
              const lblMath = document.createElement("span");
              setMathText(lblMath, lbl);
              chip.appendChild(lblMath);
              chip.appendChild(document.createTextNode(")"));
            }
            const eqVal = document.createElement("span");
            eqVal.style.fontFamily = "var(--font-mono)";
            eqVal.style.color = "var(--status-success)";
            eqVal.style.fontWeight = "700";
            eqVal.textContent = ": " + formatDisplayAlternatives(alts);
            chip.appendChild(eqVal);
            multiList.appendChild(chip);
          });
          card.appendChild(multiList);
        }
      } else {
        const grid = document.createElement("div");
        grid.className = "adm-q-choices-grid";
        const chs = Array.isArray(q.choices) ? q.choices : [];
        const chImgs = Array.isArray(q.choiceImages) ? q.choiceImages : [];
        const count = Math.max(chs.length, chImgs.length);
        for (let ci = 0; ci < count; ci++) {
          const isAns = String(ci + 1) === String(q.correctAnswer || "").trim();
          const row = document.createElement("div");
          row.className = "adm-q-choice-row" + (isAns ? " is-correct" : "");

          const numSpan = document.createElement("span");
          numSpan.className = "adm-q-choice-num";
          numSpan.textContent = "(" + (ci + 1) + ")";

          const bodySpan = document.createElement("div");
          bodySpan.style.flex = "1";
          bodySpan.style.minWidth = "0";
          if ((chs[ci] || "").trim()) {
            const txtDiv = document.createElement("div");
            setMathText(txtDiv, chs[ci]);
            bodySpan.appendChild(txtDiv);
          }
          const normCImg = normalizeClientImageUrl(chImgs[ci]);
          if (normCImg) {
            const cImg = document.createElement("img");
            cImg.src = normCImg;
            cImg.alt = "ภาพตัวเลือก " + (ci + 1);
            cImg.className = "adm-q-choice-img";
            cImg.loading = "lazy";
            cImg.addEventListener("click", function () {
              openLightbox(normCImg);
            });
            bodySpan.appendChild(cImg);
          }
          if (!(chs[ci] || "").trim() && !normCImg) {
            bodySpan.innerHTML = '<span style="color:var(--ink-muted);">— ว่าง —</span>';
          }

          row.appendChild(numSpan);
          row.appendChild(bodySpan);
          if (isAns) {
            const okTag = document.createElement("span");
            okTag.style.cssText =
              "font-size:11.5px; font-weight:700; color:var(--status-success); white-space:nowrap;";
            okTag.textContent = "✓ เฉลย";
            row.appendChild(okTag);
          }
          grid.appendChild(row);
        }
        card.appendChild(grid);
      }

      // Solution info
      if (q.solutionNote || q.solutionDriveId || q.solutionVideoUrl) {
        const solRow = document.createElement("div");
        solRow.className = "adm-q-sol-row";
        if (q.solutionNote) {
          const noteWrap = document.createElement("div");
          const lbl = document.createElement("strong");
          lbl.textContent = "คำอธิบายเฉลย: ";
          const span = document.createElement("span");
          setMathText(span, q.solutionNote);
          noteWrap.appendChild(lbl);
          noteWrap.appendChild(span);
          solRow.appendChild(noteWrap);
        }
        if (q.solutionDriveId) {
          const idLine = document.createElement("div");
          idLine.style.cssText = "display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:4px;";
          const idSpan = document.createElement("span");
          idSpan.innerHTML =
            '📎 Drive ID ภาพเฉลย: <code style="font-size:11.5px;">' +
            escapeHtml(q.solutionDriveId) +
            "</code>";
          const viewSolBtn = document.createElement("button");
          viewSolBtn.type = "button";
          viewSolBtn.className = "btn btn-secondary btn-xs";
          viewSolBtn.textContent = "👁️ ดูภาพเฉลย";
          const previewSlot = document.createElement("div");
          previewSlot.className = "hidden";
          viewSolBtn.addEventListener("click", function () {
            previewAdminSolutionImage(q.solutionDriveId, viewSolBtn, previewSlot);
          });
          idLine.appendChild(idSpan);
          idLine.appendChild(viewSolBtn);
          solRow.appendChild(idLine);
          solRow.appendChild(previewSlot);
        }
        if (q.solutionVideoUrl) {
          const ytInfo = parseYoutubeVideoInfo(q.solutionVideoUrl);
          const ytLine = document.createElement("div");
          ytLine.style.cssText = "display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:6px;";
          const ytBadge = document.createElement("span");
          ytBadge.style.cssText = "font-size:12.5px; font-weight:600; color:var(--brand-navy);";
          ytBadge.textContent =
            "🎬 คลิปเฉลย YouTube" +
            (ytInfo && ytInfo.startSeconds > 0
              ? " (เริ่ม " + formatYoutubeStartLabel(ytInfo.startSeconds) + ")"
              : "");
          ytLine.appendChild(ytBadge);

          if (ytInfo) {
            const toggleYtBtn = document.createElement("button");
            toggleYtBtn.type = "button";
            toggleYtBtn.className = "btn btn-secondary btn-xs";
            toggleYtBtn.textContent = "▶️ พรีวิวคลิปเฉลย";

            const openYtLink = document.createElement("a");
            openYtLink.href = ytInfo.watchUrl;
            openYtLink.target = "_blank";
            openYtLink.rel = "noopener noreferrer";
            openYtLink.className = "btn btn-secondary btn-xs";
            openYtLink.textContent = "↗ เปิดบน YouTube";

            const ytSlot = document.createElement("div");
            ytSlot.className = "adm-q-yt-inline-wrap hidden";

            toggleYtBtn.addEventListener("click", function () {
              const isHidden = ytSlot.classList.contains("hidden");
              if (isHidden) {
                if (!ytSlot.firstChild) {
                  const playerEl = buildYoutubeSolutionPlayerEl(q.solutionVideoUrl, { compactTitle: true });
                  if (playerEl) ytSlot.appendChild(playerEl);
                }
                ytSlot.classList.remove("hidden");
                toggleYtBtn.textContent = "ซ่อนพรีวิวคลิป";
              } else {
                ytSlot.classList.add("hidden");
                toggleYtBtn.textContent = "▶️ พรีวิวคลิปเฉลย";
              }
            });

            ytLine.appendChild(toggleYtBtn);
            ytLine.appendChild(openYtLink);
            solRow.appendChild(ytLine);
            solRow.appendChild(ytSlot);
          } else {
            const badSpan = document.createElement("span");
            badSpan.style.cssText = "font-size:12px; color:var(--status-danger);";
            badSpan.textContent = "(ลิงก์ไม่ถูกต้อง)";
            ytLine.appendChild(badSpan);
            solRow.appendChild(ytLine);
          }
        }
        card.appendChild(solRow);
      }

      // Quick edit answer & actions bar
      const quickBar = document.createElement("div");
      quickBar.className = "adm-q-quick-bar";

      const quickEditGroup = document.createElement("div");
      quickEditGroup.className = "adm-q-quick-edit-group";

      const qLbl = document.createElement("span");
      qLbl.style.cssText = "font-size:12.5px; font-weight:700; color:var(--brand-navy);";
      qLbl.textContent = "แก้เฉลยด่วน:";
      quickEditGroup.appendChild(qLbl);

      let getQuickVal = null;
      if (q.questionType === "NUM") {
        const numSpec = getNumericFormatSpec(setObj && setObj.category);
        const qInp = document.createElement("input");
        if (numSpec.allowMulti) {
          qInp.type = "text";
          qInp.className = "form-input";
          qInp.style.cssText = "width: 240px; max-width: 100%; min-height: 34px; padding: 4px 10px; font-size: 13px; font-family: var(--font-mono);";
          qInp.value = formatReadableNumericKey(q.correctAnswer, numSpec);
          qInp.placeholder = "เช่น 9.8 | 10 หรือ 2 ช่อง: 10; 2.5";
        } else {
          qInp.type = "number";
          qInp.step = numSpec.step;
          qInp.min = "0";
          qInp.max = String(numSpec.maxValue);
          qInp.className = "form-input";
          qInp.style.cssText = "width: 170px; min-height: 34px; padding: 4px 10px; font-size: 13.5px; font-family: var(--font-mono);";
          qInp.value =
            q.correctAnswer && !isNaN(Number(q.correctAnswer))
              ? String(Number(q.correctAnswer))
              : "";
          qInp.placeholder = "0 - 9999.99";
        }
        quickEditGroup.appendChild(qInp);
        getQuickVal = function () {
          return qInp.value.trim();
        };
      } else {
        const qSel = document.createElement("select");
        qSel.className = "form-select";
        qSel.style.cssText = "width: auto; min-height: 34px; padding: 4px 10px; font-size: 13px;";
        const optCount = Math.max(2, (q.choices || []).length, (q.choiceImages || []).length, Number(q.correctAnswer || 0));
        for (let k = 1; k <= Math.min(5, optCount); k++) {
          const opt = document.createElement("option");
          opt.value = String(k);
          opt.textContent = "ตัวเลือกที่ " + k;
          if (String(k) === String(q.correctAnswer || "").trim()) {
            opt.selected = true;
          }
          qSel.appendChild(opt);
        }
        quickEditGroup.appendChild(qSel);
        getQuickVal = function () {
          return qSel.value;
        };
      }

      const saveAnsBtn = document.createElement("button");
      saveAnsBtn.type = "button";
      saveAnsBtn.className = "btn btn-primary btn-xs";
      saveAnsBtn.textContent = "บันทึกเฉลย";
      saveAnsBtn.addEventListener("click", function () {
        saveAdminQuickAnswer(q, getQuickVal(), saveAnsBtn);
      });
      quickEditGroup.appendChild(saveAnsBtn);

      const quickActions = document.createElement("div");
      quickActions.className = "adm-q-quick-actions";

      const fullEditBtn = document.createElement("button");
      fullEditBtn.type = "button";
      fullEditBtn.className = "btn btn-secondary btn-xs";
      fullEditBtn.textContent = "✏️ แก้ไขโจทย์/เฉลย";
      fullEditBtn.addEventListener("click", function () {
        openEditQuestionModal(setId, q);
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-xs";
      delBtn.textContent = "🗑️ ลบ";
      delBtn.addEventListener("click", function () {
        confirmDeleteAdminQuestion(q);
      });

      quickActions.appendChild(fullEditBtn);
      quickActions.appendChild(delBtn);

      quickBar.appendChild(quickEditGroup);
      quickBar.appendChild(quickActions);
      card.appendChild(quickBar);

      // Drag and drop reordering handlers
      card.addEventListener("dragstart", function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest("input, select, button, textarea, a")) {
          ev.preventDefault();
          return;
        }
        dragSrcIdx = idx;
        card.classList.add("is-dragging");
        if (ev.dataTransfer) {
          ev.dataTransfer.effectAllowed = "move";
          ev.dataTransfer.setData("text/plain", String(idx));
        }
      });
      card.addEventListener("dragover", function (ev) {
        ev.preventDefault();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
        if (dragSrcIdx !== -1 && dragSrcIdx !== idx) {
          card.classList.add("is-drop-target");
        }
      });
      card.addEventListener("dragleave", function (ev) {
        if (!card.contains(ev.relatedTarget)) {
          card.classList.remove("is-drop-target");
        }
      });
      card.addEventListener("drop", function (ev) {
        ev.preventDefault();
        card.classList.remove("is-drop-target");
        const fromIdx =
          dragSrcIdx !== -1
            ? dragSrcIdx
            : Number((ev.dataTransfer && ev.dataTransfer.getData("text/plain")) || -1);
        dragSrcIdx = -1;
        if (!isNaN(fromIdx) && fromIdx >= 0 && fromIdx !== idx) {
          moveAdminQuestion(fromIdx, idx);
        }
      });
      card.addEventListener("dragend", function () {
        dragSrcIdx = -1;
        listEl.querySelectorAll(".adm-q-card").forEach(function (c) {
          c.classList.remove("is-dragging", "is-drop-target");
        });
      });

      listEl.appendChild(card);
    });
  }

  function renderAdminSettingsTab() {
    const data = state.admin.data;
    if (!data || !data.systemStatus) return;
    const ss = data.systemStatus;
    const msgEl = document.getElementById("setting-closed-message");
    const emailsEl = document.getElementById("setting-admin-emails");
    const pinStatusEl = document.getElementById("setting-pin-status");
    const secTip = document.getElementById("admin-security-tip");
    const clearPinBtn = document.getElementById("btn-clear-admin-pin");

    if (msgEl) msgEl.value = ss.closedMessage || "";
    if (emailsEl) emailsEl.value = (ss.adminEmails || []).join(", ");
    if (pinStatusEl) {
      pinStatusEl.textContent = ss.hasAdminPasscode ? "🔒 ตั้งรหัส PIN ไว้แล้ว" : "⚠️ ยังไม่ได้ตั้งรหัส PIN";
      pinStatusEl.style.color = ss.hasAdminPasscode ? "var(--status-success)" : "var(--status-warn)";
    }
    if (clearPinBtn) clearPinBtn.classList.toggle("hidden", !ss.hasAdminPasscode);
    if (secTip) secTip.classList.toggle("hidden", state.authMethod === "google" || ss.hasAdminPasscode);
  }

  function handleAdminToggleSystem() {
    if (state.admin.needsBackendUpgrade) {
      showToast("กรุณาอัปเดตโค้ด Google Apps Script เป็นเวอร์ชัน 3.10-moveq ก่อน", "warn");
      return;
    }
    const isCurrentlyOpen = !state.systemStatus || state.systemStatus.isOpen !== false;
    const nextOpen = !isCurrentlyOpen;
    const msg = nextOpen
      ? "ต้องการ <strong>เปิดระบบสอบ</strong> ให้นักเรียนทุกคนกลับมาทำข้อสอบตามปกติใช่หรือไม่?"
      : "ต้องการ <strong>ปิดระบบสอบชั่วคราว</strong> สำหรับนักเรียนทั่วไปใช่หรือไม่?<br><span style='font-size:13px; color:var(--ink-muted);'>(บัญชี Admin ของคุณยังสามารถกดเข้าไปทำข้อสอบเพื่อทดสอบระบบได้ตามปกติ)</span>";

    openAdminConfirmModal(
      nextOpen ? "เปิดระบบสอบให้นักเรียน" : "ปิดระบบสอบชั่วคราว",
      msg,
      nextOpen ? "เปิดระบบทันที" : "ปิดระบบชั่วคราว",
      nextOpen ? "btn-primary" : "btn-danger",
      async function () {
        const res = await callApi("adminUpdateSettings", {
          sessionToken: state.sessionToken,
          systemOpen: nextOpen,
        });
        if (res.systemStatus) {
          state.systemStatus = {
            isOpen: res.systemStatus.isOpen !== false,
            closedMessage: res.systemStatus.closedMessage || "",
          };
          if (state.admin.data) {
            state.admin.data.systemStatus = res.systemStatus;
          }
        }
        renderAdminHeroAndSystemStatus();
        renderPortalDashboard();
        showToast(nextOpen ? "เปิดระบบสอบให้นักเรียนเรียบร้อยแล้ว" : "ปิดระบบสอบชั่วคราวเรียบร้อยแล้ว");
      }
    );
  }

  function confirmDeleteAttempts(attemptIds, descHtml) {
    openAdminConfirmModal(
      "ยืนยันการลบข้อมูลการตอบกลับ (" + attemptIds.length + " รายการ)",
      descHtml,
      "ลบข้อมูลถาวร",
      "btn-danger",
      async function () {
        const res = await callApi("adminDeleteAttempts", {
          sessionToken: state.sessionToken,
          attemptIds: attemptIds,
        });
        attemptIds.forEach(function (id) {
          delete state.admin.selectedAttemptIds[id];
          localStorage.removeItem(STORAGE_KEYS.EXAM_PREFIX + id);
        });
        showToast(
          "ลบข้อมูลการสอบสำเร็จ " +
            res.deletedAttemptsCount +
            " รอบ (และบันทึกรายข้อ " +
            res.deletedLogsCount +
            " ข้อ)"
        );
        await openAdminDashboard(true);
        if (Array.isArray(res.affectedEmails) && res.affectedEmails.indexOf(String(state.email).toLowerCase()) !== -1) {
          callApi("getPortalData", { sessionToken: state.sessionToken })
            .then(applyPortalPayload)
            .catch(function () {});
        }
      }
    );
  }

  function confirmDeleteStudent(gmail, fullName) {
    const desc =
      "คุณต้องการลบบัญชีนักเรียน <strong>" +
      escapeHtml(fullName) +
      "</strong> (<code>" +
      escapeHtml(gmail) +
      "</code>) ออกจาก <code>Students_Profile</code> พร้อมประวัติการสอบและคำตอบรายข้อทั้งหมดของบัญชีนี้ใช่หรือไม่?<br><br><strong style='color:var(--status-danger);'>คำเตือน:</strong> ข้อมูลจะถูกลบถาวรจาก Google Sheets ทั้ง 3 แท็บ";
    openAdminConfirmModal("ยืนยันการลบบัญชีและประวัติทั้งหมด", desc, "ลบบัญชีถาวร", "btn-danger", async function () {
      const res = await callApi("adminDeleteStudent", {
        sessionToken: state.sessionToken,
        targetEmail: gmail,
      });
      showToast(
        "ลบบัญชี " +
          res.deletedEmail +
          " แล้ว (ลบ " +
          res.deletedAttemptsCount +
          " รอบสอบ, " +
          res.deletedLogsCount +
          " บันทึกรายข้อ)"
      );
      await openAdminDashboard(true);
      if (String(gmail).toLowerCase() === String(state.email).toLowerCase()) {
        callApi("getPortalData", { sessionToken: state.sessionToken })
          .then(applyPortalPayload)
          .catch(function () {});
      }
    });
  }

  async function handleSaveAdminSettingsSubmit(ev) {
    ev.preventDefault();
    const btn = document.getElementById("btn-save-admin-settings");
    const closedMsg = document.getElementById("setting-closed-message").value.trim();
    const adminEmails = document.getElementById("setting-admin-emails").value.trim();
    const pinVal = document.getElementById("setting-admin-pin").value.trim();

    const payload = {
      sessionToken: state.sessionToken,
      closedMessage: closedMsg,
      adminEmails: adminEmails,
    };
    if (pinVal) payload.adminPasscode = pinVal;

    btn.disabled = true;
    btn.textContent = "กำลังบันทึก...";
    try {
      const res = await callApi("adminUpdateSettings", payload);
      if (res.systemStatus) {
        state.systemStatus = {
          isOpen: res.systemStatus.isOpen !== false,
          closedMessage: res.systemStatus.closedMessage || "",
        };
        if (state.admin.data) {
          state.admin.data.systemStatus = res.systemStatus;
        }
      }
      document.getElementById("setting-admin-pin").value = "";
      renderAdminHeroAndSystemStatus();
      renderAdminSettingsTab();
      renderPortalDashboard();
      showToast("บันทึกการตั้งค่าระบบเรียบร้อยแล้ว");
    } catch (err) {
      showToast(err.message, "danger");
    } finally {
      btn.disabled = false;
      btn.textContent = "บันทึกการตั้งค่าระบบ";
    }
  }

  async function loadAttemptReviewFromAdmin(attemptId) {
    state.review.returnView = "view-admin";
    await loadPastAttemptReview(attemptId);
  }

  function exportAdminCsv() {
    const analytics = getFilteredAdminAnalytics();
    if (!analytics || analytics.attempts.length === 0) {
      showToast("ไม่มีข้อมูลสำหรับการส่งออกตามตัวกรองที่เลือก", "warn");
      return;
    }
    const headers = [
      "Attempt_ID",
      "เริ่มสอบเมื่อ",
      "ส่งเมื่อ",
      "ชื่อ-สกุล",
      "Gmail",
      "รหัสนักเรียน",
      "ระดับชั้น",
      "ห้อง",
      "หมวดหมู่",
      "ชื่อชุดข้อสอบ",
      "รหัสชุด",
      "สถานะ",
      "เวลาที่ใช้",
      "คะแนนปรนัย",
      "คะแนนเติมคำ",
      "คะแนนรวม",
      "คะแนนเต็ม",
      "คิดเป็น (%)",
      "บทที่ควรทบทวน",
    ];
    function csvCell(v) {
      const s = String(v === undefined || v === null ? "" : v);
      return '"' + s.replace(/"/g, '""') + '"';
    }
    const lines = [headers.map(csvCell).join(",")];
    analytics.attempts.forEach(function (a) {
      const sid = a.setId || a.examMode || "";
      const cMeta = getCategoryMeta(a.category);
      const maxSc = Number(a.maxScore || 100);
      const pct = getAttemptPercent(a);
      lines.push(
        [
          a.attemptId,
          a.startedAt,
          a.submittedAt,
          a.studentFullName,
          a.gmail,
          a.studentId || "",
          a.gradeLevel || "",
          a.room || "",
          cMeta.shortLabel,
          getExamSetLabel(sid, a.setTitle),
          sid,
          a.status,
          a.durationDisplay,
          a.mcScore,
          a.numScore,
          a.totalScore,
          maxSc,
          pct.toFixed(1),
          a.weakChapters,
        ]
          .map(csvCell)
          .join(",")
      );
    });

    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const aEl = document.createElement("a");
    const todayStr = new Date().toISOString().slice(0, 10);
    aEl.href = url;
    aEl.download = "physics_exam_report_" + todayStr + ".csv";
    document.body.appendChild(aEl);
    aEl.click();
    document.body.removeChild(aEl);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    showToast("ส่งออกรายงาน CSV (" + analytics.attempts.length + " รายการ) เรียบร้อย");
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
      refreshPublicSystemPing();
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

    // Header Admin Navigation
    document.getElementById("btn-nav-admin").addEventListener("click", function () {
      openAdminDashboard(false);
    });
    document.getElementById("btn-nav-student").addEventListener("click", function () {
      state.portalPillar = null;
      state.portalTopicSearch = "";
      state.portalGroupFilter = "ALL";
      renderPortalDashboard();
      showView("view-portal");
    });
    document.getElementById("btn-portal-go-admin").addEventListener("click", function () {
      openAdminDashboard(false);
    });

    // Profile & Logout
    document.getElementById("form-student-profile").addEventListener("submit", handleSaveProfileSubmit);
    document.getElementById("btn-edit-profile").addEventListener("click", function () {
      openProfileView(false, state.currentView === "view-admin" ? "view-admin" : "view-portal");
    });
    document.getElementById("btn-cancel-profile-view").addEventListener("click", function () {
      showView(state.profileReturnView || "view-portal");
    });
    document.getElementById("btn-logout").addEventListener("click", handleLogout);

    // 3-Pillar Portal Hub Navigation & Drill-Down Filters
    document.querySelectorAll("[data-open-pillar]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openPortalPillar(btn.getAttribute("data-open-pillar"));
      });
    });

    document.getElementById("btn-portal-back-home").addEventListener("click", closePortalPillar);

    document.querySelectorAll("[data-quick-pillar]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openPortalPillar(btn.getAttribute("data-quick-pillar"));
      });
    });

    document.getElementById("portal-sub-tabs").addEventListener("click", function (ev) {
      const actionBtn = ev.target.closest("[data-sub-action]");
      if (actionBtn) {
        if (actionBtn.getAttribute("data-sub-action") === "open-admin-sets") {
          state.admin.activeTab = "sets";
          openAdminDashboard(false);
          switchAdminTab("sets");
        }
        return;
      }
      const btn = ev.target.closest("[data-sub-mode]");
      if (!btn) return;
      const mode = btn.getAttribute("data-sub-mode");
      const val = btn.getAttribute("data-sub-val") || "";
      if (mode === "vis") {
        state.portalAdminVisFilter = val || "VISIBLE";
      } else if (mode === "cat") {
        state.portalCategory = val || "ALEVEL";
      }
      renderExamSetsCatalog();
    });

    document.getElementById("portal-topic-search").addEventListener("input", function (ev) {
      state.portalTopicSearch = ev.target.value || "";
      renderExamSetsCatalog();
    });

    document.getElementById("portal-group-chips").addEventListener("click", function (ev) {
      const btn = ev.target.closest("[data-group-filter]");
      if (!btn) return;
      state.portalGroupFilter = btn.getAttribute("data-group-filter") || "ALL";
      renderExamSetsCatalog();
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

    document.getElementById("active-attempts-list").addEventListener("click", function (ev) {
      const resumeBtn = ev.target.closest("[data-resume-set-id]");
      if (resumeBtn) {
        startOrResumeExam(resumeBtn.getAttribute("data-resume-set-id") || "", false);
        return;
      }
      const abandonBtn = ev.target.closest("[data-abandon-att-id]");
      if (abandonBtn) {
        abandonActiveAttempt(
          abandonBtn.getAttribute("data-abandon-att-id") || "",
          abandonBtn.getAttribute("data-abandon-set-id") || "",
          abandonBtn
        );
      }
    });

    // Admin Dashboard Controls & Filters
    document.getElementById("btn-admin-toggle-system").addEventListener("click", handleAdminToggleSystem);
    document.getElementById("btn-admin-refresh").addEventListener("click", function () {
      openAdminDashboard(true);
    });
    document.getElementById("btn-admin-export-csv").addEventListener("click", exportAdminCsv);

    document.getElementById("admin-filter-category").addEventListener("change", function (ev) {
      state.admin.filters.category = ev.target.value;
      state.admin.filters.setId = "ALL";
      state.admin.selectedAttemptIds = {};
      renderAdminFilterOptions();
      renderAllAdminDashboardViews();
    });
    document.getElementById("admin-filter-set").addEventListener("change", function (ev) {
      state.admin.filters.setId = ev.target.value;
      state.admin.selectedAttemptIds = {};
      renderAllAdminDashboardViews();
    });
    ["admin-filter-grade", "admin-filter-room"].forEach(function (id) {
      document.getElementById(id).addEventListener("change", function (ev) {
        const key = id === "admin-filter-grade" ? "grade" : "room";
        state.admin.filters[key] = ev.target.value;
        state.admin.selectedAttemptIds = {};
        renderAllAdminDashboardViews();
      });
    });
    document.getElementById("admin-filter-exclude-admin").addEventListener("change", function (ev) {
      state.admin.filters.excludeAdmin = Boolean(ev.target.checked);
      state.admin.selectedAttemptIds = {};
      renderAllAdminDashboardViews();
    });

    document.querySelectorAll("[data-admin-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchAdminTab(btn.getAttribute("data-admin-tab"));
      });
    });

    document.getElementById("admin-chapter-sort").addEventListener("change", function (ev) {
      state.admin.chapterSort = ev.target.value;
      const analytics = getFilteredAdminAnalytics();
      if (analytics) renderAdminChaptersTab(analytics);
    });

    document.getElementById("admin-attempts-search").addEventListener("input", function (ev) {
      state.admin.attemptsSearch = ev.target.value;
      renderAdminAttemptsTab();
    });
    document.getElementById("admin-attempts-status").addEventListener("change", function (ev) {
      state.admin.attemptsStatus = ev.target.value;
      renderAdminAttemptsTab();
    });
    document.getElementById("admin-select-all-attempts").addEventListener("change", function (ev) {
      const checked = Boolean(ev.target.checked);
      const wrap = document.getElementById("admin-attempts-table-wrap");
      wrap.querySelectorAll(".adm-att-chk").forEach(function (chk) {
        const id = chk.getAttribute("data-att-id");
        chk.checked = checked;
        if (checked) state.admin.selectedAttemptIds[id] = true;
        else delete state.admin.selectedAttemptIds[id];
      });
      updateBulkDeleteButtonState();
    });
    document.getElementById("btn-admin-bulk-delete").addEventListener("click", function () {
      const ids = Object.keys(state.admin.selectedAttemptIds);
      if (ids.length === 0) return;
      confirmDeleteAttempts(
        ids,
        "คุณต้องการลบประวัติการสอบที่เลือกทั้งหมด <strong>" +
          ids.length +
          " รายการ</strong> พร้อมคำตอบรายข้อทั้งหมดที่เกี่ยวข้องใช่หรือไม่?<br><br>เมื่อลบแล้วระบบจะคำนวณสถิติเฉลี่ยใหม่ทันที (ไม่สามารถกู้คืนได้)"
      );
    });

    document.getElementById("admin-students-search").addEventListener("input", function (ev) {
      state.admin.studentsSearch = ev.target.value;
      renderAdminStudentsTab();
    });
    document.getElementById("admin-students-sort").addEventListener("change", function (ev) {
      state.admin.studentsSort = ev.target.value;
      renderAdminStudentsTab();
    });

    // Admin Tab 6: Exam Sets & Questions Manager
    document.getElementById("admin-sets-cat-filter").addEventListener("change", function (ev) {
      state.admin.setsCatFilter = ev.target.value;
      renderAdminSetsTab();
    });
    document.getElementById("btn-admin-new-set").addEventListener("click", function () {
      openExamSetEditorModal(null);
    });
    document.getElementById("btn-toggle-sheets-guide").addEventListener("click", function () {
      document.getElementById("admin-sheets-guide-box").classList.toggle("hidden");
    });

    document.getElementById("btn-close-set-editor").addEventListener("click", function () {
      document.getElementById("modal-admin-set-editor").classList.add("hidden");
    });
    document.getElementById("btn-cancel-set-editor").addEventListener("click", function () {
      document.getElementById("modal-admin-set-editor").classList.add("hidden");
    });
    document.getElementById("seted-category").addEventListener("change", function (ev) {
      if (state.admin.editingSetOriginalId) return;
      const val = ev.target.value;
      if (val === "RETAKE") {
        document.getElementById("seted-duration").value = 0;
        document.getElementById("seted-sample-count").value = 10;
        document.getElementById("seted-pass-percent").value = 60;
      } else if (val === "LESSON") {
        document.getElementById("seted-duration").value = 0;
        document.getElementById("seted-sample-count").value = 0;
        document.getElementById("seted-pass-percent").value = 0;
      } else if (val === "MIDTERM" || val === "FINAL") {
        document.getElementById("seted-duration").value = 60;
        document.getElementById("seted-sample-count").value = 0;
        document.getElementById("seted-pass-percent").value = 0;
      } else {
        document.getElementById("seted-duration").value = 90;
        document.getElementById("seted-sample-count").value = 0;
        document.getElementById("seted-pass-percent").value = 0;
      }
    });
    document.getElementById("form-admin-set-editor").addEventListener("submit", handleSaveExamSetSubmit);

    document.getElementById("btn-close-add-question").addEventListener("click", function () {
      state.admin.editingQuestionId = "";
      resetAllAddQuestionDropzones();
      updateAddQuestionYoutubePreview("");
      document.getElementById("modal-admin-add-question").classList.add("hidden");
    });
    document.getElementById("btn-cancel-add-question").addEventListener("click", function () {
      state.admin.editingQuestionId = "";
      resetAllAddQuestionDropzones();
      updateAddQuestionYoutubePreview("");
      document.getElementById("modal-admin-add-question").classList.add("hidden");
    });
    document.getElementById("addq-type").addEventListener("change", updateAddQuestionTypeVisibility);
    const chSelEl = document.getElementById("addq-chapter");
    if (chSelEl) {
      chSelEl.addEventListener("change", syncTargetSetFromChapterChange);
    }
    const targetSetEl = document.getElementById("addq-target-set");
    if (targetSetEl) {
      targetSetEl.addEventListener("change", function () {
        targetSetEl.dataset.manualOverride = "1";
        updateAddQuestionTargetSetHint(false);
        const destObj = getExamSetObj(targetSetEl.value) || getExamSetObj(state.admin.addQuestionSetId);
        if (destObj) {
          configureAddQuestionNumericFields(destObj);
          const destSpec = getNumericFormatSpec(destObj.category);
          const singleInp = document.getElementById("addq-answer-num");
          const slotsList = document.getElementById("addq-num-slots-list");
          if (destSpec.allowMulti && slotsList && slotsList.children.length === 0) {
            populateAddQuestionNumBuilder(singleInp ? singleInp.value : "", [], destSpec);
          } else if (!destSpec.allowMulti && singleInp && !String(singleInp.value || "").trim() && slotsList) {
            const firstValInp = slotsList.querySelector(".addq-slot-vals-input");
            const val = firstValInp ? String(firstValInp.value || "").trim() : "";
            const firstToken = val ? val.split(/[|,]/)[0].trim() : "";
            if (firstToken && !isNaN(Number(firstToken))) {
              singleInp.value = firstToken;
            }
          }
        }
      });
    }
    const addNumSlotBtn = document.getElementById("btn-add-num-slot");
    if (addNumSlotBtn) {
      addNumSlotBtn.addEventListener("click", function () {
        const slotsList = document.getElementById("addq-num-slots-list");
        if (!slotsList) return;
        if (slotsList.children.length >= 6) {
          showToast("คำตอบอัตนัย 1 ข้อรองรับได้สูงสุด 6 ช่องคำตอบ", "warn");
          return;
        }
        const targetGroup = document.getElementById("addq-target-set-group");
        const targetSel = document.getElementById("addq-target-set");
        const activeSetId =
          targetGroup && !targetGroup.classList.contains("hidden") && targetSel && targetSel.value
            ? targetSel.value
            : state.admin.addQuestionSetId;
        const s =
          getExamSetObj(activeSetId) ||
          getExamSetObj(state.admin.addQuestionSetId) ||
          state.admin.manageQuestionsSet;
        const spec = getNumericFormatSpec(s && s.category);
        const row = createAddQuestionNumSlotRow("", "", spec);
        slotsList.appendChild(row);
        refreshAddQuestionNumSlotHeaders();
        const labelInp = row.querySelector(".addq-slot-label-input");
        if (labelInp) labelInp.focus();
      });
    }
    document.getElementById("addq-text").addEventListener("input", function (ev) {
      const val = ev.target.value;
      const previewEl = document.getElementById("addq-preview");
      if (!val.trim()) {
        previewEl.textContent = "พิมพ์โจทย์ด้านบนเพื่อดูตัวอย่างการแสดงผล...";
      } else {
        setMathText(previewEl, val);
      }
    });
    const solVideoInp = document.getElementById("addq-sol-video-url");
    if (solVideoInp) {
      solVideoInp.addEventListener("input", function () {
        updateAddQuestionYoutubePreview();
      });
      solVideoInp.addEventListener("change", function () {
        updateAddQuestionYoutubePreview();
      });
    }
    document.getElementById("form-admin-add-question").addEventListener("submit", handleAddQuestionSubmit);
    initAddQuestionDropzones();

    document.getElementById("btn-close-adm-qm").addEventListener("click", function () {
      document.getElementById("modal-admin-set-questions").classList.add("hidden");
      state.admin.manageQuestionsDirtyOrder = false;
    });
    document.getElementById("btn-adm-qm-add-q").addEventListener("click", function () {
      if (state.admin.manageQuestionsSetId) {
        openAddQuestionModal(state.admin.manageQuestionsSetId);
      }
    });
    document.getElementById("btn-adm-qm-save-order").addEventListener("click", saveAdminQuestionsOrder);
    document.getElementById("btn-adm-qm-reset-order").addEventListener("click", resetAdminQuestionsOrder);

    // Admin Settings & Modals
    document.getElementById("form-admin-settings").addEventListener("submit", handleSaveAdminSettingsSubmit);
    document.getElementById("btn-clear-admin-pin").addEventListener("click", function () {
      openAdminConfirmModal(
        "ยืนยันการลบรหัส PIN แอดมิน",
        "ต้องการลบรหัส PIN แอดมินออกใช่หรือไม่? หากลบออก ใครก็ตามที่ใช้อีเมลแอดมินเข้าสู่ระบบจะสามารถเปิดหน้าแดชบอร์ดครูได้โดยตรง",
        "ลบรหัส PIN",
        "btn-danger",
        async function () {
          const res = await callApi("adminUpdateSettings", {
            sessionToken: state.sessionToken,
            clearAdminPasscode: true,
          });
          if (state.admin.data && res.systemStatus) {
            state.admin.data.systemStatus = res.systemStatus;
          }
          renderAdminSettingsTab();
          showToast("ลบรหัส PIN แอดมินออกเรียบร้อยแล้ว");
        }
      );
    });
    document.getElementById("btn-admin-clear-cache").addEventListener("click", async function () {
      try {
        const res = await callApi("clearCache", {});
        showToast(res.message || "ล้างแคชคลังข้อสอบเรียบร้อยแล้ว");
        openAdminDashboard(true);
      } catch (err) {
        showToast(err.message, "danger");
      }
    });

    document.getElementById("form-admin-pin").addEventListener("submit", handleAdminPinSubmit);
    document.getElementById("btn-cancel-admin-pin").addEventListener("click", function () {
      document.getElementById("modal-admin-pin").classList.add("hidden");
      state.portalPillar = null;
      renderExamSetsCatalog();
      if (!state.isRegistered) {
        openProfileView(true);
      } else {
        showView("view-portal");
      }
    });

    document.getElementById("btn-admin-confirm-cancel").addEventListener("click", closeAdminConfirmModal);
    document.getElementById("btn-admin-confirm-ok").addEventListener("click", async function () {
      const cb = state.admin.confirmCallback;
      if (!cb) {
        closeAdminConfirmModal();
        return;
      }
      const okBtn = document.getElementById("btn-admin-confirm-ok");
      const origText = okBtn.textContent;
      okBtn.disabled = true;
      okBtn.textContent = "กำลังดำเนินการ...";
      try {
        await cb();
        closeAdminConfirmModal();
      } catch (err) {
        showToast("ดำเนินการไม่สำเร็จ: " + (err && err.message ? err.message : err), "danger");
      } finally {
        okBtn.disabled = false;
        okBtn.textContent = origText;
      }
    });

    document.getElementById("btn-close-student-detail").addEventListener("click", function () {
      document.getElementById("modal-admin-student-detail").classList.add("hidden");
    });

    // Exam controls
    document.getElementById("btn-exit-to-menu").addEventListener("click", exitExamToMenu);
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

    // Numeric digit boxes & quick input (รองรับทั้ง _ _ _ _ . _ _ และ _ _ _ _ _ _ _ _ . _ _ _ ของชุดทบทวน)
    const digitGridRow = document.getElementById("digit-grid-row");
    if (digitGridRow) {
      digitGridRow.addEventListener("input", function (ev) {
        const cell = ev.target && ev.target.closest ? ev.target.closest(".digit-cell") : null;
        if (!cell) return;
        const idx = Number(cell.getAttribute("data-digit-idx") || cell.id.replace("digit-", ""));
        const spec = getCurrentExamNumericSpec();
        const clean = cell.value.replace(/\D/g, "").slice(0, 1);
        cell.value = clean;
        syncFromDigitCells();
        if (clean !== "" && idx < spec.totalDigits - 1) {
          const next = document.getElementById("digit-" + (idx + 1));
          if (next) {
            next.focus();
            next.select();
          }
        }
      });
      digitGridRow.addEventListener("keydown", function (ev) {
        const cell = ev.target && ev.target.closest ? ev.target.closest(".digit-cell") : null;
        if (!cell) return;
        const idx = Number(cell.getAttribute("data-digit-idx") || cell.id.replace("digit-", ""));
        const spec = getCurrentExamNumericSpec();
        if (ev.key === "Backspace" && cell.value === "" && idx > 0) {
          const prev = document.getElementById("digit-" + (idx - 1));
          if (prev) {
            prev.focus();
            prev.value = "";
            syncFromDigitCells();
          }
          ev.preventDefault();
        } else if (ev.key === "ArrowLeft" && idx > 0) {
          const prev = document.getElementById("digit-" + (idx - 1));
          if (prev) {
            prev.focus();
            prev.select();
          }
          ev.preventDefault();
        } else if (ev.key === "ArrowRight" && idx < spec.totalDigits - 1) {
          const next = document.getElementById("digit-" + (idx + 1));
          if (next) {
            next.focus();
            next.select();
          }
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

    const multiNumWrap = document.getElementById("q-num-multi-wrap");
    if (multiNumWrap) {
      multiNumWrap.addEventListener("input", function (ev) {
        const qInp = ev.target && ev.target.closest ? ev.target.closest(".num-slot-quick-input") : null;
        if (qInp) {
          syncMultiNumSlotFromInput(Number(qInp.getAttribute("data-slot-idx") || 0), false);
          return;
        }
        const cell = ev.target && ev.target.closest ? ev.target.closest(".num-slot-digit-cell") : null;
        if (cell) {
          const slotIdx = Number(cell.getAttribute("data-slot-idx") || 0);
          const digitIdx = Number(cell.getAttribute("data-digit-idx") || 0);
          const spec = getCurrentExamNumericSpec();
          const clean = cell.value.replace(/\D/g, "").slice(0, 1);
          cell.value = clean;
          syncMultiNumSlotFromDigits(slotIdx);
          if (clean !== "" && digitIdx < spec.totalDigits - 1) {
            const card = cell.closest(".num-slot-card");
            const next = card ? card.querySelector('.num-slot-digit-cell[data-digit-idx="' + (digitIdx + 1) + '"]') : null;
            if (next) {
              next.focus();
              next.select();
            }
          }
        }
      });
      multiNumWrap.addEventListener("focusout", function (ev) {
        const qInp = ev.target && ev.target.closest ? ev.target.closest(".num-slot-quick-input") : null;
        if (qInp) {
          syncMultiNumSlotFromInput(Number(qInp.getAttribute("data-slot-idx") || 0), true);
        }
      });
      multiNumWrap.addEventListener("keydown", function (ev) {
        const cell = ev.target && ev.target.closest ? ev.target.closest(".num-slot-digit-cell") : null;
        if (!cell) return;
        const slotIdx = Number(cell.getAttribute("data-slot-idx") || 0);
        const digitIdx = Number(cell.getAttribute("data-digit-idx") || 0);
        const spec = getCurrentExamNumericSpec();
        const card = cell.closest(".num-slot-card");
        if (!card) return;
        if (ev.key === "Backspace" && cell.value === "" && digitIdx > 0) {
          const prev = card.querySelector('.num-slot-digit-cell[data-digit-idx="' + (digitIdx - 1) + '"]');
          if (prev) {
            prev.focus();
            prev.value = "";
            syncMultiNumSlotFromDigits(slotIdx);
          }
          ev.preventDefault();
        } else if (ev.key === "ArrowLeft" && digitIdx > 0) {
          const prev = card.querySelector('.num-slot-digit-cell[data-digit-idx="' + (digitIdx - 1) + '"]');
          if (prev) {
            prev.focus();
            prev.select();
          }
          ev.preventDefault();
        } else if (ev.key === "ArrowRight" && digitIdx < spec.totalDigits - 1) {
          const next = card.querySelector('.num-slot-digit-cell[data-digit-idx="' + (digitIdx + 1) + '"]');
          if (next) {
            next.focus();
            next.select();
          }
          ev.preventDefault();
        }
      });
      multiNumWrap.addEventListener("click", function (ev) {
        const clearSlotBtn = ev.target && ev.target.closest ? ev.target.closest(".btn-clear-num-slot") : null;
        if (clearSlotBtn) {
          clearMultiNumSlot(Number(clearSlotBtn.getAttribute("data-slot-idx") || 0));
          return;
        }
        const clearAllBtn = ev.target && ev.target.closest ? ev.target.closest(".btn-clear-all-num-slots") : null;
        if (clearAllBtn) {
          clearAllMultiNumSlots();
        }
      });
    }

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
      const target = state.review.returnView === "view-admin" ? "view-admin" : "view-portal";
      state.review.returnView = "view-portal";
      if (target === "view-admin") {
        openAdminDashboard(false);
      } else {
        showView("view-portal");
      }
    });
    document.getElementById("btn-retry-exam-set").addEventListener("click", function () {
      const s = state.review && state.review.summary;
      const targetSetId = (s && (s.setId || s.examMode)) || this.getAttribute("data-set-id") || "";
      if (targetSetId) {
        startOrResumeExam(targetSetId, true);
      }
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
        state.portalPillar = null;
        state.portalTopicSearch = "";
        state.portalGroupFilter = "ALL";
        applyPortalPayload(res);
        if (state.isAdmin) {
          showView("view-admin");
          if (state.adminRequiresPin) {
            openAdminPinModal();
          } else {
            openAdminDashboard(true);
          }
          return;
        }
        if (!state.isRegistered) {
          openProfileView(true);
        } else {
          showView("view-portal");
        }
        return;
      } catch (_) {
        localStorage.removeItem(STORAGE_KEYS.SESSION_TOKEN);
        state.sessionToken = "";
      }
    }
    showView("view-auth");
    refreshPublicSystemPing();
  }

  window.addEventListener("DOMContentLoaded", boot);
  window.addEventListener("load", function () {
    // Re-pass KaTeX once deferred scripts finish loading
    renderMathInNode(document.body);
  });
})();
