/**
 * การตั้งค่าหน้าเว็บฝึกทำข้อสอบฟิสิกส์ (ทบทวนบทเรียน • ทดลองทำข้อสอบแข่งขัน A-Level & วิชาสามัญ • คลังข้อสอบ สสวท.)
 * หมายเหตุความปลอดภัย: ไฟล์นี้และทั้ง Repository ไม่มีคำตอบที่ถูกและไม่มีรูปเฉลยเก็บไว้อย่างเด็ดขาด
 */
window.APP_CONFIG = {
  ASSET_VERSION: "3.142.0",

  // API หลังบ้านหลัก: Cloudflare Workers + D1 + R2 (เร็วกว่า Apps Script ~10–20x, ไม่ติดลิมิต Google Drive)
  GAS_WEB_APP_URL: "https://physics-alevel-api.chawanon4555.workers.dev",

  // สำรองลิงก์ Google Apps Script เดิมสำหรับสลับกลับฉุกเฉินหรือเปิดทดสอบผ่าน ?backend=gas
  LEGACY_GAS_WEB_APP_URL: "https://script.google.com/macros/s/AKfycbxBIEygf9m77n9_29tUoxuPFSy5MYv_uu2bIdLYbVRNGGu5z36Ck4DgizZ9EB4DzF2T/exec",

  // วาง Google OAuth 2.0 Client ID (Web application) สำหรับปุ่ม Sign in with Google
  GOOGLE_CLIENT_ID: "607778394685-gjc03hjpoe67oulnld26oq89a8h6d3ao.apps.googleusercontent.com",

  // LINE Official Account สำหรับปุ่ม "ถามผู้สอน" พร้อมลิงก์เปิดโจทย์+เฉลยสำหรับครู
  LINE_OA_CONFIG: {
    BASIC_ID: "@671lilio",
    DISPLAY_NAME: "Physics by K.C",
    APP_BASE_URL: "https://copter455.github.io/physics-alevel/",
  },

  EXAM_DURATION_SECONDS: 90 * 60, // 90 นาที (ค่าเริ่มต้นสำหรับชุด A-Level / วิชาสามัญ)

  PORTAL_PILLARS: {
    REVIEW: {
      id: "REVIEW",
      orderLabel: "01",
      kicker: "หมวดที่ 1 / 3 • ทบทวนบทเรียน",
      title: "ทบทวนบทเรียน",
      subtitle: "เลือกบทเรียนที่ต้องการทบทวน แยกตามเรื่องครบ 20 บทเรียนตามหลักสูตร สสวท.",
      categories: ["MIDTERM", "FINAL", "LESSON"],
      defaultSub: "ALL"
    },
    COMPETITION: {
      id: "COMPETITION",
      orderLabel: "02",
      kicker: "หมวดที่ 2 / 3 • ทดลองทำข้อสอบแข่งขัน",
      title: "ทดลองทำข้อสอบแข่งขัน",
      subtitle: "เลือกทำแบบแบ่งเป็นเรื่อง ๆ ตามหลักสูตร (เรียงตามปี ใหม่↔เก่า) หรือแบ่งเป็นปี ๆ A-Level / วิชาสามัญ พร้อมดูเฉลยรายข้อ",
      categories: ["ALEVEL", "SAMAN", "COMPETITION", "COMP_TOPIC"],
      defaultSub: "ALEVEL"
    },
    QBANK: {
      id: "QBANK",
      orderLabel: "03",
      kicker: "หมวดที่ 3 / 3 • คลังข้อสอบ • เรียงจากง่ายไปยาก",
      title: "คลังข้อสอบ",
      subtitle: "รวมโจทย์ฟิสิกส์แยกตามบทเรียน สสวท. ครบ 20 บท + 2 บทเสริม เรียงจากง่ายไปยาก เปิดอ่านโจทย์และกดดูเฉลยละเอียดได้ทันที",
      categories: ["QBANK"],
      defaultSub: "QBANK"
    }
  },

  EXAM_CATEGORIES: {
    MIDTERM: {
      id: "MIDTERM",
      pillar: "REVIEW",
      label: "ทบทวนก่อนสอบกลางภาค",
      shortLabel: "กลางภาค",
      badgeClass: "cat-midterm"
    },
    FINAL: {
      id: "FINAL",
      pillar: "REVIEW",
      label: "ทบทวนก่อนสอบปลายภาค",
      shortLabel: "ปลายภาค",
      badgeClass: "cat-final"
    },
    LESSON: {
      id: "LESSON",
      pillar: "REVIEW",
      label: "ทบทวนบทเรียน (แบ่งตามเรื่อง)",
      shortLabel: "ทบทวนบทเรียน",
      badgeClass: "cat-lesson"
    },
    ALEVEL: {
      id: "ALEVEL",
      pillar: "COMPETITION",
      label: "ข้อสอบ A-Level (2564–2569)",
      shortLabel: "A-Level",
      badgeClass: "cat-alevel"
    },
    SAMAN: {
      id: "SAMAN",
      pillar: "COMPETITION",
      label: "ข้อสอบวิชาสามัญ (2556–2563)",
      shortLabel: "วิชาสามัญ",
      badgeClass: "cat-saman"
    },
    COMPETITION: {
      id: "COMPETITION",
      pillar: "COMPETITION",
      label: "ข้อสอบแข่งขันอื่น ๆ",
      shortLabel: "ข้อสอบแข่งขัน",
      badgeClass: "cat-competition"
    },
    COMP_TOPIC: {
      id: "COMP_TOPIC",
      pillar: "COMPETITION",
      label: "ข้อสอบแข่งขัน (แยกตามเรื่อง)",
      shortLabel: "แข่งขันรายบท",
      badgeClass: "cat-comp-topic"
    }
  },

  GROUPS: [
    { groupNo: 1, name: "กลศาสตร์" },
    { groupNo: 2, name: "คลื่นกลและแสง" },
    { groupNo: 3, name: "ไฟฟ้า แม่เหล็ก และคลื่นแม่เหล็กไฟฟ้า" },
    { groupNo: 4, name: "ความร้อน แก๊ส และสมบัติของสาร" },
    { groupNo: 5, name: "ฟิสิกส์แผนใหม่" }
  ],

  CHAPTERS: [
    { no: 1, groupNo: 1, name: "ธรรมชาติและพัฒนาการทางฟิสิกส์" },
    { no: 2, groupNo: 1, name: "การเคลื่อนที่แนวตรง" },
    { no: 3, groupNo: 1, name: "แรงและกฎการเคลื่อนที่" },
    { no: 4, groupNo: 1, name: "สมดุลกล" },
    { no: 5, groupNo: 1, name: "งานและพลังงาน" },
    { no: 6, groupNo: 1, name: "โมเมนตัมและการชน" },
    { no: 7, groupNo: 1, name: "การเคลื่อนที่แนวโค้ง (โพรเจกไทล์ & วงกลม)" },
    { no: 8, groupNo: 1, name: "การเคลื่อนที่แบบฮาร์มอนิกอย่างง่าย (SHM)" },
    { no: 9, groupNo: 2, name: "คลื่นกล" },
    { no: 10, groupNo: 2, name: "แสงเชิงคลื่น" },
    { no: 11, groupNo: 2, name: "แสงเชิงรังสี" },
    { no: 12, groupNo: 2, name: "เสียง" },
    { no: 13, groupNo: 3, name: "ไฟฟ้าสถิต" },
    { no: 14, groupNo: 3, name: "ไฟฟ้ากระแสตรง" },
    { no: 15, groupNo: 3, name: "แม่เหล็กและไฟฟ้า" },
    { no: 16, groupNo: 3, name: "คลื่นแม่เหล็กไฟฟ้า" },
    { no: 17, groupNo: 4, name: "ความร้อนและแก๊ส" },
    { no: 18, groupNo: 4, name: "ของแข็งและของไหล" },
    { no: 19, groupNo: 5, name: "ฟิสิกส์อะตอม" },
    { no: 20, groupNo: 5, name: "ฟิสิกส์นิวเคลียร์และฟิสิกส์อนุภาค" }
  ],

  QBANK_EXTRA_CHAPTERS: [
    { no: 21, groupNo: 1, name: "การเคลื่อนที่แบบหมุน", isExtra: true, badgeLabel: "บทเสริม 1" },
    { no: 22, groupNo: 3, name: "ไฟฟ้ากระแสสลับ", isExtra: true, badgeLabel: "บทเสริม 2" }
  ],

  PHYSICS_CONSTANTS: [
    { name: "ขนาดความเร่งโน้มถ่วงที่ผิวโลก", latex: "g = 9.8\\text{ m/s}^2" },
    { name: "อัตราเร็วแสงในสุญญากาศ", latex: "c = 3.0 \\times 10^8\\text{ m/s}" },
    { name: "ประจุไฟฟ้าของอิเล็กตรอน (ขนาด)", latex: "e = 1.6 \\times 10^{-19}\\text{ C}" },
    { name: "มวลของอิเล็กตรอน", latex: "m_e = 9.1 \\times 10^{-31}\\text{ kg}" },
    { name: "มวลของโปรตอน / นิวตรอน", latex: "m_p \\approx m_n = 1.67 \\times 10^{-27}\\text{ kg}" },
    { name: "ค่าคงตัวของพลังค์", latex: "h = 6.63 \\times 10^{-34}\\text{ J}\\cdot\\text{s}" },
    { name: "ค่าคงตัวของโบลต์ซมันน์", latex: "k_B = 1.38 \\times 10^{-23}\\text{ J/K}" },
    { name: "เลขอาโวกาโดร", latex: "N_A = 6.02 \\times 10^{23}\\text{ mol}^{-1}" },
    { name: "ค่าคงตัวแก๊สอุดมคติ", latex: "R = 8.31\\text{ J/(mol}\\cdot\\text{K)}" },
    { name: "ค่าคงตัวความโน้มถ่วงสากล", latex: "G = 6.67 \\times 10^{-11}\\text{ N}\\cdot\\text{m}^2/\\text{kg}^2" },
    { name: "ค่าคงตัวของคูลอมบ์", latex: "k = \\dfrac{1}{4\\pi\\varepsilon_0} = 9.0 \\times 10^9\\text{ N}\\cdot\\text{m}^2/\\text{C}^2" },
    { name: "สภาพยอมของสุญญากาศ", latex: "\\varepsilon_0 = 8.85 \\times 10^{-12}\\text{ C}^2/(\\text{N}\\cdot\\text{m}^2)" },
    { name: "สภาพซึมได้ของสุญญากาศ", latex: "\\mu_0 = 4\\pi \\times 10^{-7}\\text{ T}\\cdot\\text{m/A}" },
    { name: "หน่วยมวลอะตอม", latex: "1\\text{ u} = 1.66 \\times 10^{-27}\\text{ kg} = 931.5\\text{ MeV}/c^2" },
    { name: "อิเล็กตรอนโวลต์", latex: "1\\text{ eV} = 1.6 \\times 10^{-19}\\text{ J}" },
    { name: "อัตราส่วนตรีโกณมิติที่ใช้บ่อย", latex: "\\sin 37^\\circ \\approx \\dfrac{3}{5},\\; \\cos 37^\\circ \\approx \\dfrac{4}{5},\\; \\tan 37^\\circ \\approx \\dfrac{3}{4}" }
  ],

  // โจทย์ตัวอย่างครบ 30 ช่อง (ปรนัย 1–25 และอัตนัย 26–30) สำหรับทดสอบหน้าจอและแถบเช็กข้อข้ามบน Safari ก่อนเชื่อม Google Apps Script (ไม่มีเฉลยเก็บไว้บน GitHub)
  UI_DEMO_QUESTIONS: (function () {
    const items = [
      {
        seqNo: 1,
        questionId: "DEMO_01",
        yearBE: 2567,
        questionType: "MC",
        groupNo: 1,
        chapterNo: 2,
        chapterName: "การเคลื่อนที่แนวตรง",
        in2560Scope: true,
        points: 3,
        questionText: "[ตัวอย่างทดสอบหน้าจอ UI ข้อที่ 1] อนุภาคหนึ่งเคลื่อนที่แนวตรงด้วยความเร็วต้น $u = 4.0\\text{ m/s}$ และมีความเร่งคงตัว $a = 2.0\\text{ m/s}^2$ เป็นเวลา $t = 5.0\\text{ s}$ การกระจัดในช่วงเวลานี้มีค่าเท่าใด (ลองกดเลือกคำตอบ หรือกดปุ่ม “ข้อถัดไป” เพื่อทดสอบสถานะข้อที่ข้ามในแถบด้านข้าง)",
        questionImageUrl: "",
        choices: ["$20\\text{ m}$", "$35\\text{ m}$", "$45\\text{ m}$", "$50\\text{ m}$", "$65\\text{ m}$"]
      },
      {
        seqNo: 2,
        questionId: "DEMO_02",
        yearBE: 2567,
        questionType: "MC",
        groupNo: 1,
        chapterNo: 3,
        chapterName: "แรงและกฎการเคลื่อนที่",
        in2560Scope: true,
        points: 3,
        questionText: "[ตัวอย่างทดสอบหน้าจอ UI ข้อที่ 2] ทดสอบการแสดงผลรูปประกอบโจทย์และสมการเศษส่วน $\\sum \\vec{F} = m\\vec{a}$ เมื่อออกแรงดึงกล่องมวล $m = 0.5\\text{ kg}$ ดังรูป (แตะที่รูปเพื่อซูมขยายเต็มจอได้)",
        questionImageUrl: "assets/questions/2567/AL67_02.png",
        choices: [
          "$\\dfrac{F}{m}$",
          "$\\dfrac{2F - \\mu_k(mg + F)}{m}$",
          "$\\dfrac{2F - \\mu_k mg}{m}$",
          "$\\sqrt{2gL}$",
          "$90^\\circ - \\sin^{-1}\\!\\left(\\sqrt{\\dfrac{2}{3}}\\right)$"
        ]
      }
    ];
    for (let i = 3; i <= 25; i++) {
      items.push({
        seqNo: i,
        questionId: "DEMO_" + String(i).padStart(2, "0"),
        yearBE: 2567,
        questionType: "MC",
        groupNo: ((i - 1) % 5) + 1,
        chapterNo: ((i - 1) % 20) + 1,
        chapterName: "ตัวอย่างบทเรียนฟิสิกส์",
        in2560Scope: true,
        points: 3,
        questionText: "[ตัวอย่างทดสอบแถบสถานะด้านข้าง — ปรนัยข้อที่ " + i + "] ทดสอบการทำข้อสอบหรือกดข้ามข้อ เพื่อดูแถบสถานะด้านข้างแสดงแยกสีระหว่าง “ตอบแล้ว”, “ข้ามมา (ยังไม่ได้ตอบ)” และ “ยังไม่ถึง” สำหรับสมการ $E_k = \\dfrac{1}{2}mv^2$",
        questionImageUrl: "",
        choices: ["ตัวเลือกที่ $1$", "ตัวเลือกที่ $2$", "ตัวเลือกที่ $3$", "ตัวเลือกที่ $4$", "ตัวเลือกที่ $5$"]
      });
    }
    for (let i = 26; i <= 30; i++) {
      items.push({
        seqNo: i,
        questionId: "DEMO_" + String(i).padStart(2, "0"),
        yearBE: 2567,
        questionType: "NUM",
        groupNo: ((i - 1) % 5) + 1,
        chapterNo: ((i - 1) % 20) + 1,
        chapterName: "ตัวอย่างบทเรียนอัตนัย",
        in2560Scope: true,
        points: 5,
        questionText: "[ตัวอย่างทดสอบช่องกรอกอัตนัย ข้อที่ " + i + "] ทดสอบการกรอกคำตอบตัวเลขรูปแบบ A-Level `_ _ _ _ . _ _` สามารถพิมพ์ตัวเลขปกติ (เช่น `25.5` หรือ `120`) หรือพิมพ์ทีละหลักลงในช่องด้านล่าง ระบบจะจัดรูปแบบเป็น `0025.50` และอัปเดตสถานะในแถบด้านข้างทันที",
        questionImageUrl: "",
        choices: []
      });
    }
    return items;
  })()
};
