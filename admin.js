/**
 * ============================================================================
 * Admin Panel & Analytics Module (Lazy-loaded only after Teacher/Admin auth)
 * ============================================================================
 */
(function () {
  "use strict";

  const bridge = window.__PHYSICS_APP_BRIDGE__;
  if (!bridge) {
    throw new Error("Missing __PHYSICS_APP_BRIDGE__ for admin.js");
  }

  const {
    STORAGE_KEYS,
    state,
    callApi,
    escapeHtml,
    setMathText,
    attachImageErrorFallback,
    showToast,
    showView,
    openLightbox,
    getCategoryMeta,
    getExamSetObj,
    getAllExamSetsList,
    getExamSetLabel,
    normalizeClientImageUrl,
    formatYoutubeStartLabel,
    parseYoutubeVideoInfo,
    buildYoutubeSolutionPlayerEl,
    applyPortalPayload,
    formatStudentClassBadge,
    renderPortalDashboard,
    renderExamSetsCatalog,
    openProfileView,
    toggleExamSetVisibility,
    getNumericFormatSpec,
    formatHumanNumeric,
    parseClientNumericAnswerKey,
    formatReadableNumericKey,
    formatDisplayAlternatives,
    loadPastAttemptReview,
  } = bridge;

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

  function isAttemptScored(a) {
    return Boolean(
      a &&
        (a.status === "SUBMITTED" ||
          a.status === "TIMEOUT_SUBMITTED" ||
          (a.status === "IN_PROGRESS" && a.hasPartialProgress))
    );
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
      const hasLatestApi = isApiVersionAtLeast(res.apiVersion, 3, 14);
      if (!res.apiVersion || !Array.isArray(res.examSets)) {
        state.admin.needsBackendUpgrade = true;
      }
      if (upgradeBanner) upgradeBanner.classList.toggle("hidden", hasLatestApi);
      if (res.systemStatus) {
        state.systemStatus = {
          isOpen: res.systemStatus.isOpen !== false,
          closedMessage: res.systemStatus.closedMessage || "",
          allowQuestionDownload:
            typeof res.systemStatus.allowQuestionDownload === "boolean"
              ? res.systemStatus.allowQuestionDownload
              : !state.systemStatus || state.systemStatus.allowQuestionDownload !== false,
        };
        if (window.QuestionDownloader && typeof window.QuestionDownloader.syncVisibility === "function") {
          window.QuestionDownloader.syncVisibility();
        }
      }
      if (!state.admin.filters.autoInitializedExclude) {
        const hasNonAdminScored = (res.attempts || []).some(function (a) {
          return !a.isAdminAccount && isAttemptScored(a);
        });
        state.admin.filters.excludeAdmin = hasNonAdminScored;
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
          "รออัปเดตโค้ด Google Apps Script เป็นเวอร์ชัน 3.14-live-progress (ดูขั้นตอนด้านบน)";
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
    const isDlOpen = !state.systemStatus || state.systemStatus.allowQuestionDownload !== false;
    const pill = document.getElementById("admin-system-status-pill");
    const toggleBtn = document.getElementById("btn-admin-toggle-system");
    const dlPill = document.getElementById("admin-download-status-pill");
    const dlToggleBtn = document.getElementById("btn-admin-toggle-download");
    const subEl = document.getElementById("admin-subtitle");

    if (pill) {
      pill.className = isOpen ? "status-pill-open" : "status-pill-closed";
      pill.textContent = isOpen ? "🟢 เปิดระบบให้นักเรียนสอบอยู่" : "🔴 ปิดระบบสอบชั่วคราว (เฉพาะ Admin สอบทดสอบได้)";
    }
    if (toggleBtn) {
      toggleBtn.className = isOpen ? "btn btn-danger btn-sm" : "btn btn-primary btn-sm";
      toggleBtn.textContent = isOpen ? "ปิดระบบชั่วคราว" : "เปิดระบบให้นักเรียนสอบ";
    }
    if (dlPill) {
      dlPill.className = isDlOpen ? "status-pill-open status-pill-sub" : "status-pill-closed status-pill-sub";
      dlPill.textContent = isDlOpen ? "📥 เปิดดาวน์โหลดโจทย์อยู่" : "🚫 ปิดดาวน์โหลดโจทย์ชั่วคราว";
    }
    if (dlToggleBtn) {
      dlToggleBtn.className = isDlOpen ? "btn btn-secondary btn-sm" : "btn btn-primary btn-sm";
      dlToggleBtn.textContent = isDlOpen ? "ปิดดาวน์โหลดโจทย์" : "เปิดดาวน์โหลดโจทย์";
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
        if (s.category === "RETAKE") return;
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
    ["overview", "chapters", "attempts", "students", "sets", "reports", "settings"].forEach(function (k) {
      const panel = document.getElementById("admin-tab-" + k);
      if (panel) panel.classList.toggle("hidden", k !== tabKey);
    });
  }

  function getAttemptMaxScore(a) {
    return a && a.maxScore !== undefined && a.maxScore !== null && a.maxScore !== ""
      ? Number(a.maxScore)
      : 100;
  }

  function getAttemptPercent(a) {
    if (a.scorePercent !== undefined && a.scorePercent !== null && a.scorePercent !== "") {
      return Number(a.scorePercent);
    }
    const maxSc = getAttemptMaxScore(a);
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
    const inProgressScored = inProgress.filter(function (a) {
      return Boolean(a.hasPartialProgress);
    });
    const scored = filteredAttempts.filter(isAttemptScored);

    const activeStudentEmails = {};
    let sumPct = 0;
    let sumDur = 0;
    const pctScores = [];
    const scoredIdSet = {};

    scored.forEach(function (a) {
      const pct = getAttemptPercent(a);
      activeStudentEmails[a.gmail] = true;
      scoredIdSet[a.attemptId] = true;
      sumPct += pct;
      pctScores.push(pct);
    });
    submitted.forEach(function (a) {
      sumDur += Number(a.durationSeconds || 0);
    });

    const nSub = submitted.length;
    const nScored = scored.length;
    const sortedScores = pctScores.slice().sort(function (x, y) { return x - y; });
    let medianScore = 0;
    if (nScored > 0) {
      const mid = Math.floor(nScored / 2);
      medianScore = nScored % 2 === 1 ? sortedScores[mid] : (sortedScores[mid - 1] + sortedScores[mid]) / 2;
    }

    // Score distribution 10 buckets (0-9% .. 90-100%)
    const distLabels = ["0-9", "10-19", "20-29", "30-39", "40-49", "50-59", "60-69", "70-79", "80-89", "90-100"];
    const distCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    pctScores.forEach(function (sc) {
      const idx = sc >= 100 ? 9 : Math.max(0, Math.min(9, Math.floor(sc / 10)));
      distCounts[idx] += 1;
    });

    // Chronological trend (oldest -> newest, up to 40)
    const trendPoints = scored
      .slice()
      .reverse()
      .slice(-40)
      .map(function (a) {
        return {
          attemptId: a.attemptId,
          studentName: a.studentFullName,
          submittedAt: a.submittedAt || a.lastCheckedAt || a.startedAt,
          totalScore: getAttemptPercent(a),
          rawScore: Number(a.totalScore || 0),
          maxScore: getAttemptMaxScore(a),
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
    scored.forEach(function (a) {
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
      if (!scoredIdSet[attId]) return;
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
    const allQuestionStats = Object.keys(qStats)
      .map(function (qid) {
        const st = qStats[qid];
        if (!st || st.total <= 0) return null;
        const wrongTotal = st.total - st.correct;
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
          wrongPercent: Math.round((wrongTotal * 1000) / st.total) / 10,
          wrongRate: wrongTotal / st.total,
          topWrongLabel: wrongLabel,
        };
      })
      .filter(Boolean);

    const questionStatsById = {};
    allQuestionStats.forEach(function (item) {
      questionStatsById[item.questionId] = item;
    });

    const hardestQuestions = allQuestionStats
      .filter(function (q) {
        return q.wrong > 0;
      })
      .sort(function (a, b) {
        if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy;
        return b.wrong - a.wrong;
      })
      .slice(0, 15);

    return {
      students: filteredStudents,
      attempts: filteredAttempts,
      scored: scored,
      submitted: submitted,
      inProgressCount: inProgress.length,
      inProgressScoredCount: inProgressScored.length,
      kpis: {
        totalRegistered: filteredStudents.length,
        activeStudents: Object.keys(activeStudentEmails).length,
        scoredCount: nScored,
        submittedCount: nSub,
        inProgressScoredCount: inProgressScored.length,
        avgTotal: nScored > 0 ? sumPct / nScored : 0,
        maxScore: nScored > 0 ? Math.max.apply(null, pctScores) : 0,
        minScore: nScored > 0 ? Math.min.apply(null, pctScores) : 0,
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
      allQuestionStats: allQuestionStats,
      questionStatsById: questionStatsById,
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


  function updateAdminReportsBadge() {
    const reports = (state.admin.data && Array.isArray(state.admin.data.reports)) ? state.admin.data.reports : [];
    const openCnt = reports.filter(function (r) { return r.status !== "RESOLVED"; }).length;
    const badge = document.getElementById("admin-reports-count-badge");
    if (badge) {
      badge.textContent = String(openCnt);
      badge.classList.toggle("tab-badge-danger", openCnt > 0);
    }
  }

  async function refreshAdminReports() {
    const btn = document.getElementById("btn-admin-refresh-reports");
    if (btn) { btn.disabled = true; btn.textContent = "⏳ กำลังโหลด..."; }
    try {
      const res = await callApi("adminGetReports", { sessionToken: state.sessionToken });
      if (!state.admin.data) state.admin.data = {};
      state.admin.data.reports = Array.isArray(res.reports) ? res.reports : [];
      updateAdminReportsBadge();
      renderAdminReportsTab();
    } catch (err) {
      showToast("โหลดรายการแจ้งโจทย์ผิดไม่สำเร็จ: " + String((err && err.message) || err), "danger", 5000);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "↻ รีเฟรช"; }
    }
  }

  async function openQuestionEditorFromReport(setId, questionId) {
    if (!setId || !questionId) {
      showToast("รายการนี้ไม่มีรหัสชุดข้อสอบหรือรหัสข้อครบถ้วน", "warning");
      return;
    }
    showToast("กำลังเปิดหน้าแก้ไขโจทย์ " + questionId + "...", "info", 2500);
    try {
      const res = await callApi("adminGetSetQuestions", {
        sessionToken: state.sessionToken,
        setId: setId,
      });
      const list = Array.isArray(res.questions) ? res.questions : [];
      state.admin.manageQuestionsSet = res.set || getExamSetObj(setId);
      state.admin.manageQuestionsList = list;
      const found = list.find(function (q) { return String(q.questionId || "") === String(questionId); });
      if (!found) {
        showToast("ไม่พบข้อ " + questionId + " ในชุด " + setId + " (อาจถูกย้ายหรือลบไปแล้ว)", "warning", 5000);
        return;
      }
      openEditQuestionModal(setId, found);
    } catch (err) {
      showToast("เปิดแก้ไขโจทย์ไม่สำเร็จ: " + String((err && err.message) || err), "danger", 5000);
    }
  }

  function renderAdminReportsTab() {
    const listEl = document.getElementById("admin-reports-list");
    const sumEl = document.getElementById("admin-reports-summary");
    const filterEl = document.getElementById("admin-reports-filter");
    if (!listEl) return;

    const allReports = (state.admin.data && Array.isArray(state.admin.data.reports)) ? state.admin.data.reports : [];
    const openCnt = allReports.filter(function (r) { return r.status !== "RESOLVED"; }).length;
    const resolvedCnt = allReports.length - openCnt;
    if (sumEl) {
      sumEl.textContent = "รอตรวจสอบ " + openCnt + " รายการ • แก้ไขแล้ว " + resolvedCnt + " รายการ (ทั้งหมด " + allReports.length + " รายการ)";
    }

    const filterVal = filterEl ? filterEl.value : "OPEN";
    const filtered = allReports.filter(function (r) {
      if (filterVal === "OPEN") return r.status !== "RESOLVED";
      if (filterVal === "RESOLVED") return r.status === "RESOLVED";
      return true;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = '<div style="padding:32px; text-align:center; color:var(--ink-muted);">ไม่มีรายการแจ้งปัญหาในหมวดนี้ 🎉</div>';
      return;
    }

    listEl.innerHTML = filtered.map(function (r) {
      const isRes = r.status === "RESOLVED";
      const qLabel = r.questionOrder > 0 ? "ข้อที่ " + r.questionOrder : r.questionId;
      const viewTxt = r.sourceView === "REVIEW" ? "หน้าตรวจเฉลย" : "ระหว่างทำข้อสอบ";
      return (
        '<div class="admin-report-card ' + (isRes ? "is-resolved" : "") + '" data-report-id="' + escapeHtml(r.reportId) + '">' +
        '<div class="admin-report-head">' +
        '<div class="admin-report-meta">' +
        '<span class="report-status-pill ' + (isRes ? "resolved" : "open") + '">' + (isRes ? "✓ แก้ไขแล้ว" : "● รอตรวจสอบ") + "</span>" +
        '<span class="report-issue-pill">' + escapeHtml(r.issueType || "แจ้งปัญหา") + "</span>" +
        '<strong>' + escapeHtml(r.setTitle || r.setId || "ไม่ระบุชุด") + " • " + escapeHtml(qLabel) + "</strong>" +
        '<code style="font-size:12px; color:var(--ink-muted);">' + escapeHtml(r.questionId) + "</code>" +
        "</div>" +
        '<span style="font-size:12px; color:var(--ink-muted);">' + escapeHtml(r.reportedAt || "") + "</span>" +
        "</div>" +
        (r.detail ? '<div class="admin-report-detail">' + escapeHtml(r.detail) + "</div>" : "") +
        '<div class="admin-report-footer">' +
        '<span>ผู้แจ้ง: <strong>' + escapeHtml(r.studentName || "-") + "</strong> (" + escapeHtml(r.studentEmail || "-") + ") • จาก" + viewTxt +
        (isRes && r.resolvedAt ? " • ปิดงานเมื่อ " + escapeHtml(r.resolvedAt) : "") + "</span>" +
        '<div class="admin-report-actions">' +
        (r.setId && r.questionId
          ? '<button type="button" class="btn btn-primary btn-sm btn-rpt-edit-q" data-set-id="' + escapeHtml(r.setId) + '" data-qid="' + escapeHtml(r.questionId) + '">✏️ แก้ไขโจทย์ข้อนี้</button>'
          : "") +
        '<button type="button" class="btn btn-secondary btn-sm btn-rpt-toggle" data-report-id="' + escapeHtml(r.reportId) + '" data-next-status="' + (isRes ? "OPEN" : "RESOLVED") + '">' +
        (isRes ? "↺ เปิดรอตรวจใหม่" : "✓ แก้ไขแล้ว") + "</button>" +
        '<button type="button" class="btn btn-ghost btn-sm btn-rpt-delete" data-report-id="' + escapeHtml(r.reportId) + '" style="color:#b91c1c;">ลบ</button>' +
        "</div></div></div>"
      );
    }).join("");

    listEl.querySelectorAll(".btn-rpt-edit-q").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openQuestionEditorFromReport(btn.getAttribute("data-set-id"), btn.getAttribute("data-qid"));
      });
    });

    listEl.querySelectorAll(".btn-rpt-toggle").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const rid = btn.getAttribute("data-report-id");
        const nextStatus = btn.getAttribute("data-next-status");
        btn.disabled = true;
        try {
          const res = await callApi("adminUpdateReportStatus", {
            sessionToken: state.sessionToken,
            reportId: rid,
            status: nextStatus,
          });
          const item = (state.admin.data.reports || []).find(function (x) { return x.reportId === rid; });
          if (item) {
            item.status = nextStatus;
            item.resolvedAt = nextStatus === "RESOLVED" ? "เมื่อสักครู่" : "";
          }
          updateAdminReportsBadge();
          renderAdminReportsTab();
          showToast(res.message || "อัปเดตสถานะเรียบร้อย", "success");
        } catch (err) {
          showToast("อัปเดตสถานะไม่สำเร็จ: " + String((err && err.message) || err), "danger");
          btn.disabled = false;
        }
      });
    });

    listEl.querySelectorAll(".btn-rpt-delete").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const rid = btn.getAttribute("data-report-id");
        if (!window.confirm("ต้องการลบรายการแจ้งปัญหานี้ใช่หรือไม่?")) return;
        btn.disabled = true;
        try {
          await callApi("adminDeleteReport", { sessionToken: state.sessionToken, reportId: rid });
          state.admin.data.reports = (state.admin.data.reports || []).filter(function (x) { return x.reportId !== rid; });
          updateAdminReportsBadge();
          renderAdminReportsTab();
          showToast("ลบรายการเรียบร้อยแล้ว", "success");
        } catch (err) {
          showToast("ลบรายการไม่สำเร็จ: " + String((err && err.message) || err), "danger");
          btn.disabled = false;
        }
      });
    });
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
        " ครั้ง" +
        (analytics.inProgressScoredCount > 0
          ? " • ทำคืบหน้ามีคะแนน " + analytics.inProgressScoredCount + " รอบ"
          : "") +
        " (ทั้งหมดในระบบ " +
        (state.admin.data.attempts || []).length +
        " รอบ)";
    }
    document.getElementById("admin-attempts-count-badge").textContent = String((state.admin.data.attempts || []).length);
    document.getElementById("admin-students-count-badge").textContent = String((state.admin.data.students || []).length);
    const setsBadge = document.getElementById("admin-sets-count-badge");
    if (setsBadge) setsBadge.textContent = String((state.admin.data.examSets || []).length);
    updateAdminReportsBadge();
    renderAdminReportsTab();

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
      '<p class="kpi-label">รอบที่มีคะแนนแล้ว</p>' +
      '<p class="kpi-value">' + k.scoredCount + "</p>" +
      '<p class="kpi-sub">ส่งครบชุด ' + k.submittedCount + " • กำลังทำ " + analytics.inProgressCount + " รอบ" +
      (k.inProgressScoredCount > 0 ? " (ตรวจแล้วบางข้อ " + k.inProgressScoredCount + ")" : "") +
      "</p>" +
      "</div>" +
      '<div class="kpi-card">' +
      '<p class="kpi-label">คะแนนเฉลี่ยรวม (%)</p>' +
      '<p class="kpi-value">' + (k.scoredCount > 0 ? k.avgTotal.toFixed(1) + "%" : "—") + "</p>" +
      '<p class="kpi-sub">คิดเป็นเปอร์เซ็นต์เทียบคะแนนเต็มของข้อที่ทำ</p>' +
      "</div>" +
      '<div class="kpi-card">' +
      '<p class="kpi-label">สูงสุด / มัธยฐาน / ต่ำสุด</p>' +
      '<p class="kpi-value">' + (k.scoredCount > 0 ? k.maxScore.toFixed(1) + "%" : "—") + "</p>" +
      '<p class="kpi-sub">มัธยฐาน ' + (k.scoredCount > 0 ? k.medianScore.toFixed(1) + "%" : "—") + " • ต่ำสุด " + (k.scoredCount > 0 ? k.minScore.toFixed(1) + "%" : "—") + "</p>" +
      "</div>" +
      '<div class="kpi-card">' +
      '<p class="kpi-label">เวลาทำข้อสอบเฉลี่ย</p>' +
      '<p class="kpi-value" style="font-size:22px;">' + (k.submittedCount > 0 ? formatSecThaiMin(k.avgDurationSec) : "—") + "</p>" +
      '<p class="kpi-sub">เฉลี่ยจากชุดข้อสอบที่ส่งตรวจครบชุดแล้ว</p>' +
      "</div>" +
      '<div class="kpi-card">' +
      '<p class="kpi-label">บทที่ควรเร่งทบทวนที่สุด</p>' +
      '<p class="kpi-value" style="font-size:22px; color:var(--status-danger);">' + (weakCh ? weakCh.accuracy.toFixed(1) + "%" : "—") + "</p>" +
      '<p class="kpi-sub">' + (weakCh ? "บทที่ " + weakCh.chapterNo + " " + escapeHtml(weakCh.chapterName) : "ยังไม่มีข้อมูลรายบท") + "</p>" +
      "</div>";

    // Score Distribution Histogram
    const distBox = document.getElementById("admin-score-dist-chart");
    if (k.scoredCount === 0) {
      distBox.innerHTML = '<div style="text-align:center; padding:42px 12px; color:var(--ink-muted); font-size:14px;">ยังไม่มีชุดข้อสอบที่มีคะแนนตามตัวกรองที่เลือก</div>';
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

    // Full Per-Question Accuracy Analytics (ทุกข้อที่มีคนทำ • % ถูก • ผิดเยอะ/ผิดน้อย)
    const hardBox = document.getElementById("admin-hardest-questions-wrap");
    const kpiStrip = document.getElementById("admin-item-kpi-strip");
    const allItems = Array.isArray(analytics.allQuestionStats) ? analytics.allQuestionStats : [];

    const itemSort = state.admin.itemSort || "accAsc";
    const itemLevel = state.admin.itemLevel || "ALL";
    const itemSearch = String(state.admin.itemSearch || "").trim().toLowerCase();

    const sortSel = document.getElementById("admin-item-sort");
    if (sortSel && sortSel.value !== itemSort) sortSel.value = itemSort;
    const levelSel = document.getElementById("admin-item-level");
    if (levelSel && levelSel.value !== itemLevel) levelSel.value = itemLevel;

    let lowCnt = 0;
    let midCnt = 0;
    let highCnt = 0;
    allItems.forEach(function (q) {
      if (q.accuracy < 50) lowCnt++;
      else if (q.accuracy < 80) midCnt++;
      else highCnt++;
    });

    if (kpiStrip) {
      kpiStrip.innerHTML =
        '<button type="button" class="admin-item-kpi-chip' + (itemLevel === "ALL" ? " active" : "") + '" data-item-level-chip="ALL">ทั้งหมด <strong>' + allItems.length + "</strong> ข้อ</button>" +
        '<button type="button" class="admin-item-kpi-chip is-low' + (itemLevel === "LOW" ? " active" : "") + '" data-item-level-chip="LOW">🔴 ผิดเยอะ (&lt;50%) <strong>' + lowCnt + "</strong></button>" +
        '<button type="button" class="admin-item-kpi-chip is-mid' + (itemLevel === "MID" ? " active" : "") + '" data-item-level-chip="MID">🟡 ปานกลาง (50–79%) <strong>' + midCnt + "</strong></button>" +
        '<button type="button" class="admin-item-kpi-chip is-high' + (itemLevel === "HIGH" ? " active" : "") + '" data-item-level-chip="HIGH">🟢 ผิดน้อย (≥80%) <strong>' + highCnt + "</strong></button>";
      kpiStrip.querySelectorAll("[data-item-level-chip]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const nextLvl = btn.getAttribute("data-item-level-chip") || "ALL";
          state.admin.itemLevel = nextLvl;
          if (levelSel) levelSel.value = nextLvl;
          const curA = getFilteredAdminAnalytics();
          if (curA) renderAdminChaptersTab(curA);
        });
      });
    }

    if (allItems.length === 0) {
      hardBox.innerHTML = '<div style="padding:24px; text-align:center; color:var(--ink-muted);">ยังไม่มีข้อมูลการทำข้อสอบรายข้อตามตัวกรองที่เลือก</div>';
      return;
    }

    const filteredItems = allItems
      .filter(function (q) {
        if (itemLevel === "LOW" && q.accuracy >= 50) return false;
        if (itemLevel === "MID" && (q.accuracy < 50 || q.accuracy >= 80)) return false;
        if (itemLevel === "HIGH" && q.accuracy < 80) return false;
        if (!itemSearch) return true;
        const hay = (
          (q.questionId || "") + " " +
          (q.setTitle || "") + " " +
          (q.setId || "") + " " +
          "บทที่ " + (q.chapterNo || "") + " " +
          (q.chapterName || "") + " " +
          (q.yearBE ? "ปี " + q.yearBE : "")
        ).toLowerCase();
        return hay.indexOf(itemSearch) !== -1;
      })
      .slice()
      .sort(function (a, b) {
        if (itemSort === "accDesc") {
          if (a.accuracy !== b.accuracy) return b.accuracy - a.accuracy;
          return b.total - a.total;
        }
        if (itemSort === "wrongDesc") {
          if (a.wrong !== b.wrong) return b.wrong - a.wrong;
          return a.accuracy - b.accuracy;
        }
        if (itemSort === "totalDesc") {
          if (a.total !== b.total) return b.total - a.total;
          return a.accuracy - b.accuracy;
        }
        if (itemSort === "qidAsc") {
          return String(a.questionId || "").localeCompare(String(b.questionId || ""), "th");
        }
        // default: accAsc (ผิดเยอะ -> ผิดน้อย)
        if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy;
        if (a.wrong !== b.wrong) return b.wrong - a.wrong;
        return b.total - a.total;
      });

    if (filteredItems.length === 0) {
      hardBox.innerHTML = '<div style="padding:24px; text-align:center; color:var(--ink-muted);">ไม่พบข้อสอบที่ตรงกับคำค้นหรือระดับความแม่นยำที่เลือก</div>';
      return;
    }

    let hHtml = analytics.logsTruncated
      ? '<div style="padding:10px 14px; background:var(--status-warn-bg); font-size:12.5px; color:var(--status-warn); border-bottom:1px solid var(--border-subtle);">หมายเหตุ: วิเคราะห์จากบันทึกรายข้อ 15,000 รายการล่าสุด</div>'
      : "";
    hHtml +=
      '<table class="admin-table admin-table-items">' +
      "<colgroup>" +
      '<col style="width:5%;">' +
      '<col style="width:17%;">' +
      '<col style="width:23.5%;">' +
      '<col style="width:6.5%;">' +
      '<col style="width:9.5%;">' +
      '<col style="width:16.5%;">' +
      '<col style="width:13.5%;">' +
      '<col style="width:8.5%;">' +
      "</colgroup>" +
      "<thead><tr>" +
      '<th class="col-center">#</th>' +
      "<th>รหัสข้อสอบ</th>" +
      "<th>ชุด / บทเรียน</th>" +
      '<th class="col-center" title="จำนวนครั้งที่ทำ">ทำ</th>' +
      '<th class="col-center">ถูก / ผิด</th>' +
      "<th>% ตอบถูก</th>" +
      "<th>คำตอบผิดยอดนิยม</th>" +
      '<th class="col-center">ดูโจทย์</th>' +
      "</tr></thead><tbody>";
    filteredItems.forEach(function (q, idx) {
      const setOrYr = q.setTitle || (q.yearBE ? "ปี " + q.yearBE : "—");
      const chapterLabel =
        (Number(q.chapterNo || 0) > 0 ? "บทที่ " + q.chapterNo + " " : "") +
        (q.chapterName || "—");
      const normSet = String(setOrYr).replace(/[\s:]+/g, "").toLowerCase();
      const normChap = String(chapterLabel).replace(/[\s:]+/g, "").toLowerCase();
      let setChapHtml = "";
      if (normSet && normChap && normSet === normChap) {
        setChapHtml =
          '<div class="adm-item-set-title">' + escapeHtml(chapterLabel) + "</div>" +
          (String(q.setId || "").indexOf("REVIEW_") === 0
            ? '<div class="adm-item-chapter-sub">ทบทวนบทเรียน</div>'
            : "");
      } else {
        setChapHtml =
          '<div class="adm-item-set-title">' + escapeHtml(setOrYr) + "</div>" +
          '<div class="adm-item-chapter-sub">' + escapeHtml(chapterLabel) + "</div>";
      }
      const qTypeLabel = q.questionType === "NUM" ? "เติมคำ" : "ปรนัย";
      const rawWrong = String(q.topWrongLabel || "—");
      const wrongDisplay = rawWrong.length > 28 ? rawWrong.slice(0, 26) + "…" : rawWrong;
      const barColor = q.accuracy >= 80 ? "var(--status-success)" : q.accuracy >= 50 ? "#d97706" : "var(--status-danger)";
      const viewBtnHtml = q.setId
        ? '<button type="button" class="btn btn-secondary btn-adm-view-q" data-view-set-id="' + escapeHtml(q.setId) + '" data-view-qid="' + escapeHtml(q.questionId) + '">ดูโจทย์</button>'
        : "—";
      hHtml +=
        "<tr>" +
        '<td class="col-center" style="font-family:var(--font-mono); font-weight:700;">' + (idx + 1) + "</td>" +
        '<td><div class="adm-item-qid">' + escapeHtml(q.questionId) + '</div><span class="adm-item-type-tag">' + qTypeLabel + "</span></td>" +
        "<td>" + setChapHtml + "</td>" +
        '<td class="col-center" style="font-family:var(--font-mono); font-weight:600;">' + q.total + "</td>" +
        '<td class="col-center" style="font-family:var(--font-mono); white-space:nowrap;"><span style="color:var(--status-success); font-weight:600;">' + q.correct + '</span> / <span style="color:var(--status-danger); font-weight:700;">' + q.wrong + "</span></td>" +
        '<td><div class="acc-bar-wrap"><div class="acc-track"><div class="acc-fill" style="width:' + q.accuracy + "%; background:" + barColor + ';"></div></div><span class="acc-val" style="color:' + barColor + '; font-weight:700;">' + q.accuracy.toFixed(1) + "%</span></div></td>" +
        '<td class="adm-item-wrong-cell" title="' + escapeHtml(rawWrong) + '">' + escapeHtml(wrongDisplay) + "</td>" +
        '<td class="col-center">' + viewBtnHtml + "</td>" +
        "</tr>";
    });
    hHtml += "</tbody></table>";
    hardBox.innerHTML = hHtml;

    hardBox.querySelectorAll(".btn-adm-view-q").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const sid = btn.getAttribute("data-view-set-id") || "";
        const qid = btn.getAttribute("data-view-qid") || "";
        if (sid && qid && window.LineAskModule && typeof window.LineAskModule.openTeacherSetQuestionViewer === "function") {
          window.LineAskModule.openTeacherSetQuestionViewer(sid, qid);
        } else {
          showToast("ไม่สามารถเปิดดูโจทย์ข้อนี้ได้", "warning");
        }
      });
    });
  }

  function getStatusBadgeHtml(status, att) {
    if (status === "SUBMITTED") {
      if (att && att.isPartialAttempt && Number(att.totalQuestions || 0) > 0) {
        return (
          '<span class="status-badge submitted">ส่งแล้ว (' +
          Number(att.attemptedCount || 0) +
          "/" +
          Number(att.totalQuestions) +
          " ข้อ)</span>"
        );
      }
      return '<span class="status-badge submitted">ส่งแล้ว</span>';
    }
    if (status === "TIMEOUT_SUBMITTED") return '<span class="status-badge timeout">หมดเวลาสอบ</span>';
    if (status === "IN_PROGRESS") {
      if (att && att.hasPartialProgress) {
        const cnt = Number(att.attemptedCount !== undefined ? att.attemptedCount : att.checkedCount || 0);
        const tot = Number(att.totalQuestions || 0);
        return (
          '<span class="status-badge inprogress-scored">ทำคืบหน้า (' +
          cnt +
          (tot > 0 ? "/" + tot : "") +
          " ข้อ)</span>"
        );
      }
      return '<span class="status-badge inprogress">กำลังทำอยู่</span>';
    }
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

      if (stFilter === "SCORED_ALL" && !isAttemptScored(a)) return false;
      if (stFilter === "SUBMITTED_ALL" && a.status !== "SUBMITTED" && a.status !== "TIMEOUT_SUBMITTED") return false;
      if (stFilter !== "ALL" && stFilter !== "SUBMITTED_ALL" && stFilter !== "SCORED_ALL" && a.status !== stFilter) return false;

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
      const isScored = isAttemptScored(a);
      const cMeta = getCategoryMeta(a.category);
      const setLabel = getExamSetLabel(a.setId || a.examMode, a.setTitle);
      const maxSc = getAttemptMaxScore(a);
      const pct = getAttemptPercent(a);
      const clsBadge = formatStudentClassBadge(a);
      const stuMeta = [a.gmail, clsBadge, a.studentId ? "รหัส " + a.studentId : ""].filter(Boolean).join(" • ");
      const attCnt = Number(a.attemptedCount !== undefined ? a.attemptedCount : a.checkedCount || 0);
      const totQ = Number(a.totalQuestions || 0);
      const corCnt = Number(a.correctCount || 0);
      const timeCell = a.submittedAt || (a.lastCheckedAt ? "ตรวจล่าสุด " + a.lastCheckedAt : a.startedAt);
      const partialMeta =
        isScored && totQ > 0 && attCnt > 0
          ? " • ทำ " + attCnt + "/" + totQ + " ข้อ (ถูก " + corCnt + ")"
          : "";

      html +=
        "<tr>" +
        '<td><input type="checkbox" class="adm-att-chk" data-att-id="' + escapeHtml(a.attemptId) + '"' + checked + " /></td>" +
        '<td style="font-size:12.5px;">' +
        '<div style="font-family:var(--font-mono); color:var(--ink-primary);">' + escapeHtml(timeCell) + "</div>" +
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
        "<td>" + getStatusBadgeHtml(a.status, a) + "</td>" +
        '<td style="font-family:var(--font-mono);">' +
        (isScored
          ? '<strong style="font-size:15px; color:var(--brand-navy);">' + a.totalScore + "</strong>/" + maxSc +
            '<div style="font-size:11px; color:var(--ink-muted);">(' + pct.toFixed(1) + "%) • ปรนัย " + a.mcScore + " • เติม " + a.numScore +
            escapeHtml(partialMeta) +
            (Number(a.passScorePercent || 0) > 0
              ? (a.passed ? ' <span style="color:var(--status-success); font-weight:700;">• ผ่าน</span>' : ' <span style="color:var(--status-warn); font-weight:700;">• ไม่ผ่าน</span>')
              : "") +
            "</div>"
          : "—") +
        "</td>" +
        '<td style="font-size:12.5px; font-family:var(--font-mono);">' + escapeHtml(a.status === "IN_PROGRESS" ? "กำลังทำ" : (a.durationDisplay || "—")) + "</td>" +
        "<td><div style=\"display:flex; gap:6px; flex-wrap:wrap;\">" +
        (isScored
          ? '<button type="button" class="btn btn-secondary btn-sm btn-adm-view-review" data-att-id="' + escapeHtml(a.attemptId) + '">ดูใบตรวจ</button>'
          : "") +
        '<button type="button" class="btn btn-danger btn-sm btn-adm-del-att" data-att-id="' + escapeHtml(a.attemptId) + '" data-att-label="' + escapeHtml(a.studentFullName + " (" + (a.submittedAt || a.lastCheckedAt || a.startedAt) + ")") + '">ลบ</button>' +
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

    const scoredByEmail = {};
    (data.attempts || []).forEach(function (a) {
      if (isAttemptScored(a)) {
        if (!scoredByEmail[a.gmail]) scoredByEmail[a.gmail] = [];
        scoredByEmail[a.gmail].push(a);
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
      const attList = scoredByEmail[st.gmail] || [];
      let latestHtml = "—";
      if (attList.length > 0) {
        const latest = attList[0];
        const latestPct = getAttemptPercent(latest);
        const maxSc = getAttemptMaxScore(latest);
        const latestAttCnt = Number(latest.attemptedCount !== undefined ? latest.attemptedCount : latest.checkedCount || 0);
        const latestTotQ = Number(latest.totalQuestions || 0);
        const partialTag =
          (latest.status === "IN_PROGRESS" || latest.isPartialAttempt) && latestTotQ > 0 && latestAttCnt > 0
            ? ' <span style="font-size:11px; color:var(--brand-blue);">(' + latestAttCnt + "/" + latestTotQ + " ข้อ)</span>"
            : "";
        let deltaHtml = "";
        if (attList.length > 1) {
          const prevPct = getAttemptPercent(attList[1]);
          const diff = Math.round((latestPct - prevPct) * 10) / 10;
          if (diff > 0) deltaHtml = ' <span style="color:var(--status-success); font-size:12px; font-weight:700;">(+▲' + diff + "%)</span>";
          else if (diff < 0) deltaHtml = ' <span style="color:var(--status-danger); font-size:12px; font-weight:700;">(▼' + diff + "%)</span>";
        }
        latestHtml = '<strong style="font-family:var(--font-mono);">' + latest.totalScore + "/" + maxSc + "</strong> (" + latestPct.toFixed(1) + "%)" + partialTag + deltaHtml;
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
    const scored = stuAttempts.filter(isAttemptScored);

    const fullName = stu ? (stu.firstName + " " + stu.lastName).trim() : target;
    document.getElementById("student-detail-title").textContent = "วิเคราะห์ผลรายบุคคล: " + fullName;

    const aggByAtt = data.attemptChapterAgg || {};
    const chTotals = {};
    scored.forEach(function (a) {
      const m = aggByAtt[a.attemptId];
      if (!m) return;
      Object.keys(m).forEach(function (chKey) {
        const chNo = Number(chKey);
        if (!chTotals[chNo]) chTotals[chNo] = [0, 0];
        chTotals[chNo][0] += Number(m[chKey][0] || 0);
        chTotals[chNo][1] += Number(m[chKey][1] || 0);
      });
    });

    const trendPts = scored
      .slice()
      .reverse()
      .map(function (a) {
        return {
          attemptId: a.attemptId,
          studentName: fullName,
          submittedAt: a.submittedAt || a.lastCheckedAt || a.startedAt,
          totalScore: getAttemptPercent(a),
          rawScore: Number(a.totalScore || 0),
          maxScore: getAttemptMaxScore(a),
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
            const isSc = isAttemptScored(a);
            const maxSc = getAttemptMaxScore(a);
            const pct = getAttemptPercent(a);
            const attCnt = Number(a.attemptedCount !== undefined ? a.attemptedCount : a.checkedCount || 0);
            const totQ = Number(a.totalQuestions || 0);
            const partialNote = isSc && totQ > 0 && attCnt > 0 ? " (" + attCnt + "/" + totQ + " ข้อ)" : "";
            return (
              "<tr>" +
              '<td style="font-family:var(--font-mono); font-size:12.5px;">' + escapeHtml(a.submittedAt || (a.lastCheckedAt ? "ตรวจล่าสุด " + a.lastCheckedAt : a.startedAt)) + "</td>" +
              '<td style="font-size:12.5px;">' + escapeHtml(getExamSetLabel(a.setId || a.examMode, a.setTitle)) + "</td>" +
              "<td>" + getStatusBadgeHtml(a.status, a) + "</td>" +
              '<td style="font-family:var(--font-mono);">' + (isSc ? "<strong>" + a.totalScore + "</strong>/" + maxSc + " (" + pct.toFixed(1) + "%)" + escapeHtml(partialNote) : "—") + "</td>" +
              '<td><div style="display:flex; gap:6px;">' +
              (isSc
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
      "<span>มีคะแนนแล้ว: <strong>" + scored.length + " รอบ</strong>" + (submitted.length !== scored.length ? " (ส่งครบชุด " + submitted.length + ")" : "") + "</span>" +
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
      return s.category !== "RETAKE" && (catFilter === "ALL" || s.category === catFilter);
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
      defaultCat === "LESSON"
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
    document.getElementById("seted-sample-count").value = isNew ? 0 : Number(setObj.sampleCount || 0);
    document.getElementById("seted-pass-percent").value = isNew ? 0 : Number(setObj.passScorePercent || 0);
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
      showToast("กรุณาอัปเดตโค้ดหลังบ้าน Google Apps Script เป็นเวอร์ชัน 3.14-live-progress ก่อนอัปโหลดรูปภาพ", "warn", 6000);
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
          friendlyMsg = "หลังบ้านยังเป็นเวอร์ชันเดิม กรุณา Deploy Apps Script เวอร์ชัน 3.14-live-progress ก่อน";
        } else if (
          (rawMsg.indexOf("googleapis.com/auth/drive") !== -1 ||
            rawMsg.indexOf("You do not have permission to call DriveApp") !== -1) &&
          rawMsg.indexOf("authorizeDriveUpload") === -1
        ) {
          friendlyMsg =
            "ยังไม่ได้อนุญาตสิทธิ์เขียน Google Drive กรุณาอัปเดตโค้ด Apps Script เป็น v3.14-live-progress แล้วเลือกฟังก์ชัน authorizeDriveUpload กด Run เพื่ออนุญาตสิทธิ์ 1 ครั้ง ก่อน Deploy เวอร์ชันใหม่";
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
    const activeSpec = spec || getNumericFormatSpec("LESSON");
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
    const activeSpec = spec || getNumericFormatSpec("LESSON");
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
    const activeSpec = spec || getNumericFormatSpec("LESSON");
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
    const activeSpec = spec || getNumericFormatSpec("LESSON");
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
      return item.category !== "RETAKE" && (!item.sourceSheet || item.sourceSheet === "Questions_Bank");
    });
    const catLabels = {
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
            "\" กรุณาอัปเดตและ Deploy Apps Script เวอร์ชัน 3.14-live-progress ก่อน",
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
          ? "หลังบ้าน Apps Script ยังเป็นเวอร์ชันเดิม กรุณาอัปเดตเป็นเวอร์ชัน 3.14-live-progress และ Deploy New version ก่อนใช้งาน"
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
    const cardAnalytics = state.admin.data ? getFilteredAdminAnalytics() : null;
    const qStatsById = (cardAnalytics && cardAnalytics.questionStatsById) || {};

    list.forEach(function (q, idx) {
      const card = document.createElement("article");
      card.className = "adm-q-card";
      card.draggable = true;
      card.setAttribute("data-q-idx", String(idx));

      // Head row
      const head = document.createElement("div");
      head.className = "adm-q-card-head";

      const qst = qStatsById[q.questionId];
      let statBadgeHtml = "";
      if (qst && qst.total > 0) {
        const lvlCls = qst.accuracy >= 80 ? "is-high" : qst.accuracy >= 50 ? "is-mid" : "is-low";
        const tip =
          "ทำทั้งหมด " +
          qst.total +
          " ครั้ง • ถูก " +
          qst.correct +
          " • ผิด " +
          qst.wrong +
          (qst.topWrongLabel && qst.topWrongLabel !== "—"
            ? " • ผิดบ่อยสุด: " + qst.topWrongLabel
            : "");
        statBadgeHtml =
          '<span class="adm-q-stat-pill ' +
          lvlCls +
          '" title="' +
          escapeHtml(tip) +
          '">ถูก ' +
          qst.accuracy.toFixed(1) +
          "% (" +
          qst.correct +
          "/" +
          qst.total +
          ")</span>";
      } else {
        statBadgeHtml =
          '<span class="adm-q-stat-pill is-empty" title="ยังไม่มีประวัติการทำข้อนี้ตามตัวกรองปัจจุบัน">ยังไม่มีผู้ทำ</span>';
      }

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
        " คะแนน)</span>" +
        statBadgeHtml;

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
        attachImageErrorFallback(img, normQImg, { lazy: true });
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
            attachImageErrorFallback(cImg, normCImg, { lazy: true });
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
    const allowDlEl = document.getElementById("setting-allow-download");

    if (msgEl) msgEl.value = ss.closedMessage || "";
    if (emailsEl) emailsEl.value = (ss.adminEmails || []).join(", ");
    if (allowDlEl) allowDlEl.checked = ss.allowQuestionDownload !== false;
    if (pinStatusEl) {
      pinStatusEl.textContent = ss.hasAdminPasscode ? "🔒 ตั้งรหัส PIN ไว้แล้ว" : "⚠️ ยังไม่ได้ตั้งรหัส PIN";
      pinStatusEl.style.color = ss.hasAdminPasscode ? "var(--status-success)" : "var(--status-warn)";
    }
    if (clearPinBtn) clearPinBtn.classList.toggle("hidden", !ss.hasAdminPasscode);
    if (secTip) secTip.classList.toggle("hidden", state.authMethod === "google" || ss.hasAdminPasscode);
  }

  function applyAdminSystemStatusUpdate(rawStatus) {
    if (!rawStatus) return;
    state.systemStatus = {
      isOpen: rawStatus.isOpen !== false,
      closedMessage: rawStatus.closedMessage || "",
      allowQuestionDownload:
        typeof rawStatus.allowQuestionDownload === "boolean"
          ? rawStatus.allowQuestionDownload
          : !state.systemStatus || state.systemStatus.allowQuestionDownload !== false,
    };
    if (state.admin.data) {
      state.admin.data.systemStatus = Object.assign({}, rawStatus, {
        allowQuestionDownload: state.systemStatus.allowQuestionDownload,
      });
    }
    if (window.QuestionDownloader && typeof window.QuestionDownloader.syncVisibility === "function") {
      window.QuestionDownloader.syncVisibility();
    }
  }

  function handleAdminToggleDownload() {
    if (state.admin.needsBackendUpgrade) {
      showToast("กรุณาอัปเดตโค้ด Google Apps Script เป็นเวอร์ชัน v3.23.0 ก่อน", "warn");
      return;
    }
    const isCurrentlyAllowed = !state.systemStatus || state.systemStatus.allowQuestionDownload !== false;
    const nextAllow = !isCurrentlyAllowed;
    const msg = nextAllow
      ? "ต้องการ <strong>เปิดปุ่มดาวน์โหลดโจทย์</strong> (PDF / รูปภาพ แบบมีลายน้ำอีเมล) ให้นักเรียนทุกคนใช่หรือไม่?"
      : "ต้องการ <strong>ปิดปุ่มดาวน์โหลดโจทย์ชั่วคราว</strong> สำหรับนักเรียนทั่วไปใช่หรือไม่?<br><span style='font-size:13px; color:var(--ink-muted);'>(บัญชี Admin ของคุณยังสามารถทดสอบดาวน์โหลดได้ตามปกติ)</span>";

    openAdminConfirmModal(
      nextAllow ? "เปิดดาวน์โหลดโจทย์ให้นักเรียน" : "ปิดดาวน์โหลดโจทย์ชั่วคราว",
      msg,
      nextAllow ? "เปิดดาวน์โหลดทันที" : "ปิดดาวน์โหลดชั่วคราว",
      nextAllow ? "btn-primary" : "btn-danger",
      async function () {
        const res = await callApi("adminUpdateSettings", {
          sessionToken: state.sessionToken,
          allowQuestionDownload: nextAllow,
        });
        if (!res.systemStatus || typeof res.systemStatus.allowQuestionDownload !== "boolean") {
          showToast("กรุณาอัปเดตและ Deploy Google Apps Script เป็น v3.23.0 เพื่อเปิดใช้สวิตช์ดาวน์โหลดโจทย์", "warn", 6500);
          return;
        }
        applyAdminSystemStatusUpdate(res.systemStatus);
        renderAdminHeroAndSystemStatus();
        renderAdminSettingsTab();
        showToast(nextAllow ? "เปิดดาวน์โหลดโจทย์ให้นักเรียนเรียบร้อยแล้ว" : "ปิดดาวน์โหลดโจทย์ชั่วคราวเรียบร้อยแล้ว");
      }
    );
  }

  function handleAdminToggleSystem() {
    if (state.admin.needsBackendUpgrade) {
      showToast("กรุณาอัปเดตโค้ด Google Apps Script เป็นเวอร์ชัน 3.14-live-progress ก่อน", "warn");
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
          applyAdminSystemStatusUpdate(res.systemStatus);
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
    const allowDlEl = document.getElementById("setting-allow-download");

    const payload = {
      sessionToken: state.sessionToken,
      closedMessage: closedMsg,
      adminEmails: adminEmails,
    };
    if (allowDlEl) payload.allowQuestionDownload = Boolean(allowDlEl.checked);
    if (pinVal) payload.adminPasscode = pinVal;

    btn.disabled = true;
    btn.textContent = "กำลังบันทึก...";
    try {
      const res = await callApi("adminUpdateSettings", payload);
      if (res.systemStatus) {
        applyAdminSystemStatusUpdate(res.systemStatus);
      }
      document.getElementById("setting-admin-pin").value = "";
      renderAdminHeroAndSystemStatus();
      renderAdminSettingsTab();
      renderPortalDashboard();
      if (allowDlEl && (!res.systemStatus || typeof res.systemStatus.allowQuestionDownload !== "boolean")) {
        showToast("บันทึกค่าหลักแล้ว (อัปเดต Apps Script v3.23.0 เพื่อเปิดใช้สวิตช์ดาวน์โหลดโจทย์)", "warn", 6500);
      } else {
        showToast("บันทึกการตั้งค่าระบบเรียบร้อยแล้ว");
      }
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
      "ข้อที่ทำแล้ว",
      "จำนวนข้อทั้งหมด",
      "ตอบถูก (ข้อ)",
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
      const isScored = isAttemptScored(a);
      const maxSc = getAttemptMaxScore(a);
      const pct = getAttemptPercent(a);
      const attCnt = Number(a.attemptedCount !== undefined ? a.attemptedCount : a.checkedCount || 0);
      const totQ = Number(a.totalQuestions || 0);
      const corCnt = Number(a.correctCount || 0);
      lines.push(
        [
          a.attemptId,
          a.startedAt,
          a.submittedAt || a.lastCheckedAt || "",
          a.studentFullName,
          a.gmail,
          a.studentId || "",
          a.gradeLevel || "",
          a.room || "",
          cMeta.shortLabel,
          getExamSetLabel(sid, a.setTitle),
          sid,
          a.status,
          isScored || attCnt > 0 ? attCnt : "",
          totQ > 0 ? totQ : "",
          isScored || attCnt > 0 ? corCnt : "",
          a.durationDisplay || "",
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


  function bindAdminEvents() {
    const viewAdmin = document.getElementById("view-admin");
    if (!viewAdmin || viewAdmin.dataset.adminBound === "1") return;
    viewAdmin.dataset.adminBound = "1";

    // Admin Dashboard Controls & Filters
    document.getElementById("btn-admin-toggle-system").addEventListener("click", handleAdminToggleSystem);
    const dlToggleBtnEl = document.getElementById("btn-admin-toggle-download");
    if (dlToggleBtnEl) dlToggleBtnEl.addEventListener("click", handleAdminToggleDownload);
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
    const rptFilterEl = document.getElementById("admin-reports-filter");
    if (rptFilterEl) rptFilterEl.addEventListener("change", renderAdminReportsTab);
    const rptRefreshBtn = document.getElementById("btn-admin-refresh-reports");
    if (rptRefreshBtn) rptRefreshBtn.addEventListener("click", refreshAdminReports);


    document.getElementById("admin-chapter-sort").addEventListener("change", function (ev) {
      state.admin.chapterSort = ev.target.value;
      const analytics = getFilteredAdminAnalytics();
      if (analytics) renderAdminChaptersTab(analytics);
    });

    const itemSortEl = document.getElementById("admin-item-sort");
    if (itemSortEl) {
      itemSortEl.addEventListener("change", function (ev) {
        state.admin.itemSort = ev.target.value || "accAsc";
        const analytics = getFilteredAdminAnalytics();
        if (analytics) renderAdminChaptersTab(analytics);
      });
    }
    const itemLevelEl = document.getElementById("admin-item-level");
    if (itemLevelEl) {
      itemLevelEl.addEventListener("change", function (ev) {
        state.admin.itemLevel = ev.target.value || "ALL";
        const analytics = getFilteredAdminAnalytics();
        if (analytics) renderAdminChaptersTab(analytics);
      });
    }
    const itemSearchEl = document.getElementById("admin-item-search");
    if (itemSearchEl) {
      itemSearchEl.addEventListener("input", function (ev) {
        state.admin.itemSearch = ev.target.value || "";
        const analytics = getFilteredAdminAnalytics();
        if (analytics) renderAdminChaptersTab(analytics);
      });
    }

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
      if (val === "LESSON") {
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
          if (res.systemStatus) {
            applyAdminSystemStatusUpdate(res.systemStatus);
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
  }

  function initAdminModule() {
    bindAdminEvents();
  }

  window.__PHYSICS_ADMIN_MODULE__ = {
    init: initAdminModule,
    openAdminPinModal: openAdminPinModal,
    openAdminDashboard: openAdminDashboard,
    switchAdminTab: switchAdminTab,
    renderAllAdminDashboardViews: renderAllAdminDashboardViews,
  };
})();
