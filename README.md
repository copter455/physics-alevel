# คลังโจทย์ฟิสิกส์ By KC (Physics A-Level Web App)

เว็บแอปสำหรับฝึกทำข้อสอบฟิสิกส์ ม.ปลาย รองรับ Safari (iPad / iPhone / Mac), Chrome และเบราว์เซอร์ในแอป LINE

- **หน้าเว็บ (Frontend):** https://copter455.github.io/physics-alevel/ (โฮสต์บน GitHub Pages)
- **ระบบหลังบ้าน (Backend API):** Cloudflare Workers + D1 (SQLite) + R2 (Private Object Storage)
- **ระบบสำรองฉุกเฉิน:** รองรับสลับกลับไปใช้ Google Apps Script เดิมได้ผ่าน `?backend=gas`

## ความปลอดภัยของข้อมูล
- **Repository นี้ไม่มีคำตอบที่ถูกและไม่มีไฟล์เฉลยเก็บไว้** (เฉลยทั้งหมดอยู่ใน D1 และ R2 แบบส่วนตัวเท่านั้น)
- การเปิดดูภาพเฉลยและไฟล์ PDF ในคลังโจทย์ต้องผ่าน **HMAC-SHA256 Signed URL** จาก Cloudflare Worker เสมอ
- `SESSION_SECRET` และโทเค็นต่าง ๆ ถูกเก็บเป็นความลับบน Cloudflare Worker Secrets / ตัวแปรสภาพแวดล้อมเท่านั้น

## โครงสร้างไฟล์หลัก
| ไฟล์ / โฟลเดอร์ | หน้าที่ |
| --- | --- |
| `index.html`, `styles.css` | หน้าเว็บหลักและระบบธีมมืด/สว่าง |
| `config.js` | การตั้งค่า API, Google OAuth, LINE OA และรายชื่อบทเรียน |
| `app.js` | ระบบล็อกอิน, หน้าหลักนักเรียน, ห้องสอบ และหน้าตรวจผล |
| `admin-panel.html`, `admin.js` | แดชบอร์ดผู้สอน (Lazy-load เฉพาะบัญชี Admin) |
| `qbank.js`, `data/qbank/` | คลังข้อสอบ 20 บท สสวท. + 2 บทเสริม (ดึงไฟล์ PDF จาก R2 ผ่าน signed URL) |
| `qdownload.js` | ระบบดาวน์โหลดโจทย์เป็น PDF / PNG / ZIP (เฉพาะตัวโจทย์ ไม่มีเฉลย) |
| `lineask.js` | ระบบปุ่มถามผู้สอนผ่าน LINE OA พร้อมลิงก์เปิดโจทย์+เฉลยสำหรับครู |
| `cloudflare-worker/` | โค้ดหลังบ้าน (`src/worker.js`, `schema.sql`, `wrangler.toml`, `deploy.py`) |

## การ Deploy
- **อัปเดตหน้าเว็บ:** Push ขึ้น branch `main` (GitHub Pages จะ build อัตโนมัติ)
- **อัปเดตหลังบ้าน Cloudflare Worker:**
  ```bash
  python3 cloudflare-worker/deploy.py
  ```
  *(ต้องตั้งค่า `CLOUDFLARE_API_TOKEN` ใน environment ก่อนรัน)*
