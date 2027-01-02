/**
 * ============================================================================
 * ระบบฝึกทำข้อสอบฟิสิกส์ A-Level, วิชาสามัญ & ทบทวนกลางภาค/ปลายภาค — Frontend
 * รองรับ Safari (iPad / iPhone / Mac), Chrome, และเบราว์เซอร์ในแอป LINE
 * ไม่มีคำตอบที่ถูกและไม่มีรูปเฉลยเก็บไว้ในไฟล์นี้ (ดึงจากหลังบ้านหลังส่งข้อสอบเท่านั้น)
 * ============================================================================
 */

(function () {
  "use strict";

  const ASSET_VERSION = (window.APP_CONFIG && window.APP_CONFIG.ASSET_VERSION) || "3.15.0";

  const STORAGE_KEYS = {
    SESSION_TOKEN: "phys_alevel_session_token_v1",
    SESSION_EMAIL: "phys_alevel_session_email_v1",
    PORTAL_CACHE: "phys_alevel_portal_cache_v1",
    GAS_URL_OVERRIDE: "phys_alevel_gas_url_override_v3",
    CLIENT_ID_OVERRIDE: "phys_alevel_client_id_override_v2",
    EXAM_PREFIX: "phys_alevel_attempt_cache_",
    THEME: "phys_alevel_theme_v1",
  };

  const SESSION_COOKIE_NAME = "phys_alevel_st_v1";
  const EXPLICIT_LOGOUT_KEY = "phys_explicit_logout_v1";
  const PORTAL_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  let gsiAutoPrompted = false;

  function readCookieValue(name) {
    try {
      const target = name + "=";
      const parts = String(document.cookie || "").split(";");
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i].trim();
        if (part.indexOf(target) === 0) {
          return decodeURIComponent(part.slice(target.length));
        }
      }
    } catch (_) {}
    return "";
  }

  function readPersistedSessionToken() {
    try {
      const lsToken = localStorage.getItem(STORAGE_KEYS.SESSION_TOKEN) || "";
      if (lsToken) return lsToken;
    } catch (_) {}
    const ckToken = readCookieValue(SESSION_COOKIE_NAME);
    if (ckToken) {
      try {
        localStorage.setItem(STORAGE_KEYS.SESSION_TOKEN, ckToken);
      } catch (_) {}
      return ckToken;
    }
    return "";
  }

  function persistSessionToken(token) {
    const clean = String(token || "").trim();
    if (!clean) return;
    try {
      localStorage.setItem(STORAGE_KEYS.SESSION_TOKEN, clean);
    } catch (_) {}
    try {
      const secureFlag = window.location && window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie =
        SESSION_COOKIE_NAME +
        "=" +
        encodeURIComponent(clean) +
        "; path=/; max-age=2592000; SameSite=Lax" +
        secureFlag;
    } catch (_) {}
  }

  function clearPersistedSessionToken() {
    try {
      localStorage.removeItem(STORAGE_KEYS.SESSION_TOKEN);
    } catch (_) {}
    try {
      const secureFlag = window.location && window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie =
        SESSION_COOKIE_NAME + "=; path=/; max-age=0; SameSite=Lax" + secureFlag;
    } catch (_) {}
  }

  function readPortalCache() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.PORTAL_CACHE);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== "object") return null;
      const savedAt = Number(obj.savedAt || 0);
      if (!savedAt || Date.now() - savedAt > PORTAL_CACHE_TTL_MS) return null;
      const curEmail = String(state.email || "").trim().toLowerCase();
      const cacheEmail = String(obj.email || "").trim().toLowerCase();
      if (curEmail && cacheEmail && curEmail !== cacheEmail) return null;
      return obj;
    } catch (_) {
      return null;
    }
  }

  function savePortalCache(data) {
    if (!data || typeof data !== "object") return;
    try {
      const snapshot = {
        savedAt: Date.now(),
        email: data.email || state.email || "",
        isAdmin: typeof data.isAdmin === "boolean" ? data.isAdmin : Boolean(state.isAdmin),
        adminRequiresPin:
          typeof data.adminRequiresPin === "boolean"
            ? data.adminRequiresPin
            : Boolean(state.adminRequiresPin),
        authMethod: data.authMethod || state.authMethod || "google",
        apiVersion: data.apiVersion !== undefined ? data.apiVersion : state.apiVersion || "",
        systemStatus: data.systemStatus || state.systemStatus || null,
        isRegistered:
          typeof data.isRegistered === "boolean" ? data.isRegistered : Boolean(state.isRegistered),
        profile: data.profile !== undefined ? data.profile : state.profile || null,
        attempts: Array.isArray(data.attempts) ? data.attempts : state.attempts || [],
        activeAttempt:
          data.activeAttempt !== undefined ? data.activeAttempt : state.activeAttempt || null,
        activeAttempts: Array.isArray(data.activeAttempts)
          ? data.activeAttempts
          : state.activeAttempts || [],
        activeAttemptsBySet:
          data.activeAttemptsBySet && typeof data.activeAttemptsBySet === "object"
            ? data.activeAttemptsBySet
            : state.activeAttemptsBySet || {},
        chapterStats: data.chapterStats || null,
        examSets: Array.isArray(data.examSets) ? data.examSets : state.examSets || [],
        competitionTopicSets: Array.isArray(data.competitionTopicSets)
          ? data.competitionTopicSets
          : state.competitionTopicSets || [],
        bankSummary: data.bankSummary || state.bankSummary || null,
      };
      localStorage.setItem(STORAGE_KEYS.PORTAL_CACHE, JSON.stringify(snapshot));
    } catch (_) {}
  }

  function clearPortalCache() {
    try {
      localStorage.removeItem(STORAGE_KEYS.PORTAL_CACHE);
    } catch (_) {}
  }

  function setSplashVisible(visible) {
    const el = document.getElementById("session-restore-splash");
    if (el) el.classList.toggle("hidden", !visible);
  }

  function isSessionAuthError(err) {
    const msg = String((err && err.message) || err || "");
    return /เซสชัน|หมดอายุ|ลายเซ็น|ไม่ถูกต้อง|ไม่รองรับ|กรุณาเข้าสู่ระบบใหม่/i.test(msg);
  }

  const state = {
    sessionToken: readPersistedSessionToken(),
    email: localStorage.getItem(STORAGE_KEYS.SESSION_EMAIL) || "",
    isAdmin: false,
    adminRequiresPin: false,
    authMethod: "preview",
    apiVersion: "",
    currentView: "view-auth",
    profileReturnView: "view-portal",
    systemStatus: { isOpen: true, closedMessage: "", allowQuestionDownload: true },
    googleHint: { firstName: "", lastName: "" },
    isRegistered: false,
    profile: null,
    attempts: [],
    activeAttempt: null,
    activeAttempts: [],
    activeAttemptsBySet: {},
    chapterStats: [],
    examSets: [],
    competitionTopicSets: [],
    portalPillar: null,
    portalCompMode: "CHOOSE",
    portalCompSort: "NEWEST_FIRST",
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
      sortOrder: "",
      sampleCount: 0,
      passScorePercent: 0,
      questions: [],
      currentIndex: 0,
      answers: {},
      flags: {},
      visited: {},
      checkedResults: {},
      solutionOpen: {},
      solutionImages: {},
      solutionLoading: {},
      prefetched: {},
      prefetchInFlight: {},
      prefetchTimer: null,
      pendingChecks: {},
      syncingChecks: {},
      checkingQuestionId: "",
      durationLimitSeconds: 5400,
      isUntimed: false,
      timerEnabled: true,
      timerPausedAtMs: 0,
      questionTimes: {},
      lastTickMs: 0,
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
      moduleMounted: false,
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
      if (
        window.LineAskModule &&
        typeof window.LineAskModule.captureAskParamFromUrl === "function"
      ) {
        window.LineAskModule.captureAskParamFromUrl();
      }
      localStorage.removeItem("phys_alevel_gas_url_override_v1");
      localStorage.removeItem("phys_alevel_gas_url_override_v2");
      const params = new URLSearchParams(window.location.search);
      const apiParam = params.get("api");
      const cidParam = params.get("cid");
      const cfg = window.APP_CONFIG || {};
      const hasStaticGas = Boolean((cfg.GAS_WEB_APP_URL || "").trim());
      const hasStaticCid = Boolean((cfg.GOOGLE_CLIENT_ID || "").trim());

      let updated = false;
      if (!hasStaticGas && apiParam && /^https:\/\//i.test(apiParam)) {
        localStorage.setItem(STORAGE_KEYS.GAS_URL_OVERRIDE, apiParam.trim());
        updated = true;
      }
      if (!hasStaticCid && cidParam) {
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
    let useLegacyGas = false;
    try {
      const p = new URLSearchParams(window.location.search);
      useLegacyGas = p.get("backend") === "gas" && Boolean((cfg.LEGACY_GAS_WEB_APP_URL || "").trim());
    } catch (_) {}
    const cfgGas = (useLegacyGas ? cfg.LEGACY_GAS_WEB_APP_URL : cfg.GAS_WEB_APP_URL || "").trim();
    const cfgCid = (cfg.GOOGLE_CLIENT_ID || "").trim();
    const allowOverride = !cfgGas || Boolean(state.sessionToken && state.isAdmin);
    const gasUrl = (
      (allowOverride ? localStorage.getItem(STORAGE_KEYS.GAS_URL_OVERRIDE) : "") ||
      cfgGas ||
      ""
    ).trim();
    const clientId = (
      (allowOverride ? localStorage.getItem(STORAGE_KEYS.CLIENT_ID_OVERRIDE) : "") ||
      cfgCid ||
      ""
    ).trim();
    return { gasUrl, clientId };
  }

  async function callApi(action, payload = {}, customGasUrl = "") {
    const { gasUrl } = getRuntimeConfig();
    const endpoint = (customGasUrl || gasUrl || "").trim();
    if (!endpoint) {
      throw new Error("ยังไม่ได้ตั้งค่าลิงก์ API หลังบ้าน");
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

    let data = null;
    try {
      data = await resp.json();
    } catch (_) {}

    if (!resp.ok) {
      throw new Error(
        (data && data.error) || "เซิร์ฟเวอร์ตอบกลับสถานะผิดปกติ (" + resp.status + ")"
      );
    }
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

  function clearSiblingImageErrorBox(img) {
    if (!img || !img.parentNode) return;
    const next = img.nextElementSibling;
    if (next && next.classList && next.classList.contains("img-load-error-box")) {
      next.remove();
    }
  }

  function attachImageErrorFallback(img, originalUrl, opts) {
    if (!img) return;
    img.decoding = "async";
    if (opts && opts.lazy) {
      img.loading = "lazy";
    }
    clearSiblingImageErrorBox(img);
    img.classList.remove("hidden");

    const baseSrc = originalUrl || img.getAttribute("src") || "";

    img.onload = function () {
      img.classList.remove("hidden");
      clearSiblingImageErrorBox(img);
    };

    img.onerror = function () {
      const currentSrc = img.getAttribute("src");
      if (!currentSrc) return;
      img.classList.add("hidden");
      clearSiblingImageErrorBox(img);

      const errBox = document.createElement("div");
      errBox.className = "img-load-error-box";
      errBox.setAttribute("role", "alert");

      const msgSpan = document.createElement("span");
      msgSpan.textContent = "⚠️ โหลดรูปภาพไม่สำเร็จ (อาจเกิดจากเครือข่ายขัดข้อง)";

      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "btn-retry-img";
      retryBtn.textContent = "↻ ลองโหลดรูปใหม่";
      retryBtn.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        clearSiblingImageErrorBox(img);
        img.classList.remove("hidden");
        const cleanSrc = String(baseSrc || currentSrc)
          .replace(/([?&])_retry=\d+/g, "")
          .replace(/[?&]$/, "");
        if (cleanSrc) {
          img.src = cleanSrc + (cleanSrc.indexOf("?") === -1 ? "?" : "&") + "_retry=" + Date.now();
        }
      });

      errBox.appendChild(msgSpan);
      errBox.appendChild(retryBtn);
      img.insertAdjacentElement("afterend", errBox);
    };

    if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) {
      img.onerror();
    }
  }

  function setMathText(el, rawText) {
    if (!el) return;
    const raw = String(rawText || "");
    const parts = raw.split(/(\[IMG:https?:\/\/[^\]]+\])/g);
    const html = parts
      .map(function (part) {
        const m = part.match(/^\[IMG:(https?:\/\/[^\]]+)\]$/);
        if (m) {
          const normUrl = normalizeClientImageUrl(m[1]);
          if (normUrl) {
            return (
              '<img src="' +
              escapeHtml(normUrl) +
              '" alt="ภาพประกอบข้อสอบ" class="inline-exam-img" loading="lazy" decoding="async" style="max-width:100%; max-height:220px; height:auto; display:block; margin:8px 0; border-radius:6px; background:#fff;" />'
            );
          }
        }
        return escapeHtml(part).replace(/\n/g, "<br>");
      })
      .join("");
    el.innerHTML = html;
    el.querySelectorAll("img.inline-exam-img").forEach(function (img) {
      const origUrl = img.getAttribute("src") || "";
      attachImageErrorFallback(img, origUrl, { lazy: true });
      if (el.id === "q-stem-text") {
        img.style.maxHeight = "280px";
        img.style.cursor = "zoom-in";
        img.addEventListener("click", function () {
          const currentSrc = img.getAttribute("src");
          if (currentSrc) openLightbox(currentSrc);
        });
      }
    });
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

  function prefersReducedMotion() {
    try {
      return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (_) {
      return false;
    }
  }

  function cancelSmoothLeave(el, shouldHide) {
    if (!el) return;
    if (el._smoothLeaveTimer) {
      clearTimeout(el._smoothLeaveTimer);
      el._smoothLeaveTimer = null;
    }
    if (el._smoothLeaveEndFn) {
      el.removeEventListener("animationend", el._smoothLeaveEndFn);
      el._smoothLeaveEndFn = null;
    }
    el.classList.remove("ui-view-leaving");
    el.style.top = "";
    el.style.left = "";
    el.style.width = "";
    el.style.margin = "";
    if (shouldHide) {
      el.classList.add("hidden");
    }
  }

  function triggerSmoothLeave(el) {
    if (!el) return;
    if (el.classList.contains("hidden") || prefersReducedMotion()) {
      cancelSmoothLeave(el, true);
      return;
    }
    cancelSmoothLeave(el, false);
    const rect = el.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      el.classList.add("hidden");
      return;
    }
    el.classList.remove("ui-view-enter", "ui-view-fade-enter", "ui-panel-enter", "ui-fade-in");
    el.style.top = rect.top + "px";
    el.style.left = rect.left + "px";
    el.style.width = rect.width + "px";
    el.style.margin = "0";
    void el.offsetWidth;
    el.classList.add("ui-view-leaving");
    const finishLeave = function () {
      cancelSmoothLeave(el, true);
    };
    el._smoothLeaveEndFn = finishLeave;
    el.addEventListener("animationend", finishLeave, { once: true });
    el._smoothLeaveTimer = setTimeout(finishLeave, 560);
  }

  function triggerSmoothEnter(el, animClass) {
    if (!el) return;
    const cls = animClass || "ui-view-enter";
    cancelSmoothLeave(el, false);
    if (el._smoothEnterTimer) {
      clearTimeout(el._smoothEnterTimer);
      el._smoothEnterTimer = null;
    }
    if (el._smoothEnterEndFn) {
      el.removeEventListener("animationend", el._smoothEnterEndFn);
      el._smoothEnterEndFn = null;
    }
    el.classList.remove("ui-view-enter", "ui-view-fade-enter", "ui-panel-enter", "ui-fade-in");
    if (prefersReducedMotion()) return;
    void el.offsetWidth;
    el.classList.add(cls);
    const fallbackMs = cls === "ui-view-enter" || cls === "ui-view-fade-enter" ? 960 : 640;
    const cleanup = function () {
      el.classList.remove("ui-view-enter", "ui-view-fade-enter", "ui-panel-enter", "ui-fade-in");
      if (el._smoothEnterTimer) {
        clearTimeout(el._smoothEnterTimer);
        el._smoothEnterTimer = null;
      }
      if (el._smoothEnterEndFn) {
        el.removeEventListener("animationend", el._smoothEnterEndFn);
        el._smoothEnterEndFn = null;
      }
    };
    el._smoothEnterEndFn = cleanup;
    el.addEventListener("animationend", cleanup, { once: true });
    el._smoothEnterTimer = setTimeout(cleanup, fallbackMs);
  }

  function showView(viewName) {
    const prevView = state.currentView;
    const hadInitialView = Boolean(state._hasShownInitialView);
    const shouldAnimate = !hadInitialView || viewName !== prevView;
    state._hasShownInitialView = true;
    state.currentView = viewName;
    setSplashVisible(false);
    if (viewName === "view-auth") {
      document.documentElement.classList.remove("has-saved-session");
    }
    const siteHeader = document.getElementById("site-header");
    const views = ["view-auth", "view-profile", "view-portal", "view-qbank", "view-exam", "view-review", "view-admin"];
    const prevEl = prevView && prevView !== viewName ? document.getElementById(prevView) : null;
    const nextEl = document.getElementById(viewName);

    views.forEach(function (id) {
      const el = document.getElementById(id);
      if (el && id !== viewName && id !== prevView) {
        cancelSmoothLeave(el, true);
      }
    });

    if (prevEl) {
      if (shouldAnimate && hadInitialView && !prevEl.classList.contains("hidden")) {
        triggerSmoothLeave(prevEl);
      } else {
        cancelSmoothLeave(prevEl, true);
      }
    }

    if (nextEl) {
      cancelSmoothLeave(nextEl, false);
      nextEl.classList.remove("hidden");
    }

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
    const setupBtn = document.getElementById("btn-open-setup");
    if (setupBtn) {
      const cfg = window.APP_CONFIG || {};
      const canSeeSetup =
        !String(cfg.GAS_WEB_APP_URL || "").trim() ||
        Boolean(isLogged && state.isAdmin && !state.adminRequiresPin);
      setupBtn.classList.toggle("hidden", !canSeeSetup);
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    if (shouldAnimate && nextEl) {
      if (viewName === "view-exam") {
        triggerSmoothEnter(nextEl, "ui-view-fade-enter");
        triggerSmoothEnter(nextEl.querySelector(".exam-workspace"), "ui-view-enter");
      } else {
        triggerSmoothEnter(nextEl, "ui-view-enter");
      }
    }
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
    img.removeAttribute("src");
  }

  function getCategoryMeta(cat) {
    const c = String(cat || "").toUpperCase();
    const cats = (window.APP_CONFIG && window.APP_CONFIG.EXAM_CATEGORIES) || {};
    if (cats[c]) return cats[c];
    if (c === "LEGACY_RANDOM") {
      return { id: "LEGACY_RANDOM", label: "ประวัติระบบเดิม", shortLabel: "ระบบเดิม", badgeClass: "cat-legacy" };
    }
    if (c === "RETAKE") {
      return { id: "RETAKE", label: "ซ่อมสอบ (เดิม)", shortLabel: "ระบบเดิม", badgeClass: "cat-legacy" };
    }
    return { id: c || "OTHER", label: c || "อื่นๆ", shortLabel: c || "อื่นๆ", badgeClass: "cat-alevel" };
  }

  function getExamSetObj(setId) {
    const key = String(setId || "").trim();
    if (!key) return null;
    const compMatch = key.match(/^COMP_CH(\d{1,2})$/i);
    const canonicalKey = compMatch
      ? "COMP_CH" + String(Number(compMatch[1])).padStart(2, "0")
      : key;
    const sources = [
      (state.admin && state.admin.data && state.admin.data.examSets) || [],
      state.examSets || [],
      state.competitionTopicSets || [],
    ];
    for (let sIdx = 0; sIdx < sources.length; sIdx++) {
      const list = sources[sIdx];
      for (let i = 0; i < list.length; i++) {
        if (list[i].setId === key || list[i].setId === canonicalKey) return list[i];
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
    const compMatch = key.match(/^COMP_CH(\d{1,2})$/i);
    if (compMatch) {
      const chNo = Number(compMatch[1]);
      if (chNo === 21) return "บทที่ 21 : หัวข้อเสริมหลักสูตรเก่า (นอกหลักสูตร 2560)";
      const chList = (window.APP_CONFIG && window.APP_CONFIG.CHAPTERS) || [];
      const chObj = chList.find(function (c) {
        return Number(c.no) === chNo;
      });
      if (chObj && chObj.name) return "บทที่ " + chNo + " : " + chObj.name;
    }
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
          allowQuestionDownload:
            typeof res.allowQuestionDownload === "boolean"
              ? res.allowQuestionDownload
              : state.systemStatus.allowQuestionDownload !== false,
        };
        renderAuthClosedBanner();
        if (window.QuestionDownloader && typeof window.QuestionDownloader.syncVisibility === "function") {
          window.QuestionDownloader.syncVisibility();
        }
      }
    } catch (_) {}
  }

  function refreshAuthScreenState() {
    const { gasUrl, clientId } = getRuntimeConfig();
    const unconfBanner = document.getElementById("unconfigured-banner");
    const gsiSection = document.getElementById("google-signin-section");
    const statusMsg = document.getElementById("auth-status-msg");

    if (!gasUrl) {
      unconfBanner.classList.remove("hidden");
      gsiSection.classList.add("hidden");
      statusMsg.textContent = "สถานะ: รอการเชื่อมลิงก์ Google Apps Script หลังบ้าน";
      renderAuthClosedBanner();
      return;
    }

    unconfBanner.classList.add("hidden");
    renderAuthClosedBanner();

    if (clientId) {
      gsiSection.classList.remove("hidden");
      statusMsg.textContent = "พร้อมใช้งาน • ยืนยันตัวตนปลอดภัยผ่าน Google Sign-In";
      renderGoogleSignInButton(clientId);
    } else {
      gsiSection.classList.add("hidden");
      statusMsg.textContent =
        "กรุณาตั้งค่า Google OAuth Client ID (GOOGLE_CLIENT_ID) ใน config.js ก่อนเปิดใช้งานระบบ";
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
      auto_select: true,
      itp_support: true,
    });
    window.google.accounts.id.renderButton(target, {
      theme: getCurrentTheme() === "dark" ? "filled_black" : "outline",
      size: "large",
      text: "signin_with",
      shape: "pill",
      logo_alignment: "left",
      width: 320,
    });
    let explicitLogout = false;
    try {
      explicitLogout = sessionStorage.getItem(EXPLICIT_LOGOUT_KEY) === "1";
    } catch (_) {}
    if (!state.sessionToken && !explicitLogout && !gsiAutoPrompted) {
      gsiAutoPrompted = true;
      try {
        window.google.accounts.id.prompt();
      } catch (_) {}
    }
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

  function applyAuthenticatedSession(data) {
    try {
      sessionStorage.removeItem(EXPLICIT_LOGOUT_KEY);
    } catch (_) {}
    gsiAutoPrompted = false;
    if (data.sessionToken) {
      state.sessionToken = data.sessionToken;
      persistSessionToken(data.sessionToken);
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
      showView("view-portal");
      const hasAsk = Boolean(
        window.LineAskModule &&
          typeof window.LineAskModule.hasPendingAsk === "function" &&
          window.LineAskModule.hasPendingAsk()
      );
      if (hasAsk) {
        invokeAdminDashboard(true).finally(function () {
          window.LineAskModule.handlePendingAskDeepLink();
        });
      } else {
        invokeAdminDashboard(true);
      }
      showToast("เข้าสู่ระบบสิทธิ์ผู้ดูแลระบบ (" + state.email + ")");
      return;
    }

    if (!state.isRegistered) {
      openProfileView(true);
    } else {
      showView("view-portal");
      if (
        window.LineAskModule &&
        typeof window.LineAskModule.hasPendingAsk === "function" &&
        window.LineAskModule.hasPendingAsk()
      ) {
        window.LineAskModule.handlePendingAskDeepLink();
      } else {
        showToast("ยินดีต้อนรับ " + state.profile.firstName + " " + state.profile.lastName);
      }
    }
  }

  function normalizeClientImageUrl(rawUrl) {
    const s = String(rawUrl || "").trim();
    if (!s) return "";
    const isRelAsset = /^assets\//i.test(s);
    if (!isRelAsset && !/^https?:\/\//i.test(s)) return "";
    if (s.indexOf("drive.google.com") !== -1) {
      let m = s.match(/\/file\/d\/([A-Za-z0-9_-]+)/);
      if (m && m[1]) return "https://lh3.googleusercontent.com/d/" + m[1];
      m = s.match(/[?&]id=([A-Za-z0-9_-]+)/);
      if (m && m[1]) return "https://lh3.googleusercontent.com/d/" + m[1];
    }
    if (
      /^assets\/questions\//i.test(s) ||
      /copter455\.github\.io\/physics-alevel\/assets\/questions\//i.test(s)
    ) {
      if (!/[?&]v=/.test(s)) {
        return s + (s.indexOf("?") === -1 ? "?" : "&") + "v=" + encodeURIComponent(ASSET_VERSION);
      }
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

  function isApiVersionAtLeast(verStr, reqMajor, reqMinor) {
    const m = String(verStr || "")
      .trim()
      .match(/^(\d+)\.(\d+)/);
    if (!m) return false;
    const maj = Number(m[1]);
    const min = Number(m[2]);
    if (maj !== reqMajor) return maj > reqMajor;
    return min >= reqMinor;
  }

  function getAttemptDraftSummary(att) {
    if (!att) {
      return {
        answeredCount: 0,
        totalQuestions: 0,
        checkedCount: 0,
        correctCount: 0,
        wrongCount: 0,
        totalScore: 0,
        checkedMaxScore: 0,
        scorePercent: 0,
        hasPartialProgress: false,
      };
    }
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

    let checkedCount = att.checkedCount !== undefined ? Number(att.checkedCount) : 0;
    let correctCount = att.correctCount !== undefined ? Number(att.correctCount) : 0;
    let wrongCount = att.wrongCount !== undefined ? Number(att.wrongCount) : Math.max(0, checkedCount - correctCount);
    let totalScore = att.totalScore !== undefined ? Number(att.totalScore) : 0;
    let checkedMaxScore =
      att.maxScore !== undefined && att.maxScore !== null && att.maxScore !== "" ? Number(att.maxScore) : 0;
    let scorePercent =
      att.scorePercent !== undefined && att.scorePercent !== null && att.scorePercent !== ""
        ? Number(att.scorePercent)
        : 0;

    if (
      att.checkedCount === undefined &&
      att.draftState &&
      att.draftState.checkedQuestions &&
      typeof att.draftState.checkedQuestions === "object"
    ) {
      const cqMap = att.draftState.checkedQuestions;
      let cCnt = 0;
      let okCnt = 0;
      let sSum = 0;
      let mSum = 0;
      Object.keys(cqMap).forEach(function (qid) {
        const entry = cqMap[qid];
        if (!entry || typeof entry !== "object") return;
        cCnt++;
        if (entry.isCorrect) okCnt++;
        sSum += Number(entry.scoreEarned || 0);
        mSum += Number(entry.maxScore || 0);
      });
      checkedCount = cCnt;
      correctCount = okCnt;
      wrongCount = Math.max(0, cCnt - okCnt);
      totalScore = sSum;
      checkedMaxScore = mSum;
    }

    totalScore = Math.round(totalScore * 100) / 100;
    checkedMaxScore = Math.round(checkedMaxScore * 100) / 100;
    if (
      (att.scorePercent === undefined || att.scorePercent === null || att.scorePercent === "") &&
      checkedMaxScore > 0
    ) {
      scorePercent = Math.round((totalScore * 1000) / checkedMaxScore) / 10;
    }
    answeredCount = Math.max(answeredCount, checkedCount);

    return {
      answeredCount: answeredCount,
      totalQuestions: totalQuestions,
      checkedCount: checkedCount,
      correctCount: correctCount,
      wrongCount: wrongCount,
      totalScore: totalScore,
      checkedMaxScore: checkedMaxScore,
      scorePercent: scorePercent,
      hasPartialProgress: Boolean(att.hasPartialProgress || checkedCount > 0),
    };
  }

  function applyPortalPayload(data, opts) {
    const isFromCache = Boolean(opts && opts.fromCache);
    if (data && data.sessionToken && !isFromCache) {
      state.sessionToken = data.sessionToken;
      persistSessionToken(data.sessionToken);
    }
    if (data && data.email) {
      state.email = data.email;
    }
    if (typeof data.isAdmin === "boolean") state.isAdmin = data.isAdmin;
    if (typeof data.adminRequiresPin === "boolean") state.adminRequiresPin = data.adminRequiresPin;
    if (data.authMethod) state.authMethod = data.authMethod;
    if (data.apiVersion !== undefined) state.apiVersion = data.apiVersion || "";
    if (data.systemStatus && typeof data.systemStatus === "object") {
      state.systemStatus = {
        isOpen: data.systemStatus.isOpen !== false,
        closedMessage: data.systemStatus.closedMessage || "",
        allowQuestionDownload:
          typeof data.systemStatus.allowQuestionDownload === "boolean"
            ? data.systemStatus.allowQuestionDownload
            : !state.systemStatus || state.systemStatus.allowQuestionDownload !== false,
      };
      if (window.QuestionDownloader && typeof window.QuestionDownloader.syncVisibility === "function") {
        window.QuestionDownloader.syncVisibility();
      }
    }
    const prof = data.profile || null;
    const hasAll7ProfileFields = Boolean(
      prof &&
        prof.firstName &&
        prof.lastName &&
        prof.phone &&
        prof.lineId &&
        prof.studentId &&
        prof.gradeLevel &&
        prof.room
    );
    state.isRegistered = Boolean(data.isRegistered) && hasAll7ProfileFields;
    state.profile = prof;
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
    state.competitionTopicSets = Array.isArray(data.competitionTopicSets)
      ? data.competitionTopicSets
      : [];
    state.bankSummary = data.bankSummary || {
      totalQuestions: 0,
      totalSets: state.examSets.length,
      alevelQuestionCount: 0,
      samanQuestionCount: 0,
      reviewQuestionCount: 0,
      retakeQuestionCount: 0,
    };

    if (!isFromCache) {
      savePortalCache(data);
    }

    const upBanner = document.getElementById("portal-backend-upgrade-banner");
    if (upBanner) {
      const hasLatestApi = isApiVersionAtLeast(state.apiVersion, 3, 14);
      const needsUpgrade = Boolean(state.isAdmin && !hasLatestApi);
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
    const statsSec = document.getElementById("profile-stats-section");

    const hasExistingBasicProfile = Boolean(state.profile && state.profile.firstName && state.profile.lastName);
    if (emailEl) emailEl.textContent = state.email;
    if (cancelBtn) cancelBtn.classList.toggle("hidden", Boolean(isFirstTime));
    if (statsSec) statsSec.classList.toggle("hidden", Boolean(isFirstTime) || !state.isRegistered);
    if (kickerEl) {
      kickerEl.textContent = isFirstTime
        ? (hasExistingBasicProfile ? "อัปเดตข้อมูลนักเรียนให้ครบถ้วน" : "ขั้นตอนการลงทะเบียนครั้งแรก")
        : "แก้ไขข้อมูลส่วนตัว";
    }
    if (titleEl) {
      titleEl.textContent = isFirstTime
        ? (hasExistingBasicProfile ? "กรุณาระบุรหัสนักเรียน ระดับชั้น และห้อง" : "ข้อมูลส่วนตัวนักเรียน")
        : "แก้ไขข้อมูลส่วนตัวนักเรียน";
    }
    if (saveBtn) saveBtn.textContent = isFirstTime ? "บันทึกข้อมูลและเข้าสู่หน้าหลัก" : "บันทึกการแก้ไขข้อมูล";
    if (noteEl) {
      noteEl.textContent =
        isFirstTime && hasExistingBasicProfile
          ? "ระบบกำหนดให้ระบุข้อมูลครบทั้ง 7 ช่อง (รวมรหัสนักเรียน ระดับชั้น และห้อง) เพื่อใช้จำแนกและวิเคราะห์ผลคะแนนรายห้อง"
          : "สามารถกลับมาแก้ไขข้อมูลส่วนตัวได้ภายหลังที่ปุ่ม “ข้อมูลส่วนตัว” มุมขวาบน";
      noteEl.classList.toggle("hidden", !isFirstTime);
    }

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

    if (
      !profilePayload.firstName ||
      !profilePayload.lastName ||
      !profilePayload.phone ||
      !profilePayload.lineId ||
      !profilePayload.studentId ||
      !profilePayload.gradeLevel ||
      !profilePayload.room
    ) {
      showToast(
        "กรุณากรอกข้อมูลให้ครบทั้ง 7 ช่อง (ชื่อ, นามสกุล, เบอร์โทร, ID Line, รหัสนักเรียน, ระดับชั้น และห้อง)",
        "danger"
      );
      if (!profilePayload.firstName) document.getElementById("prof-firstname").focus();
      else if (!profilePayload.lastName) document.getElementById("prof-lastname").focus();
      else if (!profilePayload.phone) document.getElementById("prof-phone").focus();
      else if (!profilePayload.lineId) document.getElementById("prof-line").focus();
      else if (!profilePayload.studentId) document.getElementById("prof-student-id").focus();
      else if (!profilePayload.gradeLevel) document.getElementById("prof-grade").focus();
      else document.getElementById("prof-room").focus();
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
          "หลังบ้าน Apps Script ยังเป็นเวอร์ชันเดิม กรุณาให้ครูผู้สอนอัปเดตโค้ดเป็นเวอร์ชัน 3.14-live-progress แล้ว Deploy เวอร์ชันใหม่",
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
    state.competitionTopicSets = [];
    state.portalPillar = null;
    state.portalCompMode = "CHOOSE";
    state.portalCompSort = "NEWEST_FIRST";
    state.portalTopicSearch = "";
    state.portalGroupFilter = "ALL";
    state.portalAdminVisFilter = "VISIBLE";
    state.pendingStartSetId = "";
    state.exam.attemptId = "";
    state.exam.sortOrder = "";
    state.exam.draftDirty = false;
    state.exam.checkedResults = {};
    state.exam.solutionOpen = {};
    state.exam.solutionImages = {};
    if (state.exam.prefetchTimer) {
      clearTimeout(state.exam.prefetchTimer);
      state.exam.prefetchTimer = null;
    }
    state.exam.solutionLoading = {};
    state.exam.prefetched = {};
    state.exam.prefetchInFlight = {};
    state.exam.pendingChecks = {};
    state.exam.syncingChecks = {};
    state.exam.checkingQuestionId = "";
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
    clearPersistedSessionToken();
    clearPortalCache();
    document.documentElement.classList.remove("has-saved-session");
    localStorage.removeItem(STORAGE_KEYS.SESSION_EMAIL);
    try {
      sessionStorage.setItem(EXPLICIT_LOGOUT_KEY, "1");
    } catch (_) {}
    try {
      if (
        window.google &&
        window.google.accounts &&
        window.google.accounts.id &&
        typeof window.google.accounts.id.disableAutoSelect === "function"
      ) {
        window.google.accounts.id.disableAutoSelect();
      }
    } catch (_) {}
    state.admin.moduleMounted = false;
    adminModuleLoadPromise = null;
    const viewMount = document.getElementById("admin-view-mount");
    if (viewMount) viewMount.innerHTML = "";
    const modalsMount = document.getElementById("admin-modals-mount");
    if (modalsMount) modalsMount.innerHTML = "";
    const setupModal = document.getElementById("modal-teacher-setup");
    if (setupModal) setupModal.classList.add("hidden");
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
    const activePortalSets = (state.examSets || []).filter(function (s) {
      return s.category !== "RETAKE";
    });
    const activePortalQCount = activePortalSets.reduce(function (acc, s) {
      return acc + Number(s.questionCount || 0);
    }, 0);
    const displayQCount =
      activePortalSets.length > 0
        ? activePortalQCount
        : Math.max(0, Number((bs && bs.totalQuestions) || 0) - Number((bs && bs.retakeQuestionCount) || 0));
    if (bankEl && displayQCount > 0) {
      bankEl.textContent =
        "คลังข้อสอบพร้อมใช้งาน " +
        activePortalSets.length +
        " ชุด (" +
        displayQCount +
        " ข้อ) • เลือกทำข้อสอบตามปีหรือชุดทบทวนบทเรียนได้ทันที";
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
      return (
        att &&
        String(att.category || "").toUpperCase() !== "RETAKE" &&
        (att.isUntimed || Number(att.remainingSeconds || 0) > 0)
      );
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
              d.checkedCount > 0
                ? "ตรวจแล้ว " +
                  d.checkedCount +
                  (totalQ > 0 ? "/" + totalQ : "") +
                  " ข้อ • ถูก " +
                  d.correctCount +
                  "/" +
                  d.checkedCount +
                  " ข้อ (" +
                  d.totalScore +
                  "/" +
                  d.checkedMaxScore +
                  " คะแนน • " +
                  Number(d.scorePercent || 0).toFixed(1) +
                  "%)"
                : totalQ > 0
                ? "ตอบแล้ว " + d.answeredCount + "/" + totalQ + " ข้อ"
                : "ตอบแล้ว " + d.answeredCount + " ข้อ";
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
              (d.checkedCount > 0 && att.attemptId
                ? '<button type="button" class="btn btn-secondary btn-sm" data-review-att-id="' +
                  escapeHtml(att.attemptId) +
                  '">ดูผลที่ทำแล้ว</button>'
                : "") +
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
      if (state.admin.loaded && window.__PHYSICS_ADMIN_MODULE__) {
        window.__PHYSICS_ADMIN_MODULE__.renderAllAdminDashboardViews();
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
        invokeAdminPinModal();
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
    if (!pillarId || pillarId === "RETAKE") return;
    state.portalPillar = pillarId;
    state.portalTopicSearch = "";
    state.portalGroupFilter = "ALL";
    const sInp = document.getElementById("portal-topic-search");
    if (sInp) sInp.value = "";

    if (pillarId === "REVIEW") {
      state.portalCategory = "ALL";
    } else if (pillarId === "QBANK") {
      state.portalCategory = "QBANK";
    } else {
      state.portalCompMode = "CHOOSE";
      state.portalCategory = "ALEVEL";
    }

    if (state.isAdmin && pillarId === "REVIEW") {
      const pillarCats = ["LESSON", "MIDTERM", "FINAL"];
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
    state.portalCompMode = "CHOOSE";
    state.portalTopicSearch = "";
    state.portalGroupFilter = "ALL";
    renderExamSetsCatalog();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updatePortalPillarSummaries(sets) {
    const pillars = (window.APP_CONFIG && window.APP_CONFIG.PORTAL_PILLARS) || {
      REVIEW: { categories: ["MIDTERM", "FINAL", "LESSON"] },
      COMPETITION: { categories: ["ALEVEL", "SAMAN", "COMPETITION"] },
      QBANK: { categories: ["QBANK"] },
    };
    const hasV3 = isApiVersionAtLeast(state.apiVersion, 3, 0);

    Object.keys(pillars).forEach(function (pid) {
      const el = document.getElementById("pillar-meta-" + pid);
      if (!el) return;

      if (pid === "QBANK") {
        el.textContent =
          window.QBankModule && typeof window.QBankModule.getSummaryText === "function"
            ? window.QBankModule.getSummaryText()
            : "ครบ 20 บท สสวท.";
        return;
      }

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

      const isTopicMode = pid === "REVIEW";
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
    const hasV3 = isApiVersionAtLeast(state.apiVersion, 3, 0);

    updatePortalPillarSummaries(sets);

    const hubStage = document.getElementById("portal-hub-stage");
    const detailStage = document.getElementById("portal-detail-stage");
    const statsSection = document.getElementById("portal-stats-section");
    const nextStageKey = state.portalPillar || "HOME";
    const prevStageKey = state._lastPortalStageKey;
    const stageChanged = prevStageKey !== undefined && prevStageKey !== nextStageKey;
    state._lastPortalStageKey = nextStageKey;

    if (!state.portalPillar) {
      state._lastPortalSubKey = undefined;
      if (stageChanged) {
        triggerSmoothLeave(detailStage);
        if (hubStage) {
          cancelSmoothLeave(hubStage, false);
          hubStage.classList.remove("hidden");
        }
        if (statsSection) {
          cancelSmoothLeave(statsSection, false);
          statsSection.classList.remove("hidden");
        }
        window.scrollTo({ top: 0, behavior: "instant" });
        triggerSmoothEnter(hubStage, "ui-view-enter");
        triggerSmoothEnter(statsSection, "ui-view-enter");
      } else {
        cancelSmoothLeave(detailStage, true);
        if (hubStage) hubStage.classList.remove("hidden");
        if (statsSection) statsSection.classList.remove("hidden");
      }
      return;
    }

    if (stageChanged && prevStageKey === "HOME") {
      triggerSmoothLeave(hubStage);
      triggerSmoothLeave(statsSection);
      if (detailStage) {
        cancelSmoothLeave(detailStage, false);
        detailStage.classList.remove("hidden");
      }
      window.scrollTo({ top: 0, behavior: "instant" });
      triggerSmoothEnter(detailStage, "ui-view-enter");
    } else if (stageChanged) {
      cancelSmoothLeave(hubStage, true);
      cancelSmoothLeave(statsSection, true);
      if (detailStage) {
        cancelSmoothLeave(detailStage, false);
        detailStage.classList.remove("hidden");
      }
      triggerSmoothEnter(document.getElementById("catalog-section"), "ui-view-enter");
    } else {
      cancelSmoothLeave(hubStage, true);
      cancelSmoothLeave(statsSection, true);
      if (detailStage) {
        cancelSmoothLeave(detailStage, false);
        detailStage.classList.remove("hidden");
      }
    }

    const pillarId = state.portalPillar;
    const subKey =
      nextStageKey +
      "|" +
      (state.portalCompMode || "") +
      "|" +
      (state.portalCategory || "") +
      "|" +
      (state.portalGroupFilter || "");
    const subChanged =
      !stageChanged && state._lastPortalSubKey !== undefined && state._lastPortalSubKey !== subKey;
    state._lastPortalSubKey = subKey;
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
        (pillarId === "REVIEW"
          ? "banner-review"
          : pillarId === "QBANK"
          ? "banner-qbank"
          : "banner-competition");
    }
    const kickerEl = document.getElementById("portal-detail-kicker");
    const titleEl = document.getElementById("portal-detail-title");
    const subEl = document.getElementById("portal-detail-subtitle");
    if (kickerEl) kickerEl.textContent = pMeta.kicker || "";
    if (titleEl) titleEl.textContent = pMeta.title || "ชุดข้อสอบ";
    if (subEl) subEl.textContent = pMeta.subtitle || "";

    const compChooserEl = document.getElementById("portal-comp-chooser");
    const compSwitchEl = document.getElementById("portal-comp-mode-switch");
    const compSortBarEl = document.getElementById("portal-comp-sort-bar");
    const subTabsEl = document.getElementById("portal-sub-tabs");
    const searchWrap = document.getElementById("portal-topic-search-wrap");
    const searchInput = document.getElementById("portal-topic-search");
    const groupChipsEl = document.getElementById("portal-group-chips");
    const grid = document.getElementById("exam-sets-grid");
    const groupFilter = state.portalGroupFilter || "ALL";
    const cat = state.portalCategory || "ALEVEL";
    const qStr = String(state.portalTopicSearch || "").trim().toLowerCase();
    const hasCompTopicApi = isApiVersionAtLeast(state.apiVersion, 3, 13);
    let filtered = [];
    let compTopicSourceEmpty = false;

    const animateCatalogBodyIfNeeded = function () {
      if (!subChanged) return;
      if (compChooserEl && !compChooserEl.classList.contains("hidden")) {
        triggerSmoothEnter(compChooserEl, "ui-fade-in");
      } else if (grid && !grid.classList.contains("hidden")) {
        triggerSmoothEnter(grid, "ui-fade-in");
      }
    };

    if (pillarId === "QBANK") {
      if (compChooserEl) compChooserEl.classList.add("hidden");
      if (compSwitchEl) compSwitchEl.classList.add("hidden");
      if (compSortBarEl) compSortBarEl.classList.add("hidden");
      if (subTabsEl) {
        subTabsEl.classList.add("hidden");
        subTabsEl.innerHTML = "";
      }
      if (searchWrap) searchWrap.classList.remove("hidden");
      if (searchInput && searchInput.value !== (state.portalTopicSearch || "")) {
        searchInput.value = state.portalTopicSearch || "";
      }
      if (groupChipsEl) {
        groupChipsEl.classList.remove("hidden");
        const qGroupDefs = [
          { val: "ALL", label: "ทุกกลุ่มสาระ (20 บท + 2 เสริม)" },
          { val: "1", label: "1. กลศาสตร์" },
          { val: "2", label: "2. คลื่นและแสง" },
          { val: "3", label: "3. ไฟฟ้าและแม่เหล็ก" },
          { val: "4", label: "4. ความร้อนและสสาร" },
          { val: "5", label: "5. ฟิสิกส์แผนใหม่" },
        ];
        groupChipsEl.innerHTML = qGroupDefs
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
      }
      if (grid) {
        grid.classList.remove("hidden");
        if (window.QBankModule && typeof window.QBankModule.renderChapterCatalog === "function") {
          window.QBankModule.renderChapterCatalog(grid, groupFilter, qStr);
        }
      }
      animateCatalogBodyIfNeeded();
      return;
    }

    if (pillarId === "REVIEW") {
      if (compChooserEl) compChooserEl.classList.add("hidden");
      if (compSwitchEl) compSwitchEl.classList.add("hidden");
      if (compSortBarEl) compSortBarEl.classList.add("hidden");
      if (grid) grid.classList.remove("hidden");
      const pillarCats = ["LESSON", "MIDTERM", "FINAL"];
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
      const compTopicSets = Array.isArray(state.competitionTopicSets) ? state.competitionTopicSets : [];
      const compYearSets = sets.filter(function (s) {
        return (
          (s.category === "ALEVEL" || s.category === "SAMAN" || s.category === "COMPETITION") &&
          (state.isAdmin || s.status !== "HIDDEN")
        );
      });
      const compMode =
        state.portalCompMode === "BY_TOPIC" || state.portalCompMode === "BY_YEAR"
          ? state.portalCompMode
          : "CHOOSE";

      if (compMode === "CHOOSE") {
        const topicQCount = compTopicSets.reduce(function (acc, s) {
          return acc + Number(s.questionCount || 0);
        }, 0);
        const yearReadySets = compYearSets.filter(function (s) {
          return s.status === "OPEN" && Number(s.questionCount || 0) > 0;
        });
        const yearQCount = yearReadySets.reduce(function (acc, s) {
          return acc + Number(s.questionCount || 0);
        }, 0);
        const topicMetaEl = document.getElementById("comp-chooser-topic-meta");
        const yearMetaEl = document.getElementById("comp-chooser-year-meta");
        if (topicMetaEl) {
          topicMetaEl.textContent =
            compTopicSets.length > 0
              ? compTopicSets.length + " เรื่อง • " + topicQCount + " ข้อ"
              : !hasCompTopicApi && state.apiVersion
              ? "รออัปเดตหลังบ้าน v3.14"
              : "20 บท + นอกหลักสูตร";
        }
        if (yearMetaEl) {
          yearMetaEl.textContent =
            yearReadySets.length > 0
              ? yearReadySets.length + " ชุด • " + yearQCount + " ข้อ"
              : compYearSets.length + " ชุด";
        }
        if (compChooserEl) compChooserEl.classList.remove("hidden");
        if (compSwitchEl) compSwitchEl.classList.add("hidden");
        if (compSortBarEl) compSortBarEl.classList.add("hidden");
        if (subTabsEl) {
          subTabsEl.classList.add("hidden");
          subTabsEl.innerHTML = "";
        }
        if (searchWrap) searchWrap.classList.add("hidden");
        if (groupChipsEl) {
          groupChipsEl.classList.add("hidden");
          groupChipsEl.innerHTML = "";
        }
        if (grid) {
          grid.classList.add("hidden");
          grid.innerHTML = "";
        }
        animateCatalogBodyIfNeeded();
        return;
      }

      if (compChooserEl) compChooserEl.classList.add("hidden");
      if (compSwitchEl) {
        compSwitchEl.classList.remove("hidden");
        compSwitchEl.querySelectorAll("[data-comp-mode]").forEach(function (btn) {
          btn.classList.toggle("active", btn.getAttribute("data-comp-mode") === compMode);
        });
      }
      if (grid) grid.classList.remove("hidden");

      if (compMode === "BY_TOPIC") {
        const curTopicSort = normalizeTopicSortOrder(state.portalCompSort);
        if (compSortBarEl) {
          compSortBarEl.classList.remove("hidden");
          compSortBarEl.querySelectorAll("[data-comp-sort]").forEach(function (btn) {
            btn.classList.toggle("active", btn.getAttribute("data-comp-sort") === curTopicSort);
          });
        }
        if (subTabsEl) {
          subTabsEl.classList.add("hidden");
          subTabsEl.innerHTML = "";
        }
        let topicFiltered = compTopicSets.slice();
        compTopicSourceEmpty = compTopicSets.length === 0;

        const gCounts = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6": 0 };
        compTopicSets.forEach(function (s) {
          const g = Number(s.groupNo || 0);
          if (g >= 1 && g <= 6) gCounts[String(g)]++;
        });
        if (groupChipsEl) {
          const showGroups = compTopicSets.length >= 4 || groupFilter !== "ALL";
          groupChipsEl.classList.toggle("hidden", !showGroups);
          if (showGroups) {
            const groupDefs = [
              { val: "ALL", label: "ทุกเรื่อง (" + compTopicSets.length + ")" },
              { val: "1", label: "1. กลศาสตร์ (" + gCounts["1"] + ")" },
              { val: "2", label: "2. คลื่นและแสง (" + gCounts["2"] + ")" },
              { val: "3", label: "3. ไฟฟ้าและแม่เหล็ก (" + gCounts["3"] + ")" },
              { val: "4", label: "4. ความร้อนและสสาร (" + gCounts["4"] + ")" },
              { val: "5", label: "5. ฟิสิกส์แผนใหม่ (" + gCounts["5"] + ")" },
              { val: "6", label: "6. เสริมหลักสูตรเก่า (" + gCounts["6"] + ")" },
            ].filter(function (g) {
              return g.val === "ALL" || gCounts[g.val] > 0 || groupFilter === g.val;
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
          topicFiltered = topicFiltered.filter(function (s) {
            return String(Number(s.groupNo || 0)) === groupFilter;
          });
        }
        if (searchWrap) {
          const showSearch = compTopicSets.length >= 4 || Boolean(qStr);
          searchWrap.classList.toggle("hidden", !showSearch);
        }
        if (searchInput && searchInput.value !== (state.portalTopicSearch || "")) {
          searchInput.value = state.portalTopicSearch || "";
        }
        filtered = qStr
          ? topicFiltered.filter(function (s) {
              const hay = (
                String(s.title || "") +
                " " +
                String(s.subtitle || "") +
                " " +
                String(s.groupName || "")
              ).toLowerCase();
              return hay.indexOf(qStr) !== -1;
            })
          : topicFiltered;
      } else {
        if (compSortBarEl) compSortBarEl.classList.add("hidden");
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
    }

    if (!grid) return;

    if (compTopicSourceEmpty) {
      grid.innerHTML =
        '<div style="grid-column:1/-1; text-align:center; padding:32px 16px; color:var(--ink-muted); background:var(--bg-elevated); border-radius:12px;">' +
        (!hasCompTopicApi && state.apiVersion
          ? "กรุณาอัปเดตโค้ดหลังบ้าน Google Apps Script เป็นเวอร์ชัน 3.14-live-progress และ Deploy เวอร์ชันใหม่ เพื่อเปิดใช้งานหมวดข้อสอบแข่งขันแยกตามเรื่องเรียงปี"
          : "ยังไม่พบข้อสอบแข่งขันที่มีการจัดบทเรียนในชุดข้อสอบที่เปิดอยู่") +
        "</div>";
      return;
    }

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
        pillarId === "COMPETITION" && state.portalCompMode === "BY_TOPIC"
          ? qStr
            ? 'ไม่พบบทเรียนที่ตรงกับคำค้น "' + escapeHtml(state.portalTopicSearch.trim()) + '"'
            : "ไม่พบบทเรียนในกลุ่มสาระที่เลือก"
          : pillarId === "REVIEW"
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
        const hasPassed = Boolean(
          s.myPassed || (passThreshold > 0 && isDone && Number(s.myBestPercent || 0) >= passThreshold)
        );

        let statusPill = "";
        if (isActiveHere) {
          const pillTot = draftSummary && draftSummary.totalQuestions > 0 ? draftSummary.totalQuestions : drawnCount;
          if (draftSummary && draftSummary.checkedCount > 0) {
            statusPill =
              '<span class="set-status-pill active">⏳ ทำแล้ว ' +
              draftSummary.checkedCount +
              (pillTot > 0 ? "/" + pillTot : "") +
              " ข้อ</span>";
          } else {
            statusPill = '<span class="set-status-pill active">⏳ กำลังทำค้างอยู่</span>';
          }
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
        const bestMaxSc = s.myBestMaxScore !== undefined && s.myBestMaxScore !== null ? s.myBestMaxScore : s.maxScore;
        const bestPartialMeta =
          Number(s.myBestAttemptedCount || 0) > 0 &&
          Number(s.myBestTotalQuestions || 0) > 0 &&
          Number(s.myBestAttemptedCount) < Number(s.myBestTotalQuestions)
            ? " • ทำ " + s.myBestAttemptedCount + "/" + s.myBestTotalQuestions + " ข้อ"
            : "";
        if (isDone) {
          if (passThreshold > 0 && hasPassed) {
            scoreHtml =
              '<div class="set-my-score" style="color: hsl(152, 74%, 24%);">✓ ผ่านเกณฑ์ ' +
              passThreshold +
              "% • คะแนนสูงสุด: " +
              s.myBestScore +
              "/" +
              bestMaxSc +
              " (" +
              Number(s.myBestPercent || 0).toFixed(1) +
              "%)" +
              escapeHtml(bestPartialMeta) +
              "</div>";
          } else if (passThreshold > 0) {
            scoreHtml =
              '<div class="set-my-score" style="color: hsl(32, 86%, 30%);">↻ คะแนนสูงสุด: ' +
              s.myBestScore +
              "/" +
              bestMaxSc +
              " (" +
              Number(s.myBestPercent || 0).toFixed(1) +
              "%) • เกณฑ์ผ่าน " +
              passThreshold +
              "%" +
              escapeHtml(bestPartialMeta) +
              "</div>";
          } else {
            scoreHtml =
              '<div class="set-my-score">คะแนนสูงสุดของคุณ: ' +
              s.myBestScore +
              "/" +
              bestMaxSc +
              " (" +
              Number(s.myBestPercent || 0).toFixed(1) +
              "%)" +
              escapeHtml(bestPartialMeta) +
              "</div>";
          }
        } else if (isComing && s.notes) {
          scoreHtml =
            '<div style="font-size:12px; color:var(--ink-muted);">' + escapeHtml(s.notes) + "</div>";
        }

        if (isActiveHere && draftSummary) {
          const draftTot = draftSummary.totalQuestions > 0 ? draftSummary.totalQuestions : drawnCount;
          if (draftSummary.checkedCount > 0) {
            scoreHtml +=
              '<div class="set-live-progress-box">📊 ผลที่ตรวจแล้ว: ถูก ' +
              draftSummary.correctCount +
              "/" +
              draftSummary.checkedCount +
              " ข้อ • " +
              draftSummary.totalScore +
              "/" +
              draftSummary.checkedMaxScore +
              " คะแนน (" +
              Number(draftSummary.scorePercent || 0).toFixed(1) +
              "%)</div>";
          } else {
            scoreHtml +=
              '<div style="font-size:12px; color:var(--brand-navy); font-weight:600;">💾 บันทึกร่างค้างไว้: ตอบแล้ว ' +
              draftSummary.answeredCount +
              (draftTot > 0 ? "/" + draftTot : "") +
              " ข้อ</div>";
          }
        }

        const isCompTopicCard = s.category === "COMP_TOPIC";
        const activeTopicSort = normalizeTopicSortOrder(state.portalCompSort);
        const sortModeChip = isCompTopicCard
          ? '<span class="set-meta-chip">' +
            (activeTopicSort === "OLDEST_FIRST" ? "↑ เรียงปีเก่า → ใหม่" : "↓ เรียงปีใหม่ → เก่า") +
            "</span>"
          : "";

        let btnLabel = isDone ? "ทำซ้ำอีกครั้ง" : isCompTopicCard ? "เริ่มฝึกทำบทนี้" : "เริ่มทำข้อสอบ";
        let btnClass = isDone ? "btn btn-secondary" : "btn btn-primary";
        let disabledAttr = "";

        if (isRandomSet) {
          if (isDone && passThreshold > 0 && !hasPassed) {
            btnLabel = "สุ่มทำรอบใหม่";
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
          const dChk = draftSummary ? draftSummary.checkedCount : 0;
          const dTot = draftSummary && draftSummary.totalQuestions > 0 ? draftSummary.totalQuestions : drawnCount;
          if (dChk > 0) {
            btnLabel =
              dTot > 0
                ? "ทำต่อทันที (ตรวจแล้ว " + dChk + "/" + dTot + " ข้อ)"
                : "ทำต่อทันที (ตรวจแล้ว " + dChk + " ข้อ)";
          } else {
            btnLabel =
              dTot > 0
                ? "ทำต่อทันที (ตอบแล้ว " + dAns + "/" + dTot + " ข้อ)"
                : "ทำต่อทันที (ตอบแล้ว " + dAns + " ข้อ)";
          }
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
          sortModeChip +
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
          (isActiveHere && activeForSet && activeForSet.attemptId && draftSummary && draftSummary.checkedCount > 0
            ? '<button type="button" class="btn btn-secondary btn-sm btn-review-partial-set" style="width:100%;" data-review-att-id="' +
              escapeHtml(activeForSet.attemptId) +
              '">ดูผล &amp; เฉลยที่ทำแล้ว (' +
              draftSummary.checkedCount +
              " ข้อ)</button>"
            : "") +
          (state.isAdmin && !s.isVirtualTopic && !isCompTopicCard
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

    grid.querySelectorAll(".btn-review-partial-set").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.review.returnView = "view-portal";
        loadPastAttemptReview(btn.getAttribute("data-review-att-id") || "");
      });
    });

    grid.querySelectorAll(".btn-portal-vis-toggle").forEach(function (btn) {
      btn.addEventListener("click", function () {
        toggleExamSetVisibility(btn.getAttribute("data-toggle-vis-set-id"), btn);
      });
    });

    animateCatalogBodyIfNeeded();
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
      const isInProgress = att.status === "IN_PROGRESS";
      const isPartialAttempt = Boolean(att.isPartialAttempt);
      const attemptedCnt = Number(att.attemptedCount !== undefined ? att.attemptedCount : att.checkedCount || 0);
      const totalQ = Number(att.totalQuestions || 0);
      const correctCnt = Number(att.correctCount || 0);

      let statusBadge = "";
      if (isInProgress) {
        statusBadge =
          '<span class="status-badge inprogress-scored" style="font-size:11.5px;">⏳ กำลังทำ (' +
          attemptedCnt +
          (totalQ > 0 ? "/" + totalQ : "") +
          " ข้อ)</span>";
      } else if (att.status === "TIMEOUT_SUBMITTED") {
        statusBadge = '<span style="font-size:12px; color: var(--status-warn); font-weight:600;">(ครบเวลา)</span>';
      } else if (isPartialAttempt && totalQ > 0) {
        statusBadge =
          '<span style="font-size:12px; color: var(--brand-blue); font-weight:600;">(ทำ ' +
          attemptedCnt +
          "/" +
          totalQ +
          " ข้อ)</span>";
      }

      const maxSc = att.maxScore !== undefined && att.maxScore !== null ? Number(att.maxScore) : 100;
      const pct = Number(att.scorePercent !== undefined ? att.scorePercent : (maxSc > 0 ? (att.totalScore * 100) / maxSc : 0));

      const partDetails = [];
      if (Number(att.mcMaxScore || 0) > 0 || Number(att.numMaxScore || 0) === 0) {
        partDetails.push("ปรนัย " + att.mcScore + "/" + (att.mcMaxScore !== undefined ? att.mcMaxScore : maxSc));
      }
      if (Number(att.numMaxScore || 0) > 0) {
        partDetails.push("เติมคำ " + att.numScore + "/" + att.numMaxScore);
      }
      partDetails.push("คิดเป็น " + pct.toFixed(1) + "%");

      const metaLine = isInProgress
        ? "ตรวจล่าสุด " +
          (att.lastCheckedAt || att.submittedAt || "—") +
          " • ถูก " +
          correctCnt +
          "/" +
          attemptedCnt +
          " ข้อ" +
          (totalQ > 0 ? " (จากทั้งหมด " + totalQ + " ข้อ)" : "")
        : "ส่งเมื่อ " +
          att.submittedAt +
          " • เวลาที่ใช้ " +
          att.durationDisplay +
          (isPartialAttempt && totalQ > 0 ? " • ทำ " + attemptedCnt + "/" + totalQ + " ข้อ (ถูก " + correctCnt + " ข้อ)" : "");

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
        '<div style="font-size:13px; color: var(--ink-secondary); margin-top:4px;">' +
        escapeHtml(metaLine) +
        "</div>" +
        '<div style="font-size:12.5px; color: var(--ink-muted); margin-top:4px;">' +
        escapeHtml(partDetails.join(" • ")) +
        "</div>" +
        "</div>" +
        '<div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; justify-content:flex-end;">' +
        '<div class="attempt-score-badge">' +
        att.totalScore +
        '<span style="font-size:13px; font-weight:500; color:var(--ink-muted);">/' +
        maxSc +
        "</span></div>" +
        (isInProgress && att.isResumable
          ? '<button type="button" class="btn btn-primary btn-sm btn-resume-history" data-resume-set-id="' +
            escapeHtml(att.setId || "") +
            '">ทำต่อ</button>'
          : "") +
        '<button type="button" class="btn btn-secondary btn-sm btn-open-review" data-attempt-id="' +
        escapeHtml(att.attemptId) +
        '">' +
        (isInProgress ? "ดูผลที่ทำแล้ว" : "ดูใบตรวจ &amp; ภาพเฉลย") +
        "</button>" +
        "</div>" +
        "</div>";
    });
    container.innerHTML = html;

    container.querySelectorAll(".btn-resume-history").forEach(function (btn) {
      btn.addEventListener("click", function () {
        startOrResumeExam(btn.getAttribute("data-resume-set-id") || "", false);
      });
    });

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

    const isCompTopic = /^COMP_CH\d{1,2}$/i.test(String(targetSetId || "").trim());

    try {
      const res = await callApi("startExam", {
        sessionToken: state.sessionToken,
        setId: targetSetId,
        forceNew: Boolean(forceNew),
        sortOrder: isCompTopic ? normalizeTopicSortOrder(state.portalCompSort) : "",
      });
      state.admin.loaded = false;
      launchExamSession({
        isDemo: false,
        attemptId: res.attemptId,
        setId: res.setId || targetSetId,
        setTitle: res.setTitle || getExamSetLabel(targetSetId),
        category: res.category || "ALEVEL",
        sortOrder:
          res.sortOrder || (isCompTopic ? normalizeTopicSortOrder(state.portalCompSort) : ""),
        sampleCount: Number(res.sampleCount || 0),
        passScorePercent: Number(res.passScorePercent || 0),
        draftState: res.draftState || null,
        checkedResults: res.checkedResults || {},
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
    state.exam.sortOrder = isCompetitionTopicExam()
      ? normalizeTopicSortOrder(opts.sortOrder || state.portalCompSort)
      : "";
    state.exam.sampleCount = Number(opts.sampleCount || 0);
    state.exam.passScorePercent = Number(opts.passScorePercent || 0);
    state.exam.draftDirty = false;
    state.exam.checkedResults = {};
    state.exam.solutionOpen = {};
    state.exam.solutionImages = {};
    if (state.exam.prefetchTimer) {
      clearTimeout(state.exam.prefetchTimer);
      state.exam.prefetchTimer = null;
    }
    state.exam.solutionLoading = {};
    state.exam.prefetched = {};
    state.exam.prefetchInFlight = {};
    state.exam.pendingChecks = loadPendingCheckQueue(opts.attemptId);
    state.exam.syncingChecks = {};
    state.exam.checkingQuestionId = "";
    state.exam.questions = opts.questions || [];
    state.exam.currentIndex = 0;
    state.exam.answers = {};
    state.exam.flags = {};
    state.exam.visited = {};
    state.exam.durationLimitSeconds = durLimit;
    state.exam.isUntimed = isUntimed;
    state.exam.timerEnabled = true;
    state.exam.timerPausedAtMs = 0;
    state.exam.questionTimes = {};
    state.exam.lastTickMs = Date.now();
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
          if (isCompetitionTopicExam() && parsed.sortOrder) {
            const parsedSort = normalizeTopicSortOrder(parsed.sortOrder);
            if (parsedSort !== state.exam.sortOrder) {
              sortExamQuestionsByYearInPlace(parsedSort);
            }
          }
          state.exam.answers = parsed.answers || {};
          state.exam.flags = parsed.flags || {};
          state.exam.visited = parsed.visited || {};
          if (localParsed && localParsed.questionTimes && typeof localParsed.questionTimes === "object") {
            state.exam.questionTimes = Object.assign({}, localParsed.questionTimes);
          }
          if (localParsed && typeof localParsed.timerEnabled === "boolean" && canToggleExamTimerMode()) {
            state.exam.timerEnabled = localParsed.timerEnabled;
            if (!state.exam.timerEnabled) {
              state.exam.timerPausedAtMs = Date.now();
            }
          }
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

    if (opts.checkedResults && typeof opts.checkedResults === "object" && isInstantReviewExam()) {
      Object.keys(opts.checkedResults).forEach(function (qid) {
        const entry = opts.checkedResults[qid];
        if (entry && typeof entry === "object") {
          state.exam.checkedResults[qid] = entry;
          if (entry.studentAnswer !== undefined && entry.studentAnswer !== null) {
            state.exam.answers[qid] = String(entry.studentAnswer);
          }
        }
      });
    }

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

    const isRev = isInstantReviewExam();
    syncInstantReviewBannerUi();
    syncTimerToggleButtonUi();
    ["side", "mob"].forEach(function (prefix) {
      const stdLeg = document.getElementById(prefix + "-palette-legend-std");
      const revLeg = document.getElementById(prefix + "-palette-legend-review");
      if (stdLeg) stdLeg.classList.toggle("hidden", isRev);
      if (revLeg) revLeg.classList.toggle("hidden", !isRev);
    });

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
          sortOrder: state.exam.sortOrder || "",
          questionTimes: state.exam.questionTimes || {},
          timerEnabled: state.exam.timerEnabled !== false,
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

  async function flushExamDraftToServer(force, includePortalUpdate) {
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
      sortOrder: state.exam.sortOrder || "",
      includePortalUpdate: Boolean(includePortalUpdate),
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
    let checkedCount = 0;
    let correctCount = 0;
    const totalQuestions = (state.exam.questions || []).length;

    try {
      if (!state.exam.isDemo && state.exam.attemptId) {
        persistLocalExamProgress();
        const saveRes = await flushExamDraftToServer(true, true);

        const answersObj = state.exam.answers || {};
        Object.keys(answersObj).forEach(function (k) {
          if (hasAnyQuestionAnswer(answersObj[k])) answeredCount++;
        });

        const isRev = isInstantReviewExam();
        let wrongCount = 0;
        let mcScore = 0;
        let numScore = 0;
        let mcMaxScore = 0;
        let numMaxScore = 0;
        let totalScore = 0;
        let checkedMaxScore = 0;
        const checkedQuestionsMap = {};
        if (isRev) {
          (state.exam.questions || []).forEach(function (q) {
            const chk = getCheckedQuestionResult(q.questionId);
            if (chk) {
              checkedCount++;
              const scEarned = Number(chk.scoreEarned || 0);
              const qMax = Number(chk.maxScore || 0);
              if (chk.isCorrect) correctCount++;
              else wrongCount++;
              if (q.questionType === "NUM") {
                numScore += scEarned;
                numMaxScore += qMax;
              } else {
                mcScore += scEarned;
                mcMaxScore += qMax;
              }
              totalScore += scEarned;
              checkedMaxScore += qMax;
              checkedQuestionsMap[q.questionId] = {
                answer: chk.studentAnswer !== undefined ? String(chk.studentAnswer) : String(answersObj[q.questionId] || ""),
                isCorrect: Boolean(chk.isCorrect),
                scoreEarned: scEarned,
                maxScore: qMax,
                questionType: q.questionType || "MC",
              };
            }
          });
        }
        mcScore = Math.round(mcScore * 100) / 100;
        numScore = Math.round(numScore * 100) / 100;
        mcMaxScore = Math.round(mcMaxScore * 100) / 100;
        numMaxScore = Math.round(numMaxScore * 100) / 100;
        totalScore = Math.round(totalScore * 100) / 100;
        checkedMaxScore = Math.round(checkedMaxScore * 100) / 100;
        const livePct = checkedMaxScore > 0 ? Math.round((totalScore * 1000) / checkedMaxScore) / 10 : 0;

        if (saveRes && saveRes.portalUpdate) {
          applyPortalPayload(saveRes.portalUpdate);
        } else {
          const setId = state.exam.setId || "";
          const remSec = state.exam.isUntimed
            ? 0
            : Math.max(0, Math.ceil((state.exam.deadlineMs - Date.now()) / 1000));
          const prevAtt =
            (setId && state.activeAttemptsBySet && state.activeAttemptsBySet[setId]) ||
            (state.activeAttempts || []).find(function (a) {
              return a.attemptId === state.exam.attemptId;
            }) ||
            {};
          const prevCheckedMap =
            prevAtt.draftState && prevAtt.draftState.checkedQuestions && typeof prevAtt.draftState.checkedQuestions === "object"
              ? prevAtt.draftState.checkedQuestions
              : undefined;
          const draftSnapshot = {
            answers: Object.assign({}, state.exam.answers || {}),
            flags: Object.assign({}, state.exam.flags || {}),
            visited: Object.assign({}, state.exam.visited || {}),
            currentIndex: Number(state.exam.currentIndex || 0),
            sortOrder: state.exam.sortOrder || "",
            savedAt: Date.now(),
          };
          if (Object.keys(checkedQuestionsMap).length > 0) {
            draftSnapshot.checkedQuestions = checkedQuestionsMap;
          } else if (prevCheckedMap) {
            draftSnapshot.checkedQuestions = prevCheckedMap;
          }
          const updatedAtt = Object.assign({}, prevAtt, {
            attemptId: state.exam.attemptId,
            setId: setId,
            setTitle: state.exam.setTitle || prevAtt.setTitle || getExamSetLabel(setId),
            category: state.exam.category || prevAtt.category || "ALEVEL",
            sortOrder: state.exam.sortOrder || prevAtt.sortOrder || "",
            isUntimed: Boolean(state.exam.isUntimed),
            remainingSeconds: remSec,
            totalQuestions: totalQuestions,
            answeredCount: Math.max(answeredCount, checkedCount),
            hasPartialProgress: checkedCount > 0 || Boolean(prevAtt.hasPartialProgress),
            checkedCount: checkedCount > 0 ? checkedCount : Number(prevAtt.checkedCount || 0),
            correctCount: checkedCount > 0 ? correctCount : Number(prevAtt.correctCount || 0),
            wrongCount: checkedCount > 0 ? wrongCount : Number(prevAtt.wrongCount || 0),
            mcScore: checkedCount > 0 ? mcScore : Number(prevAtt.mcScore || 0),
            numScore: checkedCount > 0 ? numScore : Number(prevAtt.numScore || 0),
            mcMaxScore: checkedCount > 0 ? mcMaxScore : Number(prevAtt.mcMaxScore || 0),
            numMaxScore: checkedCount > 0 ? numMaxScore : Number(prevAtt.numMaxScore || 0),
            totalScore: checkedCount > 0 ? totalScore : Number(prevAtt.totalScore || 0),
            maxScore: checkedCount > 0 ? checkedMaxScore : Number(prevAtt.maxScore || 0),
            scorePercent: checkedCount > 0 ? livePct : Number(prevAtt.scorePercent || 0),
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
    } else if (checkedCount > 0) {
      showToast(
        "บันทึกความคืบหน้าแล้ว (ตรวจแล้ว " +
          checkedCount +
          "/" +
          totalQuestions +
          " ข้อ • ถูก " +
          correctCount +
          "/" +
          checkedCount +
          " ข้อ) สามารถกลับมาทำต่อได้ทุกเมื่อ"
      );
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

  function canToggleExamTimerMode() {
    // ล็อกบังคับจับเวลาเฉพาะชุดที่ครูกำหนดบังคับเวลาจำกัดไว้เท่านั้น
    const cat = String(state.exam.category || "").toUpperCase();
    if (cat === "REMEDIAL" && !state.exam.isUntimed && Number(state.exam.durationLimitSeconds || 0) > 0) {
      return false;
    }
    return true;
  }

  function formatClockDuration(totalSec) {
    const sec = Math.max(0, Math.floor(Number(totalSec || 0)));
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const rem = sec % 60;
    if (hrs > 0) {
      return String(hrs) + ":" + String(mins).padStart(2, "0") + ":" + String(rem).padStart(2, "0");
    }
    return String(mins).padStart(2, "0") + ":" + String(rem).padStart(2, "0");
  }

  function syncTimerToggleButtonUi() {
    const btn = document.getElementById("btn-toggle-timer-mode");
    const totalBox = document.getElementById("exam-timer-box");
    const qBox = document.getElementById("exam-q-timer-box");
    const canToggle = canToggleExamTimerMode();
    if (!canToggle) {
      state.exam.timerEnabled = true;
    }
    const isOn = state.exam.timerEnabled !== false;
    if (btn) {
      btn.classList.toggle("hidden", !canToggle);
      btn.classList.toggle("is-off", !isOn);
      btn.textContent = isOn ? "⏱ จับเวลา" : "∞ ไม่จับเวลา";
      btn.setAttribute("aria-pressed", isOn ? "true" : "false");
    }
    if (totalBox) totalBox.classList.toggle("timer-paused", !isOn);
    if (qBox) qBox.classList.toggle("timer-paused", !isOn);
  }

  function toggleExamTimerMode() {
    if (!canToggleExamTimerMode()) {
      showToast("ชุดข้อสอบนี้กำหนดเวลาจำกัด ไม่สามารถปิดการจับเวลาได้", "warn", 3500);
      return;
    }
    const now = Date.now();
    if (state.exam.timerEnabled !== false) {
      state.exam.timerEnabled = false;
      state.exam.timerPausedAtMs = now;
      showToast("สลับเป็นโหมดไม่จับเวลาแล้ว (หยุดนับเวลาชั่วคราว)", "ok", 2500);
    } else {
      const pausedMs = state.exam.timerPausedAtMs > 0 ? Math.max(0, now - state.exam.timerPausedAtMs) : 0;
      if (state.exam.deadlineMs > 0) {
        state.exam.deadlineMs += pausedMs;
      }
      if (state.exam.startedAtMs > 0) {
        state.exam.startedAtMs += pausedMs;
      }
      state.exam.timerEnabled = true;
      state.exam.timerPausedAtMs = 0;
      state.exam.lastTickMs = now;
      showToast("เปิดการจับเวลาต่อแล้ว", "ok", 2200);
    }
    syncTimerToggleButtonUi();
    updateExamTimerTick();
    persistLocalExamProgress();
  }

  function updateQuestionTimerDisplay() {
    const qDisplay = document.getElementById("exam-q-timer-display");
    const qBox = document.getElementById("exam-q-timer-box");
    const qs = state.exam.questions;
    const q = qs && qs[state.exam.currentIndex];
    const qid = q ? q.questionId : "";
    const isOn = state.exam.timerEnabled !== false;

    if (!isOn) {
      if (qDisplay) qDisplay.textContent = "—";
      if (qBox) qBox.classList.remove("is-frozen");
      return;
    }

    const sec = qid && state.exam.questionTimes ? Number(state.exam.questionTimes[qid] || 0) : 0;
    const isFrozen = Boolean(qid && isInstantReviewExam() && getCheckedQuestionResult(qid));
    if (qDisplay) qDisplay.textContent = formatClockDuration(sec);
    if (qBox) qBox.classList.toggle("is-frozen", isFrozen);
  }

  function updateExamTimerTick() {
    const display = document.getElementById("exam-timer-display");
    const box = document.getElementById("exam-timer-box");
    const now = Date.now();
    const prevTick = state.exam.lastTickMs || now;
    const dtSec = Math.min(5, Math.max(0, (now - prevTick) / 1000));
    state.exam.lastTickMs = now;

    if (state.exam.timerEnabled === false) {
      if (display) display.textContent = "ปิดอยู่";
      if (box) {
        box.classList.add("timer-paused");
        box.classList.remove("warn-5", "warn-15", "untimed");
      }
      updateQuestionTimerDisplay();
      return;
    }

    // สะสมเวลาเฉพาะข้อปัจจุบัน (หยุดนับเมื่อกดตรวจคำตอบข้อนั้นแล้ว)
    const qs = state.exam.questions;
    const curQ = qs && qs[state.exam.currentIndex];
    if (curQ && curQ.questionId) {
      if (!state.exam.questionTimes || typeof state.exam.questionTimes !== "object") {
        state.exam.questionTimes = {};
      }
      const alreadyChecked = isInstantReviewExam() && Boolean(getCheckedQuestionResult(curQ.questionId));
      if (!alreadyChecked && dtSec > 0) {
        state.exam.questionTimes[curQ.questionId] =
          Number(state.exam.questionTimes[curQ.questionId] || 0) + dtSec;
      }
    }
    updateQuestionTimerDisplay();

    if (state.exam.isUntimed) {
      const elapsedSec = Math.max(0, Math.floor((now - state.exam.startedAtMs) / 1000));
      if (display) display.textContent = formatClockDuration(elapsedSec);
      if (box) {
        box.classList.add("untimed");
        box.classList.remove("warn-5", "warn-15", "timer-paused");
      }
      return;
    }

    if (box) box.classList.remove("untimed", "timer-paused");
    const remSec = Math.max(0, Math.ceil((state.exam.deadlineMs - now) / 1000));
    if (display) display.textContent = formatClockDuration(remSec);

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

  function normalizeTopicSortOrder(val) {
    return String(val || "").trim().toUpperCase() === "OLDEST_FIRST"
      ? "OLDEST_FIRST"
      : "NEWEST_FIRST";
  }

  function isInstantReviewCategory(category) {
    const cat = String(category || "").trim().toUpperCase();
    return (
      cat === "LESSON" ||
      cat === "MIDTERM" ||
      cat === "FINAL" ||
      cat === "ALEVEL" ||
      cat === "SAMAN" ||
      cat === "COMPETITION" ||
      cat === "COMP_TOPIC"
    );
  }

  function isInstantReviewExam() {
    return Boolean(!state.exam.isDemo && isInstantReviewCategory(state.exam.category));
  }

  function isCompetitionTopicExam() {
    return Boolean(
      !state.exam.isDemo &&
        String(state.exam.category || "").trim().toUpperCase() === "COMP_TOPIC"
    );
  }

  function sortExamQuestionsByYearInPlace(sortOrder) {
    const normSort = normalizeTopicSortOrder(sortOrder);
    const dir = normSort === "OLDEST_FIRST" ? 1 : -1;
    const list = Array.isArray(state.exam.questions) ? state.exam.questions.slice() : [];
    list.sort(function (a, b) {
      const ya = Number((a && a.yearBE) || 0);
      const yb = Number((b && b.yearBE) || 0);
      if (ya !== yb) return (ya - yb) * dir;
      const oa = Number((a && a.questionOrder) || 0);
      const ob = Number((b && b.questionOrder) || 0);
      if (oa !== ob) return oa - ob;
      return String((a && a.questionId) || "").localeCompare(String((b && b.questionId) || ""));
    });
    for (let i = 0; i < list.length; i++) {
      list[i].seqNo = i + 1;
    }
    state.exam.questions = list;
    state.exam.sortOrder = normSort;
  }

  function syncExamSortControlsUi() {
    const ctrl = document.getElementById("exam-topic-sort-controls");
    if (!ctrl) return;
    const isTopic = isCompetitionTopicExam();
    ctrl.classList.toggle("hidden", !isTopic);
    if (!isTopic) return;
    const curSort = normalizeTopicSortOrder(state.exam.sortOrder || state.portalCompSort);
    ctrl.querySelectorAll("[data-exam-sort]").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-exam-sort") === curSort);
    });
  }

  function syncInstantReviewBannerUi() {
    const isRev = isInstantReviewExam();
    const revBanner = document.getElementById("instant-review-banner");
    if (revBanner) revBanner.classList.toggle("hidden", !isRev);
    const bannerTextEl = document.getElementById("instant-review-banner-text");
    if (bannerTextEl && isRev) {
      if (isCompetitionTopicExam()) {
        bannerTextEl.innerHTML =
          "<strong>ข้อสอบแข่งขันแยกตามเรื่อง (เรียงตามปี):</strong> เลือกคำตอบแล้วกด <strong>ส่งคำตอบข้อนี้</strong> เพื่อรู้คะแนนและดูเฉลยละเอียดได้ทันที • สลับลำดับปีได้ตลอดโดยคำตอบยังอยู่ครบ";
      } else {
        const catUpper = String(state.exam.category || "").trim().toUpperCase();
        if (catUpper === "ALEVEL" || catUpper === "SAMAN" || catUpper === "COMPETITION") {
          bannerTextEl.innerHTML =
            "<strong>โหมดฝึกทำข้อสอบแข่งขัน:</strong> เลือกคำตอบแล้วกด <strong>ส่งคำตอบข้อนี้</strong> เพื่อรู้คะแนนทันทีและกดดูเฉลยละเอียดได้รายข้อ";
        } else {
          bannerTextEl.innerHTML =
            "<strong>โหมดทบทวนบทเรียน:</strong> เลือกคำตอบแล้วกด <strong>ส่งคำตอบข้อนี้</strong> เพื่อรู้คะแนนทันทีและกดดูเฉลยละเอียดได้รายข้อ";
        }
      }
    }
    syncExamSortControlsUi();
  }

  function switchLiveExamTopicSortOrder(nextOrder) {
    if (!isCompetitionTopicExam() || state.exam.isSubmitting) return;
    const normSort = normalizeTopicSortOrder(nextOrder);
    const curSort = normalizeTopicSortOrder(state.exam.sortOrder);
    if (normSort === curSort) return;
    sortExamQuestionsByYearInPlace(normSort);
    state.portalCompSort = normSort;
    state.exam.currentIndex = 0;
    if (state.exam.questions[0]) {
      if (!state.exam.visited) state.exam.visited = {};
      state.exam.visited[state.exam.questions[0].questionId] = true;
    }
    syncExamSortControlsUi();
    renderCurrentQuestion();
    renderExamPalettes();
    persistLocalExamProgress();
    flushExamDraftToServer(true);
    showToast(
      normSort === "OLDEST_FIRST"
        ? "สลับเรียงเป็น ↑ ปีเก่าสุด → ใหม่สุด แล้ว (คำตอบที่ทำไว้ยังอยู่ครบ)"
        : "สลับเรียงเป็น ↓ ปีใหม่สุด → เก่าสุด แล้ว (คำตอบที่ทำไว้ยังอยู่ครบ)",
      "ok",
      3200
    );
  }

  function getCheckedQuestionResult(questionId) {
    if (!isInstantReviewExam() || !questionId || !state.exam.checkedResults) return null;
    return state.exam.checkedResults[questionId] || null;
  }

  function isCurrentQuestionLocked() {
    const qs = state.exam.questions;
    const q = qs && qs[state.exam.currentIndex];
    return Boolean(q && getCheckedQuestionResult(q.questionId));
  }

  function renderCurrentQuestion() {
    const qs = state.exam.questions;
    if (!qs || qs.length === 0) return;
    const idx = state.exam.currentIndex;
    const q = qs[idx];
    if (!state.exam.visited) state.exam.visited = {};
    state.exam.visited[q.questionId] = true;
    const prevQId = state.exam._lastRenderedQId;
    state.exam._lastRenderedQId = q.questionId;
    if (prevQId && prevQId !== q.questionId) {
      triggerSmoothEnter(document.querySelector("#view-exam .question-sheet"), "ui-fade-in");
    }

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

    const sourcePill = document.getElementById("q-source-pill");
    if (sourcePill) {
      if (isCompetitionTopicExam()) {
        const srcName = q.sourceTitle || (q.yearBE ? "ข้อสอบปี " + q.yearBE : "");
        const origOrder = Number(q.questionOrder || 0);
        const srcTxt = srcName + (origOrder > 0 ? (srcName ? " • ข้อ " : "ข้อ ") + origOrder : "");
        sourcePill.textContent = srcTxt;
        sourcePill.classList.toggle("hidden", !srcTxt);
      } else {
        sourcePill.textContent = "";
        sourcePill.classList.add("hidden");
      }
    }
    const outScopePill = document.getElementById("q-outscope-pill");
    if (outScopePill) {
      const catUp = String(state.exam.category || "").trim().toUpperCase();
      const showOutScope = q.in2560Scope === false && (isCompetitionTopicExam() || catUp === "SAMAN");
      outScopePill.classList.toggle("hidden", !showOutScope);
    }
    syncExamSortControlsUi();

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
    clearSiblingImageErrorBox(figImg);
    const normQImg = normalizeClientImageUrl(q.questionImageUrl);
    if (normQImg) {
      q.questionImageUrl = normQImg;
      attachImageErrorFallback(figImg, normQImg, { lazy: false });
      figImg.src = normQImg;
      figBox.classList.remove("hidden");
    } else {
      figImg.onload = null;
      figImg.onerror = null;
      figImg.removeAttribute("src");
      figImg.classList.remove("hidden");
      figBox.classList.add("hidden");
    }

    const mcContainer = document.getElementById("q-mc-container");
    const numContainer = document.getElementById("q-num-container");
    const clearMcBtn = document.getElementById("btn-clear-mc");
    const isLocked = Boolean(getCheckedQuestionResult(q.questionId));

    if (q.questionType === "MC") {
      mcContainer.classList.remove("hidden");
      numContainer.classList.add("hidden");
      clearMcBtn.classList.toggle("hidden", isLocked);
      renderMcChoices(q);
    } else {
      mcContainer.classList.add("hidden");
      numContainer.classList.remove("hidden");
      clearMcBtn.classList.add("hidden");
      renderNumAnswerBox(q);
    }

    renderInstantReviewPanel(q);
    updateQuestionTimerDisplay();
    schedulePrefetchCurrentQuestion();

    document.getElementById("btn-prev-q").disabled = idx === 0;
    const nextBtn = document.getElementById("btn-next-q");
    if (idx === qs.length - 1) {
      nextBtn.textContent = "ตรวจทานเพื่อส่งข้อสอบ";
    } else {
      nextBtn.textContent = "ข้อถัดไป →";
    }

    updateProgressCounter();
    persistLocalExamProgress();
    if (window.QuestionDownloader && typeof window.QuestionDownloader.syncVisibility === "function") {
      window.QuestionDownloader.syncVisibility();
    }
  }

  function renderMcChoices(q) {
    const mcContainer = document.getElementById("q-mc-container");
    const checked = getCheckedQuestionResult(q.questionId);
    const solOpen = Boolean(checked && state.exam.solutionOpen && state.exam.solutionOpen[q.questionId]);
    const selectedVal = checked ? String(checked.studentAnswer || "") : state.exam.answers[q.questionId] || "";
    mcContainer.innerHTML = "";

    (q.choices || []).forEach(function (choiceText, cIdx) {
      const choiceKey = String(cIdx + 1);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-card" + (!checked && selectedVal === choiceKey ? " selected" : "");

      let tagText = "";
      if (checked) {
        const isPicked = choiceKey === String(checked.studentAnswer || "");
        const isRight = choiceKey === String(checked.correctAnswer || "");
        btn.classList.add("is-locked");
        btn.setAttribute("aria-disabled", "true");
        if (isPicked) {
          btn.classList.add(checked.isCorrect ? "is-checked-correct" : "is-checked-wrong");
          tagText = checked.isCorrect ? "✓ คำตอบของคุณ (ถูกต้อง)" : "✗ คำตอบที่คุณเลือก";
        } else if (solOpen && isRight) {
          btn.classList.add("is-checked-correct");
          tagText = "✓ คำตอบที่ถูกต้อง";
        }
      }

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
        cImg.alt = "ภาพตัวเลือก " + (cIdx + 1);
        cImg.className = "choice-img";
        attachImageErrorFallback(cImg, choiceImgUrl, { lazy: true });
        cImg.src = choiceImgUrl;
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

      if (tagText) {
        const tagSpan = document.createElement("span");
        tagSpan.className = "choice-check-tag";
        tagSpan.textContent = tagText;
        btn.appendChild(tagSpan);
      }

      btn.addEventListener("click", function () {
        if (getCheckedQuestionResult(q.questionId)) return;
        state.exam.answers[q.questionId] = choiceKey;
        renderMcChoices(q);
        renderExamPalettes();
        updateProgressCounter();
        persistLocalExamProgress();
      });

      mcContainer.appendChild(btn);
    });
  }

  function renderInstantReviewPanel(q) {
    const actionBar = document.getElementById("q-instant-action-bar");
    const feedbackCard = document.getElementById("q-instant-feedback");
    const checkBtn = document.getElementById("btn-check-question");
    const badgeEl = document.getElementById("q-instant-badge");
    const scoreTextEl = document.getElementById("q-instant-score-text");
    const toggleBtn = document.getElementById("btn-toggle-instant-solution");
    const solWrap = document.getElementById("q-instant-solution-wrap");

    if (!actionBar || !feedbackCard) return;

    if (!isInstantReviewExam() || !q) {
      actionBar.classList.add("hidden");
      feedbackCard.classList.add("hidden");
      if (solWrap) {
        solWrap.innerHTML = "";
        solWrap.classList.add("hidden");
      }
      return;
    }

    const checked = getCheckedQuestionResult(q.questionId);
    if (!checked) {
      actionBar.classList.remove("hidden");
      feedbackCard.classList.add("hidden");
      if (solWrap) {
        solWrap.innerHTML = "";
        solWrap.classList.add("hidden");
      }
      if (checkBtn) {
        const isBusy = state.exam.checkingQuestionId === q.questionId;
        checkBtn.disabled = isBusy;
        checkBtn.textContent = isBusy ? "กำลังตรวจคำตอบ..." : "✓ ส่งคำตอบข้อนี้ (ตรวจทันที)";
      }
      return;
    }

    actionBar.classList.add("hidden");
    feedbackCard.classList.remove("hidden");
    feedbackCard.classList.toggle("is-correct", Boolean(checked.isCorrect));
    feedbackCard.classList.toggle("is-wrong", !checked.isCorrect);

    const pts = Number(checked.maxScore || q.points || (q.questionType === "NUM" ? 5 : 3));
    const earned = Number(checked.scoreEarned || 0);
    if (badgeEl) {
      badgeEl.className = checked.isCorrect ? "review-badge-correct" : "review-badge-wrong";
      badgeEl.textContent = checked.isCorrect ? "✓ ตอบถูก" : "✗ ตอบผิด";
    }
    if (scoreTextEl) {
      let syncNote = "";
      if (checked.syncStatus === "pending") {
        syncNote = " • กำลังบันทึก...";
      } else if (checked.syncStatus === "error") {
        syncNote = " • รอเชื่อมต่อเพื่อบันทึกอีกครั้ง";
      } else if (checked.syncStatus === "saved") {
        syncNote = " • บันทึกแล้ว ✓";
      }
      scoreTextEl.textContent =
        (checked.isCorrect
          ? "ได้ +" + earned + " / " + pts + " คะแนน"
          : "ได้ 0 / " + pts + " คะแนน (กด “ดูเฉลยข้อนี้” เพื่อตรวจคำตอบที่ถูกและวิธีทำ)") +
        syncNote;
    }

    const isSolOpen = Boolean(state.exam.solutionOpen && state.exam.solutionOpen[q.questionId]);
    if (toggleBtn) {
      toggleBtn.textContent = isSolOpen ? "▲ ซ่อนเฉลยข้อนี้" : "📖 ดูเฉลยข้อนี้";
    }

    if (!solWrap) return;
    solWrap.innerHTML = "";
    solWrap.classList.toggle("hidden", !isSolOpen);
    if (!isSolOpen) return;

    const keyBox = document.createElement("div");
    keyBox.className = "instant-correct-key-box";

    if (q.questionType === "MC") {
      keyBox.innerHTML =
        "<div>เฉลยที่ถูกต้อง: <strong style='color:var(--status-success);'>ตัวเลือกที่ " +
        escapeHtml(String(checked.correctAnswer || "-")) +
        "</strong> (คำตอบที่คุณเลือก: <strong>ตัวเลือกที่ " +
        escapeHtml(String(checked.studentAnswer || "-")) +
        "</strong>)</div>";
      solWrap.appendChild(keyBox);
    } else {
      const revSpec = getNumericFormatSpec(state.exam.category);
      const parsedCorr = parseClientNumericAnswerKey(checked.correctAnswer, { ...revSpec, allowMulti: true }, false);
      const slotCount = Math.max(1, Number(checked.numSlotCount || q.numSlotCount || 0), parsedCorr.slots.length);
      const slotLabels = Array.isArray(checked.numSlotLabels) && checked.numSlotLabels.length
        ? checked.numSlotLabels
        : Array.isArray(q.numSlotLabels)
        ? q.numSlotLabels
        : [];
      const slotResults = Array.isArray(checked.numSlotResults) ? checked.numSlotResults : [];
      const rawStuStr = String(checked.studentAnswer || "");
      const stuParts = rawStuStr === "" ? [] : rawStuStr.split(";");

      if (slotCount <= 1) {
        const lbl = String(slotLabels[0] || "").trim();
        if (lbl) {
          const lblDiv = document.createElement("div");
          lblDiv.style.cssText = "font-weight:700; color:var(--brand-navy); font-size:14px; margin-bottom:6px;";
          setMathText(lblDiv, lbl);
          keyBox.appendChild(lblDiv);
        }
        const stuVal = String(stuParts[0] || "").trim();
        const stuDisplay = stuVal ? formatHumanNumeric(stuVal) + " (" + stuVal + ")" : "ไม่ได้ตอบ";
        const accepted = parsedCorr.slots[0] || [];
        const corrLabel = accepted.length > 1 ? "เฉลยที่ยอมรับ" : "เฉลยที่ถูกต้อง";
        const corrDisplay =
          accepted.length > 1
            ? formatDisplayAlternatives(accepted)
            : accepted[0]
            ? formatHumanNumeric(accepted[0]) + " (" + accepted[0] + ")"
            : String(checked.correctAnswer || "-");
        const line = document.createElement("div");
        line.style.cssText = "display:flex; gap:18px; flex-wrap:wrap;";
        line.innerHTML =
          "<span>คำตอบของคุณ: <strong style='font-family:var(--font-mono);'>" +
          escapeHtml(stuDisplay) +
          "</strong></span>" +
          "<span>" +
          corrLabel +
          ": <strong style='font-family:var(--font-mono); color:var(--status-success);'>" +
          escapeHtml(corrDisplay) +
          "</strong></span>";
        keyBox.appendChild(line);
        solWrap.appendChild(keyBox);
      } else {
        const multiList = document.createElement("div");
        multiList.className = "review-num-multi-list";
        multiList.style.marginBottom = "12px";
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
          const corrDisplay = accepted.length ? formatDisplayAlternatives(accepted) : "-";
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

        if (!checked.isCorrect && anyRight) {
          const noteEl = document.createElement("div");
          noteEl.style.cssText = "font-size:12.5px; color:var(--status-danger); font-weight:600; padding:4px 2px;";
          noteEl.textContent =
            "※ ตอบถูกบางช่องยังไม่นับคะแนน (ต้องตอบถูกครบทั้ง " + slotCount + " ช่องจึงจะได้คะแนนข้อนี้)";
          multiList.appendChild(noteEl);
        }
        solWrap.appendChild(multiList);
      }
    }

    if (checked.hasSolutionImage || checked.solutionNote || checked.solutionVideoUrl) {
      const solBox = document.createElement("div");
      solBox.className = "solution-box";
      solBox.style.marginTop = "0";

      const solTitle = document.createElement("div");
      solTitle.style.cssText = "font-weight:700; font-size:14.5px; margin-bottom:10px; color:var(--brand-navy);";
      if (checked.hasSolutionImage) {
        solTitle.textContent = "วิธีทำและเฉลยละเอียด (แตะที่รูปเพื่อขยายเต็มจอ)";
      } else if (checked.solutionVideoUrl) {
        solTitle.textContent = "วิธีทำและคลิปวิดีโอเฉลยละเอียด";
      } else {
        solTitle.textContent = "วิธีทำและเฉลยละเอียด";
      }
      solBox.appendChild(solTitle);

      if (checked.solutionNote) {
        const noteDiv = document.createElement("div");
        noteDiv.className = "solution-note-alert";
        setMathText(noteDiv, checked.solutionNote);
        solBox.appendChild(noteDiv);
      }

      if (checked.hasSolutionImage) {
        const imgWrap = document.createElement("div");
        imgWrap.className = "solution-img-wrap";
        imgWrap.id = "exam-sol-img-slot-" + q.questionId;

        const hasCached = Boolean(
          state.exam.solutionImages &&
            Object.prototype.hasOwnProperty.call(state.exam.solutionImages, q.questionId)
        );
        if (hasCached) {
          injectSolutionImageElement(imgWrap, state.exam.solutionImages[q.questionId], q.questionId);
        } else {
          imgWrap.innerHTML =
            '<span style="font-size:13.5px; color:var(--ink-muted);">กำลังดึงภาพวิธีทำเฉลยลายมือจาก Google Drive...</span>';
        }
        solBox.appendChild(imgWrap);
      }

      if (checked.solutionVideoUrl) {
        const ytPlayer = buildYoutubeSolutionPlayerEl(checked.solutionVideoUrl);
        if (ytPlayer) solBox.appendChild(ytPlayer);
      }

      solWrap.appendChild(solBox);
    } else {
      const emptySol = document.createElement("div");
      emptySol.style.cssText = "font-size:13px; color:var(--ink-muted); padding:2px 0;";
      emptySol.textContent = "ข้อนี้ยังไม่มีภาพวิธีทำหรือคลิปเฉลยเพิ่มเติม";
      solWrap.appendChild(emptySol);
    }
  }

  async function checkCurrentReviewQuestion() {
    if (!isInstantReviewExam() || state.exam.isSubmitting) return;
    const qs = state.exam.questions;
    const q = qs && qs[state.exam.currentIndex];
    if (!q || getCheckedQuestionResult(q.questionId) || state.exam.checkingQuestionId) return;

    if (q.questionType === "NUM") {
      const slotCount = Math.max(1, Number(q.numSlotCount || 1));
      if (slotCount > 1) {
        const multiWrap = document.getElementById("q-num-multi-wrap");
        if (multiWrap) {
          multiWrap.querySelectorAll(".num-slot-quick-input").forEach(function (inp) {
            if (String(inp.value || "").trim() !== "") {
              syncMultiNumSlotFromInput(Number(inp.getAttribute("data-slot-idx") || 0), true);
            }
          });
        }
      } else {
        const qInp = document.getElementById("input-num-quick");
        if (qInp && String(qInp.value || "").trim() !== "") {
          syncFromQuickNumberInput(true);
        }
      }
    }

    const ans = state.exam.answers[q.questionId] || "";
    if (!isQuestionFullyAnswered(q, ans)) {
      showToast("กรุณาเลือกคำตอบ (หรือกรอกตัวเลขให้ครบทุกช่อง) ก่อนกดส่งตรวจข้อนี้", "warn", 4000);
      return;
    }

    const attId = state.exam.attemptId;
    const qid = q.questionId;

    // ถ้าโหลดคำตอบและภาพเฉลยล่วงหน้าไว้แล้ว: ตรวจและแสดงผลทันที (~0.05 วิ) แล้วส่งบันทึกเข้า Google Sheets ในพื้นหลัง
    const pref = state.exam.prefetched && state.exam.prefetched[qid];
    if (pref && pref.ok) {
      const localEval = evaluatePrefetchedQuestion(q, ans, pref);
      localEval.syncStatus = "pending";

      if (!state.exam.checkedResults || typeof state.exam.checkedResults !== "object") {
        state.exam.checkedResults = {};
      }
      if (!state.exam.solutionOpen || typeof state.exam.solutionOpen !== "object") {
        state.exam.solutionOpen = {};
      }
      state.exam.checkedResults[qid] = localEval;
      state.exam.answers[qid] = String(localEval.studentAnswer);
      state.exam.solutionOpen[qid] = false;
      state.exam.checkingQuestionId = "";
      state.admin.loaded = false;

      // อัปเดตตัวเลขความคืบหน้าทันทีแบบ optimistic
      const prevProg = state.exam.liveProgress || {
        checkedCount: 0,
        correctCount: 0,
        wrongCount: 0,
        totalQuestions: (state.exam.questions || []).length,
        mcScore: 0,
        numScore: 0,
        totalScore: 0,
        maxScore: 0,
        scorePercent: 0,
      };
      const newMc = Math.round((Number(prevProg.mcScore || 0) + (q.questionType === "MC" ? localEval.scoreEarned : 0)) * 100) / 100;
      const newNum = Math.round((Number(prevProg.numScore || 0) + (q.questionType === "NUM" ? localEval.scoreEarned : 0)) * 100) / 100;
      const newTotal = Math.round((newMc + newNum) * 100) / 100;
      const newMax = Math.round((Number(prevProg.maxScore || 0) + Number(localEval.maxScore || 0)) * 100) / 100;
      state.exam.liveProgress = {
        checkedCount: Number(prevProg.checkedCount || 0) + 1,
        correctCount: Number(prevProg.correctCount || 0) + (localEval.isCorrect ? 1 : 0),
        wrongCount: Number(prevProg.wrongCount || 0) + (localEval.isCorrect ? 0 : 1),
        totalQuestions: (state.exam.questions || []).length,
        mcScore: newMc,
        numScore: newNum,
        totalScore: newTotal,
        maxScore: newMax,
        scorePercent: newMax > 0 ? Math.round((newTotal * 1000) / newMax) / 10 : 0,
      };

      renderCurrentQuestion();
      renderExamPalettes();
      showToast(
        localEval.isCorrect
          ? "✓ ถูกต้อง! ได้ +" + localEval.scoreEarned + " คะแนน (กด “ดูเฉลยข้อนี้” ได้เลย)"
          : "✗ ยังไม่ถูก (0 คะแนน) — กด “ดูเฉลยข้อนี้” เพื่อดูคำตอบและวิธีทำได้เลย",
        localEval.isCorrect ? "ok" : "warn",
        3500
      );

      enqueuePendingCheck(attId, qid, ans);
      flushPendingCheckQueue(attId);
      return;
    }

    state.exam.checkingQuestionId = qid;
    renderInstantReviewPanel(q);

    try {
      const res = await callApi("checkReviewQuestion", {
        sessionToken: state.sessionToken,
        attemptId: attId,
        questionId: qid,
        answer: ans,
      });
      if (state.exam.attemptId !== attId) return;

      if (!state.exam.checkedResults || typeof state.exam.checkedResults !== "object") {
        state.exam.checkedResults = {};
      }
      if (!state.exam.solutionOpen || typeof state.exam.solutionOpen !== "object") {
        state.exam.solutionOpen = {};
      }

      state.exam.checkedResults[qid] = res;
      if (res.studentAnswer !== undefined && res.studentAnswer !== null) {
        state.exam.answers[qid] = String(res.studentAnswer);
      }
      if (res.liveProgress) {
        state.exam.liveProgress = res.liveProgress;
      }
      if (!state.exam.solutionImages || typeof state.exam.solutionImages !== "object") {
        state.exam.solutionImages = {};
      }
      if (res.solutionImageUri) {
        state.exam.solutionImages[qid] = res.solutionImageUri;
      }
      state.exam.solutionOpen[qid] = false;
      state.exam.checkingQuestionId = "";
      state.admin.loaded = false;

      renderCurrentQuestion();
      renderExamPalettes();

      // โหลดภาพเฉลยล่วงหน้าในพื้นหลังทันทีที่ตรวจเสร็จ (ถ้าหลังบ้านยังไม่ได้แนบจากแคชมาให้)
      if (
        res.hasSolutionImage &&
        !Object.prototype.hasOwnProperty.call(state.exam.solutionImages, qid)
      ) {
        fetchSingleExamSolutionImage(attId, qid);
      }
      showToast(
        res.isCorrect
          ? "✓ ถูกต้อง! ได้ +" + res.scoreEarned + " คะแนน (กด “ดูเฉลยข้อนี้” ได้เลย)"
          : "✗ ยังไม่ถูก (0 คะแนน) — กด “ดูเฉลยข้อนี้” เพื่อดูคำตอบและวิธีทำได้เลย",
        res.isCorrect ? "ok" : "warn",
        4000
      );
    } catch (err) {
      if (state.exam.attemptId === attId) {
        state.exam.checkingQuestionId = "";
        renderInstantReviewPanel(q);
      }
      const msg = String((err && err.message) || err || "");
      if (msg.indexOf("ไม่พบคำสั่ง API") !== -1) {
        showToast(
          "หลังบ้าน Apps Script ยังเป็นเวอร์ชันเดิม กรุณาอัปเดตเป็นเวอร์ชัน 3.14-live-progress แล้ว Deploy เวอร์ชันใหม่",
          "warn",
          6500
        );
      } else {
        showToast(msg || "ตรวจคำตอบข้อนี้ไม่สำเร็จ", "danger", 5000);
      }
    }
  }

  function getPendingQueueKey(attemptId) {
    return "phys_alevel_pending_checks_" + String(attemptId || "");
  }

  function loadPendingCheckQueue(attemptId) {
    if (!attemptId) return {};
    try {
      const raw = localStorage.getItem(getPendingQueueKey(attemptId));
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function savePendingCheckQueue(attemptId) {
    if (!attemptId) return;
    try {
      const q = state.exam.pendingChecks || {};
      if (Object.keys(q).length === 0) {
        localStorage.removeItem(getPendingQueueKey(attemptId));
      } else {
        localStorage.setItem(getPendingQueueKey(attemptId), JSON.stringify(q));
      }
    } catch (_) {}
  }

  function enqueuePendingCheck(attemptId, questionId, answer) {
    if (!state.exam.pendingChecks || typeof state.exam.pendingChecks !== "object") {
      state.exam.pendingChecks = {};
    }
    state.exam.pendingChecks[questionId] = {
      attemptId: attemptId,
      questionId: questionId,
      answer: String(answer || ""),
      queuedAt: Date.now(),
    };
    savePendingCheckQueue(attemptId);
  }

  async function flushPendingCheckQueue(attemptId) {
    if (!attemptId || !state.sessionToken) return;
    if (!state.exam.syncingChecks || typeof state.exam.syncingChecks !== "object") {
      state.exam.syncingChecks = {};
    }
    const queue = state.exam.pendingChecks || {};
    const qids = Object.keys(queue);
    for (let i = 0; i < qids.length; i++) {
      const qid = qids[i];
      if (state.exam.syncingChecks[qid]) continue;
      const item = queue[qid];
      if (!item || item.attemptId !== attemptId) continue;

      state.exam.syncingChecks[qid] = true;
      try {
        const res = await callApi("checkReviewQuestion", {
          sessionToken: state.sessionToken,
          attemptId: attemptId,
          questionId: qid,
          answer: item.answer,
        });
        if (state.exam.attemptId !== attemptId) return;
        delete state.exam.pendingChecks[qid];
        savePendingCheckQueue(attemptId);

        res.syncStatus = "saved";
        state.exam.checkedResults[qid] = res;
        if (res.liveProgress) {
          state.exam.liveProgress = res.liveProgress;
        }
        if (res.solutionImageUri) {
          if (!state.exam.solutionImages || typeof state.exam.solutionImages !== "object") {
            state.exam.solutionImages = {};
          }
          state.exam.solutionImages[qid] = res.solutionImageUri;
        }
        const curQ = state.exam.questions && state.exam.questions[state.exam.currentIndex];
        if (curQ && curQ.questionId === qid) {
          renderInstantReviewPanel(curQ);
        }
        renderExamPalettes();
      } catch (err) {
        if (state.exam.attemptId !== attemptId) return;
        if (state.exam.checkedResults && state.exam.checkedResults[qid]) {
          state.exam.checkedResults[qid].syncStatus = "error";
          const curQ = state.exam.questions && state.exam.questions[state.exam.currentIndex];
          if (curQ && curQ.questionId === qid) {
            renderInstantReviewPanel(curQ);
          }
        }
      } finally {
        delete state.exam.syncingChecks[qid];
      }
    }
  }

  function evaluatePrefetchedQuestion(q, rawAns, pref) {
    const qPoints = Number(pref.maxScore || q.points || (q.questionType === "NUM" ? 5 : 3));
    if (q.questionType === "MC") {
      const stu = String(rawAns || "").trim();
      const corr = String(pref.correctAnswer || "").trim();
      const isCorrect = stu !== "" && stu === corr;
      return {
        ok: true,
        questionId: q.questionId,
        questionType: "MC",
        studentAnswer: stu,
        correctAnswer: corr,
        numSlotCount: 0,
        numSlotLabels: [],
        numSlotResults: [],
        isCorrect: isCorrect,
        scoreEarned: isCorrect ? Math.round(qPoints * 100) / 100 : 0,
        maxScore: Math.round(qPoints * 100) / 100,
        hasSolutionImage: Boolean(pref.hasSolutionImage),
        solutionNote: pref.solutionNote || "",
        solutionVideoUrl: pref.solutionVideoUrl || "",
      };
    }

    const slots = Array.isArray(pref.numSlots) ? pref.numSlots : [];
    const slotCount = Math.max(1, Number(pref.numSlotCount || slots.length || 1));
    const stuParts = String(rawAns || "").split(";");
    const slotResults = [];
    let allRight = slots.length > 0;
    for (let i = 0; i < slots.length; i++) {
      const sRaw = String(stuParts[i] || "").replace(/,/g, "").trim();
      const sNum = Number(sRaw);
      let matched = false;
      if (sRaw !== "" && !isNaN(sNum)) {
        const accepted = Array.isArray(slots[i]) ? slots[i] : [];
        for (let k = 0; k < accepted.length; k++) {
          const aNum = Number(String(accepted[k] || "").replace(/,/g, "").trim());
          if (!isNaN(aNum) && Math.abs(sNum - aNum) < 1e-6) {
            matched = true;
            break;
          }
        }
      }
      slotResults.push(matched);
      if (!matched) allRight = false;
    }
    const isCorrect = slotResults.length > 0 && allRight;
    return {
      ok: true,
      questionId: q.questionId,
      questionType: "NUM",
      studentAnswer: String(rawAns || "").trim(),
      correctAnswer: String(pref.correctAnswer || ""),
      numSlotCount: slotCount,
      numSlotLabels: Array.isArray(pref.numSlotLabels) ? pref.numSlotLabels : [],
      numSlotResults: slotResults,
      isCorrect: isCorrect,
      scoreEarned: isCorrect ? Math.round(qPoints * 100) / 100 : 0,
      maxScore: Math.round(qPoints * 100) / 100,
      hasSolutionImage: Boolean(pref.hasSolutionImage),
      solutionNote: pref.solutionNote || "",
      solutionVideoUrl: pref.solutionVideoUrl || "",
    };
  }

  function schedulePrefetchCurrentQuestion() {
    if (state.exam.prefetchTimer) {
      clearTimeout(state.exam.prefetchTimer);
      state.exam.prefetchTimer = null;
    }
    if (!isInstantReviewExam() || state.exam.isDemo || !state.sessionToken) return;
    const qs = state.exam.questions;
    const q = qs && qs[state.exam.currentIndex];
    if (!q || !q.questionId) return;

    const attId = state.exam.attemptId;
    const qid = q.questionId;
    if (!attId || getCheckedQuestionResult(qid)) return;
    if (state.exam.prefetched && state.exam.prefetched[qid]) return;
    if (state.exam.prefetchInFlight && state.exam.prefetchInFlight[qid]) return;

    // หน่วง 1 วินาที กันยิง API ถี่เกินไปเวลากดไล่ข้ามข้อรัว ๆ
    state.exam.prefetchTimer = setTimeout(function () {
      state.exam.prefetchTimer = null;
      if (!isInstantReviewExam() || state.exam.attemptId !== attId) return;
      const curQ = state.exam.questions && state.exam.questions[state.exam.currentIndex];
      if (!curQ || curQ.questionId !== qid) return;
      if (getCheckedQuestionResult(qid)) return;
      if (state.exam.prefetched && state.exam.prefetched[qid]) return;
      if (state.exam.prefetchInFlight && state.exam.prefetchInFlight[qid]) return;

      if (!state.exam.prefetchInFlight || typeof state.exam.prefetchInFlight !== "object") {
        state.exam.prefetchInFlight = {};
      }
      state.exam.prefetchInFlight[qid] = true;

      callApi("prefetchReviewQuestion", {
        sessionToken: state.sessionToken,
        attemptId: attId,
        questionId: qid,
      })
        .then(function (res) {
          if (state.exam.attemptId !== attId) return;
          if (!res || !res.ok) return;
          if (!state.exam.prefetched || typeof state.exam.prefetched !== "object") {
            state.exam.prefetched = {};
          }
          state.exam.prefetched[qid] = res;
          if (res.hasSolutionImage && res.solutionImageUri) {
            if (!state.exam.solutionImages || typeof state.exam.solutionImages !== "object") {
              state.exam.solutionImages = {};
            }
            state.exam.solutionImages[qid] = res.solutionImageUri;
          }
        })
        .catch(function () {})
        .finally(function () {
          if (state.exam.prefetchInFlight) {
            delete state.exam.prefetchInFlight[qid];
          }
        });
    }, 1000);
  }

  function toggleInstantQuestionSolution() {
    if (!isInstantReviewExam()) return;
    const qs = state.exam.questions;
    const q = qs && qs[state.exam.currentIndex];
    if (!q) return;
    const checked = getCheckedQuestionResult(q.questionId);
    if (!checked) return;

    if (!state.exam.solutionOpen || typeof state.exam.solutionOpen !== "object") {
      state.exam.solutionOpen = {};
    }
    const nextOpen = !state.exam.solutionOpen[q.questionId];
    state.exam.solutionOpen[q.questionId] = nextOpen;

    renderCurrentQuestion();

    if (
      nextOpen &&
      checked.hasSolutionImage &&
      !(
        state.exam.solutionImages &&
        Object.prototype.hasOwnProperty.call(state.exam.solutionImages, q.questionId)
      )
    ) {
      fetchSingleExamSolutionImage(state.exam.attemptId, q.questionId);
    }
  }

  async function fetchSingleExamSolutionImage(attemptId, questionId) {
    if (!attemptId || !questionId || !state.sessionToken) return;
    if (!state.exam.solutionLoading || typeof state.exam.solutionLoading !== "object") {
      state.exam.solutionLoading = {};
    }
    if (state.exam.solutionLoading[questionId]) return;
    state.exam.solutionLoading[questionId] = true;

    const slot = document.getElementById("exam-sol-img-slot-" + questionId);
    if (slot) {
      slot.innerHTML =
        '<span style="font-size:13.5px; color:var(--ink-muted);">กำลังดึงภาพวิธีทำเฉลยลายมือจาก Google Drive...</span>';
    }

    try {
      const res = await callApi("getSolutionImages", {
        sessionToken: state.sessionToken,
        attemptId: attemptId,
        questionIds: [questionId],
      });
      if (state.exam.attemptId !== attemptId) return;
      const imgs = (res && res.images) || {};
      const uri = Object.prototype.hasOwnProperty.call(imgs, questionId) ? imgs[questionId] : "";
      if (!state.exam.solutionImages || typeof state.exam.solutionImages !== "object") {
        state.exam.solutionImages = {};
      }
      state.exam.solutionImages[questionId] = uri;

      const curSlot = document.getElementById("exam-sol-img-slot-" + questionId);
      if (curSlot) injectSolutionImageElement(curSlot, uri, questionId);
    } catch (err) {
      if (state.exam.attemptId !== attemptId) return;
      const curSlot = document.getElementById("exam-sol-img-slot-" + questionId);
      if (curSlot) {
        curSlot.innerHTML = "";
        const errSpan = document.createElement("span");
        errSpan.style.cssText = "font-size:13px; color:var(--status-danger); margin-right:10px;";
        errSpan.textContent = "โหลดภาพเฉลยไม่สำเร็จ: " + ((err && err.message) || "เกิดข้อผิดพลาด");
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "btn-retry-img";
        retryBtn.textContent = "↻ ลองโหลดภาพเฉลยอีกครั้ง";
        retryBtn.addEventListener("click", function () {
          fetchSingleExamSolutionImage(attemptId, questionId);
        });
        curSlot.appendChild(errSpan);
        curSlot.appendChild(retryBtn);
      }
    } finally {
      if (state.exam.solutionLoading) {
        delete state.exam.solutionLoading[questionId];
      }
    }
  }

  /* ==========================================================================
     6. Numeric Input Widget (_ _ _ _ . _ _ & Review 8.3 + Multi-Answer)
     ========================================================================== */

  function isReviewNumericCategory(category) {
    const cat = String(category || "").trim().toUpperCase();
    return cat === "LESSON" || cat === "MIDTERM" || cat === "FINAL" || cat === "RETAKE"; // รองรับประวัติเก่า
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
    const activeSpec = spec || getNumericFormatSpec("LESSON");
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
    const checked = getCheckedQuestionResult(q.questionId);
    const slotResults = checked && Array.isArray(checked.numSlotResults) ? checked.numSlotResults : [];
    const slotCount = Math.max(1, Number(q.numSlotCount || 1));
    let filledCount = 0;
    let rightSlots = 0;
    for (let i = 0; i < slotCount; i++) {
      const val = values[i] || "";
      if (val) filledCount++;
      const card = wrap.querySelector('.num-slot-card[data-slot-idx="' + i + '"]');
      const statusEl = card ? card.querySelector(".num-slot-status") : null;
      if (checked && slotResults[i] !== undefined) {
        const ok = Boolean(slotResults[i]);
        if (ok) rightSlots++;
        if (statusEl) {
          statusEl.classList.toggle("is-filled", ok);
          statusEl.style.color = ok ? "var(--status-success)" : "var(--status-danger)";
          statusEl.textContent = ok ? "✓ ถูก" : "✗ ผิด";
        }
      } else if (statusEl) {
        statusEl.style.color = "";
        statusEl.classList.toggle("is-filled", Boolean(val));
        statusEl.textContent = val ? "✓ " + val : "ยังไม่ได้ตอบ";
      }
    }
    const progEl = wrap.querySelector(".num-multi-progress");
    if (progEl) {
      if (checked) {
        progEl.classList.toggle("is-complete", rightSlots === slotCount);
        progEl.classList.toggle("is-partial", rightSlots > 0 && rightSlots < slotCount);
        progEl.textContent = "ตรวจแล้ว • ถูก " + rightSlots + " / " + slotCount + " ช่อง";
      } else {
        progEl.classList.toggle("is-complete", filledCount === slotCount);
        progEl.classList.toggle("is-partial", filledCount > 0 && filledCount < slotCount);
        progEl.textContent =
          filledCount === slotCount
            ? "✓ กรอกครบทั้ง " + slotCount + " ช่องแล้ว"
            : "กรอกแล้ว " + filledCount + " / " + slotCount + " ช่อง";
      }
    }
  }

  function renderMultiNumAnswerBoxes(q, spec) {
    const wrap = document.getElementById("q-num-multi-wrap");
    if (!wrap || !q) return;
    const activeSpec = spec || getCurrentExamNumericSpec();
    const checked = getCheckedQuestionResult(q.questionId);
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
      quickInp.disabled = Boolean(checked);

      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "btn btn-secondary btn-sm btn-clear-num-slot";
      clearBtn.setAttribute("data-slot-idx", String(si));
      clearBtn.textContent = "ล้างช่องนี้";
      clearBtn.disabled = Boolean(checked);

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
        dInp.disabled = Boolean(checked);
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
        dInp.disabled = Boolean(checked);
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
    clearAllBtn.disabled = Boolean(checked);

    footer.appendChild(progSpan);
    footer.appendChild(clearAllBtn);

    wrap.appendChild(listEl);
    wrap.appendChild(footer);
    updateMultiNumProgressUI(q, savedVals);
  }

  function syncMultiNumSlotFromDigits(slotIdx) {
    const q = state.exam.questions[state.exam.currentIndex];
    if (!q || q.questionType !== "NUM" || isCurrentQuestionLocked()) return;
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
    if (!q || q.questionType !== "NUM" || isCurrentQuestionLocked()) return;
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
    if (!q || q.questionType !== "NUM" || isCurrentQuestionLocked()) return;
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
    if (!q || q.questionType !== "NUM" || isCurrentQuestionLocked()) return;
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
    const checked = getCheckedQuestionResult(q && q.questionId);
    const numContainer = document.getElementById("q-num-container");
    if (numContainer) numContainer.classList.toggle("is-locked", Boolean(checked));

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
    const clearNumBtn = document.getElementById("btn-clear-num");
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
        if (cell) {
          cell.value = digitsOnly[i] || "";
          cell.disabled = Boolean(checked);
        }
      }
      quickInput.value = formatHumanNumeric(normalizedSaved);
      codePreview.textContent = normalizedSaved;
    } else {
      for (let i = 0; i < spec.totalDigits; i++) {
        const cell = document.getElementById("digit-" + i);
        if (cell) {
          cell.value = "";
          cell.disabled = Boolean(checked);
        }
      }
      quickInput.value = "";
      codePreview.textContent = "ยังไม่ได้ระบุคำตอบ";
    }
    quickInput.disabled = Boolean(checked);
    if (clearNumBtn) clearNumBtn.disabled = Boolean(checked);
  }

  function syncFromDigitCells() {
    const q = state.exam.questions[state.exam.currentIndex];
    if (!q || q.questionType !== "NUM" || isCurrentQuestionLocked()) return;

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
    if (!q || q.questionType !== "NUM" || isCurrentQuestionLocked()) return;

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

    const isTopicChrono = isCompetitionTopicExam();
    containers.forEach(function (pair) {
      if (!pair.mc || !pair.num) return;
      pair.mc.innerHTML = "";
      pair.num.innerHTML = "";

      if (isTopicChrono) {
        pair.mc.classList.toggle("hidden", info.statuses.length === 0);
        if (pair.mcLbl) {
          pair.mcLbl.classList.toggle("hidden", info.statuses.length === 0);
          if (info.statuses.length > 0) {
            const sortTag =
              state.exam.sortOrder === "OLDEST_FIRST"
                ? "เรียงปีเก่า → ใหม่"
                : "เรียงปีใหม่ → เก่า";
            pair.mcLbl.textContent =
              "เรียงตามปี พ.ศ. (" + sortTag + " • " + info.statuses.length + " ข้อ)";
          }
        }
        pair.num.classList.add("hidden");
        if (pair.numLbl) pair.numLbl.classList.add("hidden");
      } else {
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
      }

      const isReviewMode = isInstantReviewExam();
      info.statuses.forEach(function (st) {
        const q = st.q;
        const checked = isReviewMode ? getCheckedQuestionResult(q.questionId) : null;
        const btn = document.createElement("button");
        btn.type = "button";

        let stateClass = "";
        if (checked) {
          stateClass = checked.isCorrect ? " checked-correct" : " checked-wrong";
        } else if (st.isAns) {
          stateClass = isReviewMode ? " pending-check" : " answered";
        } else if (st.isSkipped) {
          stateClass = " skipped";
        }

        btn.className =
          "pal-btn" +
          stateClass +
          (st.isCur ? " current" : "") +
          (st.isFlag ? " flagged" : "");

        let subLabel = "—";
        if (isTopicChrono) {
          const yrRaw = String(q.yearBE || "").trim();
          const yrShort = yrRaw.length >= 2 ? yrRaw.slice(-2) : yrRaw;
          if (checked) {
            subLabel = (checked.isCorrect ? "✓ " : "✗ ") + (yrShort || (checked.isCorrect ? "ถูก" : "ผิด"));
          } else if (st.isAns) {
            subLabel = yrShort ? "รอ " + yrShort : "รอส่ง";
          } else if (st.isSkipped) {
            subLabel = yrShort ? "ข้าม " + yrShort : "ข้าม";
          } else if (st.isCur) {
            subLabel = yrShort ? "ปี " + yrShort : "ทำอยู่";
          } else {
            subLabel = yrShort ? "ปี " + yrShort : "—";
          }
        } else {
          if (checked) {
            subLabel = checked.isCorrect ? "✓ ถูก" : "✗ ผิด";
          } else if (st.isAns) {
            subLabel = isReviewMode
              ? "รอส่ง"
              : q.questionType === "MC"
              ? "ตอบ (" + st.ans + ")"
              : "✓ ตอบ";
          } else if (st.isSkipped) {
            subLabel = "ข้าม";
          } else if (st.isCur) {
            subLabel = "ทำอยู่";
          }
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

        if (isTopicChrono || q.questionType === "MC") pair.mc.appendChild(btn);
        else pair.num.appendChild(btn);
      });
    });

    updateProgressCounter();
  }

  function updateProgressCounter() {
    const info = computeQuestionStatuses();
    const total = (state.exam.questions || []).length;
    const isReviewMode = isInstantReviewExam();
    let txt = "ตอบแล้ว " + info.answeredCount + "/" + total;
    if (isReviewMode) {
      let checkedCount = 0;
      let correctCount = 0;
      let earnedSum = 0;
      let checkedMaxSum = 0;
      (state.exam.questions || []).forEach(function (q) {
        const chk = getCheckedQuestionResult(q.questionId);
        if (chk) {
          checkedCount++;
          if (chk.isCorrect) correctCount++;
          earnedSum += Number(chk.scoreEarned || 0);
          checkedMaxSum += Number(chk.maxScore || 0);
        }
      });
      if (checkedCount > 0) {
        const pct = checkedMaxSum > 0 ? Math.round((earnedSum * 1000) / checkedMaxSum) / 10 : 0;
        txt =
          "ตรวจแล้ว " +
          checkedCount +
          "/" +
          total +
          " • ถูก " +
          correctCount +
          "/" +
          checkedCount +
          " (" +
          pct.toFixed(1) +
          "% • " +
          Math.round(earnedSum * 100) / 100 +
          "/" +
          Math.round(checkedMaxSum * 100) / 100 +
          " คะแนน)";
      }
    }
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
    const isReviewMode = isInstantReviewExam();
    let answered = 0;
    let flagged = 0;
    let checkedCount = 0;
    const missingSeqs = [];
    qs.forEach(function (q) {
      const hasAns = hasAnyQuestionAnswer(state.exam.answers[q.questionId]);
      if (hasAns) answered++;
      else missingSeqs.push(q.seqNo);
      if (state.exam.flags[q.questionId]) flagged++;
      if (isReviewMode && getCheckedQuestionResult(q.questionId)) checkedCount++;
    });
    const unanswered = qs.length - answered;

    let msg = "";
    if (isReviewMode) {
      if (answered === 0) {
        msg =
          "คุณยังไม่ได้ตอบหรือตรวจคำตอบเลยแม้แต่ข้อเดียว จากทั้งหมด " +
          qs.length +
          " ข้อ — หากกดส่งตอนนี้จะบันทึกเป็น 0/0 คะแนน (หรือกด 'กลับหน้าเมนู' เพื่อเก็บไว้ทำต่อภายหลังได้)";
      } else if (unanswered > 0) {
        msg =
          "คุณตอบไปแล้ว " +
          answered +
          " ข้อ จากทั้งหมด " +
          qs.length +
          " ข้อ" +
          (checkedCount > 0 ? " (ตรวจรายข้อไปแล้ว " + checkedCount + " ข้อ)" : "") +
          " — ระบบจะคิดคะแนนและ % เฉพาะจาก " +
          answered +
          " ข้อที่คุณทำ (ข้อที่เว้นว่างอีก " +
          unanswered +
          " ข้อจะไม่ถูกนำมาหักคะแนน)";
      } else {
        msg =
          "คุณตอบครบทั้ง " +
          qs.length +
          " ข้อแล้ว" +
          (checkedCount > 0 ? " (ตรวจรายข้อไปแล้ว " + checkedCount + " ข้อ)" : "");
      }
      if (flagged > 0) {
        msg += " และมีข้อที่ติดธงทบทวนไว้ " + flagged + " ข้อ";
      }
      msg +=
        " — เมื่อกดยืนยันส่งแล้วรอบนี้จะปิดการแก้ไข (หากต้องการทำต่อทีหลัง ให้กดยกเลิกแล้วเลือก 'กลับหน้าเมนู') ต้องการส่งสรุปผลตอนนี้หรือไม่?";
    } else {
      msg = "คุณตอบข้อสอบไปแล้ว " + answered + " ข้อ จากทั้งหมด " + qs.length + " ข้อ";
      if (unanswered > 0) {
        msg += " (ยังไม่ได้ตอบอีก " + unanswered + " ข้อ ได้แก่ ข้อ " + missingSeqs.join(", ") + ")";
      }
      if (flagged > 0) {
        msg += " และมีข้อที่ติดธงทบทวนไว้ " + flagged + " ข้อ";
      }
      msg += " — เมื่อกดยืนยันส่งแล้วจะไม่สามารถกลับมาแก้ไขคำตอบได้อีก ต้องการส่งข้อสอบเพื่อตรวจคะแนนทันทีหรือไม่?";
    }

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
      if (state.exam.pendingChecks && Object.keys(state.exam.pendingChecks).length > 0) {
        await flushPendingCheckQueue(state.exam.attemptId);
      }
      const res = await callApi("submitExam", {
        sessionToken: state.sessionToken,
        attemptId: state.exam.attemptId,
        answers: state.exam.answers,
        isTimeout: Boolean(isTimeout),
        sortOrder: isCompetitionTopicExam() ? (state.exam.sortOrder || "NEWEST_FIRST") : "",
      });

      // ลบ cache ชั่วคราวหลังส่งสำเร็จ
      localStorage.removeItem(STORAGE_KEYS.EXAM_PREFIX + state.exam.attemptId);
      state.admin.loaded = false;
      state.review.returnView = "view-portal";

      const preloadedSolutions =
        state.exam.solutionImages && typeof state.exam.solutionImages === "object"
          ? Object.assign({}, state.exam.solutionImages)
          : {};

      if (res.portalUpdate) {
        applyPortalPayload(res.portalUpdate);
      } else if (state.sessionToken) {
        // อัปเดตสถิติหน้า Portal ในพื้นหลังโดยไม่ถ่วงเวลาเปิดหน้าใบตรวจ
        callApi("getPortalData", { sessionToken: state.sessionToken })
          .then(function (pData) {
            if (pData && pData.ok) applyPortalPayload(pData);
          })
          .catch(function () {});
      }
      openReviewScreen(res, preloadedSolutions);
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

  function openReviewScreen(reviewPayload, preloadedSolutions) {
    state.review.summary = reviewPayload.summary;
    state.review.chapterBreakdown = reviewPayload.chapterBreakdown || [];
    state.review.items = reviewPayload.items || [];
    state.review.solutionImages =
      preloadedSolutions && typeof preloadedSolutions === "object"
        ? Object.assign({}, preloadedSolutions)
        : {};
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

    const maxScore = s.maxScore !== undefined && s.maxScore !== null ? Number(s.maxScore) : 100;
    const pct = Number(s.scorePercent !== undefined ? s.scorePercent : (maxScore > 0 ? (s.totalScore * 100) / maxScore : 0));
    const mcMax = s.mcMaxScore !== undefined ? Number(s.mcMaxScore) : 75;
    const numMax = s.numMaxScore !== undefined ? Number(s.numMaxScore) : 25;
    const isInProgress = s.status === "IN_PROGRESS";
    const isPartialAttempt = Boolean(s.isPartialAttempt);
    const attemptedCnt = Number(
      s.attemptedCount !== undefined
        ? s.attemptedCount
        : s.checkedCount !== undefined
        ? s.checkedCount
        : state.review.items.length
    );
    const totalQ = Number(s.totalQuestions || 0);
    const correctCnt = Number(
      s.correctCount !== undefined
        ? s.correctCount
        : state.review.items.filter(function (it) {
            return it.isCorrect;
          }).length
    );

    document.getElementById("review-total-score").textContent = String(s.totalScore);
    const maxLbl = document.getElementById("review-max-score-label");
    if (maxLbl) {
      maxLbl.textContent = "เต็ม " + maxScore + " คะแนน (" + pct.toFixed(1) + "%)";
    }

    const durMinLabel = s.durationLimitSeconds > 0 ? Math.round(s.durationLimitSeconds / 60) + " นาที" : "";
    let headlineTxt = "ส่งข้อสอบสำเร็จ — สรุปผลคะแนนสอบ";
    if (isInProgress) {
      headlineTxt =
        "ผลคะแนนปัจจุบัน (กำลังทำอยู่ — ตรวจแล้ว " +
        attemptedCnt +
        (totalQ > 0 ? "/" + totalQ : "") +
        " ข้อ)";
    } else if (s.status === "TIMEOUT_SUBMITTED") {
      headlineTxt = "หมดเวลา" + (durMinLabel ? " " + durMinLabel : "") + " — สรุปผลคะแนนสอบ";
    } else if (isPartialAttempt && totalQ > 0) {
      headlineTxt = "ส่งข้อสอบสำเร็จ — สรุปผลคะแนน (" + attemptedCnt + "/" + totalQ + " ข้อที่ทำ)";
    }
    document.getElementById("review-headline").textContent = headlineTxt;

    let submetaTxt = "ชุดข้อสอบ: " + getExamSetLabel(s.setId || s.examMode, s.setTitle);
    if (attemptedCnt > 0 || isInProgress || isPartialAttempt) {
      submetaTxt += " • ถูก " + correctCnt + "/" + attemptedCnt + " ข้อ";
    }
    submetaTxt += isInProgress
      ? s.lastCheckedAt
        ? " • ตรวจล่าสุด " + s.lastCheckedAt
        : " • กำลังทำค้างอยู่"
      : " • ส่งเมื่อ " + s.submittedAt;
    document.getElementById("review-submeta").textContent = submetaTxt;

    const mcChip = document.getElementById("review-mc-chip");
    const numChip = document.getElementById("review-num-chip");
    if (mcChip) mcChip.classList.toggle("hidden", mcMax <= 0);
    if (numChip) numChip.classList.toggle("hidden", numMax <= 0);
    document.getElementById("review-mc-score").textContent = s.mcScore + " / " + mcMax;
    document.getElementById("review-num-score").textContent = s.numScore + " / " + numMax;
    document.getElementById("review-duration").textContent = isInProgress
      ? s.durationDisplay && s.durationDisplay !== "00:00 นาที"
        ? s.durationDisplay + " (กำลังทำอยู่)"
        : "กำลังทำอยู่ (ไม่จำกัดเวลา)"
      : s.durationDisplay;
    document.getElementById("review-weak-chapters").textContent =
      "บทที่ควรทบทวนในชุดนี้: " + (s.weakChapters || "—");

    const rTargetSetId = s.setId || s.examMode || "";
    const rSetObj = getExamSetObj(rTargetSetId) || null;
    const rPassThreshold = Number(s.passScorePercent || (rSetObj && rSetObj.passScorePercent) || 0);
    const rSampleCount = Number(s.sampleCount || (rSetObj && rSetObj.sampleCount) || 0);
    const rMaxScore = s.maxScore !== undefined && s.maxScore !== null ? Number(s.maxScore) : 0;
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
      if (rPassThreshold > 0 && !isInProgress) {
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
            "<strong>🎉 ผ่านเกณฑ์แล้ว!</strong> รอบนี้ทำได้ " +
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
      const isRandomRetry = rSampleCount > 0;
      if (isInProgress) {
        retryBtn.setAttribute("data-resume-only", "1");
        retryBtn.textContent =
          totalQ > 0
            ? "▶ กลับไปทำข้อที่เหลือต่อ (" + attemptedCnt + "/" + totalQ + " ข้อ)"
            : "▶ กลับไปทำข้อที่เหลือต่อ";
      } else {
        retryBtn.removeAttribute("data-resume-only");
        retryBtn.textContent = isRandomRetry ? "↻ สุ่มทำรอบใหม่" : "↻ ทำชุดข้อสอบนี้อีกครั้ง";
      }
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
        '<div class="q-meta-actions">' +
        '<button type="button" class="q-action-pill q-action-pill-sm lineask-btn btn-review-ask" title="สอบถามโจทย์ข้อนี้กับผู้สอนทาง LINE (Physics by K.C)"><svg class="q-action-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg><span>ถามผู้สอน</span></button>' +
        '<span class="' +
        (item.isCorrect ? "review-badge-correct" : "review-badge-wrong") +
        '">' +
        (item.isCorrect
          ? "✓ ตอบถูก (+" + item.scoreEarned + " คะแนน)"
          : hasAnyQuestionAnswer(item.studentAnswer)
          ? "✗ ตอบผิด (0/" + (item.maxScore || 3) + ")"
          : "— ไม่ได้ตอบ (0/" + (item.maxScore || 3) + ")") +
        "</span>" +
        "</div>";
      card.appendChild(head);
      const revAskBtn = head.querySelector(".btn-review-ask");
      if (revAskBtn) {
        revAskBtn.addEventListener("click", function () {
          const revSummary = (state.review && state.review.summary) || {};
          const ctx = {
            setId: item.setId || revSummary.setId || "",
            setTitle: item.sourceTitle || revSummary.setTitle || item.setId || "",
            questionId: item.questionId || "",
            questionOrder: Number(item.questionOrder || item.seqNo || 0),
            seqNo: Number(item.seqNo || 0),
            sourceView: "REVIEW",
          };
          if (window.LineAskModule && typeof window.LineAskModule.openAskModal === "function") {
            window.LineAskModule.openAskModal(ctx);
          } else if (window.__openQuestionReportModal) {
            window.__openQuestionReportModal(ctx);
          }
        });
      }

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
        img.alt = "ภาพประกอบโจทย์ " + item.questionId;
        attachImageErrorFallback(img, normReviewQImg, { lazy: true });
        img.src = normReviewQImg;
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
            cImg.alt = "ภาพตัวเลือก " + (idx + 1);
            cImg.className = "review-choice-img";
            attachImageErrorFallback(cImg, choiceImgUrl, { lazy: true });
            cImg.src = choiceImgUrl;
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
        return (
          it.hasSolutionImage &&
          !(state.review.solutionImages && state.review.solutionImages[it.questionId])
        );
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
    const cfg = window.APP_CONFIG || {};
    if (String(cfg.GAS_WEB_APP_URL || "").trim() && (!state.sessionToken || !state.isAdmin)) {
      showToast("เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถเปิดตั้งค่าระบบได้", "danger");
      return;
    }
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
      out.textContent = "กรุณาวางลิงก์ Backend API URL ก่อนกดทดสอบ";
      return;
    }
    out.style.color = "var(--ink-secondary)";
    out.textContent = "กำลังทดสอบเชื่อมต่อไปยังระบบหลังบ้าน...";
    try {
      const res = await callApi("ping", {}, url);
      out.style.color = "var(--status-success)";
      out.textContent =
        "✓ เชื่อมต่อสำเร็จ! (" +
        (res.apiVersion || "API") +
        ") พบคลังข้อสอบจำนวน " +
        res.questionBankCount +
        " ข้อ";
    } catch (err) {
      out.style.color = "var(--status-danger)";
      const testHref = escapeHtml(url + (url.indexOf("?") === -1 ? "?" : "&") + "action=ping");
      out.innerHTML =
        "✗ เชื่อมต่อไม่สำเร็จ (" +
        escapeHtml(err.message) +
        ")<br><span style='color:var(--ink-secondary); font-size:12.5px;'>กรุณาตรวจสอบว่า URL ถูกต้องและระบบหลังบ้านพร้อมใช้งาน — " +
        "<a href='" +
        testHref +
        "' target='_blank' rel='noopener' style='color:var(--brand-blue); text-decoration:underline;'>แตะที่นี่เพื่อทดสอบเปิดผลลัพธ์ตรงจาก API</a></span>";
    }
  }

  /* ==========================================================================
     8B. Admin Module Lazy-Loader & Bridge
     ========================================================================== */

  let adminModuleLoadPromise = null;

  async function ensureAdminModuleLoaded() {
    if (!state.sessionToken || !state.isAdmin) {
      throw new Error("บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ (Admin)");
    }
    if (
      state.admin.moduleMounted &&
      window.__PHYSICS_ADMIN_MODULE__ &&
      document.getElementById("view-admin") &&
      document.getElementById("modal-admin-pin")
    ) {
      window.__PHYSICS_ADMIN_MODULE__.init();
      return window.__PHYSICS_ADMIN_MODULE__;
    }
    if (adminModuleLoadPromise) return adminModuleLoadPromise;

    adminModuleLoadPromise = (async function () {
      if (!document.getElementById("view-admin") || !document.getElementById("modal-admin-pin")) {
        const resp = await fetch("admin-panel.html?v=" + encodeURIComponent(ASSET_VERSION), {
          cache: "no-cache",
        });
        if (!resp.ok) {
          throw new Error("โหลดโครงสร้างหน้าผู้ดูแลระบบไม่สำเร็จ (" + resp.status + ")");
        }
        const html = await resp.text();
        const doc = new DOMParser().parseFromString(html, "text/html");
        const viewTpl = doc.getElementById("tpl-admin-view");
        const modalsTpl = doc.getElementById("tpl-admin-modals");
        const viewMount = document.getElementById("admin-view-mount");
        const modalsMount = document.getElementById("admin-modals-mount");

        if (viewTpl && viewMount && !document.getElementById("view-admin")) {
          viewMount.appendChild(document.importNode(viewTpl.content, true));
        }
        if (modalsTpl && modalsMount && !document.getElementById("modal-admin-pin")) {
          modalsMount.appendChild(document.importNode(modalsTpl.content, true));
        }
      }

      if (!window.__PHYSICS_ADMIN_MODULE__) {
        await new Promise(function (resolve, reject) {
          const existing = document.getElementById("script-admin-module");
          if (existing) existing.remove();
          const s = document.createElement("script");
          s.id = "script-admin-module";
          s.src = "admin.js?v=" + encodeURIComponent(ASSET_VERSION);
          s.async = false;
          s.onload = function () {
            resolve();
          };
          s.onerror = function () {
            reject(new Error("โหลดสคริปต์หน้าผู้ดูแลระบบไม่สำเร็จ"));
          };
          document.body.appendChild(s);
        });
      }

      if (!window.__PHYSICS_ADMIN_MODULE__) {
        throw new Error("ไม่สามารถเริ่มต้นโมดูลผู้ดูแลระบบได้");
      }
      state.admin.moduleMounted = true;
      window.__PHYSICS_ADMIN_MODULE__.init();
      return window.__PHYSICS_ADMIN_MODULE__;
    })();

    try {
      return await adminModuleLoadPromise;
    } catch (err) {
      adminModuleLoadPromise = null;
      throw err;
    }
  }

  async function invokeAdminDashboard(forceReload, optTab) {
    try {
      const mod = await ensureAdminModuleLoaded();
      if (optTab) {
        state.admin.activeTab = optTab;
      }
      await mod.openAdminDashboard(Boolean(forceReload));
      if (optTab && !state.adminRequiresPin) {
        mod.switchAdminTab(optTab);
      }
    } catch (err) {
      showToast((err && err.message) || "ไม่สามารถเปิดหน้าผู้ดูแลระบบได้", "danger");
    }
  }

  async function invokeAdminPinModal() {
    try {
      const mod = await ensureAdminModuleLoaded();
      mod.openAdminPinModal();
    } catch (err) {
      showToast((err && err.message) || "ไม่สามารถเปิดหน้าต่างยืนยัน PIN ได้", "danger");
    }
  }

  /* ==========================================================================
     9. Event Wiring & Session Auto-Restore on Boot
     ========================================================================== */

  function bindEvents() {
    // Login & Setup
    document.getElementById("btn-launch-ui-demo").addEventListener("click", launchUiDemoMode);
    document.getElementById("btn-open-setup").addEventListener("click", openTeacherSetupModal);
    document.getElementById("btn-open-setup-inline").addEventListener("click", openTeacherSetupModal);
    document.getElementById("btn-close-setup").addEventListener("click", function () {
      document.getElementById("modal-teacher-setup").classList.add("hidden");
    });
    document.getElementById("btn-test-connection").addEventListener("click", testTeacherGasConnection);

    document.getElementById("form-teacher-setup").addEventListener("submit", function (ev) {
      ev.preventDefault();
      const cfg = window.APP_CONFIG || {};
      if (String(cfg.GAS_WEB_APP_URL || "").trim() && (!state.sessionToken || !state.isAdmin)) {
        showToast("เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถบันทึกการตั้งค่าได้", "danger");
        return;
      }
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
      const cfg = window.APP_CONFIG || {};
      if (String(cfg.GAS_WEB_APP_URL || "").trim() && (!state.sessionToken || !state.isAdmin)) {
        showToast("เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถล้างการตั้งค่าได้", "danger");
        return;
      }
      localStorage.removeItem(STORAGE_KEYS.GAS_URL_OVERRIDE);
      localStorage.removeItem(STORAGE_KEYS.CLIENT_ID_OVERRIDE);
      document.getElementById("setup-gas-url").value = "";
      document.getElementById("setup-client-id").value = "";
      refreshAuthScreenState();
      showToast("ล้างค่าที่บันทึกไว้ในเบราว์เซอร์แล้ว");
    });

    // Header Admin Navigation
    document.getElementById("btn-nav-admin").addEventListener("click", function () {
      invokeAdminDashboard(false);
    });
    document.getElementById("btn-nav-student").addEventListener("click", function () {
      state.portalPillar = null;
      state.portalTopicSearch = "";
      state.portalGroupFilter = "ALL";
      renderPortalDashboard();
      showView("view-portal");
    });
    document.getElementById("btn-portal-go-admin").addEventListener("click", function () {
      invokeAdminDashboard(false);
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
          invokeAdminDashboard(false, "sets");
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

    function switchPortalCompMode(modeVal) {
      const nextMode = modeVal === "BY_YEAR" ? "BY_YEAR" : "BY_TOPIC";
      state.portalCompMode = nextMode;
      state.portalTopicSearch = "";
      state.portalGroupFilter = "ALL";
      const sInp = document.getElementById("portal-topic-search");
      if (sInp) sInp.value = "";
      renderExamSetsCatalog();
    }

    const compChooserEl = document.getElementById("portal-comp-chooser");
    if (compChooserEl) {
      compChooserEl.addEventListener("click", function (ev) {
        const btn = ev.target.closest("[data-comp-mode]");
        if (!btn) return;
        switchPortalCompMode(btn.getAttribute("data-comp-mode"));
      });
    }

    const compSwitchEl = document.getElementById("portal-comp-mode-switch");
    if (compSwitchEl) {
      compSwitchEl.addEventListener("click", function (ev) {
        const btn = ev.target.closest("[data-comp-mode]");
        if (!btn) return;
        switchPortalCompMode(btn.getAttribute("data-comp-mode"));
      });
    }

    const compSortBarEl = document.getElementById("portal-comp-sort-bar");
    if (compSortBarEl) {
      compSortBarEl.addEventListener("click", function (ev) {
        const btn = ev.target.closest("[data-comp-sort]");
        if (!btn) return;
        state.portalCompSort = normalizeTopicSortOrder(btn.getAttribute("data-comp-sort"));
        renderExamSetsCatalog();
      });
    }

    document.getElementById("tab-btn-chapters").addEventListener("click", function () {
      const chaptersPanel = document.getElementById("tab-panel-chapters");
      const wasHidden = chaptersPanel.classList.contains("hidden");
      document.getElementById("tab-btn-chapters").classList.add("active");
      document.getElementById("tab-btn-history").classList.remove("active");
      chaptersPanel.classList.remove("hidden");
      document.getElementById("tab-panel-history").classList.add("hidden");
      if (wasHidden) triggerSmoothEnter(chaptersPanel, "ui-panel-enter");
    });

    document.getElementById("tab-btn-history").addEventListener("click", function () {
      const historyPanel = document.getElementById("tab-panel-history");
      const wasHidden = historyPanel.classList.contains("hidden");
      document.getElementById("tab-btn-history").classList.add("active");
      document.getElementById("tab-btn-chapters").classList.remove("active");
      historyPanel.classList.remove("hidden");
      document.getElementById("tab-panel-chapters").classList.add("hidden");
      if (wasHidden) triggerSmoothEnter(historyPanel, "ui-panel-enter");
    });

    document.getElementById("active-attempts-list").addEventListener("click", function (ev) {
      const resumeBtn = ev.target.closest("[data-resume-set-id]");
      if (resumeBtn) {
        startOrResumeExam(resumeBtn.getAttribute("data-resume-set-id") || "", false);
        return;
      }
      const reviewBtn = ev.target.closest("[data-review-att-id]");
      if (reviewBtn) {
        state.review.returnView = "view-portal";
        loadPastAttemptReview(reviewBtn.getAttribute("data-review-att-id") || "");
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

    // Exam controls
    document.getElementById("btn-exit-to-menu").addEventListener("click", exitExamToMenu);
    const toggleTimerBtn = document.getElementById("btn-toggle-timer-mode");
    if (toggleTimerBtn) {
      toggleTimerBtn.addEventListener("click", toggleExamTimerMode);
    }
    document.getElementById("btn-exit-demo").addEventListener("click", function () {
      stopExamTimer();
      showView("view-auth");
    });

    function openQuestionReportModal(ctx) {
      if (window.LineAskModule && typeof window.LineAskModule.openAskModal === "function") {
        window.LineAskModule.openAskModal(ctx);
      } else {
        showToast("ระบบถามผู้สอนทาง LINE กำลังโหลด กรุณาลองอีกครั้ง", "warning");
      }
    }
    window.__openQuestionReportModal = openQuestionReportModal;

    const buildSanitizedExamItems = function () {
      return (state.exam.questions || []).map(function (q) {
        return {
          questionText: q.questionText || "",
          questionImageUrl: q.questionImageUrl || "",
          questionType: q.questionType || "MC",
          choices: Array.isArray(q.choices) ? q.choices.slice() : [],
          choiceImages: Array.isArray(q.choiceImages) ? q.choiceImages.slice() : [],
          numericSubCount: q.numericSubCount || 1,
          numericSubLabels: Array.isArray(q.numericSubLabels) ? q.numericSubLabels.slice() : [],
          sourceLabel: q.sourceLabel || "",
          points: q.points || 0,
          isOutOfScope: Boolean(q.isOutOfScope),
        };
      });
    };

    const btnDlExamCur = document.getElementById("btn-exam-download-cur");
    if (btnDlExamCur) {
      btnDlExamCur.addEventListener("click", function () {
        if (!window.QuestionDownloader || typeof window.QuestionDownloader.openModal !== "function") return;
        const items = buildSanitizedExamItems();
        const title = state.exam.setTitle || "ชุดข้อสอบฟิสิกส์";
        window.QuestionDownloader.openModal({
          mode: "EXAM",
          title: title,
          filePrefix: title,
          items: items,
          currentIndex: state.exam.currentIndex || 0,
          defaultScope: "SINGLE",
        });
      });
    }

    const btnDlExamSet = document.getElementById("btn-exam-download-set");
    if (btnDlExamSet) {
      btnDlExamSet.addEventListener("click", function () {
        if (!window.QuestionDownloader || typeof window.QuestionDownloader.openModal !== "function") return;
        const items = buildSanitizedExamItems();
        const title = state.exam.setTitle || "ชุดข้อสอบฟิสิกส์";
        window.QuestionDownloader.openModal({
          mode: "EXAM",
          title: title,
          filePrefix: title,
          items: items,
          currentIndex: state.exam.currentIndex || 0,
          defaultScope: "ALL",
        });
      });
    }

    const btnReportExam = document.getElementById("btn-report-question");
    if (btnReportExam) {
      btnReportExam.addEventListener("click", function () {
        const qs = state.exam && state.exam.questions;
        if (!qs || !qs.length) return;
        const curIdx = state.exam.currentIndex || 0;
        const q = qs[curIdx];
        if (!q) return;
        openQuestionReportModal({
          setId: q.setId || state.exam.setId || "",
          setTitle: q.sourceTitle || state.exam.setTitle || q.setId || state.exam.setId || "",
          questionId: q.questionId || "",
          questionOrder: Number(q.questionOrder || q.seqNo || 0),
          seqNo: Number(q.seqNo || 0),
          sourceView: "EXAM",
          downloadTriggerFn: function () {
            if (!window.QuestionDownloader || typeof window.QuestionDownloader.openModal !== "function") return;
            const items = buildSanitizedExamItems();
            const title = state.exam.setTitle || "ชุดข้อสอบฟิสิกส์";
            window.QuestionDownloader.openModal({
              mode: "EXAM",
              title: title,
              filePrefix: title,
              items: items,
              currentIndex: curIdx,
              defaultScope: "SINGLE",
              defaultFormat: "IMAGE",
            });
          },
        });
      });
    }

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
      if (!q || isCurrentQuestionLocked()) return;
      delete state.exam.answers[q.questionId];
      renderCurrentQuestion();
      renderExamPalettes();
    });

    const checkQBtn = document.getElementById("btn-check-question");
    if (checkQBtn) {
      checkQBtn.addEventListener("click", checkCurrentReviewQuestion);
    }
    const toggleSolBtn = document.getElementById("btn-toggle-instant-solution");
    if (toggleSolBtn) {
      toggleSolBtn.addEventListener("click", toggleInstantQuestionSolution);
    }
    const examSortControls = document.getElementById("exam-topic-sort-controls");
    if (examSortControls) {
      examSortControls.addEventListener("click", function (ev) {
        const btn = ev.target.closest("[data-exam-sort]");
        if (!btn) return;
        switchLiveExamTopicSortOrder(btn.getAttribute("data-exam-sort") || "NEWEST_FIRST");
      });
    }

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
      if (isCurrentQuestionLocked()) return;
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
      const src = ev.currentTarget.getAttribute("src");
      if (src) openLightbox(src);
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
        invokeAdminDashboard(false);
      } else {
        showView("view-portal");
      }
    });
    document.getElementById("btn-retry-exam-set").addEventListener("click", function () {
      const s = state.review && state.review.summary;
      const targetSetId = (s && (s.setId || s.examMode)) || this.getAttribute("data-set-id") || "";
      const resumeOnly = this.getAttribute("data-resume-only") === "1";
      if (targetSetId) {
        startOrResumeExam(targetSetId, !resumeOnly);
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

  function getCurrentTheme() {
    return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  }

  function applyTheme(theme, persist) {
    const next = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEYS.THEME, next);
      } catch (_) {}
    }
    const metaTheme = document.getElementById("meta-theme-color");
    if (metaTheme) {
      metaTheme.setAttribute("content", next === "dark" ? "#060913" : "#f5f7fa");
    }
    const sunSvg =
      '<svg class="theme-toggle-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';
    const moonSvg =
      '<svg class="theme-toggle-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
    const iconHtml = next === "dark" ? sunSvg : moonSvg;
    const tipText = next === "dark" ? "สลับเป็นโหมดสว่าง" : "สลับเป็นโหมดมืด";

    const btnMain = document.getElementById("btn-theme-toggle");
    if (btnMain) {
      btnMain.innerHTML = iconHtml;
      btnMain.setAttribute("title", tipText);
      btnMain.setAttribute("aria-label", tipText);
      btnMain.setAttribute("aria-pressed", String(next === "dark"));
    }
    const btnExam = document.getElementById("btn-exam-theme-toggle");
    if (btnExam) {
      btnExam.innerHTML = iconHtml;
      btnExam.setAttribute("title", tipText);
      btnExam.setAttribute("aria-label", tipText);
      btnExam.setAttribute("aria-pressed", String(next === "dark"));
    }
  }

  function toggleTheme() {
    const next = getCurrentTheme() === "dark" ? "light" : "dark";
    applyTheme(next, true);
    if (state.currentView === "view-auth" && !state.sessionToken) {
      refreshAuthScreenState();
    }
  }

  async function boot() {
    applyTheme(getCurrentTheme(), false);
    const btnTheme = document.getElementById("btn-theme-toggle");
    if (btnTheme) btnTheme.addEventListener("click", toggleTheme);
    const btnExamTheme = document.getElementById("btn-exam-theme-toggle");
    if (btnExamTheme) btnExamTheme.addEventListener("click", toggleTheme);

    ingestUrlQueryOverrides();
    bindEvents();

    const { gasUrl } = getRuntimeConfig();

    const fetchPortalWithRetry = async function () {
      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          return await callApi("getPortalData", { sessionToken: state.sessionToken });
        } catch (err) {
          lastErr = err;
          if (isSessionAuthError(err)) throw err;
          if (attempt === 0) {
            await new Promise(function (resolve) {
              setTimeout(resolve, 900);
            });
          }
        }
      }
      throw lastErr || new Error("Network error");
    };

    const routeToAuthFallback = function (clearSession, toastMsg) {
      setSplashVisible(false);
      if (clearSession) {
        clearPersistedSessionToken();
        clearPortalCache();
        state.sessionToken = "";
      }
      document.documentElement.classList.remove("has-saved-session");
      refreshAuthScreenState();
      showView("view-auth");
      refreshPublicSystemPing();
      if (toastMsg) showToast(toastMsg, "warning", 5500);
    };

    const hasPendingAsk = function () {
      return Boolean(
        window.LineAskModule &&
          typeof window.LineAskModule.hasPendingAsk === "function" &&
          window.LineAskModule.hasPendingAsk()
      );
    };

    if (gasUrl && state.sessionToken) {
      const cachedPortal = readPortalCache();
      if (cachedPortal) {
        // Fast Path: 0ms instant entry from cached portal snapshot
        state.portalPillar = null;
        state.portalTopicSearch = "";
        state.portalGroupFilter = "ALL";
        applyPortalPayload(cachedPortal, { fromCache: true });

        if (hasPendingAsk()) {
          showView("view-portal");
          window.LineAskModule.handlePendingAskDeepLink();
        } else if (state.isAdmin) {
          showView("view-portal");
          ensureAdminModuleLoaded()
            .then(function () {
              // เปิดแดชบอร์ดครูอัตโนมัติเฉพาะถ้าผู้ใช้ยังอยู่ที่หน้าแรก (ไม่ได้กดเข้าหมวดอื่นไปก่อน)
              if (state.isAdmin && state.currentView === "view-portal" && !state.portalPillar) {
                invokeAdminDashboard(true);
              }
            })
            .catch(function () {});
        } else if (!state.isRegistered) {
          openProfileView(true);
        } else {
          showView("view-portal");
        }

        // Silent background revalidation (does NOT block UI or reset current view)
        fetchPortalWithRetry()
          .then(function (res) {
            if (res && state.sessionToken) {
              applyPortalPayload(res);
            }
          })
          .catch(function (err) {
            if (isSessionAuthError(err)) {
              routeToAuthFallback(true, "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง");
            }
          });
        return;
      }

      // First-time path (token exists but no cached portal snapshot yet): show clean splash, never flash Login
      setSplashVisible(true);
      try {
        const res = await fetchPortalWithRetry();
        setSplashVisible(false);
        state.portalPillar = null;
        state.portalTopicSearch = "";
        state.portalGroupFilter = "ALL";
        applyPortalPayload(res);
        if (state.isAdmin) {
          await invokeAdminDashboard(true);
          if (hasPendingAsk()) {
            window.LineAskModule.handlePendingAskDeepLink();
          }
          return;
        }
        if (!state.isRegistered) {
          openProfileView(true);
        } else {
          showView("view-portal");
          if (hasPendingAsk()) {
            window.LineAskModule.handlePendingAskDeepLink();
          }
        }
        return;
      } catch (err) {
        if (isSessionAuthError(err)) {
          routeToAuthFallback(true, "");
        } else {
          routeToAuthFallback(false, "การเชื่อมต่อขัดข้องชั่วคราว กรุณารีเฟรชหน้าเว็บอีกครั้ง");
        }
        return;
      }
    }

    routeToAuthFallback(false, "");
  }

  window.__PHYSICS_APP_BRIDGE__ = {
    STORAGE_KEYS: STORAGE_KEYS,
    state: state,
    callApi: callApi,
    escapeHtml: escapeHtml,
    setMathText: setMathText,
    attachImageErrorFallback: attachImageErrorFallback,
    showToast: showToast,
    showView: showView,
    triggerSmoothEnter: triggerSmoothEnter,
    openLightbox: openLightbox,
    getCategoryMeta: getCategoryMeta,
    getExamSetObj: getExamSetObj,
    getAllExamSetsList: getAllExamSetsList,
    getExamSetLabel: getExamSetLabel,
    normalizeClientImageUrl: normalizeClientImageUrl,
    formatYoutubeStartLabel: formatYoutubeStartLabel,
    parseYoutubeVideoInfo: parseYoutubeVideoInfo,
    buildYoutubeSolutionPlayerEl: buildYoutubeSolutionPlayerEl,
    applyPortalPayload: applyPortalPayload,
    formatStudentClassBadge: formatStudentClassBadge,
    renderPortalDashboard: renderPortalDashboard,
    renderExamSetsCatalog: renderExamSetsCatalog,
    openPortalPillar: openPortalPillar,
    openProfileView: openProfileView,
    toggleExamSetVisibility: toggleExamSetVisibility,
    getNumericFormatSpec: getNumericFormatSpec,
    formatHumanNumeric: formatHumanNumeric,
    parseClientNumericAnswerKey: parseClientNumericAnswerKey,
    formatReadableNumericKey: formatReadableNumericKey,
    formatDisplayAlternatives: formatDisplayAlternatives,
    loadPastAttemptReview: loadPastAttemptReview,
    startOrResumeExam: startOrResumeExam,
    isApiVersionAtLeast: isApiVersionAtLeast,
    isDownloadAllowed: function () {
      if (state.isAdmin) return true;
      return !state.systemStatus || state.systemStatus.allowQuestionDownload !== false;
    },
  };

  window.addEventListener("DOMContentLoaded", boot);
  window.addEventListener("load", function () {
    // Re-pass KaTeX once deferred scripts finish loading
    renderMathInNode(document.body);
  });
})();
