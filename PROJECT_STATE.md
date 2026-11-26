# ATEST PLATFORMASI — LOYIHA ARXITEKTURASI VA TEXNIK XARITASI (PROJECT_STATE.md)

## 1. Umumiy Ma'lumot
- **Loyiha nomi**: Atest (`https://atestuz.netlify.app`)
- **Versiya**: v9.0 (Full-Stack Upgraded & Modernized)
- **Frontend**: Vanilla HTML5, CSS3 (Glassmorphism + Responsive Adaptive UI + Lucide SVG Icons), ES6+ JavaScript
- **Frontend Hosting**: Netlify (PWA / Service Worker + Offline IndexedDB cache)
- **Backend & Database**: Supabase (PostgreSQL + Row Level Security + SECURITY DEFINER RPCs + Realtime Broadcast/Postgres Changes)

---

## 2. Fayllar Tuzilishi va Modullar Vazifasi
```text
atest-project/
├── index.html                  # Barcha SPA ko'rinishlari (views), modallar, header va sidebar
├── css/
│   └── style.css               # Dizayn tizimi, animatsiyalar, responsive media qoidalar, 3D oltin tanga UI
├── js/
│   ├── config.js               # Supabase ulanish sozlamalari, tizim konstantalari (PIN/QR 300s va h.k.)
│   ├── sound.js                # Web Audio API asosidagi ovoz effektlari (countdown, click, win, error)
│   ├── storage.js              # IndexedDB (AtestLargeQuizDB) katta hajmli testlar va draftlar ombori
│   ├── importer.js             # .TXT, .DOCX, .PDF fayllardan testlarni (1..500 savol) tezkor ajratib olish
│   ├── state.js                # Markaziy holat (AtestState), Supabase RPC/Auth/Realtime va kesh boshqaruvi
│   └── app.js                  # UI kontrolleri, DOM hodisalari, Test Creator, Solo/Online Play, QR, Statistika
├── supabase/
│   └── migrations/
│       ├── 001_upgrade_statistics.sql         # Kengaytirilgan test tarixi va muallif statistikasi
│       ├── 002_qr_room_access.sql             # 5 daqiqalik PIN va xavfsiz QR token orqali xonaga kirish
│       ├── 003_individual_question_order.sql  # Takrorlanmas kombinatsiya va savollar oralig'i
│       └── 004_scoring_improvements.sql       # Server vaqti asosida to'g'ri javoblar vaqti va adolatli token taqsimoti
├── atest_complete_update.sql   # Barcha jadvallar, RLS, triggerlar va yangi migratsiyalarni jamlagan yaxlit SQL
├── sw.js                       # Offline ishlash va statik resurslarni keshlash uchun Service Worker
├── QOLLANMA.md                 # O'rnatish va ishga tushirish bo'yicha yo'riqnoma
├── PROJECT_STATE.md            # Loyiha texnik xaritasi va arxitektura holati
├── UPGRADE_CHECKLIST.md        # Barcha texnik topshiriqlar bajarilish holati
├── CHANGELOG.md                # Kiritilgan o'zgarishlar tarixi
└── TECHNICAL_NOTES.md          # Aniqlangan muammolar, sabablar va texnik yechimlar
```

---

## 3. Ma'lumotlar Bazasi Jadvallari (Supabase PostgreSQL)
1. **`public.profiles`**: Foydalanuvchi profillari (`id`, `nickname`, `full_name`, `email`, `role`, `registration_status`, `test_coins`, `active_frame_id`, `is_blocked`, va h.k.).
2. **`public.quizzes`**: Yaratilgan va fayldan import qilingan testlar (`id`, `creator_id`, `title`, `description`, `question_time_sec`, `shuffle_questions`, `shuffle_options`, `is_public`, `is_online_shared`).
3. **`public.questions`**: Test savollari (`id`, `quiz_id`, `question_text`, `order_number`, `points`, `time_limit_sec`).
4. **`public.options`**: Savol javob variantlari (`id`, `question_id`, `option_text`, `is_correct`, `order_number`).
5. **`public.rooms`**: Online test xonalari (`id`, `pin_code`, `qr_token`, `qr_expires_at`, `pin_display_until`, `quiz_id`, `host_id`, `status`, `current_question_index`, `current_question_started_at`, `question_time_sec`, `active_question_ids`, `unique_combination`, `shuffle_questions_mode`, `shuffle_options_mode`, `range_start_q`, `range_end_q`, `coins_distributed`).
6. **`public.room_participants`**: Xona ishtirokchilari (`id`, `room_id`, `user_id`, `nickname`, `total_score`, `correct_count`, `wrong_count`, `total_time_ms`, `correct_time_ms`, `assigned_question_ids`, `last_question_started_at`).
7. **`public.participant_answers`**: Ishtirokchilarning har bir savolga bergan javoblari (`room_id`, `participant_id`, `question_id`, `selected_option_id`, `is_correct`, `points_earned`, `time_spent_ms`, `server_time_spent_ms`).
8. **`public.test_history`**: Yakka va Online test natijalari tarixi (`id`, `user_id`, `quiz_id`, `quiz_title`, `author_id`, `author_nickname`, `mode`, `room_id`, `total_questions`, `correct_count`, `wrong_count`, `score`, `accuracy_percent`, `duration_sec`, `correct_time_ms`, `correct_time_sec`, `participants_count`, `rank_position`, `completed_at`).
9. **Qo'shimcha tizim jadvallari**: `friendships`, `quiz_invitations`, `gift_frames`, `user_owned_frames`, `coin_gifts_log`, `user_notifications`, `support_tickets`, `support_messages`, `block_appeals`, `site_ads`, `role_credentials`.

---

## 4. Mavjud va Yangilangan RPC Funksiyalar Xaritasi
- **Testlarni saqlash**: `save_full_quiz_rpc` — Test sarlavhasi, barcha savollar va variantlarni yagona atomar tranzaksiyada saqlaydi.
- **Online xona boshqaruvi**:
  - `create_online_room` — Xona yaratish, 5 daqiqalik 6 xonali PIN va noyob `qr_token` generatsiya qilish, savollar oralig'i va takrorlanmas kombinatsiya parametrlarini bir qadamda saqlash.
  - `refresh_room_pin` — 5 daqiqalik yangi PIN va yangi `qr_token` yaratish.
  - `join_room_by_pin` — PIN kod va 5 daqiqalik server vaqtini tekshirib xonaga qo'shish.
  - `join_room_by_qr_token` — QR token va 5 daqiqalik server vaqtini tekshirib xonaga qo'shish.
  - `configure_room_test_settings_rpc` — Tanlangan savollar oralig'i va kombinatsiya sozlamalarini xonaga biriktirish.
  - `get_room_questions_safe` — Ishtirokchi uchun to'g'ri javob kalitlarisiz (`is_correct`siz) savollar ro'yxatini (agar `unique_combination = true` bo'lsa, ishtirokchining shaxsiy deterministik tartibida) qaytarish.
- **Baholash va natijalar**:
  - `submit_quiz_answer` — Server vaqti asosida sarflangan vaqtni hisoblash, faqat to'g'ri javoblar uchun `correct_time_ms` ni yig'ish va ball berish.
  - `get_room_leaderboard` / `get_room_state_rpc` — `correct_count DESC, total_score DESC, correct_time_ms ASC` tartibida reyting chiqarish.
  - `distribute_room_test_coins` — Kamida 5 ishtirokchi bo'lganda 1-o'ringa 3 ta, 2-o'ringa 2 ta, 3-o'ringa 1 ta token taqsimlash.
  - `record_test_history` & `get_user_full_statistics_rpc` — Solo va Online testlar hamda foydalanuvchi yaratgan testlar natijalarini saqlash va olish.
