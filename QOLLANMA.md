# ATEST v9.0 — PROFESSIONAL FULL-STACK O'RNATISH VA ISHGA TUSHIRISH QO'LLANMASI

Ushbu arxivda **Atest** (`https://atestuz.netlify.app`) platformasining barcha 5–24-bo'lim talablari asosida to'liq takomillashtirilgan, xatolari bartaraf etilgan va modernizatsiya qilingan **v9.0 Full-Stack** talqini jamlangan.

---

## 1. Supabase Bazani Yangilash (SQL Migratsiyalari)

1. [Supabase Dashboard](https://supabase.com/dashboard) -> **SQL Editor** bo'limiga kiring (`https://xkxcvsaornzjtrrefdgb.supabase.co`).
2. **Yangi so'rov (New query)** oynasini oching.
3. Quyidagi ikki usuldan birini tanlang:
   - **1-usul (Tavsiya etiladi — Yaxlit skript)**: Loyiha ildizidagi `atest_complete_update.sql` faylini to'liq nusxalab, **Run** tugmasini bosing.
   - **2-usul (Modulli migratsiyalar)**: `supabase/migrations/` papkasidagi 4 ta migratsiya faylini ketma-ket ishga tushiring:
     1. `001_upgrade_statistics.sql` — Fayldan import qilingan testlarni atomar saqlash (`save_full_quiz_rpc`) va kengaytirilgan test tarixi (`record_test_history`, `get_user_full_statistics_rpc`).
     2. `002_qr_room_access.sql` — 5 daqiqalik (300 soniya) PIN va takrorlanmas QR token (`qr_token`, `join_room_by_qr_token`) tizimi.
     3. `003_individual_question_order.sql` — Savollar oralig'ini tanlash (`range_start_q`, `range_end_q`) va «Takrorlanmas kombinatsiya» (`unique_combination`, `compute_seeded_question_order`).
     4. `004_scoring_improvements.sql` — Server vaqti asosida faqat to'g'ri javoblar vaqtini hisoblash (`correct_time_ms`) va kamida 5 ishtirokchi bo'lganda Top-3 token taqsimlash (`distribute_room_test_coins`).

> **Muhim eslatma**: Barcha SQL skriptlar **100% idempotent** (`ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`) tarzda yozilgan — mavjud foydalanuvchilar, testlar va natijalarni hech qachon o'chirib yubormaydi!

---

## 2. Frontendni Netlify'ga Yuklash (Deploy)

1. Loyiha papkasidagi barcha fayllarni (`index.html`, `css/`, `js/`, `sw.js`) GitHub repozitoriyangizga (`git push`) yoki bevosita **Netlify Deploys** bo'limiga yuklang.
2. `js/config.js` faylida `https://xkxcvsaornzjtrrefdgb.supabase.co` va Publishable Anon Key tayyor sozlangan.

---

## 3. Loyihadagi Texnik Hujjatlar
- `PROJECT_STATE.md` — Loyiha arxitekturasi va modullar xaritasi.
- `UPGRADE_CHECKLIST.md` — Barcha texnik talablarning bajarilish holati.
- `CHANGELOG.md` — Kiritilgan barcha yangilanishlar tarixi.
- `TECHNICAL_NOTES.md` — Aniqlangan xatoliklar, ularning ildiz sababi va texnik yechimlari.
