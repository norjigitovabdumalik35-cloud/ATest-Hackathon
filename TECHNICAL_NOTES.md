# ATEST PLATFORMASI — TEXNIK TAHLIL, ANIQLANGAN MUAMMOLAR VA YECHIMLAR (TECHNICAL_NOTES.md)

Ushbu hujjatda mavjud Atest v8.0 kod bazasini chuqur audit qilish natijasida aniqlangan xatoliklar, ularning ildiz sabablari (root causes) va qo'llanilgan muhandislik yechimlari bayon etilgan.

---

## 1. Fayldan Import Qilingan Testlarning Serverda Saqlanmay Qolishi (6-band)
- **Muammo**: Foydalanuvchi `.txt`, `.docx` yoki `.pdf` fayldan test import qilib saqlaganda, test lokal xotirada ko'rinsa-da, akkauntdan chiqib qayta kirganda yoki boshqa qurilmadan kirganda yo'qolib qolardi.
- **Asl sababi (Root Cause)**:
  1. `js/app.js` (7269-qator) `saveImportedQuizDirectly()` funksiyasida e'lon qilinmagan `isOver100` o'zgaruvchisiga murojaat qilingan (`ReferenceError: isOver100 is not defined`), natijada funksiya `catch` blokiga tushib, foydalanuvchiga xato xabar ko'rsatgan yoki jarayon uzilib qolgan.
  2. `saveImportedQuizDirectly()` ichida `AtestStorage.saveQuizQuestions(newQuiz.id, ...)` serverga yuborishdan *oldin* vaqtinchalik lokal ID (`"quiz_" + Date.now()`) bilan chaqirilgan, keyin `saveQuizToBackend(newQuiz)` `newQuiz.id` ni Supabase UUID ga almashtirgan, natijada IndexedDB kaliti va yangi UUID o'rtasida uzilish yuzaga kelgan.
  3. `js/state.js` (948-qator) `saveQuizzes()` ichida savollar soni `maxOnlineQ` (100) dan oshganda `is_online_shared = false` qilingan va `saveQuizToBackend` ichida RPC xatosi yuz bersa, xato yashirincha (`console.warn`) yutib yuborilib, foydalanuvchiga test saqlangandek ko'rsatilgan.
  4. `save_full_quiz_rpc` SQL funksiyasida `v_user_status = 'quick'` tekshiruvi ba'zi foydalanuvchilarning lokal va server holati sinxron bo'lmaganda saqlashni rad etgan.
- **Texnik yechim**:
  - `save_full_quiz_rpc` yangilanib, 500 tagacha savolni atomar tranzaksiyada saqlaydigan va foydalanuvchi profili mavjud bo'lsa uni to'liq qabul qiladigan qilindi.
  - `saveQuizToBackend()` xatolik yuz bersa aniq xato ob'ektini qaytaradigan qilindi; serverda muvaffaqiyatli saqlangandan keyingina yangi server UUID bilan IndexedDB va `localStorage` yangilanadi hamda muvaffaqiyat xabari chiqariladi.

---

## 2. Test Yaratishda A Variantning Avtomatik To'g'ri Belgilanib Qolishi (12.3-band)
- **Muammo**: Yangi savol qo'shilganda 1-variant (A) avtomatik tarzda yashil (`is_correct: true`) bo'lib turardi. Foydalanuvchi ba'zi savollarda to'g'ri javobni belgilashni unutsa ham, tizim A variantni to'g'ri deb qabul qilib ketardi.
- **Asl sababi**: `js/app.js` (1714-qator) `createBlankQuestion()` funksiyasida 1-variant `is_correct: true` qiymati bilan initsializatsiya qilingan.
- **Texnik yechim**:
  - `createBlankQuestion()` ichida barcha 4 ta variant `is_correct: false` bilan yaratiladigan qilindi.
  - Saqlashdan oldin `validateCreatorQuestions()` barcha savollarni birma-bir tekshiradi va to'g'ri javob belgilanmagan birinchi savol uchrasa, `"{N}-savolda to'g'ri javob belgilanmagan"` degan aniq ogohlantirish chiqarib, o'sha savolga fokus qaratadi.

---

## 3. Ball Hisoblash va To'g'ri Javoblar Vaqti Algoritmidagi Xatolik (16-band)
- **Muammo**: Oldingi tizimda `total_time_ms` barcha javoblar (hatto xato belgilangan javoblar) vaqtini qo'shib hisoblagan va klient yuborgan `p_time_spent_ms` ga ishongan.
- **Asl sababi**: `atest_complete_update.sql` (5435-qator) `submit_quiz_answer` funksiyasida `total_time_ms = total_time_ms + v_safe_time_ms` har qanday javob uchun qo'shilgan va server vaqti (`NOW() - current_question_started_at`) asosiy mezon sifatida ishlatilmagan.
- **Texnik yechim**:
  - `room_participants` jadvaliga `correct_time_ms` va `last_question_started_at` ustunlari qo'shildi.
  - `submit_quiz_answer` RPC da sarflangan vaqt bevosita server vaqti (`NOW() - COALESCE(v_room.current_question_started_at, v_participant.last_question_started_at)`) orqali hisoblanadi.
  - Faqat `v_is_correct = TRUE` bo'lgandagina sarflangan vaqt `correct_time_ms` ga qo'shiladi (`CASE WHEN v_is_correct THEN v_server_elapsed_ms ELSE 0 END`). Xato yoki javobsiz savollar vaqti `correct_time_ms` ga qo'shilmaydi.
  - Reyting tartibi: `correct_count DESC, total_score DESC, correct_time_ms ASC, joined_at ASC`.

---

## 4. Token Taqsimlash va iPhone Kumush Tanga Muammosi (17-band)
- **Muammo**:
  1. `atest_complete_update.sql` (5550-qator) va `js/state.js` (4092-qator) da 3-o'ringa `3` token berilib qolgan va 5 ishtirokchi minimal talabi tekshirilmagan.
  2. iPhone (iOS Safari) qurilmalarida `🪙` Unicode belgisi kumush tanga ko'rinishida chizilib, oltin tanga dizaynini buzgan.
- **Texnik yechim**:
  - `distribute_room_test_coins` RPC va `calculateEarnedCoinsForMatch` funksiyasida `participantsCount >= 5` qat'iy sharti o'rnatildi: 1-o'rin = 3 token, 2-o'rin = 2 token, 3-o'rin = 1 token, 4+ o'rin = 0 token, Solo = 0 token.
  - Barcha `🪙` belgilari maxsus 3D oltin tanga SVG/CSS (`<span class="atest-gold-coin">...</span>`) komponenti bilan almashtirildi.

---

## 5. Fayldan Import Tugmasi Animatsiyasining Kompyuterda Qotishi (8-band)
- **Muammo**: Kompyuter va noutbuklarda `.home-import-btn` ustiga sichqoncha olib borilganda yoki sahifa yuklanganda animatsiya titrab/qotib ishlagan.
- **Asl sababi**: `css/style.css` (3983-qator va 4017-qator) da `.home-import-btn` ning o'ziga `transform: translate3d(0, 0, 0)` berilgan va `:hover` da `transform: translateY(-2px)` bilan to'qnashgan, shuningdek `.import-file-svg` ga ikki joyda ikki xil animatsiya (`importArrowBounce` va `importSyncPulse !important`) berilgan.
- **Texnik yechim**:
  - Ikonka animatsiyasi yagona GPU-kompozitlangan (`will-change: transform`, `transform: translate3d(0, var(--y), 0)`) silliq `@keyframes` ga birlashtirildi va tugma hover effekti `cubic-bezier(0.22, 1, 0.36, 1)` bilan optimallashtirildi.


---

## v9.1 — OQ EKRAN (WHITE SCREEN) VA RO'YXATDAN O'TISH ISHLAMASLIGI KRITIK DIAGNOSTIKASI HAMDA TUZATISHLARI

### 1. Oq ekran va Ro'yxatdan o'tish ishlamasligining aniq sababi (Root Cause)
- **Xato yuz bergan fayl va qatorlar:**
  1. `js/config.js` (1–125-qatorlar) -> `js/state.js` (**365-qator, 28-ustun**: `const url = String(ATEST_CONFIG.SUPABASE_URL || "").trim();`)
  2. `js/app.js` (**113-qator**: `AtestState.init();` va **1322-qator**: `AtestIcons.svg(...)`)
- **Texnik sabab:**
  - `Atest_v9.0_FullStack_Upgraded.zip` arxivida `js/config.js` fayli yangilanganda `window.AtestConfig` IIFE obyektiga o'tkazilgan, biroq `js/state.js` va `js/app.js` ichida 200+ joyda bevosita chaqiriladigan `const ATEST_CONFIG` hamda `const AtestIcons` global obyektlari tushib qolgan.
  - `index.html` faylida `#view-onboarding` (114-qator) va `#main-app-shell` (202-qator) dastlab `.hidden` (`display: none !important`) klassi bilan yuklanadi va `DOMContentLoaded` vaqtida `AtestApp.init()` (`js/app.js:111–141`) ularning `.hidden` klassini olib tashlashi kerak edi.
  - `AtestApp.init()` 113-qatorda `AtestState.init()` -> `initSupabaseClient()` -> `hasSupabaseConfigured()` (`js/state.js:365`) ni chaqirganda `Uncaught ReferenceError: ATEST_CONFIG is not defined` xatosi bilan to'xtab qolgan.
  - Oqibatda 114-qatordagi `this.bindStaticEvents()` (Ro'yxatdan o'tish va Login tugmalariga event listener ulash) va 134-qatordagi `this.showOnboardingScreen()` umuman bajarilmagan. Natijada ekran 100% oppoq bo'lib qolgan va Ro'yxatdan o'tish ishlamagan.
- **Kiritilgan tuzatish:**
  - `js/config.js` da `const ATEST_CONFIG` va `const AtestIcons` (barcha 42 ta SVG ikonka, jumladan `search` va `qr-code` bilan) hamda `window.AtestConfig` to'liq tiklandi.
  - `js/app.js` da `AtestApp.init()` ichidagi har bir modul (`AtestSound`, `AtestState`, `bindStaticEvents`, `renderHeaderUser`, `renderNavigationByRole`) mustaqil `try/catch` himoyasiga olindi va fayl yakunida `bootstrapAtestPlatform()` fail-safe mexanizmi qo'shildi.

### 2. Qo'shimcha aniqlangan va bartaraf etilgan muammolar
1. **Service Worker (`sw.js`, 53–72-qatorlar):**
   - *Muammo:* `return cachedResponse || networkFetch;` (Cache-First) strategiyasi tufayli Netlify-ga yangi versiya yuklanganda ham brauzer eski keshlangan `js/config.js` va `index.html` ni qaytarardi.
   - *Yechim:* `sw.js` `CACHE_NAME = "atest-static-cache-v9.1"` ga yangilandi va **Network-First (Avval Tarmoq, Offline bo'lganda Kesh)** strategiyasiga o'tkazildi hamda `netlify.toml` va `_redirects` fayllari qo'shildi.
2. **SQL `special_frame` dublikat ustun xatosi (`atest_complete_update.sql`, 581 va 583-qatorlar):**
   - *Muammo:* `UPDATE public.profiles SET ... special_frame = 'none'` bir so'rov ichida ikki marta yozilgani sababli PostgreSQL `ERROR: multiple assignments to same column "special_frame"` xatosini qaytarardi.
   - *Yechim:* 583-qatordagi takroriy `special_frame = 'none'` olib tashlandi.
3. **Test taymeri CHECK cheklovi (`atest_complete_update.sql`, 112-qator va `001_upgrade_statistics.sql`):**
   - *Muammo:* `quizzes_time_per_question_check CHECK (time_per_question BETWEEN 5 AND 100)` cheklovi Start Settings oynasidagi 180 soniyagacha bo'lgan taymer bilan ziddiyatga kirishardi.
   - *Yechim:* Cheklov `CHECK (time_per_question BETWEEN 5 AND 180)` ga kengaytirildi.
4. **Qat'iy baholash, teng o'rin (`DENSE_RANK`) va token qoidalari (`js/app.js:4020`, `004_scoring_improvements.sql`):**
   - *Muammo:* `getSortedParticipants`, `get_room_state_rpc` va `distribute_room_test_coins` ichida `total_score DESC` va `total_time_ms ASC` tartiblashga aralashgan hamda teng natijada ketma-ket o'rin berilgan edi.
   - *Yechim:* Tartiblash qat'iy 1-mezon: `correct_count DESC`, 2-mezon: `correct_time_ms ASC` qilib belgilandi (`total_score` va `total_time_ms` tartibga ta'sir qilmaydi). Ikkala ko'rsatkich ham teng bo'lganda `DENSE_RANK()` / `computed_rank` orqali teng o'rin beriladi.
