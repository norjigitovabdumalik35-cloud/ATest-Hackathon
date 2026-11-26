# ATEST PLATFORMASI — O'ZGARISHLAR TARIXI (CHANGELOG)

## [v9.1.0] — Kritik Oq Ekran Tuzatishi, SQL Sinxronizatsiya va 30-Bosqichli Regression Test
- **Fixed (`js/config.js`, `js/state.js:365`, `js/app.js:113`)**: `ATEST_CONFIG` va `AtestIcons` global obyektlari tiklanib, sayt ochilganda yuz bergan oq ekran (`ReferenceError: ATEST_CONFIG is not defined`) va Ro'yxatdan o'tish ishlamasligi muammosi tubdan bartaraf etildi.
- **Fixed (`js/app.js`)**: `AtestApp.init()` va `bootstrapAtestPlatform()` xavfsiz ishga tushirish mexanizmi bilan mustahkamlandi; `getSortedParticipants()`, `renderLiveLeaderboardDrawer()` va `showMultiplayerPodium()` qat'iy `correct_count DESC, correct_time_ms ASC` va teng o'rin (`computed_rank`) qoidasiga o'tkazildi.
- **Fixed (`js/state.js`)**: `getOrderedQuestionsForParticipant()` deterministik takrorlanmas savollar tartibi funksiyasi qo'shildi; `registerUserByName()` va `completeOrUpdateFullProfile()` da Supabase Anonymous Auth o'chiq bo'lganda ham foydalanuvchi bloklanib qolmasligi ta'minlandi.
- **Fixed (`sw.js`, `netlify.toml`, `_redirects`)**: Service Worker `v9.1` Network-First strategiyasiga o'tkazildi va Netlify kesh sarlavhalari qo'shildi.
- **Fixed (`atest_complete_update.sql`, `001_upgrade_statistics.sql`, `004_scoring_improvements.sql`)**: 583-qatordagi dublikat `special_frame` xatosi tuzatildi, `quizzes_time_per_question_check` 5..180 soniyaga kengaytirildi, `get_room_state_rpc` va `distribute_room_test_coins` da `DENSE_RANK()` joriy qilindi.

# ATEST PLATFORMASI — O'ZGARISHLAR TARIXI (CHANGELOG.md)

## [v9.0.0] — 2026-11-16 (Professional Full-Stack Refactoring & Upgrade)

### Qo'shildi (Added)
- **Hujjatlashtirish tizimi**: Loyiha ildizida `PROJECT_STATE.md`, `UPGRADE_CHECKLIST.md`, `CHANGELOG.md` va `TECHNICAL_NOTES.md` texnik hujjatlari yaratildi.
- **Yuqori menyuda «Taklif va murojaat» tugmasi (5.1-band)**: Headerning eng o'ng qismida ortiqcha qalin ramkasiz, tabiiy Lucide SVG ikonkali va kichik yozuvli «Taklif va murojaat» tugmasi joylashtirildi.
- **Mening testlarim qidiruv tizimi (7-band)**: «Mening testlarim» sarlavhasi ostida lupa ikonkali, tezkor (real-time) qidiruv maydoni va natija topilmaganda tushunarli xabar bloki qo'shildi.
- **QR kod orqali Online testga qo'shilish (9-band)**:
  - Har bir online test xonasi uchun 5 daqiqa amal qiluvchi kriptografik noyob `qr_token` va `https://atestuz.netlify.app/?room_token=<token>` havolasi generatsiyasi qo'shildi.
  - Online test lobbisida 6 xonali PIN kodning aynan ostida yuqori aniqlikdagi QR kod vidjeti hamda PIN oynasida QR skaner / URL token orqali avtomatik qo'shilish mexanizmi joriy etildi.
  - Ro'yxatdan o'tmagan foydalanuvchi QR kod orqali kirganda «Profilingiz uchun nom tanlang» modal oynasi chiqib, nom saqlangach avtomatik xonaga ulanishi ta'minlandi.
- **Savollar oralig'ini tanlash va Boshlash sozlamalari (13-band)**:
  - Testni saqlash oynasi («Yakunlash va saqlash») soddalashtirilib, faqat «Test nomi» va «Saqlash» tugmasidan iborat bo'ldi.
  - Saqlangan testda «Boshlash» bosilganda ochiladigan kengaytirilgan sozlamalar oynasiga Test nomi, Savol uchun vaqt, Savollarni aralashtirish, Javob variantlarini aralashtirish, Serverga yuklash, Savollar oralig'ini tanlash (`Boshlanish` - `Tugash`), Barcha savollarni tanlash hamda sozlamalarni eslab qolish (`localStorage`) qo'shildi.
- **«Takrorlanmas kombinatsiya» funksiyasi (14-band)**: Online testda har bir ishtirokchiga savollarning deterministik urug'langan (seeded) noyob tartibini beruvchi server va klient mexanizmi qo'shildi.
- **Kengaytirilgan Statistika va Muallif natijalari (18-band)**: Foydalanuvchining yakka (Solo), online va o'zi yaratgan testlar bo'yicha ishtirokchilar natijalarini (`author_nickname`, `correct_time_sec`, `rank_position`) ko'rish imkoniyati qo'shildi.
- **Profil va Ro'yxatdan o'tish qoralama saqlagichi (19-band)**: Ro'yxatdan o'tish va profil tahrirlash formalaridagi xavfsiz maydonlarni avtomatik saqlash va sahifa yangilanganda tiklash mexanizmi qo'shildi.
- **Modulli Supabase SQL migratsiyalar (23-band)**: `supabase/migrations/001..004` fayllari yaratildi va `atest_complete_update.sql` ga integratsiya qilindi.

### O'zgartirildi (Changed)
- **Profil bloki joylashuvi (5.2-band)**: Profil rasmi, profil nomi va ro'yxatdan o'tish holati yuqori menyudan uch chiziqli menyu (`#app-left-sidebar`) yuqori qismiga ixcham va professional ko'rinishda ko'chirildi.
- **Taklif va murojaatlar oynasi (5.3-band)**: Eski «Administrator bilan aloqa» kabi ortiqcha matnlar va takroriy emojilar olib tashlanib, faqat «Taklif va murojaat uchun» matni va zamonaviy SVG ikonka qoldirildi.
- **PIN va QR kod amal qilish muddati (10–11-band)**: 60 soniyadan 5 daqiqaga (`300 soniya`) uzaytirildi va PIN oynasi o'lchami ixchamlashtirildi.
- **Ball hisoblash va Reyting algoritmi (16-band)**: Reyting birinchi navbatda to'g'ri javoblar soni (`correct_count DESC`), teng bo'lganda faqat to'g'ri javoblar uchun sarflangan server vaqti (`correct_time_ms ASC`) bo'yicha aniqlanadigan qilindi.
- **Token taqsimlash va Oltin Tanga dizayni (17-band)**: Online testda kamida 5 ishtirokchi (`>= 5`) bo'lganda 1-o'ringa 3, 2-o'ringa 2, 3-o'ringa 1 token berilishi belgilandi; barcha `🪙` emojilar iPhone va desktopda bir xil ko'rinuvchi 3D oltin tanga SVG komponentiga almashtirildi.
- **Silliq vaqt chizig'i (20-band)**: `requestAnimationFrame` va uzluksiz HSL rang interpolyatsiyasi (yashil -> sariq -> qizil) asosida qum soatidek silliq kamayuvchi taymer chizig'i joriy qilindi.

### Tuzatildi (Fixed)
- **Fayldan import qilingan testlarning serverda saqlanmay qolishi (6-band)**: `saveImportedQuizDirectly` dagi `ReferenceError: isOver100 is not defined` xatosi, IndexedDB va Supabase UUID nomuvofiqligi hamda `is_online_shared` bayrog'i tufayli testlarning serverga yozilmasligi to'liq bartaraf etildi.
- **Fayldan import tugmasining qotishi (8-band)**: `.home-import-btn` va `.nav-import-btn` dagi `transform: translate3d(0,0,0)` va `:hover` to'qnashuvi hamda ikki xil `@keyframes` (`importArrowBounce` va `importSyncPulse`) ustma-ust tushishi tuzatildi.
- **Yangi savolda A variantning avtomatik belgilanib qolishi (12.3-band)**: `createBlankQuestion` da barcha variantlar `is_correct: false` bilan boshlanadigan qilindi va saqlashdan oldin har bir savolda to'g'ri javob belgilanganligi tekshiriladi («N-savolda to'g'ri javob belgilanmagan»).
