# ATEST PLATFORMASI — YANGILANISH TALABLARI VA BAJARILISH RO'YXATI (UPGRADE_CHECKLIST.md)

Holat belgilari:
- `[ ]` Bajarilmagan
- `[~]` Jarayonda
- `[x]` Bajarildi
- `[!]` Xatolik yoki qo'shimcha tekshiruv talab qilinadi

---

## 3. Eng Muhim Ishlash Qoidalari va Hujjatlar
- [x] **3.1** Barcha mavjud loyiha fayllari (`index.html`, `css/style.css`, `js/*.js`, `atest_complete_update.sql`) to'liq o'qib chiqildi va tahlil qilindi.
- [x] **3.2.1** `PROJECT_STATE.md` yaratildi.
- [x] **3.2.2** `UPGRADE_CHECKLIST.md` yaratildi.
- [x] **3.2.3** `CHANGELOG.md` yaratildi.
- [x] **3.2.4** `TECHNICAL_NOTES.md` yaratildi.

## 5. Birinchi Yangilanish: Asosiy Menyu va Profil Interfeysi
- [x] **5.1** Yuqori menyu qatorining eng o'ng tomonida zamonaviy UI ikonkasi va kichik hajmdagi «Taklif va murojaat» tugmasini joylashtirish (ortiqcha qalin ramkasiz, faqat yangi dizayndagi ikonka bilan). Uch chiziqli menyu ichidagi «Taklif va murojaatlar» tugmasini ham yangi vizual ko'rinishga keltirish (eski emoji va yangi SVG ikonkalar birga chiqmasligi).
- [x] **5.2** Profil rasmi, profil nomi va ro'yxatdan o'tish holatini yuqori menyudan uch chiziqli menyu (`#app-left-sidebar`) ichiga ko'chirish (yuqorida profil rasmi, yonida profil nomi, pastroqda kichik hajmda ro'yxatdan o'tish holati).
- [x] **5.3** «Taklif va murojaatlar» oynasidan «Administrator bilan aloqa / bog'lanish» kabi ortiqcha yozuvlarni olib tashlash; faqat «Taklif va murojaat uchun» matni va zamonaviy UI ikonkasini qoldirish.

## 6. Fayldan Import Qilingan Testlarni Serverda Saqlash
- [x] **6.1** Fayldan import qilingan testni to'liq tekshirish, `saveImportedQuizDirectly` dagi `isOver100` xatosini va IndexedDB ID sinxronizatsiyasini tuzatish.
- [x] **6.2** Savollar, variantlar va to'g'ri javoblarni `save_full_quiz_rpc` orqali atomar tranzaksiyada Supabase bazasiga yozish.
- [x] **6.3** Qisman yozilishning oldini olish, xatolik bo'lsa aniq xabar ko'rsatish va muvaffaqiyatli tugamaguncha saqlangan deb ko'rsatmaslik.
- [x] **6.4** Boshqa qurilmadan kirganda ham test ko'rinishini va RLS orqali faqat test egasi tahrirlay olishini ta'minlash.

## 7. Menyuda Test Qidirish Funksiyasi
- [x] **7.1** «Yangi test yaratish» va «Mening testlarim» bo'limida, «Mening testlarim» yozuvining pastki qismiga zamonaviy lupa ikonkali qidiruv maydonini joylashtirish.
- [x] **7.2** Test nomi bo'yicha tezkor qidiruv, mobil/kompyuterga moslashuvchan dizayn, natija topilmasa tushunarli xabar va boshqa foydalanuvchilarning shaxsiy testlarini oshkor qilmaslik.

## 8. Fayldan Import Tugmasining Animatsiyasi
- [x] **8.1** `.home-import-btn` va `.nav-import-btn` animatsiyasini desktop va iPhone uchun bir xil silliq (GPU-accelerated, `translate3d` va hover to'qnashuvisiz) holatga keltirish.

## 9–11. Testga QR Kod Orqali Qo'shilish, PIN Oynasi va 5 Daqiqalik Muddat
- [x] **9.1** Online test xonasi yaratilganda 6 xonali PIN bilan birga takrorlanmas, 5 daqiqa amal qiluvchi `qr_token` yaratish (`https://atestuz.netlify.app/?room_token=<token>`).
- [x] **9.2** Online test lobbisida QR kodni 6 xonali PIN kodning tagida ixcham va sifatli ko'rsatish.
- [x] **9.3** QR skaner qilinganda saytga o'tish, ro'yxatdan o'tmagan ishtirokchi uchun «Profilingiz uchun nom tanlang» oynasini chiqarish va nom saqlangach avtomatik xonaga qo'shish.
- [x] **10.1** Online test xonasidagi PIN kod oynasini biroz ixchamlashtirish, 6 xonali PIN to'liq ko'rinishi va QR kod bilan uyg'un joylashishi.
- [x] **11.1** PIN va QR kodning amal qilish muddatini 1 daqiqadan 5 daqiqaga (`300 soniya`) uzaytirish va server vaqti (`NOW() + INTERVAL '5 minutes'`) bilan tekshirish.

## 12. Test Yaratish Bo'limidagi Yangilanishlar
- [x] **12.1** Mobil qurilmada gorizontal surishni saqlagan holda, kompyuter va noutbukda savollar o'rtasida vertikal scroll / g'ildirak va tugmalar orqali 5, 6, 7, 8+ savollarga silliq o'tishni ta'minlash.
- [x] **12.2** Test yaratish oynasi balandligini va boshqaruv tugmalari («Test nomi», «Fayldan import», «Savol qo'shish», «Yakunlash va saqlash») joylashuvini optimallashtirish.
- [x] **12.3** Yangi savol yaratilganda A variant avtomatik to'g'ri (`is_correct: true`) belgilanib qolishini to'xtatish; saqlashdan oldin barcha savollarni tekshirib, belgilanmagan bo'lsa «N-savolda to'g'ri javob belgilanmagan» xabarini chiqarish.

## 13. Testni Saqlash va Testni Boshlash Sozlamalarini Qayta Tashkil Etish
- [x] **13.1** Test yaratishda «Yakunlash va saqlash» bosilganda faqat «Test nomi» va «Saqlash» tugmasidan iborat ixcham oynani ko'rsatish.
- [x] **13.2–13.6** Saqlangan testda «Boshlash» bosilganda: (1) Test nomi (avtomatik to'ldirilgan), (2) Savol uchun vaqt, (3) Savollarni aralashtirish, (4) Javob variantlarini aralashtirish, (5) Serverga yuklash, (6) Savollar oralig'ini tanlash (`Boshlanish` va `Tugash` savol raqami), (7) Barcha savollarni tanlash, (8) «Testni boshlash» zamonaviy tugmasi va tanlangan sozlamalarni eslab qolish.

## 14. Online Testda «Takrorlanmas Kombinatsiya» Funksiyasi
- [x] **14.1** Online testni boshlash sozlamalarida «Takrorlanmas kombinatsiya» (ON/OFF) funksiyasini qo'shish.
- [x] **14.2** Yoqilganda har bir ishtirokchiga tanlangan savollarning takrorlanmas deterministik tartibini berish, sahifa yangilanganda tartib buzilmasligini va serverda `question_id` orqali tekshirilishini ta'minlash.

## 15. Online Test Xonasini Yaratish Tezligini Oshirish
- [x] **15.1** Xona yaratish, PIN va QR kodni ko'rsatishni yagona optimallashtirilgan RPC orqali tezkor bajarish.

## 16. Ball Hisoblash va O'rin Belgilash Algoritmini Yangilash
- [x] **16.1–16.5** Asosiy mezon — to'g'ri javoblar soni (`correct_count`); ikkinchi mezon — faqat to'g'ri javoblar uchun sarflangan umumiy vaqt (`correct_time_ms ASC`, server vaqti asosida). Reyting jadvalida o'rin, to'g'ri javoblar soni, jami savollar va to'g'ri javoblar uchun sarflangan vaqtni ko'rsatish.

## 17. Token Taqsimlash Tizimi va Yagona Oltin Tanga Dizayni
- [x] **17.1** Online testda kamida 5 ishtirokchi (`>= 5`) qatnashgandagina token berish: 1-o'rin = 3 token, 2-o'rin = 2 token, 3-o'rin = 1 token, 4+ o'rin = 0 token, Solo test = 0 token.
- [x] **17.2** iPhone va kompyuterda token belgisini bir xil 3D oltin tanga (SVG/CSS) ko'rinishiga keltirish (kumush tanga emojisini almashtirish).

## 18. Test Tarixi va Statistika Bo'limi
- [x] **18.1** Solo va Online testlar tarixini (Test nomi, turi, ishtirokchi, muallif, sana/vaqt, to'g'ri javoblar soni, jami savollar, o'rni, to'g'ri javoblar uchun sarflangan vaqt) serverda saqlash va Foydalanuvchi o'zi ishlagan hamda o'zi yaratgan testlar natijalarini ko'ra olishini ta'minlash.

## 19. Profil va Ro'yxatdan O'tish Ma'lumotlarini Saqlash
- [x] **19.1** Forma maydonlariga kiritilgan ma'lumotlarni (parol va OTP kodlardan tashqari) `localStorage`/`sessionStorage` da vaqtincha saqlab, sahifa yangilanganda tiklash va serverga saqlangach tozalash.

## 20. Test Vaqt Chizig'i Animatsiyasini Silliqlashtirish
- [x] **20.1** Qum soatiga o'xshash uzluksiz (`requestAnimationFrame` + server timestamp) kamayib boruvchi va yashil -> sariq -> qizil rangga silliq o'tuvchi vaqt chizig'ini joriy etish.

## 21–24. Profil/Statistika Tezligi, Xavfsizlik, Migratsiyalar va QA
- [x] **23.1** `supabase/migrations/001..004` SQL migratsiya fayllarini yaratish.
- [x] **21–24** DOM va so'rovlarni optimallashtirish, xavfsizlik va barcha 24-band sinov holatlarini tekshirish.
