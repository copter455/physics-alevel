/**
 * ============================================================================
 * Physics A-Level / คลังโจทย์ฟิสิกส์ By KC — Cloudflare Worker API Backend
 * Powered by: Cloudflare Workers + D1 (SQLite) + R2 (Private Object Storage)
 * API Version: 4.1.0-cf-shield
 * Drop-in replacement for Google Apps Script backend with exact endpoint parity,
 * multi-layer anti-spam rate limiting, D1 catalog caching, and R2 edge/RAM shield.
 * Zero secrets stored in source code (SESSION_SECRET set via Worker Secret).
 * ============================================================================
 */

const CHAPTER_LIST = [
  { no: 1, groupNo: 1, groupName: "กลศาสตร์", name: "ธรรมชาติและพัฒนาการทางฟิสิกส์" },
  { no: 2, groupNo: 1, groupName: "กลศาสตร์", name: "การเคลื่อนที่แนวตรง" },
  { no: 3, groupNo: 1, groupName: "กลศาสตร์", name: "แรงและกฎการเคลื่อนที่" },
  { no: 4, groupNo: 1, groupName: "กลศาสตร์", name: "สมดุลกล" },
  { no: 5, groupNo: 1, groupName: "กลศาสตร์", name: "งานและพลังงาน" },
  { no: 6, groupNo: 1, groupName: "กลศาสตร์", name: "โมเมนตัมและการชน" },
  { no: 7, groupNo: 1, groupName: "กลศาสตร์", name: "การเคลื่อนที่แนวโค้ง (โพรเจกไทล์ & วงกลม)" },
  { no: 8, groupNo: 1, groupName: "กลศาสตร์", name: "การเคลื่อนที่แบบฮาร์มอนิกอย่างง่าย (SHM)" },
  { no: 9, groupNo: 2, groupName: "คลื่นกลและแสง", name: "คลื่นกล" },
  { no: 10, groupNo: 2, groupName: "คลื่นกลและแสง", name: "แสงเชิงคลื่น" },
  { no: 11, groupNo: 2, groupName: "คลื่นกลและแสง", name: "แสงเชิงรังสี" },
  { no: 12, groupNo: 2, groupName: "คลื่นกลและแสง", name: "เสียง" },
  { no: 13, groupNo: 3, groupName: "ไฟฟ้า แม่เหล็ก และคลื่นแม่เหล็กไฟฟ้า", name: "ไฟฟ้าสถิต" },
  { no: 14, groupNo: 3, groupName: "ไฟฟ้า แม่เหล็ก และคลื่นแม่เหล็กไฟฟ้า", name: "ไฟฟ้ากระแสตรง" },
  { no: 15, groupNo: 3, groupName: "ไฟฟ้า แม่เหล็ก และคลื่นแม่เหล็กไฟฟ้า", name: "แม่เหล็กและไฟฟ้า" },
  { no: 16, groupNo: 3, groupName: "ไฟฟ้า แม่เหล็ก และคลื่นแม่เหล็กไฟฟ้า", name: "คลื่นแม่เหล็กไฟฟ้า" },
  { no: 17, groupNo: 4, groupName: "ความร้อน แก๊ส และสมบัติของสาร", name: "ความร้อนและแก๊ส" },
  { no: 18, groupNo: 4, groupName: "ความร้อน แก๊ส และสมบัติของสาร", name: "ของแข็งและของไหล" },
  { no: 19, groupNo: 5, groupName: "ฟิสิกส์แผนใหม่", name: "ฟิสิกส์อะตอม" },
  { no: 20, groupNo: 5, groupName: "ฟิสิกส์แผนใหม่", name: "ฟิสิกส์นิวเคลียร์และฟิสิกส์อนุภาค" },
];

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Range",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, Retry-After",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Timing-Allow-Origin": "*",
};

const TEXT_ENC = new TextEncoder();
const TEXT_DEC = new TextDecoder();

/* ==========================================================================
   Anti-Spam Shield: Rate Limiter + Origin Guard + D1/R2 RAM & Edge Caches
   ========================================================================== */
const RL_BUCKETS = new Map();
const RL_MAX_KEYS = 5000;
let rlSweepCounter = 0;

function getClientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    (request.headers.get("X-Forwarded-For") || "").split(",")[0].trim() ||
    "unknown"
  );
}

function checkRateLimit(key, maxHits, windowMs) {
  const now = Date.now();
  if (++rlSweepCounter >= 250 || RL_BUCKETS.size > RL_MAX_KEYS) {
    rlSweepCounter = 0;
    for (const [k, v] of RL_BUCKETS) {
      if (v.resetAt <= now) RL_BUCKETS.delete(k);
    }
    if (RL_BUCKETS.size > RL_MAX_KEYS) {
      let dropped = 0;
      for (const k of RL_BUCKETS.keys()) {
        RL_BUCKETS.delete(k);
        if (++dropped >= 1000) break;
      }
    }
  }
  let entry = RL_BUCKETS.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 1, resetAt: now + windowMs };
    RL_BUCKETS.set(key, entry);
    return { ok: true, remaining: maxHits - 1, retryAfterSec: 0 };
  }
  if (entry.count >= maxHits) {
    return {
      ok: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  entry.count += 1;
  return { ok: true, remaining: maxHits - entry.count, retryAfterSec: 0 };
}

function enforceRateLimit(key, maxHits, windowMs, customMsg) {
  const rl = checkRateLimit(key, maxHits, windowMs);
  if (!rl.ok) {
    const err = new Error(
      customMsg || `ส่งคำขอถี่เกินไป กรุณารอ ${rl.retryAfterSec} วินาทีแล้วลองใหม่อีกครั้ง`
    );
    err.status = 429;
    err.retryAfterSec = rl.retryAfterSec;
    throw err;
  }
}

function isAllowedWebOrigin(originStr, env) {
  if (!originStr) return true; // Non-browser health checks; authenticated POSTs still require HMAC token
  try {
    const u = new URL(originStr);
    const host = u.hostname.toLowerCase();
    if (host === "copter455.github.io") return true;
    if (host === "localhost" || host === "127.0.0.1") return true;
    if (host.endsWith(".workers.dev") && host.includes("chawanon4555")) return true;
    const extra = String((env && env.ALLOWED_ORIGINS) || "")
      .split(",")
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
    if (extra.includes(u.origin.toLowerCase()) || extra.includes(host)) return true;
  } catch {
    return false;
  }
  return false;
}

function isAllowedMediaReferer(refererStr, env) {
  if (!refererStr) return true; // Allow empty Referer (Safari iOS / direct lightbox / noreferrer)
  return isAllowedWebOrigin(refererStr, env);
}

// D1 Static Catalog Cache (60s TTL; invalidated immediately on any Admin edit or clearCache)
const CATALOG_CACHE_TTL_MS = 60 * 1000;
let catalogCacheState = { expiresAt: 0, bundle: null, inflight: null };

// R2 Auxiliary Caches (reduces R2 Class B operations by ~95-99%)
const R2_NOT_FOUND_CACHE = new Map(); // r2Key -> expiresAtMs (10-min negative cache)
const R2_Q_IMAGE_LRU = new Map(); // key -> { bytes: Uint8Array, contentType: string } (max 24 small public images)
const R2_Q_IMAGE_LRU_MAX_ITEMS = 24;
const R2_Q_IMAGE_LRU_MAX_BYTES = 256 * 1024;
const QBANK_PDF_SIZE_CACHE = new Map(); // r2Key -> sizeBytes
let lastUnauthClearCacheMs = 0;

function invalidateCatalogCache() {
  catalogCacheState = { expiresAt: 0, bundle: null, inflight: null };
}

async function safeEdgeCacheMatch(cacheUrl) {
  try {
    if (typeof caches !== "undefined" && caches.default) {
      return await caches.default.match(new Request(cacheUrl, { method: "GET" }));
    }
  } catch {}
  return null;
}

function safeEdgeCachePut(ctx, cacheUrl, response) {
  try {
    if (typeof caches !== "undefined" && caches.default) {
      const p = caches.default.put(new Request(cacheUrl, { method: "GET" }), response);
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p.catch(() => {}));
    }
  } catch {}
}

function safeEdgeCacheDelete(ctx, cacheUrl) {
  try {
    if (typeof caches !== "undefined" && caches.default) {
      const p = caches.default.delete(new Request(cacheUrl, { method: "GET" }));
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p.catch(() => {}));
    }
  } catch {}
}

const PING_EDGE_CACHE_URL = "https://r2-edge.physics-alevel.internal/__api_ping_v1";

function jsonResponse(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function getChapterMeta(chNo) {
  const n = Number(chNo || 0);
  for (let i = 0; i < CHAPTER_LIST.length; i++) {
    if (CHAPTER_LIST[i].no === n) return CHAPTER_LIST[i];
  }
  if (n === 21) {
    return { no: 21, groupNo: 6, groupName: "นอกหลักสูตร 2560", name: "หัวข้อเสริมหลักสูตรเก่า (นอกหลักสูตร 2560)" };
  }
  return { no: n || 1, groupNo: 1, groupName: "ทั่วไป", name: "บทที่ " + (n || 1) };
}

function toB64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromB64Url(str) {
  const s = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToHex(buf) {
  const b = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < b.length; i++) out += b[i].toString(16).padStart(2, "0");
  return out;
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

let cachedKeySecret = "";
let cachedCryptoKey = null;
async function getHmacKey(secret) {
  const s = String(secret || "");
  if (!s) throw new Error("ระบบหลังบ้านยังไม่ได้ตั้งค่า SESSION_SECRET");
  if (cachedCryptoKey && cachedKeySecret === s) return cachedCryptoKey;
  cachedCryptoKey = await crypto.subtle.importKey(
    "raw",
    TEXT_ENC.encode(s),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
  cachedKeySecret = s;
  return cachedCryptoKey;
}

async function hmacHex(secret, message) {
  const key = await getHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, TEXT_ENC.encode(message));
  return bytesToHex(sig);
}

async function hmacB64Url(secret, message) {
  const key = await getHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, TEXT_ENC.encode(message));
  return toB64Url(new Uint8Array(sig));
}

function getSessionTtlMs(env) {
  const days = Math.max(1, Number(env.SESSION_TTL_DAYS || 30));
  return days * 24 * 60 * 60 * 1000;
}

async function createSessionToken(env, email, authMethod, adminVerified) {
  const now = Date.now();
  const payload = {
    email: String(email || "").toLowerCase().trim(),
    authMethod: authMethod || "google",
    adminVerified: Boolean(adminVerified),
    iat: now,
    exp: now + getSessionTtlMs(env),
  };
  const body = toB64Url(TEXT_ENC.encode(JSON.stringify(payload)));
  const sig = await hmacB64Url(env.SESSION_SECRET, body);
  return body + "." + sig;
}

async function verifySessionPayload(env, token) {
  const raw = String(token || "").trim();
  const parts = raw.split(".");
  if (parts.length !== 2) throw new Error("กรุณาเข้าสู่ระบบใหม่อีกครั้ง (ไม่พบ Session)");
  const expected = await hmacB64Url(env.SESSION_SECRET, parts[0]);
  if (!timingSafeEqualStr(parts[1], expected)) {
    throw new Error("Session ไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่อีกครั้ง");
  }
  let payload;
  try {
    payload = JSON.parse(TEXT_DEC.decode(fromB64Url(parts[0])));
  } catch {
    throw new Error("Session เสียหาย กรุณาเข้าสู่ระบบใหม่อีกครั้ง");
  }
  if (!payload || !payload.email || Number(payload.exp || 0) < Date.now()) {
    throw new Error("Session หมดอายุแล้ว กรุณาเข้าสู่ระบบใหม่อีกครั้ง");
  }
  return {
    email: String(payload.email).toLowerCase().trim(),
    authMethod: payload.authMethod || "google",
    adminVerified: Boolean(payload.adminVerified),
    iat: Number(payload.iat || 0),
    exp: Number(payload.exp || 0),
  };
}

async function signMediaUrl(env, kind, key, ttlSeconds = 1800) {
  const exp = Date.now() + ttlSeconds * 1000;
  const sig = await hmacHex(env.SESSION_SECRET, `${kind}:${key}:${exp}`);
  const base = String(env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  return `${base}/r2/${kind}/${encodeURIComponent(key)}?exp=${exp}&sig=${sig}`;
}

async function verifyMediaSig(env, kind, key, expStr, sigStr) {
  const exp = Number(expStr || 0);
  if (!exp || exp < Date.now() || !sigStr) return false;
  const expected = await hmacHex(env.SESSION_SECRET, `${kind}:${key}:${exp}`);
  return timingSafeEqualStr(String(sigStr), expected);
}

/* ==========================================================================
   Date / Timestamp helpers (Asia/Bangkok = UTC+7)
   ========================================================================== */
function formatThaiTimestamp(dateObj = new Date()) {
  const d = new Date(dateObj.getTime() + 7 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function formatThaiCompactId(dateObj = new Date()) {
  const d = new Date(dateObj.getTime() + 7 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

function formatIso(val) {
  if (!val) return "";
  const s = String(val).replace(/^'/, "").trim();
  if (!s) return "";
  // Already ISO with Z or offset
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$/.test(s)) return s;
  // Thai local timestamp "YYYY-MM-DD HH:MM:SS"
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${m[1]}-${m[2]}-${m[3]}T${pad(m[4])}:${m[5]}:${m[6] || "00"}+07:00`;
  }
  const dt = new Date(s);
  return isNaN(dt.getTime()) ? s : dt.toISOString();
}

function parseTsMs(val) {
  const iso = formatIso(val);
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return isNaN(ms) ? 0 : ms;
}

function formatDurationDisplay(sec) {
  const s = Math.max(0, Math.round(Number(sec || 0)));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")} นาที`;
}

/* ==========================================================================
   Settings & Admin Auth
   ========================================================================== */
async function getSystemSettings(env) {
  const { results } = await env.DB.prepare("SELECT setting_key, setting_value FROM system_settings").all();
  const map = {};
  for (const r of results || []) map[String(r.setting_key || "").trim()] = String(r.setting_value ?? "").replace(/^'/, "");

  const defaultAdmins = String(env.DEFAULT_ADMIN_EMAILS || "chawanon4555@gmail.com")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  const dbAdmins = String(map.ADMIN_EMAILS || "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  const adminEmails = Array.from(new Set([...defaultAdmins, ...dbAdmins]));
  const adminPasscode = String(map.ADMIN_PASSCODE || "").trim();

  const sysOpenRaw = String(map.EXAM_SYSTEM_OPEN ?? "TRUE").trim().toUpperCase();
  const dlRaw = String(map.ALLOW_QUESTION_DOWNLOAD ?? "TRUE").trim().toUpperCase();

  return {
    systemOpen: sysOpenRaw !== "FALSE" && sysOpenRaw !== "0",
    allowQuestionDownload: dlRaw !== "FALSE" && dlRaw !== "0",
    closedMessage:
      String(map.CLOSED_MESSAGE || "").trim() ||
      "ขณะนี้ระบบสอบปิดปรับปรุงชั่วคราว กรุณากลับมาใหม่อีกครั้งในภายหลัง",
    adminEmails,
    adminPasscode,
    hasAdminPasscode: adminPasscode !== "",
  };
}

function publicSystemStatus(settings) {
  return {
    isOpen: settings.systemOpen,
    allowQuestionDownload: settings.allowQuestionDownload !== false,
    closedMessage: settings.closedMessage,
  };
}

function isAdminEmail(email, settings) {
  const e = String(email || "").toLowerCase().trim();
  return Boolean(e && settings.adminEmails.includes(e));
}

function isAdminAccessGranted(payload, settings) {
  if (!payload || !isAdminEmail(payload.email, settings)) return false;
  if (!settings.hasAdminPasscode) return true;
  if (payload.authMethod === "google") return true;
  return Boolean(payload.adminVerified);
}

async function requireAdmin(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  const settings = await getSystemSettings(env);
  if (!isAdminEmail(payload.email, settings)) {
    throw new Error("บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ (Admin)");
  }
  if (!isAdminAccessGranted(payload, settings)) {
    throw new Error("กรุณายืนยันรหัส PIN ผู้ดูแลระบบก่อนใช้งาน");
  }
  return { payload, settings };
}

/* ==========================================================================
   Domain Helpers (Numeric grading, MC keys, Exam Sets, Questions)
   ========================================================================== */
function isReviewNumericCategory(category) {
  const cat = String(category || "").trim().toUpperCase();
  return cat === "LESSON" || cat === "MIDTERM" || cat === "FINAL" || cat === "RETAKE";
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

function getNumericFormatSpec(category) {
  if (isReviewNumericCategory(category)) {
    return { isReview: true, allowMulti: true, intDigits: 8, decDigits: 3, scale: 1000, maxValue: 99999999.999 };
  }
  return { isReview: false, allowMulti: false, intDigits: 4, decDigits: 2, scale: 100, maxValue: 9999.99 };
}

function formatNumericAnswer(val, category) {
  const spec = getNumericFormatSpec(category);
  const cleaned = String(val || "").replace(/^'/, "").replace(/,/g, "").trim();
  if (cleaned === "") return "";
  const num = Number(cleaned);
  if (isNaN(num)) return cleaned;
  const clamped = Math.max(0, Math.min(spec.maxValue, Math.round(num * spec.scale) / spec.scale));
  const parts = clamped.toFixed(spec.decDigits).split(".");
  return parts[0].padStart(spec.intDigits, "0") + "." + parts[1];
}

function isNumericAnswerEqual(studentVal, correctVal, category) {
  const spec = getNumericFormatSpec(category);
  const sClean = String(studentVal || "").replace(/^'/, "").replace(/,/g, "").trim();
  const cClean = String(correctVal || "").replace(/^'/, "").replace(/,/g, "").trim();
  if (sClean === "" || cClean === "") return false;
  const sNum = Number(sClean);
  const cNum = Number(cClean);
  if (isNaN(sNum) || isNaN(cNum)) return false;
  return Math.abs(Math.round(sNum * spec.scale) - Math.round(cNum * spec.scale)) === 0;
}

function parseAnswerLabels(raw) {
  const str = String(raw || "").trim();
  if (!str) return [];
  if (str.charAt(0) === "[") {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x || "").trim());
    } catch {}
  }
  return str.split(";").map((x) => String(x || "").trim());
}

function serializeAnswerLabels(labels, slotCount) {
  const count = Math.max(1, Number(slotCount || 1));
  const src = Array.isArray(labels) ? labels : parseAnswerLabels(labels);
  const out = [];
  let hasAny = false;
  let needsJson = false;
  for (let i = 0; i < count; i++) {
    const item = String(src[i] || "").trim();
    if (item) hasAny = true;
    if (item.includes(";") || item.charAt(0) === "[") needsJson = true;
    out.push(item);
  }
  if (!hasAny) return "";
  return needsJson ? JSON.stringify(out) : out.join("; ");
}

function parseNumericAnswerKey(rawCorrect, category, strict) {
  const MAX_SLOTS = 6;
  const MAX_ALTS = 8;
  const spec = getNumericFormatSpec(category);
  const cleaned = String(rawCorrect || "").replace(/^'/, "").trim();
  const errRange = spec.isReview
    ? "คำตอบเติมคำของชุดซ่อมสอบและทบทวนต้องเป็นตัวเลขตั้งแต่ 0 ถึง 99,999,999.999 (สูงสุด 8 หลัก ทศนิยม 3 ตำแหน่ง)"
    : "คำตอบเติมคำต้องเป็นตัวเลขตั้งแต่ 0 ถึง 9999.99";
  if (!cleaned) {
    if (strict) throw new Error(errRange);
    return { slots: [], canonical: "" };
  }
  if (!spec.allowMulti) {
    const hasMulti = cleaned.includes(";") || /\||\s+(?:หรือ|or)\s+/i.test(cleaned);
    if (hasMulti && strict) {
      throw new Error("ข้อสอบหมวดนี้รองรับคำตอบอัตนัย 1 ช่อง 1 คำตอบ (0 ถึง 9999.99) เท่านั้น");
    }
    const first = cleaned.split(";")[0].split(/\||\s+(?:หรือ|or)\s+/i)[0].replace(/,/g, "").trim();
    const num = Number(first);
    if (!first || isNaN(num) || num < 0 || num > spec.maxValue) {
      if (strict) throw new Error(errRange);
      return { slots: [], canonical: "" };
    }
    const fmt = formatNumericAnswer(first, category);
    return { slots: [[fmt]], canonical: fmt };
  }
  const rawSlots = cleaned.split(";");
  if (strict && rawSlots.length > MAX_SLOTS) throw new Error(`คำตอบอัตนัย 1 ข้อรองรับได้สูงสุด ${MAX_SLOTS} ช่องคำตอบ`);
  const slots = [];
  for (let s = 0; s < rawSlots.length; s++) {
    const slotRaw = String(rawSlots[s] || "").trim();
    if (!slotRaw) {
      if (strict) throw new Error(`กรุณากรอกคำตอบในช่องที่ ${s + 1} ให้ครบถ้วน`);
      continue;
    }
    const rawAlts = slotRaw.split(/\||\s+(?:หรือ|or)\s+/i);
    if (strict && rawAlts.length > MAX_ALTS) throw new Error(`ช่องคำตอบที่ ${s + 1} รองรับคำตอบที่เป็นไปได้สูงสุด ${MAX_ALTS} ค่า`);
    const slotVals = [];
    const seen = {};
    for (let a = 0; a < rawAlts.length; a++) {
      const tok = String(rawAlts[a] || "").replace(/,/g, "").trim();
      if (!tok) {
        if (strict) throw new Error(`พบคำตอบว่างคั่นด้วยเครื่องหมาย | ในช่องคำตอบที่ ${s + 1}`);
        continue;
      }
      const num = Number(tok);
      if (isNaN(num) || num < 0 || num > spec.maxValue) {
        if (strict) throw new Error(errRange);
        continue;
      }
      const fmt = formatNumericAnswer(tok, category);
      if (!seen[fmt]) {
        seen[fmt] = true;
        slotVals.push(fmt);
      }
      if (slotVals.length >= MAX_ALTS) break;
    }
    if (slotVals.length === 0) {
      if (strict) throw new Error(errRange);
      continue;
    }
    slots.push(slotVals);
    if (slots.length >= MAX_SLOTS) break;
  }
  if (slots.length === 0) {
    if (strict) throw new Error(errRange);
    return { slots: [], canonical: "" };
  }
  return { slots, canonical: slots.map((a) => a.join("|")).join(";") };
}

function formatNumericCorrectAnswer(raw, category) {
  return parseNumericAnswerKey(raw, category, false).canonical;
}

function parseStudentNumericSlots(studentVal, slotCount, category) {
  const spec = getNumericFormatSpec(category);
  const count = Math.max(1, Number(slotCount || 1));
  const raw = String(studentVal || "").replace(/^'/, "");
  const parts = raw === "" ? [] : raw.split(";");
  const values = [];
  let hasAny = false;
  let allFilled = true;
  for (let i = 0; i < count; i++) {
    const cleaned = String(parts[i] || "").replace(/,/g, "").trim();
    if (cleaned === "") {
      values.push("");
      allFilled = false;
      continue;
    }
    const num = Number(cleaned);
    if (isNaN(num) || num < 0 || num > spec.maxValue) {
      values.push("");
      allFilled = false;
      continue;
    }
    hasAny = true;
    values.push(formatNumericAnswer(cleaned, category));
  }
  return {
    values,
    hasAny,
    allFilled: count > 0 && allFilled,
    canonical: hasAny ? (count === 1 ? values[0] : values.join(";")) : "",
  };
}

function evaluateNumericAnswer(studentVal, correctVal, category) {
  const key = parseNumericAnswerKey(correctVal, category, false);
  if (key.slots.length === 0) {
    return { isCorrect: false, slotResults: [], studentCanonical: "", correctCanonical: "", slotCount: 1 };
  }
  const stu = parseStudentNumericSlots(studentVal, key.slots.length, category);
  const slotResults = [];
  let allRight = true;
  for (let i = 0; i < key.slots.length; i++) {
    const sVal = stu.values[i] || "";
    let matched = false;
    if (sVal !== "") {
      for (const acc of key.slots[i]) {
        if (isNumericAnswerEqual(sVal, acc, category)) {
          matched = true;
          break;
        }
      }
    }
    slotResults.push(matched);
    if (!matched) allRight = false;
  }
  return {
    isCorrect: slotResults.length > 0 && allRight,
    slotResults,
    studentCanonical: stu.canonical,
    correctCanonical: key.canonical,
    slotCount: key.slots.length,
  };
}

function resolveMcCorrectAnswerKey(rawAns, choices) {
  const s = String(rawAns || "").replace(/^'/, "").trim();
  if (!s) return "";
  const m = s.match(/^(?:ตัวเลือก|ข้อ)?\s*([1-5])\.?$/);
  if (m) return m[1];
  if (Array.isArray(choices)) {
    for (let i = 0; i < choices.length; i++) {
      if (String(choices[i] || "").trim() === s) return String(i + 1);
    }
  }
  const m2 = s.match(/^([1-5])\s*[\.\):]/);
  if (m2) return m2[1];
  return s;
}

function parseCompTopicSetId(setId) {
  const m = String(setId || "").trim().match(/^COMP_CH(\d{1,2})$/i);
  if (!m) return 0;
  const n = Number(m[1]);
  return n >= 1 && n <= 21 ? n : 0;
}

function normalizeTopicSortOrder(rawSort) {
  const s = String(rawSort || "").trim().toUpperCase();
  if (s === "YEAR_ASC" || s === "OLD_TO_NEW") return "YEAR_ASC";
  if (s === "RANDOM") return "RANDOM";
  return "YEAR_DESC";
}

function shuffleCopy(arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function rowToQuestion(r) {
  const rawChoices = [r.choice_1 || "", r.choice_2 || "", r.choice_3 || "", r.choice_4 || "", r.choice_5 || ""];
  const rawImgs = [r.choice_1_image || "", r.choice_2_image || "", r.choice_3_image || "", r.choice_4_image || "", r.choice_5_image || ""];
  const qType = String(r.question_type || "MC").trim().toUpperCase() || "MC";
  let choices = [];
  let choiceImages = [];
  if (qType === "MC") {
    let lastIdx = -1;
    for (let i = 0; i < 5; i++) {
      if (String(rawChoices[i]).trim() !== "" || String(rawImgs[i]).trim() !== "") lastIdx = i;
    }
    const len = Math.max(2, lastIdx + 1);
    choices = rawChoices.slice(0, Math.min(5, len));
    choiceImages = rawImgs.slice(0, Math.min(5, len));
  }
  return {
    questionId: String(r.question_id || "").trim(),
    yearBE: Number(r.year_be || 0) || "",
    curriculum: String(r.curriculum || "NEW").trim().toUpperCase(),
    in2560Scope: Number(r.in_2560_scope ?? 1) === 1,
    questionType: qType,
    groupNo: Number(r.group_no || 1),
    chapterNo: Number(r.chapter_no || 1),
    chapterName: String(r.chapter_name || getChapterMeta(r.chapter_no).name),
    questionText: String(r.question_text || ""),
    questionImageUrl: String(r.question_image_url || ""),
    choices,
    choiceImages,
    correctAnswer: String(r.correct_answer || "").trim(),
    solutionDriveId: String(r.solution_drive_id || "").trim(),
    solutionNote: String(r.solution_note || ""),
    setId: String(r.set_id || "").trim(),
    questionOrder: Number(r.question_order || 1),
    points: Number(r.points || 0),
    solutionVideoUrl: String(r.solution_video_url || ""),
    answerLabels: parseAnswerLabels(r.answer_labels || ""),
    sourceSheet: String(r.source_sheet || "Questions_Bank"),
    sortIndex: Number(r.sort_index || 0),
  };
}

async function getAllQuestions(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM questions ORDER BY source_sheet, question_order, sort_index, question_id"
  ).all();
  return (results || []).map(rowToQuestion);
}

async function getAllExamSetsRaw(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM exam_sets ORDER BY sort_order, set_id"
  ).all();
  return (results || []).map((r) => ({
    setId: String(r.set_id || "").trim(),
    category: String(r.category || "").trim().toUpperCase(),
    title: String(r.title || ""),
    subtitle: String(r.subtitle || ""),
    yearBE: Number(r.year_be || 0) || "",
    gradeLevel: String(r.grade_level || ""),
    term: String(r.term || ""),
    durationMinutes: Number(r.duration_minutes ?? 90),
    mcPoints: Number(r.mc_points ?? 3),
    numPoints: Number(r.num_points ?? 5),
    status: String(r.status || "OPEN").trim().toUpperCase(),
    sortOrder: Number(r.sort_order ?? 100),
    questionCountMeta: Number(r.question_count || 0),
    notes: String(r.notes || ""),
    sampleCount: Number(r.sample_count || 0),
    passScorePercent: Number(r.pass_score_percent || 0),
    sourceSheet: String(r.source_sheet || "Questions_Bank").trim() || "Questions_Bank",
  }));
}

function buildExamSetsCatalog(rawSets, allQuestions) {
  const bySet = {};
  for (const q of allQuestions) {
    if (!q.setId) continue;
    if (!bySet[q.setId]) bySet[q.setId] = [];
    bySet[q.setId].push(q);
  }
  return rawSets.map((s) => {
    const qs = bySet[s.setId] || [];
    let mcCount = 0;
    let numCount = 0;
    let fullMax = 0;
    for (const q of qs) {
      const pts = computeQuestionPoints(q, s);
      fullMax += pts;
      if (q.questionType === "NUM") numCount++;
      else mcCount++;
    }
    const sampleCnt = Number(s.sampleCount || 0);
    const activeCount = sampleCnt > 0 && qs.length > 0 ? Math.min(sampleCnt, qs.length) : qs.length;
    let maxScore = fullMax;
    if (sampleCnt > 0 && qs.length > 0 && qs.length > sampleCnt) {
      maxScore = Math.round(((fullMax / qs.length) * activeCount) * 100) / 100;
    }
    return {
      ...s,
      questionCount: qs.length,
      activeQuestionCount: activeCount,
      mcCount,
      numCount,
      maxScore: Math.round(maxScore * 100) / 100,
      fullMaxScore: Math.round(fullMax * 100) / 100,
    };
  });
}

function getSetsMap(catalog) {
  const m = {};
  for (const s of catalog) m[s.setId] = s;
  return m;
}

function extractDriveIdFromUrl(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  const m = s.match(/(?:\/r2\/q\/|\/d\/|[?&]id=)([A-Za-z0-9._-]{8,})/);
  return m && m[1] ? m[1] : "";
}

async function loadFreshCatalogBundle(env) {
  const [rawSets, allQs, settings] = await Promise.all([
    getAllExamSetsRaw(env),
    getAllQuestions(env),
    getSystemSettings(env),
  ]);
  const catalog = buildExamSetsCatalog(rawSets, allQs);
  const setsById = getSetsMap(catalog);
  const qById = {};
  const allowedQuestionImageIds = {};
  let questionBankCount = 0;
  let alevelQCount = 0;
  let samanQCount = 0;
  let retakeQCount = 0;
  let reviewQCount = 0;

  for (const q of allQs) {
    qById[q.questionId] = q;
    if (q.sourceSheet === "Questions_Bank") questionBankCount++;
    const cat = (setsById[q.setId] || {}).category || "";
    if (cat === "ALEVEL") alevelQCount++;
    else if (cat === "SAMAN") samanQCount++;
    else if (cat === "RETAKE") retakeQCount++;
    else reviewQCount++;

    const qImgId = extractDriveIdFromUrl(q.questionImageUrl);
    if (qImgId) allowedQuestionImageIds[qImgId] = true;
    if (Array.isArray(q.choiceImages)) {
      for (const ci of q.choiceImages) {
        const cid = extractDriveIdFromUrl(ci);
        if (cid) allowedQuestionImageIds[cid] = true;
      }
    }
  }

  return {
    rawSets,
    allQs,
    settings,
    catalog,
    setsById,
    qById,
    allowedQuestionImageIds,
    questionBankCount,
    examSetsCount: rawSets.length,
    alevelQCount,
    samanQCount,
    retakeQCount,
    reviewQCount,
  };
}

async function getCachedCatalogBundle(env) {
  const now = Date.now();
  if (catalogCacheState.bundle && catalogCacheState.expiresAt > now) {
    return catalogCacheState.bundle;
  }
  if (catalogCacheState.inflight) {
    return await catalogCacheState.inflight;
  }
  const p = loadFreshCatalogBundle(env)
    .then((bundle) => {
      catalogCacheState = {
        bundle,
        expiresAt: Date.now() + CATALOG_CACHE_TTL_MS,
        inflight: null,
      };
      return bundle;
    })
    .catch((err) => {
      catalogCacheState.inflight = null;
      throw err;
    });
  catalogCacheState.inflight = p;
  return await p;
}

function resolveSetMeta(setsById, setId) {
  const key = String(setId || "").trim();
  if (setsById[key]) return setsById[key];
  const compCh = parseCompTopicSetId(key);
  if (compCh > 0) {
    const chMeta = getChapterMeta(compCh);
    return {
      setId: key,
      category: "COMP_TOPIC",
      isVirtualTopic: true,
      chapterNo: compCh,
      title: `บทที่ ${compCh} : ${chMeta.name}`,
      subtitle: "รวมข้อสอบ A-Level & วิชาสามัญแยกตามบท",
      yearBE: "",
      gradeLevel: "ม.6 / A-Level",
      term: "-",
      durationMinutes: 0,
      mcPoints: 3,
      numPoints: 5,
      status: "OPEN",
      sortOrder: compCh,
      notes: "",
      sampleCount: 0,
      passScorePercent: 0,
      sourceSheet: "",
    };
  }
  let legacyTitle = key || "ชุดข้อสอบเดิม";
  if (key === "NEW_ONLY") legacyTitle = "ชุดสุ่มเดิม: หลักสูตรใหม่ (2564–2569)";
  else if (key === "MIXED_IN_2560") legacyTitle = "ชุดสุ่มเดิม: ผสมใหม่+เก่า (ในหลักสูตร 2560)";
  else if (key === "MIXED_ALL") legacyTitle = "ชุดสุ่มเดิม: ผสมใหม่+เก่า (รวมนอกหลักสูตร 2560)";
  return {
    setId: key,
    category: "LEGACY_RANDOM",
    title: legacyTitle,
    subtitle: "ประวัติจากระบบสุ่มเดิม",
    yearBE: "",
    gradeLevel: "",
    term: "",
    durationMinutes: 90,
    mcPoints: 3,
    numPoints: 5,
    status: "HIDDEN",
    sortOrder: 9999,
    notes: "",
    sampleCount: 0,
    passScorePercent: 0,
    sourceSheet: "",
  };
}

function computeQuestionPoints(q, setMeta, optSetsById) {
  if (q && Number(q.points || 0) > 0) return Number(q.points);
  let targetMeta = setMeta;
  if (targetMeta && targetMeta.isVirtualTopic && optSetsById && q && optSetsById[q.setId]) {
    targetMeta = optSetsById[q.setId];
  }
  if (q && q.questionType === "NUM") return targetMeta ? Number(targetMeta.numPoints) : 5;
  return targetMeta ? Number(targetMeta.mcPoints) : 3;
}

function getCompetitionTopicPool(allQuestions, setsById, chNo, isAdmin) {
  return allQuestions.filter((q) => {
    if (Number(q.chapterNo) !== Number(chNo)) return false;
    const s = setsById[q.setId];
    if (!s) return false;
    const cat = String(s.category || "").toUpperCase();
    if (cat !== "ALEVEL" && cat !== "SAMAN" && cat !== "COMPETITION") return false;
    if (!isAdmin && s.status !== "OPEN") return false;
    return true;
  });
}

function sortCompetitionTopicQuestions(pool, sortOrder) {
  const mode = normalizeTopicSortOrder(sortOrder);
  if (mode === "RANDOM") return shuffleCopy(pool);
  return pool.slice().sort((a, b) => {
    const ya = Number(a.yearBE || 0);
    const yb = Number(b.yearBE || 0);
    if (ya !== yb) return mode === "YEAR_ASC" ? ya - yb : yb - ya;
    if (a.questionOrder !== b.questionOrder) return a.questionOrder - b.questionOrder;
    return String(a.questionId).localeCompare(String(b.questionId));
  });
}

function buildCompetitionTopicSets(allQuestions, setsById, isAdmin, myBySet) {
  const result = [];
  for (let chNo = 1; chNo <= 21; chNo++) {
    const pool = getCompetitionTopicPool(allQuestions, setsById, chNo, isAdmin);
    if (pool.length === 0) continue;
    const chMeta = getChapterMeta(chNo);
    const canonicalId = "COMP_CH" + String(chNo).padStart(2, "0");
    let mcCount = 0;
    let numCount = 0;
    let alevelCount = 0;
    let samanCount = 0;
    let otherCount = 0;
    let outOf2560 = 0;
    let minYr = 0;
    let maxYr = 0;
    let maxScore = 0;
    for (const q of pool) {
      const parentSet = setsById[q.setId] || null;
      maxScore += computeQuestionPoints(q, parentSet);
      if (q.questionType === "MC") mcCount++;
      else numCount++;
      const srcCat = parentSet ? String(parentSet.category || "").toUpperCase() : "";
      if (srcCat === "ALEVEL") alevelCount++;
      else if (srcCat === "SAMAN") samanCount++;
      else otherCount++;
      if (!q.in2560Scope) outOf2560++;
      const yr = Number(q.yearBE || 0);
      if (yr > 0) {
        if (!minYr || yr < minYr) minYr = yr;
        if (!maxYr || yr > maxYr) maxYr = yr;
      }
    }
    const subParts = [];
    if (alevelCount > 0) subParts.push(`A-Level ${alevelCount} ข้อ`);
    if (samanCount > 0) subParts.push(`วิชาสามัญ ${samanCount} ข้อ`);
    if (otherCount > 0) subParts.push(`แข่งขันอื่น ${otherCount} ข้อ`);
    const yrRange = minYr > 0 ? (minYr === maxYr ? `ปี ${minYr}` : `ปี ${minYr}–${maxYr}`) : "";
    const mine = (myBySet && myBySet[canonicalId]) || null;
    const roundedMax = Math.round(maxScore * 100) / 100;
    result.push({
      setId: canonicalId,
      category: "COMP_TOPIC",
      isVirtualTopic: true,
      chapterNo: chNo,
      groupNo: chMeta.groupNo,
      groupName: chMeta.groupName,
      title: `บทที่ ${chNo} : ${chMeta.name}`,
      subtitle: subParts.join(" + ") + (yrRange ? " • " + yrRange : ""),
      yearBE: "",
      gradeLevel: "ม.6 / A-Level",
      term: "-",
      durationMinutes: 0,
      mcPoints: 3,
      numPoints: 5,
      status: "OPEN",
      sortOrder: chNo,
      questionCount: pool.length,
      activeQuestionCount: pool.length,
      mcCount,
      numCount,
      alevelCount,
      samanCount,
      outOf2560Count: outOf2560,
      maxScore: roundedMax,
      fullMaxScore: roundedMax,
      sampleCount: 0,
      passScorePercent: 0,
      myAttemptsCount: mine ? mine.attemptsCount : 0,
      myBestScore: mine ? mine.bestScore : null,
      myBestMaxScore: mine ? mine.bestMaxScore : roundedMax,
      myBestPercent: mine ? mine.bestPercent : null,
      myBestAttemptedCount: mine ? mine.bestAttemptedCount : 0,
      myBestTotalQuestions: mine ? mine.bestTotalQuestions : 0,
      myLastSubmittedAt: mine ? mine.lastSubmittedAt : "",
      myPassed: false,
    });
  }
  return result;
}

function stripQuestionForClient(q, seqNo, points, setMeta, optSetsById) {
  let numSlotCount = 0;
  let numSlotLabels = [];
  if (q.questionType === "NUM") {
    const cat = setMeta && setMeta.category ? setMeta.category : q.curriculum;
    const parsed = parseNumericAnswerKey(q.correctAnswer, cat, false);
    numSlotCount = Math.max(1, parsed.slots.length);
    const rawLabels = Array.isArray(q.answerLabels) ? q.answerLabels : [];
    for (let i = 0; i < numSlotCount; i++) numSlotLabels.push(String(rawLabels[i] || "").trim());
  }
  const origSet = (optSetsById && q.setId && optSetsById[q.setId]) || null;
  // SECURITY: Never include correctAnswer, solutionDriveId, solutionNote, or solutionVideoUrl!
  return {
    seqNo,
    questionOrder: Number(q.questionOrder || seqNo),
    questionId: q.questionId,
    yearBE: q.yearBE,
    sourceSetId: q.setId || "",
    sourceCategory: (origSet && origSet.category) || "",
    sourceTitle: (origSet && origSet.title) || (q.yearBE ? "ข้อสอบปี " + q.yearBE : ""),
    questionType: q.questionType,
    groupNo: q.groupNo,
    chapterNo: q.chapterNo,
    chapterName: q.chapterName,
    in2560Scope: q.in2560Scope,
    points,
    questionText: q.questionText,
    questionImageUrl: q.questionImageUrl,
    choices: q.questionType === "MC" ? q.choices : [],
    choiceImages: q.questionType === "MC" ? q.choiceImages : [],
    numSlotCount,
    numSlotLabels,
  };
}

function evaluateSingleQuestionForReview(q, rawStudentAns, setMeta, optSetsById) {
  const qPoints = computeQuestionPoints(q, setMeta, optSetsById);
  if (q.questionType === "MC") {
    const correctKey = resolveMcCorrectAnswerKey(q.correctAnswer, q.choices);
    const studentAns = rawStudentAns !== undefined && rawStudentAns !== null ? String(rawStudentAns).trim() : "";
    const isCorrect = studentAns !== "" && studentAns === correctKey;
    return {
      questionId: q.questionId,
      questionType: "MC",
      studentAnswer: studentAns,
      correctAnswer: correctKey,
      numSlotCount: 0,
      numSlotLabels: [],
      numSlotResults: [],
      isCorrect,
      scoreEarned: Math.round((isCorrect ? qPoints : 0) * 100) / 100,
      maxScore: Math.round(qPoints * 100) / 100,
      hasSolutionImage: Boolean(q.solutionDriveId),
      solutionNote: q.solutionNote || "",
      solutionVideoUrl: q.solutionVideoUrl || "",
    };
  }
  const cat = setMeta && setMeta.category ? setMeta.category : q.curriculum;
  const rawStr = rawStudentAns !== undefined && rawStudentAns !== null ? String(rawStudentAns).trim() : "";
  const numEval = evaluateNumericAnswer(rawStr, q.correctAnswer, cat);
  const numSlotLabels = [];
  const rawLabels = Array.isArray(q.answerLabels) ? q.answerLabels : [];
  for (let i = 0; i < numEval.slotCount; i++) numSlotLabels.push(String(rawLabels[i] || "").trim());
  return {
    questionId: q.questionId,
    questionType: "NUM",
    studentAnswer: numEval.studentCanonical,
    correctAnswer: numEval.correctCanonical,
    numSlotCount: numEval.slotCount,
    numSlotLabels,
    numSlotResults: numEval.slotResults,
    isCorrect: numEval.isCorrect,
    scoreEarned: Math.round((numEval.isCorrect ? qPoints : 0) * 100) / 100,
    maxScore: Math.round(qPoints * 100) / 100,
    hasSolutionImage: Boolean(q.solutionDriveId),
    solutionNote: q.solutionNote || "",
    solutionVideoUrl: q.solutionVideoUrl || "",
  };
}

function parseDraftStateJson(raw) {
  try {
    const s = String(raw || "").trim();
    if (!s) return null;
    const obj = JSON.parse(s);
    return obj && typeof obj === "object" ? obj : null;
  } catch {
    return null;
  }
}

function parseQuestionIdsJson(raw) {
  try {
    const arr = JSON.parse(String(raw || "[]"));
    return Array.isArray(arr) ? arr.map((x) => String(x || "").trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function computeCheckedProgressFromDraft(qIds, draft, qById, evalSetMeta, setsById) {
  const checkedMap = (draft && draft.checkedQuestions && typeof draft.checkedQuestions === "object") ? draft.checkedQuestions : {};
  let checkedCount = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let mcScore = 0;
  let numScore = 0;
  let mcMaxScore = 0;
  let numMaxScore = 0;
  let fullSetMaxScore = 0;
  let lastCheckedAtMs = 0;
  const chAgg = {};
  const checkedItems = [];

  for (const qid of qIds) {
    const q = qById[qid];
    if (!q) continue;
    const pts = computeQuestionPoints(q, evalSetMeta, setsById);
    fullSetMaxScore += pts;
    const entry = checkedMap[qid];
    if (!entry || typeof entry !== "object") continue;
    const ev = evaluateSingleQuestionForReview(q, entry.studentAnswer, evalSetMeta, setsById);
    checkedCount++;
    if (q.questionType === "NUM") {
      numMaxScore += pts;
      numScore += ev.scoreEarned;
    } else {
      mcMaxScore += pts;
      mcScore += ev.scoreEarned;
    }
    if (ev.isCorrect) correctCount++;
    else wrongCount++;
    const chNo = Number(q.chapterNo || 0);
    if (chNo > 0) {
      if (!chAgg[chNo]) chAgg[chNo] = [0, 0];
      chAgg[chNo][0] += 1;
      if (ev.isCorrect) chAgg[chNo][1] += 1;
    }
    const ts = Number(entry.checkedAt || 0);
    if (ts > lastCheckedAtMs) lastCheckedAtMs = ts;
    checkedItems.push({ qid, q, studentAnswer: ev.studentAnswer, isCorrect: ev.isCorrect, ev });
  }
  const totalScore = Math.round((mcScore + numScore) * 100) / 100;
  const checkedMaxScore = Math.round((mcMaxScore + numMaxScore) * 100) / 100;
  const scorePercent = checkedMaxScore > 0 ? Math.round((totalScore * 1000) / checkedMaxScore) / 10 : 0;

  const weakList = [];
  for (const chKey of Object.keys(chAgg)) {
    const [tot, cor] = chAgg[chKey];
    if (tot > 0 && cor / tot < 0.7) {
      const m = getChapterMeta(Number(chKey));
      weakList.push(`บทที่ ${m.no} ${m.name}`);
    }
  }
  return {
    checkedCount,
    correctCount,
    wrongCount,
    totalQuestions: qIds.length,
    mcScore: Math.round(mcScore * 100) / 100,
    numScore: Math.round(numScore * 100) / 100,
    totalScore,
    mcMaxScore: Math.round(mcMaxScore * 100) / 100,
    numMaxScore: Math.round(numMaxScore * 100) / 100,
    checkedMaxScore,
    fullSetMaxScore: Math.round(fullSetMaxScore * 100) / 100,
    scorePercent,
    lastCheckedAt: lastCheckedAtMs > 0 ? new Date(lastCheckedAtMs).toISOString() : "",
    weakChapters: weakList.join(", "),
    chapterAgg: chAgg,
    checkedItems,
  };
}

function getAttemptScoreRecord(row, setMeta, setsById, qById) {
  const status = String(row.status || "");
  const qIds = parseQuestionIdsJson(row.question_ids_json);
  const draft = parseDraftStateJson(row.draft_state_json);
  const isSubmitted = status === "SUBMITTED" || status === "TIMEOUT_SUBMITTED";
  const attemptCat = String(row.category || setMeta.category);
  const evalSetMeta = { ...setMeta, category: attemptCat };

  if (isSubmitted) {
    let mcMax = 0;
    let numMax = 0;
    for (const qid of qIds) {
      const q = qById[qid];
      if (!q) continue;
      const pts = computeQuestionPoints(q, evalSetMeta, setsById);
      if (q.questionType === "NUM") numMax += pts;
      else mcMax += pts;
    }
    const maxScore = Number(row.max_score || 0) > 0 ? Number(row.max_score) : Math.round((mcMax + numMax) * 100) / 100 || 100;
    const totalScore = Number(row.total_score || 0);
    const pct = row.score_percent !== "" && row.score_percent !== null && row.score_percent !== undefined
      ? Number(row.score_percent)
      : maxScore > 0 ? Math.round((totalScore * 1000) / maxScore) / 10 : 0;
    return {
      hasScore: true,
      isPartialProgress: false,
      isPartialAttempt: false,
      mcScore: Number(row.mc_score || 0),
      numScore: Number(row.num_score || 0),
      totalScore,
      mcMaxScore: Math.round(mcMax * 100) / 100,
      numMaxScore: Math.round(numMax * 100) / 100,
      maxScore,
      fullSetMaxScore: Math.round((mcMax + numMax) * 100) / 100 || maxScore,
      scorePercent: pct,
      checkedCount: qIds.length,
      attemptedCount: qIds.length,
      correctCount: 0,
      wrongCount: 0,
      totalQuestions: qIds.length,
      lastCheckedAt: formatIso(row.submitted_at),
      weakChapters: String(row.weak_chapters || ""),
      chapterAgg: {},
      checkedItems: [],
    };
  }

  if (status === "IN_PROGRESS" && isInstantReviewCategory(attemptCat) && draft && draft.checkedQuestions) {
    const prog = computeCheckedProgressFromDraft(qIds, draft, qById, evalSetMeta, setsById);
    if (prog.checkedCount > 0) {
      return {
        hasScore: true,
        isPartialProgress: true,
        isPartialAttempt: prog.checkedCount < qIds.length,
        mcScore: prog.mcScore,
        numScore: prog.numScore,
        totalScore: prog.totalScore,
        mcMaxScore: prog.mcMaxScore,
        numMaxScore: prog.numMaxScore,
        maxScore: prog.checkedMaxScore,
        fullSetMaxScore: prog.fullSetMaxScore,
        scorePercent: prog.scorePercent,
        checkedCount: prog.checkedCount,
        attemptedCount: prog.checkedCount,
        correctCount: prog.correctCount,
        wrongCount: prog.wrongCount,
        totalQuestions: prog.totalQuestions,
        lastCheckedAt: prog.lastCheckedAt,
        weakChapters: prog.weakChapters,
        chapterAgg: prog.chapterAgg,
        checkedItems: prog.checkedItems,
      };
    }
  }

  return {
    hasScore: false,
    isPartialProgress: false,
    isPartialAttempt: false,
    mcScore: 0,
    numScore: 0,
    totalScore: 0,
    mcMaxScore: 0,
    numMaxScore: 0,
    maxScore: Number(row.max_score || 0),
    fullSetMaxScore: Number(row.max_score || 0),
    scorePercent: 0,
    checkedCount: 0,
    attemptedCount: 0,
    correctCount: 0,
    wrongCount: 0,
    totalQuestions: qIds.length,
    lastCheckedAt: "",
    weakChapters: "",
    chapterAgg: {},
    checkedItems: [],
  };
}

async function findStudentProfile(env, email) {
  const target = String(email || "").toLowerCase().trim();
  const r = await env.DB.prepare("SELECT * FROM students_profile WHERE gmail = ?").bind(target).first();
  if (!r) return null;
  return {
    gmail: String(r.gmail || ""),
    firstName: String(r.first_name || ""),
    lastName: String(r.last_name || ""),
    school: String(r.school || ""),
    gradeLevel: String(r.grade_level || ""),
    phone: String(r.phone || "").replace(/^'/, ""),
    lineId: String(r.line_id || ""),
    registeredAt: formatIso(r.registered_at),
    totalAttempts: Number(r.total_attempts || 0),
    highestScore: Number(r.highest_score || 0),
    averageScore: Number(r.average_score || 0),
    studentId: String(r.student_id || "").replace(/^'/, "").trim(),
    room: String(r.room || "").replace(/^'/, "").trim(),
  };
}

async function updateStudentSummaryStats(env, email, setsById, qById) {
  const target = String(email || "").toLowerCase().trim();
  const { results } = await env.DB.prepare("SELECT * FROM exam_attempts WHERE gmail = ?").bind(target).all();
  let count = 0;
  let sumPct = 0;
  let maxPct = 0;
  for (const row of results || []) {
    const setMeta = resolveSetMeta(setsById, row.exam_set_id);
    const rec = getAttemptScoreRecord(row, setMeta, setsById, qById);
    if (rec.hasScore) {
      count++;
      sumPct += rec.scorePercent;
      if (rec.scorePercent > maxPct) maxPct = rec.scorePercent;
    }
  }
  maxPct = Math.round(maxPct * 10) / 10;
  const avgPct = count > 0 ? Math.round((sumPct * 100) / count) / 100 : 0;
  await env.DB.prepare(
    "UPDATE students_profile SET updated_at = ?, total_attempts = ?, highest_score = ?, average_score = ? WHERE gmail = ?"
  ).bind(formatThaiTimestamp(), count, maxPct, avgPct, target).run();
}

async function buildPortalPayload(env, email, optSettings) {
  const target = String(email || "").toLowerCase().trim();
  const [bundle, profile, attRes, logRes] = await Promise.all([
    getCachedCatalogBundle(env),
    findStudentProfile(env, target),
    env.DB.prepare("SELECT * FROM exam_attempts WHERE gmail = ? ORDER BY started_at DESC").bind(target).all(),
    env.DB.prepare("SELECT chapter_no, is_correct FROM answer_logs WHERE gmail = ?").bind(target).all(),
  ]);
  const settings = optSettings || bundle.settings;
  const isAdmin = isAdminEmail(target, settings);
  const {
    allQs,
    catalog,
    setsById,
    qById,
    alevelQCount,
    samanQCount,
    retakeQCount,
    reviewQCount,
  } = bundle;

  const attempts = [];
  const activeAttempts = [];
  const activeAttemptsBySet = {};
  const myBySet = {};
  const nowMs = Date.now();
  let pCount = 0;
  let pSum = 0;
  let pMax = 0;

  for (const row of attRes.results || []) {
    const status = String(row.status || "");
    const setId = String(row.exam_set_id || "").trim();
    const setMeta = resolveSetMeta(setsById, setId);
    const attemptCat = String(row.category || setMeta.category);
    const durLimitSec = setMeta.durationMinutes > 0 ? setMeta.durationMinutes * 60 : 0;
    const isUntimed = durLimitSec === 0;
    const startedMs = parseTsMs(row.started_at);
    const elapsedSec = startedMs > 0 ? Math.max(0, Math.floor((nowMs - startedMs) / 1000)) : 0;
    const remainingSec = isUntimed ? 0 : Math.max(0, durLimitSec - elapsedSec);
    const draft = parseDraftStateJson(row.draft_state_json);
    const rec = getAttemptScoreRecord(row, setMeta, setsById, qById);

    if (status === "IN_PROGRESS") {
      const isResumable = isUntimed || remainingSec > 0;
      const obj = {
        attemptId: row.attempt_id,
        setId,
        examMode: setId,
        setTitle: setMeta.title,
        category: attemptCat,
        startedAt: formatIso(row.started_at),
        status,
        durationSeconds: durLimitSec,
        elapsedSeconds: elapsedSec,
        remainingSeconds: remainingSec,
        isUntimed,
        isResumable,
        totalQuestions: rec.totalQuestions,
        answeredCount: draft && draft.answers ? Object.keys(draft.answers).filter((k) => String(draft.answers[k] || "").trim() !== "").length : 0,
        checkedCount: rec.checkedCount,
        correctCount: rec.correctCount,
        wrongCount: rec.wrongCount,
        hasPartialProgress: rec.isPartialProgress,
        totalScore: rec.totalScore,
        maxScore: rec.maxScore,
        scorePercent: rec.scorePercent,
        sortOrder: (draft && draft.sortOrder) || "",
      };
      if (isResumable) {
        activeAttempts.push(obj);
        if (!activeAttemptsBySet[setId]) activeAttemptsBySet[setId] = obj;
      }
      if (!rec.hasScore) continue;
    }

    if (status === "ABANDONED") continue;

    if (rec.hasScore) {
      pCount++;
      pSum += rec.scorePercent;
      if (rec.scorePercent > pMax) pMax = rec.scorePercent;
      const isSubmitted = status === "SUBMITTED" || status === "TIMEOUT_SUBMITTED";
      attempts.push({
        attemptId: row.attempt_id,
        setId,
        examMode: setId,
        setTitle: setMeta.title,
        category: attemptCat,
        startedAt: formatIso(row.started_at),
        submittedAt: isSubmitted ? formatIso(row.submitted_at) : rec.lastCheckedAt,
        status,
        durationSeconds: Number(row.duration_seconds || 0),
        durationDisplay: String(row.duration_display || ""),
        mcScore: rec.mcScore,
        numScore: rec.numScore,
        totalScore: rec.totalScore,
        maxScore: rec.maxScore,
        fullSetMaxScore: rec.fullSetMaxScore,
        scorePercent: rec.scorePercent,
        checkedCount: rec.checkedCount,
        attemptedCount: rec.attemptedCount,
        correctCount: rec.correctCount,
        wrongCount: rec.wrongCount,
        totalQuestions: rec.totalQuestions,
        hasPartialProgress: rec.isPartialProgress,
        isPartialAttempt: rec.isPartialAttempt,
        lastCheckedAt: rec.lastCheckedAt,
        passScorePercent: setMeta.passScorePercent || 0,
        passed: isSubmitted && setMeta.passScorePercent > 0 ? rec.scorePercent >= setMeta.passScorePercent : null,
        weakChapters: rec.weakChapters,
      });

      if (setId) {
        if (!myBySet[setId]) {
          myBySet[setId] = {
            attemptsCount: 1,
            bestScore: rec.totalScore,
            bestMaxScore: rec.maxScore,
            bestPercent: rec.scorePercent,
            bestAttemptedCount: rec.attemptedCount,
            bestTotalQuestions: rec.totalQuestions,
            lastSubmittedAt: isSubmitted ? formatIso(row.submitted_at) : rec.lastCheckedAt,
          };
        } else {
          myBySet[setId].attemptsCount++;
          if (rec.scorePercent > myBySet[setId].bestPercent) {
            myBySet[setId].bestScore = rec.totalScore;
            myBySet[setId].bestMaxScore = rec.maxScore;
            myBySet[setId].bestPercent = rec.scorePercent;
            myBySet[setId].bestAttemptedCount = rec.attemptedCount;
            myBySet[setId].bestTotalQuestions = rec.totalQuestions;
          }
        }
      }
    }
  }

  // Chapter stats for student profile
  const chMap = {};
  for (let i = 1; i <= 20; i++) {
    const m = getChapterMeta(i);
    chMap[i] = { chapterNo: i, groupNo: m.groupNo, groupName: m.groupName, chapterName: m.name, total: 0, correct: 0, accuracy: 0 };
  }
  for (const lr of logRes.results || []) {
    const cn = Number(lr.chapter_no || 0);
    if (cn >= 1 && cn <= 20 && chMap[cn]) {
      chMap[cn].total++;
      if (Number(lr.is_correct) === 1) chMap[cn].correct++;
    }
  }
  const chapterStats = Object.keys(chMap).map((k) => {
    const c = chMap[k];
    c.accuracy = c.total > 0 ? Math.round((c.correct * 1000) / c.total) / 10 : 0;
    return c;
  });

  const liveProfile = profile
    ? {
        ...profile,
        totalAttempts: pCount,
        highestScore: Math.round(pMax * 10) / 10,
        averageScore: pCount > 0 ? Math.round((pSum * 100) / pCount) / 100 : 0,
      }
    : null;

  const visibleSets = [];
  for (const s of catalog) {
    if (!isAdmin && s.status === "HIDDEN") continue;
    const mine = myBySet[s.setId] || null;
    const passPct = Number(s.passScorePercent || 0);
    visibleSets.push({
      ...s,
      myAttemptsCount: mine ? mine.attemptsCount : 0,
      myBestScore: mine ? mine.bestScore : null,
      myBestMaxScore: mine ? mine.bestMaxScore : s.maxScore,
      myBestPercent: mine ? mine.bestPercent : null,
      myBestAttemptedCount: mine ? mine.bestAttemptedCount : 0,
      myBestTotalQuestions: mine ? mine.bestTotalQuestions : 0,
      myLastSubmittedAt: mine ? mine.lastSubmittedAt : "",
      myPassed: Boolean(passPct > 0 && mine && Number(mine.bestPercent || 0) >= passPct),
    });
  }

  return {
    apiVersion: env.API_VERSION || "4.1.0-cf-shield",
    isRegistered: Boolean(
      profile && profile.firstName && profile.lastName && profile.phone && profile.lineId && profile.studentId && profile.gradeLevel && profile.room
    ),
    profile: liveProfile,
    attempts,
    activeAttempt: activeAttempts[0] || null,
    activeAttempts,
    activeAttemptsBySet,
    chapterStats,
    examSets: visibleSets,
    competitionTopicSets: buildCompetitionTopicSets(allQs, setsById, isAdmin, myBySet),
    bankSummary: {
      totalQuestions: allQs.length,
      totalSets: visibleSets.length,
      alevelQuestionCount: alevelQCount,
      samanQuestionCount: samanQCount,
      reviewQuestionCount: reviewQCount,
      retakeQuestionCount: retakeQCount,
    },
  };
}

/* ==========================================================================
   Action Handlers (All 30 Endpoints)
   ========================================================================== */
async function handlePing(env) {
  const bundle = await getCachedCatalogBundle(env);
  const { settings } = bundle;
  return {
    ok: true,
    service: "Physics Exam System API (Cloudflare Workers + D1 + R2)",
    apiVersion: env.API_VERSION || "4.1.0-cf-shield",
    questionBankCount: bundle.questionBankCount,
    examSetsCount: bundle.examSetsCount,
    requireGoogleClientId: Boolean(env.GOOGLE_CLIENT_ID),
    systemOpen: settings.systemOpen,
    allowQuestionDownload: settings.allowQuestionDownload !== false,
    closedMessage: settings.closedMessage,
    serverTime: new Date().toISOString(),
  };
}

async function handleAuthGoogle(env, body, clientIp = "unknown") {
  enforceRateLimit(`auth_ip:${clientIp}`, 90, 60_000, "มีการพยายามเข้าสู่ระบบถี่เกินไป กรุณารอ 1 นาที");
  const clientId = String(env.GOOGLE_CLIENT_ID || "").trim();
  if (!clientId) throw new Error("ระบบหลังบ้านยังไม่ได้ตั้งค่า Google OAuth Client ID");
  if (!body.idToken || String(body.idToken).length > 8192) {
    throw new Error("กรุณาเข้าสู่ระบบด้วยปุ่ม Sign in with Google");
  }

  const resp = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(body.idToken));
  if (!resp.ok) throw new Error("ไม่สามารถยืนยันบัญชี Google ได้ กรุณาลองเข้าสู่ระบบใหม่อีกครั้ง");
  const info = await resp.json();
  if (String(info.email_verified) !== "true") throw new Error("บัญชี Gmail นี้ยังไม่ได้ยืนยันอีเมล");
  if (info.aud !== clientId) throw new Error("Google Client ID ไม่ตรงกับระบบหลังบ้าน");
  const iss = String(info.iss || "").trim();
  if (iss !== "accounts.google.com" && iss !== "https://accounts.google.com") {
    throw new Error("โทเค็นไม่ได้ออกจากระบบ Google Sign-In");
  }
  const email = String(info.email || "").toLowerCase().trim();
  if (!email) throw new Error("ไม่พบบัญชีอีเมลจาก Google Sign-In");

  const bundle = await getCachedCatalogBundle(env);
  const { settings } = bundle;
  const isAdmin = isAdminEmail(email, settings);
  const sessionToken = await createSessionToken(env, email, "google", isAdmin);
  const portal = await buildPortalPayload(env, email, settings);
  return {
    ok: true,
    sessionToken,
    email,
    isAdmin,
    adminRequiresPin: false,
    authMethod: "google",
    systemStatus: publicSystemStatus(settings),
    googleHint: { firstName: info.given_name || "", lastName: info.family_name || "", picture: info.picture || "" },
    ...portal,
  };
}

async function handleGetPortalData(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  enforceRateLimit(`u_all:${payload.email}`, 120, 60_000);
  const bundle = await getCachedCatalogBundle(env);
  const { settings } = bundle;
  const isAdmin = isAdminEmail(payload.email, settings);
  const adminGranted = isAdminAccessGranted(payload, settings);
  const refreshedToken = await createSessionToken(env, payload.email, payload.authMethod, adminGranted);
  const portal = await buildPortalPayload(env, payload.email, settings);
  return {
    ok: true,
    sessionToken: refreshedToken,
    email: payload.email,
    isAdmin,
    adminRequiresPin: isAdmin && !adminGranted,
    authMethod: payload.authMethod,
    systemStatus: publicSystemStatus(settings),
    ...portal,
  };
}

async function handleSaveProfile(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  const email = payload.email;
  enforceRateLimit(`u_prof:${email}`, 15, 60_000);
  const p = body.profile || {};
  const firstName = String(p.firstName || "").trim().slice(0, 100);
  const lastName = String(p.lastName || "").trim().slice(0, 100);
  const phone = String(p.phone || "").trim().slice(0, 40);
  const lineId = String(p.lineId || "").trim().slice(0, 100);
  const studentId = String(p.studentId || "").trim().slice(0, 40);
  const gradeLevel = String(p.gradeLevel || "").trim().slice(0, 30);
  const room = String(p.room || "").replace(/^ห้อง\s*/i, "").trim().slice(0, 30);
  const school = String(p.school || "").trim().slice(0, 150);

  if (!firstName || !lastName || !phone || !lineId || !studentId || !gradeLevel || !room) {
    throw new Error("กรุณากรอกข้อมูลส่วนตัวที่จำเป็นให้ครบทุกช่อง");
  }
  const nowStr = formatThaiTimestamp();
  const existing = await env.DB.prepare("SELECT gmail FROM students_profile WHERE gmail = ?").bind(email).first();
  if (existing) {
    await env.DB.prepare(
      "UPDATE students_profile SET first_name=?, last_name=?, school=?, grade_level=?, phone=?, line_id=?, updated_at=?, student_id=?, room=? WHERE gmail=?"
    ).bind(firstName, lastName, school, gradeLevel, phone, lineId, nowStr, studentId, room, email).run();
  } else {
    await env.DB.prepare(
      "INSERT INTO students_profile (gmail,first_name,last_name,school,grade_level,phone,line_id,registered_at,updated_at,total_attempts,highest_score,average_score,student_id,room) VALUES (?,?,?,?,?,?,?,?,?,0,0,0,?,?)"
    ).bind(email, firstName, lastName, school, gradeLevel, phone, lineId, nowStr, nowStr, studentId, room).run();
  }
  return { ok: true, profile: await findStudentProfile(env, email) };
}

async function handleStartExam(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  const email = payload.email;
  enforceRateLimit(`u_all:${email}`, 120, 60_000);
  const bundle = await getCachedCatalogBundle(env);
  const { settings, allQs, setsById, qById } = bundle;
  const isAdmin = isAdminEmail(email, settings);
  if (!isAdmin && !settings.systemOpen) throw new Error(settings.closedMessage);

  const profile = await findStudentProfile(env, email);
  if (!profile || !profile.firstName) throw new Error("กรุณาบันทึกข้อมูลส่วนตัวก่อนเริ่มทำข้อสอบ");

  const reqSetId = String(body.setId || body.examMode || "").trim();

  // Check resumable active attempt for this set
  const existingRow = await env.DB.prepare(
    "SELECT * FROM exam_attempts WHERE gmail = ? AND exam_set_id = ? AND status = 'IN_PROGRESS' ORDER BY started_at DESC LIMIT 1"
  ).bind(email, reqSetId).first();

  if (existingRow && body.forceNew !== true) {
    const setMetaResume = resolveSetMeta(setsById, reqSetId);
    const durLimitSec = setMetaResume.durationMinutes > 0 ? setMetaResume.durationMinutes * 60 : 0;
    const isUntimed = durLimitSec === 0;
    const elapsedSec = Math.max(0, Math.floor((Date.now() - parseTsMs(existingRow.started_at)) / 1000));
    const remainingSec = isUntimed ? 0 : Math.max(0, durLimitSec - elapsedSec);
    if (isUntimed || remainingSec > 0) {
      const qIds = parseQuestionIdsJson(existingRow.question_ids_json);
      const draft = parseDraftStateJson(existingRow.draft_state_json);
      const attemptCat = String(existingRow.category || setMetaResume.category);
      const evalSetMeta = { ...setMetaResume, category: attemptCat };
      const clientQuestions = [];
      let resumeMax = 0;
      for (let i = 0; i < qIds.length; i++) {
        const q = qById[qIds[i]];
        if (!q) continue;
        const pts = computeQuestionPoints(q, evalSetMeta, setsById);
        resumeMax += pts;
        clientQuestions.push(stripQuestionForClient(q, clientQuestions.length + 1, pts, evalSetMeta, setsById));
      }
      const checkedResults = {};
      let prog = null;
      if (isInstantReviewCategory(attemptCat) && draft && draft.checkedQuestions) {
        for (const qid of Object.keys(draft.checkedQuestions)) {
          const qObj = qById[qid];
          const entry = draft.checkedQuestions[qid];
          if (qObj && entry && typeof entry === "object") {
            checkedResults[qid] = {
              checkedAt: Number(entry.checkedAt || 0),
              ...evaluateSingleQuestionForReview(qObj, entry.studentAnswer, evalSetMeta, setsById),
            };
          }
        }
        prog = computeCheckedProgressFromDraft(qIds, draft, qById, evalSetMeta, setsById);
      }
      return {
        ok: true,
        resumed: true,
        attemptId: existingRow.attempt_id,
        setId: reqSetId,
        examMode: reqSetId,
        setTitle: setMetaResume.title,
        category: setMetaResume.category,
        sortOrder: (draft && draft.sortOrder) || body.sortOrder || "",
        allowInstantCheck: isInstantReviewCategory(attemptCat),
        checkedResults,
        hasPartialProgress: Boolean(prog && prog.checkedCount > 0),
        checkedCount: prog ? prog.checkedCount : 0,
        correctCount: prog ? prog.correctCount : 0,
        wrongCount: prog ? prog.wrongCount : 0,
        durationSeconds: durLimitSec,
        remainingSeconds: remainingSec,
        elapsedSeconds: elapsedSec,
        isUntimed,
        sampleCount: setMetaResume.sampleCount || 0,
        passScorePercent: setMetaResume.passScorePercent || 0,
        maxScore: Math.round(resumeMax * 100) / 100,
        questions: clientQuestions,
        draftState: draft,
      };
    }
  }

  // Creating a brand-new attempt row — guard against startExam(forceNew) spam
  enforceRateLimit(`u_start_new:${email}`, 12, 60_000, "คุณกดเริ่มชุดข้อสอบใหม่ถี่เกินไป กรุณารอสักครู่");

  const compChNo = parseCompTopicSetId(reqSetId);
  const setMeta = compChNo > 0 ? resolveSetMeta(setsById, reqSetId) : setsById[reqSetId];
  if (!reqSetId || !setMeta) throw new Error(`ไม่พบชุดข้อสอบที่เลือก (${reqSetId || "ไม่ได้ระบุ"})`);
  if (!isAdmin && setMeta.status !== "OPEN") {
    throw new Error(setMeta.status === "COMING_SOON" ? "ชุดข้อสอบนี้กำลังเตรียมเนื้อหา ยังไม่เปิดให้เข้าทำในขณะนี้" : "ชุดข้อสอบนี้ปิดให้บริการชั่วคราว");
  }

  let pool = [];
  let selected = [];
  let topicSortOrder = "";
  const sampleCount = Number(setMeta.sampleCount || 0);
  if (compChNo > 0) {
    pool = getCompetitionTopicPool(allQs, setsById, compChNo, isAdmin);
    if (pool.length === 0) throw new Error("ยังไม่มีข้อสอบแข่งขันในบทเรียนนี้");
    topicSortOrder = normalizeTopicSortOrder(body.sortOrder);
    selected = sortCompetitionTopicQuestions(pool, topicSortOrder);
  } else {
    pool = allQs.filter((q) => q.setId === reqSetId);
    if (pool.length === 0) throw new Error("ชุดข้อสอบนี้ยังไม่มีโจทย์ในคลัง (รอครูผู้สอนเพิ่มโจทย์)");
    selected = sampleCount > 0
      ? shuffleCopy(pool).slice(0, Math.min(sampleCount, pool.length))
      : pool.slice().sort((a, b) => (a.questionOrder !== b.questionOrder ? a.questionOrder - b.questionOrder : a.questionId.localeCompare(b.questionId)));
  }

  let maxScore = 0;
  const selectedIds = [];
  const clientQuestions = [];
  for (let i = 0; i < selected.length; i++) {
    const q = selected[i];
    const pts = computeQuestionPoints(q, setMeta, setsById);
    maxScore += pts;
    selectedIds.push(q.questionId);
    clientQuestions.push(stripQuestionForClient(q, i + 1, pts, setMeta, setsById));
  }
  maxScore = Math.round(maxScore * 100) / 100;

  const durLimitSec = setMeta.durationMinutes > 0 ? setMeta.durationMinutes * 60 : 0;
  const isUntimed = durLimitSec === 0;
  const now = new Date();
  const attemptId = `ATT-${formatThaiCompactId(now)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const startedStr = formatThaiTimestamp(now);
  const initialDraftObj = topicSortOrder ? { answers: {}, flags: {}, visited: {}, currentIndex: 0, sortOrder: topicSortOrder, savedAt: now.getTime() } : null;

  if (existingRow && body.forceNew === true) {
    await env.DB.prepare("UPDATE exam_attempts SET status='ABANDONED' WHERE gmail=? AND exam_set_id=? AND status='IN_PROGRESS'").bind(email, reqSetId).run();
    await updateStudentSummaryStats(env, email, setsById, qById);
  }

  await env.DB.prepare(
    "INSERT INTO exam_attempts (attempt_id,gmail,student_fullname,exam_set_id,started_at,submitted_at,status,duration_seconds,duration_display,mc_score,num_score,total_score,weak_chapters,question_ids_json,max_score,score_percent,category,draft_state_json) VALUES (?,?,?,?,?,'','IN_PROGRESS',0,'',0,0,0,'',?,?,0,?,?)"
  ).bind(
    attemptId, email, `${profile.firstName} ${profile.lastName}`, reqSetId, startedStr,
    JSON.stringify(selectedIds), maxScore, setMeta.category, initialDraftObj ? JSON.stringify(initialDraftObj) : ""
  ).run();

  return {
    ok: true,
    resumed: false,
    attemptId,
    setId: reqSetId,
    examMode: reqSetId,
    setTitle: setMeta.title,
    category: setMeta.category,
    sortOrder: topicSortOrder,
    allowInstantCheck: isInstantReviewCategory(setMeta.category),
    checkedResults: {},
    durationSeconds: durLimitSec,
    remainingSeconds: durLimitSec,
    elapsedSeconds: 0,
    isUntimed,
    sampleCount,
    passScorePercent: setMeta.passScorePercent || 0,
    poolQuestionCount: pool.length,
    maxScore,
    questions: clientQuestions,
    draftState: initialDraftObj,
  };
}

async function handleSaveExamDraft(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  const email = payload.email;
  enforceRateLimit(`u_draft:${email}`, 35, 60_000);
  const attemptId = String(body.attemptId || "").trim();
  if (!attemptId) throw new Error("ไม่พบรหัสการสอบ");
  const row = await env.DB.prepare("SELECT * FROM exam_attempts WHERE attempt_id = ?").bind(attemptId).first();
  if (!row) throw new Error("ไม่พบรายการสอบ");
  if (String(row.gmail).toLowerCase().trim() !== email) throw new Error("ไม่มีสิทธิ์แก้ไขรายการสอบนี้");
  if (row.status !== "IN_PROGRESS") return { ok: true, skipped: true, status: row.status };

  const existingDraft = parseDraftStateJson(row.draft_state_json) || {};
  const draft = {
    answers: body.answers && typeof body.answers === "object" ? body.answers : existingDraft.answers || {},
    flags: body.flags && typeof body.flags === "object" ? body.flags : existingDraft.flags || {},
    visited: body.visited && typeof body.visited === "object" ? body.visited : existingDraft.visited || {},
    currentIndex: Math.max(0, Number(body.currentIndex ?? existingDraft.currentIndex ?? 0) || 0),
    checkedQuestions: existingDraft.checkedQuestions || {},
    sortOrder: String(body.sortOrder || existingDraft.sortOrder || "").trim().toUpperCase().slice(0, 30),
    savedAt: Date.now(),
  };
  const draftJson = JSON.stringify(draft);
  if (draftJson.length > 131072) throw new Error("ข้อมูลแบบร่างมีขนาดใหญ่เกินกำหนด");
  await env.DB.prepare("UPDATE exam_attempts SET draft_state_json = ? WHERE attempt_id = ?").bind(draftJson, attemptId).run();
  const out = { ok: true, savedAt: draft.savedAt };
  if (body.includePortalUpdate === true) {
    out.portalUpdate = await buildPortalPayload(env, email);
  }
  return out;
}

async function handlePrefetchReviewQuestion(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  const email = payload.email;
  enforceRateLimit(`u_all:${email}`, 120, 60_000);
  const attemptId = String(body.attemptId || "").trim();
  const questionId = String(body.questionId || "").trim();
  if (!attemptId || !questionId) throw new Error("ข้อมูลไม่ครบ");

  const [row, bundle] = await Promise.all([
    env.DB.prepare("SELECT * FROM exam_attempts WHERE attempt_id = ?").bind(attemptId).first(),
    getCachedCatalogBundle(env),
  ]);
  if (!row) throw new Error("ไม่พบรายการสอบ");
  if (String(row.gmail).toLowerCase().trim() !== email) throw new Error("ไม่มีสิทธิ์เข้าถึงรายการสอบนี้");
  const qIds = parseQuestionIdsJson(row.question_ids_json);
  if (!qIds.includes(questionId)) throw new Error("ข้อสอบนี้ไม่อยู่ในชุดที่กำลังทำ");

  const { setsById, qById } = bundle;
  const setMeta = resolveSetMeta(setsById, row.exam_set_id);
  const attemptCat = String(row.category || setMeta.category);
  if (!isInstantReviewCategory(attemptCat)) {
    throw new Error("ชุดข้อสอบนี้ไม่เปิดให้ดูเฉลยรายข้อระหว่างทำ");
  }
  const q = qById[questionId];
  if (!q) throw new Error("ไม่พบข้อมูลโจทย์");

  const evalSetMeta = { ...setMeta, category: attemptCat };
  const maxScore = computeQuestionPoints(q, evalSetMeta, setsById);
  let correctAnswer = "";
  let numSlots = [];
  let numSlotCount = 0;
  let numSlotLabels = [];
  if (q.questionType === "NUM") {
    const parsed = parseNumericAnswerKey(q.correctAnswer, attemptCat, false);
    numSlots = parsed.slots;
    numSlotCount = Math.max(1, parsed.slots.length);
    correctAnswer = parsed.canonical;
    numSlotLabels = (q.answerLabels || []).slice(0, numSlotCount);
  } else {
    correctAnswer = resolveMcCorrectAnswerKey(q.correctAnswer, q.choices);
  }
  const solutionImageUri = q.solutionDriveId ? await signMediaUrl(env, "sol", q.solutionDriveId, 1800) : "";

  return {
    ok: true,
    questionId: q.questionId,
    questionType: q.questionType,
    correctAnswer,
    numSlots,
    numSlotCount,
    numSlotLabels,
    maxScore: Math.round(maxScore * 100) / 100,
    hasSolutionImage: Boolean(q.solutionDriveId),
    solutionImageUri,
    solutionNote: q.solutionNote || "",
    solutionVideoUrl: q.solutionVideoUrl || "",
  };
}

async function handleCheckReviewQuestion(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  const email = payload.email;
  enforceRateLimit(`u_chk:${email}`, 60, 60_000);
  const attemptId = String(body.attemptId || "").trim();
  const questionId = String(body.questionId || "").trim();
  if (!attemptId || !questionId) throw new Error("ข้อมูลไม่ครบ");

  const [row, bundle] = await Promise.all([
    env.DB.prepare("SELECT * FROM exam_attempts WHERE attempt_id = ?").bind(attemptId).first(),
    getCachedCatalogBundle(env),
  ]);
  if (!row) throw new Error("ไม่พบรายการสอบ");
  if (String(row.gmail).toLowerCase().trim() !== email) throw new Error("ไม่มีสิทธิ์เข้าถึงรายการสอบนี้");
  if (row.status !== "IN_PROGRESS") throw new Error("ชุดข้อสอบนี้ถูกส่งตรวจแล้ว");

  const { setsById, qById } = bundle;
  const q = qById[questionId];
  if (!q) throw new Error("ไม่พบโจทย์ข้อนี้");

  const qIds = parseQuestionIdsJson(row.question_ids_json);
  if (!qIds.includes(questionId)) throw new Error("ข้อสอบนี้ไม่อยู่ในชุดที่กำลังทำ");

  const setMeta = resolveSetMeta(setsById, row.exam_set_id);
  const attemptCat = String(row.category || setMeta.category);
  if (!isInstantReviewCategory(attemptCat)) throw new Error("ชุดข้อสอบนี้ไม่รองรับการตรวจรายข้อระหว่างทำ");
  const evalSetMeta = { ...setMeta, category: attemptCat };

  const draft = parseDraftStateJson(row.draft_state_json) || { answers: {}, flags: {}, visited: {}, currentIndex: 0 };
  if (!draft.checkedQuestions || typeof draft.checkedQuestions !== "object") draft.checkedQuestions = {};
  const existingEntry = draft.checkedQuestions[questionId];
  const rawAns = body.answer !== undefined && body.answer !== null ? String(body.answer).trim().slice(0, 200) : "";

  if (existingEntry) {
    const evOld = evaluateSingleQuestionForReview(q, existingEntry.studentAnswer, evalSetMeta, setsById);
    const progOld = computeCheckedProgressFromDraft(qIds, draft, qById, evalSetMeta, setsById);
    const solUri = q.solutionDriveId ? await signMediaUrl(env, "sol", q.solutionDriveId, 1800) : "";
    return {
      ok: true,
      alreadyChecked: true,
      checkedAt: Number(existingEntry.checkedAt || 0),
      solutionImageUri: solUri,
      liveProgress: {
        checkedCount: progOld.checkedCount,
        correctCount: progOld.correctCount,
        wrongCount: progOld.wrongCount,
        totalQuestions: progOld.totalQuestions,
        mcScore: progOld.mcScore,
        numScore: progOld.numScore,
        totalScore: progOld.totalScore,
        maxScore: progOld.checkedMaxScore,
        scorePercent: progOld.scorePercent,
      },
      ...evOld,
    };
  }

  const evalRes = evaluateSingleQuestionForReview(q, rawAns, evalSetMeta, setsById);
  const checkedAt = Date.now();
  draft.checkedQuestions[questionId] = { studentAnswer: evalRes.studentAnswer, checkedAt };
  if (!draft.answers) draft.answers = {};
  draft.answers[questionId] = evalRes.studentAnswer;
  draft.savedAt = checkedAt;

  const prog = computeCheckedProgressFromDraft(qIds, draft, qById, evalSetMeta, setsById);
  const elapsedSec = Math.max(0, Math.floor((checkedAt - parseTsMs(row.started_at)) / 1000));
  await env.DB.prepare(
    "UPDATE exam_attempts SET duration_seconds=?, duration_display=?, mc_score=?, num_score=?, total_score=?, weak_chapters=?, max_score=?, score_percent=?, draft_state_json=? WHERE attempt_id=?"
  ).bind(
    elapsedSec, formatDurationDisplay(elapsedSec), prog.mcScore, prog.numScore, prog.totalScore,
    prog.weakChapters, prog.checkedMaxScore, prog.scorePercent, JSON.stringify(draft), attemptId
  ).run();
  await updateStudentSummaryStats(env, email, setsById, qById);

  const solUri = q.solutionDriveId ? await signMediaUrl(env, "sol", q.solutionDriveId, 1800) : "";
  return {
    ok: true,
    alreadyChecked: false,
    checkedAt,
    solutionImageUri: solUri,
    liveProgress: {
      checkedCount: prog.checkedCount,
      correctCount: prog.correctCount,
      wrongCount: prog.wrongCount,
      totalQuestions: prog.totalQuestions,
      mcScore: prog.mcScore,
      numScore: prog.numScore,
      totalScore: prog.totalScore,
      maxScore: prog.checkedMaxScore,
      scorePercent: prog.scorePercent,
    },
    ...evalRes,
  };
}

async function handleAbandonActiveAttempt(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  const email = payload.email;
  enforceRateLimit(`u_abn:${email}`, 20, 60_000);
  const targetAttemptId = String(body.attemptId || "").trim();
  const targetSetId = String(body.setId || "").trim();
  if (targetAttemptId) {
    await env.DB.prepare("UPDATE exam_attempts SET status='ABANDONED' WHERE attempt_id=? AND gmail=? AND status='IN_PROGRESS'").bind(targetAttemptId, email).run();
  } else if (targetSetId) {
    await env.DB.prepare("UPDATE exam_attempts SET status='ABANDONED' WHERE exam_set_id=? AND gmail=? AND status='IN_PROGRESS'").bind(targetSetId, email).run();
  } else {
    await env.DB.prepare("UPDATE exam_attempts SET status='ABANDONED' WHERE gmail=? AND status='IN_PROGRESS'").bind(email).run();
  }
  const bundle = await getCachedCatalogBundle(env);
  await updateStudentSummaryStats(env, email, bundle.setsById, bundle.qById);
  return { ok: true, portalUpdate: await buildPortalPayload(env, email, bundle.settings) };
}

async function handleSubmitExam(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  const email = payload.email;
  enforceRateLimit(`u_sub:${email}`, 12, 60_000);
  const attemptId = String(body.attemptId || "").trim();
  if (!attemptId) throw new Error("ไม่พบรหัสการสอบ");

  const [row, bundle] = await Promise.all([
    env.DB.prepare("SELECT * FROM exam_attempts WHERE attempt_id = ?").bind(attemptId).first(),
    getCachedCatalogBundle(env),
  ]);
  if (!row) throw new Error("ไม่พบรายการสอบ");
  if (String(row.gmail).toLowerCase().trim() !== email) throw new Error("ไม่มีสิทธิ์ส่งรายการสอบนี้");
  if (row.status === "SUBMITTED" || row.status === "TIMEOUT_SUBMITTED") {
    return await handleGetAttemptReview(env, { sessionToken: body.sessionToken, attemptId });
  }

  const { setsById, qById, settings } = bundle;
  const setMeta = resolveSetMeta(setsById, row.exam_set_id);
  const attemptCat = String(row.category || setMeta.category);
  const evalSetMeta = { ...setMeta, category: attemptCat };
  const qIds = parseQuestionIdsJson(row.question_ids_json);
  const draft = parseDraftStateJson(row.draft_state_json) || {};
  const answersIn = body.answers && typeof body.answers === "object" ? body.answers : (draft.answers || {});
  const checkedMap = (draft.checkedQuestions && typeof draft.checkedQuestions === "object") ? draft.checkedQuestions : {};

  const now = new Date();
  const submittedStr = formatThaiTimestamp(now);
  const elapsedSec = Math.max(0, Math.floor((now.getTime() - parseTsMs(row.started_at)) / 1000));
  const finalStatus = body.isTimeout ? "TIMEOUT_SUBMITTED" : "SUBMITTED";
  const allowInstant = isInstantReviewCategory(attemptCat);
  const hasAnyChecked = allowInstant && Object.keys(checkedMap).length > 0;
  const isPartialSubmitted = hasAnyChecked && Object.keys(checkedMap).length < qIds.length && body.finishPartial === true;

  let mcScore = 0;
  let numScore = 0;
  let mcMax = 0;
  let numMax = 0;
  const chAgg = {};
  const logStmts = [];

  for (let i = 0; i < qIds.length; i++) {
    const qid = qIds[i];
    const q = qById[qid];
    if (!q) continue;
    if (isPartialSubmitted && !checkedMap[qid]) continue;
    const rawAns = checkedMap[qid] ? checkedMap[qid].studentAnswer : (answersIn[qid] !== undefined ? answersIn[qid] : "");
    const ev = evaluateSingleQuestionForReview(q, rawAns, evalSetMeta, setsById);
    if (q.questionType === "NUM") {
      numMax += ev.maxScore;
      numScore += ev.scoreEarned;
    } else {
      mcMax += ev.maxScore;
      mcScore += ev.scoreEarned;
    }
    const cn = Number(q.chapterNo || 0);
    if (cn > 0) {
      if (!chAgg[cn]) chAgg[cn] = [0, 0];
      chAgg[cn][0] += 1;
      if (ev.isCorrect) chAgg[cn][1] += 1;
    }
    const logId = `${attemptId}-${String(i + 1).padStart(2, "0")}`;
    logStmts.push(
      env.DB.prepare(
        "INSERT OR REPLACE INTO answer_logs (log_id,attempt_id,submitted_at,gmail,seq_no,question_id,year_be,chapter_no,chapter_name,student_answer,correct_answer,is_correct,score_earned) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)"
      ).bind(
        logId, attemptId, submittedStr, email, i + 1, qid, String(q.yearBE || ""),
        cn, q.chapterName || "", ev.studentAnswer, ev.correctAnswer, ev.isCorrect ? 1 : 0, ev.scoreEarned
      )
    );
  }

  const totalScore = Math.round((mcScore + numScore) * 100) / 100;
  const maxScore = Math.round((mcMax + numMax) * 100) / 100 || 100;
  const scorePercent = maxScore > 0 ? Math.round((totalScore * 1000) / maxScore) / 10 : 0;
  const weakList = [];
  for (const cn of Object.keys(chAgg)) {
    const [t, c] = chAgg[cn];
    if (t > 0 && c / t < 0.7) {
      const m = getChapterMeta(Number(cn));
      weakList.push(`บทที่ ${m.no} ${m.name}`);
    }
  }

  await env.DB.prepare("DELETE FROM answer_logs WHERE attempt_id = ?").bind(attemptId).run();
  if (logStmts.length > 0) {
    for (let i = 0; i < logStmts.length; i += 40) {
      await env.DB.batch(logStmts.slice(i, i + 40));
    }
  }
  await env.DB.prepare(
    "UPDATE exam_attempts SET submitted_at=?, status=?, duration_seconds=?, duration_display=?, mc_score=?, num_score=?, total_score=?, weak_chapters=?, max_score=?, score_percent=? WHERE attempt_id=?"
  ).bind(
    submittedStr, finalStatus, elapsedSec, formatDurationDisplay(elapsedSec),
    Math.round(mcScore * 100) / 100, Math.round(numScore * 100) / 100, totalScore,
    weakList.join(", "), maxScore, scorePercent, attemptId
  ).run();
  await updateStudentSummaryStats(env, email, setsById, qById);

  return await buildAttemptReviewPayload(env, attemptId, email, settings, false);
}

async function buildAttemptReviewPayload(env, attemptId, callerEmail, optSettings, skipPortalUpdate = false) {
  const [row, bundle] = await Promise.all([
    env.DB.prepare("SELECT * FROM exam_attempts WHERE attempt_id = ?").bind(attemptId).first(),
    getCachedCatalogBundle(env),
  ]);
  if (!row) throw new Error("ไม่พบรายการสอบที่ระบุ");
  const settings = optSettings || bundle.settings;
  const isAdmin = isAdminEmail(callerEmail, settings);
  const attemptEmail = String(row.gmail || "").toLowerCase().trim();
  if (!isAdmin && attemptEmail !== callerEmail) throw new Error("ไม่มีสิทธิ์เข้าดูใบตรวจคำตอบนี้");

  const status = String(row.status || "");
  if (status !== "SUBMITTED" && status !== "TIMEOUT_SUBMITTED") {
    throw new Error("รายการสอบนี้ยังไม่ได้ส่งตรวจ");
  }

  const logsRes = await env.DB.prepare("SELECT * FROM answer_logs WHERE attempt_id = ? ORDER BY seq_no").bind(attemptId).all();
  const { setsById, qById } = bundle;
  const setMeta = resolveSetMeta(setsById, row.exam_set_id);
  const attemptCat = String(row.category || setMeta.category);
  const evalSetMeta = { ...setMeta, category: attemptCat };
  const qIds = parseQuestionIdsJson(row.question_ids_json);

  const logByQid = {};
  for (const lr of logsRes.results || []) {
    logByQid[String(lr.question_id)] = {
      studentAnswer: String(lr.student_answer || "").replace(/^'/, ""),
      isCorrect: Number(lr.is_correct) === 1,
      scoreEarned: Number(lr.score_earned || 0),
    };
  }

  const reviewItems = [];
  const chMap = {};
  let calcMcMax = 0;
  let calcNumMax = 0;
  let fullSetMaxScore = 0;
  let correctCount = 0;
  let wrongCount = 0;
  const isPartialSubmitted = Object.keys(logByQid).length > 0 && Object.keys(logByQid).length < qIds.length;

  for (let i = 0; i < qIds.length; i++) {
    const qid = qIds[i];
    const q = qById[qid];
    if (!q) continue;
    const qPts = computeQuestionPoints(q, evalSetMeta, setsById);
    fullSetMaxScore += qPts;
    const log = logByQid[qid];
    if (isPartialSubmitted && !log) continue;
    const stuAns = log ? log.studentAnswer : "";
    const ev = evaluateSingleQuestionForReview(q, stuAns, evalSetMeta, setsById);
    const isCorrect = log ? log.isCorrect : ev.isCorrect;
    const earned = log ? log.scoreEarned : ev.scoreEarned;
    if (isCorrect) correctCount++;
    else wrongCount++;
    if (q.questionType === "NUM") calcNumMax += qPts;
    else calcMcMax += qPts;

    const cn = Number(q.chapterNo || 0);
    if (cn > 0) {
      if (!chMap[cn]) {
        const m = getChapterMeta(cn);
        chMap[cn] = { chapterNo: cn, groupNo: m.groupNo, groupName: m.groupName, chapterName: m.name, total: 0, correct: 0, accuracy: 0 };
      }
      chMap[cn].total++;
      if (isCorrect) chMap[cn].correct++;
    }
    const origSet = (q.setId && setsById[q.setId]) || null;
    reviewItems.push({
      seqNo: reviewItems.length + 1,
      questionOrder: Number(q.questionOrder || reviewItems.length + 1),
      questionId: q.questionId,
      setId: q.setId || "",
      sourceSetId: q.setId || "",
      sourceTitle: (origSet && origSet.title) || "",
      yearBE: q.yearBE,
      questionType: q.questionType,
      groupNo: q.groupNo,
      chapterNo: q.chapterNo,
      chapterName: q.chapterName,
      in2560Scope: q.in2560Scope,
      questionText: q.questionText,
      questionImageUrl: q.questionImageUrl,
      choices: q.questionType === "MC" ? q.choices : [],
      choiceImages: q.questionType === "MC" ? q.choiceImages : [],
      studentAnswer: ev.studentAnswer,
      correctAnswer: ev.correctAnswer,
      numSlotCount: q.questionType === "NUM" ? ev.numSlotCount : 0,
      numSlotLabels: ev.numSlotLabels,
      numSlotResults: q.questionType === "NUM" ? ev.numSlotResults : [],
      isCorrect,
      scoreEarned: earned,
      maxScore: qPts,
      hasSolutionImage: Boolean(q.solutionDriveId),
      solutionNote: q.solutionNote || "",
      solutionVideoUrl: q.solutionVideoUrl || "",
    });
  }

  const chapterBreakdown = Object.keys(chMap)
    .map((k) => {
      const c = chMap[k];
      c.accuracy = c.total > 0 ? Math.round((c.correct * 1000) / c.total) / 10 : 0;
      return c;
    })
    .sort((a, b) => a.chapterNo - b.chapterNo);

  const mcScore = Number(row.mc_score || 0);
  const numScore = Number(row.num_score || 0);
  const totalScore = Number(row.total_score || 0);
  const computedMax = Math.round((calcMcMax + calcNumMax) * 100) / 100;
  const maxScore = Number(row.max_score || 0) > 0 ? Number(row.max_score) : computedMax || 100;
  const scorePercent = row.score_percent !== "" && row.score_percent !== null && row.score_percent !== undefined
    ? Number(row.score_percent)
    : maxScore > 0 ? Math.round((totalScore * 1000) / maxScore) / 10 : 0;
  const durLimitSec = setMeta.durationMinutes > 0 ? setMeta.durationMinutes * 60 : 0;

  return {
    ok: true,
    summary: {
      attemptId: row.attempt_id,
      studentEmail: attemptEmail,
      studentName: String(row.student_fullname || ""),
      setId: row.exam_set_id,
      examMode: row.exam_set_id,
      setTitle: setMeta.title,
      category: attemptCat,
      startedAt: formatIso(row.started_at),
      submittedAt: formatIso(row.submitted_at),
      status,
      durationSeconds: Number(row.duration_seconds || 0),
      durationLimitSeconds: durLimitSec,
      isUntimed: durLimitSec === 0,
      durationDisplay: String(row.duration_display || ""),
      mcScore,
      mcMaxScore: Math.round(calcMcMax * 100) / 100,
      numScore,
      numMaxScore: Math.round(calcNumMax * 100) / 100,
      totalScore,
      maxScore,
      fullSetMaxScore: Math.round(fullSetMaxScore * 100) / 100,
      scorePercent,
      attemptedCount: isPartialSubmitted ? reviewItems.length : qIds.length,
      correctCount,
      wrongCount,
      totalQuestions: qIds.length,
      hasPartialProgress: false,
      isPartialAttempt: isPartialSubmitted,
      sampleCount: setMeta.sampleCount || 0,
      passScorePercent: setMeta.passScorePercent || 0,
      passed: setMeta.passScorePercent > 0 ? scorePercent >= setMeta.passScorePercent : null,
      weakChapters: String(row.weak_chapters || ""),
    },
    chapterBreakdown,
    items: reviewItems,
    portalUpdate: !skipPortalUpdate && attemptEmail === callerEmail ? await buildPortalPayload(env, callerEmail, settings) : null,
  };
}

async function handleGetAttemptReview(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  enforceRateLimit(`u_all:${payload.email}`, 120, 60_000);
  const bundle = await getCachedCatalogBundle(env);
  return await buildAttemptReviewPayload(env, String(body.attemptId || "").trim(), payload.email, bundle.settings, false);
}

async function handleGetSolutionImages(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  const email = payload.email;
  enforceRateLimit(`u_sol:${email}`, 60, 60_000);
  const attemptId = String(body.attemptId || "").trim();
  const reqIds = Array.isArray(body.questionIds) ? body.questionIds.slice(0, 10) : [];
  if (!attemptId || reqIds.length === 0) return { ok: true, images: {} };

  const [bundle, row] = await Promise.all([
    getCachedCatalogBundle(env),
    env.DB.prepare("SELECT gmail, status, question_ids_json, draft_state_json FROM exam_attempts WHERE attempt_id = ?").bind(attemptId).first(),
  ]);
  const isAdmin = isAdminEmail(email, bundle.settings);
  if (!row) throw new Error("ไม่พบรายการสอบ");
  const owner = String(row.gmail || "").toLowerCase().trim();
  if (!isAdmin && owner !== email) throw new Error("ไม่มีสิทธิ์เข้าดูภาพเฉลยของรายการสอบนี้");

  const isSubmitted = row.status === "SUBMITTED" || row.status === "TIMEOUT_SUBMITTED";
  const qIds = parseQuestionIdsJson(row.question_ids_json);
  const draft = parseDraftStateJson(row.draft_state_json) || {};
  const checkedMap = draft.checkedQuestions || {};

  const images = {};
  for (const rawQid of reqIds) {
    const qid = String(rawQid || "").trim();
    if (!qid || !qIds.includes(qid)) continue;
    // STRICT SECURITY: only serve solution image if submitted OR already graded in checkedQuestions (or Admin)
    if (!isAdmin && !isSubmitted && !checkedMap[qid]) continue;
    const q = bundle.qById[qid];
    const sid = q ? String(q.solutionDriveId || "").trim() : "";
    images[qid] = sid ? await signMediaUrl(env, "sol", sid, 1800) : "";
  }
  return { ok: true, images };
}

async function handleGetQBankPdf(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  enforceRateLimit(`u_qbank:${payload.email}`, 35, 60_000);
  const bundle = await getCachedCatalogBundle(env);
  if (!isAdminEmail(payload.email, bundle.settings) && !bundle.settings.systemOpen) {
    throw new Error(bundle.settings.closedMessage);
  }
  const bookId = String(body.bookId || "").trim();
  if (!/^[A-Za-z0-9_-]{1,50}$/.test(bookId)) {
    throw new Error("รหัสชุดคลังข้อสอบไม่ถูกต้อง: " + bookId);
  }
  const key = `qbank/${bookId}.pdf`;
  let sizeBytes = QBANK_PDF_SIZE_CACHE.get(key);
  if (!sizeBytes) {
    const head = await env.MEDIA.head(key);
    if (!head) throw new Error("ไม่พบชุดคลังข้อสอบที่ระบุ: " + bookId);
    sizeBytes = head.size;
    QBANK_PDF_SIZE_CACHE.set(key, sizeBytes);
  }
  const pdfUrl = await signMediaUrl(env, "qbank", bookId, 1800);
  return {
    ok: true,
    bookId,
    mimeType: "application/pdf",
    sizeBytes,
    pdfUrl,
  };
}

async function handleGetQuestionMediaImages(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  enforceRateLimit(`u_qmedia:${payload.email}`, 45, 60_000);
  const bundle = await getCachedCatalogBundle(env);
  const { settings, allowedQuestionImageIds } = bundle;
  const isAdmin = isAdminEmail(payload.email, settings);
  if (!isAdmin && !settings.allowQuestionDownload) throw new Error("คุณครูได้ปิดการดาวน์โหลดโจทย์ชั่วคราว");
  if (!isAdmin && !settings.systemOpen) throw new Error(settings.closedMessage);

  const reqIds = Array.isArray(body.fileIds) ? body.fileIds.slice(0, 15) : [];
  if (reqIds.length === 0) return { ok: true, images: {} };

  const base = String(env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  const images = {};
  for (const rawId of reqIds) {
    const fileId = String(rawId || "").trim();
    if (!fileId || !allowedQuestionImageIds[fileId]) continue;
    images[fileId] = `${base}/r2/q/${encodeURIComponent(fileId)}`;
  }
  return { ok: true, images };
}

/* ==========================================================================
   Admin Handlers
   ========================================================================== */
async function handleAdminVerifyPin(env, body, clientIp = "unknown") {
  const payload = await verifySessionPayload(env, body.sessionToken);
  const settings = await getSystemSettings(env);
  if (!isAdminEmail(payload.email, settings)) throw new Error("บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ (Admin)");
  const failKey = `pin_fail:${payload.email}:${clientIp}`;
  const curBucket = RL_BUCKETS.get(failKey);
  if (curBucket && curBucket.resetAt > Date.now() && curBucket.count >= 8) {
    const waitSec = Math.max(1, Math.ceil((curBucket.resetAt - Date.now()) / 1000));
    throw new Error(`กรอกรหัส PIN ผิดเกินจำนวนครั้ง กรุณารอ ${waitSec} วินาที`);
  }
  const inputPin = String(body.pin || "").trim();
  if (settings.hasAdminPasscode && inputPin !== settings.adminPasscode) {
    checkRateLimit(failKey, 8, 300_000);
    throw new Error("รหัส PIN แอดมินไม่ถูกต้อง");
  }
  RL_BUCKETS.delete(failKey);
  const upgradedToken = await createSessionToken(env, payload.email, payload.authMethod, true);
  return { ok: true, sessionToken: upgradedToken, isAdmin: true, adminRequiresPin: false };
}

async function handleAdminGetDashboard(env, body) {
  const { settings } = await requireAdmin(env, body);
  const [rawSets, allQs, stuRes, attRes, logRes] = await Promise.all([
    getAllExamSetsRaw(env),
    getAllQuestions(env),
    env.DB.prepare("SELECT * FROM students_profile").all(),
    env.DB.prepare("SELECT * FROM exam_attempts ORDER BY started_at DESC").all(),
    env.DB.prepare("SELECT * FROM answer_logs ORDER BY submitted_at DESC, seq_no DESC").all(),
  ]);
  const catalog = buildExamSetsCatalog(rawSets, allQs);
  const setsById = getSetsMap(catalog);
  const qById = {};
  const qLookup = {};
  let alevelQCount = 0;
  let samanQCount = 0;
  let retakeQCount = 0;
  let reviewQCount = 0;

  for (const q of allQs) {
    qById[q.questionId] = q;
    const pSet = setsById[q.setId] || {};
    const cat = pSet.category || "";
    if (cat === "ALEVEL") alevelQCount++;
    else if (cat === "SAMAN") samanQCount++;
    else if (cat === "RETAKE") retakeQCount++;
    else reviewQCount++;
    qLookup[q.questionId] = {
      setId: q.setId || "",
      setTitle: pSet.title || "",
      yearBE: q.yearBE || "",
      chapterNo: Number(q.chapterNo || 0),
      chapterName: q.chapterName || "",
      questionType: q.questionType || "MC",
    };
  }

  const adminMap = {};
  for (const e of settings.adminEmails) adminMap[e] = true;

  const profileByEmail = {};
  const students = (stuRes.results || []).map((r) => {
    const gmail = String(r.gmail || "").toLowerCase().trim();
    const st = {
      gmail,
      firstName: String(r.first_name || ""),
      lastName: String(r.last_name || ""),
      school: String(r.school || ""),
      gradeLevel: String(r.grade_level || ""),
      phone: String(r.phone || "").replace(/^'/, ""),
      lineId: String(r.line_id || ""),
      registeredAt: formatIso(r.registered_at),
      updatedAt: formatIso(r.updated_at),
      totalAttempts: 0,
      highestScore: 0,
      averageScore: 0,
      studentId: String(r.student_id || "").replace(/^'/, "").trim(),
      room: String(r.room || "").replace(/^'/, "").trim(),
      isAdmin: Boolean(adminMap[gmail]),
    };
    profileByEmail[gmail] = st;
    return st;
  });

  const attempts = [];
  const submittedAttemptSet = {};
  const inProgressScoredAgg = {};
  const liveStats = {};

  for (const row of attRes.results || []) {
    const attId = String(row.attempt_id || "").trim();
    const gmail = String(row.gmail || "").toLowerCase().trim();
    const prof = profileByEmail[gmail] || {};
    const status = String(row.status || "");
    const isSubmitted = status === "SUBMITTED" || status === "TIMEOUT_SUBMITTED";
    if (isSubmitted) submittedAttemptSet[attId] = true;

    const setId = String(row.exam_set_id || "").trim();
    const setMeta = resolveSetMeta(setsById, setId);
    const attemptCat = String(row.category || setMeta.category);
    const rec = getAttemptScoreRecord(row, setMeta, setsById, qById);

    if (rec.hasScore) {
      if (!liveStats[gmail]) liveStats[gmail] = { count: 0, sumPct: 0, maxPct: 0 };
      liveStats[gmail].count++;
      liveStats[gmail].sumPct += rec.scorePercent;
      if (rec.scorePercent > liveStats[gmail].maxPct) liveStats[gmail].maxPct = rec.scorePercent;
      if (status === "IN_PROGRESS") inProgressScoredAgg[attId] = rec;
    }

    attempts.push({
      attemptId: attId,
      gmail,
      studentFullName: String(row.student_fullname || (prof.firstName ? `${prof.firstName} ${prof.lastName}` : gmail)),
      school: prof.school || "",
      gradeLevel: prof.gradeLevel || "",
      studentId: prof.studentId || "",
      room: prof.room || "",
      isAdminAccount: Boolean(adminMap[gmail]),
      setId,
      examMode: setId,
      setTitle: setMeta.title,
      category: attemptCat,
      startedAt: formatIso(row.started_at),
      submittedAt: isSubmitted ? formatIso(row.submitted_at) : rec.lastCheckedAt,
      status,
      durationSeconds: Number(row.duration_seconds || 0),
      durationDisplay: String(row.duration_display || ""),
      mcScore: rec.mcScore,
      numScore: rec.numScore,
      totalScore: rec.totalScore,
      mcMaxScore: rec.mcMaxScore,
      numMaxScore: rec.numMaxScore,
      maxScore: rec.maxScore,
      fullSetMaxScore: rec.fullSetMaxScore,
      scorePercent: rec.scorePercent,
      checkedCount: rec.checkedCount,
      attemptedCount: rec.attemptedCount,
      correctCount: rec.correctCount,
      wrongCount: rec.wrongCount,
      totalQuestions: rec.totalQuestions,
      hasPartialProgress: rec.isPartialProgress,
      isPartialAttempt: rec.isPartialAttempt,
      lastCheckedAt: rec.lastCheckedAt,
      sampleCount: setMeta.sampleCount || 0,
      passScorePercent: setMeta.passScorePercent || 0,
      passed: isSubmitted && setMeta.passScorePercent > 0 ? rec.scorePercent >= setMeta.passScorePercent : null,
      weakChapters: rec.weakChapters,
    });
  }

  for (const st of students) {
    const ls = liveStats[st.gmail];
    if (ls && ls.count > 0) {
      st.totalAttempts = ls.count;
      st.highestScore = Math.round(ls.maxPct * 10) / 10;
      st.averageScore = Math.round((ls.sumPct * 100) / ls.count) / 100;
    }
  }

  const attemptChapterAgg = {};
  const itemLogsCompact = [];
  const questionMeta = {};
  const maxLogs = 50000;
  let logsTruncated = false;

  for (const r of logRes.results || []) {
    const attId = String(r.attempt_id || "").trim();
    if (!attId || !submittedAttemptSet[attId]) continue;
    const qid = String(r.question_id || "").trim();
    const chNo = Number(r.chapter_no || 0);
    const stuAns = String(r.student_answer || "").replace(/^'/, "");
    const ok = Number(r.is_correct) === 1;
    if (chNo > 0) {
      if (!attemptChapterAgg[attId]) attemptChapterAgg[attId] = {};
      if (!attemptChapterAgg[attId][chNo]) attemptChapterAgg[attId][chNo] = [0, 0];
      attemptChapterAgg[attId][chNo][0]++;
      if (ok) attemptChapterAgg[attId][chNo][1]++;
    }
    if (qid && !questionMeta[qid]) {
      questionMeta[qid] = qLookup[qid] || {
        setId: "",
        setTitle: "",
        yearBE: Number(r.year_be || 0) || "",
        chapterNo: chNo,
        chapterName: String(r.chapter_name || ""),
        questionType: stuAns.includes(".") || stuAns.includes(";") ? "NUM" : "MC",
      };
    }
    if (itemLogsCompact.length < maxLogs) itemLogsCompact.push([attId, qid, stuAns, ok ? 1 : 0]);
    else logsTruncated = true;
  }

  for (const attId of Object.keys(inProgressScoredAgg)) {
    const rec = inProgressScoredAgg[attId];
    if (Object.keys(rec.chapterAgg).length > 0) attemptChapterAgg[attId] = rec.chapterAgg;
    for (const it of rec.checkedItems) {
      if (!questionMeta[it.qid]) {
        questionMeta[it.qid] = qLookup[it.qid] || {
          setId: it.q.setId || "",
          setTitle: "",
          yearBE: it.q.yearBE || "",
          chapterNo: Number(it.q.chapterNo || 0),
          chapterName: String(it.q.chapterName || ""),
          questionType: it.q.questionType || "MC",
        };
      }
      if (itemLogsCompact.length < maxLogs) itemLogsCompact.push([attId, it.qid, String(it.studentAnswer || ""), it.isCorrect ? 1 : 0]);
      else logsTruncated = true;
    }
  }

  const sheetRes = await env.DB.prepare("SELECT DISTINCT source_sheet FROM questions").all();
  const availSheets = Array.from(new Set(["Questions_Bank", ...(sheetRes.results || []).map((x) => String(x.source_sheet || "").trim()).filter(Boolean)]));

  return {
    ok: true,
    apiVersion: env.API_VERSION || "4.1.0-cf-shield",
    systemStatus: {
      isOpen: settings.systemOpen,
      allowQuestionDownload: settings.allowQuestionDownload !== false,
      closedMessage: settings.closedMessage,
      adminEmails: settings.adminEmails,
      hasAdminPasscode: settings.hasAdminPasscode,
    },
    examSets: catalog,
    availableQuestionSheets: availSheets,
    bankSummary: {
      totalQuestions: allQs.length,
      totalSets: catalog.length,
      alevelQuestionCount: alevelQCount,
      samanQuestionCount: samanQCount,
      reviewQuestionCount: reviewQCount,
      retakeQuestionCount: retakeQCount,
    },
    students,
    attempts,
    questionMeta,
    attemptChapterAgg,
    itemLogsCompact,
    logsTruncated,
  };
}

function buildAdminSetQuestionsList(allQs, setMeta, optSetsById) {
  const setId = String(setMeta.setId || "").trim();
  const compChNo = parseCompTopicSetId(setId);
  const isCustom = Boolean(setMeta.sourceSheet && setMeta.sourceSheet !== "Questions_Bank");
  const filtered = compChNo > 0 && optSetsById
    ? sortCompetitionTopicQuestions(getCompetitionTopicPool(allQs, optSetsById, compChNo, true), "YEAR_DESC")
    : allQs
        .filter((q) => q.setId === setId)
        .sort((a, b) => (a.questionOrder !== b.questionOrder ? a.questionOrder - b.questionOrder : a.questionId.localeCompare(b.questionId)));

  return filtered.map((q, idx) => {
    const parentMeta = compChNo > 0 && optSetsById && optSetsById[q.setId] ? optSetsById[q.setId] : setMeta;
    return {
      questionId: q.questionId,
      setId: q.setId,
      questionOrder: Number(q.questionOrder || idx + 1),
      questionType: q.questionType,
      chapterNo: Number(q.chapterNo || 0),
      chapterName: q.chapterName || "",
      points: Number(q.points || 0),
      effectivePoints: computeQuestionPoints(q, parentMeta, optSetsById),
      questionText: q.questionText || "",
      questionImageUrl: q.questionImageUrl || "",
      choices: q.questionType === "MC" ? q.choices : [],
      choiceImages: q.questionType === "MC" ? q.choiceImages : [],
      correctAnswer: q.questionType === "NUM"
        ? formatNumericCorrectAnswer(q.correctAnswer, parentMeta.category)
        : resolveMcCorrectAnswerKey(q.correctAnswer, q.choices),
      answerLabels: q.questionType === "NUM" ? q.answerLabels : [],
      solutionDriveId: q.solutionDriveId || "",
      solutionNote: q.solutionNote || "",
      solutionVideoUrl: q.solutionVideoUrl || "",
      isCustomSheet: isCustom,
    };
  });
}

async function handleAdminGetSetQuestions(env, body) {
  await requireAdmin(env, body);
  const setId = String(body.setId || "").trim();
  if (!setId) throw new Error("กรุณาระบุรหัสชุดข้อสอบ (setId)");
  const bundle = await getCachedCatalogBundle(env);
  const { allQs, catalog, setsById } = bundle;
  let setMeta = catalog.find((s) => s.setId === setId);
  if (!setMeta && parseCompTopicSetId(setId) > 0) {
    setMeta = resolveSetMeta(setsById, setId);
  }
  if (!setMeta) throw new Error(`ไม่พบชุดข้อสอบ (${setId})`);
  return { ok: true, set: setMeta, questions: buildAdminSetQuestionsList(allQs, setMeta, setsById) };
}

async function handleAdminGetSolutionImage(env, body) {
  await requireAdmin(env, body);
  const driveId = String(body.driveId || "").trim();
  if (!driveId || !/^[A-Za-z0-9._-]{3,120}$/.test(driveId)) {
    throw new Error("กรุณาระบุรหัสภาพเฉลยให้ถูกต้อง");
  }
  const head = await env.MEDIA.head(`solutions/${driveId}`);
  if (!head) throw new Error("ไม่พบภาพเฉลยใน Cloudflare R2: " + driveId);
  const signedUrl = await signMediaUrl(env, "sol", driveId, 1800);
  return { ok: true, driveId, dataUri: signedUrl };
}

async function handleAdminSaveExamSet(env, body, ctx) {
  await requireAdmin(env, body);
  const s = body.examSet || body;
  const setId = String(s.setId || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "_");
  if (!setId) throw new Error("กรุณาระบุรหัสชุดข้อสอบ (Set_ID)");
  const title = String(s.title || "").trim();
  if (!title) throw new Error("กรุณาระบุชื่อชุดข้อสอบ");
  const existing = await env.DB.prepare("SELECT set_id FROM exam_sets WHERE set_id = ?").bind(setId).first();
  const created = !existing;
  if (created) {
    await env.DB.prepare(
      "INSERT INTO exam_sets (set_id,category,title,subtitle,year_be,grade_level,term,duration_minutes,mc_points,num_points,status,sort_order,question_count,notes,sample_count,pass_score_percent,source_sheet) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?)"
    ).bind(
      setId, String(s.category || "LESSON").toUpperCase(), title, String(s.subtitle || ""), String(s.yearBE || ""),
      String(s.gradeLevel || ""), String(s.term || "-"), Number(s.durationMinutes ?? 0), Number(s.mcPoints ?? 3),
      Number(s.numPoints ?? 5), String(s.status || "OPEN").toUpperCase(), Number(s.sortOrder ?? 100),
      String(s.notes || ""), Number(s.sampleCount ?? 0), Number(s.passScorePercent ?? 0), String(s.sourceSheet || "Questions_Bank")
    ).run();
  } else {
    await env.DB.prepare(
      "UPDATE exam_sets SET category=?, title=?, subtitle=?, year_be=?, grade_level=?, term=?, duration_minutes=?, mc_points=?, num_points=?, status=?, sort_order=?, notes=?, sample_count=?, pass_score_percent=?, source_sheet=? WHERE set_id=?"
    ).bind(
      String(s.category || "LESSON").toUpperCase(), title, String(s.subtitle || ""), String(s.yearBE || ""),
      String(s.gradeLevel || ""), String(s.term || "-"), Number(s.durationMinutes ?? 0), Number(s.mcPoints ?? 3),
      Number(s.numPoints ?? 5), String(s.status || "OPEN").toUpperCase(), Number(s.sortOrder ?? 100),
      String(s.notes || ""), Number(s.sampleCount ?? 0), Number(s.passScorePercent ?? 0),
      String(s.sourceSheet || "Questions_Bank"), setId
    ).run();
  }
  invalidateCatalogCache();
  safeEdgeCacheDelete(ctx, PING_EDGE_CACHE_URL);
  const [bundle, sheetRes] = await Promise.all([
    getCachedCatalogBundle(env),
    env.DB.prepare("SELECT DISTINCT source_sheet FROM questions").all(),
  ]);
  return {
    ok: true,
    created,
    setId,
    examSets: bundle.catalog,
    availableQuestionSheets: Array.from(new Set(["Questions_Bank", ...(sheetRes.results || []).map((x) => String(x.source_sheet || ""))])),
  };
}

async function handleAdminAddQuestion(env, body, ctx) {
  await requireAdmin(env, body);
  const qIn = body.question || body;
  const setId = String(qIn.setId || "").trim();
  if (!setId) throw new Error("กรุณาเลือกชุดข้อสอบ (setId)");
  const setRow = await env.DB.prepare("SELECT * FROM exam_sets WHERE set_id = ?").bind(setId).first();
  if (!setRow) throw new Error("ไม่พบชุดข้อสอบ: " + setId);

  const qType = String(qIn.questionType || "MC").toUpperCase() === "NUM" ? "NUM" : "MC";
  const chNo = Number(qIn.chapterNo || 1);
  const chMeta = getChapterMeta(chNo);
  const maxOrderRow = await env.DB.prepare("SELECT COALESCE(MAX(question_order), 0) AS m, COALESCE(MAX(sort_index), 0) AS si FROM questions WHERE set_id = ?").bind(setId).first();
  const nextOrder = Number((maxOrderRow && maxOrderRow.m) || 0) + 1;
  const nextSortIdx = Number((maxOrderRow && maxOrderRow.si) || 0) + 1;

  let newId = `${setId}_${String(nextOrder).padStart(2, "0")}`;
  const clash = await env.DB.prepare("SELECT question_id FROM questions WHERE question_id = ?").bind(newId).first();
  if (clash) newId = `${setId}_${Date.now().toString(36).toUpperCase()}`;

  const choices = Array.isArray(qIn.choices) ? qIn.choices : [];
  const cImgs = Array.isArray(qIn.choiceImages) ? qIn.choiceImages : [];
  let correctAns = String(qIn.correctAnswer || "").trim();
  let answerLabelsStr = "";
  if (qType === "NUM") {
    const parsed = parseNumericAnswerKey(correctAns, setRow.category, true);
    correctAns = parsed.canonical;
    answerLabelsStr = serializeAnswerLabels(qIn.answerLabels, parsed.slots.length);
  } else {
    correctAns = resolveMcCorrectAnswerKey(correctAns, choices);
  }

  await env.DB.prepare(
    "INSERT INTO questions (question_id,year_be,curriculum,in_2560_scope,question_type,group_no,chapter_no,chapter_name,question_text,question_image_url,choice_1,choice_2,choice_3,choice_4,choice_5,correct_answer,solution_drive_id,solution_note,set_id,question_order,points,choice_1_image,choice_2_image,choice_3_image,choice_4_image,choice_5_image,solution_video_url,answer_labels,source_sheet,sort_index) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
  ).bind(
    newId, String(setRow.year_be || ""), String(setRow.category || "NEW").toUpperCase(),
    chNo >= 1 && chNo <= 20 ? 1 : 0, qType, chMeta.groupNo, chNo, chMeta.name,
    String(qIn.questionText || ""), String(qIn.questionImageUrl || "").trim(),
    String(choices[0] || ""), String(choices[1] || ""), String(choices[2] || ""), String(choices[3] || ""), String(choices[4] || ""),
    correctAns, String(qIn.solutionDriveId || "").trim(), String(qIn.solutionNote || ""),
    setId, nextOrder, Number(qIn.points || 0),
    String(cImgs[0] || "").trim(), String(cImgs[1] || "").trim(), String(cImgs[2] || "").trim(), String(cImgs[3] || "").trim(), String(cImgs[4] || "").trim(),
    String(qIn.solutionVideoUrl || "").trim(), answerLabelsStr, String(setRow.source_sheet || "Questions_Bank"), nextSortIdx
  ).run();

  invalidateCatalogCache();
  safeEdgeCacheDelete(ctx, PING_EDGE_CACHE_URL);
  const bundle = await getCachedCatalogBundle(env);
  return { ok: true, questionId: newId, setId, questionOrder: nextOrder, examSets: bundle.catalog };
}

async function handleAdminUpdateQuestion(env, body, ctx) {
  await requireAdmin(env, body);
  const qIn = body.question || body;
  const setId = String(body.setId || qIn.setId || "").trim();
  const questionId = String(body.questionId || qIn.questionId || "").trim();
  if (!questionId) throw new Error("ไม่พบรหัสข้อสอบ (questionId)");

  const cur = await env.DB.prepare("SELECT * FROM questions WHERE question_id = ?").bind(questionId).first();
  if (!cur) throw new Error("ไม่พบโจทย์ข้อนี้: " + questionId);

  const reqTargetSetId = String(qIn.targetSetId || body.targetSetId || cur.set_id || setId).trim();
  const targetSet = await env.DB.prepare("SELECT * FROM exam_sets WHERE set_id = ?").bind(reqTargetSetId).first();
  if (!targetSet) throw new Error("ไม่พบหัวข้อปลายทาง: " + reqTargetSetId);
  const effectiveCat = String(targetSet.category || cur.curriculum || "");

  if (body.quickAnswerOnly === true) {
    const qType = String(cur.question_type || "MC").toUpperCase();
    const rawAns = String(qIn.correctAnswer ?? body.correctAnswer ?? "").trim();
    let finalAns = rawAns;
    if (qType === "NUM") finalAns = parseNumericAnswerKey(rawAns, effectiveCat, true).canonical;
    else finalAns = resolveMcCorrectAnswerKey(rawAns, [cur.choice_1, cur.choice_2, cur.choice_3, cur.choice_4, cur.choice_5]);
    await env.DB.prepare("UPDATE questions SET correct_answer = ? WHERE question_id = ?").bind(finalAns, questionId).run();
  } else {
    const qType = String(qIn.questionType || cur.question_type || "MC").toUpperCase() === "NUM" ? "NUM" : "MC";
    const chNo = Number(qIn.chapterNo || cur.chapter_no || 1);
    const chMeta = getChapterMeta(chNo);
    const choices = Array.isArray(qIn.choices) ? qIn.choices : [cur.choice_1, cur.choice_2, cur.choice_3, cur.choice_4, cur.choice_5];
    const cImgs = Array.isArray(qIn.choiceImages) ? qIn.choiceImages : [cur.choice_1_image, cur.choice_2_image, cur.choice_3_image, cur.choice_4_image, cur.choice_5_image];
    let correctAns = String(qIn.correctAnswer ?? body.correctAnswer ?? cur.correct_answer ?? "").trim();
    let answerLabelsStr = String(cur.answer_labels || "");
    if (qType === "NUM") {
      const parsed = parseNumericAnswerKey(correctAns, effectiveCat, true);
      correctAns = parsed.canonical;
      answerLabelsStr = qIn.answerLabels !== undefined ? serializeAnswerLabels(qIn.answerLabels, parsed.slots.length) : answerLabelsStr;
    } else {
      correctAns = resolveMcCorrectAnswerKey(correctAns, choices);
      answerLabelsStr = "";
    }
    const moving = reqTargetSetId !== String(cur.set_id);
    let nextOrder = Number(cur.question_order || 1);
    if (moving) {
      const mRow = await env.DB.prepare("SELECT COALESCE(MAX(question_order), 0) AS m FROM questions WHERE set_id = ?").bind(reqTargetSetId).first();
      nextOrder = Number((mRow && mRow.m) || 0) + 1;
    }
    const solId = qIn.solutionDriveId !== undefined ? String(qIn.solutionDriveId || "").trim() : String(cur.solution_drive_id || "");
    const solNote = qIn.solutionNote !== undefined ? String(qIn.solutionNote || "") : String(cur.solution_note || "");
    const solVid = qIn.solutionVideoUrl !== undefined ? String(qIn.solutionVideoUrl || "").trim() : String(cur.solution_video_url || "");
    await env.DB.prepare(
      "UPDATE questions SET set_id=?, question_order=?, year_be=?, curriculum=?, in_2560_scope=?, question_type=?, group_no=?, chapter_no=?, chapter_name=?, question_text=?, question_image_url=?, choice_1=?, choice_2=?, choice_3=?, choice_4=?, choice_5=?, correct_answer=?, solution_drive_id=?, solution_note=?, points=?, choice_1_image=?, choice_2_image=?, choice_3_image=?, choice_4_image=?, choice_5_image=?, solution_video_url=?, answer_labels=? WHERE question_id=?"
    ).bind(
      reqTargetSetId, nextOrder, String(targetSet.year_be || cur.year_be || ""), String(targetSet.category || cur.curriculum || "NEW"),
      chNo >= 1 && chNo <= 20 ? 1 : 0, qType, chMeta.groupNo, chNo, chMeta.name,
      qIn.questionText !== undefined ? String(qIn.questionText) : String(cur.question_text || ""),
      qIn.questionImageUrl !== undefined ? String(qIn.questionImageUrl || "").trim() : String(cur.question_image_url || ""),
      String(choices[0] || ""), String(choices[1] || ""), String(choices[2] || ""), String(choices[3] || ""), String(choices[4] || ""),
      correctAns, solId, solNote, qIn.points !== undefined ? Number(qIn.points || 0) : Number(cur.points || 0),
      String(cImgs[0] || "").trim(), String(cImgs[1] || "").trim(), String(cImgs[2] || "").trim(), String(cImgs[3] || "").trim(), String(cImgs[4] || "").trim(),
      solVid, answerLabelsStr, questionId
    ).run();
  }

  invalidateCatalogCache();
  safeEdgeCacheDelete(ctx, PING_EDGE_CACHE_URL);
  const bundle = await getCachedCatalogBundle(env);
  const srcMeta = bundle.setsById[setId || cur.set_id] || targetSet;
  return {
    ok: true,
    questionId,
    setId: setId || cur.set_id,
    movedToSetId: reqTargetSetId !== String(cur.set_id) ? reqTargetSetId : "",
    examSets: bundle.catalog,
    questions: buildAdminSetQuestionsList(bundle.allQs, srcMeta, bundle.setsById),
  };
}

async function handleAdminReorderQuestions(env, body) {
  await requireAdmin(env, body);
  const setId = String(body.setId || "").trim();
  const orderedIds = Array.isArray(body.orderedQuestionIds)
    ? body.orderedQuestionIds.map((x) => String(x || "").trim()).filter(Boolean)
    : [];
  if (!setId || orderedIds.length === 0) throw new Error("ข้อมูลการจัดเรียงไม่ครบถ้วน");
  const stmts = orderedIds.map((qid, idx) =>
    env.DB.prepare("UPDATE questions SET question_order = ? WHERE question_id = ? AND set_id = ?").bind(idx + 1, qid, setId)
  );
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
  invalidateCatalogCache();
  const bundle = await getCachedCatalogBundle(env);
  const setMeta = bundle.setsById[setId];
  return { ok: true, setId, examSets: bundle.catalog, questions: buildAdminSetQuestionsList(bundle.allQs, setMeta, bundle.setsById) };
}

async function handleAdminDeleteQuestion(env, body, ctx) {
  await requireAdmin(env, body);
  const setId = String(body.setId || "").trim();
  const questionId = String(body.questionId || "").trim();
  if (!questionId) throw new Error("ไม่พบรหัสข้อสอบ");
  await env.DB.prepare("DELETE FROM questions WHERE question_id = ?").bind(questionId).run();
  invalidateCatalogCache();
  safeEdgeCacheDelete(ctx, PING_EDGE_CACHE_URL);
  const bundle = await getCachedCatalogBundle(env);
  const setMeta = bundle.setsById[setId] || { setId, sourceSheet: "Questions_Bank", category: "LESSON" };
  return { ok: true, deletedQuestionId: questionId, setId, examSets: bundle.catalog, questions: buildAdminSetQuestionsList(bundle.allQs, setMeta, bundle.setsById) };
}

async function handleAdminUploadImage(env, body) {
  const { payload } = await requireAdmin(env, body);
  enforceRateLimit(`adm_upload:${payload.email}`, 60, 60_000);
  const purpose = String(body.purpose || "question").trim().toLowerCase() === "solution" ? "solution" : "question";
  let rawB64 = String(body.base64Data || "").trim();
  if (!rawB64) throw new Error("ไม่พบข้อมูลรูปภาพ (base64Data)");
  let detectedMime = "";
  const m = rawB64.match(/^data:([^;]+);base64,(.+)$/s);
  if (m) {
    detectedMime = m[1];
    rawB64 = m[2];
  }
  const mimeType = String(body.mimeType || detectedMime || "image/png").trim().toLowerCase();
  const binStr = atob(rawB64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  if (bytes.length > 10 * 1024 * 1024) throw new Error("ขนาดรูปภาพต้องไม่เกิน 10 MB");

  const ext = mimeType.includes("jpeg") ? "jpg" : mimeType.includes("webp") ? "webp" : mimeType.includes("gif") ? "gif" : "png";
  const prefix = String(body.setId || "img").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20) || "img";
  const fileId = `${prefix}_${purpose}_${formatThaiCompactId()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const r2Key = purpose === "solution" ? `solutions/${fileId}` : `questions/${fileId}`;
  await env.MEDIA.put(r2Key, bytes, { httpMetadata: { contentType: mimeType } });
  R2_NOT_FOUND_CACHE.delete(r2Key);

  const base = String(env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  if (purpose === "solution") {
    return {
      ok: true,
      purpose: "solution",
      fileId,
      imageUrl: "",
      fileName: fileId,
      folderId: "r2-solutions",
      folderName: "Cloudflare R2 (Private Solutions)",
    };
  }
  return {
    ok: true,
    purpose,
    fileId,
    imageUrl: `${base}/r2/q/${encodeURIComponent(fileId)}`,
    fileName: fileId,
    folderId: "r2-questions",
    folderName: "Cloudflare R2 (Questions)",
  };
}

async function handleAdminUpdateSettings(env, body, ctx) {
  const { payload } = await requireAdmin(env, body);
  const nowStr = formatThaiTimestamp();
  const upsert = (k, v, desc) =>
    env.DB.prepare(
      "INSERT INTO system_settings (setting_key,setting_value,description,updated_at,updated_by) VALUES (?,?,?,?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_at=excluded.updated_at, updated_by=excluded.updated_by"
    ).bind(k, v, desc, nowStr, payload.email).run();

  if (body.systemOpen !== undefined) {
    await upsert("EXAM_SYSTEM_OPEN", body.systemOpen ? "TRUE" : "FALSE", "สถานะเปิด-ปิดระบบสอบสำหรับนักเรียนทั่วไป");
  }
  if (body.allowQuestionDownload !== undefined) {
    await upsert("ALLOW_QUESTION_DOWNLOAD", body.allowQuestionDownload ? "TRUE" : "FALSE", "เปิด-ปิดปุ่มดาวน์โหลดโจทย์");
  }
  if (body.closedMessage !== undefined) {
    await upsert("CLOSED_MESSAGE", String(body.closedMessage || "").trim() || "ขณะนี้ระบบสอบปิดปรับปรุงชั่วคราว", "ข้อความแจ้งเตือนเมื่อปิดระบบ");
  }
  if (body.adminEmails !== undefined) {
    const list = Array.isArray(body.adminEmails) ? body.adminEmails : String(body.adminEmails || "").split(",");
    const cleaned = Array.from(new Set(list.map((x) => String(x || "").trim().toLowerCase()).filter(Boolean)));
    await upsert("ADMIN_EMAILS", cleaned.join(", "), "รายชื่ออีเมลผู้ดูแลระบบ");
  }
  if (body.clearAdminPasscode === true) {
    await upsert("ADMIN_PASSCODE", "", "รหัส PIN แอดมินเสริม");
  } else if (body.adminPasscode !== undefined && String(body.adminPasscode).trim() !== "") {
    await upsert("ADMIN_PASSCODE", String(body.adminPasscode).trim(), "รหัส PIN แอดมินเสริม");
  }
  invalidateCatalogCache();
  safeEdgeCacheDelete(ctx, PING_EDGE_CACHE_URL);
  const updated = await getSystemSettings(env);
  return {
    ok: true,
    systemStatus: {
      isOpen: updated.systemOpen,
      allowQuestionDownload: updated.allowQuestionDownload !== false,
      closedMessage: updated.closedMessage,
      adminEmails: updated.adminEmails,
      hasAdminPasscode: updated.hasAdminPasscode,
    },
  };
}

async function handleClearCache(env, body, ctx) {
  if (body && body.sessionToken) {
    await requireAdmin(env, body);
  } else {
    const now = Date.now();
    if (now - lastUnauthClearCacheMs < 60_000) {
      return { ok: true, message: "ล้างแคชคลังข้อสอบเรียบร้อยแล้ว" };
    }
    lastUnauthClearCacheMs = now;
  }
  invalidateCatalogCache();
  R2_NOT_FOUND_CACHE.clear();
  R2_Q_IMAGE_LRU.clear();
  QBANK_PDF_SIZE_CACHE.clear();
  safeEdgeCacheDelete(ctx, PING_EDGE_CACHE_URL);
  return { ok: true, message: "ล้างแคชคลังข้อสอบบน Cloudflare เรียบร้อยแล้ว" };
}

async function handleAdminDeleteAttempts(env, body) {
  await requireAdmin(env, body);
  const ids = (Array.isArray(body.attemptIds) ? body.attemptIds : []).map((x) => String(x || "").trim()).filter(Boolean);
  if (ids.length === 0) throw new Error("กรุณาเลือกรายการสอบที่ต้องการลบ");
  const affectedSet = new Set();
  let deletedAttempts = 0;
  let deletedLogs = 0;
  for (const aid of ids) {
    const r = await env.DB.prepare("SELECT gmail FROM exam_attempts WHERE attempt_id = ?").bind(aid).first();
    if (r && r.gmail) affectedSet.add(String(r.gmail).toLowerCase().trim());
    const lDel = await env.DB.prepare("DELETE FROM answer_logs WHERE attempt_id = ?").bind(aid).run();
    const aDel = await env.DB.prepare("DELETE FROM exam_attempts WHERE attempt_id = ?").bind(aid).run();
    deletedLogs += Number((lDel.meta && lDel.meta.changes) || 0);
    deletedAttempts += Number((aDel.meta && aDel.meta.changes) || 0);
  }
  const bundle = await getCachedCatalogBundle(env);
  for (const em of affectedSet) await updateStudentSummaryStats(env, em, bundle.setsById, bundle.qById);
  return { ok: true, deletedAttemptsCount: deletedAttempts, deletedLogsCount: deletedLogs, affectedEmails: Array.from(affectedSet) };
}

async function handleAdminDeleteStudent(env, body) {
  await requireAdmin(env, body);
  const targetEmail = String(body.targetEmail || "").toLowerCase().trim();
  if (!targetEmail) throw new Error("กรุณาระบุอีเมลนักเรียน");
  const lDel = await env.DB.prepare("DELETE FROM answer_logs WHERE gmail = ?").bind(targetEmail).run();
  const aDel = await env.DB.prepare("DELETE FROM exam_attempts WHERE gmail = ?").bind(targetEmail).run();
  const pDel = await env.DB.prepare("DELETE FROM students_profile WHERE gmail = ?").bind(targetEmail).run();
  return {
    ok: true,
    deletedEmail: targetEmail,
    deletedAttemptsCount: Number((aDel.meta && aDel.meta.changes) || 0),
    deletedLogsCount: Number((lDel.meta && lDel.meta.changes) || 0),
    deletedProfileCount: Number((pDel.meta && pDel.meta.changes) || 0),
  };
}

async function handleSubmitQuestionReport(env, body) {
  const payload = await verifySessionPayload(env, body.sessionToken);
  enforceRateLimit(
    `u_rpt:${payload.email}`,
    5,
    300_000,
    "คุณส่งรายงานแจ้งปัญหาครบโควตาชั่วคราวแล้ว กรุณารอ 5 นาที"
  );
  const profile = await findStudentProfile(env, payload.email);
  const reportId = `RPT-${formatThaiCompactId()}-${Math.floor(1000 + Math.random() * 9000)}`;
  await env.DB.prepare(
    "INSERT INTO question_reports (report_id,reported_at,status,student_email,student_name,set_id,set_title,question_id,question_order,source_view,issue_type,detail,admin_note,resolved_at) VALUES (?,?,'OPEN',?,?,?,?,?,?,?,?,?,'','')"
  ).bind(
    reportId, formatThaiTimestamp(), payload.email,
    profile ? `${profile.firstName} ${profile.lastName}` : payload.email,
    String(body.setId || "").slice(0, 60), String(body.setTitle || "").slice(0, 200), String(body.questionId || "").slice(0, 60),
    String(body.questionOrder || "").slice(0, 20), String(body.sourceView || "EXAM").toUpperCase().slice(0, 30),
    String(body.issueType || "").slice(0, 120), String(body.detail || "").slice(0, 1500)
  ).run();
  return { ok: true, reportId, emailSent: false, message: "ส่งรายงานปัญหาโจทย์เรียบร้อยแล้ว ขอบคุณที่ช่วยแจ้งครับ" };
}

async function handleAdminGetReports(env, body) {
  await requireAdmin(env, body);
  const { results } = await env.DB.prepare("SELECT * FROM question_reports ORDER BY reported_at DESC").all();
  const reports = (results || []).map((r) => ({
    reportId: r.report_id,
    reportedAt: formatIso(r.reported_at),
    status: r.status,
    studentEmail: r.student_email,
    studentName: r.student_name,
    setId: r.set_id,
    setTitle: r.set_title,
    questionId: r.question_id,
    questionOrder: r.question_order,
    sourceView: r.source_view,
    issueType: r.issue_type,
    detail: r.detail,
    adminNote: r.admin_note,
    resolvedAt: formatIso(r.resolved_at),
  }));
  const openCount = reports.filter((r) => r.status !== "RESOLVED").length;
  return { ok: true, reports, openCount, totalCount: reports.length };
}

async function handleAdminUpdateReportStatus(env, body) {
  await requireAdmin(env, body);
  const reportId = String(body.reportId || "").trim();
  if (!reportId) throw new Error("ไม่พบรหัสรายงาน (Report_ID)");
  const newStatus = String(body.status || "RESOLVED").toUpperCase() === "OPEN" ? "OPEN" : "RESOLVED";
  const resolvedAt = newStatus === "RESOLVED" ? formatThaiTimestamp() : "";
  if (body.adminNote !== undefined) {
    await env.DB.prepare("UPDATE question_reports SET status=?, admin_note=?, resolved_at=? WHERE report_id=?").bind(newStatus, String(body.adminNote || "").slice(0, 1000), resolvedAt, reportId).run();
  } else {
    await env.DB.prepare("UPDATE question_reports SET status=?, resolved_at=? WHERE report_id=?").bind(newStatus, resolvedAt, reportId).run();
  }
  return { ok: true, reportId, status: newStatus, message: newStatus === "RESOLVED" ? "ทำเครื่องหมายแก้ไขเรียบร้อยแล้ว" : "เปิดสถานะรอตรวจสอบอีกครั้งแล้ว" };
}

async function handleAdminDeleteReport(env, body) {
  await requireAdmin(env, body);
  const reportId = String(body.reportId || "").trim();
  if (!reportId) throw new Error("ไม่พบรหัสรายงาน (Report_ID)");
  await env.DB.prepare("DELETE FROM question_reports WHERE report_id = ?").bind(reportId).run();
  return { ok: true, reportId, message: "ลบรายการแจ้งปัญหาเรียบร้อยแล้ว" };
}

/* ==========================================================================
   R2 Media Streaming (Edge + RAM Cached, Anti-Hotlink, Zero-HEAD PDF Range)
   ========================================================================== */
function setBoundedNotFoundCache(r2Key) {
  const now = Date.now();
  if (R2_NOT_FOUND_CACHE.size >= 1000) {
    let n = 0;
    for (const k of R2_NOT_FOUND_CACHE.keys()) {
      R2_NOT_FOUND_CACHE.delete(k);
      if (++n >= 250) break;
    }
  }
  R2_NOT_FOUND_CACHE.set(r2Key, now + 10 * 60 * 1000);
}

function isCachedNotFound(r2Key) {
  const exp = R2_NOT_FOUND_CACHE.get(r2Key);
  if (!exp) return false;
  if (exp <= Date.now()) {
    R2_NOT_FOUND_CACHE.delete(r2Key);
    return false;
  }
  return true;
}

async function handleMediaRequest(env, request, url, ctx, clientIp) {
  // Anti-flood burst limit per IP (900 req/min allows 60+ classroom students on 1 school Wi-Fi IP)
  const rl = checkRateLimit(`media_ip:${clientIp}`, 900, 60_000);
  if (!rl.ok) {
    return new Response("Too Many Requests", {
      status: 429,
      headers: { ...CORS_HEADERS, "Retry-After": String(rl.retryAfterSec) },
    });
  }

  // Anti-hotlink: reject third-party websites embedding our R2 media
  const referer = request.headers.get("Referer") || "";
  if (!isAllowedMediaReferer(referer, env)) {
    return new Response("Forbidden: external hotlinking not allowed", { status: 403, headers: CORS_HEADERS });
  }

  const m = url.pathname.match(/^\/r2\/(q|sol|qbank)\/(.+)$/);
  if (!m) return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
  const kind = m[1];
  let key = "";
  try {
    key = decodeURIComponent(m[2]);
  } catch {
    return new Response("Bad Request", { status: 400, headers: CORS_HEADERS });
  }
  // Strict key allowlist before touching R2 (blocks random path/traversal scans at 0 R2 cost)
  if (!/^[A-Za-z0-9._-]{2,120}$/.test(key) || key.includes("..")) {
    return new Response("Forbidden", { status: 403, headers: CORS_HEADERS });
  }

  if (kind === "q") {
    const r2Key = `questions/${key}`;
    if (isCachedNotFound(r2Key)) {
      return new Response("Not Found", {
        status: 404,
        headers: { ...CORS_HEADERS, "Cache-Control": "public, max-age=600" },
      });
    }
    // 1. Check in-isolate RAM LRU first (0 R2 Class B ops, <1 ms)
    const memHit = R2_Q_IMAGE_LRU.get(key);
    if (memHit) {
      R2_Q_IMAGE_LRU.delete(key);
      R2_Q_IMAGE_LRU.set(key, memHit);
      const headers = new Headers(CORS_HEADERS);
      headers.set("Content-Type", memHit.contentType);
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
      return new Response(memHit.bytes, { status: 200, headers });
    }
    // 2. Check Cloudflare Edge Cache (ignores ?cors=1 / ?_retry=... query params)
    const edgeKey = `https://r2-edge.physics-alevel.internal/q/${encodeURIComponent(key)}`;
    const edgeHit = await safeEdgeCacheMatch(edgeKey);
    if (edgeHit) {
      const headers = new Headers(edgeHit.headers);
      for (const [hk, hv] of Object.entries(CORS_HEADERS)) headers.set(hk, hv);
      return new Response(edgeHit.body, { status: edgeHit.status, headers });
    }
    // 3. Fetch from R2 once
    const obj = await env.MEDIA.get(r2Key);
    if (!obj) {
      setBoundedNotFoundCache(r2Key);
      const nfResp = new Response("Not Found", {
        status: 404,
        headers: { ...CORS_HEADERS, "Cache-Control": "public, max-age=600" },
      });
      safeEdgeCachePut(ctx, edgeKey, nfResp.clone());
      return nfResp;
    }
    const contentType = (obj.httpMetadata && obj.httpMetadata.contentType) || "image/png";
    const headers = new Headers(CORS_HEADERS);
    headers.set("Content-Type", contentType);
    headers.set("Cache-Control", "public, max-age=31536000, immutable");

    if (obj.size > 0 && obj.size <= R2_Q_IMAGE_LRU_MAX_BYTES) {
      const buf = new Uint8Array(await obj.arrayBuffer());
      if (R2_Q_IMAGE_LRU.size >= R2_Q_IMAGE_LRU_MAX_ITEMS) {
        const oldestKey = R2_Q_IMAGE_LRU.keys().next().value;
        if (oldestKey !== undefined) R2_Q_IMAGE_LRU.delete(oldestKey);
      }
      R2_Q_IMAGE_LRU.set(key, { bytes: buf, contentType });
      const resp = new Response(buf, { status: 200, headers });
      safeEdgeCachePut(ctx, edgeKey, resp.clone());
      return resp;
    }
    const resp = new Response(obj.body, { status: 200, headers });
    safeEdgeCachePut(ctx, edgeKey, resp.clone());
    return resp;
  }

  // Private media (/r2/sol/* & /r2/qbank/*): verify HMAC signature + expiry FIRST (0 R2 ops if invalid!)
  const exp = url.searchParams.get("exp") || "";
  const sig = url.searchParams.get("sig") || "";
  const valid = await verifyMediaSig(env, kind, key, exp, sig);
  if (!valid) {
    return new Response("Forbidden: invalid or expired media signature", { status: 403, headers: CORS_HEADERS });
  }

  if (kind === "sol") {
    const r2Key = `solutions/${key}`;
    if (isCachedNotFound(r2Key)) {
      return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
    }
    // Internal Edge Cache lookup AFTER HMAC verification passes
    const edgeSolKey = `https://r2-edge.physics-alevel.internal/sol/${encodeURIComponent(key)}`;
    const edgeHit = await safeEdgeCacheMatch(edgeSolKey);
    if (edgeHit) {
      const headers = new Headers(CORS_HEADERS);
      headers.set("Content-Type", edgeHit.headers.get("Content-Type") || "image/png");
      headers.set("Cache-Control", "private, max-age=600");
      return new Response(edgeHit.body, { status: 200, headers });
    }
    const obj = await env.MEDIA.get(r2Key);
    if (!obj) {
      setBoundedNotFoundCache(r2Key);
      return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
    }
    const contentType = (obj.httpMetadata && obj.httpMetadata.contentType) || "image/png";
    const cacheableHeaders = new Headers(CORS_HEADERS);
    cacheableHeaders.set("Content-Type", contentType);
    cacheableHeaders.set("Cache-Control", "public, max-age=86400");
    const edgeResp = new Response(obj.body, { status: 200, headers: cacheableHeaders });
    const clientClone = edgeResp.clone();
    safeEdgeCachePut(ctx, edgeSolKey, edgeResp);

    const clientHeaders = new Headers(CORS_HEADERS);
    clientHeaders.set("Content-Type", contentType);
    clientHeaders.set("Cache-Control", "private, max-age=600");
    return new Response(clientClone.body, { status: 200, headers: clientHeaders });
  }

  // kind === "qbank" — support HTTP Range requests without redundant R2 HEAD calls
  if (!/^[A-Za-z0-9_-]{1,50}$/.test(key)) {
    return new Response("Forbidden", { status: 403, headers: CORS_HEADERS });
  }
  const r2Key = `qbank/${key}.pdf`;
  if (isCachedNotFound(r2Key)) {
    return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
  }

  const rangeHdr = request.headers.get("Range");
  if (rangeHdr) {
    const rm = rangeHdr.match(/^bytes=(\d*)-(\d*)$/);
    if (rm && (rm[1] !== "" || rm[2] !== "")) {
      const cachedTotal = QBANK_PDF_SIZE_CACHE.get(r2Key) || 0;
      let start = rm[1] === "" ? 0 : parseInt(rm[1], 10);
      let reqEnd = rm[2] === "" ? -1 : parseInt(rm[2], 10);
      if (rm[1] === "" && reqEnd > 0 && cachedTotal > 0) {
        // Suffix byte-range: bytes=-N
        start = Math.max(0, cachedTotal - reqEnd);
        reqEnd = cachedTotal - 1;
      }
      if (reqEnd >= 0 && start > reqEnd) {
        return new Response("Range Not Satisfiable", {
          status: 416,
          headers: cachedTotal ? { ...CORS_HEADERS, "Content-Range": `bytes */${cachedTotal}` } : CORS_HEADERS,
        });
      }
      if (cachedTotal > 0 && start >= cachedTotal) {
        return new Response("Range Not Satisfiable", {
          status: 416,
          headers: { ...CORS_HEADERS, "Content-Range": `bytes */${cachedTotal}` },
        });
      }

      let rangeOpt;
      if (rm[1] === "" && reqEnd > 0) {
        rangeOpt = { suffix: reqEnd };
      } else if (reqEnd >= 0) {
        const clampedEnd = cachedTotal > 0 ? Math.min(cachedTotal - 1, reqEnd) : reqEnd;
        rangeOpt = { offset: start, length: clampedEnd - start + 1 };
      } else {
        rangeOpt = { offset: start };
      }

      let obj = null;
      try {
        obj = await env.MEDIA.get(r2Key, { range: rangeOpt });
      } catch {
        const head = await env.MEDIA.head(r2Key);
        if (!head) {
          setBoundedNotFoundCache(r2Key);
          return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
        }
        QBANK_PDF_SIZE_CACHE.set(r2Key, head.size);
        return new Response("Range Not Satisfiable", {
          status: 416,
          headers: { ...CORS_HEADERS, "Content-Range": `bytes */${head.size}` },
        });
      }
      if (!obj) {
        setBoundedNotFoundCache(r2Key);
        return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
      }
      const total = obj.size;
      QBANK_PDF_SIZE_CACHE.set(r2Key, total);
      if (start >= total) {
        return new Response("Range Not Satisfiable", {
          status: 416,
          headers: { ...CORS_HEADERS, "Content-Range": `bytes */${total}` },
        });
      }
      const actualOffset = obj.range && typeof obj.range.offset === "number" ? obj.range.offset : start;
      const actualLen =
        obj.range && typeof obj.range.length === "number"
          ? obj.range.length
          : reqEnd >= 0
          ? Math.min(total - 1, reqEnd) - actualOffset + 1
          : total - actualOffset;
      if (actualLen <= 0) {
        return new Response("Range Not Satisfiable", {
          status: 416,
          headers: { ...CORS_HEADERS, "Content-Range": `bytes */${total}` },
        });
      }
      const actualEnd = actualOffset + actualLen - 1;
      const headers = new Headers(CORS_HEADERS);
      headers.set("Content-Type", "application/pdf");
      headers.set("Accept-Ranges", "bytes");
      headers.set("Content-Range", `bytes ${actualOffset}-${actualEnd}/${total}`);
      headers.set("Content-Length", String(actualLen));
      headers.set("Cache-Control", "private, max-age=1800");
      return new Response(obj.body, { status: 206, headers });
    }
  }

  const obj = await env.MEDIA.get(r2Key);
  if (!obj) {
    setBoundedNotFoundCache(r2Key);
    return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
  }
  QBANK_PDF_SIZE_CACHE.set(r2Key, obj.size);
  const headers = new Headers(CORS_HEADERS);
  headers.set("Content-Type", "application/pdf");
  headers.set("Accept-Ranges", "bytes");
  headers.set("Content-Length", String(obj.size));
  headers.set("Cache-Control", "private, max-age=1800");
  return new Response(obj.body, { status: 200, headers });
}

/* ==========================================================================
   Main Worker Entrypoint
   ========================================================================== */
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const clientIp = getClientIp(request);

    try {
      if (request.method === "GET" && url.pathname.startsWith("/r2/")) {
        return await handleMediaRequest(env, request, url, ctx, clientIp);
      }

      if (request.method === "GET") {
        enforceRateLimit(`get_ip:${clientIp}`, 120, 60_000);
        const action = url.searchParams.get("action") || "ping";
        if (action === "ping") {
          const cachedPing = await safeEdgeCacheMatch(PING_EDGE_CACHE_URL);
          if (cachedPing) {
            const headers = new Headers(cachedPing.headers);
            for (const [hk, hv] of Object.entries(CORS_HEADERS)) headers.set(hk, hv);
            return new Response(cachedPing.body, { status: 200, headers });
          }
          const pingObj = await handlePing(env);
          const resp = jsonResponse(pingObj, 200, { "Cache-Control": "public, max-age=30" });
          safeEdgeCachePut(ctx, PING_EDGE_CACHE_URL, resp.clone());
          return resp;
        }
        return jsonResponse({ ok: false, error: "Unsupported GET action" }, 400);
      }

      if (request.method !== "POST") {
        return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
      }

      // Origin guard: block unauthorized third-party websites from calling POST APIs
      const origin = request.headers.get("Origin") || "";
      if (!isAllowedWebOrigin(origin, env)) {
        return jsonResponse({ ok: false, error: "Forbidden origin" }, 403);
      }

      // Outer per-IP POST ceiling (600 req/min supports 60+ students on 1 school Wi-Fi IP while stopping flood bots)
      enforceRateLimit(`post_ip:${clientIp}`, 600, 60_000);

      // Early Content-Length guard before reading body into RAM
      const contentLen = Number(request.headers.get("Content-Length") || 0);
      if (contentLen > 15 * 1024 * 1024) {
        return jsonResponse({ ok: false, error: "ขนาดข้อมูลคำขอใหญ่เกินกำหนด (สูงสุด 15 MB)" }, 413);
      }

      const raw = await request.text();
      if (raw.length > 15 * 1024 * 1024) {
        return jsonResponse({ ok: false, error: "ขนาดข้อมูลคำขอใหญ่เกินกำหนด" }, 413);
      }
      if (raw.length > 262144 && !raw.includes('"adminUploadImage"')) {
        return jsonResponse({ ok: false, error: "ขนาดข้อมูลคำขอเกินขีดจำกัดความปลอดภัย (256 KB)" }, 413);
      }

      let body = {};
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          return jsonResponse({ ok: false, error: "รูปแบบข้อมูล JSON ไม่ถูกต้อง" }, 400);
        }
      }
      const action = String(body.action || "");

      switch (action) {
        case "ping": return jsonResponse(await handlePing(env));
        case "clearCache": return jsonResponse(await handleClearCache(env, body, ctx));
        case "authGoogle": return jsonResponse(await handleAuthGoogle(env, body, clientIp));
        case "getPortalData": return jsonResponse(await handleGetPortalData(env, body));
        case "saveProfile": return jsonResponse(await handleSaveProfile(env, body));
        case "startExam": return jsonResponse(await handleStartExam(env, body));
        case "saveExamDraft": return jsonResponse(await handleSaveExamDraft(env, body));
        case "prefetchReviewQuestion": return jsonResponse(await handlePrefetchReviewQuestion(env, body));
        case "checkReviewQuestion": return jsonResponse(await handleCheckReviewQuestion(env, body));
        case "abandonActiveAttempt": return jsonResponse(await handleAbandonActiveAttempt(env, body));
        case "submitExam": return jsonResponse(await handleSubmitExam(env, body));
        case "getAttemptReview": return jsonResponse(await handleGetAttemptReview(env, body));
        case "getSolutionImages": return jsonResponse(await handleGetSolutionImages(env, body));
        case "getQBankPdf": return jsonResponse(await handleGetQBankPdf(env, body));
        case "getQuestionMediaImages": return jsonResponse(await handleGetQuestionMediaImages(env, body));
        case "adminVerifyPin": return jsonResponse(await handleAdminVerifyPin(env, body, clientIp));
        case "adminGetDashboard": return jsonResponse(await handleAdminGetDashboard(env, body));
        case "adminUpdateSettings": return jsonResponse(await handleAdminUpdateSettings(env, body, ctx));
        case "adminSaveExamSet": return jsonResponse(await handleAdminSaveExamSet(env, body, ctx));
        case "adminAddQuestion": return jsonResponse(await handleAdminAddQuestion(env, body, ctx));
        case "adminGetSetQuestions": return jsonResponse(await handleAdminGetSetQuestions(env, body));
        case "adminUpdateQuestion": return jsonResponse(await handleAdminUpdateQuestion(env, body, ctx));
        case "adminReorderQuestions": return jsonResponse(await handleAdminReorderQuestions(env, body));
        case "adminDeleteQuestion": return jsonResponse(await handleAdminDeleteQuestion(env, body, ctx));
        case "adminGetSolutionImage": return jsonResponse(await handleAdminGetSolutionImage(env, body));
        case "adminUploadImage": return jsonResponse(await handleAdminUploadImage(env, body));
        case "adminDeleteAttempts": return jsonResponse(await handleAdminDeleteAttempts(env, body));
        case "adminDeleteStudent": return jsonResponse(await handleAdminDeleteStudent(env, body));
        case "submitQuestionReport": return jsonResponse(await handleSubmitQuestionReport(env, body));
        case "adminGetReports": return jsonResponse(await handleAdminGetReports(env, body));
        case "adminUpdateReportStatus": return jsonResponse(await handleAdminUpdateReportStatus(env, body));
        case "adminDeleteReport": return jsonResponse(await handleAdminDeleteReport(env, body));
        default: return jsonResponse({ ok: false, error: "ไม่พบคำสั่ง API: " + action }, 400);
      }
    } catch (err) {
      const st = err && err.status === 429 ? 429 : 200;
      const extra = st === 429 && err.retryAfterSec ? { "Retry-After": String(err.retryAfterSec) } : {};
      return jsonResponse({ ok: false, error: err && err.message ? err.message : String(err) }, st, extra);
    }
  },
};
