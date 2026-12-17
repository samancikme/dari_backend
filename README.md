# 💊 VITO CUBE — IoT Medical Dispenser Backend API

Aqlli tibbiy dori tarqatgich qurilmasi (**ESP32 IoT Pill Dispenser**) va shifoxona xodimlari (hamshiralar/shifokorlar) uchun Node.js / Express asosidagi RESTful Backend API serveri.

---

## 🌟 Asosiy Imkoniyatlar (Features)

* **14 ta dori bo'lmasi (Slots Management)**: Har bir bemor/qurilma uchun 14 tagacha dori sloti, dori nomi, vaqti, dozasi va holati (`empty`, `scheduled`, `dispensed`).
* **Ikki tomonlama nomlash muvofiqligi (Dual Compatibility)**: ESP32 (C/C++) va Frontend (JS) uchun bir vaqtning o'zida `snake_case` (`med_name`, `slot_number`) va `camelCase` (`medName`, `slotId`) qo'llab-quvvatlanadi.
* **In-Memory rejim (faqat development)**: Development rejimida MongoDB bo'lmasa backend xotira (RAM) rejimida ishlayveradi. **Production'da (`NODE_ENV=production`) bunday emas**: MongoDB'ga ulanib bo'lmasa server xatoni chiqarib `exit(1)` qiladi, shunda ma'lumot jimgina yo'qolmaydi.
* **IoT Telemetriya & Rate Limiting**: ESP32 qurilmalaridan harorat va holat telemetriyalarini qabul qilish hamda DDoS/spamdan himoyalovchi rate-limiter.
* **Autentifikatsiya (JWT & Bcrypt)**: Hamshiralar uchun xavfsiz tizimga kirish (Login/Register) va sessiyani boshqarish.
* **Bemorlar va Dori tarqatish loglari**: Har bir tarqatilgan dori vaqti va mas'ul hamshira qayd etiladigan audit jurnali.

---

## 🛠 Texnologiyalar (Tech Stack)

* **Runtime & Framework**: Node.js, Express.js
* **Ma'lumotlar bazasi**: MongoDB, Mongoose ODM
* **Xavfsizlik**: JSON Web Token (JWT), BcryptJS, CORS, Express-Rate-Limit
* **Testlar**: Jest, Supertest, MongoDB-Memory-Server

---

## 📡 API Endpointlari (API Reference)

### 1. Tizim va Monitoring
| Metod | URL | Tavsif |
| :--- | :--- | :--- |
| `GET` | `/` | API xush kelibsiz sahifasi va barcha endpointlar ro'yxati |
| `GET` | `/health` | Server va ma'lumotlar bazasi holati (Healthcheck) |

### 2. Autentifikatsiya (`/api/auth`)
| Metod | URL | Body / Headers | Tavsif |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | `{ "username": "nurse.elena", "password": "password123" }` | Tizimga kirish (JWT token qaytaradi) |
| `POST` | `/api/auth/register` | `{ "username": "...", "password": "...", "fullName": "..." }` | Yangi hamshirani ro'yxatdan o'tkazish |
| `GET` | `/api/auth/me` | `Authorization: Bearer <TOKEN>` | Joriy sessiya ma'lumotlari |
| `POST` | `/api/auth/logout` | — | Tizimdan chiqish |

> 🔒 **Himoya:** `PUT /api/slots/...`, `PUT /api/patients/...` va `POST /api/logs` uchun `Authorization: Bearer <TOKEN>` kerak. `GET /api/slots/:deviceId` va `GET /api/patients/:deviceId` ochiq (ESP32 token yubormaydi). Demo token (`demo-nurse-token-vito-2026`) faqat development/test rejimida ishlaydi; productionda rad etiladi.

### 3. Dori Slotlari (`/api/slots`)
| Metod | URL | Body namuna | Tavsif |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/slots/:deviceId` | — | Qurilmaning 14 ta slot holatini olish (yangi qurilmada hammasi bo'sh) |
| `PUT` 🔒 | `/api/slots/:deviceId/:slotId` | `{ "medName": "Aspirin", "time": "08:00", "status": "scheduled" }` | Slot ma'lumotlarini yangilash (`time` — `HH:MM`) |

`GET /api/slots/:deviceId` javobi: `slots` massivi, har elementda `slot_number` (son), `med_name` (matn), `time` (`"HH:MM"`; bo'sh slotda `""`). Frontend uchun `data`, `slotId`, `medName` ham qaytadi. Demo dorilar yo'q: slot bo'sh bo'lsa (`status: "empty"`) qurilma uni e'tiborsiz qoldiradi. Slotlar 14 tadan kam bo'lsa, faqat yetishmayotgan raqamlar bo'sh holda qo'shiladi, mavjudlari o'chirilmaydi.

### 4. Tarqatish Loglari (`/api/logs`)
| Metod | URL | Body namuna | Tavsif |
| :--- | :--- | :--- | :--- |
| `POST` 🔒 | `/api/logs` | `{ "deviceId": "ESP32-CUBE-01", "slotId": 1, "medName": "Aspirin" }` | Dori ichilganligi to'g'risida log yozish |
| `GET` | `/api/logs/:deviceId` | — | Dori tarqatish tarixini olish (oxirgi 50 ta) |

### 5. Bemorlar (`/api/patients`)
| Metod | URL | Tavsif |
| :--- | :--- | :--- |
| `GET` | `/api/patients` | Barcha ro'yxatdagi bemorlar |
| `GET` | `/api/patients/:deviceId` | Berilgan qurilmaga biriktirilgan bemor ma'lumotlari (`patient.phone` bilan) |
| `PUT` 🔒 | `/api/patients/:deviceId` | Bemor ma'lumotlarini yangilash (`patientName`, `age`, `room`, `condition`, `phone`, `notes`) |

**Telefon raqami (`phone`)**: bo'sh joy, `-`, `(` va `)` olib tashlanadi, so'ng `^\+[1-9]\d{7,14}$` ga tekshiriladi. Mos kelmasa yoki bo'sh bo'lsa `400`:
`{ "success": false, "error": "Validation Error", "message": "phone +998901234567 ko'rinishida bo'lsin" }`.
Saqlangan raqam keyingi o'zgartirishgacha o'sha holicha qoladi.

Telefon raqamni almashtirish (avval token oling):
```bash
# 1) Token olish
TOKEN=$(curl -s -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"<hamshira_login>","password":"<parol>"}' | node -pe "JSON.parse(require('fs').readFileSync(0)).token")

# 2) Telefon raqamni almashtirish (bo'shliq, tire va qavslar avtomatik tozalanadi)
curl -X PUT http://localhost:5000/api/patients/ESP32-CUBE-01 \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"phone":"+998 (90) 123-45-67"}'

# 3) Tekshirish (ochiq endpoint)
curl http://localhost:5000/api/patients/ESP32-CUBE-01
```

### 6. IoT Telemetriya (`/api/data`)
| Metod | URL | Body namuna | Tavsif |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/data` | `{ "device": "ESP32-CUBE-01", "status": "online", "temp": 24.5 }` | Telemetriya ma'lumotini saqlash |
| `GET` | `/api/data` | `?limit=50&device=ESP32-CUBE-01` | Oxirgi telemetriya ma'lumotlari |
| `GET` | `/api/data/stats` | — | 24 soatlik harorat statistikasi va online holati |

---

## 🚀 Mahalliy muhitda ishga tushirish (Local Setup)

1. **Repozitoriyani klonlash va bog'liqliklarni o'rnatish:**
   ```bash
   git clone https://github.com/samancikme/dari_backend.git
   cd dari_backend/backend
   npm install
   ```

2. **Muhit o'zgaruvchilarini sozlash:**
   `.env.example` faylidan nusxa olib `.env` yarating:
   ```bash
   cp .env.example .env
   ```
   Kerakli qiymatlarni kiritishingiz mumkin:
   ```env
   PORT=5000
   NODE_ENV=development
   MONGODB_URI=mongodb+srv://<username>:<password>@cluster.mongodb.net/vito_cube?retryWrites=true&w=majority
   RATE_LIMIT_WINDOW_MS=900000
   RATE_LIMIT_MAX=100
   JWT_SECRET=<uzun tasodifiy qiymat>
   ```

   > ⚠️ **Majburiy o'zgaruvchilar (production):** `JWT_SECRET` va `MONGODB_URI`.
   > * `NODE_ENV=production` bo'lsa `JWT_SECRET` o'rnatilmagan (yoki ochiq namuna qiymat, masalan `vitocube_secret_key_2026`) bo'lsa server **ishga tushmaydi**.
   > * `NODE_ENV=production` bo'lsa `MONGODB_URI` o'rnatilmagan bo'lsa yoki MongoDB'ga ulanib bo'lmasa server xatoni chiqarib `exit(1)` qiladi (xotira rejimiga o'tmaydi).
   > * Development'da ikkalasi ixtiyoriy: MongoDB bo'lmasa xotira rejimi ishlaydi.
   >
   > Xavfsiz `JWT_SECRET` yaratish:
   > ```bash
   > node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   > ```

3. **Serverni ishga tushirish:**
   ```bash
   npm start
   ```
   Server `http://localhost:5000` manzilida ishlaydi.

4. **Testlarni yurgizish:**
   ```bash
   npm test
   ```

---

## 🌐 Render.com da Bepul Deploy Qilish Qo'llanmasi

Ushbu backendni **Render.com** platformasida mutlaqo bepul (Free tier) joylashtirish mumkin.

### 1-qadam: Render.com da ro'yxatdan o'tish
* [Render.com](https://render.com) saytiga kiring va o'zingizning **GitHub** akkauntingiz orqali kiring (Sign in with GitHub).

### 2-qadam: Yangi Web Service yaratish
1. Render Dashboard-da **"New +"** tugmasini bosing va **"Web Service"** ni tanlang.
2. **"Build and deploy from a Git repository"** bandini tanlang.
3. O'zingizning `dari_backend` repozitoriyangizni topib, **"Connect"** tugmasini bosing.

### 3-qadam: Sozlamalarni kiritish
* **Name**: `vitocube-backend` (yoki ixtiyoriy nom)
* **Region**: `Frankfurt (EU Central)` yoki o'zingizga yaqin region
* **Root Directory**: `backend` (chunki loyiha backend papkasida joylashgan)
* **Runtime**: `Node`
* **Build Command**: `npm install`
* **Start Command**: `npm start`
* **Instance Type**: `Free`

### 4-qadam: Muhit o'zgaruvchilarini (Environment Variables) kiritish
Quyidagi qiymatlarni **Environment Variables** bo'limiga qo'shing:
* `NODE_ENV`: `production`
* `MONGODB_URI`: **Majburiy.** Sizning MongoDB Atlas ulanish manzilingiz (masalan, `mongodb+srv://...`). Ulanib bo'lmasa server ishga tushmaydi.
* `JWT_SECRET`: **Majburiy.** Uzun tasodifiy maxfiy kalit (yuqoridagi `node -e ...` buyrug'i bilan yarating). Ochiq namuna qiymatlarni ishlatmang; `render.yaml` da u avtomatik generatsiya qilinadi.

### 5-qadam: "Deploy Web Service" tugmasini bosing!
Render avtomatik tarzda `npm install` va `npm start` buyruqlarini bajaradi. Jarayon 1-2 daqiqada yakunlanib, sizga bepul **`https://vitocube-backend.onrender.com`** ko'rinishidagi jonli HTTPS havola taqdim etiladi.

---

## 📄 Litsenziya
ISC
