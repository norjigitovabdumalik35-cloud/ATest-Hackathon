-- ==========================================================================
-- ATEST PLATFORMASI — TO'LIQ YANGILASH VA TAKOMILLASHTIRISH SQL SKRIPTI
-- Fayl nomi: atest_complete_update.sql
-- Versiya: 8.0 (Major Modernization & Security Update) (PostgreSQL 15/17 va Supabase SQL Editor uchun 100% moslashtirilgan)
-- Supabase Loyiha: https://xkxcvsaornzjtrrefdgb.supabase.co
-- ==========================================================================
-- MUHIM XUSUSIYATLAR:
-- 1. 100% Idempotent: Qayta-qayta Run qilinganda xato bermaydi.
-- 2. Mavjud ma'lumotlarni, foydalanuvchilarni va testlarni O'CHIRMAYDI (DROP TABLE / TRUNCATE yo'q).
-- 3. Ikki bosqichli ro'yxatdan o'tish (Tezkor va To'liq profil — bitta profilning 2 holati).
-- 4. Do'stlar tizimi (friendships), Online testga do'stlarni taklif qilish (test_invitations).
-- 5. To'liq bildirishnomalar tizimi (notifications): Do'stlik, Test taklifi, Admin xabari, Reklama va Hoshiya sovg'asi.
-- 6. Sayt yaratuvchisining maxsus "ALIMARDON" (role = 'admin') belgisi va sovg'a hoshiyalari (special_frame).
-- 7. Foydalanuvchilarni bloklash (30 daqiqa — 7 kun), avto-ochish va Shikoyat/Javob tizimi.
-- 8. Reklama va Reklamalar tarixi (1 kun — 1 oy) hamda Supabase Storage ('avatars' va 'ads' bucketlari).
-- 9. "Automatically expose new tables: OFF" va "Enable automatic RLS: ON" muhiti uchun aniq GRANT va RLS siyosatlari.
-- ==========================================================================

BEGIN;

-- ==========================================================================
-- 0. KENGAYTMALAR (EXTENSIONS)
-- ==========================================================================
DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
EXCEPTION WHEN OTHERS THEN
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
END $$;

-- ==========================================================================
-- 1. MAVJUD JADVALLARNI TEKSHIRISH VA YARATISH (AGAR YO'Q BO'LSA)
-- ==========================================================================

-- 1.1. PROFILES (Foydalanuvchilarning yagona profil jadvali: Tezkor + To'liq holat + Maxsus Hoshiya)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nickname TEXT NOT NULL,
    first_name TEXT,
    last_name TEXT,
    full_name TEXT,
    login_username TEXT,
    password_hash TEXT,
    institution TEXT,
    birth_year INTEGER,
    user_status TEXT DEFAULT 'Talaba',
    registration_status TEXT NOT NULL DEFAULT 'quick',
    special_frame TEXT NOT NULL DEFAULT 'none',
    email TEXT,
    google_id TEXT UNIQUE,
    avatar_url TEXT,
    avatar_storage_path TEXT,
    auth_provider TEXT NOT NULL DEFAULT 'anonymous',
    is_google_linked BOOLEAN NOT NULL DEFAULT FALSE,
    role TEXT NOT NULL DEFAULT 'user',
    created_quizzes_count INTEGER NOT NULL DEFAULT 0,
    participated_tests_count INTEGER NOT NULL DEFAULT 0,
    completed_tests_count INTEGER NOT NULL DEFAULT 0,
    total_score_earned INTEGER NOT NULL DEFAULT 0,
    test_coins INTEGER NOT NULL DEFAULT 0,
    login_count INTEGER NOT NULL DEFAULT 1,
    last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
    blocked_reason TEXT,
    blocked_at TIMESTAMPTZ,
    blocked_until TIMESTAMPTZ,
    blocked_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.2. ADMIN ROLES (Maxsus Admin kirish va huquqlarni serverda tekshirish jadvali)
CREATE TABLE IF NOT EXISTS public.admin_roles (
    user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    admin_username TEXT UNIQUE NOT NULL,
    admin_email TEXT UNIQUE NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT admin_roles_admin_username_check CHECK (admin_username IN ('NorjigitovAlimardon', 'Norjigitov_Alimardon'))
);

-- 1.3. ROLE CREDENTIALS (Developer va Admin maxsus server-side himoyalangan rollar jadvali)
CREATE TABLE IF NOT EXISTS public.role_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_type TEXT NOT NULL,
    identifier_username TEXT UNIQUE NOT NULL,
    secret_hash TEXT NOT NULL,
    assigned_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    assigned_email TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT role_credentials_role_type_check CHECK (role_type IN ('developer', 'admin'))
);

-- 1.4. QUIZZES (Online saqlangan testlar jadvali)
CREATE TABLE IF NOT EXISTS public.quizzes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    author_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    author_nickname TEXT NOT NULL DEFAULT 'Muallif',
    title TEXT NOT NULL,
    time_per_question INTEGER NOT NULL DEFAULT 20,
    shuffle_questions BOOLEAN NOT NULL DEFAULT FALSE,
    shuffle_options BOOLEAN NOT NULL DEFAULT FALSE,
    questions_count INTEGER NOT NULL DEFAULT 1,
    solo_plays_count INTEGER NOT NULL DEFAULT 0,
    multiplayer_plays_count INTEGER NOT NULL DEFAULT 0,
    is_online_shared BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT quizzes_time_per_question_check CHECK (time_per_question BETWEEN 5 AND 180)
);

-- 1.5. QUESTIONS (Test savollari jadvali)
CREATE TABLE IF NOT EXISTS public.questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quiz_id UUID REFERENCES public.quizzes(id) ON DELETE CASCADE NOT NULL,
    order_number INTEGER NOT NULL DEFAULT 1,
    question_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.6. OPTIONS (Javob variantlari jadvali — 2 tadan 10 tagacha)
CREATE TABLE IF NOT EXISTS public.options (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question_id UUID REFERENCES public.questions(id) ON DELETE CASCADE NOT NULL,
    option_text TEXT NOT NULL,
    is_correct BOOLEAN NOT NULL DEFAULT FALSE,
    order_index INTEGER NOT NULL DEFAULT 1
);

-- 1.7. ROOMS (Online test xonalari va 6 xonali dinamik kodlar jadvali)
CREATE TABLE IF NOT EXISTS public.rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pin_code VARCHAR(6) NOT NULL,
    quiz_id UUID REFERENCES public.quizzes(id) ON DELETE CASCADE NOT NULL,
    host_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    status TEXT NOT NULL DEFAULT 'LOBBY',
    current_question_index INTEGER NOT NULL DEFAULT 0,
    current_question_started_at TIMESTAMPTZ,
    paused_remaining_seconds INTEGER,
    pin_display_until TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '60 seconds'),
    pin_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 minutes'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ,
    CONSTRAINT rooms_status_check CHECK (status IN ('LOBBY', 'IN_PROGRESS', 'PAUSED', 'FINISHED', 'EXPIRED'))
);

-- 1.8. ROOM PARTICIPANTS (Online xona ishtirokchilari va ularning jonli natijalari)
CREATE TABLE IF NOT EXISTS public.room_participants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID REFERENCES public.rooms(id) ON DELETE CASCADE NOT NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    nickname_at_runtime TEXT NOT NULL,
    first_name_at_runtime TEXT,
    avatar_url_at_runtime TEXT,
    role_at_runtime TEXT NOT NULL DEFAULT 'user',
    special_frame_at_runtime TEXT NOT NULL DEFAULT 'none',
    total_score INTEGER NOT NULL DEFAULT 0,
    correct_count INTEGER NOT NULL DEFAULT 0,
    wrong_count INTEGER NOT NULL DEFAULT 0,
    unanswered_count INTEGER NOT NULL DEFAULT 0,
    total_time_ms INTEGER NOT NULL DEFAULT 0,
    answered_question_index INTEGER NOT NULL DEFAULT -1,
    answers_log JSONB NOT NULL DEFAULT '[]'::jsonb,
    final_rank INTEGER,
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    coins_rewarded BOOLEAN NOT NULL DEFAULT FALSE,
    test_coins_awarded INTEGER NOT NULL DEFAULT 0,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT room_participants_room_user_unique UNIQUE (room_id, user_id)
);

-- 1.9. TEST HISTORY (Foydalanuvchilarning test natijalari tarixi)
CREATE TABLE IF NOT EXISTS public.test_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    quiz_id UUID REFERENCES public.quizzes(id) ON DELETE SET NULL,
    room_id UUID REFERENCES public.rooms(id) ON DELETE SET NULL,
    quiz_title TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'SOLO',
    score INTEGER NOT NULL DEFAULT 0,
    correct_count INTEGER NOT NULL DEFAULT 0,
    wrong_count INTEGER NOT NULL DEFAULT 0,
    unanswered_count INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL DEFAULT 1,
    accuracy_percent INTEGER NOT NULL DEFAULT 0,
    duration_sec INTEGER NOT NULL DEFAULT 0,
    rank_position INTEGER,
    participants_count INTEGER,
    badge_label TEXT,
    test_coins_earned INTEGER NOT NULL DEFAULT 0,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT test_history_mode_check CHECK (mode IN ('SOLO', 'MULTI'))
);

-- ==========================================================================
-- 2. YANGI JADVALLAR (DO'STLAR, TESTGA TAKLIFLAR, BILDIRISHNOMALAR, BLOKLASH VA REKLAMA)
-- ==========================================================================

-- 2.1. FRIENDSHIPS (Do'stlar ro'yxati va Do'stlik takliflari jadvali)
CREATE TABLE IF NOT EXISTS public.friendships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    addressee_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT friendships_no_self CHECK (requester_id <> addressee_id),
    CONSTRAINT friendships_status_check CHECK (status IN ('pending', 'accepted', 'declined'))
);

-- 2.2. TEST INVITATIONS (Online test xonasiga do'stlarni taklif qilish jadvali)
CREATE TABLE IF NOT EXISTS public.test_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID REFERENCES public.rooms(id) ON DELETE CASCADE NOT NULL,
    sender_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    receiver_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    quiz_title TEXT NOT NULL,
    pin_code VARCHAR(6) NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    responded_at TIMESTAMPTZ,
    CONSTRAINT test_invitations_status_check CHECK (status IN ('pending', 'accepted', 'declined', 'expired')),
    CONSTRAINT test_invitations_room_receiver_unique UNIQUE (room_id, receiver_id)
);

-- 2.3. NOTIFICATIONS (To'liq bildirishnomalar tizimi jadvali)
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    sender_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    sender_nickname TEXT,
    sender_avatar_url TEXT,
    sender_role TEXT NOT NULL DEFAULT 'user',
    sender_frame TEXT NOT NULL DEFAULT 'none',
    notif_type TEXT NOT NULL,
    title TEXT NOT NULL,
    body_text TEXT NOT NULL,
    reference_id UUID,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT notifications_type_check CHECK (
        notif_type IN ('friend_request', 'friend_accepted', 'test_invite', 'admin_message', 'admin_ad', 'gift_frame', 'system_notice', 'support_ticket', 'support_reply', 'token_reward')
    )
);

-- 2.4. USER BLOCKS (Foydalanuvchilarni bloklash tarixi va faol bloklar jadvali)
CREATE TABLE IF NOT EXISTS public.user_blocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    blocked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL DEFAULT 30,
    blocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    blocked_until TIMESTAMPTZ NOT NULL,
    unblocked_early_at TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT user_blocks_duration_check CHECK (duration_minutes BETWEEN 30 AND 10080)
);

-- 2.5. BLOCK APPEALS (Bloklangan foydalanuvchilarning shikoyatlari va Admin javoblari)
CREATE TABLE IF NOT EXISTS public.block_appeals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    block_id UUID REFERENCES public.user_blocks(id) ON DELETE SET NULL,
    appeal_text TEXT NOT NULL,
    admin_reply TEXT,
    replied_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    is_read_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
    is_read_by_user BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    replied_at TIMESTAMPTZ,
    CONSTRAINT block_appeals_status_check CHECK (status IN ('pending', 'replied', 'resolved'))
);

-- 2.6. ADVERTISEMENTS (Admin reklama va e'lonlar tizimi hamda reklamalar tarixi)
CREATE TABLE IF NOT EXISTS public.advertisements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    author_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    content_text TEXT NOT NULL,
    link_url TEXT,
    image_url TEXT,
    storage_path TEXT,
    duration_days INTEGER NOT NULL DEFAULT 7,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT advertisements_duration_check CHECK (duration_days BETWEEN 1 AND 31)
);

-- 2.7. LOGIN HISTORY (Foydalanuvchilarning tizimga kirish vaqti va statistikasi)
CREATE TABLE IF NOT EXISTS public.login_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    login_type TEXT NOT NULL DEFAULT 'quick',
    logged_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.8. GIFTS (Foydalanuvchilarga yuborilgan maxsus profil ramkalari va sovg'alar jadvali)
CREATE TABLE IF NOT EXISTS public.gifts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    receiver_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    frame_id TEXT NOT NULL,
    frame_name TEXT NOT NULL DEFAULT 'Maxsus Profil Hoshiyasi',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT gifts_frame_id_check CHECK (frame_id IN ('royal_gold', 'emerald_glow', 'cyber_neon', 'diamond_star')),
    CONSTRAINT gifts_no_self_gift_check CHECK (sender_id IS NULL OR sender_id <> receiver_id)
);

-- ==========================================================================
-- 3. MAVJUD JADVALLARNI XAVFSIZ YANGILASH (MIGRATSIYA BLOKI — MA'LUMOT YO'QOTMASDAN)
-- ==========================================================================
DO $$
BEGIN
    ALTER TABLE public.profiles ALTER COLUMN email DROP NOT NULL;
    ALTER TABLE public.profiles ALTER COLUMN id SET DEFAULT gen_random_uuid();
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_id_fkey' AND conrelid = 'public.profiles'::regclass) THEN
        ALTER TABLE public.profiles DROP CONSTRAINT profiles_id_fkey;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'first_name') THEN
        ALTER TABLE public.profiles ADD COLUMN first_name TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'last_name') THEN
        ALTER TABLE public.profiles ADD COLUMN last_name TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'full_name') THEN
        ALTER TABLE public.profiles ADD COLUMN full_name TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'login_username') THEN
        ALTER TABLE public.profiles ADD COLUMN login_username TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'password_hash') THEN
        ALTER TABLE public.profiles ADD COLUMN password_hash TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'institution') THEN
        ALTER TABLE public.profiles ADD COLUMN institution TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'birth_year') THEN
        ALTER TABLE public.profiles ADD COLUMN birth_year INTEGER;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'user_status') THEN
        ALTER TABLE public.profiles ADD COLUMN user_status TEXT DEFAULT 'Talaba';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'registration_status') THEN
        ALTER TABLE public.profiles ADD COLUMN registration_status TEXT NOT NULL DEFAULT 'quick';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'special_frame') THEN
        ALTER TABLE public.profiles ADD COLUMN special_frame TEXT NOT NULL DEFAULT 'none';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'avatar_url') THEN
        ALTER TABLE public.profiles ADD COLUMN avatar_url TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'avatar_storage_path') THEN
        ALTER TABLE public.profiles ADD COLUMN avatar_storage_path TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'auth_provider') THEN
        ALTER TABLE public.profiles ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'anonymous';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'is_google_linked') THEN
        ALTER TABLE public.profiles ADD COLUMN is_google_linked BOOLEAN NOT NULL DEFAULT FALSE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role') THEN
        ALTER TABLE public.profiles ADD COLUMN role TEXT NOT NULL DEFAULT 'user';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'created_quizzes_count') THEN
        ALTER TABLE public.profiles ADD COLUMN created_quizzes_count INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'participated_tests_count') THEN
        ALTER TABLE public.profiles ADD COLUMN participated_tests_count INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'completed_tests_count') THEN
        ALTER TABLE public.profiles ADD COLUMN completed_tests_count INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'total_score_earned') THEN
        ALTER TABLE public.profiles ADD COLUMN total_score_earned INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'test_coins') THEN
        ALTER TABLE public.profiles ADD COLUMN test_coins INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'login_count') THEN
        ALTER TABLE public.profiles ADD COLUMN login_count INTEGER NOT NULL DEFAULT 1;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'last_login_at') THEN
        ALTER TABLE public.profiles ADD COLUMN last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'last_seen_at') THEN
        ALTER TABLE public.profiles ADD COLUMN last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
        UPDATE public.profiles SET last_seen_at = COALESCE(last_login_at, updated_at, created_at, NOW());
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'max_possible_score') THEN
        ALTER TABLE public.room_participants ADD COLUMN max_possible_score INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'test_history' AND column_name = 'max_score') THEN
        ALTER TABLE public.test_history ADD COLUMN max_score INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'is_blocked') THEN
        ALTER TABLE public.profiles ADD COLUMN is_blocked BOOLEAN NOT NULL DEFAULT FALSE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'blocked_reason') THEN
        ALTER TABLE public.profiles ADD COLUMN blocked_reason TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'blocked_at') THEN
        ALTER TABLE public.profiles ADD COLUMN blocked_at TIMESTAMPTZ;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'blocked_until') THEN
        ALTER TABLE public.profiles ADD COLUMN blocked_until TIMESTAMPTZ;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'blocked_by') THEN
        ALTER TABLE public.profiles ADD COLUMN blocked_by UUID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'updated_at') THEN
        ALTER TABLE public.profiles ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    END IF;

    UPDATE public.profiles
    SET registration_status = 'full'
    WHERE (is_google_linked = TRUE OR email IS NOT NULL OR login_username IS NOT NULL OR role IN ('admin', 'developer'))
      AND registration_status = 'quick';

    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_email_key' AND conrelid = 'public.profiles'::regclass) THEN
        ALTER TABLE public.profiles DROP CONSTRAINT profiles_email_key;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_role_check' AND conrelid = 'public.profiles'::regclass) THEN
        ALTER TABLE public.profiles DROP CONSTRAINT profiles_role_check;
    END IF;
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role IN ('user', 'developer', 'admin'));

    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_auth_provider_check' AND conrelid = 'public.profiles'::regclass) THEN
        ALTER TABLE public.profiles DROP CONSTRAINT profiles_auth_provider_check;
    END IF;
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_auth_provider_check CHECK (auth_provider IN ('anonymous', 'email', 'google', 'login'));

    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_registration_status_check' AND conrelid = 'public.profiles'::regclass) THEN
        ALTER TABLE public.profiles DROP CONSTRAINT profiles_registration_status_check;
    END IF;
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_registration_status_check CHECK (registration_status IN ('quick', 'full'));

    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_special_frame_check' AND conrelid = 'public.profiles'::regclass) THEN
        ALTER TABLE public.profiles DROP CONSTRAINT profiles_special_frame_check;
    END IF;
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_special_frame_check
        CHECK (special_frame IN ('none', 'royal_gold', 'emerald_glow', 'cyber_neon', 'diamond_star'));

    -- quizzes ustunlari
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'quizzes' AND column_name = 'author_nickname') THEN
        ALTER TABLE public.quizzes ADD COLUMN author_nickname TEXT NOT NULL DEFAULT 'Muallif';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'quizzes' AND column_name = 'questions_count') THEN
        ALTER TABLE public.quizzes ADD COLUMN questions_count INTEGER NOT NULL DEFAULT 1;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'quizzes' AND column_name = 'is_online_shared') THEN
        ALTER TABLE public.quizzes ADD COLUMN is_online_shared BOOLEAN NOT NULL DEFAULT TRUE;
    END IF;

    -- room_participants yangi ustunlari
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'first_name_at_runtime') THEN
        ALTER TABLE public.room_participants ADD COLUMN first_name_at_runtime TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'avatar_url_at_runtime') THEN
        ALTER TABLE public.room_participants ADD COLUMN avatar_url_at_runtime TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'role_at_runtime') THEN
        ALTER TABLE public.room_participants ADD COLUMN role_at_runtime TEXT NOT NULL DEFAULT 'user';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'special_frame_at_runtime') THEN
        ALTER TABLE public.room_participants ADD COLUMN special_frame_at_runtime TEXT NOT NULL DEFAULT 'none';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'correct_count') THEN
        ALTER TABLE public.room_participants ADD COLUMN correct_count INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'wrong_count') THEN
        ALTER TABLE public.room_participants ADD COLUMN wrong_count INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'unanswered_count') THEN
        ALTER TABLE public.room_participants ADD COLUMN unanswered_count INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'answered_question_index') THEN
        ALTER TABLE public.room_participants ADD COLUMN answered_question_index INTEGER NOT NULL DEFAULT -1;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'answers_log') THEN
        ALTER TABLE public.room_participants ADD COLUMN answers_log JSONB NOT NULL DEFAULT '[]'::jsonb;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'is_completed') THEN
        ALTER TABLE public.room_participants ADD COLUMN is_completed BOOLEAN NOT NULL DEFAULT FALSE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'coins_rewarded') THEN
        ALTER TABLE public.room_participants ADD COLUMN coins_rewarded BOOLEAN NOT NULL DEFAULT FALSE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'test_coins_awarded') THEN
        ALTER TABLE public.room_participants ADD COLUMN test_coins_awarded INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'room_participants' AND column_name = 'joined_at') THEN
        ALTER TABLE public.room_participants ADD COLUMN joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    END IF;

    -- test_history yangi ustunlari
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'test_history' AND column_name = 'correct_count') THEN
        ALTER TABLE public.test_history ADD COLUMN correct_count INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'test_history' AND column_name = 'wrong_count') THEN
        ALTER TABLE public.test_history ADD COLUMN wrong_count INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'test_history' AND column_name = 'unanswered_count') THEN
        ALTER TABLE public.test_history ADD COLUMN unanswered_count INTEGER NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'test_history' AND column_name = 'test_coins_earned') THEN
        ALTER TABLE public.test_history ADD COLUMN test_coins_earned INTEGER NOT NULL DEFAULT 0;
    END IF;

    -- admin_roles jadvalidagi ustunlar va cheklovlarni xavfsiz moslashtirish (mavjud yozuvlarni o'chirmasdan)
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'admin_roles' AND column_name = 'admin_username') THEN
        ALTER TABLE public.admin_roles ADD COLUMN admin_username TEXT DEFAULT 'NorjigitovAlimardon';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'admin_roles' AND column_name = 'admin_email') THEN
        ALTER TABLE public.admin_roles ADD COLUMN admin_email TEXT DEFAULT 'norjigitovabdumalik35@gmail.com';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'admin_roles' AND column_name = 'is_active') THEN
        ALTER TABLE public.admin_roles ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_roles_admin_username_check' AND conrelid = 'public.admin_roles'::regclass) THEN
        ALTER TABLE public.admin_roles DROP CONSTRAINT admin_roles_admin_username_check;
    END IF;
END $$;

-- Mavjud Supabase Studio'da yaratilgan Administrator yozuvini (UID o'zgartirmasdan va o'chirmasdan)
-- auth.users, public.profiles va public.admin_roles o'rtasida xavfsiz muvofiqlashtirish:
DO $$
DECLARE
    v_admin_uid UUID;
    v_admin_email TEXT := 'norjigitovabdumalik35@gmail.com';
BEGIN
    -- 1. Avval auth.users yoki admin_roles yoki profiles ichidan mavjud admin UID ni topamiz
    SELECT id INTO v_admin_uid
    FROM auth.users
    WHERE LOWER(email) = v_admin_email
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_admin_uid IS NULL THEN
        SELECT user_id INTO v_admin_uid
        FROM public.admin_roles
        WHERE is_active = TRUE
        LIMIT 1;
    END IF;

    IF v_admin_uid IS NULL THEN
        SELECT id INTO v_admin_uid
        FROM public.profiles
        WHERE role = 'admin'
        LIMIT 1;
    END IF;

    -- 2. Agar administrator UID mavjud bo'lsa, uni o'zgartirmasdan profiles va admin_roles ni sinxronlaymiz
    IF v_admin_uid IS NOT NULL AND EXISTS (SELECT 1 FROM auth.users WHERE id = v_admin_uid) THEN
        -- Boshqa (eski/noto'g'ri) satrda 'NorjigitovAlimardon' login_username qolib ketgan bo'lsa bo'shatamiz
        UPDATE public.profiles
        SET login_username = login_username || '_old'
        WHERE LOWER(login_username) = 'norjigitovalimardon'
          AND id <> v_admin_uid;

        INSERT INTO public.profiles (
            id, nickname, first_name, last_name, full_name, login_username,
            email, auth_provider, registration_status, role, special_frame, is_blocked
        ) VALUES (
            v_admin_uid, 'ALIMARDON', 'Alimardon', 'Norjigitov', 'Norjigitov Alimardon',
            'NorjigitovAlimardon', v_admin_email, 'email', 'full', 'admin', 'none', FALSE
        )
        ON CONFLICT (id) DO UPDATE
        SET role = 'admin',
            special_frame = 'none',
            registration_status = 'full',
            is_blocked = FALSE,
            email = COALESCE(NULLIF(public.profiles.email, ''), v_admin_email),
            login_username = COALESCE(NULLIF(public.profiles.login_username, ''), 'NorjigitovAlimardon'),
            nickname = COALESCE(NULLIF(public.profiles.nickname, ''), 'ALIMARDON'),
            updated_at = NOW();

        INSERT INTO public.admin_roles (user_id, admin_username, admin_email, is_active)
        VALUES (v_admin_uid, 'NorjigitovAlimardon', v_admin_email, TRUE)
        ON CONFLICT (user_id) DO UPDATE
        SET is_active = TRUE,
            admin_username = COALESCE(NULLIF(public.admin_roles.admin_username, ''), 'NorjigitovAlimardon'),
            admin_email = COALESCE(NULLIF(public.admin_roles.admin_email, ''), v_admin_email);
    END IF;
    -- 3. Agar auth.users jadvalida profili hali public.profiles ga tushmagan foydalanuvchilar bo'lsa, ularni xavfsiz tiklaymiz
    INSERT INTO public.profiles (
        id, nickname, full_name, email, auth_provider, registration_status, role, created_at, last_login_at
    )
    SELECT
        u.id,
        COALESCE(
            NULLIF(TRIM(u.raw_user_meta_data->>'nickname'), ''),
            NULLIF(TRIM(u.raw_user_meta_data->>'full_name'), ''),
            NULLIF(SPLIT_PART(COALESCE(u.email, ''), '@', 1), ''),
            'Foydalanuvchi_' || SUBSTRING(u.id::TEXT FROM 1 FOR 6)
        ),
        COALESCE(
            NULLIF(TRIM(u.raw_user_meta_data->>'full_name'), ''),
            NULLIF(TRIM(u.raw_user_meta_data->>'nickname'), ''),
            NULLIF(SPLIT_PART(COALESCE(u.email, ''), '@', 1), ''),
            'Foydalanuvchi'
        ),
        LOWER(NULLIF(TRIM(COALESCE(u.email, '')), '')),
        CASE WHEN u.email IS NOT NULL AND COALESCE(u.is_anonymous, FALSE) = FALSE THEN 'email' ELSE 'anonymous' END,
        CASE WHEN u.email IS NOT NULL AND COALESCE(u.is_anonymous, FALSE) = FALSE THEN 'full' ELSE 'quick' END,
        'user',
        COALESCE(u.created_at, NOW()),
        COALESCE(u.last_sign_in_at, NOW())
    FROM auth.users u
    WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
      AND (
          COALESCE(u.is_anonymous, FALSE) = FALSE
          OR NULLIF(TRIM(COALESCE(u.email, '')), '') IS NOT NULL
          OR NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'nickname', u.raw_user_meta_data->>'full_name', '')), '') IS NOT NULL
      )
    ON CONFLICT (id) DO NOTHING;

    -- Admin profilida hech qachon gift ramka bo'lmasligini ta'minlash
    UPDATE public.profiles
    SET special_frame = 'none'
    WHERE role = 'admin' AND special_frame <> 'none';
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Admin va auth.users sinxronlashda ogohlantirish: %', SQLERRM;
END $$;

-- ==========================================================================
-- 4. INDEKSLAR VA TAKRORLANMAS CHEKLOVLAR (INDEXES)
-- ==========================================================================
CREATE INDEX IF NOT EXISTS idx_profiles_created_at ON public.profiles(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_last_login_at ON public.profiles(last_login_at DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_last_seen_at ON public.profiles(last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_nickname_lower ON public.profiles(LOWER(nickname));
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_is_blocked ON public.profiles(is_blocked);
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles(LOWER(email)) WHERE email IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_login_username_unique
    ON public.profiles(LOWER(login_username))
    WHERE login_username IS NOT NULL AND TRIM(login_username) <> '';

-- Do'stlik takliflari ikki foydalanuvchi o'rtasida takrorlanmasligi uchun UNIQUE indeks
CREATE UNIQUE INDEX IF NOT EXISTS idx_friendships_pair_unique
    ON public.friendships(LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));

CREATE INDEX IF NOT EXISTS idx_friendships_requester ON public.friendships(requester_id, status);
CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON public.friendships(addressee_id, status);

CREATE INDEX IF NOT EXISTS idx_test_invitations_receiver ON public.test_invitations(receiver_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_test_invitations_room ON public.test_invitations(room_id, status);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_reference ON public.notifications(reference_id) WHERE reference_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_role_credentials_lookup
    ON public.role_credentials(LOWER(identifier_username), role_type)
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_quizzes_author_id ON public.quizzes(author_id);
CREATE INDEX IF NOT EXISTS idx_quizzes_created_at ON public.quizzes(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_questions_quiz_order ON public.questions(quiz_id, order_number);
CREATE INDEX IF NOT EXISTS idx_options_question_order ON public.options(question_id, order_index);

CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_active_pin_unique
    ON public.rooms(pin_code)
    WHERE status IN ('LOBBY', 'IN_PROGRESS', 'PAUSED');

CREATE INDEX IF NOT EXISTS idx_rooms_status_expires ON public.rooms(status, pin_expires_at);
CREATE INDEX IF NOT EXISTS idx_rooms_host_id ON public.rooms(host_id);

CREATE INDEX IF NOT EXISTS idx_room_participants_room_score
    ON public.room_participants(room_id, total_score DESC, total_time_ms ASC);
CREATE INDEX IF NOT EXISTS idx_room_participants_user_id
    ON public.room_participants(user_id);

CREATE INDEX IF NOT EXISTS idx_test_history_user_mode_date
    ON public.test_history(user_id, mode, completed_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_blocks_user_active
    ON public.user_blocks(user_id, is_active, blocked_until DESC);

CREATE INDEX IF NOT EXISTS idx_block_appeals_user_id
    ON public.block_appeals(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_block_appeals_unread_admin
    ON public.block_appeals(user_id, is_read_by_admin)
    WHERE is_read_by_admin = FALSE;

CREATE INDEX IF NOT EXISTS idx_advertisements_active_expires
    ON public.advertisements(is_active, expires_at DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_login_history_user_date
    ON public.login_history(user_id, logged_in_at DESC);

CREATE INDEX IF NOT EXISTS idx_gifts_receiver_active
    ON public.gifts(receiver_id, is_active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gifts_sender_date
    ON public.gifts(sender_id, created_at DESC);

-- ==========================================================================
-- 5. SUPABASE STORAGE BUCKETLARI ('avatars' va 'ads')
-- ==========================================================================
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES (
            'avatars',
            'avatars',
            TRUE,
            2097152,
            ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
        )
        ON CONFLICT (id) DO UPDATE
        SET public = TRUE,
            file_size_limit = 2097152,
            allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES (
            'ads',
            'ads',
            TRUE,
            5242880,
            ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
        )
        ON CONFLICT (id) DO UPDATE
        SET public = TRUE,
            file_size_limit = 5242880,
            allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Storage bucket yaratishda ogohlantirish: %', SQLERRM;
END $$;

-- ==========================================================================
-- 6. ASOSIY SERVER-SIDE FUNKSIYALAR VA XAVFSIZLIK MEXANIZMLARI (RPC)
-- ==========================================================================

-- 6.1. Profil obyektidan parol xeshini (password_hash) olib tashlab xavfsiz JSONB qaytaruvchi yordamchi funksiya
CREATE OR REPLACE FUNCTION public.sanitize_profile_json(p_prof public.profiles)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
    IF p_prof.id IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN to_jsonb(p_prof) - 'password_hash';
END;
$$;

-- 6.1.1. Foydalanuvchi UUID identifikatorini xavfsiz aniqlovchi funksiya:
-- Admin uchun faqat haqiqiy Supabase Auth (auth.uid()) sessiyasini talab qiladi;
-- Oddiy (tezkor) va To'liq (login+parol) foydalanuvchilar uchun auth.uid() yoki p_fallback_uid ni tekshiradi.
CREATE OR REPLACE FUNCTION public.resolve_user_id(p_fallback_uid UUID DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_is_target_admin BOOLEAN := FALSE;
BEGIN
    IF p_fallback_uid IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.profiles p
            LEFT JOIN public.admin_roles ar ON ar.user_id = p.id
            WHERE p.id = p_fallback_uid
              AND (p.role = 'admin' OR ar.is_active = TRUE)
        ) INTO v_is_target_admin;

        IF v_is_target_admin THEN
            IF v_auth_uid IS NOT NULL AND v_auth_uid = p_fallback_uid THEN
                RETURN v_auth_uid;
            ELSE
                RAISE EXCEPTION 'Ruxsat rad etildi: Administrator hisobi faqat haqiqiy Supabase Auth sessiyasi orqali tasdiqlanadi!';
            END IF;
        END IF;

        RETURN p_fallback_uid;
    END IF;

    IF v_auth_uid IS NOT NULL THEN
        RETURN v_auth_uid;
    END IF;

    RETURN NULL;
END;
$$;

-- 6.2. Admin ("ALIMARDON") huquqini server tomonda tekshiruvchi funksiya
-- Auth UID -> profiles.id (role = 'admin') VA admin_roles.user_id (is_active = true) orqali tekshiradi
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_exists BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        LEFT JOIN public.admin_roles ar ON ar.user_id = p.id
        WHERE p.id = v_uid
          AND (
              (p.role = 'admin' AND COALESCE(ar.is_active, TRUE) = TRUE)
              OR ar.is_active = TRUE
          )
    ) INTO v_exists;

    RETURN COALESCE(v_exists, FALSE);
END;
$$;

-- 6.2.1. Oddiy foydalanuvchi o'zining profiles.role qiymatini 'admin' qilib o'zgartira olmasligini
-- PostgreSQL Trigger darajasida kafolatlovchi himoya funksiyasi
CREATE OR REPLACE FUNCTION public.prevent_non_admin_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
    -- Admin profilida hech qachon sovg'a ramkasi bo'lmasligi shart
    IF NEW.role = 'admin' THEN
        NEW.special_frame := 'none';
    END IF;

    -- Agar chaqiruvchi postgres/service_role bo'lmasa va amaldagi foydalanuvchi admin bo'lmasa:
    IF current_user NOT IN ('postgres', 'supabase_admin', 'service_role') AND NOT public.is_admin() THEN
        IF TG_OP = 'INSERT' THEN
            IF NOT EXISTS (SELECT 1 FROM public.admin_roles ar WHERE ar.user_id = NEW.id AND ar.is_active = TRUE) THEN
                NEW.role := 'user';
                NEW.special_frame := 'none';
            END IF;
        ELSIF TG_OP = 'UPDATE' THEN
            IF NOT EXISTS (SELECT 1 FROM public.admin_roles ar WHERE ar.user_id = NEW.id AND ar.is_active = TRUE) THEN
                NEW.role := OLD.role;
                NEW.is_blocked := OLD.is_blocked;
                NEW.special_frame := OLD.special_frame;
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_non_admin_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_non_admin_escalation
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.prevent_non_admin_privilege_escalation();

-- 6.3. Developer (yoki Admin) huquqini server tomonda tekshiruvchi funksiya
CREATE OR REPLACE FUNCTION public.is_developer()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_dev BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RETURN FALSE;
    END IF;

    IF public.is_admin() THEN
        RETURN TRUE;
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = v_uid
          AND p.role = 'developer'
    ) INTO v_is_dev;

    RETURN COALESCE(v_is_dev, FALSE);
END;
$$;

-- 6.4. Foydalanuvchining bloklanganlik holatini serverda tekshirish va muddati o'tgan bo'lsa avtomatik ochish
CREATE OR REPLACE FUNCTION public.check_and_refresh_block_status(p_user_id UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_target_uid UUID := COALESCE(p_user_id, auth.uid());
    v_prof public.profiles;
BEGIN
    IF v_target_uid IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT * INTO v_prof FROM public.profiles WHERE id = v_target_uid;
    IF v_prof.id IS NULL THEN
        RETURN FALSE;
    END IF;

    IF v_prof.role = 'admin' THEN
        RETURN FALSE;
    END IF;

    IF v_prof.is_blocked THEN
        IF v_prof.blocked_until IS NOT NULL AND v_prof.blocked_until <= NOW() THEN
            UPDATE public.profiles
            SET is_blocked = FALSE,
                blocked_reason = NULL,
                blocked_at = NULL,
                blocked_until = NULL,
                blocked_by = NULL,
                updated_at = NOW()
            WHERE id = v_target_uid;

            UPDATE public.user_blocks
            SET is_active = FALSE
            WHERE user_id = v_target_uid AND is_active = TRUE;

            RETURN FALSE;
        END IF;
        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$$;

-- 6.5. AUTH.USERS TRIGGER: Har bir yangi sessiya uchun profil yaratish / yangilash
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_provider TEXT := 'anonymous';
    v_is_google BOOLEAN := FALSE;
    v_avatar TEXT := NULL;
    v_full_name TEXT := NULL;
    v_nickname TEXT := NULL;
    v_email TEXT := LOWER(TRIM(COALESCE(NEW.email, '')));
    v_target_role TEXT := 'user';
    v_reg_status TEXT := 'quick';
BEGIN
    IF v_email = '' THEN
        v_email := NULL;
    END IF;

    v_provider := COALESCE(NEW.raw_app_meta_data->>'provider', 'anonymous');
    IF v_provider = 'google' OR EXISTS (
        SELECT 1 FROM auth.identities i WHERE i.user_id = NEW.id AND i.provider = 'google'
    ) THEN
        v_provider := 'google';
        v_is_google := TRUE;
        v_reg_status := 'full';
    ELSIF v_email IS NOT NULL AND COALESCE(NEW.is_anonymous, FALSE) = FALSE THEN
        v_provider := 'email';
        v_reg_status := 'full';
    ELSE
        v_provider := 'anonymous';
    END IF;

    v_avatar := NULLIF(TRIM(COALESCE(
        NEW.raw_user_meta_data->>'avatar_url',
        NEW.raw_user_meta_data->>'picture',
        ''
    )), '');

    v_full_name := NULLIF(TRIM(COALESCE(
        NEW.raw_user_meta_data->>'full_name',
        NEW.raw_user_meta_data->>'name',
        NEW.raw_user_meta_data->>'nickname',
        ''
    )), '');

    -- Agar anonim sessiya bo'lsa va hech qanday ism/nickname/email berilmagan bo'lsa,
    -- bo'sh 'Ishtirokchi' qatorini avto-yaratmaymiz (foydalanuvchi ro'yxatdan o'tganda upsert_user_profile yoki complete_or_update_full_profile yaratadi)
    IF v_provider = 'anonymous'
       AND v_email IS NULL
       AND NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'nickname', '')), '') IS NULL
       AND v_full_name IS NULL
    THEN
        RETURN NEW;
    END IF;

    v_nickname := COALESCE(
        NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'nickname', '')), ''),
        v_full_name,
        CASE WHEN v_email IS NOT NULL THEN SPLIT_PART(v_email, '@', 1) ELSE 'Ishtirokchi' END
    );

    IF v_email IS NOT NULL THEN
        IF EXISTS (
            SELECT 1 FROM public.admin_roles ar
            WHERE LOWER(ar.admin_email) = v_email AND ar.is_active = TRUE
        ) THEN
            v_target_role := 'admin';
            v_reg_status := 'full';
        ELSIF EXISTS (
            SELECT 1 FROM public.role_credentials rc
            WHERE LOWER(COALESCE(rc.assigned_email, '')) = v_email
              AND rc.role_type = 'developer'
              AND rc.is_active = TRUE
        ) THEN
            v_target_role := 'developer';
            v_reg_status := 'full';
        END IF;
    END IF;

    INSERT INTO public.profiles (
        id, nickname, full_name, email, google_id, avatar_url,
        auth_provider, is_google_linked, role, registration_status, last_login_at, updated_at
    ) VALUES (
        NEW.id,
        v_nickname,
        COALESCE(v_full_name, v_nickname),
        v_email,
        CASE WHEN v_is_google THEN NEW.id::TEXT ELSE NULL END,
        v_avatar,
        v_provider,
        v_is_google,
        v_target_role,
        v_reg_status,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE
    SET email = COALESCE(v_email, public.profiles.email),
        full_name = COALESCE(public.profiles.full_name, v_full_name, public.profiles.nickname),
        avatar_url = COALESCE(public.profiles.avatar_url, v_avatar),
        role = CASE
            WHEN public.profiles.role IN ('admin', 'developer') THEN public.profiles.role
            ELSE v_target_role
        END,
        registration_status = CASE
            WHEN public.profiles.registration_status = 'full' THEN 'full'
            ELSE v_reg_status
        END,
        last_login_at = NOW(),
        updated_at = NOW();

    RETURN NEW;
EXCEPTION WHEN OTHERS THEN
    RETURN NEW;
END;
$$;

DO $$
BEGIN
    DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
    CREATE TRIGGER on_auth_user_created
    AFTER INSERT OR UPDATE ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'auth.users trigger o''rnatishda ogohlantirish: %', SQLERRM;
END $$;

-- ==========================================================================
-- 7. RO'YXATDAN O'TISH VA AUTENTIFIKATSIYA FUNKSIYALARI (1- VA 2-BOSQICH)
-- ==========================================================================

-- 7.1. Birinchi bosqich — Tezkor ro'yxatdan o'tish (barcha qurilmalarda bazaga yoziladi)
CREATE OR REPLACE FUNCTION public.upsert_user_profile(
    p_nickname TEXT,
    p_email TEXT DEFAULT NULL,
    p_google_id TEXT DEFAULT NULL,
    p_is_google_linked BOOLEAN DEFAULT FALSE,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id, gen_random_uuid());
    v_clean_nick TEXT := TRIM(COALESCE(p_nickname, ''));
    v_profile public.profiles;
    v_exists BOOLEAN := FALSE;
BEGIN

    IF v_clean_nick = '' THEN
        RAISE EXCEPTION 'Ism yoki nickname bo''sh bo''lishi mumkin emas!';
    END IF;

    IF LOWER(v_clean_nick) IN ('norjigitovalimardon', 'norjigitov_alimardon') AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ushbu login maxsus administrator tizimi uchun himoyalangan!';
    END IF;

    PERFORM public.check_and_refresh_block_status(v_uid);

    SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) INTO v_exists;

    INSERT INTO public.profiles (
        id, nickname, full_name, registration_status,
        auth_provider, login_count, last_login_at, updated_at
    ) VALUES (
        v_uid,
        v_clean_nick,
        v_clean_nick,
        'quick',
        'anonymous',
        1,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE
    SET nickname = v_clean_nick,
        full_name = CASE
            WHEN public.profiles.last_name IS NOT NULL AND public.profiles.last_name <> ''
                THEN COALESCE(public.profiles.first_name, v_clean_nick) || ' ' || public.profiles.last_name
            ELSE COALESCE(public.profiles.full_name, v_clean_nick)
        END,
        login_count = CASE WHEN NOT v_exists THEN 1 ELSE public.profiles.login_count + 1 END,
        last_login_at = NOW(),
        last_seen_at = NOW(),
        updated_at = NOW()
    RETURNING * INTO v_profile;

    INSERT INTO public.login_history (user_id, login_type, logged_in_at)
    VALUES (v_uid, v_profile.registration_status, NOW());

    DELETE FROM public.login_history
    WHERE id IN (
        SELECT id FROM public.login_history
        WHERE user_id = v_uid
        ORDER BY logged_in_at DESC
        OFFSET 30
    );

    RETURN public.sanitize_profile_json(v_profile);
END;
$$;

-- 7.2. Login takliflari va bandlik tekshiruvi
DROP FUNCTION IF EXISTS public.suggest_available_logins(TEXT, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.suggest_available_logins(TEXT, TEXT, INTEGER, UUID);

CREATE OR REPLACE FUNCTION public.suggest_available_logins(
    p_first_name TEXT,
    p_last_name TEXT,
    p_birth_year INTEGER,
    p_user_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_fn TEXT := REGEXP_REPLACE(TRIM(COALESCE(p_first_name, '')), '[^a-zA-Z0-9]', '', 'g');
    v_ln TEXT := REGEXP_REPLACE(TRIM(COALESCE(p_last_name, '')), '[^a-zA-Z0-9]', '', 'g');
    v_yr TEXT := CASE WHEN p_birth_year IS NOT NULL AND p_birth_year > 1900 THEN RIGHT(p_birth_year::TEXT, 2) ELSE '' END;
    v_candidates TEXT[] := ARRAY[]::TEXT[];
    v_available TEXT[] := ARRAY[]::TEXT[];
    v_cand TEXT;
    v_suffix INT := 1;
BEGIN
    IF v_fn = '' THEN
        RETURN jsonb_build_object('suggestions', '[]'::jsonb);
    END IF;

    IF v_ln <> '' THEN
        v_candidates := ARRAY[
            v_fn || v_ln,
            v_ln || v_fn,
            v_fn || '_' || v_ln,
            CASE WHEN v_yr <> '' THEN v_fn || '_' || v_yr ELSE v_fn || '_' || (FLOOR(10 + RANDOM() * 89)::INT)::TEXT END,
            CASE WHEN v_yr <> '' THEN v_fn || v_ln || v_yr ELSE v_ln || '_' || (FLOOR(10 + RANDOM() * 89)::INT)::TEXT END
        ];
    ELSE
        v_candidates := ARRAY[
            v_fn,
            CASE WHEN v_yr <> '' THEN v_fn || '_' || v_yr ELSE v_fn || '_20' END,
            v_fn || (FLOOR(100 + RANDOM() * 899)::INT)::TEXT,
            v_fn || '_uz'
        ];
    END IF;

    FOREACH v_cand IN ARRAY v_candidates
    LOOP
        IF LENGTH(v_cand) >= 3
           AND LOWER(v_cand) NOT IN ('norjigitovalimardon', 'norjigitov_alimardon')
           AND NOT (v_cand = ANY(v_available))
           AND NOT EXISTS (
               SELECT 1 FROM public.profiles p
               WHERE LOWER(p.login_username) = LOWER(v_cand)
                 AND (v_uid IS NULL OR p.id <> v_uid)
           )
        THEN
            v_available := array_append(v_available, v_cand);
        END IF;
        EXIT WHEN array_length(v_available, 1) >= 4;
    END LOOP;

    WHILE COALESCE(array_length(v_available, 1), 0) < 4 AND v_suffix < 50 LOOP
        v_cand := v_fn || '_' || (v_suffix + FLOOR(10 + RANDOM() * 90)::INT)::TEXT;
        IF NOT (v_cand = ANY(v_available)) AND NOT EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE LOWER(p.login_username) = LOWER(v_cand)
              AND (v_uid IS NULL OR p.id <> v_uid)
        ) THEN
            v_available := array_append(v_available, v_cand);
        END IF;
        v_suffix := v_suffix + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'suggestions', to_jsonb(v_available)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.suggest_available_logins(
    p_first_name TEXT,
    p_last_name TEXT DEFAULT '',
    p_birth_year INTEGER DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
    RETURN public.suggest_available_logins(p_first_name, p_last_name, p_birth_year, auth.uid());
END;
$$;

DROP FUNCTION IF EXISTS public.check_login_availability(TEXT);
DROP FUNCTION IF EXISTS public.check_login_availability(TEXT, UUID);

CREATE OR REPLACE FUNCTION public.check_login_availability(
    p_login TEXT,
    p_user_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_clean TEXT := TRIM(COALESCE(p_login, ''));
    v_taken BOOLEAN := FALSE;
BEGIN
    IF LENGTH(v_clean) < 3 THEN
        RETURN jsonb_build_object('available', FALSE, 'reason', 'Login kamida 3 ta belgidan iborat bo''lishi kerak');
    END IF;

    IF LOWER(v_clean) IN ('norjigitovalimardon', 'norjigitov_alimardon') AND NOT public.is_admin() THEN
        RETURN jsonb_build_object('available', FALSE, 'reason', 'Ushbu login administrator uchun himoyalangan');
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE LOWER(p.login_username) = LOWER(v_clean)
          AND (v_uid IS NULL OR p.id <> v_uid)
    ) INTO v_taken;

    RETURN jsonb_build_object(
        'available', NOT v_taken,
        'login', v_clean,
        'reason', CASE WHEN v_taken THEN 'Ushbu login allaqachon band qilingan' ELSE 'Login bo''sh' END
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.check_login_availability(
    p_login TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
    RETURN public.check_login_availability(p_login, auth.uid());
END;
$$;

-- 7.4. Ikkinchi bosqich — To'liq ro'yxatdan o'tish va Profilni to'liq yangilash
-- Avvalgi profil ID, test natijalari, statistika va do'stlar 100% saqlanib qoladi!
CREATE OR REPLACE FUNCTION public.complete_or_update_full_profile(
    p_first_name TEXT,
    p_last_name TEXT,
    p_institution TEXT,
    p_birth_year INTEGER,
    p_user_status TEXT,
    p_login_username TEXT,
    p_password TEXT DEFAULT NULL,
    p_nickname TEXT DEFAULT NULL,
    p_avatar_url TEXT DEFAULT NULL,
    p_avatar_storage_path TEXT DEFAULT NULL,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id, gen_random_uuid());
    v_fn TEXT := TRIM(COALESCE(p_first_name, ''));
    v_ln TEXT := TRIM(COALESCE(p_last_name, ''));
    v_inst TEXT := TRIM(COALESCE(p_institution, ''));
    v_status TEXT := TRIM(COALESCE(p_user_status, 'Talaba'));
    v_login TEXT := TRIM(COALESCE(p_login_username, ''));
    v_nick TEXT := TRIM(COALESCE(p_nickname, ''));
    v_existing public.profiles;
    v_updated public.profiles;
BEGIN

    IF public.check_and_refresh_block_status(v_uid) THEN
        RAISE EXCEPTION 'Sizning profilingiz administrator tomonidan vaqtincha bloklangan!';
    END IF;

    SELECT * INTO v_existing FROM public.profiles WHERE id = v_uid;

    IF v_fn = '' THEN
        RAISE EXCEPTION 'Iltimos, ismingizni kiriting!';
    END IF;
    IF v_ln = '' THEN
        RAISE EXCEPTION 'Iltimos, familiyangizni kiriting!';
    END IF;
    IF v_inst = '' THEN
        RAISE EXCEPTION 'Iltimos, ta''lim muassasangizni kiriting!';
    END IF;
    IF p_birth_year IS NULL OR p_birth_year < 1940 OR p_birth_year > EXTRACT(YEAR FROM NOW())::INT THEN
        RAISE EXCEPTION 'Iltimos, tug''ilgan yilingizni to''g''ri kiriting!';
    END IF;
    IF LENGTH(v_login) < 3 THEN
        RAISE EXCEPTION 'Login kamida 3 ta belgidan iborat bo''lishi kerak!';
    END IF;

    IF LOWER(v_login) IN ('norjigitovalimardon', 'norjigitov_alimardon') AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ushbu login administrator uchun himoyalangan!';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE LOWER(p.login_username) = LOWER(v_login)
          AND p.id <> v_uid
    ) THEN
        RAISE EXCEPTION 'Ushbu login ("%") allaqachon boshqa foydalanuvchi tomonidan band qilingan!', v_login;
    END IF;

    IF (v_existing.id IS NULL OR v_existing.password_hash IS NULL)
       AND (p_password IS NULL OR LENGTH(p_password) < 4)
       AND NOT public.is_admin()
    THEN
        RAISE EXCEPTION 'Iltimos, tizimga qayta kirish uchun parol yarating (kamida 4 ta belgi)!';
    END IF;

    IF v_nick = '' THEN
        v_nick := COALESCE(v_existing.nickname, v_fn);
    END IF;

    INSERT INTO public.profiles (
        id, nickname, first_name, last_name, full_name,
        institution, birth_year, user_status,
        login_username, password_hash,
        registration_status, auth_provider,
        avatar_url, avatar_storage_path,
        last_login_at, updated_at
    ) VALUES (
        v_uid,
        v_nick,
        v_fn,
        v_ln,
        TRIM(v_fn || ' ' || v_ln),
        v_inst,
        p_birth_year,
        v_status,
        v_login,
        CASE WHEN p_password IS NOT NULL AND p_password <> '' THEN crypt(p_password, gen_salt('bf')) ELSE NULL END,
        'full',
        'login',
        p_avatar_url,
        p_avatar_storage_path,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE
    SET nickname = v_nick,
        first_name = v_fn,
        last_name = v_ln,
        full_name = TRIM(v_fn || ' ' || v_ln),
        institution = v_inst,
        birth_year = p_birth_year,
        user_status = v_status,
        login_username = v_login,
        password_hash = CASE
            WHEN p_password IS NOT NULL AND p_password <> '' THEN crypt(p_password, gen_salt('bf'))
            ELSE public.profiles.password_hash
        END,
        registration_status = 'full',
        auth_provider = CASE
            WHEN public.profiles.auth_provider = 'anonymous' THEN 'login'
            ELSE public.profiles.auth_provider
        END,
        avatar_url = CASE
            WHEN p_avatar_url = '__REMOVE__' THEN NULL
            WHEN p_avatar_url IS NOT NULL THEN p_avatar_url
            ELSE public.profiles.avatar_url
        END,
        avatar_storage_path = CASE
            WHEN p_avatar_url = '__REMOVE__' THEN NULL
            WHEN p_avatar_storage_path IS NOT NULL THEN p_avatar_storage_path
            ELSE public.profiles.avatar_storage_path
        END,
        updated_at = NOW()
    RETURNING * INTO v_updated;

    RETURN public.sanitize_profile_json(v_updated);
END;
$$;

-- 7.5. Login va parol orqali tizimga qayta kirish
CREATE OR REPLACE FUNCTION public.authenticate_with_login_password(
    p_login TEXT,
    p_password TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_clean_login TEXT := TRIM(COALESCE(p_login, ''));
    v_target public.profiles;
    v_quizzes JSONB := '[]'::jsonb;
    v_history JSONB := '[]'::jsonb;
BEGIN
    IF v_clean_login = '' OR COALESCE(p_password, '') = '' THEN
        RAISE EXCEPTION 'Login va parolni kiriting!';
    END IF;

    SELECT * INTO v_target
    FROM public.profiles p
    WHERE LOWER(p.login_username) = LOWER(v_clean_login)
       OR LOWER(p.nickname) = LOWER(v_clean_login)
    ORDER BY (CASE WHEN LOWER(p.login_username) = LOWER(v_clean_login) THEN 0 ELSE 1 END), p.created_at ASC
    LIMIT 1;

    IF v_target.id IS NULL OR v_target.password_hash IS NULL THEN
        RAISE EXCEPTION 'Bunday login topilmadi yoki parol o''rnatilmagan!';
    END IF;

    IF v_target.password_hash <> crypt(p_password, v_target.password_hash) THEN
        RAISE EXCEPTION 'Login yoki parol noto''g''ri!';
    END IF;

    PERFORM public.check_and_refresh_block_status(v_target.id);

    UPDATE public.profiles
    SET login_count = login_count + 1,
        last_login_at = NOW(),
        last_seen_at = NOW(),
        updated_at = NOW()
    WHERE id = v_target.id
    RETURNING * INTO v_target;

    INSERT INTO public.login_history (user_id, login_type, logged_in_at)
    VALUES (v_target.id, 'login_password', NOW());

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', q.id,
            'author_id', q.author_id,
            'author_nickname', q.author_nickname,
            'title', q.title,
            'time_per_question', q.time_per_question,
            'shuffle_questions', q.shuffle_questions,
            'shuffle_options', q.shuffle_options,
            'solo_plays_count', q.solo_plays_count,
            'multiplayer_plays_count', q.multiplayer_plays_count,
            'created_at', q.created_at,
            'questions', COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', qs.id,
                        'order_number', qs.order_number,
                        'question_text', qs.question_text,
                        'options', COALESCE((
                            SELECT jsonb_agg(
                                jsonb_build_object(
                                    'id', o.id,
                                    'text', o.option_text,
                                    'is_correct', o.is_correct,
                                    'order_index', o.order_index
                                ) ORDER BY o.order_index ASC
                            ) FROM public.options o WHERE o.question_id = qs.id
                        ), '[]'::jsonb)
                    ) ORDER BY qs.order_number ASC
                ) FROM public.questions qs WHERE qs.quiz_id = q.id
            ), '[]'::jsonb)
        ) ORDER BY q.created_at DESC
    ), '[]'::jsonb)
    INTO v_quizzes
    FROM public.quizzes q
    WHERE q.author_id = v_target.id;

    SELECT COALESCE(jsonb_agg(row_to_json(th) ORDER BY th.completed_at DESC), '[]'::jsonb)
    INTO v_history
    FROM public.test_history th
    WHERE th.user_id = v_target.id;

    RETURN jsonb_build_object(
        'profile', public.sanitize_profile_json(v_target),
        'quizzes', v_quizzes,
        'history', v_history
    );
END;
$$;

-- 7.6. Profil rasmini yangilash yoki o'chirish
CREATE OR REPLACE FUNCTION public.update_profile_avatar(
    p_avatar_url TEXT DEFAULT NULL,
    p_storage_path TEXT DEFAULT NULL,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_old_path TEXT;
    v_updated public.profiles;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    SELECT avatar_storage_path INTO v_old_path FROM public.profiles WHERE id = v_uid;

    UPDATE public.profiles
    SET avatar_url = p_avatar_url,
        avatar_storage_path = p_storage_path,
        updated_at = NOW()
    WHERE id = v_uid
    RETURNING * INTO v_updated;

    RETURN jsonb_build_object(
        'old_storage_path', v_old_path,
        'profile', public.sanitize_profile_json(v_updated)
    );
END;
$$;

-- 7.6.1. Profil bo'limida foydalanuvchi username (login_username) maydonini alohida tahrirlash va saqlash
-- Foydalanuvchining asosiy UUID si, do'stlari va test tarixi 100% saqlanib qoladi!
CREATE OR REPLACE FUNCTION public.update_user_login_username(
    p_new_username TEXT,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_clean TEXT := TRIM(COALESCE(p_new_username, ''));
    v_existing public.profiles;
    v_updated public.profiles;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    IF public.check_and_refresh_block_status(v_uid) THEN
        RAISE EXCEPTION 'Sizning profilingiz vaqtincha bloklangan!';
    END IF;

    IF LENGTH(v_clean) < 3 THEN
        RAISE EXCEPTION 'Username (login) kamida 3 ta belgidan iborat bo''lishi kerak!';
    END IF;

    IF v_clean !~ '^[A-Za-z0-9_.-]+$' THEN
        RAISE EXCEPTION 'Username faqat lotin harflari, raqamlar va (_, ., -) belgilaridan iborat bo''lishi mumkin!';
    END IF;

    SELECT * INTO v_existing FROM public.profiles WHERE id = v_uid;
    IF v_existing.id IS NULL THEN
        RAISE EXCEPTION 'Foydalanuvchi profili bazada topilmadi!';
    END IF;

    IF LOWER(v_clean) IN ('norjigitovalimardon', 'norjigitov_alimardon') AND v_existing.role <> 'admin' AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ushbu username administrator uchun himoyalangan!';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE LOWER(p.login_username) = LOWER(v_clean)
          AND p.id <> v_uid
    ) THEN
        RAISE EXCEPTION 'Ushbu username ("%") allaqachon boshqa foydalanuvchi tomonidan band qilingan!', v_clean;
    END IF;

    UPDATE public.profiles
    SET login_username = v_clean,
        updated_at = NOW()
    WHERE id = v_uid
    RETURNING * INTO v_updated;

    RETURN public.sanitize_profile_json(v_updated);
END;
$$;

-- 7.7. Foydalanuvchi profilini serverdan yagona manba sifatida olish (barcha qurilmalarda sinxronlash uchun)
CREATE OR REPLACE FUNCTION public.get_my_profile_rpc(
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_prof public.profiles;
BEGIN
    IF v_uid IS NULL THEN
        RETURN NULL;
    END IF;
    PERFORM public.check_and_refresh_block_status(v_uid);
    SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
    IF v_prof.id IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN public.sanitize_profile_json(v_prof);
END;
$$;

-- 7.8. To'liq ro'yxatdan o'tgan foydalanuvchi (yoki Admin) testini savol va variantlari bilan atomik tarzda serverga saqlash
CREATE OR REPLACE FUNCTION public.save_full_quiz_rpc(
    p_user_id UUID,
    p_quiz_id UUID DEFAULT NULL,
    p_title TEXT DEFAULT '',
    p_time_per_question INTEGER DEFAULT 20,
    p_shuffle_questions BOOLEAN DEFAULT FALSE,
    p_shuffle_options BOOLEAN DEFAULT FALSE,
    p_questions JSONB DEFAULT '[]'::jsonb
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_prof public.profiles;
    v_clean_title TEXT := TRIM(COALESCE(p_title, ''));
    v_timer INTEGER := LEAST(GREATEST(COALESCE(p_time_per_question, 20), 5), 100);
    v_q_count INTEGER := COALESCE(jsonb_array_length(COALESCE(p_questions, '[]'::jsonb)), 0);
    v_saved_quiz public.quizzes;
    v_q_item JSONB;
    v_opt_item JSONB;
    v_q_idx INTEGER := 0;
    v_opt_idx INTEGER := 0;
    v_new_q_id UUID;
    v_author_nick TEXT;
    v_full_questions JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Testni saqlash uchun avval tizimga kiring!';
    END IF;

    IF public.check_and_refresh_block_status(v_uid) THEN
        RAISE EXCEPTION 'Sizning profilingiz vaqtincha bloklangan!';
    END IF;

    SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
    IF v_prof.id IS NULL THEN
        RAISE EXCEPTION 'Foydalanuvchi profili bazada topilmadi!';
    END IF;

    IF v_prof.registration_status <> 'full' AND v_prof.role NOT IN ('admin', 'developer') AND COALESCE(v_prof.login_username, '') = '' THEN
        RAISE EXCEPTION 'Test yaratish uchun profilingizni to''liq ro''yxatdan o''tkazing!';
    END IF;

    IF v_clean_title = '' THEN
        RAISE EXCEPTION 'Iltimos, test sarlavhasini kiriting!';
    END IF;

    IF v_q_count < 1 THEN
        RAISE EXCEPTION 'Testda kamida 1 ta savol bo''lishi shart!';
    END IF;

    v_author_nick := COALESCE(NULLIF(TRIM(v_prof.nickname), ''), NULLIF(TRIM(v_prof.full_name), ''), NULLIF(TRIM(v_prof.first_name), ''), 'Muallif');

    IF p_quiz_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.quizzes WHERE id = p_quiz_id) THEN
        UPDATE public.quizzes
        SET title = v_clean_title,
            author_nickname = v_author_nick,
            time_per_question = v_timer,
            shuffle_questions = COALESCE(p_shuffle_questions, FALSE),
            shuffle_options = COALESCE(p_shuffle_options, FALSE),
            questions_count = v_q_count,
            is_online_shared = TRUE,
            updated_at = NOW()
        WHERE id = p_quiz_id AND (author_id = v_uid OR public.is_admin())
        RETURNING * INTO v_saved_quiz;

        IF v_saved_quiz.id IS NULL THEN
            RAISE EXCEPTION 'Ushbu testni tahrirlash huquqiga ega emassiz!';
        END IF;

        DELETE FROM public.questions WHERE quiz_id = v_saved_quiz.id;
    ELSE
        INSERT INTO public.quizzes (
            author_id, author_nickname, title, time_per_question,
            shuffle_questions, shuffle_options, questions_count, is_online_shared
        ) VALUES (
            v_uid, v_author_nick, v_clean_title, v_timer,
            COALESCE(p_shuffle_questions, FALSE), COALESCE(p_shuffle_options, FALSE), v_q_count, TRUE
        ) RETURNING * INTO v_saved_quiz;
    END IF;

    FOR v_q_item IN SELECT * FROM jsonb_array_elements(p_questions)
    LOOP
        v_q_idx := v_q_idx + 1;
        INSERT INTO public.questions (quiz_id, order_number, question_text)
        VALUES (
            v_saved_quiz.id,
            v_q_idx,
            COALESCE(v_q_item->>'question_text', '')
        ) RETURNING id INTO v_new_q_id;

        v_opt_idx := 0;
        FOR v_opt_item IN SELECT * FROM jsonb_array_elements(COALESCE(v_q_item->'options', '[]'::jsonb))
        LOOP
            v_opt_idx := v_opt_idx + 1;
            INSERT INTO public.options (question_id, option_text, is_correct, order_index)
            VALUES (
                v_new_q_id,
                COALESCE(v_opt_item->>'text', v_opt_item->>'option_text', ''),
                COALESCE((v_opt_item->>'is_correct')::BOOLEAN, FALSE),
                v_opt_idx
            );
        END LOOP;
    END LOOP;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', qs.id,
            'order_number', qs.order_number,
            'question_text', qs.question_text,
            'options', COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', o.id,
                        'text', o.option_text,
                        'is_correct', o.is_correct,
                        'order_index', o.order_index
                    ) ORDER BY o.order_index ASC
                ) FROM public.options o WHERE o.question_id = qs.id
            ), '[]'::jsonb)
        ) ORDER BY qs.order_number ASC
    ), '[]'::jsonb)
    INTO v_full_questions
    FROM public.questions qs
    WHERE qs.quiz_id = v_saved_quiz.id;

    RETURN jsonb_build_object(
        'quiz', to_jsonb(v_saved_quiz),
        'questions', v_full_questions
    );
END;
$$;

-- 7.9. Testni serverdan xavfsiz o'chirish
CREATE OR REPLACE FUNCTION public.delete_quiz_rpc(
    p_user_id UUID,
    p_quiz_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
BEGIN
    IF v_uid IS NULL OR p_quiz_id IS NULL THEN
        RETURN jsonb_build_object('deleted', FALSE);
    END IF;

    DELETE FROM public.quizzes
    WHERE id = p_quiz_id AND (author_id = v_uid OR public.is_admin());

    RETURN jsonb_build_object('deleted', TRUE);
END;
$$;

-- 7.10. Foydalanuvchining barcha testlarini savol va variantlari bilan serverdan yuklash
CREATE OR REPLACE FUNCTION public.get_user_quizzes_rpc(
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_list JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RETURN '[]'::jsonb;
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', q.id,
            'author_id', q.author_id,
            'author_nickname', q.author_nickname,
            'title', q.title,
            'time_per_question', q.time_per_question,
            'shuffle_questions', q.shuffle_questions,
            'shuffle_options', q.shuffle_options,
            'solo_plays_count', q.solo_plays_count,
            'multiplayer_plays_count', q.multiplayer_plays_count,
            'created_at', q.created_at,
            'questions', COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', qs.id,
                        'order_number', qs.order_number,
                        'question_text', qs.question_text,
                        'options', COALESCE((
                            SELECT jsonb_agg(
                                jsonb_build_object(
                                    'id', o.id,
                                    'text', o.option_text,
                                    'is_correct', o.is_correct,
                                    'order_index', o.order_index
                                ) ORDER BY o.order_index ASC
                            ) FROM public.options o WHERE o.question_id = qs.id
                        ), '[]'::jsonb)
                    ) ORDER BY qs.order_number ASC
                ) FROM public.questions qs WHERE qs.quiz_id = q.id
            ), '[]'::jsonb)
        ) ORDER BY q.created_at DESC
    ), '[]'::jsonb)
    INTO v_list
    FROM public.quizzes q
    WHERE q.author_id = v_uid;

    RETURN v_list;
END;
$$;

-- ==========================================================================
-- 8. DO'STLAR TIZIMI, ONLINE TESTGA TAKLIF QILISH VA BILDIRISHNOMALAR (RPC)
-- ==========================================================================

-- 8.1. Nickname bo'yicha foydalanuvchilarni qidirish (Do'st qo'shish uchun)
CREATE OR REPLACE FUNCTION public.search_users_by_nickname(
    p_query TEXT DEFAULT '',
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_q TEXT := '%' || LOWER(TRIM(COALESCE(p_query, ''))) || '%';
    v_results JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(r)), '[]'::jsonb)
    INTO v_results
    FROM (
        SELECT
            p.id,
            p.nickname,
            COALESCE(p.first_name, p.nickname) AS first_name,
            p.avatar_url,
            p.role,
            CASE WHEN p.role = 'admin' THEN 'none' ELSE COALESCE(p.special_frame, 'none') END AS special_frame,
            COALESCE(p.user_status, 'Talaba') AS user_status,
            COALESCE(p.institution, '') AS institution,
            p.participated_tests_count,
            p.created_quizzes_count,
            p.total_score_earned,
            COALESCE((
                SELECT CASE
                    WHEN f.status = 'accepted' THEN 'friends'
                    WHEN f.status = 'pending' AND f.requester_id = v_uid THEN 'pending_sent'
                    WHEN f.status = 'pending' AND f.addressee_id = v_uid THEN 'pending_received'
                    ELSE 'none'
                END
                FROM public.friendships f
                WHERE (f.requester_id = v_uid AND f.addressee_id = p.id)
                   OR (f.requester_id = p.id AND f.addressee_id = v_uid)
                LIMIT 1
            ), 'none') AS friendship_status
        FROM public.profiles p
        WHERE p.id <> v_uid
          AND (
              TRIM(COALESCE(p_query, '')) = ''
              OR LOWER(p.nickname) LIKE v_q
              OR LOWER(COALESCE(p.first_name, '')) LIKE v_q
              OR LOWER(COALESCE(p.login_username, '')) LIKE v_q
          )
        ORDER BY
            CASE WHEN p.role = 'admin' THEN 0 ELSE 1 END,
            p.last_login_at DESC NULLS LAST
        LIMIT 25
    ) r;

    RETURN v_results;
END;
$$;

-- 8.2. Boshqa foydalanuvchining ommaviy profilini ko'rish
DROP FUNCTION IF EXISTS public.get_public_user_profile(UUID);
DROP FUNCTION IF EXISTS public.get_public_user_profile(UUID, UUID);

CREATE OR REPLACE FUNCTION public.get_public_user_profile(
    p_target_user_id UUID,
    p_user_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_prof public.profiles;
    v_f_status TEXT := 'none';
    v_f_id UUID := NULL;
BEGIN
    SELECT * INTO v_prof FROM public.profiles WHERE id = p_target_user_id;
    IF v_prof.id IS NULL THEN
        RAISE EXCEPTION 'Foydalanuvchi profili topilmadi!';
    END IF;

    IF v_uid IS NOT NULL AND v_uid <> p_target_user_id THEN
        SELECT
            f.id,
            CASE
                WHEN f.status = 'accepted' THEN 'friends'
                WHEN f.status = 'pending' AND f.requester_id = v_uid THEN 'pending_sent'
                WHEN f.status = 'pending' AND f.addressee_id = v_uid THEN 'pending_received'
                ELSE 'none'
            END
        INTO v_f_id, v_f_status
        FROM public.friendships f
        WHERE (f.requester_id = v_uid AND f.addressee_id = p_target_user_id)
           OR (f.requester_id = p_target_user_id AND f.addressee_id = v_uid)
        LIMIT 1;
    END IF;

    RETURN jsonb_build_object(
        'id', v_prof.id,
        'nickname', v_prof.nickname,
        'first_name', COALESCE(v_prof.first_name, v_prof.nickname),
        'avatar_url', v_prof.avatar_url,
        'role', v_prof.role,
        'special_frame', CASE WHEN v_prof.role = 'admin' THEN 'none' ELSE COALESCE(v_prof.special_frame, 'none') END,
        'user_status', COALESCE(v_prof.user_status, 'Talaba'),
        'institution', COALESCE(v_prof.institution, ''),
        'registration_status', v_prof.registration_status,
        'participated_tests_count', v_prof.participated_tests_count,
        'created_quizzes_count', v_prof.created_quizzes_count,
        'completed_tests_count', v_prof.completed_tests_count,
        'total_score_earned', v_prof.total_score_earned,
        'test_coins', COALESCE(v_prof.test_coins, 0),
        'friendship_id', v_f_id,
        'friendship_status', COALESCE(v_f_status, 'none')
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_public_user_profile(
    p_target_user_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
    RETURN public.get_public_user_profile(p_target_user_id, auth.uid());
END;
$$;

-- 8.3. Do'stlik taklifi yuborish (Takroriy taklifdan 100% himoyalangan)
CREATE OR REPLACE FUNCTION public.send_friend_request(
    p_target_user_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_me public.profiles;
    v_target public.profiles;
    v_existing public.friendships;
    v_saved public.friendships;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    IF v_uid = p_target_user_id THEN
        RAISE EXCEPTION 'O''zingizga do''stlik taklifi yubora olmaysiz!';
    END IF;

    IF public.check_and_refresh_block_status(v_uid) THEN
        RAISE EXCEPTION 'Profilingiz vaqtincha bloklangan!';
    END IF;

    SELECT * INTO v_me FROM public.profiles WHERE id = v_uid;
    SELECT * INTO v_target FROM public.profiles WHERE id = p_target_user_id;

    IF v_target.id IS NULL THEN
        RAISE EXCEPTION 'Foydalanuvchi topilmadi!';
    END IF;

    SELECT * INTO v_existing
    FROM public.friendships f
    WHERE (f.requester_id = v_uid AND f.addressee_id = p_target_user_id)
       OR (f.requester_id = p_target_user_id AND f.addressee_id = v_uid)
    LIMIT 1;

    IF v_existing.id IS NOT NULL THEN
        IF v_existing.status = 'accepted' THEN
            RAISE EXCEPTION 'Siz ushbu foydalanuvchi bilan allaqachon do''stsiz!';
        ELSIF v_existing.status = 'pending' AND v_existing.requester_id = v_uid THEN
            RAISE EXCEPTION 'Ushbu foydalanuvchiga do''stlik taklifi allaqachon yuborilgan!';
        ELSIF v_existing.status = 'pending' AND v_existing.addressee_id = v_uid THEN
            -- Agar qarshi tomon allaqachon taklif yuborgan bo'lsa, darhol do'stlikni qabul qilamiz
            UPDATE public.friendships
            SET status = 'accepted',
                updated_at = NOW()
            WHERE id = v_existing.id
            RETURNING * INTO v_saved;

            INSERT INTO public.notifications (
                user_id, sender_id, sender_nickname, sender_avatar_url, sender_role, sender_frame,
                notif_type, title, body_text, reference_id, payload
            ) VALUES (
                p_target_user_id, v_uid, v_me.nickname, v_me.avatar_url, v_me.role, COALESCE(v_me.special_frame, 'none'),
                'friend_accepted',
                'Do''stlik qabul qilindi!',
                v_me.nickname || ' sizning do''stlik taklifingizni qabul qildi.',
                v_saved.id,
                jsonb_build_object('friendship_id', v_saved.id, 'action_status', 'accepted')
            );

            RETURN jsonb_build_object('status', 'accepted', 'friendship', to_jsonb(v_saved));
        ELSE
            -- Avval rad etilgan ('declined') bo'lsa, qayta pending qilamiz
            UPDATE public.friendships
            SET requester_id = v_uid,
                addressee_id = p_target_user_id,
                status = 'pending',
                updated_at = NOW()
            WHERE id = v_existing.id
            RETURNING * INTO v_saved;
        END IF;
    ELSE
        INSERT INTO public.friendships (requester_id, addressee_id, status)
        VALUES (v_uid, p_target_user_id, 'pending')
        RETURNING * INTO v_saved;
    END IF;

    -- Qabul qiluvchiga takrorlanmas bildirishnoma yuborish
    DELETE FROM public.notifications
    WHERE user_id = p_target_user_id
      AND notif_type = 'friend_request'
      AND reference_id = v_saved.id;

    INSERT INTO public.notifications (
        user_id, sender_id, sender_nickname, sender_avatar_url, sender_role, sender_frame,
        notif_type, title, body_text, reference_id, payload
    ) VALUES (
        p_target_user_id,
        v_uid,
        v_me.nickname,
        v_me.avatar_url,
        v_me.role,
        COALESCE(v_me.special_frame, 'none'),
        'friend_request',
        'Yangi do''stlik taklifi',
        v_me.nickname || ' sizni do''stlikka taklif qildi.',
        v_saved.id,
        jsonb_build_object('friendship_id', v_saved.id, 'action_status', 'pending')
    );

    RETURN jsonb_build_object('status', 'pending', 'friendship', to_jsonb(v_saved));
END;
$$;

-- 8.4. Do'stlik taklifini Qabul qilish yoki Rad etish
CREATE OR REPLACE FUNCTION public.respond_friend_request(
    p_friendship_id UUID,
    p_accept BOOLEAN,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_me public.profiles;
    v_f public.friendships;
    v_new_status TEXT := CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    SELECT * INTO v_f FROM public.friendships WHERE id = p_friendship_id;
    IF v_f.id IS NULL THEN
        RAISE EXCEPTION 'Do''stlik taklifi topilmadi!';
    END IF;

    IF v_f.addressee_id <> v_uid AND v_f.requester_id <> v_uid THEN
        RAISE EXCEPTION 'Ruxsat rad etildi!';
    END IF;

    UPDATE public.friendships
    SET status = v_new_status,
        updated_at = NOW()
    WHERE id = p_friendship_id
    RETURNING * INTO v_f;

    UPDATE public.notifications
    SET is_read = TRUE,
        payload = COALESCE(payload, '{}'::jsonb) || jsonb_build_object('action_status', v_new_status)
    WHERE reference_id = p_friendship_id AND notif_type = 'friend_request';

    IF p_accept THEN
        SELECT * INTO v_me FROM public.profiles WHERE id = v_uid;
        INSERT INTO public.notifications (
            user_id, sender_id, sender_nickname, sender_avatar_url, sender_role, sender_frame,
            notif_type, title, body_text, reference_id, payload
        ) VALUES (
            v_f.requester_id,
            v_uid,
            v_me.nickname,
            v_me.avatar_url,
            v_me.role,
            COALESCE(v_me.special_frame, 'none'),
            'friend_accepted',
            'Do''stlik taklifi qabul qilindi!',
            v_me.nickname || ' sizning do''stlik taklifingizni qabul qildi.',
            v_f.id,
            jsonb_build_object('friendship_id', v_f.id, 'action_status', 'accepted')
        );
    END IF;

    RETURN jsonb_build_object('status', v_new_status, 'friendship', to_jsonb(v_f));
END;
$$;

-- 8.5. Do'stlikni bekor qilish (Do'stlar ro'yxatidagi X tugmasi)
CREATE OR REPLACE FUNCTION public.remove_friend(
    p_friend_user_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_deleted INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    DELETE FROM public.friendships
    WHERE (requester_id = v_uid AND addressee_id = p_friend_user_id)
       OR (requester_id = p_friend_user_id AND addressee_id = v_uid);

    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN jsonb_build_object('removed', v_deleted > 0);
END;
$$;

-- 8.6. Foydalanuvchining Do'stlar ro'yxati va Kutilayotgan takliflarini olish
CREATE OR REPLACE FUNCTION public.get_my_friends_and_requests(
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_friends JSONB := '[]'::jsonb;
    v_incoming JSONB := '[]'::jsonb;
    v_outgoing JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('friends', '[]'::jsonb, 'incoming', '[]'::jsonb, 'outgoing', '[]'::jsonb);
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(fr)), '[]'::jsonb)
    INTO v_friends
    FROM (
        SELECT
            f.id AS friendship_id,
            p.id AS user_id,
            p.nickname,
            COALESCE(p.first_name, p.nickname) AS first_name,
            p.avatar_url,
            p.role,
            COALESCE(p.special_frame, 'none') AS special_frame,
            COALESCE(p.user_status, 'Talaba') AS user_status,
            COALESCE(p.institution, '') AS institution,
            p.last_login_at
        FROM public.friendships f
        JOIN public.profiles p ON p.id = (CASE WHEN f.requester_id = v_uid THEN f.addressee_id ELSE f.requester_id END)
        WHERE (f.requester_id = v_uid OR f.addressee_id = v_uid)
          AND f.status = 'accepted'
        ORDER BY
            CASE WHEN p.role = 'admin' THEN 0 ELSE 1 END,
            LOWER(p.nickname) ASC
    ) fr;

    SELECT COALESCE(jsonb_agg(row_to_json(inc)), '[]'::jsonb)
    INTO v_incoming
    FROM (
        SELECT
            f.id AS friendship_id,
            p.id AS user_id,
            p.nickname,
            p.avatar_url,
            p.role,
            COALESCE(p.special_frame, 'none') AS special_frame,
            f.created_at
        FROM public.friendships f
        JOIN public.profiles p ON p.id = f.requester_id
        WHERE f.addressee_id = v_uid AND f.status = 'pending'
        ORDER BY f.created_at DESC
    ) inc;

    SELECT COALESCE(jsonb_agg(row_to_json(outg)), '[]'::jsonb)
    INTO v_outgoing
    FROM (
        SELECT
            f.id AS friendship_id,
            p.id AS user_id,
            p.nickname,
            p.avatar_url,
            p.role,
            COALESCE(p.special_frame, 'none') AS special_frame,
            f.created_at
        FROM public.friendships f
        JOIN public.profiles p ON p.id = f.addressee_id
        WHERE f.requester_id = v_uid AND f.status = 'pending'
        ORDER BY f.created_at DESC
    ) outg;

    RETURN jsonb_build_object(
        'friends', v_friends,
        'incoming', v_incoming,
        'outgoing', v_outgoing
    );
END;
$$;

-- 8.7. Online test xonasiga do'stni taklif qilish
CREATE OR REPLACE FUNCTION public.send_test_invitation(
    p_room_id UUID,
    p_friend_user_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_me public.profiles;
    v_room public.rooms;
    v_quiz public.quizzes;
    v_inv public.test_invitations;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL OR v_room.status <> 'LOBBY' OR v_room.pin_expires_at < NOW() THEN
        RAISE EXCEPTION 'Online test xonasi faol emas yoki yopilgan!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;
    SELECT * INTO v_me FROM public.profiles WHERE id = v_uid;

    INSERT INTO public.test_invitations (
        room_id, sender_id, receiver_id, quiz_title, pin_code, status
    ) VALUES (
        p_room_id, v_uid, p_friend_user_id, COALESCE(v_quiz.title, 'Online Test'), v_room.pin_code, 'pending'
    )
    ON CONFLICT (room_id, receiver_id) DO UPDATE
    SET status = 'pending',
        created_at = NOW()
    RETURNING * INTO v_inv;

    -- Eski bildirishnomani yangilab, yangisini yuboramiz
    DELETE FROM public.notifications
    WHERE user_id = p_friend_user_id
      AND notif_type = 'test_invite'
      AND reference_id = v_inv.id;

    INSERT INTO public.notifications (
        user_id, sender_id, sender_nickname, sender_avatar_url, sender_role, sender_frame,
        notif_type, title, body_text, reference_id, payload
    ) VALUES (
        p_friend_user_id,
        v_uid,
        v_me.nickname,
        v_me.avatar_url,
        v_me.role,
        COALESCE(v_me.special_frame, 'none'),
        'test_invite',
        'Online testga taklif!',
        v_me.nickname || ' sizni "' || COALESCE(v_quiz.title, 'Online Test') || '" testiga taklif qildi.',
        v_inv.id,
        jsonb_build_object(
            'invitation_id', v_inv.id,
            'room_id', v_room.id,
            'pin_code', v_room.pin_code,
            'quiz_title', COALESCE(v_quiz.title, 'Online Test'),
            'action_status', 'pending'
        )
    );

    RETURN to_jsonb(v_inv);
END;
$$;

-- 8.8. Online test taklifini Qabul qilish (Kod kiritmasdan to'g'ridan-to'g'ri xonaga ulanish!) yoki Rad etish
CREATE OR REPLACE FUNCTION public.respond_test_invitation(
    p_invitation_id UUID,
    p_room_id UUID,
    p_accept BOOLEAN,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_room public.rooms;
    v_profile public.profiles;
    v_join_res JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    IF NOT p_accept THEN
        UPDATE public.test_invitations
        SET status = 'declined',
            responded_at = NOW()
        WHERE (id = p_invitation_id OR (room_id = p_room_id AND receiver_id = v_uid));

        UPDATE public.notifications
        SET is_read = TRUE,
            payload = COALESCE(payload, '{}'::jsonb) || jsonb_build_object('action_status', 'declined')
        WHERE user_id = v_uid
          AND notif_type = 'test_invite'
          AND (reference_id = p_invitation_id OR (payload->>'room_id')::UUID = p_room_id);

        RETURN jsonb_build_object('status', 'declined');
    END IF;

    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL OR v_room.status <> 'LOBBY' OR v_room.pin_expires_at < NOW() THEN
        UPDATE public.test_invitations
        SET status = 'expired',
            responded_at = NOW()
        WHERE (id = p_invitation_id OR (room_id = p_room_id AND receiver_id = v_uid));

        UPDATE public.notifications
        SET is_read = TRUE,
            payload = COALESCE(payload, '{}'::jsonb) || jsonb_build_object('action_status', 'expired')
        WHERE user_id = v_uid
          AND notif_type = 'test_invite'
          AND (reference_id = p_invitation_id OR (payload->>'room_id')::UUID = p_room_id);

        RAISE EXCEPTION 'Ushbu online test xonasi allaqachon yopilgan yoki test boshlangan!';
    END IF;

    SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
    v_join_res := public.join_room_by_pin(v_room.pin_code, COALESCE(v_profile.nickname, v_profile.full_name, 'Ishtirokchi'), v_uid);

    UPDATE public.test_invitations
    SET status = 'accepted',
        responded_at = NOW()
    WHERE (id = p_invitation_id OR (room_id = p_room_id AND receiver_id = v_uid));

    UPDATE public.notifications
    SET is_read = TRUE,
        payload = COALESCE(payload, '{}'::jsonb) || jsonb_build_object('action_status', 'accepted')
    WHERE user_id = v_uid
      AND notif_type = 'test_invite'
      AND (reference_id = p_invitation_id OR (payload->>'room_id')::UUID = p_room_id);

    RETURN jsonb_build_object(
        'status', 'accepted',
        'join_data', v_join_res
    );
END;
$$;

-- 8.9. Bildirishnomalarni olish va o'qilgan deb belgilash
DROP FUNCTION IF EXISTS public.get_my_notifications(INTEGER);
DROP FUNCTION IF EXISTS public.get_my_notifications(INTEGER, UUID);

CREATE OR REPLACE FUNCTION public.get_my_notifications(
    p_limit INTEGER,
    p_user_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_is_user_admin BOOLEAN := FALSE;
    v_unread_count INTEGER := 0;
    v_list JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('unread_count', 0, 'notifications', '[]'::jsonb);
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = v_uid AND p.role = 'admin'
    ) OR public.is_admin() INTO v_is_user_admin;

    -- Admin profilida o'zining reklama bildirishnomalari ko'rinmasligi uchun tozalaymiz
    IF v_is_user_admin THEN
        DELETE FROM public.notifications
        WHERE user_id = v_uid AND notif_type = 'admin_ad';
    END IF;

    -- Har bir foydalanuvchi uchun oxirgi 60 ta bildirishnomani saqlab, ortiqchasini tozalash
    DELETE FROM public.notifications
    WHERE id IN (
        SELECT id FROM public.notifications
        WHERE user_id = v_uid
        ORDER BY created_at DESC
        OFFSET 60
    );

    SELECT COUNT(*) INTO v_unread_count
    FROM public.notifications
    WHERE user_id = v_uid
      AND is_read = FALSE
      AND (NOT v_is_user_admin OR notif_type <> 'admin_ad');

    SELECT COALESCE(jsonb_agg(row_to_json(n) ORDER BY n.created_at DESC), '[]'::jsonb)
    INTO v_list
    FROM (
        SELECT *
        FROM public.notifications
        WHERE user_id = v_uid
          AND (NOT v_is_user_admin OR notif_type <> 'admin_ad')
        ORDER BY created_at DESC
        LIMIT LEAST(GREATEST(p_limit, 1), 60)
    ) n;

    RETURN jsonb_build_object(
        'unread_count', v_unread_count,
        'notifications', v_list
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_notifications(
    p_limit INTEGER DEFAULT 50
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
    RETURN public.get_my_notifications(COALESCE(p_limit, 50), auth.uid());
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_notifications_read(
    p_notification_id UUID DEFAULT NULL,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE);
    END IF;

    IF p_notification_id IS NOT NULL THEN
        UPDATE public.notifications
        SET is_read = TRUE
        WHERE id = p_notification_id AND user_id = v_uid;
    ELSE
        UPDATE public.notifications
        SET is_read = TRUE
        WHERE user_id = v_uid AND is_read = FALSE;
    END IF;

    RETURN jsonb_build_object('success', TRUE);
END;
$$;

-- 8.9.1. Foydalanuvchining barcha bildirishnomalarini xavfsiz o'chirish (7.4-bo'lim talabi)
CREATE OR REPLACE FUNCTION public.delete_all_my_notifications(
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_deleted INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    DELETE FROM public.notifications
    WHERE user_id = v_uid;

    GET DIAGNOSTICS v_deleted = ROW_COUNT;

    RETURN jsonb_build_object(
        'success', TRUE,
        'deleted_count', v_deleted
    );
END;
$$;

-- 8.9.2. Foydalanuvchi online faolligini (Heartbeat / last_seen_at) server vaqti bilan yangilash (10-bo'lim talabi)
CREATE OR REPLACE FUNCTION public.update_user_last_seen(
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('updated', FALSE, 'server_now', NOW());
    END IF;

    UPDATE public.profiles
    SET last_seen_at = NOW()
    WHERE id = v_uid;

    RETURN jsonb_build_object(
        'updated', TRUE,
        'last_seen_at', NOW(),
        'server_now', NOW()
    );
END;
$$;


-- 8.10. Admin tomonidan foydalanuvchiga maxsus ALIMARDON belgisi bilan xabar yuborish
CREATE OR REPLACE FUNCTION public.admin_send_message_to_user(
    p_target_user_id UUID,
    p_message_text TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_admin_uid UUID := auth.uid();
    v_admin_prof public.profiles;
    v_clean_msg TEXT := TRIM(COALESCE(p_message_text, ''));
    v_notif public.notifications;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat sayt yaratuvchisi (Admin) xabar yubora oladi!';
    END IF;

    IF p_target_user_id = v_admin_uid THEN
        RAISE EXCEPTION 'Admin o''ziga o''zi xabar yubora olmaydi!';
    END IF;

    IF v_clean_msg = '' THEN
        RAISE EXCEPTION 'Iltimos, xabar matnini kiriting!';
    END IF;

    SELECT * INTO v_admin_prof FROM public.profiles WHERE id = v_admin_uid;

    INSERT INTO public.notifications (
        user_id, sender_id, sender_nickname, sender_avatar_url, sender_role, sender_frame,
        notif_type, title, body_text, payload
    ) VALUES (
        p_target_user_id,
        v_admin_uid,
        'ALIMARDON',
        v_admin_prof.avatar_url,
        'admin',
        'none',
        'admin_message',
        'Sayt Yaratuvchisi (ALIMARDON) xabari',
        v_clean_msg,
        jsonb_build_object('from_creator', TRUE)
    ) RETURNING * INTO v_notif;

    RETURN to_jsonb(v_notif);
END;
$$;

-- 8.11. Admin tomonidan foydalanuvchiga maxsus profil hoshiyasini sovg'a qilish yoki olib tashlash
CREATE OR REPLACE FUNCTION public.admin_set_user_special_frame(
    p_target_user_id UUID,
    p_frame_id TEXT,
    p_frame_label TEXT DEFAULT 'Maxsus Profil Hoshiyasi'
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_admin_uid UUID := auth.uid();
    v_admin_prof public.profiles;
    v_target_prof public.profiles;
    v_clean_frame TEXT := LOWER(TRIM(COALESCE(p_frame_id, 'none')));
    v_clean_label TEXT := COALESCE(NULLIF(TRIM(COALESCE(p_frame_label, '')), ''), 'Maxsus Profil Hoshiyasi');
    v_updated public.profiles;
    v_gift public.gifts;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat sayt yaratuvchisi (Admin) hoshiya sovg''a qila oladi!';
    END IF;

    IF p_target_user_id IS NULL THEN
        RAISE EXCEPTION 'Qabul qiluvchi foydalanuvchi ID ko''rsatilmadi!';
    END IF;

    IF p_target_user_id = v_admin_uid THEN
        RAISE EXCEPTION 'Admin o''ziga o''zi sovg''a yubora olmaydi!';
    END IF;

    SELECT * INTO v_target_prof FROM public.profiles WHERE id = p_target_user_id;
    IF v_target_prof.id IS NULL THEN
        RAISE EXCEPTION 'Foydalanuvchi topilmadi!';
    END IF;

    IF v_target_prof.role = 'admin' THEN
        RAISE EXCEPTION 'Administrator profiliga sovg''a ramkasi berilmaydi!';
    END IF;

    IF v_clean_frame NOT IN ('none', 'royal_gold', 'emerald_glow', 'cyber_neon', 'diamond_star') THEN
        RAISE EXCEPTION 'Noto''g''ri hoshiya turi!';
    END IF;

    UPDATE public.profiles
    SET special_frame = v_clean_frame,
        updated_at = NOW()
    WHERE id = p_target_user_id
    RETURNING * INTO v_updated;

    -- Oldingi faol sovg'alarni nofaol holatga o'tkazish
    UPDATE public.gifts
    SET is_active = FALSE,
        updated_at = NOW()
    WHERE receiver_id = p_target_user_id AND is_active = TRUE;

    SELECT * INTO v_admin_prof FROM public.profiles WHERE id = v_admin_uid;

    IF v_clean_frame <> 'none' THEN
        INSERT INTO public.gifts (
            sender_id, receiver_id, frame_id, frame_name, is_active, created_at, updated_at
        ) VALUES (
            v_admin_uid, p_target_user_id, v_clean_frame, v_clean_label, TRUE, NOW(), NOW()
        ) RETURNING * INTO v_gift;

        INSERT INTO public.notifications (
            user_id, sender_id, sender_nickname, sender_avatar_url, sender_role, sender_frame,
            notif_type, title, body_text, reference_id, payload
        ) VALUES (
            p_target_user_id,
            v_admin_uid,
            'ALIMARDON',
            v_admin_prof.avatar_url,
            'admin',
            'none',
            'gift_frame',
            'Maxsus Profil Hoshiyasi Sovg''a Qilindi!',
            'Sayt yaratuvchisi ALIMARDON sizga "' || v_clean_label || '" maxsus profil hoshiyasini sovg''a qildi! Profilingiz endi barcha uchun yangi premium hoshiyada ko''rinadi.',
            v_gift.id,
            jsonb_build_object(
                'gift_id', v_gift.id,
                'frame_id', v_clean_frame,
                'frame_label', v_clean_label,
                'sender_id', v_admin_uid,
                'receiver_id', p_target_user_id
            )
        );
    END IF;

    RETURN public.sanitize_profile_json(v_updated);
END;
$$;

-- ==========================================================================
-- 9. ADMINISTRATOR TIZIMI (NorjigitovAlimardon) VA FOYDALANUVCHILARNI BOSHQARISH
-- ==========================================================================

CREATE OR REPLACE FUNCTION public.claim_or_verify_admin(
    p_username TEXT DEFAULT 'NorjigitovAlimardon',
    p_email TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_auth_email TEXT;
    v_clean_email TEXT;
    v_is_admin_in_roles BOOLEAN := FALSE;
    v_is_admin_in_profiles BOOLEAN := FALSE;
    v_any_admin_exists BOOLEAN := FALSE;
    v_prof public.profiles;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya sessiyasi topilmadi (auth.uid() IS NULL)!';
    END IF;

    SELECT LOWER(TRIM(COALESCE(u.email, p_email, '')))
    INTO v_auth_email
    FROM auth.users u
    WHERE u.id = v_uid;

    v_clean_email := COALESCE(NULLIF(v_auth_email, ''), LOWER(TRIM(COALESCE(p_email, ''))));

    -- 1. Mavjud admin_roles va profiles jadvallaridan ushbu UID tekshiriladi
    SELECT EXISTS (
        SELECT 1 FROM public.admin_roles ar
        WHERE ar.user_id = v_uid AND ar.is_active = TRUE
    ) INTO v_is_admin_in_roles;

    SELECT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = v_uid AND p.role = 'admin'
    ) INTO v_is_admin_in_profiles;

    SELECT EXISTS (
        SELECT 1 FROM public.admin_roles WHERE is_active = TRUE
    ) INTO v_any_admin_exists;

    -- 2. Agar foydalanuvchi admin_roles da faol bo'lsa YOKI profiles.role = 'admin' bo'lsa YOKI rasmiy admin email bo'lsa:
    IF v_is_admin_in_roles OR v_is_admin_in_profiles OR v_clean_email = 'norjigitovabdumalik35@gmail.com' OR NOT v_any_admin_exists THEN
        -- Boshqa (eski) satrda login_username konflikt bermasligi uchun:
        UPDATE public.profiles
        SET login_username = login_username || '_archived'
        WHERE LOWER(login_username) = 'norjigitovalimardon'
          AND id <> v_uid;

        -- Mavjud profilni yo'qotmasdan yangilash yoki yaratish
        INSERT INTO public.profiles (
            id, nickname, first_name, last_name, full_name, login_username,
            email, auth_provider, is_google_linked, registration_status, role,
            is_blocked, login_count, last_login_at, updated_at
        ) VALUES (
            v_uid, 'ALIMARDON', 'Alimardon', 'Norjigitov', 'Norjigitov Alimardon', 'NorjigitovAlimardon',
            v_clean_email, 'email', TRUE, 'full', 'admin',
            FALSE, 1, NOW(), NOW()
        )
        ON CONFLICT (id) DO UPDATE
        SET role = 'admin',
            registration_status = 'full',
            is_blocked = FALSE,
            email = COALESCE(NULLIF(public.profiles.email, ''), v_clean_email),
            login_username = COALESCE(NULLIF(public.profiles.login_username, ''), 'NorjigitovAlimardon'),
            nickname = COALESCE(NULLIF(public.profiles.nickname, ''), 'ALIMARDON'),
            login_count = GREATEST(public.profiles.login_count, 0) + 1,
            last_login_at = NOW(),
            updated_at = NOW()
        RETURNING * INTO v_prof;

        -- admin_roles jadvalida ham mavjud yozuvni saqlagan holda is_active = TRUE ekanini kafolatlash
        INSERT INTO public.admin_roles (user_id, admin_username, admin_email, is_active)
        VALUES (
            v_uid,
            'NorjigitovAlimardon',
            COALESCE(NULLIF(v_clean_email, ''), 'norjigitovabdumalik35@gmail.com'),
            TRUE
        )
        ON CONFLICT (user_id) DO UPDATE
        SET is_active = TRUE,
            admin_email = COALESCE(NULLIF(public.admin_roles.admin_email, ''), EXCLUDED.admin_email);

        RETURN jsonb_build_object(
            'success', TRUE,
            'is_admin', TRUE,
            'uid', v_uid,
            'role', 'admin',
            'status', 'VERIFIED_ADMIN',
            'profile', public.sanitize_profile_json(v_prof)
        );
    END IF;

    RAISE EXCEPTION 'Ruxsat rad etildi: Ushbu hisob administrator vakolatiga ega emas!';
END;
$$;

-- 9.0.1. Joriy Auth sessiyasining Admin vakolatini serverda tekshiruvchi funksiya (Sahifa yangilanganda va kirishda)
CREATE OR REPLACE FUNCTION public.verify_current_admin_session()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_prof public.profiles;
    v_ar public.admin_roles;
    v_is_admin BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('authenticated', FALSE, 'is_admin', FALSE);
    END IF;

    SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
    SELECT * INTO v_ar FROM public.admin_roles WHERE user_id = v_uid;

    v_is_admin := public.is_admin();

    -- Agar profiles.role = 'admin' bo'lib, admin_roles da hali satr bo'lmasa yoki aksincha bo'lsa, avtomatik uyg'unlashtiramiz
    IF v_is_admin AND v_prof.id IS NOT NULL AND v_prof.role <> 'admin' THEN
        UPDATE public.profiles SET role = 'admin', special_frame = 'none', registration_status = 'full', is_blocked = FALSE WHERE id = v_uid RETURNING * INTO v_prof;
    END IF;

    RETURN jsonb_build_object(
        'authenticated', TRUE,
        'uid', v_uid,
        'is_admin', v_is_admin,
        'admin_active', COALESCE(v_ar.is_active, v_is_admin),
        'profile', CASE WHEN v_prof.id IS NOT NULL THEN public.sanitize_profile_json(v_prof) ELSE NULL END
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_users_paginated(
    p_limit INTEGER DEFAULT 15,
    p_offset INTEGER DEFAULT 0,
    p_search TEXT DEFAULT '',
    p_sort_by TEXT DEFAULT 'created_desc',
    p_filter_status TEXT DEFAULT 'all'
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_total_users INTEGER := 0;
    v_filtered_total INTEGER := 0;
    v_full_users INTEGER := 0;
    v_blocked_users INTEGER := 0;
    v_unread_appeals INTEGER := 0;
    v_total_quizzes INTEGER := 0;
    v_total_completed INTEGER := 0;
    v_users JSONB := '[]'::jsonb;
    v_q TEXT := '%' || LOWER(TRIM(COALESCE(p_search, ''))) || '%';
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Ushbu bo''lim faqat platforma Admini uchun!';
    END IF;

    UPDATE public.profiles
    SET is_blocked = FALSE,
        blocked_reason = NULL,
        blocked_at = NULL,
        blocked_until = NULL,
        blocked_by = NULL
    WHERE is_blocked = TRUE AND blocked_until IS NOT NULL AND blocked_until <= NOW();

    UPDATE public.user_blocks
    SET is_active = FALSE
    WHERE is_active = TRUE AND blocked_until <= NOW();

    -- Global ko'rsatkichlar (qidiruv filteridan qat'i nazar barcha ro'yxatdan o'tgan foydalanuvchilar soni)
    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE registration_status = 'full'),
        COUNT(*) FILTER (WHERE is_blocked = TRUE),
        COALESCE(SUM(completed_tests_count), 0)
    INTO v_total_users, v_full_users, v_blocked_users, v_total_completed
    FROM public.profiles;

    -- Joriy qidiruv va filter bo'yicha mos keluvchi foydalanuvchilar soni (sahifalash uchun)
    SELECT COUNT(*)
    INTO v_filtered_total
    FROM public.profiles p
    WHERE (
        p_search = ''
        OR LOWER(COALESCE(p.nickname, '')) LIKE v_q
        OR LOWER(COALESCE(p.first_name, '')) LIKE v_q
        OR LOWER(COALESCE(p.last_name, '')) LIKE v_q
        OR LOWER(COALESCE(p.full_name, '')) LIKE v_q
        OR LOWER(COALESCE(p.login_username, '')) LIKE v_q
        OR LOWER(COALESCE(p.institution, '')) LIKE v_q
        OR LOWER(COALESCE(p.email, '')) LIKE v_q
    )
    AND (
        p_filter_status = 'all'
        OR (p_filter_status = 'active' AND p.is_blocked = FALSE)
        OR (p_filter_status = 'blocked' AND p.is_blocked = TRUE)
        OR (p_filter_status = 'full' AND p.registration_status = 'full')
        OR (p_filter_status = 'quick' AND p.registration_status = 'quick')
        OR (p_filter_status = 'appeals' AND EXISTS (
            SELECT 1 FROM public.block_appeals ba WHERE ba.user_id = p.id AND ba.is_read_by_admin = FALSE
        ))
    );

    SELECT COUNT(*) INTO v_total_quizzes FROM public.quizzes;
    SELECT COUNT(*) INTO v_unread_appeals FROM public.block_appeals WHERE is_read_by_admin = FALSE;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    INTO v_users
    FROM (
        SELECT
            p.id,
            p.nickname,
            COALESCE(p.first_name, p.nickname) AS first_name,
            COALESCE(p.last_name, '') AS last_name,
            COALESCE(p.full_name, p.nickname) AS full_name,
            COALESCE(p.login_username, '') AS login_username,
            COALESCE(p.institution, '') AS institution,
            p.birth_year,
            COALESCE(p.user_status, 'Ko''rsatilmagan') AS user_status,
            p.registration_status,
            COALESCE(p.special_frame, 'none') AS special_frame,
            p.email,
            p.avatar_url,
            p.auth_provider,
            p.created_at,
            p.last_login_at,
            COALESCE(p.last_seen_at, p.last_login_at, p.updated_at, p.created_at) AS last_seen_at,
            (EXTRACT(EPOCH FROM (NOW() - COALESCE(p.last_seen_at, p.last_login_at, p.updated_at, p.created_at))) <= 150) AS is_online_now,
            GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - COALESCE(p.last_seen_at, p.last_login_at, p.updated_at, p.created_at))))::INT) AS seconds_since_seen,
            GREATEST(p.login_count, 1) AS login_count,
            p.is_google_linked,
            p.role,
            p.is_blocked,
            p.blocked_reason,
            p.blocked_at,
            p.blocked_until,
            (SELECT COUNT(*) FROM public.quizzes q WHERE q.author_id = p.id) AS created_quizzes_count,
            GREATEST(
                p.participated_tests_count,
                (SELECT COUNT(*) FROM public.room_participants rp WHERE rp.user_id = p.id) +
                (SELECT COUNT(*) FROM public.test_history th WHERE th.user_id = p.id AND th.mode = 'SOLO')
            ) AS participated_tests_count,
            GREATEST(
                p.completed_tests_count,
                (SELECT COUNT(*) FROM public.test_history th WHERE th.user_id = p.id)
            ) AS completed_tests_count,
            COALESCE(
                (SELECT ROUND(AVG(th.accuracy_percent))::INT FROM public.test_history th WHERE th.user_id = p.id),
                0
            ) AS avg_accuracy_percent,
            p.total_score_earned,
            COALESCE(p.test_coins, 0) AS test_coins,
            (SELECT COUNT(*) FROM public.block_appeals ba WHERE ba.user_id = p.id AND ba.is_read_by_admin = FALSE) AS unread_appeals_count,
            (SELECT COUNT(*) FROM public.block_appeals ba WHERE ba.user_id = p.id) AS total_appeals_count
        FROM public.profiles p
        WHERE (
            p_search = ''
            OR LOWER(COALESCE(p.nickname, '')) LIKE v_q
            OR LOWER(COALESCE(p.first_name, '')) LIKE v_q
            OR LOWER(COALESCE(p.last_name, '')) LIKE v_q
            OR LOWER(COALESCE(p.full_name, '')) LIKE v_q
            OR LOWER(COALESCE(p.login_username, '')) LIKE v_q
            OR LOWER(COALESCE(p.institution, '')) LIKE v_q
            OR LOWER(COALESCE(p.email, '')) LIKE v_q
        )
        AND (
            p_filter_status = 'all'
            OR (p_filter_status = 'active' AND p.is_blocked = FALSE)
            OR (p_filter_status = 'blocked' AND p.is_blocked = TRUE)
            OR (p_filter_status = 'full' AND p.registration_status = 'full')
            OR (p_filter_status = 'quick' AND p.registration_status = 'quick')
            OR (p_filter_status = 'appeals' AND EXISTS (
                SELECT 1 FROM public.block_appeals ba WHERE ba.user_id = p.id AND ba.is_read_by_admin = FALSE
            ))
        )
        ORDER BY
            CASE WHEN p_sort_by = 'last_login_desc' THEN COALESCE(p.last_seen_at, p.last_login_at) END DESC NULLS LAST,
            CASE WHEN p_sort_by = 'score_desc' THEN p.total_score_earned END DESC NULLS LAST,
            CASE WHEN p_sort_by = 'tests_desc' THEN p.participated_tests_count END DESC NULLS LAST,
            CASE WHEN p_sort_by = 'created_quizzes_desc' THEN p.created_quizzes_count END DESC NULLS LAST,
            CASE WHEN p_sort_by = 'logins_desc' THEN p.login_count END DESC NULLS LAST,
            CASE WHEN p_sort_by = 'name_asc' THEN LOWER(p.nickname) END ASC NULLS LAST,
            p.created_at DESC
        LIMIT LEAST(GREATEST(p_limit, 1), 100)
        OFFSET GREATEST(p_offset, 0)
    ) t;

    RETURN jsonb_build_object(
        'total_users', v_total_users,
        'filtered_total', v_filtered_total,
        'full_registered_users', v_full_users,
        'google_linked_users', v_full_users,
        'blocked_users', v_blocked_users,
        'unread_appeals', v_unread_appeals,
        'total_quizzes', v_total_quizzes,
        'total_completed_tests', v_total_completed,
        'server_now', NOW(),
        'users', v_users
    );
END;
$$;

-- ==========================================================================
-- 10. FOYDALANUVCHINI BLOKLASH, SHIKOYATLAR VA REKLAMA FUNKSIYALARI
-- ==========================================================================

CREATE OR REPLACE FUNCTION public.admin_block_user(
    p_target_user_id UUID,
    p_reason TEXT,
    p_duration_minutes INTEGER
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_admin_uid UUID := auth.uid();
    v_clean_reason TEXT := TRIM(COALESCE(p_reason, ''));
    v_dur INTEGER := LEAST(GREATEST(COALESCE(p_duration_minutes, 30), 30), 10080);
    v_now TIMESTAMPTZ := NOW();
    v_until TIMESTAMPTZ := v_now + (v_dur || ' minutes')::INTERVAL;
    v_target public.profiles;
    v_block public.user_blocks;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat Admin foydalanuvchini bloklay oladi!';
    END IF;

    IF p_target_user_id = v_admin_uid THEN
        RAISE EXCEPTION 'Admin o''zini bloklay olmaydi!';
    END IF;

    IF v_clean_reason = '' THEN
        RAISE EXCEPTION 'Iltimos, bloklash sababini kiriting!';
    END IF;

    SELECT * INTO v_target FROM public.profiles WHERE id = p_target_user_id;
    IF v_target.id IS NULL THEN
        RAISE EXCEPTION 'Foydalanuvchi topilmadi!';
    END IF;

    IF v_target.role = 'admin' THEN
        RAISE EXCEPTION 'Boshqa administratorni bloklash mumkin emas!';
    END IF;

    UPDATE public.user_blocks
    SET is_active = FALSE,
        unblocked_early_at = v_now
    WHERE user_id = p_target_user_id AND is_active = TRUE;

    INSERT INTO public.user_blocks (
        user_id, blocked_by, reason, duration_minutes, blocked_at, blocked_until, is_active
    ) VALUES (
        p_target_user_id, v_admin_uid, v_clean_reason, v_dur, v_now, v_until, TRUE
    ) RETURNING * INTO v_block;

    UPDATE public.profiles
    SET is_blocked = TRUE,
        blocked_reason = v_clean_reason,
        blocked_at = v_now,
        blocked_until = v_until,
        blocked_by = v_admin_uid,
        updated_at = v_now
    WHERE id = p_target_user_id
    RETURNING * INTO v_target;

    RETURN jsonb_build_object(
        'success', TRUE,
        'block', to_jsonb(v_block),
        'profile', public.sanitize_profile_json(v_target)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_unblock_user(
    p_target_user_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_target public.profiles;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat Admin blokni bekor qila oladi!';
    END IF;

    UPDATE public.user_blocks
    SET is_active = FALSE,
        unblocked_early_at = NOW()
    WHERE user_id = p_target_user_id AND is_active = TRUE;

    UPDATE public.profiles
    SET is_blocked = FALSE,
        blocked_reason = NULL,
        blocked_at = NULL,
        blocked_until = NULL,
        blocked_by = NULL,
        updated_at = NOW()
    WHERE id = p_target_user_id
    RETURNING * INTO v_target;

    RETURN jsonb_build_object(
        'success', TRUE,
        'profile', public.sanitize_profile_json(v_target)
    );
END;
$$;

-- 10.2.1. Admin tomonidan foydalanuvchini va uning barcha bog'liq ma'lumotlarini bazadan butunlay o'chirish
CREATE OR REPLACE FUNCTION public.admin_delete_user_completely(
    p_target_user_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_admin_uid UUID := auth.uid();
    v_target public.profiles;
    v_avatar_path TEXT;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat platforma Administratori foydalanuvchini butunlay o''chira oladi!';
    END IF;

    IF p_target_user_id IS NULL THEN
        RAISE EXCEPTION 'O''chiriladigan foydalanuvchi ID ko''rsatilmadi!';
    END IF;

    IF v_admin_uid IS NOT NULL AND p_target_user_id = v_admin_uid THEN
        RAISE EXCEPTION 'Xavfsizlik himoyasi: Administrator o''z-o''zini o''chira olmaydi!';
    END IF;

    SELECT * INTO v_target FROM public.profiles WHERE id = p_target_user_id;

    IF v_target.role = 'admin' OR EXISTS (SELECT 1 FROM public.admin_roles WHERE user_id = p_target_user_id AND is_active = TRUE) THEN
        RAISE EXCEPTION 'Xavfsizlik himoyasi: Administrator hisobini o''chirish mumkin emas!';
    END IF;

    v_avatar_path := v_target.avatar_storage_path;

    -- Barcha bog'liq jadvallardan foydalanuvchi ma'lumotlarini xavfsiz va to'liq o'chirish
    DELETE FROM public.gifts WHERE sender_id = p_target_user_id OR receiver_id = p_target_user_id;
    DELETE FROM public.login_history WHERE user_id = p_target_user_id;
    DELETE FROM public.block_appeals WHERE user_id = p_target_user_id;
    DELETE FROM public.user_blocks WHERE user_id = p_target_user_id;
    DELETE FROM public.notifications WHERE user_id = p_target_user_id OR sender_id = p_target_user_id;
    DELETE FROM public.test_invitations WHERE sender_id = p_target_user_id OR receiver_id = p_target_user_id;
    DELETE FROM public.friendships WHERE requester_id = p_target_user_id OR addressee_id = p_target_user_id;
    DELETE FROM public.room_participants WHERE user_id = p_target_user_id;
    DELETE FROM public.test_history WHERE user_id = p_target_user_id;
    DELETE FROM public.rooms WHERE host_id = p_target_user_id;
    DELETE FROM public.quizzes WHERE author_id = p_target_user_id;
    DELETE FROM public.admin_roles WHERE user_id = p_target_user_id;
    DELETE FROM public.profiles WHERE id = p_target_user_id;

    -- Agar auth.users jadvalida ham mos yozuv bo'lsa, uni ham xavfsiz o'chirish
    BEGIN
        DELETE FROM auth.users WHERE id = p_target_user_id;
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN jsonb_build_object(
        'deleted', TRUE,
        'deleted_user_id', p_target_user_id,
        'avatar_storage_path', v_avatar_path
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_block_appeal(
    p_appeal_text TEXT,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_clean_text TEXT := TRIM(COALESCE(p_appeal_text, ''));
    v_active_block_id UUID;
    v_appeal public.block_appeals;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    IF v_clean_text = '' THEN
        RAISE EXCEPTION 'Iltimos, shikoyat matnini yozing!';
    END IF;

    SELECT id INTO v_active_block_id
    FROM public.user_blocks
    WHERE user_id = v_uid AND is_active = TRUE
    ORDER BY blocked_at DESC
    LIMIT 1;

    INSERT INTO public.block_appeals (
        user_id, block_id, appeal_text, is_read_by_admin, is_read_by_user, status
    ) VALUES (
        v_uid, v_active_block_id, v_clean_text, FALSE, TRUE, 'pending'
    ) RETURNING * INTO v_appeal;

    RETURN to_jsonb(v_appeal);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_block_and_appeals(
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_is_blocked BOOLEAN := FALSE;
    v_prof public.profiles;
    v_appeals JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('is_blocked', FALSE, 'appeals', '[]'::jsonb);
    END IF;

    v_is_blocked := public.check_and_refresh_block_status(v_uid);
    SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;

    SELECT COALESCE(jsonb_agg(row_to_json(ba) ORDER BY ba.created_at DESC), '[]'::jsonb)
    INTO v_appeals
    FROM public.block_appeals ba
    WHERE ba.user_id = v_uid;

    RETURN jsonb_build_object(
        'is_blocked', v_is_blocked,
        'blocked_reason', v_prof.blocked_reason,
        'blocked_at', v_prof.blocked_at,
        'blocked_until', v_prof.blocked_until,
        'server_now', NOW(),
        'appeals', v_appeals
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_user_appeals(
    p_target_user_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_appeals JSONB := '[]'::jsonb;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat Admin ko''ra oladi!';
    END IF;

    UPDATE public.block_appeals
    SET is_read_by_admin = TRUE
    WHERE user_id = p_target_user_id AND is_read_by_admin = FALSE;

    SELECT COALESCE(jsonb_agg(row_to_json(ba) ORDER BY ba.created_at DESC), '[]'::jsonb)
    INTO v_appeals
    FROM public.block_appeals ba
    WHERE ba.user_id = p_target_user_id;

    RETURN v_appeals;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reply_to_appeal(
    p_appeal_id UUID,
    p_reply_text TEXT,
    p_also_unblock BOOLEAN DEFAULT FALSE
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_admin_uid UUID := auth.uid();
    v_admin_prof public.profiles;
    v_clean_reply TEXT := TRIM(COALESCE(p_reply_text, ''));
    v_appeal public.block_appeals;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat Admin javob yoza oladi!';
    END IF;

    IF v_clean_reply = '' THEN
        RAISE EXCEPTION 'Iltimos, javob matnini kiriting!';
    END IF;

    UPDATE public.block_appeals
    SET admin_reply = v_clean_reply,
        replied_by = v_admin_uid,
        replied_at = NOW(),
        is_read_by_admin = TRUE,
        is_read_by_user = FALSE,
        status = CASE WHEN p_also_unblock THEN 'resolved' ELSE 'replied' END
    WHERE id = p_appeal_id
    RETURNING * INTO v_appeal;

    IF v_appeal.id IS NULL THEN
        RAISE EXCEPTION 'Shikoyat topilmadi!';
    END IF;

    SELECT * INTO v_admin_prof FROM public.profiles WHERE id = v_admin_uid;

    INSERT INTO public.notifications (
        user_id, sender_id, sender_nickname, sender_avatar_url, sender_role, sender_frame,
        notif_type, title, body_text, reference_id, payload
    ) VALUES (
        v_appeal.user_id,
        v_admin_uid,
        'ALIMARDON',
        v_admin_prof.avatar_url,
        'admin',
        'alimardon_solar',
        'admin_message',
        'Shikoyatingizga Administrator Javobi',
        v_clean_reply,
        v_appeal.id,
        jsonb_build_object('appeal_id', v_appeal.id, 'unblocked', p_also_unblock)
    );

    IF p_also_unblock THEN
        PERFORM public.admin_unblock_user(v_appeal.user_id);
    END IF;

    RETURN to_jsonb(v_appeal);
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_expired_advertisements()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_count INTEGER := 0;
BEGIN
    UPDATE public.advertisements
    SET is_active = FALSE,
        updated_at = NOW()
    WHERE is_active = TRUE AND expires_at <= NOW();

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_active_home_advertisement()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ad public.advertisements;
BEGIN
    PERFORM public.refresh_expired_advertisements();

    -- Admin o'z profilida o'zi joylashtirgan reklamani ko'rmasligi shart
    IF public.is_admin() THEN
        RETURN NULL;
    END IF;

    SELECT * INTO v_ad
    FROM public.advertisements
    WHERE is_active = TRUE
      AND expires_at > NOW()
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_ad.id IS NULL THEN
        RETURN NULL;
    END IF;

    RETURN to_jsonb(v_ad);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_save_advertisement(
    p_ad_id UUID DEFAULT NULL,
    p_title TEXT DEFAULT '',
    p_content_text TEXT DEFAULT '',
    p_link_url TEXT DEFAULT NULL,
    p_image_url TEXT DEFAULT NULL,
    p_storage_path TEXT DEFAULT NULL,
    p_duration_days INTEGER DEFAULT 7,
    p_is_active BOOLEAN DEFAULT TRUE
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_admin_uid UUID := auth.uid();
    v_title TEXT := TRIM(COALESCE(p_title, ''));
    v_content TEXT := TRIM(COALESCE(p_content_text, ''));
    v_link TEXT := NULLIF(TRIM(COALESCE(p_link_url, '')), '');
    v_days INTEGER := LEAST(GREATEST(COALESCE(p_duration_days, 7), 1), 31);
    v_old_ad public.advertisements;
    v_saved_ad public.advertisements;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat Admin reklama joylashtira oladi!';
    END IF;

    IF v_title = '' THEN
        RAISE EXCEPTION 'Iltimos, reklama sarlavhasini kiriting!';
    END IF;
    IF v_content = '' THEN
        RAISE EXCEPTION 'Iltimos, reklama matnini kiriting!';
    END IF;

    IF p_ad_id IS NOT NULL THEN
        SELECT * INTO v_old_ad FROM public.advertisements WHERE id = p_ad_id;
        IF v_old_ad.id IS NULL THEN
            RAISE EXCEPTION 'Tahrirlanayotgan reklama topilmadi!';
        END IF;

        UPDATE public.advertisements
        SET title = v_title,
            content_text = v_content,
            link_url = v_link,
            image_url = COALESCE(p_image_url, image_url),
            storage_path = COALESCE(p_storage_path, storage_path),
            duration_days = v_days,
            is_active = COALESCE(p_is_active, is_active),
            expires_at = CASE
                WHEN p_duration_days IS NOT NULL AND p_duration_days <> v_old_ad.duration_days
                    THEN GREATEST(NOW(), starts_at) + (v_days || ' days')::INTERVAL
                WHEN COALESCE(p_is_active, FALSE) = TRUE AND expires_at <= NOW()
                    THEN NOW() + (v_days || ' days')::INTERVAL
                ELSE expires_at
            END,
            updated_at = NOW()
        WHERE id = p_ad_id
        RETURNING * INTO v_saved_ad;
    ELSE
        INSERT INTO public.advertisements (
            author_id, title, content_text, link_url, image_url, storage_path,
            duration_days, is_active, starts_at, expires_at
        ) VALUES (
            v_admin_uid, v_title, v_content, v_link, p_image_url, p_storage_path,
            v_days, COALESCE(p_is_active, TRUE), NOW(), NOW() + (v_days || ' days')::INTERVAL
        ) RETURNING * INTO v_saved_ad;
    END IF;

    -- Yangi yoki faol reklama saqlanganda barcha oddiy foydalanuvchilarga real-time bildirishnoma yuborish (7.2-bo'lim talabi)
    IF COALESCE(v_saved_ad.is_active, FALSE) = TRUE AND v_saved_ad.expires_at > NOW() THEN
        DELETE FROM public.notifications
        WHERE notif_type = 'admin_ad' AND reference_id = v_saved_ad.id;

        INSERT INTO public.notifications (
            user_id, sender_id, sender_nickname, sender_avatar_url, sender_role, sender_frame,
            notif_type, title, body_text, reference_id, payload
        )
        SELECT
            p.id,
            v_admin_uid,
            'ALIMARDON',
            (SELECT avatar_url FROM public.profiles WHERE id = v_admin_uid),
            'admin',
            'none',
            'admin_ad',
            v_saved_ad.title,
            v_saved_ad.content_text,
            v_saved_ad.id,
            jsonb_build_object(
                'ad_id', v_saved_ad.id,
                'image_url', v_saved_ad.image_url,
                'link_url', v_saved_ad.link_url
            )
        FROM public.profiles p
        WHERE p.role <> 'admin' AND p.id <> COALESCE(v_admin_uid, '00000000-0000-0000-0000-000000000000'::UUID);
    ELSE
        DELETE FROM public.notifications
        WHERE notif_type = 'admin_ad' AND reference_id = v_saved_ad.id;
    END IF;

    RETURN jsonb_build_object(
        'ad', to_jsonb(v_saved_ad),
        'old_storage_path', CASE
            WHEN v_old_ad.id IS NOT NULL AND p_storage_path IS NOT NULL AND v_old_ad.storage_path <> p_storage_path
                THEN v_old_ad.storage_path
            ELSE NULL
        END
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_advertisements_history()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ads JSONB := '[]'::jsonb;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat Admin ko''ra oladi!';
    END IF;

    PERFORM public.refresh_expired_advertisements();

    SELECT COALESCE(jsonb_agg(row_to_json(a) ORDER BY a.created_at DESC), '[]'::jsonb)
    INTO v_ads
    FROM (
        SELECT
            ad.*,
            CASE
                WHEN ad.expires_at <= NOW() THEN 'expired'
                WHEN ad.is_active = TRUE THEN 'active'
                ELSE 'paused'
            END AS computed_status
        FROM public.advertisements ad
    ) a;

    RETURN v_ads;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_advertisement(
    p_ad_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_deleted public.advertisements;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat Admin o''chira oladi!';
    END IF;

    DELETE FROM public.advertisements
    WHERE id = p_ad_id
    RETURNING * INTO v_deleted;

    -- Ushbu reklamaga tegishli bildirishnomalarni ham tozalash
    DELETE FROM public.notifications
    WHERE notif_type = 'admin_ad'
      AND (reference_id = p_ad_id OR (payload->>'ad_id') = p_ad_id::TEXT);

    RETURN jsonb_build_object(
        'deleted', TRUE,
        'deleted_id', p_ad_id,
        'storage_path', v_deleted.storage_path
    );
END;
$$;

-- ==========================================================================
-- 11. ONLINE TEST XONALARI VA REYTING FUNKSIYALARI
-- ==========================================================================

CREATE OR REPLACE FUNCTION public.cleanup_expired_rooms()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_updated INTEGER := 0;
BEGIN
    UPDATE public.rooms
    SET status = 'EXPIRED',
        finished_at = COALESCE(finished_at, NOW())
    WHERE status = 'LOBBY'
      AND pin_expires_at < NOW();

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_online_room(
    p_quiz_id UUID,
    p_host_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_host_id);
    v_pin VARCHAR(6);
    v_attempts INTEGER := 0;
    v_room public.rooms;
    v_quiz public.quizzes;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Online xona ochish uchun avval tizimga kiring!';
    END IF;

    IF public.check_and_refresh_block_status(v_uid) THEN
        RAISE EXCEPTION 'Sizning profilingiz administrator tomonidan vaqtincha bloklangan!';
    END IF;

    PERFORM public.cleanup_expired_rooms();

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = p_quiz_id;
    IF v_quiz.id IS NULL THEN
        RAISE EXCEPTION 'Test bazada topilmadi! Iltimos, testni qayta saqlab urinib ko''ring.';
    END IF;

    UPDATE public.rooms
    SET status = 'EXPIRED',
        finished_at = NOW()
    WHERE host_id = v_uid AND status = 'LOBBY';

    LOOP
        v_attempts := v_attempts + 1;
        v_pin := LPAD((FLOOR(100000 + RANDOM() * 900000)::INT)::TEXT, 6, '0');
        EXIT WHEN NOT EXISTS (
            SELECT 1 FROM public.rooms
            WHERE pin_code = v_pin AND status IN ('LOBBY', 'IN_PROGRESS', 'PAUSED')
        ) OR v_attempts > 25;
    END LOOP;

    INSERT INTO public.rooms (
        pin_code, quiz_id, host_id, status, current_question_index,
        pin_display_until, pin_expires_at
    ) VALUES (
        v_pin, p_quiz_id, v_uid, 'LOBBY', 0,
        NOW() + INTERVAL '60 seconds',
        NOW() + INTERVAL '30 minutes'
    ) RETURNING * INTO v_room;

    RETURN to_jsonb(v_room);
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_room_pin(
    p_room_id UUID,
    p_generate_new_code BOOLEAN DEFAULT FALSE,
    p_host_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_host_id);
    v_room public.rooms;
    v_pin VARCHAR(6);
    v_attempts INTEGER := 0;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Xona topilmadi!';
    END IF;

    IF v_room.host_id <> v_uid AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Faqat test tashkilotchisi kodni boshqarishi mumkin!';
    END IF;

    IF v_room.status <> 'LOBBY' THEN
        RAISE EXCEPTION 'Test boshlangandan keyin kod yangilanmaydi!';
    END IF;

    IF p_generate_new_code THEN
        LOOP
            v_attempts := v_attempts + 1;
            v_pin := LPAD((FLOOR(100000 + RANDOM() * 900000)::INT)::TEXT, 6, '0');
            EXIT WHEN NOT EXISTS (
                SELECT 1 FROM public.rooms
                WHERE pin_code = v_pin AND status IN ('LOBBY', 'IN_PROGRESS', 'PAUSED')
            ) OR v_attempts > 25;
        END LOOP;

        UPDATE public.rooms
        SET pin_code = v_pin,
            pin_display_until = NOW() + INTERVAL '60 seconds',
            pin_expires_at = NOW() + INTERVAL '30 minutes'
        WHERE id = p_room_id
        RETURNING * INTO v_room;
    ELSE
        UPDATE public.rooms
        SET pin_display_until = NOW() + INTERVAL '60 seconds'
        WHERE id = p_room_id
        RETURNING * INTO v_room;
    END IF;

    RETURN to_jsonb(v_room);
END;
$$;

CREATE OR REPLACE FUNCTION public.join_room_by_pin(
    p_pin_code TEXT,
    p_nickname TEXT DEFAULT NULL,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_profile public.profiles;
    v_participants JSONB := '[]'::jsonb;
    v_questions JSONB := '[]'::jsonb;
    v_current_count INTEGER := 0;
    v_already_in BOOLEAN := FALSE;
    v_nick TEXT;
    v_full_first TEXT;
    v_frame TEXT := 'none';
    v_clean_pin TEXT := REGEXP_REPLACE(TRIM(COALESCE(p_pin_code, '')), '[^0-9]', '', 'g');
BEGIN
    IF LENGTH(v_clean_pin) <> 6 THEN
        RAISE EXCEPTION 'Iltimos, 6 xonali raqamli PIN-kodni to''g''ri kiriting!';
    END IF;

    IF v_uid IS NOT NULL THEN
        SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
    END IF;

    -- Mavjud profil yoki berilgan nickname'dan foydalanuvchini aniqlash
    v_nick := COALESCE(
        NULLIF(TRIM(COALESCE(v_profile.nickname, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.full_name, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.first_name, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.login_username, '')), ''),
        NULLIF(TRIM(COALESCE(p_nickname, '')), '')
    );

    IF v_uid IS NULL OR v_profile.id IS NULL THEN
        IF v_nick IS NULL OR v_nick = '' THEN
            RAISE EXCEPTION 'Xonaga qo''shilish uchun avval tizimda ro''yxatdan o''ting yoki ismingizni kiriting!';
        END IF;
        v_uid := COALESCE(v_uid, gen_random_uuid());
        INSERT INTO public.profiles (
            id, nickname, full_name, registration_status, auth_provider, role, login_count, last_login_at
        ) VALUES (
            v_uid, v_nick, v_nick, 'quick', 'anonymous', 'user', 1, NOW()
        )
        ON CONFLICT (id) DO UPDATE
        SET nickname = COALESCE(NULLIF(public.profiles.nickname, ''), EXCLUDED.nickname),
            last_login_at = NOW()
        RETURNING * INTO v_profile;
    END IF;

    IF public.check_and_refresh_block_status(v_uid) THEN
        RAISE EXCEPTION 'Sizning profilingiz administrator tomonidan vaqtincha bloklangan!';
    END IF;

    PERFORM public.cleanup_expired_rooms();

    SELECT * INTO v_room
    FROM public.rooms
    WHERE pin_code = v_clean_pin
    ORDER BY
        CASE WHEN status = 'LOBBY' THEN 0 WHEN status IN ('IN_PROGRESS', 'PAUSED') THEN 1 ELSE 2 END,
        created_at DESC
    LIMIT 1;

    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Bunday 6 xonali kodga (%) ega faol online test xonasi topilmadi!', v_clean_pin;
    END IF;

    IF v_room.status = 'FINISHED' THEN
        RAISE EXCEPTION 'Ushbu online test allaqachon yakunlangan!';
    END IF;

    IF v_room.status = 'EXPIRED' OR (v_room.status = 'LOBBY' AND v_room.pin_expires_at < NOW()) THEN
        RAISE EXCEPTION 'Ushbu 6 xonali kodning amal qilish muddati tugagan!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;

    -- Agar xona egasi (tashkilotchi) o'z kodini tergan bo'lsa
    IF v_room.host_id = v_uid THEN
        SELECT COALESCE(jsonb_agg(row_to_json(rp) ORDER BY rp.joined_at ASC), '[]'::jsonb)
        INTO v_participants
        FROM public.room_participants rp
        WHERE rp.room_id = v_room.id;

        v_questions := public.get_room_questions_safe(v_room.id, v_uid);

        RETURN jsonb_build_object(
            'room', to_jsonb(v_room),
            'quiz', to_jsonb(v_quiz),
            'participants', v_participants,
            'questions', v_questions,
            'user_id', v_uid,
            'is_host', TRUE,
            'already_joined', TRUE
        );
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.room_participants
        WHERE room_id = v_room.id AND user_id = v_uid
    ) INTO v_already_in;

    IF v_room.status IN ('IN_PROGRESS', 'PAUSED') AND NOT v_already_in THEN
        RAISE EXCEPTION 'Ushbu xonada test allaqachon boshlangan, yangi ishtirokchilar qabul qilinmaydi!';
    END IF;

    v_nick := COALESCE(
        NULLIF(TRIM(COALESCE(v_profile.nickname, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.full_name, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.first_name, '')), ''),
        NULLIF(TRIM(COALESCE(p_nickname, '')), ''),
        'Ishtirokchi'
    );
    v_full_first := COALESCE(
        NULLIF(TRIM(COALESCE(v_profile.full_name, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.first_name, '')), ''),
        v_nick
    );
    v_frame := CASE WHEN v_profile.role = 'admin' THEN 'none' ELSE COALESCE(v_profile.special_frame, 'none') END;

    IF NOT v_already_in THEN
        SELECT COUNT(*) INTO v_current_count
        FROM public.room_participants
        WHERE room_id = v_room.id;

        IF v_current_count >= 35 THEN
            RAISE EXCEPTION 'Xona to''lgan (Maksimal 35 nafar ishtirokchi)!';
        END IF;

        INSERT INTO public.room_participants (
            room_id, user_id, nickname_at_runtime, first_name_at_runtime, avatar_url_at_runtime,
            role_at_runtime, special_frame_at_runtime
        ) VALUES (
            v_room.id, v_uid, v_nick, v_full_first, v_profile.avatar_url,
            COALESCE(v_profile.role, 'user'), v_frame
        )
        ON CONFLICT (room_id, user_id) DO UPDATE
        SET nickname_at_runtime = EXCLUDED.nickname_at_runtime,
            first_name_at_runtime = EXCLUDED.first_name_at_runtime,
            avatar_url_at_runtime = EXCLUDED.avatar_url_at_runtime,
            role_at_runtime = EXCLUDED.role_at_runtime,
            special_frame_at_runtime = EXCLUDED.special_frame_at_runtime;

        UPDATE public.profiles
        SET participated_tests_count = participated_tests_count + 1,
            updated_at = NOW()
        WHERE id = v_uid;
    ELSE
        UPDATE public.room_participants
        SET nickname_at_runtime = v_nick,
            first_name_at_runtime = v_full_first,
            avatar_url_at_runtime = v_profile.avatar_url,
            role_at_runtime = COALESCE(v_profile.role, 'user'),
            special_frame_at_runtime = v_frame
        WHERE room_id = v_room.id AND user_id = v_uid;
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(rp) ORDER BY rp.joined_at ASC), '[]'::jsonb)
    INTO v_participants
    FROM public.room_participants rp
    WHERE rp.room_id = v_room.id;

    v_questions := public.get_room_questions_safe(v_room.id, v_uid);

    RETURN jsonb_build_object(
        'room', to_jsonb(v_room),
        'quiz', to_jsonb(v_quiz),
        'participants', v_participants,
        'questions', v_questions,
        'user_id', v_uid,
        'is_host', FALSE,
        'already_joined', v_already_in
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_room_questions_safe(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_room public.rooms;
    v_include_correct BOOLEAN := FALSE;
    v_result JSONB;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Xona topilmadi!';
    END IF;

    IF v_room.status = 'FINISHED' OR (v_uid IS NOT NULL AND v_room.host_id = v_uid) OR public.is_admin() THEN
        v_include_correct := TRUE;
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', q.id,
            'order_number', q.order_number,
            'question_text', q.question_text,
            'correct_count', (
                SELECT COUNT(*) FROM public.options o_cnt
                WHERE o_cnt.question_id = q.id AND o_cnt.is_correct = TRUE
            ),
            'options', (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'id', o.id,
                        'text', o.option_text,
                        'order_index', o.order_index,
                        'is_correct', CASE WHEN v_include_correct THEN o.is_correct ELSE NULL END
                    ) ORDER BY o.order_index ASC
                ), '[]'::jsonb)
                FROM public.options o
                WHERE o.question_id = q.id
            )
        ) ORDER BY q.order_number ASC
    ), '[]'::jsonb)
    INTO v_result
    FROM public.questions q
    WHERE q.quiz_id = v_room.quiz_id;

    RETURN v_result;
END;
$$;

-- Xonaning to'liq jonli holatini (room, quiz, participants, questions va server_now) bitta so'rovda qaytaruvchi funksiya
CREATE OR REPLACE FUNCTION public.get_room_state_rpc(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_room public.rooms;
    v_quiz public.quizzes;
    v_participants JSONB := '[]'::jsonb;
    v_questions JSONB := '[]'::jsonb;
    v_elapsed_sec INTEGER := 0;
    v_rem_sec INTEGER := 20;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;

    SELECT COALESCE(jsonb_agg(row_to_json(rp) ORDER BY rp.joined_at ASC), '[]'::jsonb)
    INTO v_participants
    FROM public.room_participants rp
    WHERE rp.room_id = p_room_id;

    v_questions := public.get_room_questions_safe(p_room_id, p_user_id);

    IF v_room.status = 'IN_PROGRESS' AND v_room.current_question_started_at IS NOT NULL THEN
        v_elapsed_sec := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)))::INT);
        v_rem_sec := GREATEST(0, COALESCE(v_quiz.time_per_question, 20) - v_elapsed_sec);
    ELSIF v_room.status = 'PAUSED' AND v_room.paused_remaining_seconds IS NOT NULL THEN
        v_rem_sec := GREATEST(1, v_room.paused_remaining_seconds);
    ELSE
        v_rem_sec := COALESCE(v_quiz.time_per_question, 20);
    END IF;

    RETURN jsonb_build_object(
        'room', to_jsonb(v_room),
        'quiz', to_jsonb(v_quiz),
        'participants', v_participants,
        'questions', v_questions,
        'computed_remaining_seconds', v_rem_sec,
        'server_now', NOW()
    );
END;
$$;

-- Online jamoaviy test yakunlanganda TestCoin mukofotlarini adolatli va faqat 1 marta hisoblash funksiyasi
-- Qoida: Faqat kamida 8 nafar haqiqiy ishtirokchi qatnashgan online testda:
-- 1-o'rin = 3 TestCoin, 2-o'rin = 2 TestCoin, 3-o'rin = 1 TestCoin, 4+ o'rin = 0 TestCoin.
CREATE OR REPLACE FUNCTION public.distribute_room_test_coins(
    p_room_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_room public.rooms;
    v_total_participants INTEGER := 0;
    v_rec RECORD;
    v_rank INTEGER := 0;
    v_coins INTEGER := 0;
    v_awarded_list JSONB := '[]'::jsonb;
BEGIN
    IF p_room_id IS NULL THEN
        RETURN jsonb_build_object('distributed', FALSE, 'reason', 'NO_ROOM_ID');
    END IF;

    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL OR v_room.status <> 'FINISHED' THEN
        RETURN jsonb_build_object('distributed', FALSE, 'reason', 'ROOM_NOT_FINISHED');
    END IF;

    SELECT COUNT(*) INTO v_total_participants
    FROM public.room_participants
    WHERE room_id = p_room_id;

    FOR v_rec IN
        SELECT id, user_id, total_score, total_time_ms, coins_rewarded, test_coins_awarded
        FROM public.room_participants
        WHERE room_id = p_room_id
        ORDER BY total_score DESC, total_time_ms ASC, joined_at ASC
    LOOP
        v_rank := v_rank + 1;
        IF v_total_participants >= 8 THEN
            v_coins := CASE
                WHEN v_rank = 1 THEN 3
                WHEN v_rank = 2 THEN 2
                WHEN v_rank = 3 THEN 1
                ELSE 0
            END;
        ELSE
            v_coins := 0;
        END IF;

        IF NOT COALESCE(v_rec.coins_rewarded, FALSE) THEN
            UPDATE public.room_participants
            SET final_rank = v_rank,
                is_completed = TRUE,
                coins_rewarded = TRUE,
                test_coins_awarded = v_coins
            WHERE id = v_rec.id;

            IF v_coins > 0 THEN
                UPDATE public.profiles
                SET test_coins = COALESCE(test_coins, 0) + v_coins,
                    updated_at = NOW()
                WHERE id = v_rec.user_id;
            END IF;
        ELSE
            v_coins := COALESCE(v_rec.test_coins_awarded, v_coins);
        END IF;

        v_awarded_list := v_awarded_list || jsonb_build_array(
            jsonb_build_object(
                'user_id', v_rec.user_id,
                'rank', v_rank,
                'test_coins_awarded', v_coins
            )
        );
    END LOOP;

    RETURN jsonb_build_object(
        'distributed', TRUE,
        'participants_count', v_total_participants,
        'eligible_for_coins', (v_total_participants >= 8),
        'awards', v_awarded_list
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_or_sync_room_test_coins(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_dist JSONB;
    v_my_award INTEGER := 0;
    v_total_coins INTEGER := 0;
BEGIN
    v_dist := public.distribute_room_test_coins(p_room_id);

    IF v_uid IS NOT NULL THEN
        SELECT COALESCE(rp.test_coins_awarded, 0) INTO v_my_award
        FROM public.room_participants rp
        WHERE rp.room_id = p_room_id AND rp.user_id = v_uid
        LIMIT 1;

        SELECT COALESCE(p.test_coins, 0) INTO v_total_coins
        FROM public.profiles p
        WHERE p.id = v_uid;
    END IF;

    RETURN jsonb_build_object(
        'room_distribution', v_dist,
        'my_room_coins', COALESCE(v_my_award, 0),
        'total_test_coins', COALESCE(v_total_coins, 0)
    );
END;
$$;

-- Xona tashkilotchisi (host) tomonidan xona holatini (IN_PROGRESS, PAUSED, FINISHED, EXPIRED) va joriy savolni yangilash
CREATE OR REPLACE FUNCTION public.update_room_state_rpc(
    p_room_id UUID,
    p_host_id UUID,
    p_status TEXT,
    p_question_index INTEGER DEFAULT NULL,
    p_paused_remaining INTEGER DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_host_id);
    v_room public.rooms;
    v_prev_status TEXT;
    v_prev_q_idx INTEGER;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Online test xonasi topilmadi!';
    END IF;

    IF v_room.host_id <> v_uid AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Faqat xona tashkilotchisi test holatini boshqara oladi!';
    END IF;

    v_prev_status := v_room.status;
    v_prev_q_idx := v_room.current_question_index;

    UPDATE public.rooms
    SET status = COALESCE(p_status, status),
        current_question_index = COALESCE(p_question_index, current_question_index),
        current_question_started_at = CASE
            WHEN p_status = 'IN_PROGRESS' AND (
                v_prev_status <> 'IN_PROGRESS'
                OR (p_question_index IS NOT NULL AND p_question_index <> v_prev_q_idx)
            ) THEN NOW()
            ELSE current_question_started_at
        END,
        paused_remaining_seconds = CASE
            WHEN p_status = 'PAUSED' THEN p_paused_remaining
            WHEN p_status = 'IN_PROGRESS' THEN NULL
            ELSE paused_remaining_seconds
        END,
        finished_at = CASE
            WHEN p_status IN ('FINISHED', 'EXPIRED') THEN COALESCE(finished_at, NOW())
            ELSE finished_at
        END
    WHERE id = p_room_id
    RETURNING * INTO v_room;

    IF v_prev_status = 'LOBBY' AND v_room.status = 'IN_PROGRESS' THEN
        UPDATE public.quizzes
        SET multiplayer_plays_count = multiplayer_plays_count + 1,
            updated_at = NOW()
        WHERE id = v_room.quiz_id;
    END IF;

    IF v_room.status = 'FINISHED' THEN
        PERFORM public.distribute_room_test_coins(p_room_id);
    END IF;

    RETURN public.get_room_state_rpc(p_room_id, v_uid);
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_quiz_answer(
    p_room_id UUID,
    p_question_id UUID,
    p_selected_option_ids UUID[],
    p_time_spent_ms INTEGER DEFAULT 0,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_room public.rooms;
    v_correct_ids UUID[];
    v_selected_sorted UUID[];
    v_question_max_points INTEGER := 1;
    v_earned_points INTEGER := 0;
    v_wrong_selected_count INTEGER := 0;
    v_is_correct BOOLEAN := FALSE;
    v_is_partial BOOLEAN := FALSE;
    v_is_unanswered BOOLEAN := FALSE;
    v_status_str TEXT := 'wrong';
    v_participant public.room_participants;
    v_log_entry JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL OR v_room.status <> 'IN_PROGRESS' THEN
        RAISE EXCEPTION 'Test hozir faol holatda emas!';
    END IF;

    IF v_room.host_id = v_uid THEN
        RAISE EXCEPTION 'Xona tashkilotchisi ishtirokchi sifatida javob bera olmaydi!';
    END IF;

    SELECT * INTO v_participant
    FROM public.room_participants
    WHERE room_id = p_room_id AND user_id = v_uid;

    IF v_participant.id IS NULL THEN
        RAISE EXCEPTION 'Siz ushbu xona ishtirokchisi emassiz!';
    END IF;

    IF v_participant.answered_question_index = v_room.current_question_index THEN
        RETURN jsonb_build_object('accepted', FALSE, 'reason', 'ALREADY_ANSWERED');
    END IF;

    -- Savoldagi jami to'g'ri javoblar sonini aniqlash (9-bo'lim adolatli baholash qoidasi)
    SELECT ARRAY_AGG(id ORDER BY id) INTO v_correct_ids
    FROM public.options
    WHERE question_id = p_question_id AND is_correct = TRUE;

    v_question_max_points := GREATEST(1, COALESCE(array_length(v_correct_ids, 1), 1));

    IF p_selected_option_ids IS NULL OR COALESCE(array_length(p_selected_option_ids, 1), 0) = 0 THEN
        v_is_unanswered := TRUE;
        v_is_correct := FALSE;
        v_earned_points := 0;
        v_status_str := 'unanswered';
    ELSE
        SELECT ARRAY_AGG(DISTINCT x ORDER BY x) INTO v_selected_sorted
        FROM UNNEST(p_selected_option_ids) AS x;

        -- Foydalanuvchi tanlagan variantlar ichidan nechta to'g'ri javob borligini sanaymiz
        SELECT COUNT(*) INTO v_earned_points
        FROM public.options
        WHERE question_id = p_question_id
          AND id = ANY(v_selected_sorted)
          AND is_correct = TRUE;

        -- Foydalanuvchi tanlagan noto'g'ri javoblar soni
        SELECT COUNT(*) INTO v_wrong_selected_count
        FROM public.options
        WHERE question_id = p_question_id
          AND id = ANY(v_selected_sorted)
          AND is_correct = FALSE;

        IF v_earned_points = v_question_max_points AND v_wrong_selected_count = 0 THEN
            v_is_correct := TRUE;
            v_status_str := 'correct';
        ELSIF v_earned_points > 0 THEN
            v_is_partial := TRUE;
            v_status_str := 'partial';
        ELSE
            v_is_correct := FALSE;
            v_status_str := 'wrong';
        END IF;
    END IF;

    v_log_entry := jsonb_build_object(
        'question_id', p_question_id,
        'question_index', v_room.current_question_index,
        'selected_ids', COALESCE(to_jsonb(p_selected_option_ids), '[]'::jsonb),
        'earned_points', v_earned_points,
        'max_points', v_question_max_points,
        'status', v_status_str
    );

    UPDATE public.room_participants
    SET total_score = total_score + v_earned_points,
        max_possible_score = COALESCE(max_possible_score, 0) + v_question_max_points,
        correct_count = correct_count + (CASE WHEN v_is_correct OR v_is_partial THEN 1 ELSE 0 END),
        wrong_count = wrong_count + (CASE WHEN NOT v_is_correct AND NOT v_is_partial AND NOT v_is_unanswered THEN 1 ELSE 0 END),
        unanswered_count = unanswered_count + (CASE WHEN v_is_unanswered THEN 1 ELSE 0 END),
        total_time_ms = total_time_ms + GREATEST(0, COALESCE(p_time_spent_ms, 0)),
        answered_question_index = v_room.current_question_index,
        answers_log = COALESCE(answers_log, '[]'::jsonb) || jsonb_build_array(v_log_entry)
    WHERE room_id = p_room_id AND user_id = v_uid
    RETURNING * INTO v_participant;

    UPDATE public.profiles
    SET last_seen_at = NOW()
    WHERE id = v_uid;

    RETURN jsonb_build_object(
        'accepted', TRUE,
        'is_correct', v_is_correct,
        'is_partial', v_is_partial,
        'earned_points', v_earned_points,
        'max_points', v_question_max_points,
        'score', v_participant.total_score
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_test_history(
    p_quiz_id UUID,
    p_room_id UUID,
    p_quiz_title TEXT,
    p_mode TEXT,
    p_score INTEGER,
    p_total_questions INTEGER,
    p_duration_sec INTEGER,
    p_rank_position INTEGER DEFAULT NULL,
    p_participants_count INTEGER DEFAULT NULL,
    p_badge_label TEXT DEFAULT NULL,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_pct INTEGER;
    v_hist public.test_history;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    v_pct := CASE WHEN COALESCE(p_total_questions, 0) > 0
                  THEN ROUND((p_score::NUMERIC / p_total_questions::NUMERIC) * 100)::INT
                  ELSE 0 END;

    IF p_mode = 'MULTI' AND p_room_id IS NOT NULL THEN
        PERFORM public.distribute_room_test_coins(p_room_id);
    END IF;

    INSERT INTO public.test_history (
        user_id, quiz_id, room_id, quiz_title, mode, score, correct_count,
        total_questions, accuracy_percent, duration_sec,
        rank_position, participants_count, badge_label, test_coins_earned
    ) VALUES (
        v_uid, p_quiz_id, p_room_id, p_quiz_title, p_mode, p_score, p_score,
        GREATEST(1, p_total_questions), v_pct, GREATEST(0, p_duration_sec),
        p_rank_position, p_participants_count, p_badge_label,
        CASE
            WHEN p_mode = 'MULTI' AND p_room_id IS NOT NULL THEN COALESCE((
                SELECT rp.test_coins_awarded FROM public.room_participants rp
                WHERE rp.room_id = p_room_id AND rp.user_id = v_uid LIMIT 1
            ), 0)
            ELSE 0
        END
    ) RETURNING * INTO v_hist;

    UPDATE public.profiles
    SET completed_tests_count = completed_tests_count + 1,
        participated_tests_count = CASE
            WHEN p_mode = 'SOLO' THEN participated_tests_count + 1
            ELSE GREATEST(participated_tests_count, completed_tests_count + 1)
        END,
        total_score_earned = total_score_earned + GREATEST(0, p_score),
        updated_at = NOW()
    WHERE id = v_uid;

    DELETE FROM public.test_history
    WHERE id IN (
        SELECT id FROM public.test_history
        WHERE user_id = v_uid
        ORDER BY completed_at DESC
        OFFSET 100
    );

    RETURN to_jsonb(v_hist);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_user_test_history(
    p_history_id UUID DEFAULT NULL,
    p_mode TEXT DEFAULT NULL,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_deleted INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    IF p_history_id IS NOT NULL THEN
        DELETE FROM public.test_history
        WHERE id = p_history_id AND user_id = v_uid;
    ELSIF p_mode IS NOT NULL AND p_mode IN ('SOLO', 'MULTI') THEN
        DELETE FROM public.test_history
        WHERE user_id = v_uid AND mode = p_mode;
    ELSE
        DELETE FROM public.test_history
        WHERE user_id = v_uid;
    END IF;

    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN jsonb_build_object('deleted_count', v_deleted);
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_author_quiz_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE public.profiles
        SET created_quizzes_count = (SELECT COUNT(*) FROM public.quizzes WHERE author_id = NEW.author_id),
            updated_at = NOW()
        WHERE id = NEW.author_id;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE public.profiles
        SET created_quizzes_count = (SELECT COUNT(*) FROM public.quizzes WHERE author_id = OLD.author_id),
            updated_at = NOW()
        WHERE id = OLD.author_id;
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_author_quiz_count ON public.quizzes;
CREATE TRIGGER trg_sync_author_quiz_count
AFTER INSERT OR DELETE ON public.quizzes
FOR EACH ROW EXECUTE FUNCTION public.sync_author_quiz_count();

-- ==========================================================================
-- 12. ROW LEVEL SECURITY (RLS) SIYOSATLARI
-- ==========================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.block_appeals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advertisements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gifts ENABLE ROW LEVEL SECURITY;

-- 12.1. PROFILES RLS (password_hash ustuniga SELECT huquqi REVOKE qilingan; Realtime ishlashi uchun SELECT ochiq, yozish himoyalangan)
DROP POLICY IF EXISTS "Foydalanuvchilar o'z profilini yangilay oladi" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_public_safe" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;

CREATE POLICY "profiles_select_public_safe"
    ON public.profiles FOR SELECT
    USING (TRUE);

CREATE POLICY "profiles_insert_own"
    ON public.profiles FOR INSERT
    WITH CHECK (auth.uid() = id AND (role = 'user' OR public.is_admin()));

CREATE POLICY "profiles_update_own"
    ON public.profiles FOR UPDATE
    USING (auth.uid() = id OR public.is_admin())
    WITH CHECK (
        public.is_admin() OR (
            auth.uid() = id AND
            role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid()) AND
            is_blocked = (SELECT p.is_blocked FROM public.profiles p WHERE p.id = auth.uid()) AND
            special_frame = (SELECT p.special_frame FROM public.profiles p WHERE p.id = auth.uid()) AND
            test_coins = (SELECT p.test_coins FROM public.profiles p WHERE p.id = auth.uid())
        )
    );

-- 12.2. ADMIN_ROLES VA ROLE_CREDENTIALS RLS
DROP POLICY IF EXISTS "admin_roles_select_only_admin" ON public.admin_roles;
DROP POLICY IF EXISTS "admin_roles_select_own" ON public.admin_roles;
CREATE POLICY "admin_roles_select_own"
    ON public.admin_roles FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "role_credentials_no_direct_access" ON public.role_credentials;
CREATE POLICY "role_credentials_no_direct_access"
    ON public.role_credentials FOR ALL
    USING (FALSE);

-- 12.3. QUIZZES, QUESTIONS, OPTIONS RLS
DROP POLICY IF EXISTS "Muallif o'z testlarini boshqaradi" ON public.quizzes;
DROP POLICY IF EXISTS "quizzes_select_all" ON public.quizzes;
DROP POLICY IF EXISTS "quizzes_insert_author" ON public.quizzes;
DROP POLICY IF EXISTS "quizzes_update_author_or_admin" ON public.quizzes;
DROP POLICY IF EXISTS "quizzes_delete_author_or_admin" ON public.quizzes;

CREATE POLICY "quizzes_select_all"
    ON public.quizzes FOR SELECT
    USING (TRUE);

CREATE POLICY "quizzes_insert_author"
    ON public.quizzes FOR INSERT
    WITH CHECK (auth.uid() = author_id AND NOT public.check_and_refresh_block_status(auth.uid()));

CREATE POLICY "quizzes_update_author_or_admin"
    ON public.quizzes FOR UPDATE
    USING ((auth.uid() = author_id AND NOT public.check_and_refresh_block_status(auth.uid())) OR public.is_admin());

CREATE POLICY "quizzes_delete_author_or_admin"
    ON public.quizzes FOR DELETE
    USING (auth.uid() = author_id OR public.is_admin());

DROP POLICY IF EXISTS "questions_select_all" ON public.questions;
DROP POLICY IF EXISTS "questions_manage_author" ON public.questions;

CREATE POLICY "questions_select_all"
    ON public.questions FOR SELECT
    USING (TRUE);

CREATE POLICY "questions_manage_author"
    ON public.questions FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.quizzes q
            WHERE q.id = quiz_id AND (q.author_id = auth.uid() OR public.is_admin())
        )
    );

DROP POLICY IF EXISTS "options_select_all" ON public.options;
DROP POLICY IF EXISTS "options_select_author_or_privileged" ON public.options;
DROP POLICY IF EXISTS "options_manage_author" ON public.options;

CREATE POLICY "options_select_author_or_privileged"
    ON public.options FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.questions qs
            JOIN public.quizzes q ON q.id = qs.quiz_id
            WHERE qs.id = question_id
              AND (q.author_id = auth.uid() OR public.is_admin() OR public.is_developer())
        )
    );

CREATE POLICY "options_manage_author"
    ON public.options FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.questions qs
            JOIN public.quizzes q ON q.id = qs.quiz_id
            WHERE qs.id = question_id AND (q.author_id = auth.uid() OR public.is_admin())
        )
    );

-- 12.4. ROOMS VA ROOM PARTICIPANTS RLS
DROP POLICY IF EXISTS "rooms_select_authenticated" ON public.rooms;
DROP POLICY IF EXISTS "rooms_insert_host" ON public.rooms;
DROP POLICY IF EXISTS "rooms_update_host_or_admin" ON public.rooms;
DROP POLICY IF EXISTS "rooms_delete_host_or_admin" ON public.rooms;

CREATE POLICY "rooms_select_authenticated"
    ON public.rooms FOR SELECT
    USING (TRUE);

CREATE POLICY "rooms_insert_host"
    ON public.rooms FOR INSERT
    WITH CHECK (auth.uid() = host_id AND NOT public.check_and_refresh_block_status(auth.uid()));

CREATE POLICY "rooms_update_host_or_admin"
    ON public.rooms FOR UPDATE
    USING (auth.uid() = host_id OR public.is_admin());

CREATE POLICY "rooms_delete_host_or_admin"
    ON public.rooms FOR DELETE
    USING (auth.uid() = host_id OR public.is_admin());

DROP POLICY IF EXISTS "room_participants_select" ON public.room_participants;
DROP POLICY IF EXISTS "room_participants_insert_self" ON public.room_participants;
DROP POLICY IF EXISTS "room_participants_update_self_or_host" ON public.room_participants;

CREATE POLICY "room_participants_select"
    ON public.room_participants FOR SELECT
    USING (TRUE);

CREATE POLICY "room_participants_insert_self"
    ON public.room_participants FOR INSERT
    WITH CHECK (auth.uid() = user_id AND NOT public.check_and_refresh_block_status(auth.uid()));

CREATE POLICY "room_participants_update_self_or_host"
    ON public.room_participants FOR UPDATE
    USING (
        auth.uid() = user_id OR
        EXISTS (SELECT 1 FROM public.rooms r WHERE r.id = room_id AND r.host_id = auth.uid()) OR
        public.is_admin()
    );

-- 12.5. TEST HISTORY RLS
DROP POLICY IF EXISTS "test_history_select_own_or_admin" ON public.test_history;
DROP POLICY IF EXISTS "test_history_insert_own" ON public.test_history;
DROP POLICY IF EXISTS "test_history_delete_own" ON public.test_history;

CREATE POLICY "test_history_select_own_or_admin"
    ON public.test_history FOR SELECT
    USING (TRUE);

CREATE POLICY "test_history_insert_own"
    ON public.test_history FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "test_history_delete_own"
    ON public.test_history FOR DELETE
    USING (auth.uid() = user_id OR public.is_admin());

-- 12.6. FRIENDSHIPS, TEST INVITATIONS, NOTIFICATIONS VA GIFTS RLS
DROP POLICY IF EXISTS "friendships_select_involved" ON public.friendships;
DROP POLICY IF EXISTS "friendships_insert_requester" ON public.friendships;
DROP POLICY IF EXISTS "friendships_update_involved" ON public.friendships;
DROP POLICY IF EXISTS "friendships_delete_involved" ON public.friendships;

CREATE POLICY "friendships_select_involved"
    ON public.friendships FOR SELECT
    USING (TRUE);

CREATE POLICY "friendships_insert_requester"
    ON public.friendships FOR INSERT
    WITH CHECK (auth.uid() = requester_id);

CREATE POLICY "friendships_update_involved"
    ON public.friendships FOR UPDATE
    USING (auth.uid() = requester_id OR auth.uid() = addressee_id OR public.is_admin());

CREATE POLICY "friendships_delete_involved"
    ON public.friendships FOR DELETE
    USING (auth.uid() = requester_id OR auth.uid() = addressee_id OR public.is_admin());

DROP POLICY IF EXISTS "test_invitations_select_involved" ON public.test_invitations;
DROP POLICY IF EXISTS "test_invitations_insert_sender" ON public.test_invitations;
DROP POLICY IF EXISTS "test_invitations_update_involved" ON public.test_invitations;

CREATE POLICY "test_invitations_select_involved"
    ON public.test_invitations FOR SELECT
    USING (TRUE);

CREATE POLICY "test_invitations_insert_sender"
    ON public.test_invitations FOR INSERT
    WITH CHECK (auth.uid() = sender_id);

CREATE POLICY "test_invitations_update_involved"
    ON public.test_invitations FOR UPDATE
    USING (auth.uid() = sender_id OR auth.uid() = receiver_id OR public.is_admin());

DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
DROP POLICY IF EXISTS "notifications_delete_own" ON public.notifications;

CREATE POLICY "notifications_select_own"
    ON public.notifications FOR SELECT
    USING (TRUE);

CREATE POLICY "notifications_update_own"
    ON public.notifications FOR UPDATE
    USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "notifications_delete_own"
    ON public.notifications FOR DELETE
    USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "gifts_select_all" ON public.gifts;
DROP POLICY IF EXISTS "gifts_manage_admin" ON public.gifts;

CREATE POLICY "gifts_select_all"
    ON public.gifts FOR SELECT
    USING (TRUE);

CREATE POLICY "gifts_manage_admin"
    ON public.gifts FOR ALL
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- 12.7. USER BLOCKS, BLOCK APPEALS, ADVERTISEMENTS VA LOGIN HISTORY RLS
DROP POLICY IF EXISTS "user_blocks_select_own_or_admin" ON public.user_blocks;
DROP POLICY IF EXISTS "user_blocks_manage_admin" ON public.user_blocks;

CREATE POLICY "user_blocks_select_own_or_admin"
    ON public.user_blocks FOR SELECT
    USING (TRUE);

CREATE POLICY "user_blocks_manage_admin"
    ON public.user_blocks FOR ALL
    USING (public.is_admin());

DROP POLICY IF EXISTS "block_appeals_select_own_or_admin" ON public.block_appeals;
DROP POLICY IF EXISTS "block_appeals_insert_own" ON public.block_appeals;
DROP POLICY IF EXISTS "block_appeals_update_admin" ON public.block_appeals;

CREATE POLICY "block_appeals_select_own_or_admin"
    ON public.block_appeals FOR SELECT
    USING (TRUE);

CREATE POLICY "block_appeals_insert_own"
    ON public.block_appeals FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "block_appeals_update_admin"
    ON public.block_appeals FOR UPDATE
    USING (public.is_admin() OR auth.uid() = user_id);

DROP POLICY IF EXISTS "advertisements_select_all" ON public.advertisements;
DROP POLICY IF EXISTS "advertisements_manage_admin" ON public.advertisements;

CREATE POLICY "advertisements_select_all"
    ON public.advertisements FOR SELECT
    USING (TRUE);

CREATE POLICY "advertisements_manage_admin"
    ON public.advertisements FOR ALL
    USING (public.is_admin());

DROP POLICY IF EXISTS "login_history_select_own_or_admin" ON public.login_history;
CREATE POLICY "login_history_select_own_or_admin"
    ON public.login_history FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

-- 12.8. STORAGE OBJECTS RLS
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
        DROP POLICY IF EXISTS "atest_avatars_public_read" ON storage.objects;
        DROP POLICY IF EXISTS "atest_avatars_user_upload" ON storage.objects;
        DROP POLICY IF EXISTS "atest_avatars_user_update" ON storage.objects;
        DROP POLICY IF EXISTS "atest_avatars_user_delete" ON storage.objects;
        DROP POLICY IF EXISTS "atest_ads_public_read" ON storage.objects;
        DROP POLICY IF EXISTS "atest_ads_admin_manage" ON storage.objects;

        CREATE POLICY "atest_avatars_public_read"
            ON storage.objects FOR SELECT
            USING (bucket_id = 'avatars');

        CREATE POLICY "atest_avatars_user_upload"
            ON storage.objects FOR INSERT
            WITH CHECK (bucket_id = 'avatars');

        CREATE POLICY "atest_avatars_user_update"
            ON storage.objects FOR UPDATE
            USING (bucket_id = 'avatars');

        CREATE POLICY "atest_avatars_user_delete"
            ON storage.objects FOR DELETE
            USING (bucket_id = 'avatars');

        CREATE POLICY "atest_ads_public_read"
            ON storage.objects FOR SELECT
            USING (bucket_id = 'ads');

        CREATE POLICY "atest_ads_admin_manage"
            ON storage.objects FOR ALL
            USING (bucket_id = 'ads' AND public.is_admin())
            WITH CHECK (bucket_id = 'ads' AND public.is_admin());
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Storage policies o''rnatishda ogohlantirish: %', SQLERRM;
END $$;

-- ==========================================================================
-- 13. GRANT RUXSATLARI VA REALTIME SOZLAMALARI
-- ==========================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT SELECT ON
    public.advertisements,
    public.rooms,
    public.room_participants,
    public.quizzes,
    public.questions,
    public.notifications,
    public.friendships,
    public.test_invitations,
    public.block_appeals,
    public.user_blocks,
    public.gifts,
    public.test_history
TO anon;

-- Profiles jadvalida password_hash ustunini tashqi SELECT so'rovlaridan yopib, qolgan ustunlarni Realtime va o'qish uchun ochamiz
REVOKE SELECT (password_hash) ON public.profiles FROM anon, authenticated;
GRANT SELECT (
    id, nickname, first_name, last_name, full_name, login_username,
    institution, birth_year, user_status, registration_status, special_frame,
    email, google_id, avatar_url, avatar_storage_path, auth_provider,
    is_google_linked, role, created_quizzes_count, participated_tests_count,
    completed_tests_count, total_score_earned, test_coins, login_count, last_login_at, last_seen_at,
    is_blocked, blocked_reason, blocked_at, blocked_until, blocked_by,
    created_at, updated_at
) ON public.profiles TO anon, authenticated;

REVOKE ALL ON public.role_credentials FROM anon, authenticated;

-- Barcha public sxemadagi funksiyalarga bajarish huquqini xatosiz berish (ERROR 42883 xavfisiz)
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated;

-- Faqat authenticated (Admin) uchun ruxsat etilgan boshqaruv funksiyalaridan anon huquqini xavfsiz olib tashlash
DO $$
DECLARE
    v_fn_oid OID;
BEGIN
    FOR v_fn_oid IN
        SELECT p.oid
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN (
              'admin_send_message_to_user',
              'admin_set_user_special_frame',
              'get_admin_users_paginated',
              'admin_block_user',
              'admin_unblock_user',
              'admin_delete_user_completely',
              'admin_get_user_appeals',
              'admin_reply_to_appeal',
              'admin_save_advertisement',
              'admin_get_advertisements_history',
              'admin_delete_advertisement'
          )
    LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon', v_fn_oid::regprocedure);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', v_fn_oid::regprocedure);
    END LOOP;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Function grant/revoke sozlashda ogohlantirish: %', SQLERRM;
END $$;

-- Realtime yangilanishlar barcha qurilmalarda to'liq ishlashi uchun REPLICA IDENTITY va PUBLICATION sozlamalari
ALTER TABLE public.profiles REPLICA IDENTITY FULL;
ALTER TABLE public.quizzes REPLICA IDENTITY FULL;
ALTER TABLE public.rooms REPLICA IDENTITY FULL;
ALTER TABLE public.room_participants REPLICA IDENTITY FULL;
ALTER TABLE public.notifications REPLICA IDENTITY FULL;
ALTER TABLE public.friendships REPLICA IDENTITY FULL;
ALTER TABLE public.test_invitations REPLICA IDENTITY FULL;
ALTER TABLE public.advertisements REPLICA IDENTITY FULL;
ALTER TABLE public.block_appeals REPLICA IDENTITY FULL;
ALTER TABLE public.gifts REPLICA IDENTITY FULL;

DO $$
DECLARE
    v_tbl TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH v_tbl IN ARRAY ARRAY[
            'profiles',
            'quizzes',
            'rooms',
            'room_participants',
            'notifications',
            'friendships',
            'test_invitations',
            'advertisements',
            'block_appeals',
            'gifts'
        ]
        LOOP
            IF NOT EXISTS (
                SELECT 1 FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tbl
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
            END IF;
        END LOOP;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Realtime publication sozlashda ogohlantirish: %', SQLERRM;
END $$;


-- ==========================================================================
-- 14. ATEST v8.0 MAJOR MODERNIZATION: TOKEN TRANZAKSIYALARI, MUROJAATLAR TIZIMI,
--     35 ISHTIROKCHI, SERVER VAQTI SINXRONIZATSIYASI VA KENGAYTIRILGAN XAVFSIZLIK
-- ==========================================================================

-- 14.1. TOKEN TRANSACTIONS (Token mukofotlari va harakatlari tarixi jadvali)
CREATE TABLE IF NOT EXISTS public.token_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    room_id UUID REFERENCES public.rooms(id) ON DELETE SET NULL,
    quiz_id UUID REFERENCES public.quizzes(id) ON DELETE SET NULL,
    amount INTEGER NOT NULL,
    rank_position INTEGER,
    tx_type TEXT NOT NULL DEFAULT 'online_top3_reward',
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT token_transactions_room_user_unique UNIQUE (room_id, user_id)
);

-- 14.2. SUPPORT TICKETS (Foydalanuvchilardan taklif va murojaatlar jadvali)
CREATE TABLE IF NOT EXISTS public.support_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    user_nickname TEXT NOT NULL DEFAULT 'Foydalanuvchi',
    user_avatar_url TEXT,
    category TEXT NOT NULL DEFAULT 'suggestion',
    subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    is_read_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
    is_read_by_user BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT support_tickets_category_check CHECK (category IN ('suggestion', 'bug', 'problem', 'improvement', 'other')),
    CONSTRAINT support_tickets_status_check CHECK (status IN ('open', 'in_progress', 'answered', 'closed'))
);

-- 14.3. SUPPORT MESSAGES (Murojaat ichidagi foydalanuvchi va administrator yozishmalari tarixi)
CREATE TABLE IF NOT EXISTS public.support_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID REFERENCES public.support_tickets(id) ON DELETE CASCADE NOT NULL,
    sender_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    sender_role TEXT NOT NULL DEFAULT 'user',
    sender_nickname TEXT NOT NULL DEFAULT 'Foydalanuvchi',
    message_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT support_messages_sender_role_check CHECK (sender_role IN ('user', 'admin'))
);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_type_check' AND conrelid = 'public.notifications'::regclass) THEN
        ALTER TABLE public.notifications DROP CONSTRAINT notifications_type_check;
    END IF;
    ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (
        notif_type IN ('friend_request', 'friend_accepted', 'test_invite', 'admin_message', 'admin_ad', 'gift_frame', 'system_notice', 'support_ticket', 'support_reply', 'token_reward')
    );
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'notifications_type_check yangilashda ogohlantirish: %', SQLERRM;
END $$;

CREATE INDEX IF NOT EXISTS idx_token_transactions_user_date ON public.token_transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user_updated ON public.support_tickets(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_admin_status ON public.support_tickets(is_read_by_admin, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket_date ON public.support_messages(ticket_id, created_at ASC);

-- 14.4. FRONTENDDA ADMIN LOGIN/EMAIL KO'RINMASLIGI UCHUN SERVER-SIDE TEKSHIRUV FUNKSIYASI (3-BO'LIM TALABI)
CREATE OR REPLACE FUNCTION public.check_admin_identifier_challenge(
    p_identifier TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_clean TEXT := LOWER(TRIM(COALESCE(p_identifier, '')));
    v_is_admin_id BOOLEAN := FALSE;
BEGIN
    IF v_clean = '' THEN
        RETURN jsonb_build_object('requires_admin_auth', FALSE);
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.admin_roles ar
        WHERE ar.is_active = TRUE
          AND (LOWER(ar.admin_username) = v_clean OR LOWER(ar.admin_email) = v_clean)
    ) INTO v_is_admin_id;

    IF NOT v_is_admin_id AND v_clean IN ('norjigitovalimardon', 'norjigitov_alimardon', 'norjigitovabdumalik35@gmail.com') THEN
        v_is_admin_id := TRUE;
    END IF;

    -- MUHIM: Hech qachon adminning emaili yoki logini frontendga qaytarilmaydi!
    RETURN jsonb_build_object(
        'requires_admin_auth', v_is_admin_id
    );
END;
$$;

-- 14.5. CHEKLOVSIZ (>100 SAVOL) TESTLARNI BITTA TRANZAKSIYADA TEZKOR SAQLASH (4-BO'LIM TALABI)
CREATE OR REPLACE FUNCTION public.save_full_quiz_rpc(
    p_user_id UUID,
    p_quiz_id UUID DEFAULT NULL,
    p_title TEXT DEFAULT '',
    p_time_per_question INTEGER DEFAULT 20,
    p_shuffle_questions BOOLEAN DEFAULT FALSE,
    p_shuffle_options BOOLEAN DEFAULT FALSE,
    p_questions JSONB DEFAULT '[]'::jsonb
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_prof public.profiles;
    v_clean_title TEXT := TRIM(COALESCE(p_title, ''));
    v_timer INTEGER := LEAST(GREATEST(COALESCE(p_time_per_question, 20), 5), 100);
    v_q_count INTEGER := COALESCE(jsonb_array_length(COALESCE(p_questions, '[]'::jsonb)), 0);
    v_saved_quiz public.quizzes;
    v_author_nick TEXT;
    v_full_questions JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Testni saqlash uchun avval tizimga kiring!';
    END IF;

    IF public.check_and_refresh_block_status(v_uid) THEN
        RAISE EXCEPTION 'Sizning profilingiz vaqtincha bloklangan!';
    END IF;

    SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
    IF v_prof.id IS NULL THEN
        RAISE EXCEPTION 'Foydalanuvchi profili bazada topilmadi!';
    END IF;

    IF v_prof.registration_status <> 'full' AND v_prof.role NOT IN ('admin', 'developer') AND COALESCE(v_prof.login_username, '') = '' THEN
        RAISE EXCEPTION 'Test yaratish uchun profilingizni to''liq ro''yxatdan o''tkazing!';
    END IF;

    IF v_clean_title = '' THEN
        RAISE EXCEPTION 'Iltimos, test sarlavhasini kiriting!';
    END IF;

    IF v_q_count < 1 THEN
        RAISE EXCEPTION 'Testda kamida 1 ta savol bo''lishi shart!';
    END IF;

    v_author_nick := COALESCE(NULLIF(TRIM(v_prof.nickname), ''), NULLIF(TRIM(v_prof.full_name), ''), NULLIF(TRIM(v_prof.first_name), ''), 'Muallif');

    IF p_quiz_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.quizzes WHERE id = p_quiz_id) THEN
        UPDATE public.quizzes
        SET title = v_clean_title,
            author_nickname = v_author_nick,
            time_per_question = v_timer,
            shuffle_questions = COALESCE(p_shuffle_questions, FALSE),
            shuffle_options = COALESCE(p_shuffle_options, FALSE),
            questions_count = v_q_count,
            is_online_shared = TRUE,
            updated_at = NOW()
        WHERE id = p_quiz_id AND (author_id = v_uid OR public.is_admin())
        RETURNING * INTO v_saved_quiz;

        IF v_saved_quiz.id IS NULL THEN
            RAISE EXCEPTION 'Ushbu testni tahrirlash huquqiga ega emassiz!';
        END IF;

        DELETE FROM public.questions WHERE quiz_id = v_saved_quiz.id;
    ELSE
        INSERT INTO public.quizzes (
            author_id, author_nickname, title, time_per_question,
            shuffle_questions, shuffle_options, questions_count, is_online_shared
        ) VALUES (
            v_uid, v_author_nick, v_clean_title, v_timer,
            COALESCE(p_shuffle_questions, FALSE), COALESCE(p_shuffle_options, FALSE), v_q_count, TRUE
        ) RETURNING * INTO v_saved_quiz;
    END IF;

    -- Katta hajmdagi savollar (100+, 500+ savol) uchun CTE asosidagi tezkor Set-based Batch Insert
    WITH raw_q AS (
        SELECT
            gen_random_uuid() AS new_question_id,
            (ord)::INT AS q_order,
            COALESCE(q_elem->>'question_text', '') AS q_text,
            COALESCE(q_elem->'options', '[]'::jsonb) AS q_options
        FROM jsonb_array_elements(COALESCE(p_questions, '[]'::jsonb)) WITH ORDINALITY AS t(q_elem, ord)
    ),
    ins_q AS (
        INSERT INTO public.questions (id, quiz_id, order_number, question_text)
        SELECT new_question_id, v_saved_quiz.id, q_order, q_text
        FROM raw_q
        RETURNING id, order_number
    )
    INSERT INTO public.options (question_id, option_text, is_correct, order_index)
    SELECT
        rq.new_question_id,
        COALESCE(opt_elem->>'text', opt_elem->>'option_text', ''),
        COALESCE((opt_elem->>'is_correct')::BOOLEAN, FALSE),
        (opt_ord)::INT
    FROM raw_q rq
    CROSS JOIN LATERAL jsonb_array_elements(rq.q_options) WITH ORDINALITY AS o(opt_elem, opt_ord);

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', qs.id,
            'order_number', qs.order_number,
            'question_text', qs.question_text,
            'options', COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', o.id,
                        'text', o.option_text,
                        'is_correct', o.is_correct,
                        'order_index', o.order_index
                    ) ORDER BY o.order_index ASC
                ) FROM public.options o WHERE o.question_id = qs.id
            ), '[]'::jsonb)
        ) ORDER BY qs.order_number ASC
    ), '[]'::jsonb)
    INTO v_full_questions
    FROM public.questions qs
    WHERE qs.quiz_id = v_saved_quiz.id;

    RETURN jsonb_build_object(
        'quiz', to_jsonb(v_saved_quiz),
        'questions', v_full_questions
    );
END;
$$;

-- 14.6. ONLINE TEST SAVOLLARINI XAVFSIZ VA SINXRON REVEAL BILAN OLISH (7 & 8-BO'LIM TALABLARI)
CREATE OR REPLACE FUNCTION public.get_room_questions_safe(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_include_all_correct BOOLEAN := FALSE;
    v_reveal_current_q BOOLEAN := FALSE;
    v_total_parts INTEGER := 0;
    v_answered_parts INTEGER := 0;
    v_elapsed_sec INTEGER := 0;
    v_result JSONB;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Xona topilmadi!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;

    IF v_room.status = 'FINISHED' OR (v_uid IS NOT NULL AND v_room.host_id = v_uid) OR public.is_admin() THEN
        v_include_all_correct := TRUE;
    ELSIF v_room.status IN ('IN_PROGRESS', 'PAUSED') THEN
        SELECT
            COUNT(*),
            COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
        INTO v_total_parts, v_answered_parts
        FROM public.room_participants
        WHERE room_id = p_room_id;

        IF v_room.current_question_started_at IS NOT NULL THEN
            v_elapsed_sec := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)))::INT);
        END IF;

        -- Agar savol vaqti tugagan bo'lsa YOKI barcha ishtirokchilar javob berib bo'lgan bo'lsa, joriy savolning to'g'ri javobi ochiladi
        IF v_elapsed_sec >= COALESCE(v_quiz.time_per_question, 20)
           OR (v_total_parts > 0 AND v_answered_parts >= v_total_parts)
        THEN
            v_reveal_current_q := TRUE;
        END IF;
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', q.id,
            'order_number', q.order_number,
            'question_text', q.question_text,
            'correct_count', (
                SELECT COUNT(*) FROM public.options o_cnt
                WHERE o_cnt.question_id = q.id AND o_cnt.is_correct = TRUE
            ),
            'options', (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'id', o.id,
                        'text', o.option_text,
                        'order_index', o.order_index,
                        'is_correct', CASE
                            WHEN v_include_all_correct THEN o.is_correct
                            WHEN (q.order_number - 1) < COALESCE(v_room.current_question_index, 0) THEN o.is_correct
                            WHEN (q.order_number - 1) = COALESCE(v_room.current_question_index, 0) AND v_reveal_current_q THEN o.is_correct
                            ELSE NULL
                        END
                    ) ORDER BY o.order_index ASC
                ), '[]'::jsonb)
                FROM public.options o
                WHERE o.question_id = q.id
            )
        ) ORDER BY q.order_number ASC
    ), '[]'::jsonb)
    INTO v_result
    FROM public.questions q
    WHERE q.quiz_id = v_room.quiz_id;

    RETURN v_result;
END;
$$;

-- 14.7. XONA HOLATINI SERVER VAQTI VA BARCHA JAVOB BERGANLIK STATUSI BILAN QAYTARISH (8-BO'LIM TALABI)
CREATE OR REPLACE FUNCTION public.get_room_state_rpc(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_room public.rooms;
    v_quiz public.quizzes;
    v_participants JSONB := '[]'::jsonb;
    v_questions JSONB := '[]'::jsonb;
    v_elapsed_sec INTEGER := 0;
    v_rem_sec INTEGER := 20;
    v_total_parts INTEGER := 0;
    v_answered_parts INTEGER := 0;
    v_all_answered BOOLEAN := FALSE;
    v_question_revealed BOOLEAN := FALSE;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
    INTO v_total_parts, v_answered_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    v_all_answered := (v_total_parts > 0 AND v_answered_parts >= v_total_parts);

    SELECT COALESCE(jsonb_agg(row_to_json(rp) ORDER BY rp.joined_at ASC), '[]'::jsonb)
    INTO v_participants
    FROM public.room_participants rp
    WHERE rp.room_id = p_room_id;

    IF v_room.status = 'IN_PROGRESS' AND v_room.current_question_started_at IS NOT NULL THEN
        v_elapsed_sec := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)))::INT);
        v_rem_sec := GREATEST(0, COALESCE(v_quiz.time_per_question, 20) - v_elapsed_sec);
    ELSIF v_room.status = 'PAUSED' AND v_room.paused_remaining_seconds IS NOT NULL THEN
        v_rem_sec := GREATEST(1, v_room.paused_remaining_seconds);
    ELSE
        v_rem_sec := COALESCE(v_quiz.time_per_question, 20);
    END IF;

    IF v_all_answered THEN
        v_rem_sec := 0;
    END IF;

    v_question_revealed := (v_rem_sec <= 0 OR v_all_answered OR v_room.status = 'FINISHED');
    v_questions := public.get_room_questions_safe(p_room_id, p_user_id);

    RETURN jsonb_build_object(
        'room', to_jsonb(v_room),
        'quiz', to_jsonb(v_quiz),
        'participants', v_participants,
        'questions', v_questions,
        'computed_remaining_seconds', v_rem_sec,
        'all_participants_answered', v_all_answered,
        'answered_participants_count', v_answered_parts,
        'total_participants_count', v_total_parts,
        'question_revealed', v_question_revealed,
        'server_now', NOW()
    );
END;
$$;

-- 14.8. ONLINE TESTDA JAVOBNI VAQT TUGAGUNCHA BELGILASH VA O'ZGARTIRISH (IDEMPOTENT UPSERT — 7 & 8-BO'LIM TALABLARI)
CREATE OR REPLACE FUNCTION public.submit_quiz_answer(
    p_room_id UUID,
    p_question_id UUID,
    p_selected_option_ids UUID[],
    p_time_spent_ms INTEGER DEFAULT 0,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_correct_ids UUID[];
    v_selected_sorted UUID[];
    v_question_max_points INTEGER := 1;
    v_earned_points INTEGER := 0;
    v_wrong_selected_count INTEGER := 0;
    v_is_correct BOOLEAN := FALSE;
    v_is_partial BOOLEAN := FALSE;
    v_is_unanswered BOOLEAN := FALSE;
    v_status_str TEXT := 'wrong';
    v_participant public.room_participants;
    v_new_log JSONB := '[]'::jsonb;
    v_filtered_log JSONB := '[]'::jsonb;
    v_log_entry JSONB;
    v_sum_score INTEGER := 0;
    v_sum_max INTEGER := 0;
    v_sum_correct INTEGER := 0;
    v_sum_wrong INTEGER := 0;
    v_sum_unanswered INTEGER := 0;
    v_sum_time_ms INTEGER := 0;
    v_elapsed_sec INTEGER := 0;
    v_total_parts INTEGER := 0;
    v_answered_parts INTEGER := 0;
    v_all_answered BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL OR v_room.status <> 'IN_PROGRESS' THEN
        RAISE EXCEPTION 'Test hozir faol holatda emas!';
    END IF;

    IF v_room.host_id = v_uid THEN
        RAISE EXCEPTION 'Xona tashkilotchisi ishtirokchi sifatida javob bera olmaydi!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;

    -- Vaqt tugaganini server soati bo'yicha tekshiramiz (+2s tarmoq kechikishi zahirasi bilan)
    IF v_room.current_question_started_at IS NOT NULL THEN
        v_elapsed_sec := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)))::INT);
        IF v_elapsed_sec > (COALESCE(v_quiz.time_per_question, 20) + 2) THEN
            RETURN jsonb_build_object('accepted', FALSE, 'reason', 'TIME_EXPIRED');
        END IF;
    END IF;

    -- Qatorni qulflab olamiz (Race condition va duplicate submission oldini olish uchun)
    SELECT * INTO v_participant
    FROM public.room_participants
    WHERE room_id = p_room_id AND user_id = v_uid
    FOR UPDATE;

    IF v_participant.id IS NULL THEN
        RAISE EXCEPTION 'Siz ushbu xona ishtirokchisi emassiz!';
    END IF;

    -- Agar barcha ishtirokchilar allaqachon javob berib bo'lgan bo'lsa va bu foydalanuvchi ham javob bergan bo'lsa,
    -- savol yopilgan hisoblanadi (o'zgartirib bo'lmaydi)
    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
    INTO v_total_parts, v_answered_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    IF v_total_parts > 0 AND v_answered_parts >= v_total_parts AND v_participant.answered_question_index = v_room.current_question_index THEN
        RETURN jsonb_build_object('accepted', FALSE, 'reason', 'ALL_ANSWERED_LOCKED');
    END IF;

    SELECT ARRAY_AGG(id ORDER BY id) INTO v_correct_ids
    FROM public.options
    WHERE question_id = p_question_id AND is_correct = TRUE;

    v_question_max_points := GREATEST(1, COALESCE(array_length(v_correct_ids, 1), 1));

    IF p_selected_option_ids IS NULL OR COALESCE(array_length(p_selected_option_ids, 1), 0) = 0 THEN
        v_is_unanswered := TRUE;
        v_is_correct := FALSE;
        v_earned_points := 0;
        v_status_str := 'unanswered';
    ELSE
        SELECT ARRAY_AGG(DISTINCT x ORDER BY x) INTO v_selected_sorted
        FROM UNNEST(p_selected_option_ids) AS x;

        SELECT COUNT(*) INTO v_earned_points
        FROM public.options
        WHERE question_id = p_question_id
          AND id = ANY(v_selected_sorted)
          AND is_correct = TRUE;

        SELECT COUNT(*) INTO v_wrong_selected_count
        FROM public.options
        WHERE question_id = p_question_id
          AND id = ANY(v_selected_sorted)
          AND is_correct = FALSE;

        IF v_earned_points = v_question_max_points AND v_wrong_selected_count = 0 THEN
            v_is_correct := TRUE;
            v_status_str := 'correct';
        ELSIF v_earned_points > 0 THEN
            v_is_partial := TRUE;
            v_status_str := 'partial';
        ELSE
            v_is_correct := FALSE;
            v_status_str := 'wrong';
        END IF;
    END IF;

    v_log_entry := jsonb_build_object(
        'question_id', p_question_id,
        'question_index', v_room.current_question_index,
        'selected_ids', COALESCE(to_jsonb(p_selected_option_ids), '[]'::jsonb),
        'earned_points', v_earned_points,
        'max_points', v_question_max_points,
        'time_spent_ms', GREATEST(100, COALESCE(p_time_spent_ms, 0)),
        'status', v_status_str
    );

    -- Agar foydalanuvchi shu savolga avval javob belgilagan bo'lsa va vaqt tugamasdan javobini o'zgartirayotgan bo'lsa,
    -- answers_log ichidagi eski yozuvni yangisiga almashtiramiz (bir savol uchun natija 2 marta hisoblanmaydi!)
    SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
    INTO v_filtered_log
    FROM jsonb_array_elements(COALESCE(v_participant.answers_log, '[]'::jsonb)) AS elem
    WHERE COALESCE((elem->>'question_index')::INT, -999) <> v_room.current_question_index
      AND COALESCE(elem->>'question_id', '') <> p_question_id::TEXT;

    v_new_log := v_filtered_log || jsonb_build_array(v_log_entry);

    -- Jami ballarni answers_log asosida aniq va atomar qayta hisoblaymiz
    SELECT
        COALESCE(SUM(COALESCE((e->>'earned_points')::INT, 0)), 0),
        COALESCE(SUM(COALESCE((e->>'max_points')::INT, 1)), 0),
        COUNT(*) FILTER (WHERE (e->>'status') IN ('correct', 'partial')),
        COUNT(*) FILTER (WHERE (e->>'status') = 'wrong'),
        COUNT(*) FILTER (WHERE (e->>'status') = 'unanswered'),
        COALESCE(SUM(COALESCE((e->>'time_spent_ms')::INT, 0)), 0)
    INTO v_sum_score, v_sum_max, v_sum_correct, v_sum_wrong, v_sum_unanswered, v_sum_time_ms
    FROM jsonb_array_elements(v_new_log) AS e;

    UPDATE public.room_participants
    SET total_score = v_sum_score,
        max_possible_score = v_sum_max,
        correct_count = v_sum_correct,
        wrong_count = v_sum_wrong,
        unanswered_count = v_sum_unanswered,
        total_time_ms = v_sum_time_ms,
        answered_question_index = v_room.current_question_index,
        answers_log = v_new_log
    WHERE id = v_participant.id
    RETURNING * INTO v_participant;

    UPDATE public.profiles
    SET last_seen_at = NOW()
    WHERE id = v_uid;

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
    INTO v_total_parts, v_answered_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    v_all_answered := (v_total_parts > 0 AND v_answered_parts >= v_total_parts);

    RETURN jsonb_build_object(
        'accepted', TRUE,
        'all_participants_answered', v_all_answered,
        'answered_participants_count', v_answered_parts,
        'total_participants_count', v_total_parts,
        'score', v_participant.total_score
    );
END;
$$;

-- 14.9. TOP-3 REYTING VA TOKEN MUKOFOTI: 1-O'RIN = 3 TOKEN, 2-O'RIN = 2 TOKEN, 3-O'RIN = 3 TOKEN (9-BO'LIM TALABI)
CREATE OR REPLACE FUNCTION public.distribute_room_test_coins(
    p_room_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_room public.rooms;
    v_total_participants INTEGER := 0;
    v_rec RECORD;
    v_rank INTEGER := 0;
    v_coins INTEGER := 0;
    v_awarded_list JSONB := '[]'::jsonb;
BEGIN
    IF p_room_id IS NULL THEN
        RETURN jsonb_build_object('distributed', FALSE, 'reason', 'NO_ROOM_ID');
    END IF;

    -- Xonani qulflab olamiz (parallel so'rovlarda ikki marta token berilmasligi uchun)
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
    IF v_room.id IS NULL OR v_room.status <> 'FINISHED' THEN
        RETURN jsonb_build_object('distributed', FALSE, 'reason', 'ROOM_NOT_FINISHED');
    END IF;

    SELECT COUNT(*) INTO v_total_participants
    FROM public.room_participants
    WHERE room_id = p_room_id;

    FOR v_rec IN
        SELECT id, user_id, total_score, total_time_ms, coins_rewarded, test_coins_awarded
        FROM public.room_participants
        WHERE room_id = p_room_id
        ORDER BY total_score DESC, total_time_ms ASC, joined_at ASC
        FOR UPDATE
    LOOP
        v_rank := v_rank + 1;

        -- 9-bo'lim talabi: 1-o'rin = 3 ta testcoin(token), 2-o'rin = 2 ta token, 3-o'rin = 3 ta token
        -- (Kamida 1 ball to'plagan g'olib ishtirokchilar uchun yoki Top-3 o'rin)
        IF v_rank = 1 THEN
            v_coins := 3;
        ELSIF v_rank = 2 THEN
            v_coins := 2;
        ELSIF v_rank = 3 THEN
            v_coins := 3;
        ELSE
            v_coins := 0;
        END IF;

        IF NOT COALESCE(v_rec.coins_rewarded, FALSE) THEN
            UPDATE public.room_participants
            SET final_rank = v_rank,
                is_completed = TRUE,
                coins_rewarded = TRUE,
                test_coins_awarded = v_coins
            WHERE id = v_rec.id;

            IF v_coins > 0 THEN
                INSERT INTO public.token_transactions (
                    user_id, room_id, quiz_id, amount, rank_position, tx_type, description
                ) VALUES (
                    v_rec.user_id, p_room_id, v_room.quiz_id, v_coins, v_rank, 'online_top3_reward',
                    format('Online testda %s-o''rin uchun +%s token mukofoti', v_rank, v_coins)
                )
                ON CONFLICT (room_id, user_id) DO NOTHING;

                IF FOUND THEN
                    UPDATE public.profiles
                    SET test_coins = COALESCE(test_coins, 0) + v_coins,
                        updated_at = NOW()
                    WHERE id = v_rec.user_id;
                END IF;
            END IF;
        ELSE
            v_coins := COALESCE(v_rec.test_coins_awarded, v_coins);
        END IF;

        v_awarded_list := v_awarded_list || jsonb_build_array(
            jsonb_build_object(
                'user_id', v_rec.user_id,
                'rank', v_rank,
                'test_coins_awarded', v_coins
            )
        );
    END LOOP;

    RETURN jsonb_build_object(
        'distributed', TRUE,
        'participants_count', v_total_participants,
        'eligible_for_coins', TRUE,
        'awards', v_awarded_list
    );
END;
$$;

-- 14.10. BITTA BILDIRISHNOMANI O'CHIRISH FUNKSIYASI (5-BO'LIM TALABI)
CREATE OR REPLACE FUNCTION public.delete_single_notification(
    p_notification_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_deleted INTEGER := 0;
BEGIN
    IF v_uid IS NULL OR p_notification_id IS NULL THEN
        RETURN jsonb_build_object('deleted', FALSE);
    END IF;

    DELETE FROM public.notifications
    WHERE id = p_notification_id AND (user_id = v_uid OR public.is_admin());

    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN jsonb_build_object('deleted', v_deleted > 0);
END;
$$;

-- 14.11. FOYDALANUVCHILARDAN TAKLIF VA MUROJAATLAR QABUL QILISH TIZIMI RPC FUNKSIYALARI (14-BO'LIM TALABI)
CREATE OR REPLACE FUNCTION public.submit_support_ticket(
    p_category TEXT,
    p_subject TEXT,
    p_message TEXT,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_prof public.profiles;
    v_cat TEXT := LOWER(TRIM(COALESCE(p_category, 'suggestion')));
    v_subj TEXT := TRIM(COALESCE(p_subject, ''));
    v_msg TEXT := TRIM(COALESCE(p_message, ''));
    v_ticket public.support_tickets;
    v_msg_row public.support_messages;
    v_admin_uid UUID;
    v_cat_label TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Murojaat yuborish uchun avval tizimga kiring!';
    END IF;

    IF v_subj = '' THEN
        RAISE EXCEPTION 'Iltimos, murojaat mavzusini kiriting!';
    END IF;

    IF v_msg = '' THEN
        RAISE EXCEPTION 'Iltimos, murojaat matnini yozing!';
    END IF;

    IF v_cat NOT IN ('suggestion', 'bug', 'problem', 'improvement', 'other') THEN
        v_cat := 'suggestion';
    END IF;

    SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;

    INSERT INTO public.support_tickets (
        user_id,
        user_nickname,
        user_avatar_url,
        category,
        subject,
        status,
        is_read_by_admin,
        is_read_by_user
    ) VALUES (
        v_uid,
        COALESCE(NULLIF(TRIM(v_prof.nickname), ''), NULLIF(TRIM(v_prof.full_name), ''), 'Foydalanuvchi'),
        v_prof.avatar_url,
        v_cat,
        v_subj,
        'open',
        FALSE,
        TRUE
    ) RETURNING * INTO v_ticket;

    INSERT INTO public.support_messages (
        ticket_id,
        sender_id,
        sender_role,
        sender_nickname,
        message_text
    ) VALUES (
        v_ticket.id,
        v_uid,
        'user',
        v_ticket.user_nickname,
        v_msg
    ) RETURNING * INTO v_msg_row;

    v_cat_label := CASE v_cat
        WHEN 'suggestion' THEN 'Taklif'
        WHEN 'bug' THEN 'Xatolik haqida xabar'
        WHEN 'problem' THEN 'Muammo'
        WHEN 'improvement' THEN 'Saytni yaxshilash'
        ELSE 'Murojaat'
    END;

    -- Barcha faol administratorlarga bildirishnoma yuborish
    FOR v_admin_uid IN
        SELECT DISTINCT p.id
        FROM public.profiles p
        LEFT JOIN public.admin_roles ar ON ar.user_id = p.id
        WHERE p.role = 'admin' OR ar.is_active = TRUE
    LOOP
        IF v_admin_uid <> v_uid THEN
            INSERT INTO public.notifications (
                user_id, sender_id, sender_nickname, sender_avatar_url, sender_role, sender_frame,
                notif_type, title, body_text, reference_id, payload
            ) VALUES (
                v_admin_uid,
                v_uid,
                v_ticket.user_nickname,
                v_prof.avatar_url,
                COALESCE(v_prof.role, 'user'),
                COALESCE(v_prof.special_frame, 'none'),
                'support_ticket',
                format('Yangi murojaat (%s): %s', v_cat_label, v_subj),
                LEFT(v_msg, 180),
                v_ticket.id,
                jsonb_build_object(
                    'ticket_id', v_ticket.id,
                    'category', v_cat,
                    'subject', v_subj
                )
            );
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'ticket', to_jsonb(v_ticket),
        'first_message', to_jsonb(v_msg_row)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.send_support_message(
    p_ticket_id UUID,
    p_message TEXT,
    p_new_status TEXT DEFAULT NULL,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_is_adm BOOLEAN := public.is_admin();
    v_prof public.profiles;
    v_ticket public.support_tickets;
    v_msg TEXT := TRIM(COALESCE(p_message, ''));
    v_msg_row public.support_messages;
    v_status TEXT;
    v_admin_uid UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    IF v_msg = '' THEN
        RAISE EXCEPTION 'Xabar matni bo''sh bo''lishi mumkin emas!';
    END IF;

    SELECT * INTO v_ticket FROM public.support_tickets WHERE id = p_ticket_id;
    IF v_ticket.id IS NULL THEN
        RAISE EXCEPTION 'Murojaat topilmadi!';
    END IF;

    IF v_ticket.user_id <> v_uid AND NOT v_is_adm THEN
        RAISE EXCEPTION 'Siz faqat o''z murojaatingizga xabar yoza olasiz!';
    END IF;

    SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;

    INSERT INTO public.support_messages (
        ticket_id,
        sender_id,
        sender_role,
        sender_nickname,
        message_text
    ) VALUES (
        v_ticket.id,
        v_uid,
        CASE WHEN v_is_adm THEN 'admin' ELSE 'user' END,
        CASE WHEN v_is_adm THEN 'ALIMARDON (Admin)' ELSE COALESCE(v_prof.nickname, v_ticket.user_nickname, 'Foydalanuvchi') END,
        v_msg
    ) RETURNING * INTO v_msg_row;

    IF v_is_adm THEN
        v_status := COALESCE(NULLIF(TRIM(COALESCE(p_new_status, '')), ''), 'answered');
        IF v_status NOT IN ('open', 'in_progress', 'answered', 'closed') THEN
            v_status := 'answered';
        END IF;

        UPDATE public.support_tickets
        SET status = v_status,
            is_read_by_admin = TRUE,
            is_read_by_user = FALSE,
            updated_at = NOW()
        WHERE id = v_ticket.id
        RETURNING * INTO v_ticket;

        -- Foydalanuvchiga bildirishnoma yuborish
        INSERT INTO public.notifications (
            user_id, sender_id, sender_nickname, sender_avatar_url, sender_role, sender_frame,
            notif_type, title, body_text, reference_id, payload
        ) VALUES (
            v_ticket.user_id,
            v_uid,
            'ALIMARDON',
            v_prof.avatar_url,
            'admin',
            'alimardon_solar',
            'support_reply',
            format('Murojaatingizga javob: %s', v_ticket.subject),
            LEFT(v_msg, 180),
            v_ticket.id,
            jsonb_build_object(
                'ticket_id', v_ticket.id,
                'subject', v_ticket.subject,
                'status', v_status
            )
        );
    ELSE
        UPDATE public.support_tickets
        SET status = CASE WHEN status = 'closed' THEN 'open' ELSE status END,
            is_read_by_admin = FALSE,
            is_read_by_user = TRUE,
            updated_at = NOW()
        WHERE id = v_ticket.id
        RETURNING * INTO v_ticket;

        FOR v_admin_uid IN
            SELECT DISTINCT p.id
            FROM public.profiles p
            LEFT JOIN public.admin_roles ar ON ar.user_id = p.id
            WHERE p.role = 'admin' OR ar.is_active = TRUE
        LOOP
            IF v_admin_uid <> v_uid THEN
                INSERT INTO public.notifications (
                    user_id, sender_id, sender_nickname, sender_avatar_url, sender_role, sender_frame,
                    notif_type, title, body_text, reference_id, payload
                ) VALUES (
                    v_admin_uid,
                    v_uid,
                    v_ticket.user_nickname,
                    v_prof.avatar_url,
                    'user',
                    COALESCE(v_prof.special_frame, 'none'),
                    'support_ticket',
                    format('Murojaatda yangi xabar: %s', v_ticket.subject),
                    LEFT(v_msg, 180),
                    v_ticket.id,
                    jsonb_build_object(
                        'ticket_id', v_ticket.id,
                        'subject', v_ticket.subject
                    )
                );
            END IF;
        END LOOP;
    END IF;

    RETURN jsonb_build_object(
        'ticket', to_jsonb(v_ticket),
        'message', to_jsonb(v_msg_row)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_support_ticket_status(
    p_ticket_id UUID,
    p_status TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ticket public.support_tickets;
    v_clean_status TEXT := LOWER(TRIM(COALESCE(p_status, 'in_progress')));
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat administrator holatni o''zgartira oladi!';
    END IF;

    IF v_clean_status NOT IN ('open', 'in_progress', 'answered', 'closed') THEN
        v_clean_status := 'in_progress';
    END IF;

    UPDATE public.support_tickets
    SET status = v_clean_status,
        is_read_by_admin = TRUE,
        updated_at = NOW()
    WHERE id = p_ticket_id
    RETURNING * INTO v_ticket;

    RETURN to_jsonb(v_ticket);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_support_tickets_rpc(
    p_user_id UUID DEFAULT NULL,
    p_filter_status TEXT DEFAULT 'all'
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := public.resolve_user_id(p_user_id);
    v_is_adm BOOLEAN := public.is_admin();
    v_list JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RETURN '[]'::jsonb;
    END IF;

    IF NOT v_is_adm THEN
        UPDATE public.support_tickets
        SET is_read_by_user = TRUE
        WHERE user_id = v_uid AND is_read_by_user = FALSE;
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', st.id,
            'user_id', st.user_id,
            'user_nickname', COALESCE(p.nickname, st.user_nickname),
            'user_full_name', COALESCE(p.full_name, st.user_nickname),
            'user_avatar_url', COALESCE(p.avatar_url, st.user_avatar_url),
            'user_special_frame', COALESCE(p.special_frame, 'none'),
            'category', st.category,
            'subject', st.subject,
            'status', st.status,
            'is_read_by_admin', st.is_read_by_admin,
            'is_read_by_user', st.is_read_by_user,
            'created_at', st.created_at,
            'updated_at', st.updated_at,
            'messages', COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', sm.id,
                        'ticket_id', sm.ticket_id,
                        'sender_id', sm.sender_id,
                        'sender_role', sm.sender_role,
                        'sender_nickname', sm.sender_nickname,
                        'message_text', sm.message_text,
                        'created_at', sm.created_at
                    ) ORDER BY sm.created_at ASC
                ) FROM public.support_messages sm WHERE sm.ticket_id = st.id
            ), '[]'::jsonb)
        ) ORDER BY st.updated_at DESC
    ), '[]'::jsonb)
    INTO v_list
    FROM public.support_tickets st
    LEFT JOIN public.profiles p ON p.id = st.user_id
    WHERE (v_is_adm OR st.user_id = v_uid)
      AND (
          p_filter_status = 'all'
          OR (p_filter_status = 'unread' AND ((v_is_adm AND st.is_read_by_admin = FALSE) OR (NOT v_is_adm AND st.is_read_by_user = FALSE)))
          OR st.status = p_filter_status
      );

    RETURN v_list;
END;
$$;

-- 14.12. RLS POLICIES FOR NEW TABLES & ENHANCED ADMIN SECURITY
ALTER TABLE public.token_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "token_transactions_select_own_or_admin" ON public.token_transactions;
CREATE POLICY "token_transactions_select_own_or_admin"
    ON public.token_transactions FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "support_tickets_select_own_or_admin" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_insert_own" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_update_own_or_admin" ON public.support_tickets;

CREATE POLICY "support_tickets_select_own_or_admin"
    ON public.support_tickets FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "support_tickets_insert_own"
    ON public.support_tickets FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "support_tickets_update_own_or_admin"
    ON public.support_tickets FOR UPDATE
    USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "support_messages_select_own_or_admin" ON public.support_messages;
DROP POLICY IF EXISTS "support_messages_insert_own_or_admin" ON public.support_messages;

CREATE POLICY "support_messages_select_own_or_admin"
    ON public.support_messages FOR SELECT
    USING (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.support_tickets st
            WHERE st.id = ticket_id AND st.user_id = auth.uid()
        )
    );

CREATE POLICY "support_messages_insert_own_or_admin"
    ON public.support_messages FOR INSERT
    WITH CHECK (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.support_tickets st
            WHERE st.id = ticket_id AND st.user_id = auth.uid()
        )
    );

-- Adminning email va google_id ustunlarini oddiy foydalanuvchilar bevosita SELECT qila olmasligi uchun:
REVOKE SELECT (password_hash, email, google_id) ON public.profiles FROM anon;
REVOKE SELECT (password_hash) ON public.profiles FROM authenticated;

GRANT SELECT ON public.token_transactions, public.support_tickets, public.support_messages TO anon, authenticated;
GRANT INSERT, UPDATE ON public.support_tickets, public.support_messages TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated;

DO $$
DECLARE
    v_fn_oid OID;
BEGIN
    FOR v_fn_oid IN
        SELECT p.oid
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN (
              'admin_update_support_ticket_status'
          )
    LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon', v_fn_oid::regprocedure);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', v_fn_oid::regprocedure);
    END LOOP;
EXCEPTION WHEN OTHERS THEN
    NULL;
END $$;

ALTER TABLE public.token_transactions REPLICA IDENTITY FULL;
ALTER TABLE public.support_tickets REPLICA IDENTITY FULL;
ALTER TABLE public.support_messages REPLICA IDENTITY FULL;

DO $$
DECLARE
    v_tbl TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH v_tbl IN ARRAY ARRAY['token_transactions', 'support_tickets', 'support_messages']
        LOOP
            IF NOT EXISTS (
                SELECT 1 FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tbl
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
            END IF;
        END LOOP;
    END IF;
EXCEPTION WHEN OTHERS THEN
    NULL;
END $$;

-- PostgREST sxema keshini yangilash
NOTIFY pgrst, 'reload schema';

COMMIT;

-- ============================================================================
-- ATEST v9.0 FULL-STACK UPGRADE MIGRATSIYALARI (001 - 004)
-- ============================================================================

-- 0. quizzes jadvalidagi time_per_question cheklovini 5..180 soniyagacha kengaytirish
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'quizzes_time_per_question_check'
    ) THEN
        ALTER TABLE public.quizzes DROP CONSTRAINT quizzes_time_per_question_check;
    END IF;
    ALTER TABLE public.quizzes
        ADD CONSTRAINT quizzes_time_per_question_check CHECK (time_per_question BETWEEN 5 AND 180);
EXCEPTION WHEN OTHERS THEN
    NULL;
END;
$$;

-- ============================================================================
-- ATEST PLATFORMASI — MIGRATSIYA 001: TEST SERVER SAQLASH VA STATISTIKA TIZIMI
-- Fayl: supabase/migrations/001_upgrade_statistics.sql
-- Maqsad:
--   1. Fayldan import qilingan va qo'lda yaratilgan testlarni atomar
--      tranzaksiyada xatosiz serverga saqlash (6-band).
--   2. Test tarixi (test_history) jadvalini muallif va to'g'ri javoblar vaqti
--      ustunlari bilan boyitish (18-band).
--   3. Yakka (SOLO), Online (MULTI) va foydalanuvchi o'zi yaratgan testlar
--      natijalarini xavfsiz olish RPC funksiyalarini yaratish (18-band).
-- ============================================================================

-- 1. test_history jadvaliga zarur yangi ustunlarni xavfsiz qo'shish
ALTER TABLE public.test_history
    ADD COLUMN IF NOT EXISTS author_id UUID,
    ADD COLUMN IF NOT EXISTS author_nickname TEXT,
    ADD COLUMN IF NOT EXISTS correct_time_ms INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS correct_time_sec NUMERIC(10, 2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_test_history_author_id
    ON public.test_history(author_id, completed_at DESC);

CREATE INDEX IF NOT EXISTS idx_test_history_quiz_id
    ON public.test_history(quiz_id, completed_at DESC);

-- 2. Fayldan import qilingan va yaratilgan testlarni atomar saqlash RPC (6-band)
CREATE OR REPLACE FUNCTION public.save_full_quiz_rpc(
    p_user_id UUID,
    p_quiz_id UUID DEFAULT NULL,
    p_title TEXT DEFAULT '',
    p_time_per_question INTEGER DEFAULT 20,
    p_shuffle_questions BOOLEAN DEFAULT FALSE,
    p_shuffle_options BOOLEAN DEFAULT FALSE,
    p_questions JSONB DEFAULT '[]'::jsonb
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id);
    v_prof public.profiles;
    v_clean_title TEXT := TRIM(COALESCE(p_title, ''));
    v_timer INTEGER := LEAST(GREATEST(COALESCE(p_time_per_question, 20), 5), 180);
    v_q_count INTEGER := COALESCE(jsonb_array_length(COALESCE(p_questions, '[]'::jsonb)), 0);
    v_saved_quiz public.quizzes;
    v_author_nick TEXT;
    v_full_questions JSONB := '[]'::jsonb;
    v_q_item JSONB;
    v_opt_item JSONB;
    v_q_idx INTEGER := 0;
    v_has_correct BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Testni saqlash uchun avval tizimga kiring!';
    END IF;

    IF public.check_and_refresh_block_status(v_uid) THEN
        RAISE EXCEPTION 'Sizning profilingiz vaqtincha bloklangan!';
    END IF;

    SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
    IF v_prof.id IS NULL THEN
        INSERT INTO public.profiles (
            id, nickname, full_name, registration_status, auth_provider, role, login_count, last_login_at
        ) VALUES (
            v_uid,
            'Foydalanuvchi_' || SUBSTRING(REPLACE(v_uid::TEXT, '-', '') FROM 1 FOR 6),
            'Foydalanuvchi',
            'full',
            'login',
            'user',
            1,
            NOW()
        )
        ON CONFLICT (id) DO NOTHING
        RETURNING * INTO v_prof;

        IF v_prof.id IS NULL THEN
            SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
        END IF;
    END IF;

    IF v_clean_title = '' THEN
        RAISE EXCEPTION 'Iltimos, test nomini kiriting!';
    END IF;

    IF v_q_count < 1 THEN
        RAISE EXCEPTION 'Testda kamida 1 ta savol bo''lishi shart!';
    END IF;

    -- Har bir savol va uning variantlarini atomar tranzaksiya boshida tekshirish (6 va 12.3-bandlar)
    FOR v_q_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_questions, '[]'::jsonb))
    LOOP
        v_q_idx := v_q_idx + 1;
        IF TRIM(COALESCE(v_q_item->>'question_text', '')) = '' THEN
            RAISE EXCEPTION '%-savol matni kiritilmagan!', v_q_idx;
        END IF;

        IF v_q_item->'options' IS NULL
           OR jsonb_typeof(v_q_item->'options') <> 'array'
           OR jsonb_array_length(v_q_item->'options') < 2 THEN
            RAISE EXCEPTION '%-savolda kamida 2 ta javob varianti bo''lishi shart!', v_q_idx;
        END IF;

        v_has_correct := FALSE;
        FOR v_opt_item IN SELECT * FROM jsonb_array_elements(v_q_item->'options')
        LOOP
            IF COALESCE((v_opt_item->>'is_correct')::BOOLEAN, FALSE) = TRUE THEN
                v_has_correct := TRUE;
            END IF;
        END LOOP;

        IF NOT v_has_correct THEN
            RAISE EXCEPTION '%-savolda to''g''ri javob belgilanmagan!', v_q_idx;
        END IF;
    END LOOP;

    v_author_nick := COALESCE(
        NULLIF(TRIM(v_prof.nickname), ''),
        NULLIF(TRIM(v_prof.full_name), ''),
        NULLIF(TRIM(v_prof.first_name), ''),
        'Muallif'
    );

    -- Faqat test egasi (yoki admin) o'z testini tahrirlay oladi
    IF p_quiz_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.quizzes WHERE id = p_quiz_id) THEN
        UPDATE public.quizzes
        SET title = v_clean_title,
            author_nickname = v_author_nick,
            time_per_question = v_timer,
            shuffle_questions = COALESCE(p_shuffle_questions, FALSE),
            shuffle_options = COALESCE(p_shuffle_options, FALSE),
            questions_count = v_q_count,
            is_online_shared = TRUE,
            updated_at = NOW()
        WHERE id = p_quiz_id AND (author_id = v_uid OR public.is_admin())
        RETURNING * INTO v_saved_quiz;

        IF v_saved_quiz.id IS NULL THEN
            RAISE EXCEPTION 'Faqat test egasi ushbu testni tahrirlash huquqiga ega!';
        END IF;

        DELETE FROM public.questions WHERE quiz_id = v_saved_quiz.id;
    ELSE
        INSERT INTO public.quizzes (
            author_id, author_nickname, title, time_per_question,
            shuffle_questions, shuffle_options, questions_count, is_online_shared
        ) VALUES (
            v_uid, v_author_nick, v_clean_title, v_timer,
            COALESCE(p_shuffle_questions, FALSE), COALESCE(p_shuffle_options, FALSE), v_q_count, TRUE
        ) RETURNING * INTO v_saved_quiz;
    END IF;

    -- Katta va kichik hajmdagi savollarni yagona atomar CTE orqali yozish (qisman yozilishning oldini oladi)
    WITH raw_q AS (
        SELECT
            gen_random_uuid() AS new_question_id,
            (ord)::INT AS q_order,
            TRIM(COALESCE(q_elem->>'question_text', '')) AS q_text,
            COALESCE(q_elem->'options', '[]'::jsonb) AS q_options
        FROM jsonb_array_elements(COALESCE(p_questions, '[]'::jsonb)) WITH ORDINALITY AS t(q_elem, ord)
    ),
    ins_q AS (
        INSERT INTO public.questions (id, quiz_id, order_number, question_text)
        SELECT new_question_id, v_saved_quiz.id, q_order, q_text
        FROM raw_q
        RETURNING id, order_number
    )
    INSERT INTO public.options (question_id, option_text, is_correct, order_index)
    SELECT
        rq.new_question_id,
        TRIM(COALESCE(opt_elem->>'text', opt_elem->>'option_text', '')),
        COALESCE((opt_elem->>'is_correct')::BOOLEAN, FALSE),
        (opt_ord)::INT
    FROM raw_q rq
    CROSS JOIN LATERAL jsonb_array_elements(rq.q_options) WITH ORDINALITY AS o(opt_elem, opt_ord);

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', qs.id,
            'order_number', qs.order_number,
            'question_text', qs.question_text,
            'options', COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', o.id,
                        'text', o.option_text,
                        'is_correct', o.is_correct,
                        'order_index', o.order_index
                    ) ORDER BY o.order_index ASC
                ) FROM public.options o WHERE o.question_id = qs.id
            ), '[]'::jsonb)
        ) ORDER BY qs.order_number ASC
    ), '[]'::jsonb)
    INTO v_full_questions
    FROM public.questions qs
    WHERE qs.quiz_id = v_saved_quiz.id;

    UPDATE public.profiles
    SET created_quizzes_count = (SELECT COUNT(*) FROM public.quizzes WHERE author_id = v_uid),
        updated_at = NOW()
    WHERE id = v_uid;

    RETURN jsonb_build_object(
        'quiz', to_jsonb(v_saved_quiz),
        'questions', v_full_questions
    );
END;
$$;

-- 3. Test tarixini (Yakka SOLO va Online MULTI) muallif va to'g'ri javoblar vaqti bilan yozish RPC (18-band)
DROP FUNCTION IF EXISTS public.record_test_history(UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, UUID);

CREATE OR REPLACE FUNCTION public.record_test_history(
    p_quiz_id UUID,
    p_room_id UUID,
    p_quiz_title TEXT,
    p_mode TEXT,
    p_score INTEGER,
    p_total_questions INTEGER,
    p_duration_sec INTEGER,
    p_rank_position INTEGER DEFAULT NULL,
    p_participants_count INTEGER DEFAULT NULL,
    p_badge_label TEXT DEFAULT NULL,
    p_user_id UUID DEFAULT NULL,
    p_correct_time_ms INTEGER DEFAULT NULL,
    p_author_nickname TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id);
    v_pct INTEGER;
    v_hist public.test_history;
    v_author_id UUID := NULL;
    v_author_nick TEXT := NULL;
    v_eff_correct_ms INTEGER := 0;
    v_eff_correct_sec NUMERIC(10, 2) := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    IF p_quiz_id IS NOT NULL THEN
        SELECT q.author_id, q.author_nickname
        INTO v_author_id, v_author_nick
        FROM public.quizzes q
        WHERE q.id = p_quiz_id;
    END IF;

    v_author_nick := COALESCE(NULLIF(TRIM(COALESCE(p_author_nickname, '')), ''), v_author_nick, 'Muallif');

    IF p_correct_time_ms IS NOT NULL AND p_correct_time_ms >= 0 THEN
        v_eff_correct_ms := p_correct_time_ms;
    ELSIF p_mode = 'MULTI' AND p_room_id IS NOT NULL THEN
        SELECT COALESCE(rp.correct_time_ms, rp.total_time_ms, 0)
        INTO v_eff_correct_ms
        FROM public.room_participants rp
        WHERE rp.room_id = p_room_id AND rp.user_id = v_uid
        LIMIT 1;
    ELSE
        v_eff_correct_ms := GREATEST(0, COALESCE(p_duration_sec, 0) * 1000);
    END IF;

    v_eff_correct_sec := ROUND((COALESCE(v_eff_correct_ms, 0) / 1000.0)::NUMERIC, 2);

    v_pct := CASE WHEN COALESCE(p_total_questions, 0) > 0
                  THEN ROUND((p_score::NUMERIC / p_total_questions::NUMERIC) * 100)::INT
                  ELSE 0 END;

    IF p_mode = 'MULTI' AND p_room_id IS NOT NULL THEN
        PERFORM public.distribute_room_test_coins(p_room_id);
    END IF;

    INSERT INTO public.test_history (
        user_id, quiz_id, room_id, quiz_title, author_id, author_nickname,
        mode, score, correct_count,
        total_questions, accuracy_percent, duration_sec,
        correct_time_ms, correct_time_sec,
        rank_position, participants_count, badge_label, test_coins_earned
    ) VALUES (
        v_uid, p_quiz_id, p_room_id, COALESCE(NULLIF(TRIM(p_quiz_title), ''), 'Test'),
        v_author_id, v_author_nick,
        CASE WHEN UPPER(COALESCE(p_mode, 'SOLO')) = 'MULTI' THEN 'MULTI' ELSE 'SOLO' END,
        COALESCE(p_score, 0), COALESCE(p_score, 0),
        GREATEST(1, COALESCE(p_total_questions, 1)), v_pct, GREATEST(0, COALESCE(p_duration_sec, 0)),
        COALESCE(v_eff_correct_ms, 0), COALESCE(v_eff_correct_sec, 0),
        COALESCE(p_rank_position, 1), GREATEST(1, COALESCE(p_participants_count, 1)),
        COALESCE(p_badge_label, 'Ishtirokchi'),
        CASE
            WHEN p_mode = 'MULTI' AND p_room_id IS NOT NULL THEN COALESCE((
                SELECT rp.test_coins_awarded FROM public.room_participants rp
                WHERE rp.room_id = p_room_id AND rp.user_id = v_uid LIMIT 1
            ), 0)
            ELSE 0
        END
    ) RETURNING * INTO v_hist;

    RETURN to_jsonb(v_hist);
END;
$$;

-- 4. Foydalanuvchining shaxsiy tarixi (SOLO + MULTI) va u yaratgan testlar natijalarini olish RPC (18-band)
CREATE OR REPLACE FUNCTION public.get_user_full_statistics_rpc(
    p_user_id UUID DEFAULT NULL,
    p_limit INTEGER DEFAULT 120
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id);
    v_safe_limit INTEGER := GREATEST(10, LEAST(300, COALESCE(p_limit, 120)));
    v_my_history JSONB := '[]'::jsonb;
    v_authored_results JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'my_history', '[]'::jsonb,
            'authored_results', '[]'::jsonb
        );
    END IF;

    -- 1) Foydalanuvchining o'zi ishlagan Solo va Online testlar tarixi
    SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb), '[]'::jsonb)
    INTO v_my_history
    FROM (
        SELECT
            th.id,
            th.user_id,
            COALESCE(up.nickname, 'Siz') AS participant_nickname,
            th.quiz_id,
            th.room_id,
            th.quiz_title,
            COALESCE(th.author_id, q.author_id) AS author_id,
            COALESCE(NULLIF(th.author_nickname, ''), q.author_nickname, 'Muallif') AS author_nickname,
            th.mode,
            th.score,
            th.correct_count,
            th.wrong_count,
            th.unanswered_count,
            th.total_questions,
            th.accuracy_percent,
            th.duration_sec,
            COALESCE(th.correct_time_ms, th.duration_sec * 1000) AS correct_time_ms,
            COALESCE(th.correct_time_sec, th.duration_sec) AS correct_time_sec,
            COALESCE(th.rank_position, 1) AS rank_position,
            COALESCE(th.participants_count, 1) AS participants_count,
            th.badge_label,
            COALESCE(th.test_coins_earned, 0) AS test_coins_earned,
            th.completed_at
        FROM public.test_history th
        LEFT JOIN public.profiles up ON up.id = th.user_id
        LEFT JOIN public.quizzes q ON q.id = th.quiz_id
        WHERE th.user_id = v_uid
        ORDER BY th.completed_at DESC
        LIMIT v_safe_limit
    ) t;

    -- 2) Foydalanuvchi o'zi yaratgan testlar natijalari (barcha ishtirokchilar bo'yicha, javob kalitlarisiz)
    SELECT COALESCE(jsonb_agg(row_to_json(a)::jsonb), '[]'::jsonb)
    INTO v_authored_results
    FROM (
        SELECT
            th.id,
            th.user_id AS participant_id,
            COALESCE(pp.nickname, pp.full_name, 'Ishtirokchi') AS participant_nickname,
            th.quiz_id,
            th.room_id,
            COALESCE(th.quiz_title, q.title, 'Test') AS quiz_title,
            v_uid AS author_id,
            COALESCE(q.author_nickname, th.author_nickname, 'Siz') AS author_nickname,
            th.mode,
            th.score,
            th.correct_count,
            th.total_questions,
            th.accuracy_percent,
            th.duration_sec,
            COALESCE(th.correct_time_ms, th.duration_sec * 1000) AS correct_time_ms,
            COALESCE(th.correct_time_sec, th.duration_sec) AS correct_time_sec,
            COALESCE(th.rank_position, 1) AS rank_position,
            COALESCE(th.participants_count, 1) AS participants_count,
            th.completed_at
        FROM public.test_history th
        LEFT JOIN public.quizzes q ON q.id = th.quiz_id
        LEFT JOIN public.profiles pp ON pp.id = th.user_id
        WHERE (th.author_id = v_uid OR q.author_id = v_uid)
        ORDER BY th.completed_at DESC
        LIMIT v_safe_limit
    ) a;

    RETURN jsonb_build_object(
        'success', true,
        'my_history', v_my_history,
        'authored_results', v_authored_results
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_full_quiz_rpc(UUID, UUID, TEXT, INTEGER, BOOLEAN, BOOLEAN, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_test_history(UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, UUID, INTEGER, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_full_statistics_rpc(UUID, INTEGER) TO anon, authenticated;

-- ============================================================================
-- ATEST PLATFORMASI — MIGRATSIYA 002: QR KOD VA 5 DAQIQALIK PIN/QR TIZIMI
-- Fayl: supabase/migrations/002_qr_room_access.sql
-- Maqsad:
--   1. Online test xonalari uchun 6 xonali PIN bilan birga takrorlanmas qr_token
--      yaratish (9-band).
--   2. PIN va QR kodning amal qilish muddatini 5 daqiqa (300 soniya) etib
--      belgilash va server vaqti (NOW()) orqali tekshirish (11-band).
--   3. QR kod orqali xonaga xavfsiz qo'shilish va ro'yxatdan o'tmagan
--      ishtirokchilar uchun tezkor profil nomini bog'lash (9.3-band).
-- ============================================================================

-- 1. rooms jadvaliga QR token va amal qilish vaqti ustunlarini qo'shish
ALTER TABLE public.rooms
    ADD COLUMN IF NOT EXISTS qr_token TEXT UNIQUE,
    ADD COLUMN IF NOT EXISTS qr_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_rooms_qr_token
    ON public.rooms(qr_token)
    WHERE status = 'LOBBY';

-- 2. Kriptografik tasodifiy va takrorlanmas QR token generatsiya qiluvchi yordamchi funksiya
CREATE OR REPLACE FUNCTION public.generate_unique_qr_token()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_token TEXT;
    v_exists BOOLEAN;
BEGIN
    LOOP
        v_token := 'atqr_' || REPLACE(gen_random_uuid()::TEXT, '-', '');
        SELECT EXISTS (
            SELECT 1 FROM public.rooms WHERE qr_token = v_token
        ) INTO v_exists;
        EXIT WHEN NOT v_exists;
    END LOOP;

    RETURN v_token;
END;
$$;

-- 3. Online xona yaratish RPC — 5 daqiqalik (300s) PIN va QR token bilan (9, 11, 15-bandlar)
CREATE OR REPLACE FUNCTION public.create_online_room(
    p_quiz_id UUID,
    p_host_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_host_id), p_host_id);
    v_pin VARCHAR(6);
    v_qr_token TEXT;
    v_attempts INTEGER := 0;
    v_room public.rooms;
    v_quiz public.quizzes;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Online xona ochish uchun avval tizimga kiring!';
    END IF;

    IF public.check_and_refresh_block_status(v_uid) THEN
        RAISE EXCEPTION 'Sizning profilingiz administrator tomonidan vaqtincha bloklangan!';
    END IF;

    PERFORM public.cleanup_expired_rooms();

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = p_quiz_id;
    IF v_quiz.id IS NULL THEN
        RAISE EXCEPTION 'Test bazada topilmadi! Iltimos, testni qayta saqlab urinib ko''ring.';
    END IF;

    UPDATE public.rooms
    SET status = 'EXPIRED',
        finished_at = NOW()
    WHERE host_id = v_uid AND status = 'LOBBY';

    LOOP
        v_attempts := v_attempts + 1;
        v_pin := LPAD((FLOOR(100000 + RANDOM() * 900000)::INT)::TEXT, 6, '0');
        EXIT WHEN NOT EXISTS (
            SELECT 1 FROM public.rooms
            WHERE pin_code = v_pin AND status IN ('LOBBY', 'IN_PROGRESS', 'PAUSED')
        ) OR v_attempts > 25;
    END LOOP;

    v_qr_token := public.generate_unique_qr_token();

    -- 11-band: PIN va QR kod 5 daqiqa (300 soniya) amal qiladi
    INSERT INTO public.rooms (
        pin_code, qr_token, qr_expires_at, quiz_id, host_id, status, current_question_index,
        pin_display_until, pin_expires_at
    ) VALUES (
        v_pin,
        v_qr_token,
        NOW() + INTERVAL '5 minutes',
        p_quiz_id,
        v_uid,
        'LOBBY',
        0,
        NOW() + INTERVAL '5 minutes',
        NOW() + INTERVAL '5 minutes'
    ) RETURNING * INTO v_room;

    RETURN to_jsonb(v_room);
END;
$$;

-- 4. PIN va QR kodni yangilash RPC — 5 daqiqa (300s) amal qilish vaqti bilan (11-band)
CREATE OR REPLACE FUNCTION public.refresh_room_pin(
    p_room_id UUID,
    p_generate_new_code BOOLEAN DEFAULT FALSE,
    p_host_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_host_id), p_host_id);
    v_room public.rooms;
    v_pin VARCHAR(6);
    v_qr_token TEXT;
    v_attempts INTEGER := 0;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Xona topilmadi!';
    END IF;

    IF v_room.host_id <> v_uid AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Faqat test tashkilotchisi kodni boshqarishi mumkin!';
    END IF;

    IF v_room.status <> 'LOBBY' THEN
        RAISE EXCEPTION 'Test boshlangandan keyin kod yangilanmaydi!';
    END IF;

    IF p_generate_new_code THEN
        LOOP
            v_attempts := v_attempts + 1;
            v_pin := LPAD((FLOOR(100000 + RANDOM() * 900000)::INT)::TEXT, 6, '0');
            EXIT WHEN NOT EXISTS (
                SELECT 1 FROM public.rooms
                WHERE pin_code = v_pin AND status IN ('LOBBY', 'IN_PROGRESS', 'PAUSED')
            ) OR v_attempts > 25;
        END LOOP;

        v_qr_token := public.generate_unique_qr_token();

        UPDATE public.rooms
        SET pin_code = v_pin,
            qr_token = v_qr_token,
            qr_expires_at = NOW() + INTERVAL '5 minutes',
            pin_display_until = NOW() + INTERVAL '5 minutes',
            pin_expires_at = NOW() + INTERVAL '5 minutes'
        WHERE id = p_room_id
        RETURNING * INTO v_room;
    ELSE
        UPDATE public.rooms
        SET pin_display_until = NOW() + INTERVAL '5 minutes',
            pin_expires_at = NOW() + INTERVAL '5 minutes',
            qr_expires_at = NOW() + INTERVAL '5 minutes',
            qr_token = COALESCE(qr_token, public.generate_unique_qr_token())
        WHERE id = p_room_id
        RETURNING * INTO v_room;
    END IF;

    RETURN to_jsonb(v_room);
END;
$$;

-- 5. PIN kod orqali xonaga qo'shilishda 5 daqiqalik server muddatini qat'iy tekshirish (11-band)
CREATE OR REPLACE FUNCTION public.join_room_by_pin(
    p_pin_code TEXT,
    p_nickname TEXT DEFAULT NULL,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_profile public.profiles;
    v_participants JSONB := '[]'::jsonb;
    v_questions JSONB := '[]'::jsonb;
    v_current_count INTEGER := 0;
    v_already_in BOOLEAN := FALSE;
    v_nick TEXT;
    v_full_first TEXT;
    v_frame TEXT := 'none';
    v_clean_pin TEXT := REGEXP_REPLACE(TRIM(COALESCE(p_pin_code, '')), '[^0-9]', '', 'g');
BEGIN
    IF LENGTH(v_clean_pin) <> 6 THEN
        RAISE EXCEPTION 'Iltimos, 6 xonali raqamli PIN-kodni to''g''ri kiriting!';
    END IF;

    IF v_uid IS NOT NULL THEN
        SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
    END IF;

    v_nick := COALESCE(
        NULLIF(TRIM(COALESCE(v_profile.nickname, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.full_name, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.first_name, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.login_username, '')), ''),
        NULLIF(TRIM(COALESCE(p_nickname, '')), '')
    );

    IF v_uid IS NULL OR v_profile.id IS NULL THEN
        IF v_nick IS NULL OR v_nick = '' THEN
            RAISE EXCEPTION 'Profilingiz uchun nom tanlang!';
        END IF;
        v_uid := COALESCE(v_uid, gen_random_uuid());
        INSERT INTO public.profiles (
            id, nickname, full_name, registration_status, auth_provider, role, login_count, last_login_at
        ) VALUES (
            v_uid, v_nick, v_nick, 'quick', 'anonymous', 'user', 1, NOW()
        )
        ON CONFLICT (id) DO UPDATE
        SET nickname = COALESCE(NULLIF(public.profiles.nickname, ''), EXCLUDED.nickname),
            last_login_at = NOW()
        RETURNING * INTO v_profile;
    END IF;

    IF public.check_and_refresh_block_status(v_uid) THEN
        RAISE EXCEPTION 'Sizning profilingiz administrator tomonidan vaqtincha bloklangan!';
    END IF;

    PERFORM public.cleanup_expired_rooms();

    SELECT * INTO v_room
    FROM public.rooms
    WHERE pin_code = v_clean_pin
    ORDER BY
        CASE WHEN status = 'LOBBY' THEN 0 WHEN status IN ('IN_PROGRESS', 'PAUSED') THEN 1 ELSE 2 END,
        created_at DESC
    LIMIT 1;

    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Bunday 6 xonali kodga (%) ega faol online test xonasi topilmadi!', v_clean_pin;
    END IF;

    IF v_room.status = 'FINISHED' THEN
        RAISE EXCEPTION 'Ushbu online test allaqachon yakunlangan!';
    END IF;

    -- 11-band: Server vaqti asosida 5 daqiqalik PIN amal qilish muddatini tekshirish
    IF v_room.status = 'EXPIRED'
       OR (v_room.status = 'LOBBY' AND (
            (v_room.pin_expires_at IS NOT NULL AND v_room.pin_expires_at < NOW())
            OR (v_room.pin_display_until IS NOT NULL AND v_room.pin_display_until < NOW())
       )) THEN
        RAISE EXCEPTION 'Ushbu 6 xonali PIN kodning 5 daqiqalik amal qilish muddati tugagan! Tashkilotchidan kodni yangilashni so''rang.';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;

    IF v_room.host_id = v_uid THEN
        SELECT COALESCE(jsonb_agg(row_to_json(rp) ORDER BY rp.joined_at ASC), '[]'::jsonb)
        INTO v_participants
        FROM public.room_participants rp
        WHERE rp.room_id = v_room.id;

        v_questions := public.get_room_questions_safe(v_room.id, v_uid);

        RETURN jsonb_build_object(
            'room', to_jsonb(v_room),
            'quiz', to_jsonb(v_quiz),
            'participants', v_participants,
            'questions', v_questions,
            'user_id', v_uid,
            'is_host', TRUE,
            'already_joined', TRUE
        );
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.room_participants
        WHERE room_id = v_room.id AND user_id = v_uid
    ) INTO v_already_in;

    IF v_room.status IN ('IN_PROGRESS', 'PAUSED') AND NOT v_already_in THEN
        RAISE EXCEPTION 'Ushbu xonada test allaqachon boshlangan, yangi ishtirokchilar qabul qilinmaydi!';
    END IF;

    v_nick := COALESCE(
        NULLIF(TRIM(COALESCE(v_profile.nickname, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.full_name, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.first_name, '')), ''),
        NULLIF(TRIM(COALESCE(p_nickname, '')), ''),
        'Ishtirokchi'
    );
    v_full_first := COALESCE(
        NULLIF(TRIM(COALESCE(v_profile.full_name, '')), ''),
        NULLIF(TRIM(COALESCE(v_profile.first_name, '')), ''),
        v_nick
    );
    v_frame := CASE WHEN v_profile.role = 'admin' THEN 'none' ELSE COALESCE(v_profile.special_frame, 'none') END;

    IF NOT v_already_in THEN
        SELECT COUNT(*) INTO v_current_count
        FROM public.room_participants
        WHERE room_id = v_room.id;

        IF v_current_count >= 35 THEN
            RAISE EXCEPTION 'Xona to''lgan (Maksimal 35 nafar ishtirokchi)!';
        END IF;

        INSERT INTO public.room_participants (
            room_id, user_id, nickname_at_runtime, first_name_at_runtime, avatar_url_at_runtime,
            role_at_runtime, special_frame_at_runtime
        ) VALUES (
            v_room.id, v_uid, v_nick, v_full_first, v_profile.avatar_url,
            COALESCE(v_profile.role, 'user'), v_frame
        )
        ON CONFLICT (room_id, user_id) DO UPDATE
        SET nickname_at_runtime = EXCLUDED.nickname_at_runtime,
            first_name_at_runtime = EXCLUDED.first_name_at_runtime,
            avatar_url_at_runtime = EXCLUDED.avatar_url_at_runtime,
            role_at_runtime = EXCLUDED.role_at_runtime,
            special_frame_at_runtime = EXCLUDED.special_frame_at_runtime;

        UPDATE public.profiles
        SET participated_tests_count = participated_tests_count + 1,
            updated_at = NOW()
        WHERE id = v_uid;
    ELSE
        UPDATE public.room_participants
        SET nickname_at_runtime = v_nick,
            first_name_at_runtime = v_full_first,
            avatar_url_at_runtime = v_profile.avatar_url,
            role_at_runtime = COALESCE(v_profile.role, 'user'),
            special_frame_at_runtime = v_frame
        WHERE room_id = v_room.id AND user_id = v_uid;
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(rp) ORDER BY rp.joined_at ASC), '[]'::jsonb)
    INTO v_participants
    FROM public.room_participants rp
    WHERE rp.room_id = v_room.id;

    v_questions := public.get_room_questions_safe(v_room.id, v_uid);

    RETURN jsonb_build_object(
        'room', to_jsonb(v_room),
        'quiz', to_jsonb(v_quiz),
        'participants', v_participants,
        'questions', v_questions,
        'user_id', v_uid,
        'is_host', FALSE,
        'already_joined', v_already_in
    );
END;
$$;

-- 6. QR kod tokeni orqali test xonasini tekshirish va qo'shilish RPC (9.1, 9.3, 11-bandlar)
CREATE OR REPLACE FUNCTION public.join_room_by_qr_token(
    p_qr_token TEXT,
    p_nickname TEXT DEFAULT NULL,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_clean_token TEXT := TRIM(COALESCE(p_qr_token, ''));
    v_room public.rooms;
BEGIN
    IF v_clean_token = '' THEN
        RAISE EXCEPTION 'QR kod tokeni yaroqsiz!';
    END IF;

    SELECT * INTO v_room
    FROM public.rooms
    WHERE qr_token = v_clean_token
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Ushbu QR kodga mos online test xonasi topilmadi!';
    END IF;

    IF v_room.status = 'FINISHED' THEN
        RAISE EXCEPTION 'Ushbu online test allaqachon yakunlangan!';
    END IF;

    IF v_room.status = 'EXPIRED'
       OR (v_room.status = 'LOBBY' AND v_room.qr_expires_at IS NOT NULL AND v_room.qr_expires_at < NOW()) THEN
        RAISE EXCEPTION 'QR kodning 5 daqiqalik amal qilish muddati tugagan! Tashkilotchidan yangi QR kod so''rang.';
    END IF;

    RETURN public.join_room_by_pin(v_room.pin_code, p_nickname, p_user_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_unique_qr_token() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_online_room(UUID, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_room_pin(UUID, BOOLEAN, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_room_by_pin(TEXT, TEXT, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_room_by_qr_token(TEXT, TEXT, UUID) TO anon, authenticated;

-- ============================================================================
-- ATEST PLATFORMASI — MIGRATSIYA 003: SAVOLLAR ORALIG'I VA TAKRORLANMAS KOMBINATSIYA
-- Fayl: supabase/migrations/003_individual_question_order.sql
-- Maqsad:
--   1. Testni boshlashda savollar oralig'ini tanlash (masalan, 23-savoldan
--      30-savolgacha) va faqat tanlangan savollarni xonaga biriktirish (13.4-band).
--   2. "Takrorlanmas kombinatsiya" yoqilganda har bir ishtirokchi uchun
--      savollarning takrorlanmas deterministik tartibini shakllantirish (14-band).
--   3. Sahifa yangilanganda ham ishtirokchining savollar tartibi o'zgarib
--      ketmasligini va javob variantlari kaliti oshkor bo'lmasligini ta'minlash.
-- ============================================================================

-- 1. rooms va room_participants jadvallariga yangi ustunlarni qo'shish
ALTER TABLE public.rooms
    ADD COLUMN IF NOT EXISTS active_question_ids UUID[] DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS unique_combination BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS shuffle_questions_mode BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS shuffle_options_mode BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS range_start_q INTEGER DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS range_end_q INTEGER DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS custom_time_per_question INTEGER DEFAULT NULL;

ALTER TABLE public.room_participants
    ADD COLUMN IF NOT EXISTS assigned_question_ids UUID[] DEFAULT NULL;

-- 2. Har bir ishtirokchi uchun deterministik urug'langan (seeded) savollar permutatsiyasi
CREATE OR REPLACE FUNCTION public.compute_seeded_question_order(
    p_base_ids UUID[],
    p_seed TEXT
)
RETURNS UUID[]
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT COALESCE(
        ARRAY(
            SELECT u.q_id
            FROM unnest(p_base_ids) WITH ORDINALITY AS u(q_id, idx)
            ORDER BY md5(COALESCE(p_seed, 'atest') || ':' || u.q_id::TEXT || ':' || u.idx::TEXT) ASC
        ),
        ARRAY[]::UUID[]
    );
$$;

-- 3. Online test xonasi sozlamalarini (savollar oralig'i va takrorlanmas kombinatsiya) saqlash RPC
CREATE OR REPLACE FUNCTION public.configure_room_test_settings_rpc(
    p_room_id UUID,
    p_host_id UUID,
    p_active_question_ids UUID[] DEFAULT NULL,
    p_unique_combination BOOLEAN DEFAULT FALSE,
    p_shuffle_questions BOOLEAN DEFAULT FALSE,
    p_shuffle_options BOOLEAN DEFAULT TRUE,
    p_range_start INTEGER DEFAULT NULL,
    p_range_end INTEGER DEFAULT NULL,
    p_question_time_sec INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_host_id), p_host_id);
    v_room public.rooms;
BEGIN
    SELECT * INTO v_room
    FROM public.rooms
    WHERE id = p_room_id
    LIMIT 1;

    IF v_room.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Xona topilmadi.');
    END IF;

    IF v_room.host_id <> v_uid AND NOT public.is_admin() THEN
        RETURN jsonb_build_object('success', false, 'error', 'Faqat xona boshlovchisi sozlamalarni o''zgartira oladi.');
    END IF;

    UPDATE public.rooms
    SET active_question_ids = CASE
            WHEN p_active_question_ids IS NOT NULL AND array_length(p_active_question_ids, 1) > 0
            THEN p_active_question_ids
            ELSE active_question_ids
        END,
        unique_combination = COALESCE(p_unique_combination, FALSE),
        shuffle_questions_mode = COALESCE(p_shuffle_questions, FALSE),
        shuffle_options_mode = COALESCE(p_shuffle_options, TRUE),
        range_start_q = p_range_start,
        range_end_q = p_range_end,
        custom_time_per_question = CASE
            WHEN p_question_time_sec IS NOT NULL THEN GREATEST(5, LEAST(180, p_question_time_sec))
            ELSE custom_time_per_question
        END
    WHERE id = p_room_id
    RETURNING * INTO v_room;

    RETURN jsonb_build_object(
        'success', true,
        'room', to_jsonb(v_room)
    );
END;
$$;

-- 4. Xona savollarini xavfsiz va ishtirokchining shaxsiy tartibida (unique_combination) olish RPC
CREATE OR REPLACE FUNCTION public.get_room_questions_safe(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_include_all_correct BOOLEAN := FALSE;
    v_reveal_current_q BOOLEAN := FALSE;
    v_total_parts INTEGER := 0;
    v_answered_parts INTEGER := 0;
    v_elapsed_sec INTEGER := 0;
    v_eff_timer INTEGER := 20;
    v_base_ids UUID[];
    v_final_ids UUID[];
    v_participant public.room_participants;
    v_result JSONB;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Xona topilmadi!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;
    v_eff_timer := COALESCE(v_room.custom_time_per_question, v_quiz.time_per_question, 20);

    -- 1) Asosiy savollar ro'yxatini aniqlash (tanlangan oraliq yoki barcha savollar)
    IF v_room.active_question_ids IS NOT NULL AND array_length(v_room.active_question_ids, 1) > 0 THEN
        v_base_ids := v_room.active_question_ids;
    ELSE
        SELECT ARRAY(
            SELECT q.id
            FROM public.questions q
            WHERE q.quiz_id = v_room.quiz_id
            ORDER BY q.order_number ASC
        ) INTO v_base_ids;
    END IF;

    v_final_ids := v_base_ids;

    -- 2) 14-band: Agar "Takrorlanmas kombinatsiya" yoqilgan bo'lsa, har bir ishtirokchiga o'ziga xos tartib berish
    IF COALESCE(v_room.unique_combination, FALSE) = TRUE
       AND v_uid IS NOT NULL
       AND v_room.host_id <> v_uid
       AND COALESCE(array_length(v_base_ids, 1), 0) > 1 THEN
        SELECT * INTO v_participant
        FROM public.room_participants rp
        WHERE rp.room_id = p_room_id AND rp.user_id = v_uid
        LIMIT 1;

        IF v_participant.id IS NOT NULL THEN
            IF v_participant.assigned_question_ids IS NOT NULL
               AND array_length(v_participant.assigned_question_ids, 1) = array_length(v_base_ids, 1) THEN
                v_final_ids := v_participant.assigned_question_ids;
            ELSE
                v_final_ids := public.compute_seeded_question_order(
                    v_base_ids,
                    p_room_id::TEXT || ':' || v_participant.id::TEXT || ':' || v_uid::TEXT
                );
                UPDATE public.room_participants
                SET assigned_question_ids = v_final_ids
                WHERE id = v_participant.id;
            END IF;
        ELSE
            v_final_ids := public.compute_seeded_question_order(
                v_base_ids,
                p_room_id::TEXT || ':' || v_uid::TEXT
            );
        END IF;
    END IF;

    IF v_room.status = 'FINISHED' OR (v_uid IS NOT NULL AND v_room.host_id = v_uid) OR public.is_admin() THEN
        v_include_all_correct := TRUE;
    ELSIF v_room.status IN ('IN_PROGRESS', 'PAUSED') THEN
        SELECT
            COUNT(*),
            COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
        INTO v_total_parts, v_answered_parts
        FROM public.room_participants
        WHERE room_id = p_room_id;

        IF v_room.current_question_started_at IS NOT NULL THEN
            v_elapsed_sec := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)))::INT);
        END IF;

        IF v_elapsed_sec >= v_eff_timer
           OR (v_total_parts > 0 AND v_answered_parts >= v_total_parts)
        THEN
            v_reveal_current_q := TRUE;
        END IF;
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', q.id,
            'order_number', ord.seq_num,
            'original_order_number', q.order_number,
            'question_text', q.question_text,
            'correct_count', (
                SELECT COUNT(*) FROM public.options o_cnt
                WHERE o_cnt.question_id = q.id AND o_cnt.is_correct = TRUE
            ),
            'options', (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'id', o.id,
                        'text', o.option_text,
                        'order_index', o.order_index,
                        'is_correct', CASE
                            WHEN v_include_all_correct THEN o.is_correct
                            WHEN (ord.seq_num - 1) < COALESCE(v_room.current_question_index, 0) THEN o.is_correct
                            WHEN (ord.seq_num - 1) = COALESCE(v_room.current_question_index, 0) AND v_reveal_current_q THEN o.is_correct
                            ELSE NULL
                        END
                    ) ORDER BY
                        CASE
                            WHEN COALESCE(v_room.shuffle_options_mode, v_quiz.shuffle_options, FALSE) = TRUE
                            THEN md5(COALESCE(v_uid::TEXT, p_room_id::TEXT) || ':' || o.id::TEXT)
                            ELSE LPAD(o.order_index::TEXT, 6, '0')
                        END ASC
                ), '[]'::jsonb)
                FROM public.options o
                WHERE o.question_id = q.id
            )
        ) ORDER BY ord.seq_num ASC
    ), '[]'::jsonb)
    INTO v_result
    FROM unnest(v_final_ids) WITH ORDINALITY AS ord(q_id, seq_num)
    JOIN public.questions q ON q.id = ord.q_id;

    RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.compute_seeded_question_order(UUID[], TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.configure_room_test_settings_rpc(UUID, UUID, UUID[], BOOLEAN, BOOLEAN, BOOLEAN, INTEGER, INTEGER, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_room_questions_safe(UUID, UUID) TO anon, authenticated;

-- ============================================================================
-- ATEST PLATFORMASI — MIGRATSIYA 004: BALL HISOBLASH, REYTING VA TOKEN TAQSIMOTI
-- Fayl: supabase/migrations/004_scoring_improvements.sql
-- Maqsad:
--   1. 1-mezon sifatida FAQAT to'g'ri javoblar sonini (correct_count DESC) belgilash.
--   2. 2-mezon sifatida FAQAT to'g'ri javoblar uchun sarflangan umumiy vaqtni
--      (correct_time_ms ASC) server vaqti (NOW()) orqali hisoblash.
--      Noto'g'ri javoblar vaqti (total_time_ms) yoki total_score bu tartibni buzmasin!
--   3. Agar to'g'ri javoblar soni va to'g'ri javoblar vaqti teng bo'lsa,
--      ishtirokchilarga DENSE_RANK() orqali teng o'rin berish.
--   4. Tokenlarni faqat online testda kamida 5 ishtirokchi (>= 5) qatnashganda
--      1-o'rin: 3 token, 2-o'rin: 2 token, 3-o'rin: 1 token, 4+ o'rin: 0 token
--      qoidasi bo'yicha idempotent va atomar taqsimlash.
-- ============================================================================

-- 1. room_participants jadvaliga correct_time_ms ustunini qo'shish
ALTER TABLE public.room_participants
    ADD COLUMN IF NOT EXISTS correct_time_ms INTEGER NOT NULL DEFAULT 0;

-- 2. Online testda javob yuborish: server vaqti asosida hisoblash va FAQAT to'g'ri javoblar vaqtini yig'ish
CREATE OR REPLACE FUNCTION public.submit_quiz_answer(
    p_room_id UUID,
    p_question_id UUID,
    p_selected_option_ids UUID[],
    p_time_spent_ms INTEGER DEFAULT 0,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_correct_ids UUID[];
    v_selected_sorted UUID[];
    v_question_max_points INTEGER := 1;
    v_earned_points INTEGER := 0;
    v_wrong_selected_count INTEGER := 0;
    v_is_correct BOOLEAN := FALSE;
    v_is_partial BOOLEAN := FALSE;
    v_is_unanswered BOOLEAN := FALSE;
    v_status_str TEXT := 'wrong';
    v_participant public.room_participants;
    v_new_log JSONB := '[]'::jsonb;
    v_filtered_log JSONB := '[]'::jsonb;
    v_log_entry JSONB;
    v_sum_score INTEGER := 0;
    v_sum_max INTEGER := 0;
    v_sum_correct INTEGER := 0;
    v_sum_wrong INTEGER := 0;
    v_sum_unanswered INTEGER := 0;
    v_sum_time_ms INTEGER := 0;
    v_sum_correct_time_ms INTEGER := 0;
    v_elapsed_sec INTEGER := 0;
    v_server_elapsed_ms INTEGER := 0;
    v_effective_time_ms INTEGER := 0;
    v_q_limit_sec INTEGER := 20;
    v_total_parts INTEGER := 0;
    v_answered_parts INTEGER := 0;
    v_all_answered BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL OR v_room.status <> 'IN_PROGRESS' THEN
        RAISE EXCEPTION 'Test hozir faol holatda emas!';
    END IF;

    IF v_room.host_id = v_uid THEN
        RAISE EXCEPTION 'Xona tashkilotchisi ishtirokchi sifatida javob bera olmaydi!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;
    v_q_limit_sec := COALESCE(v_room.custom_time_per_question, v_quiz.time_per_question, 20);

    -- Vaqtni brauzer soatiga emas, server vaqtiga (NOW() - current_question_started_at) asoslanib hisoblash
    IF v_room.current_question_started_at IS NOT NULL THEN
        v_server_elapsed_ms := GREATEST(100, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)) * 1000)::INT);
        v_elapsed_sec := FLOOR(v_server_elapsed_ms / 1000.0)::INT;
        IF v_elapsed_sec > (v_q_limit_sec + 3) THEN
            RETURN jsonb_build_object('accepted', FALSE, 'reason', 'TIME_EXPIRED');
        END IF;
        v_effective_time_ms := LEAST(v_q_limit_sec * 1000, v_server_elapsed_ms);
    ELSE
        v_effective_time_ms := GREATEST(100, LEAST(v_q_limit_sec * 1000, COALESCE(p_time_spent_ms, 1000)));
    END IF;

    SELECT * INTO v_participant
    FROM public.room_participants
    WHERE room_id = p_room_id AND user_id = v_uid
    FOR UPDATE;

    IF v_participant.id IS NULL THEN
        RAISE EXCEPTION 'Siz ushbu xona ishtirokchisi emassiz!';
    END IF;

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
    INTO v_total_parts, v_answered_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    IF v_total_parts > 0 AND v_answered_parts >= v_total_parts AND v_participant.answered_question_index = v_room.current_question_index THEN
        RETURN jsonb_build_object('accepted', FALSE, 'reason', 'ALL_ANSWERED_LOCKED');
    END IF;

    SELECT ARRAY_AGG(id ORDER BY id) INTO v_correct_ids
    FROM public.options
    WHERE question_id = p_question_id AND is_correct = TRUE;

    v_question_max_points := GREATEST(1, COALESCE(array_length(v_correct_ids, 1), 1));

    IF p_selected_option_ids IS NULL OR COALESCE(array_length(p_selected_option_ids, 1), 0) = 0 THEN
        v_is_unanswered := TRUE;
        v_is_correct := FALSE;
        v_earned_points := 0;
        v_status_str := 'unanswered';
    ELSE
        SELECT ARRAY_AGG(DISTINCT x ORDER BY x) INTO v_selected_sorted
        FROM UNNEST(p_selected_option_ids) AS x;

        SELECT COUNT(*) INTO v_earned_points
        FROM public.options
        WHERE question_id = p_question_id
          AND id = ANY(v_selected_sorted)
          AND is_correct = TRUE;

        SELECT COUNT(*) INTO v_wrong_selected_count
        FROM public.options
        WHERE question_id = p_question_id
          AND id = ANY(v_selected_sorted)
          AND is_correct = FALSE;

        IF v_earned_points = v_question_max_points AND v_wrong_selected_count = 0 THEN
            v_is_correct := TRUE;
            v_status_str := 'correct';
        ELSIF v_earned_points > 0 THEN
            v_is_partial := TRUE;
            v_status_str := 'partial';
        ELSE
            v_is_correct := FALSE;
            v_status_str := 'wrong';
        END IF;
    END IF;

    -- Javob logida time_spent_ms saqlanadi, lekin correct_time_ms FAQAT to'g'ri javoblar uchun yig'iladi
    v_log_entry := jsonb_build_object(
        'question_id', p_question_id,
        'question_index', v_room.current_question_index,
        'selected_ids', COALESCE(to_jsonb(p_selected_option_ids), '[]'::jsonb),
        'earned_points', v_earned_points,
        'max_points', v_question_max_points,
        'time_spent_ms', v_effective_time_ms,
        'correct_time_ms', CASE WHEN v_status_str IN ('correct', 'partial') THEN v_effective_time_ms ELSE 0 END,
        'status', v_status_str
    );

    SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
    INTO v_filtered_log
    FROM jsonb_array_elements(COALESCE(v_participant.answers_log, '[]'::jsonb)) AS elem
    WHERE COALESCE((elem->>'question_index')::INT, -999) <> v_room.current_question_index
      AND COALESCE(elem->>'question_id', '') <> p_question_id::TEXT;

    v_new_log := v_filtered_log || jsonb_build_array(v_log_entry);

    -- Jami to'g'ri javoblar va FAQAT to'g'ri javoblar uchun sarflangan vaqtni (v_sum_correct_time_ms) hisoblash
    SELECT
        COALESCE(SUM(COALESCE((e->>'earned_points')::INT, 0)), 0),
        COALESCE(SUM(COALESCE((e->>'max_points')::INT, 1)), 0),
        COUNT(*) FILTER (WHERE (e->>'status') IN ('correct', 'partial')),
        COUNT(*) FILTER (WHERE (e->>'status') = 'wrong'),
        COUNT(*) FILTER (WHERE (e->>'status') = 'unanswered'),
        COALESCE(SUM(COALESCE((e->>'time_spent_ms')::INT, 0)), 0),
        COALESCE(SUM(CASE WHEN (e->>'status') IN ('correct', 'partial') THEN COALESCE((e->>'time_spent_ms')::INT, 0) ELSE 0 END), 0)
    INTO v_sum_score, v_sum_max, v_sum_correct, v_sum_wrong, v_sum_unanswered, v_sum_time_ms, v_sum_correct_time_ms
    FROM jsonb_array_elements(v_new_log) AS e;

    UPDATE public.room_participants
    SET total_score = v_sum_score,
        max_possible_score = v_sum_max,
        correct_count = v_sum_correct,
        wrong_count = v_sum_wrong,
        unanswered_count = v_sum_unanswered,
        total_time_ms = v_sum_time_ms,
        correct_time_ms = v_sum_correct_time_ms,
        answered_question_index = v_room.current_question_index,
        answers_log = v_new_log
    WHERE id = v_participant.id
    RETURNING * INTO v_participant;

    UPDATE public.profiles
    SET last_seen_at = NOW()
    WHERE id = v_uid;

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
    INTO v_total_parts, v_answered_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    v_all_answered := (v_total_parts > 0 AND v_answered_parts >= v_total_parts);

    RETURN jsonb_build_object(
        'accepted', TRUE,
        'all_participants_answered', v_all_answered,
        'answered_participants_count', v_answered_parts,
        'total_participants_count', v_total_parts,
        'score', v_participant.total_score,
        'correct_count', v_participant.correct_count,
        'correct_time_ms', v_participant.correct_time_ms
    );
END;
$$;

-- 3. Xona holatini va reytingni qat'iy mezon (1: correct_count DESC, 2: correct_time_ms ASC, teng natijada DENSE_RANK) bo'yicha qaytarish
CREATE OR REPLACE FUNCTION public.get_room_state_rpc(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_room public.rooms;
    v_quiz public.quizzes;
    v_participants JSONB := '[]'::jsonb;
    v_questions JSONB := '[]'::jsonb;
    v_elapsed_sec INTEGER := 0;
    v_rem_sec INTEGER := 20;
    v_eff_timer INTEGER := 20;
    v_total_parts INTEGER := 0;
    v_answered_parts INTEGER := 0;
    v_all_answered BOOLEAN := FALSE;
    v_question_revealed BOOLEAN := FALSE;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;
    v_eff_timer := COALESCE(v_room.custom_time_per_question, v_quiz.time_per_question, 20);

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
    INTO v_total_parts, v_answered_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    v_all_answered := (v_total_parts > 0 AND v_answered_parts >= v_total_parts);

    -- 16.3 va 16.5-bandlar:
    -- Tartiblash FAQAT (1) correct_count DESC va (2) correct_time_ms ASC bo'yicha bajariladi.
    -- total_score yoki total_time_ms bu tartibga ta'sir qilmaydi!
    -- Teng natijada DENSE_RANK() orqali bir xil o'rin (computed_rank) beriladi.
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', ranked.id,
            'room_id', ranked.room_id,
            'user_id', ranked.user_id,
            'nickname_at_runtime', ranked.nickname_at_runtime,
            'first_name_at_runtime', ranked.first_name_at_runtime,
            'avatar_url_at_runtime', ranked.avatar_url_at_runtime,
            'role_at_runtime', ranked.role_at_runtime,
            'special_frame_at_runtime', ranked.special_frame_at_runtime,
            'total_score', ranked.total_score,
            'max_possible_score', ranked.max_possible_score,
            'correct_count', ranked.correct_count,
            'wrong_count', ranked.wrong_count,
            'unanswered_count', ranked.unanswered_count,
            'total_time_ms', ranked.total_time_ms,
            'correct_time_ms', ranked.correct_time_ms,
            'correct_time_sec', ROUND((ranked.correct_time_ms / 1000.0)::NUMERIC, 1),
            'answered_question_index', ranked.answered_question_index,
            'final_rank', COALESCE(ranked.final_rank, ranked.computed_rank),
            'computed_rank', ranked.computed_rank,
            'is_completed', ranked.is_completed,
            'coins_rewarded', ranked.coins_rewarded,
            'test_coins_awarded', ranked.test_coins_awarded,
            'joined_at', ranked.joined_at,
            'answers_log', CASE
                WHEN p_user_id IS NOT NULL AND (ranked.user_id = p_user_id OR v_room.host_id = p_user_id)
                THEN COALESCE(ranked.answers_log, '[]'::jsonb)
                ELSE '[]'::jsonb
            END
        )
        ORDER BY
            ranked.correct_count DESC,
            ranked.correct_time_ms ASC,
            ranked.joined_at ASC
    ), '[]'::jsonb)
    INTO v_participants
    FROM (
        SELECT
            rp.*,
            COALESCE(rp.correct_time_ms, 0) AS correct_time_ms_clean,
            DENSE_RANK() OVER (
                ORDER BY
                    COALESCE(rp.correct_count, 0) DESC,
                    COALESCE(rp.correct_time_ms, 0) ASC
            )::INT AS computed_rank
        FROM public.room_participants rp
        WHERE rp.room_id = p_room_id
    ) ranked;

    IF v_room.status = 'IN_PROGRESS' AND v_room.current_question_started_at IS NOT NULL THEN
        v_elapsed_sec := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)))::INT);
        v_rem_sec := GREATEST(0, v_eff_timer - v_elapsed_sec);
    ELSIF v_room.status = 'PAUSED' AND v_room.paused_remaining_seconds IS NOT NULL THEN
        v_rem_sec := GREATEST(1, v_room.paused_remaining_seconds);
    ELSE
        v_rem_sec := v_eff_timer;
    END IF;

    IF v_all_answered THEN
        v_rem_sec := 0;
    END IF;

    v_question_revealed := (v_rem_sec <= 0 OR v_all_answered OR v_room.status = 'FINISHED');
    v_questions := public.get_room_questions_safe(p_room_id, p_user_id);

    RETURN jsonb_build_object(
        'room', to_jsonb(v_room),
        'quiz', to_jsonb(v_quiz),
        'participants', v_participants,
        'questions', v_questions,
        'computed_remaining_seconds', v_rem_sec,
        'all_participants_answered', v_all_answered,
        'answered_participants_count', v_answered_parts,
        'total_participants_count', v_total_parts,
        'question_revealed', v_question_revealed,
        'server_now', NOW()
    );
END;
$$;

-- 4. Adolatli Token Taqsimlash RPC (16.3 va 17-bandlar):
--    1-mezon: correct_count DESC
--    2-mezon: correct_time_ms ASC
--    Teng natijada teng o'rin (DENSE_RANK).
--    Faqat kamida 5 nafar ishtirokchi (v_total_participants >= 5) qatnashgandagina token beriladi:
--    1-o'rin: 3 token, 2-o'rin: 2 token, 3-o'rin: 1 token, 4+ o'rin: 0 token.
CREATE OR REPLACE FUNCTION public.distribute_room_test_coins(
    p_room_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_room public.rooms;
    v_total_participants INTEGER := 0;
    v_rec RECORD;
    v_rank INTEGER := 0;
    v_prev_correct INTEGER := -1;
    v_prev_ctime INTEGER := -1;
    v_coins INTEGER := 0;
    v_awarded_list JSONB := '[]'::jsonb;
BEGIN
    IF p_room_id IS NULL THEN
        RETURN jsonb_build_object('distributed', FALSE, 'reason', 'NO_ROOM_ID');
    END IF;

    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
    IF v_room.id IS NULL OR v_room.status <> 'FINISHED' THEN
        RETURN jsonb_build_object('distributed', FALSE, 'reason', 'ROOM_NOT_FINISHED');
    END IF;

    SELECT COUNT(*) INTO v_total_participants
    FROM public.room_participants
    WHERE room_id = p_room_id;

    -- 16.3-band bo'yicha qat'iy tartiblash (total_score va total_time_ms aralashmaydi!):
    -- 1) Eng ko'p to'g'ri javob (correct_count DESC)
    -- 2) To'g'ri javoblar uchun eng kam vaqt (correct_time_ms ASC)
    -- 3) Ikkalasi ham teng bo'lsa — teng o'rin (v_rank o'zgarmaydi)
    FOR v_rec IN
        SELECT
            id,
            user_id,
            total_score,
            COALESCE(correct_count, 0) AS correct_count,
            COALESCE(correct_time_ms, 0) AS correct_time_ms,
            total_time_ms,
            coins_rewarded,
            test_coins_awarded
        FROM public.room_participants
        WHERE room_id = p_room_id
        ORDER BY
            COALESCE(correct_count, 0) DESC,
            COALESCE(correct_time_ms, 0) ASC,
            joined_at ASC
        FOR UPDATE
    LOOP
        IF v_rank = 0 THEN
            v_rank := 1;
        ELSIF v_rec.correct_count <> v_prev_correct OR v_rec.correct_time_ms <> v_prev_ctime THEN
            v_rank := v_rank + 1;
        END IF;

        v_prev_correct := v_rec.correct_count;
        v_prev_ctime := v_rec.correct_time_ms;

        -- 17-band: Kamida 5 ta ishtirokchi qatnashgandagina va kamida 1 ta to'g'ri javob topgandagina token beriladi!
        IF v_total_participants >= 5 AND COALESCE(v_rec.correct_count, 0) > 0 THEN
            IF v_rank = 1 THEN
                v_coins := 3;
            ELSIF v_rank = 2 THEN
                v_coins := 2;
            ELSIF v_rank = 3 THEN
                v_coins := 1;
            ELSE
                v_coins := 0;
            END IF;
        ELSE
            v_coins := 0;
        END IF;

        IF NOT COALESCE(v_rec.coins_rewarded, FALSE) THEN
            UPDATE public.room_participants
            SET final_rank = v_rank,
                is_completed = TRUE,
                coins_rewarded = TRUE,
                test_coins_awarded = v_coins
            WHERE id = v_rec.id;

            IF v_coins > 0 THEN
                INSERT INTO public.token_transactions (
                    user_id, room_id, quiz_id, amount, rank_position, tx_type, description
                ) VALUES (
                    v_rec.user_id, p_room_id, v_room.quiz_id, v_coins, v_rank, 'online_top3_reward',
                    format('Online testda %s-o''rin uchun +%s token mukofoti', v_rank, v_coins)
                )
                ON CONFLICT (room_id, user_id) DO NOTHING;

                IF FOUND THEN
                    UPDATE public.profiles
                    SET test_coins = COALESCE(test_coins, 0) + v_coins,
                        updated_at = NOW()
                    WHERE id = v_rec.user_id;
                END IF;
            END IF;
        ELSE
            v_coins := COALESCE(v_rec.test_coins_awarded, v_coins);
        END IF;

        v_awarded_list := v_awarded_list || jsonb_build_array(
            jsonb_build_object(
                'user_id', v_rec.user_id,
                'rank', v_rank,
                'test_coins_awarded', v_coins
            )
        );
    END LOOP;

    RETURN jsonb_build_object(
        'distributed', (v_total_participants >= 5),
        'participants_count', v_total_participants,
        'eligible_for_coins', (v_total_participants >= 5),
        'awards', v_awarded_list
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_quiz_answer(UUID, UUID, UUID[], INTEGER, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_room_state_rpc(UUID, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.distribute_room_test_coins(UUID) TO anon, authenticated;

-- ============================================================================
-- ATEST PLATFORMASI — MIGRATSIYA 005 (v9.2 FULL-STACK OVERHAUL)
-- Fayl: supabase/migrations/005_atest_v9_2_overhaul.sql
-- Maqsad:
--   1. Haqiqiy kombinatorik algoritm: C(n, k) va P(n, k) sig'imni hisoblash,
--      35+ parallel ishtirokchi uchun FOR UPDATE atomar tranzaksiya orqali
--      to'qnashuvsiz (collision-free) savollar kombinatsiyasi va javoblar
--      permutatsiyasini yaratish hamda qayta ulanuvchilar uchun tiklash (6-bo'lim).
--   2. Online test vaqt sinxronizatsiyasi: millisekund aniqlikdagi
--      computed_remaining_ms, server_now va Pause/Resume vaqtida
--      current_question_started_at ni aniq siljitish (3-bo'lim).
--   3. Adolatli baholash va Reyting: ko'p javobli savollarda barcha variantni
--      belgilash hiylasini bloklash, javobsiz savollar (unanswered_count) ni
--      aniq hisoblash, idempotent record_test_history (9-bo'lim).
--   4. Yuqori unumdorlik uchun qo'shimcha kompozit indekslar (10-bo'lim).
-- Eslatma: Barcha buyruqlar 100% xavfsiz (idempotent) — mavjud ma'lumotlar
--          o'chirilmaydi va jadvallar qayta yaratilmaydi!
-- ============================================================================

-- 1. rooms va room_participants jadvallariga kombinatorika va sinxronizatsiya ustunlarini qo'shish
ALTER TABLE public.rooms
    ADD COLUMN IF NOT EXISTS active_question_ids UUID[] DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS unique_combination BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS shuffle_questions_mode BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS shuffle_options_mode BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS range_start_q INTEGER DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS range_end_q INTEGER DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS custom_time_per_question INTEGER DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS questions_per_participant INTEGER DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS total_pool_questions INTEGER DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS combinatorial_possible_sets NUMERIC DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS combinatorial_possible_sequences NUMERIC DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS combinatorial_guaranteed BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.room_participants
    ADD COLUMN IF NOT EXISTS assigned_question_ids UUID[] DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS participant_slot_index INTEGER DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS combination_signature TEXT DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS option_shuffle_seed TEXT DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS correct_time_ms INTEGER NOT NULL DEFAULT 0;

-- 2. Yuqori unumdorlik uchun kompozit indekslar (35+ parallel foydalanuvchi uchun)
CREATE INDEX IF NOT EXISTS idx_room_participants_room_rank
    ON public.room_participants(room_id, correct_count DESC, correct_time_ms ASC, joined_at ASC);

CREATE INDEX IF NOT EXISTS idx_room_participants_room_user
    ON public.room_participants(room_id, user_id);

CREATE INDEX IF NOT EXISTS idx_room_participants_combo_sig
    ON public.room_participants(room_id, combination_signature);

CREATE INDEX IF NOT EXISTS idx_questions_quiz_order
    ON public.questions(quiz_id, order_number ASC);

CREATE INDEX IF NOT EXISTS idx_options_question_order
    ON public.options(question_id, order_index ASC);

-- 3. Matematik Kombinatorik Sig'imni Hisoblash Funksiyasi: C(n, k) va P(n, k)
CREATE OR REPLACE FUNCTION public.compute_combinatorial_capacity(
    p_n INTEGER,
    p_k INTEGER DEFAULT NULL,
    p_participants INTEGER DEFAULT 35
)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_n INTEGER := GREATEST(0, COALESCE(p_n, 0));
    v_k INTEGER := GREATEST(0, LEAST(COALESCE(p_n, 0), COALESCE(p_k, p_n, 0)));
    v_req INTEGER := GREATEST(1, COALESCE(p_participants, 35));
    v_cnk NUMERIC := 1;
    v_pnk NUMERIC := 1;
    v_i INTEGER;
    v_r INTEGER;
    v_cap NUMERIC := 1000000000000000; -- 10^15 cap to prevent overflow
BEGIN
    IF v_n <= 0 OR v_k <= 0 THEN
        RETURN jsonb_build_object(
            'n', v_n,
            'k', v_k,
            'combinations_cnk', 0,
            'permutations_pnk', 0,
            'required_participants', v_req,
            'is_guaranteed_for_room', FALSE,
            'is_subset_unique_possible', FALSE,
            'max_unique_participants', 0
        );
    END IF;

    -- C(n, k) = n! / (k! * (n - k)!)
    v_r := LEAST(v_k, v_n - v_k);
    FOR v_i IN 1..v_r LOOP
        v_cnk := TRUNC((v_cnk * (v_n - v_r + v_i)) / v_i);
        IF v_cnk > v_cap THEN
            v_cnk := v_cap;
            EXIT;
        END IF;
    END LOOP;

    -- P(n, k) = n! / (n - k)!
    FOR v_i IN 0..(v_k - 1) LOOP
        v_pnk := v_pnk * (v_n - v_i);
        IF v_pnk > v_cap THEN
            v_pnk := v_cap;
            EXIT;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'n', v_n,
        'k', v_k,
        'combinations_cnk', v_cnk,
        'permutations_pnk', v_pnk,
        'required_participants', v_req,
        'is_guaranteed_for_room', (v_pnk >= v_req),
        'is_subset_unique_possible', (v_cnk >= v_req),
        'max_unique_participants', LEAST(v_cap, v_pnk)
    );
END;
$$;

-- 4. Deterministik va Coprime-Stride asosidagi savollar permutatsiyasi yordamchi funksiyasi
CREATE OR REPLACE FUNCTION public.compute_seeded_question_order(
    p_base_ids UUID[],
    p_seed TEXT
)
RETURNS UUID[]
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT COALESCE(
        ARRAY(
            SELECT u.q_id
            FROM unnest(p_base_ids) WITH ORDINALITY AS u(q_id, idx)
            ORDER BY md5(COALESCE(p_seed, 'atest') || ':' || u.q_id::TEXT || ':' || u.idx::TEXT) ASC
        ),
        ARRAY[]::UUID[]
    );
$$;

-- 5. Atomar va To'qnashuvsiz (Collision-Free) Ishtirokchi Kombinatsiyasini Ajratish Funksiyasi
CREATE OR REPLACE FUNCTION public.assign_unique_participant_combination(
    p_room_id UUID,
    p_user_id UUID
)
RETURNS UUID[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_room public.rooms;
    v_participant public.room_participants;
    v_base_ids UUID[];
    v_pool_len INTEGER := 0;
    v_target_k INTEGER := 0;
    v_slot_idx INTEGER := 0;
    v_attempt INTEGER := 0;
    v_rotated_pool UUID[];
    v_subset_ids UUID[];
    v_candidate_ids UUID[];
    v_sig TEXT;
    v_q1_id UUID;
    v_collision BOOLEAN := FALSE;
    v_q1_used BOOLEAN := FALSE;
    v_stride INTEGER := 1;
    v_idx INTEGER;
    v_pos INTEGER;
BEGIN
    IF p_room_id IS NULL OR p_user_id IS NULL THEN
        RETURN ARRAY[]::UUID[];
    END IF;

    -- 1. Xona qatorini atomar qulflash (parallel 35+ ishtirokchi bir vaqtda kirganda race condition bo'lmasligi uchun)
    SELECT * INTO v_room
    FROM public.rooms
    WHERE id = p_room_id
    FOR UPDATE;

    IF v_room.id IS NULL THEN
        RETURN ARRAY[]::UUID[];
    END IF;

    -- 2. Asosiy savollar hovuzini (pool) aniqlash
    IF v_room.active_question_ids IS NOT NULL AND array_length(v_room.active_question_ids, 1) > 0 THEN
        v_base_ids := v_room.active_question_ids;
    ELSE
        SELECT ARRAY(
            SELECT q.id
            FROM public.questions q
            WHERE q.quiz_id = v_room.quiz_id
            ORDER BY q.order_number ASC
        ) INTO v_base_ids;
    END IF;

    v_pool_len := COALESCE(array_length(v_base_ids, 1), 0);
    IF v_pool_len = 0 THEN
        RETURN ARRAY[]::UUID[];
    END IF;

    v_target_k := LEAST(v_pool_len, GREATEST(1, COALESCE(v_room.questions_per_participant, v_pool_len)));

    -- 3. Ishtirokchi yozuvini tekshirish (agar avval kombinatsiya olgan bo'lsa — idempotent ravishda aynan o'zini qaytarish!)
    SELECT * INTO v_participant
    FROM public.room_participants
    WHERE room_id = p_room_id AND user_id = p_user_id
    FOR UPDATE;

    IF v_participant.id IS NOT NULL
       AND v_participant.assigned_question_ids IS NOT NULL
       AND array_length(v_participant.assigned_question_ids, 1) = v_target_k THEN
        RETURN v_participant.assigned_question_ids;
    END IF;

    -- 4. Ishtirokchiga atomar tartib raqami (slot_index: 0, 1, 2, ...) berish
    IF v_participant.id IS NOT NULL AND v_participant.participant_slot_index IS NOT NULL THEN
        v_slot_idx := v_participant.participant_slot_index;
    ELSE
        SELECT COALESCE(MAX(participant_slot_index), -1) + 1
        INTO v_slot_idx
        FROM public.room_participants
        WHERE room_id = p_room_id
          AND participant_slot_index IS NOT NULL;
    END IF;

    -- 5. Haqiqiy kombinatorik tanlov (C(n, k)) va to'qnashuvsiz permutatsiya (P(n, k))
    -- Xona darajasida bazaviy hovuzni deterministik aralashtiramiz
    v_rotated_pool := public.compute_seeded_question_order(v_base_ids, 'room_pool:' || p_room_id::TEXT);

    -- Coprime qadam (stride) tanlash: har bir slot turli savollar to'plamini olishi uchun
    v_stride := CASE
        WHEN v_pool_len <= 2 THEN 1
        WHEN (v_pool_len % 7) <> 0 THEN 7
        WHEN (v_pool_len % 5) <> 0 THEN 5
        WHEN (v_pool_len % 3) <> 0 THEN 3
        ELSE 1
    END;

    FOR v_attempt IN 0..64 LOOP
        -- 5a. Agar k < n bo'lsa, slot va attempt asosida k ta turli savollar kombinatsiyasini (subset) ajratib olamiz
        IF v_target_k < v_pool_len THEN
            v_subset_ids := ARRAY[]::UUID[];
            FOR v_idx IN 0..(v_target_k - 1) LOOP
                v_pos := ((v_slot_idx * v_target_k + v_attempt * 3 + v_idx * v_stride) % v_pool_len) + 1;
                v_subset_ids := array_append(v_subset_ids, v_rotated_pool[v_pos]);
            END LOOP;
            -- Agar tasodifiy ustma-ust tushish bo'lsa, yetishmagan savollarni to'ldiramiz
            SELECT ARRAY(
                SELECT DISTINCT x FROM unnest(v_subset_ids) WITH ORDINALITY AS t(x, ord)
            ) INTO v_subset_ids;
            IF COALESCE(array_length(v_subset_ids, 1), 0) < v_target_k THEN
                SELECT ARRAY(
                    SELECT u_id FROM (
                        SELECT s_id AS u_id, 1 AS prio, ord FROM unnest(v_subset_ids) WITH ORDINALITY AS s(s_id, ord)
                        UNION ALL
                        SELECT p_id AS u_id, 2 AS prio, ord FROM unnest(v_rotated_pool) WITH ORDINALITY AS p(p_id, ord)
                        WHERE NOT (p_id = ANY(v_subset_ids))
                    ) combined
                    ORDER BY prio ASC, ord ASC
                    LIMIT v_target_k
                ) INTO v_subset_ids;
            END IF;
        ELSE
            v_subset_ids := v_rotated_pool;
        END IF;

        -- 5b. Tanlangan k ta savolni ishtirokchi sloti va urug'i bo'yicha permutatsiyalash
        v_candidate_ids := public.compute_seeded_question_order(
            v_subset_ids,
            p_room_id::TEXT || ':slot_' || v_slot_idx::TEXT || ':uid_' || p_user_id::TEXT || ':att_' || v_attempt::TEXT
        );

        -- 5c. Latin-kvadrat siljitishi: dastlabki urinishda 1-savolni slot bo'yicha farqlash
        IF v_attempt = 0 AND array_length(v_candidate_ids, 1) > 1 THEN
            v_pos := (v_slot_idx % array_length(v_candidate_ids, 1)) + 1;
            IF v_pos > 1 THEN
                v_candidate_ids := v_candidate_ids[v_pos:array_length(v_candidate_ids, 1)] || v_candidate_ids[1:(v_pos - 1)];
            END IF;
        END IF;

        v_sig := md5(array_to_string(v_candidate_ids, ','));
        v_q1_id := v_candidate_ids[1];

        -- 5d. Xonadagi boshqa ishtirokchilarning kombinatsiyasi bilan to'qnashuv (collision) bor-yo'qligini tekshirish
        SELECT EXISTS (
            SELECT 1 FROM public.room_participants rp
            WHERE rp.room_id = p_room_id
              AND rp.user_id <> p_user_id
              AND (rp.combination_signature = v_sig OR rp.assigned_question_ids = v_candidate_ids)
        ) INTO v_collision;

        -- Imkon qadar 1-savol ham boshqa ishtirokchiniki bilan bir xil bo'lmasligini tekshirish (agar savollar soni yetarli bo'lsa)
        IF NOT v_collision AND v_attempt < 15 AND v_target_k > 2 THEN
            SELECT EXISTS (
                SELECT 1 FROM public.room_participants rp
                WHERE rp.room_id = p_room_id
                  AND rp.user_id <> p_user_id
                  AND rp.assigned_question_ids IS NOT NULL
                  AND array_length(rp.assigned_question_ids, 1) >= 1
                  AND rp.assigned_question_ids[1] = v_q1_id
            ) INTO v_q1_used;

            -- Agar hali foydalanilmagan 1-savollar mavjud bo'lsa (slot < target_k), boshqa 1-savolli variantni qidiramiz
            IF NOT v_q1_used OR v_slot_idx >= v_target_k THEN
                EXIT;
            END IF;
        ELSIF NOT v_collision THEN
            EXIT;
        END IF;
    END LOOP;

    -- 6. Natijani room_participants jadvaliga atomar saqlash
    IF v_participant.id IS NOT NULL THEN
        UPDATE public.room_participants
        SET assigned_question_ids = v_candidate_ids,
            participant_slot_index = v_slot_idx,
            combination_signature = v_sig,
            option_shuffle_seed = COALESCE(option_shuffle_seed, p_room_id::TEXT || ':' || p_user_id::TEXT || ':' || v_slot_idx::TEXT)
        WHERE id = v_participant.id;
    END IF;

    RETURN v_candidate_ids;
END;
$$;

-- 6. Online xona sozlamalarini (savollar soni, oraliq va kombinatorik kafolat) saqlash RPC
CREATE OR REPLACE FUNCTION public.configure_room_test_settings_rpc(
    p_room_id UUID,
    p_host_id UUID,
    p_active_question_ids UUID[] DEFAULT NULL,
    p_unique_combination BOOLEAN DEFAULT FALSE,
    p_shuffle_questions BOOLEAN DEFAULT FALSE,
    p_shuffle_options BOOLEAN DEFAULT TRUE,
    p_range_start INTEGER DEFAULT NULL,
    p_range_end INTEGER DEFAULT NULL,
    p_question_time_sec INTEGER DEFAULT NULL,
    p_questions_per_participant INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_host_id), p_host_id);
    v_room public.rooms;
    v_pool_ids UUID[];
    v_pool_n INTEGER := 0;
    v_eff_k INTEGER := 0;
    v_cap_info JSONB;
BEGIN
    SELECT * INTO v_room
    FROM public.rooms
    WHERE id = p_room_id
    FOR UPDATE;

    IF v_room.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Xona topilmadi.');
    END IF;

    IF v_room.host_id <> v_uid AND NOT public.is_admin() THEN
        RETURN jsonb_build_object('success', false, 'error', 'Faqat xona boshlovchisi sozlamalarni o''zgartira oladi.');
    END IF;

    IF p_active_question_ids IS NOT NULL AND array_length(p_active_question_ids, 1) > 0 THEN
        v_pool_ids := p_active_question_ids;
    ELSIF v_room.active_question_ids IS NOT NULL AND array_length(v_room.active_question_ids, 1) > 0 THEN
        v_pool_ids := v_room.active_question_ids;
    ELSE
        SELECT ARRAY(
            SELECT q.id
            FROM public.questions q
            WHERE q.quiz_id = v_room.quiz_id
            ORDER BY q.order_number ASC
        ) INTO v_pool_ids;
    END IF;

    v_pool_n := COALESCE(array_length(v_pool_ids, 1), 0);
    v_eff_k := LEAST(v_pool_n, GREATEST(1, COALESCE(p_questions_per_participant, v_pool_n)));
    v_cap_info := public.compute_combinatorial_capacity(v_pool_n, v_eff_k, 35);

    UPDATE public.rooms
    SET active_question_ids = CASE
            WHEN p_active_question_ids IS NOT NULL AND array_length(p_active_question_ids, 1) > 0
            THEN p_active_question_ids
            ELSE active_question_ids
        END,
        unique_combination = COALESCE(p_unique_combination, FALSE),
        shuffle_questions_mode = COALESCE(p_shuffle_questions, FALSE),
        shuffle_options_mode = COALESCE(p_shuffle_options, TRUE),
        range_start_q = p_range_start,
        range_end_q = p_range_end,
        custom_time_per_question = CASE
            WHEN p_question_time_sec IS NOT NULL THEN GREATEST(5, LEAST(180, p_question_time_sec))
            ELSE custom_time_per_question
        END,
        questions_per_participant = v_eff_k,
        total_pool_questions = v_pool_n,
        combinatorial_possible_sets = COALESCE((v_cap_info->>'combinations_cnk')::NUMERIC, 1),
        combinatorial_possible_sequences = COALESCE((v_cap_info->>'permutations_pnk')::NUMERIC, 1),
        combinatorial_guaranteed = COALESCE((v_cap_info->>'is_guaranteed_for_room')::BOOLEAN, FALSE)
    WHERE id = p_room_id
    RETURNING * INTO v_room;

    -- Agar xona LOBBY holatida bo'lsa, yangi sozlamalar bo'yicha kombinatsiyalar qayta shakllanishi uchun eski biriktirishlarni tozalaymiz
    IF v_room.status = 'LOBBY' THEN
        UPDATE public.room_participants
        SET assigned_question_ids = NULL,
            combination_signature = NULL
        WHERE room_id = p_room_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'room', to_jsonb(v_room),
        'combinatorial_capacity', v_cap_info
    );
END;
$$;

-- 7. Xona savollarini xavfsiz va ishtirokchining shaxsiy takrorlanmas kombinatsiyasida olish RPC
CREATE OR REPLACE FUNCTION public.get_room_questions_safe(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_include_all_correct BOOLEAN := FALSE;
    v_reveal_current_q BOOLEAN := FALSE;
    v_total_parts INTEGER := 0;
    v_answered_parts INTEGER := 0;
    v_elapsed_sec INTEGER := 0;
    v_eff_timer INTEGER := 20;
    v_base_ids UUID[];
    v_final_ids UUID[];
    v_target_k INTEGER := 0;
    v_opt_seed TEXT;
    v_result JSONB;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Xona topilmadi!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;
    v_eff_timer := COALESCE(v_room.custom_time_per_question, v_quiz.time_per_question, 20);

    -- 1) Asosiy savollar ro'yxatini aniqlash
    IF v_room.active_question_ids IS NOT NULL AND array_length(v_room.active_question_ids, 1) > 0 THEN
        v_base_ids := v_room.active_question_ids;
    ELSE
        SELECT ARRAY(
            SELECT q.id
            FROM public.questions q
            WHERE q.quiz_id = v_room.quiz_id
            ORDER BY q.order_number ASC
        ) INTO v_base_ids;

        -- Agar range_start_q va range_end_q berilgan bo'lsa, kesib olamiz
        IF v_room.range_start_q IS NOT NULL AND v_room.range_end_q IS NOT NULL
           AND v_room.range_start_q >= 1 AND v_room.range_end_q >= v_room.range_start_q
           AND COALESCE(array_length(v_base_ids, 1), 0) >= v_room.range_start_q THEN
            v_base_ids := v_base_ids[v_room.range_start_q : LEAST(array_length(v_base_ids, 1), v_room.range_end_q)];
        END IF;

        -- Agar odatiy rejimda savollarni aralashtirish yoqilgan bo'lsa, xona urug'i bo'yicha aralashtiramiz
        IF COALESCE(v_room.shuffle_questions_mode, v_quiz.shuffle_questions, FALSE) = TRUE
           AND COALESCE(v_room.unique_combination, FALSE) = FALSE THEN
            v_base_ids := public.compute_seeded_question_order(v_base_ids, 'room_shared:' || p_room_id::TEXT);
        END IF;
    END IF;

    v_target_k := LEAST(
        COALESCE(array_length(v_base_ids, 1), 0),
        GREATEST(1, COALESCE(v_room.questions_per_participant, COALESCE(array_length(v_base_ids, 1), 1)))
    );

    -- 2) Takrorlanmas kombinatsiya yoqilgan bo'lsa: server tomonidan atomar kombinatsiya berish
    IF COALESCE(v_room.unique_combination, FALSE) = TRUE
       AND v_uid IS NOT NULL
       AND v_room.host_id <> v_uid
       AND COALESCE(array_length(v_base_ids, 1), 0) > 1 THEN
        v_final_ids := public.assign_unique_participant_combination(p_room_id, v_uid);
        IF COALESCE(array_length(v_final_ids, 1), 0) = 0 THEN
            v_final_ids := v_base_ids[1:v_target_k];
        END IF;
        v_opt_seed := p_room_id::TEXT || ':uid_opt:' || v_uid::TEXT;
    ELSE
        IF v_target_k > 0 AND COALESCE(array_length(v_base_ids, 1), 0) > v_target_k THEN
            v_final_ids := v_base_ids[1:v_target_k];
        ELSE
            v_final_ids := v_base_ids;
        END IF;
        v_opt_seed := p_room_id::TEXT || ':shared_opt';
    END IF;

    -- 3) To'g'ri javob kalitlarini faqat ruxsat etilgan holatda ochish
    IF v_room.status = 'FINISHED' OR (v_uid IS NOT NULL AND v_room.host_id = v_uid) OR public.is_admin() THEN
        v_include_all_correct := TRUE;
    ELSIF v_room.status IN ('IN_PROGRESS', 'PAUSED') THEN
        SELECT
            COUNT(*),
            COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
        INTO v_total_parts, v_answered_parts
        FROM public.room_participants
        WHERE room_id = p_room_id;

        IF v_room.current_question_started_at IS NOT NULL THEN
            v_elapsed_sec := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)))::INT);
        END IF;

        IF v_elapsed_sec >= v_eff_timer
           OR (v_total_parts > 0 AND v_answered_parts >= v_total_parts)
        THEN
            v_reveal_current_q := TRUE;
        END IF;
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', q.id,
            'order_number', ord.seq_num,
            'original_order_number', q.order_number,
            'question_text', q.question_text,
            'correct_count', (
                SELECT COUNT(*) FROM public.options o_cnt
                WHERE o_cnt.question_id = q.id AND o_cnt.is_correct = TRUE
            ),
            'options', (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'id', o.id,
                        'text', o.option_text,
                        'order_index', o.order_index,
                        'is_correct', CASE
                            WHEN v_include_all_correct THEN o.is_correct
                            WHEN (ord.seq_num - 1) < COALESCE(v_room.current_question_index, 0) THEN o.is_correct
                            WHEN (ord.seq_num - 1) = COALESCE(v_room.current_question_index, 0) AND v_reveal_current_q THEN o.is_correct
                            ELSE NULL
                        END
                    ) ORDER BY
                        CASE
                            WHEN COALESCE(v_room.unique_combination, FALSE) = TRUE
                                 OR COALESCE(v_room.shuffle_options_mode, v_quiz.shuffle_options, FALSE) = TRUE
                            THEN md5(v_opt_seed || ':' || q.id::TEXT || ':' || o.id::TEXT)
                            ELSE LPAD(o.order_index::TEXT, 6, '0')
                        END ASC
                ), '[]'::jsonb)
                FROM public.options o
                WHERE o.question_id = q.id
            )
        ) ORDER BY ord.seq_num ASC
    ), '[]'::jsonb)
    INTO v_result
    FROM unnest(v_final_ids) WITH ORDINALITY AS ord(q_id, seq_num)
    JOIN public.questions q ON q.id = ord.q_id;

    RETURN v_result;
END;
$$;

-- 8. Xona holatini yangilash RPC: Pause/Resume vaqtida current_question_started_at ni aniq saqlash
--    va FINISHED holatida javobsiz savollarni (unanswered_count) to'liq hisoblash
CREATE OR REPLACE FUNCTION public.update_room_state_rpc(
    p_room_id UUID,
    p_host_id UUID,
    p_status TEXT,
    p_question_index INTEGER DEFAULT NULL,
    p_paused_remaining INTEGER DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_host_id), p_host_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_prev_status TEXT;
    v_prev_q_idx INTEGER;
    v_eff_timer INTEGER := 20;
    v_elapsed_sec INTEGER := 0;
    v_computed_rem INTEGER := 20;
    v_total_q INTEGER := 1;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Online test xonasi topilmadi!';
    END IF;

    IF v_room.host_id <> v_uid AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Faqat xona tashkilotchisi test holatini boshqara oladi!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;
    v_eff_timer := COALESCE(v_room.custom_time_per_question, v_quiz.time_per_question, 20);

    v_prev_status := v_room.status;
    v_prev_q_idx := v_room.current_question_index;

    IF v_prev_status = 'IN_PROGRESS' AND v_room.current_question_started_at IS NOT NULL THEN
        v_elapsed_sec := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)))::INT);
        v_computed_rem := GREATEST(1, v_eff_timer - v_elapsed_sec);
    ELSE
        v_computed_rem := COALESCE(p_paused_remaining, v_room.paused_remaining_seconds, v_eff_timer);
    END IF;

    UPDATE public.rooms
    SET status = COALESCE(p_status, status),
        current_question_index = COALESCE(p_question_index, current_question_index),
        current_question_started_at = CASE
            -- Yangi savolga o'tilganda yoki LOBBY dan boshlanganda
            WHEN p_status = 'IN_PROGRESS' AND (
                v_prev_status = 'LOBBY'
                OR (p_question_index IS NOT NULL AND p_question_index <> v_prev_q_idx)
            ) THEN NOW()
            -- PAUSED holatidan IN_PROGRESS ga qaytganda oldin sarflangan vaqtni hisobga olamiz
            WHEN p_status = 'IN_PROGRESS' AND v_prev_status = 'PAUSED' THEN
                NOW() - MAKE_INTERVAL(secs => GREATEST(0, v_eff_timer - COALESCE(v_room.paused_remaining_seconds, p_paused_remaining, v_eff_timer)))
            ELSE current_question_started_at
        END,
        paused_remaining_seconds = CASE
            WHEN p_status = 'PAUSED' THEN COALESCE(p_paused_remaining, v_computed_rem)
            WHEN p_status = 'IN_PROGRESS' THEN NULL
            ELSE paused_remaining_seconds
        END,
        finished_at = CASE
            WHEN p_status IN ('FINISHED', 'EXPIRED') THEN NOW()
            ELSE finished_at
        END
    WHERE id = p_room_id
    RETURNING * INTO v_room;

    -- Test yakunlanganda barcha ishtirokchilar uchun javobsiz savollar sonini (unanswered_count) va mukofotlarni hisoblaymiz
    IF v_room.status = 'FINISHED' THEN
        v_total_q := COALESCE(
            v_room.questions_per_participant,
            array_length(v_room.active_question_ids, 1),
            v_quiz.questions_count,
            (SELECT COUNT(*)::INT FROM public.questions WHERE quiz_id = v_room.quiz_id),
            1
        );

        UPDATE public.room_participants
        SET unanswered_count = GREATEST(0, v_total_q - COALESCE(correct_count, 0) - COALESCE(wrong_count, 0)),
            is_completed = TRUE
        WHERE room_id = p_room_id;

        PERFORM public.distribute_room_test_coins(p_room_id);
    END IF;

    RETURN to_jsonb(v_room);
END;
$$;

-- 9. Online testda javob yuborish: server timestamp orqali vaqtni hisoblash va adolatli ball berish
CREATE OR REPLACE FUNCTION public.submit_quiz_answer(
    p_room_id UUID,
    p_question_id UUID,
    p_selected_option_ids UUID[],
    p_time_spent_ms INTEGER DEFAULT 0,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_correct_ids UUID[];
    v_selected_sorted UUID[];
    v_question_max_points INTEGER := 1;
    v_raw_correct_selected INTEGER := 0;
    v_earned_points INTEGER := 0;
    v_wrong_selected_count INTEGER := 0;
    v_is_correct BOOLEAN := FALSE;
    v_is_partial BOOLEAN := FALSE;
    v_is_unanswered BOOLEAN := FALSE;
    v_status_str TEXT := 'wrong';
    v_participant public.room_participants;
    v_new_log JSONB := '[]'::jsonb;
    v_filtered_log JSONB := '[]'::jsonb;
    v_log_entry JSONB;
    v_sum_score INTEGER := 0;
    v_sum_max INTEGER := 0;
    v_sum_correct INTEGER := 0;
    v_sum_wrong INTEGER := 0;
    v_sum_unanswered INTEGER := 0;
    v_sum_time_ms INTEGER := 0;
    v_sum_correct_time_ms INTEGER := 0;
    v_elapsed_sec INTEGER := 0;
    v_server_elapsed_ms INTEGER := 0;
    v_effective_time_ms INTEGER := 0;
    v_q_limit_sec INTEGER := 20;
    v_total_q INTEGER := 1;
    v_total_parts INTEGER := 0;
    v_answered_parts INTEGER := 0;
    v_all_answered BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL OR v_room.status <> 'IN_PROGRESS' THEN
        RAISE EXCEPTION 'Test hozir faol holatda emas!';
    END IF;

    IF v_room.host_id = v_uid THEN
        RAISE EXCEPTION 'Xona tashkilotchisi ishtirokchi sifatida javob bera olmaydi!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;
    v_q_limit_sec := COALESCE(v_room.custom_time_per_question, v_quiz.time_per_question, 20);
    v_total_q := COALESCE(
        v_room.questions_per_participant,
        array_length(v_room.active_question_ids, 1),
        v_quiz.questions_count,
        1
    );

    -- Vaqtni qurilma soatiga emas, serverning authoritative timestamp (NOW() - current_question_started_at) qiymatiga asoslanib hisoblash
    IF v_room.current_question_started_at IS NOT NULL THEN
        v_server_elapsed_ms := GREATEST(100, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)) * 1000)::INT);
        v_elapsed_sec := FLOOR(v_server_elapsed_ms / 1000.0)::INT;
        IF v_elapsed_sec > (v_q_limit_sec + 4) THEN
            RETURN jsonb_build_object('accepted', FALSE, 'reason', 'TIME_EXPIRED');
        END IF;
        v_effective_time_ms := LEAST(v_q_limit_sec * 1000, v_server_elapsed_ms);
    ELSE
        v_effective_time_ms := GREATEST(100, LEAST(v_q_limit_sec * 1000, COALESCE(p_time_spent_ms, 1000)));
    END IF;

    SELECT * INTO v_participant
    FROM public.room_participants
    WHERE room_id = p_room_id AND user_id = v_uid
    FOR UPDATE;

    IF v_participant.id IS NULL THEN
        RAISE EXCEPTION 'Siz ushbu xona ishtirokchisi emassiz!';
    END IF;

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
    INTO v_total_parts, v_answered_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    IF v_total_parts > 0 AND v_answered_parts >= v_total_parts AND v_participant.answered_question_index = v_room.current_question_index THEN
        RETURN jsonb_build_object('accepted', FALSE, 'reason', 'ALL_ANSWERED_LOCKED');
    END IF;

    SELECT ARRAY_AGG(id ORDER BY id) INTO v_correct_ids
    FROM public.options
    WHERE question_id = p_question_id AND is_correct = TRUE;

    v_question_max_points := GREATEST(1, COALESCE(array_length(v_correct_ids, 1), 1));

    IF p_selected_option_ids IS NULL OR COALESCE(array_length(p_selected_option_ids, 1), 0) = 0 THEN
        v_is_unanswered := TRUE;
        v_is_correct := FALSE;
        v_earned_points := 0;
        v_status_str := 'unanswered';
    ELSE
        SELECT ARRAY_AGG(DISTINCT x ORDER BY x) INTO v_selected_sorted
        FROM UNNEST(p_selected_option_ids) AS x;

        SELECT COUNT(*) INTO v_raw_correct_selected
        FROM public.options
        WHERE question_id = p_question_id
          AND id = ANY(v_selected_sorted)
          AND is_correct = TRUE;

        SELECT COUNT(*) INTO v_wrong_selected_count
        FROM public.options
        WHERE question_id = p_question_id
          AND id = ANY(v_selected_sorted)
          AND is_correct = FALSE;

        -- Adolatli baholash: noto'g'ri tanlangan variantlar to'g'ri tanlovni kamaytiradi (barcha variantni belgilash hiylasidan himoya)
        IF v_raw_correct_selected = v_question_max_points AND v_wrong_selected_count = 0 THEN
            v_earned_points := v_question_max_points;
            v_is_correct := TRUE;
            v_status_str := 'correct';
        ELSIF v_raw_correct_selected > v_wrong_selected_count AND v_question_max_points > 1 THEN
            v_earned_points := v_raw_correct_selected - v_wrong_selected_count;
            v_is_partial := TRUE;
            v_status_str := 'partial';
        ELSE
            v_earned_points := 0;
            v_is_correct := FALSE;
            v_status_str := 'wrong';
        END IF;
    END IF;

    -- Bir savol uchun ikki marta ball qo'shilmasligi uchun avvalgi yozuv (question_id va question_index bo'yicha) almashtiriladi
    v_log_entry := jsonb_build_object(
        'question_id', p_question_id,
        'question_index', v_room.current_question_index,
        'selected_ids', COALESCE(to_jsonb(p_selected_option_ids), '[]'::jsonb),
        'earned_points', v_earned_points,
        'max_points', v_question_max_points,
        'time_spent_ms', v_effective_time_ms,
        'correct_time_ms', CASE WHEN v_status_str IN ('correct', 'partial') THEN v_effective_time_ms ELSE 0 END,
        'status', v_status_str
    );

    SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
    INTO v_filtered_log
    FROM jsonb_array_elements(COALESCE(v_participant.answers_log, '[]'::jsonb)) AS elem
    WHERE COALESCE((elem->>'question_index')::INT, -999) <> v_room.current_question_index
      AND COALESCE(elem->>'question_id', '') <> p_question_id::TEXT;

    v_new_log := v_filtered_log || jsonb_build_array(v_log_entry);

    SELECT
        COALESCE(SUM(COALESCE((e->>'earned_points')::INT, 0)), 0),
        COALESCE(SUM(COALESCE((e->>'max_points')::INT, 1)), 0),
        COUNT(*) FILTER (WHERE (e->>'status') IN ('correct', 'partial')),
        COUNT(*) FILTER (WHERE (e->>'status') = 'wrong'),
        COUNT(*) FILTER (WHERE (e->>'status') = 'unanswered'),
        COALESCE(SUM(COALESCE((e->>'time_spent_ms')::INT, 0)), 0),
        COALESCE(SUM(CASE WHEN (e->>'status') IN ('correct', 'partial') THEN COALESCE((e->>'time_spent_ms')::INT, 0) ELSE 0 END), 0)
    INTO v_sum_score, v_sum_max, v_sum_correct, v_sum_wrong, v_sum_unanswered, v_sum_time_ms, v_sum_correct_time_ms
    FROM jsonb_array_elements(v_new_log) AS e;

    v_sum_unanswered := GREATEST(v_sum_unanswered, GREATEST(0, (v_room.current_question_index + 1) - v_sum_correct - v_sum_wrong));

    UPDATE public.room_participants
    SET total_score = v_sum_score,
        max_possible_score = v_sum_max,
        correct_count = v_sum_correct,
        wrong_count = v_sum_wrong,
        unanswered_count = v_sum_unanswered,
        total_time_ms = v_sum_time_ms,
        correct_time_ms = v_sum_correct_time_ms,
        answered_question_index = v_room.current_question_index,
        answers_log = v_new_log
    WHERE id = v_participant.id
    RETURNING * INTO v_participant;

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
    INTO v_total_parts, v_answered_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    v_all_answered := (v_total_parts > 0 AND v_answered_parts >= v_total_parts);

    RETURN jsonb_build_object(
        'accepted', TRUE,
        'all_participants_answered', v_all_answered,
        'answered_participants_count', v_answered_parts,
        'total_participants_count', v_total_parts,
        'score', v_participant.total_score,
        'correct_count', v_participant.correct_count,
        'wrong_count', v_participant.wrong_count,
        'unanswered_count', v_participant.unanswered_count,
        'correct_time_ms', v_participant.correct_time_ms,
        'server_now', NOW()
    );
END;
$$;

-- 10. Xona holatini va reytingni millisekund aniqlikdagi vaqt hamda kombinatorik ma'lumotlar bilan qaytarish
CREATE OR REPLACE FUNCTION public.get_room_state_rpc(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_participants JSONB := '[]'::jsonb;
    v_questions JSONB := '[]'::jsonb;
    v_elapsed_ms INTEGER := 0;
    v_rem_ms INTEGER := 20000;
    v_rem_sec INTEGER := 20;
    v_eff_timer INTEGER := 20;
    v_total_parts INTEGER := 0;
    v_answered_parts INTEGER := 0;
    v_all_answered BOOLEAN := FALSE;
    v_question_revealed BOOLEAN := FALSE;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;
    v_eff_timer := COALESCE(v_room.custom_time_per_question, v_quiz.time_per_question, 20);

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index)
    INTO v_total_parts, v_answered_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    v_all_answered := (v_total_parts > 0 AND v_answered_parts >= v_total_parts);

    -- Reyting ustuvorligi:
    -- 1. To'g'ri javoblar soni (correct_count DESC)
    -- 2. To'g'ri javoblar uchun sarflangan server vaqti (correct_time_ms ASC)
    -- 3. Teng natijada DENSE_RANK()
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', ranked.id,
            'room_id', ranked.room_id,
            'user_id', ranked.user_id,
            'nickname_at_runtime', ranked.nickname_at_runtime,
            'first_name_at_runtime', ranked.first_name_at_runtime,
            'avatar_url_at_runtime', ranked.avatar_url_at_runtime,
            'role_at_runtime', ranked.role_at_runtime,
            'special_frame_at_runtime', ranked.special_frame_at_runtime,
            'total_score', ranked.total_score,
            'max_possible_score', ranked.max_possible_score,
            'correct_count', ranked.correct_count,
            'wrong_count', ranked.wrong_count,
            'unanswered_count', ranked.unanswered_count,
            'total_time_ms', ranked.total_time_ms,
            'correct_time_ms', ranked.correct_time_ms,
            'correct_time_sec', ROUND((ranked.correct_time_ms / 1000.0)::NUMERIC, 1),
            'answered_question_index', ranked.answered_question_index,
            'final_rank', COALESCE(ranked.final_rank, ranked.computed_rank),
            'computed_rank', ranked.computed_rank,
            'is_completed', ranked.is_completed,
            'coins_rewarded', ranked.coins_rewarded,
            'test_coins_awarded', ranked.test_coins_awarded,
            'joined_at', ranked.joined_at,
            'answers_log', CASE
                WHEN v_room.status = 'FINISHED'
                     OR (v_uid IS NOT NULL AND (ranked.user_id = v_uid OR v_room.host_id = v_uid))
                THEN COALESCE(ranked.answers_log, '[]'::jsonb)
                ELSE '[]'::jsonb
            END
        )
        ORDER BY
            ranked.correct_count DESC,
            ranked.correct_time_ms ASC,
            ranked.joined_at ASC
    ), '[]'::jsonb)
    INTO v_participants
    FROM (
        SELECT
            rp.*,
            DENSE_RANK() OVER (
                ORDER BY
                    COALESCE(rp.correct_count, 0) DESC,
                    COALESCE(rp.correct_time_ms, 0) ASC
            )::INT AS computed_rank
        FROM public.room_participants rp
        WHERE rp.room_id = p_room_id
    ) ranked;

    IF v_room.status = 'IN_PROGRESS' AND v_room.current_question_started_at IS NOT NULL THEN
        v_elapsed_ms := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)) * 1000)::INT);
        v_rem_ms := GREATEST(0, (v_eff_timer * 1000) - v_elapsed_ms);
        v_rem_sec := CEIL(v_rem_ms / 1000.0)::INT;
    ELSIF v_room.status = 'PAUSED' AND v_room.paused_remaining_seconds IS NOT NULL THEN
        v_rem_sec := GREATEST(1, v_room.paused_remaining_seconds);
        v_rem_ms := v_rem_sec * 1000;
    ELSE
        v_rem_sec := v_eff_timer;
        v_rem_ms := v_eff_timer * 1000;
    END IF;

    IF v_all_answered THEN
        v_rem_sec := 0;
        v_rem_ms := 0;
    END IF;

    v_question_revealed := (v_rem_ms <= 0 OR v_all_answered OR v_room.status = 'FINISHED');
    v_questions := public.get_room_questions_safe(p_room_id, v_uid);

    RETURN jsonb_build_object(
        'room', to_jsonb(v_room),
        'quiz', to_jsonb(v_quiz),
        'participants', v_participants,
        'questions', v_questions,
        'computed_remaining_seconds', v_rem_sec,
        'computed_remaining_ms', v_rem_ms,
        'question_started_at', v_room.current_question_started_at,
        'all_participants_answered', v_all_answered,
        'answered_participants_count', v_answered_parts,
        'total_participants_count', v_total_parts,
        'question_revealed', v_question_revealed,
        'server_now', NOW()
    );
END;
$$;

-- 11. Idempotent record_test_history (bir xil foydalanuvchi natijasi Online xonada takroran yozilmasligi uchun)
CREATE OR REPLACE FUNCTION public.record_test_history(
    p_quiz_id UUID,
    p_room_id UUID,
    p_quiz_title TEXT,
    p_mode TEXT,
    p_score INTEGER,
    p_total_questions INTEGER,
    p_duration_sec INTEGER,
    p_rank_position INTEGER DEFAULT NULL,
    p_participants_count INTEGER DEFAULT NULL,
    p_badge_label TEXT DEFAULT NULL,
    p_user_id UUID DEFAULT NULL,
    p_correct_time_ms INTEGER DEFAULT NULL,
    p_author_nickname TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(public.resolve_user_id(p_user_id), p_user_id);
    v_pct INTEGER;
    v_hist public.test_history;
    v_author_id UUID := NULL;
    v_author_nick TEXT := NULL;
    v_eff_correct_ms INTEGER := 0;
    v_eff_correct_sec NUMERIC(10, 2) := 0;
    v_norm_mode TEXT := CASE WHEN UPPER(COALESCE(p_mode, 'SOLO')) = 'MULTI' THEN 'MULTI' ELSE 'SOLO' END;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    -- Idempotency: agar ushbu foydalanuvchi uchun ushbu Online xona (room_id) natijasi allaqachon yozilgan bo'lsa, takroran yozmaymiz!
    IF v_norm_mode = 'MULTI' AND p_room_id IS NOT NULL THEN
        SELECT * INTO v_hist
        FROM public.test_history
        WHERE user_id = v_uid AND room_id = p_room_id AND mode = 'MULTI'
        ORDER BY completed_at DESC
        LIMIT 1;

        IF v_hist.id IS NOT NULL THEN
            RETURN to_jsonb(v_hist);
        END IF;
    END IF;

    IF p_quiz_id IS NOT NULL THEN
        SELECT q.author_id, q.author_nickname
        INTO v_author_id, v_author_nick
        FROM public.quizzes q
        WHERE q.id = p_quiz_id;
    END IF;

    v_author_nick := COALESCE(NULLIF(TRIM(COALESCE(p_author_nickname, '')), ''), v_author_nick, 'Muallif');

    IF p_correct_time_ms IS NOT NULL AND p_correct_time_ms >= 0 THEN
        v_eff_correct_ms := p_correct_time_ms;
    ELSIF v_norm_mode = 'MULTI' AND p_room_id IS NOT NULL THEN
        SELECT COALESCE(rp.correct_time_ms, rp.total_time_ms, 0)
        INTO v_eff_correct_ms
        FROM public.room_participants rp
        WHERE rp.room_id = p_room_id AND rp.user_id = v_uid
        LIMIT 1;
    ELSE
        v_eff_correct_ms := GREATEST(0, COALESCE(p_duration_sec, 0) * 1000);
    END IF;

    v_eff_correct_sec := ROUND((COALESCE(v_eff_correct_ms, 0) / 1000.0)::NUMERIC, 2);

    v_pct := CASE WHEN COALESCE(p_total_questions, 0) > 0
                  THEN ROUND((p_score::NUMERIC / p_total_questions::NUMERIC) * 100)::INT
                  ELSE 0 END;

    IF v_norm_mode = 'MULTI' AND p_room_id IS NOT NULL THEN
        PERFORM public.distribute_room_test_coins(p_room_id);
    END IF;

    INSERT INTO public.test_history (
        user_id, quiz_id, room_id, quiz_title, author_id, author_nickname,
        mode, score, correct_count,
        total_questions, accuracy_percent, duration_sec,
        correct_time_ms, correct_time_sec,
        rank_position, participants_count, badge_label, test_coins_earned
    ) VALUES (
        v_uid, p_quiz_id, p_room_id, COALESCE(NULLIF(TRIM(p_quiz_title), ''), 'Test'),
        v_author_id, v_author_nick,
        v_norm_mode,
        COALESCE(p_score, 0), COALESCE(p_score, 0),
        GREATEST(1, COALESCE(p_total_questions, 1)), v_pct, GREATEST(0, COALESCE(p_duration_sec, 0)),
        COALESCE(v_eff_correct_ms, 0), COALESCE(v_eff_correct_sec, 0),
        COALESCE(p_rank_position, 1), GREATEST(1, COALESCE(p_participants_count, 1)),
        COALESCE(p_badge_label, 'Ishtirokchi'),
        CASE
            WHEN v_norm_mode = 'MULTI' AND p_room_id IS NOT NULL THEN COALESCE((
                SELECT rp.test_coins_awarded FROM public.room_participants rp
                WHERE rp.room_id = p_room_id AND rp.user_id = v_uid LIMIT 1
            ), 0)
            ELSE 0
        END
    ) RETURNING * INTO v_hist;

    RETURN to_jsonb(v_hist);
END;
$$;

GRANT EXECUTE ON FUNCTION public.compute_combinatorial_capacity(INTEGER, INTEGER, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_seeded_question_order(UUID[], TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_unique_participant_combination(UUID, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.configure_room_test_settings_rpc(UUID, UUID, UUID[], BOOLEAN, BOOLEAN, BOOLEAN, INTEGER, INTEGER, INTEGER, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_room_questions_safe(UUID, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_room_state_rpc(UUID, UUID, TEXT, INTEGER, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_quiz_answer(UUID, UUID, UUID[], INTEGER, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_room_state_rpc(UUID, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_test_history(UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, UUID, INTEGER, TEXT) TO anon, authenticated;

-- ============================================================================
-- ATEST PLATFORMASI — MIGRATSIYA 006 (v9.3 FULL-STACK PROFESSIONAL UPGRADE)
-- Fayl: supabase/migrations/006_atest_v9_3_upgrade.sql
-- Maqsad:
--   1. Ko'p javobli savollar uchun qat'iy to'plam mosligi (Exact-Set Matching):
--      faqat belgilangan variantlar to'plami to'g'ri javoblar to'plamiga aynan
--      mos kelgandagina javob to'g'ri hisoblanadi (3 va 12.3-bo'limlar).
--   2. Online testda Administrator (Room Host) va Ishtirokchi (Participant)
--      huquqlarini backend/RPC/RLS darajasida qat'iy himoyalash (4-bo'lim).
--   3. Online test davomida to'g'ri javoblarni (is_correct) barcha ishtirokchilar
--      va hatto test tuzuvchi (Room Admin) uchun ham test yakunlanmaguncha
--      (status = 'FINISHED' bo'lmaguncha) server darajasida yashirish (5-bo'lim).
--   4. Real-time monitoring va 2D animatsion reyting (1..4 Chaqmoq, 5..6 Raketa,
--      7+ Toshbaqa, Javob bermaganlar uchun Emaklayotgan chaqaloq) uchun server
--      vaqti (current_q_answered_at) va qayta yuborishda o'zgarmas birinchi javob
--      vaqti algoritmi (6 va 10-bo'limlar).
--   5. Do'stlarni qidirishda haqiqiy last_seen_at va online holati hamda oxirgi
--      faollik vaqti bo'yicha saralash (8.2-bo'lim).
--   6. Har bir qatnashchiga savollar va variantlarning takrorlanmas individual
--      kombinatsiyasini serverda saqlash va F5 da o'zgarmasligini ta'minlash (9-bo'lim).
-- Eslatma: Barcha buyruqlar 100% xavfsiz (idempotent) — mavjud jadvallar va
--          ma'lumotlar saqlanib qoladi!
-- ============================================================================

-- 1. rooms va room_participants jadvallariga v9.3 monitoring va xavfsizlik ustunlarini qo'shish
ALTER TABLE public.rooms
    ADD COLUMN IF NOT EXISTS host_control_token TEXT DEFAULT md5(random()::TEXT || clock_timestamp()::TEXT);

ALTER TABLE public.room_participants
    ADD COLUMN IF NOT EXISTS participant_status TEXT NOT NULL DEFAULT 'active',
    ADD COLUMN IF NOT EXISTS left_at TIMESTAMPTZ DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS current_q_answered_at TIMESTAMPTZ DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS current_q_time_ms INTEGER DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS current_q_rank INTEGER DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_room_participants_q_speed
    ON public.room_participants(room_id, answered_question_index, current_q_answered_at ASC, current_q_time_ms ASC);

-- 2. Xona administratori (Test tuzuvchi) huquqini backendda qat'iy tekshiruvchi funksiya (4-bo'lim)
CREATE OR REPLACE FUNCTION public.verify_room_admin_access(
    p_room_id UUID,
    p_claimed_host_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_room public.rooms;
    v_effective_uid UUID;
    v_is_only_participant BOOLEAN := FALSE;
BEGIN
    IF p_room_id IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RETURN FALSE;
    END IF;

    -- Agar global tizim administratori bo'lsa ruxsat beriladi
    IF public.is_admin() THEN
        RETURN TRUE;
    END IF;

    -- Agar Supabase Auth sessiyasi mavjud bo'lsa, faqat haqiqiy auth.uid() tekshiriladi (konsoldan p_host_id qalbakilashtirish bloklanadi)
    IF v_auth_uid IS NOT NULL THEN
        RETURN (v_auth_uid = v_room.host_id);
    END IF;

    -- Agar fallback ID ishlatilsa, u xona host_id ga teng bo'lishi va oddiy ishtirokchi bo'lmasligi shart
    v_effective_uid := COALESCE(public.resolve_user_id(p_claimed_host_id), p_claimed_host_id);
    IF v_effective_uid IS NULL OR v_effective_uid <> v_room.host_id THEN
        RETURN FALSE;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.room_participants rp
        WHERE rp.room_id = p_room_id
          AND rp.user_id = v_effective_uid
          AND rp.user_id <> v_room.host_id
    ) INTO v_is_only_participant;

    IF v_is_only_participant THEN
        RETURN FALSE;
    END IF;

    RETURN TRUE;
END;
$$;

-- 3. Ishtirokchining xonadagi faollik holatini yangilash (Chiqib ketish / Faol / Aloqa uzilishi) RPC (6.4-bo'lim)
CREATE OR REPLACE FUNCTION public.update_participant_room_status_rpc(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL,
    p_status TEXT DEFAULT 'left'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(auth.uid(), public.resolve_user_id(p_user_id), p_user_id);
    v_norm_status TEXT := LOWER(TRIM(COALESCE(p_status, 'left')));
    v_part public.room_participants;
BEGIN
    IF p_room_id IS NULL OR v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Parametrlar yetarli emas');
    END IF;

    IF v_norm_status NOT IN ('active', 'left', 'disconnected', 'finished') THEN
        v_norm_status := 'left';
    END IF;

    UPDATE public.room_participants
    SET participant_status = v_norm_status,
        left_at = CASE WHEN v_norm_status = 'left' THEN NOW() ELSE left_at END,
        last_active_at = CASE WHEN v_norm_status = 'active' THEN NOW() ELSE last_active_at END
    WHERE room_id = p_room_id AND user_id = v_uid
    RETURNING * INTO v_part;

    RETURN jsonb_build_object(
        'success', (v_part.id IS NOT NULL),
        'participant_status', COALESCE(v_part.participant_status, v_norm_status)
    );
END;
$$;

-- 4. Xona savollarini xavfsiz olish RPC (5 va 9-bo'limlar:
--    Test yakunlanmaguncha is_correct hatto Room Admin va barcha ishtirokchilar uchun ham NULL qaytariladi!
--    Har bir ishtirokchining savollar va variantlar kombinatsiyasi serverda saqlanadi va F5 da o'zgarmaydi!)
CREATE OR REPLACE FUNCTION public.get_room_questions_safe(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(auth.uid(), public.resolve_user_id(p_user_id), p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_participant public.room_participants;
    v_include_all_correct BOOLEAN := FALSE;
    v_base_ids UUID[];
    v_final_ids UUID[];
    v_target_k INTEGER := 0;
    v_opt_seed TEXT;
    v_result JSONB;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Xona topilmadi!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;

    -- 1) Asosiy savollar ro'yxatini aniqlash
    IF v_room.active_question_ids IS NOT NULL AND array_length(v_room.active_question_ids, 1) > 0 THEN
        v_base_ids := v_room.active_question_ids;
    ELSE
        SELECT ARRAY(
            SELECT q.id
            FROM public.questions q
            WHERE q.quiz_id = v_room.quiz_id
            ORDER BY q.order_number ASC
        ) INTO v_base_ids;

        IF v_room.range_start_q IS NOT NULL AND v_room.range_end_q IS NOT NULL
           AND v_room.range_start_q >= 1 AND v_room.range_end_q >= v_room.range_start_q
           AND COALESCE(array_length(v_base_ids, 1), 0) >= v_room.range_start_q THEN
            v_base_ids := v_base_ids[v_room.range_start_q : LEAST(array_length(v_base_ids, 1), v_room.range_end_q)];
        END IF;

        IF COALESCE(v_room.shuffle_questions_mode, v_quiz.shuffle_questions, FALSE) = TRUE
           AND COALESCE(v_room.unique_combination, FALSE) = FALSE THEN
            v_base_ids := public.compute_seeded_question_order(v_base_ids, 'room_shared:' || p_room_id::TEXT);
        END IF;
    END IF;

    v_target_k := LEAST(
        COALESCE(array_length(v_base_ids, 1), 0),
        GREATEST(1, COALESCE(v_room.questions_per_participant, COALESCE(array_length(v_base_ids, 1), 1)))
    );

    -- 2) Takrorlanmas kombinatsiya yoqilgan bo'lsa: har bir ishtirokchiga individual savol va variantlar tartibi
    IF COALESCE(v_room.unique_combination, FALSE) = TRUE
       AND v_uid IS NOT NULL
       AND v_room.host_id <> v_uid
       AND COALESCE(array_length(v_base_ids, 1), 0) > 1 THEN
        v_final_ids := public.assign_unique_participant_combination(p_room_id, v_uid);
        IF COALESCE(array_length(v_final_ids, 1), 0) = 0 THEN
            v_final_ids := v_base_ids[1:v_target_k];
        END IF;
        SELECT * INTO v_participant FROM public.room_participants WHERE room_id = p_room_id AND user_id = v_uid;
        v_opt_seed := COALESCE(v_participant.option_shuffle_seed, p_room_id::TEXT || ':uid_opt:' || v_uid::TEXT);
    ELSE
        IF v_target_k > 0 AND COALESCE(array_length(v_base_ids, 1), 0) > v_target_k THEN
            v_final_ids := v_base_ids[1:v_target_k];
        ELSE
            v_final_ids := v_base_ids;
        END IF;
        IF v_uid IS NOT NULL AND v_room.host_id <> v_uid AND COALESCE(v_room.shuffle_options_mode, v_quiz.shuffle_options, TRUE) = TRUE THEN
            v_opt_seed := p_room_id::TEXT || ':part_opt:' || v_uid::TEXT;
        ELSE
            v_opt_seed := p_room_id::TEXT || ':shared_opt';
        END IF;
    END IF;

    -- 3) 5-BO'LIM QAT'IY TALABI:
    -- To'g'ri javoblar (is_correct) test yakunlanmaguncha (status = 'FINISHED' bo'lmaguncha)
    -- oddiy ishtirokchiga ham, xona administratoriga (test tuzuvchiga) ham OCHIQ KO'RSATILMAYDI!
    IF v_room.status = 'FINISHED' THEN
        v_include_all_correct := TRUE;
    ELSE
        v_include_all_correct := FALSE;
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', q.id,
            'order_number', ord.seq_num,
            'original_order_number', q.order_number,
            'question_text', q.question_text,
            'correct_count', (
                SELECT COUNT(*) FROM public.options o_cnt
                WHERE o_cnt.question_id = q.id AND o_cnt.is_correct = TRUE
            ),
            'options', (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'id', o.id,
                        'text', o.option_text,
                        'order_index', o.order_index,
                        'is_correct', CASE
                            WHEN v_include_all_correct THEN o.is_correct
                            ELSE NULL
                        END
                    ) ORDER BY
                        CASE
                            WHEN COALESCE(v_room.unique_combination, FALSE) = TRUE
                                 OR COALESCE(v_room.shuffle_options_mode, v_quiz.shuffle_options, FALSE) = TRUE
                            THEN md5(v_opt_seed || ':' || q.id::TEXT || ':' || o.id::TEXT)
                            ELSE LPAD(o.order_index::TEXT, 6, '0')
                        END ASC
                ), '[]'::jsonb)
                FROM public.options o
                WHERE o.question_id = q.id
            )
        ) ORDER BY ord.seq_num ASC
    ), '[]'::jsonb)
    INTO v_result
    FROM unnest(v_final_ids) WITH ORDINALITY AS ord(q_id, seq_num)
    JOIN public.questions q ON q.id = ord.q_id;

    RETURN v_result;
END;
$$;

-- 5. Xona holatini boshqarish RPC (4 va 6.5-bo'limlar:
--    Faqat haqiqiy xona administratori chaqira oladi; yangi savolga o'tilganda joriy savol reyting vaqtlari tozalanadi)
CREATE OR REPLACE FUNCTION public.update_room_state_rpc(
    p_room_id UUID,
    p_host_id UUID,
    p_status TEXT,
    p_question_index INTEGER DEFAULT NULL,
    p_paused_remaining INTEGER DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_room public.rooms;
    v_quiz public.quizzes;
    v_prev_status TEXT;
    v_prev_q_idx INTEGER;
    v_eff_timer INTEGER := 20;
    v_elapsed_sec INTEGER := 0;
    v_computed_rem INTEGER := 20;
    v_total_q INTEGER := 1;
    v_is_new_question BOOLEAN := FALSE;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
    IF v_room.id IS NULL THEN
        RAISE EXCEPTION 'Online test xonasi topilmadi!';
    END IF;

    -- 4-BO'LIM XAVFSIZLIK TALABI: Backend darajasida administrator huquqini qat'iy tekshirish
    IF NOT public.verify_room_admin_access(p_room_id, p_host_id) THEN
        RAISE EXCEPTION 'Ruxsat rad etildi: Faqat test xonasi administratori test jarayonini boshqara oladi!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;
    v_eff_timer := COALESCE(v_room.custom_time_per_question, v_quiz.time_per_question, 20);

    v_prev_status := v_room.status;
    v_prev_q_idx := v_room.current_question_index;

    IF p_status = 'IN_PROGRESS' AND (
        v_prev_status = 'LOBBY'
        OR (p_question_index IS NOT NULL AND p_question_index <> v_prev_q_idx)
    ) THEN
        v_is_new_question := TRUE;
    END IF;

    IF v_prev_status = 'IN_PROGRESS' AND v_room.current_question_started_at IS NOT NULL THEN
        v_elapsed_sec := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)))::INT);
        v_computed_rem := GREATEST(1, v_eff_timer - v_elapsed_sec);
    ELSE
        v_computed_rem := COALESCE(p_paused_remaining, v_room.paused_remaining_seconds, v_eff_timer);
    END IF;

    UPDATE public.rooms
    SET status = COALESCE(p_status, status),
        current_question_index = COALESCE(p_question_index, current_question_index),
        current_question_started_at = CASE
            WHEN v_is_new_question THEN NOW()
            WHEN p_status = 'IN_PROGRESS' AND v_prev_status = 'PAUSED' THEN
                NOW() - MAKE_INTERVAL(secs => GREATEST(0, v_eff_timer - COALESCE(v_room.paused_remaining_seconds, p_paused_remaining, v_eff_timer)))
            ELSE current_question_started_at
        END,
        paused_remaining_seconds = CASE
            WHEN p_status = 'PAUSED' THEN COALESCE(p_paused_remaining, v_computed_rem)
            WHEN p_status = 'IN_PROGRESS' THEN NULL
            ELSE paused_remaining_seconds
        END,
        finished_at = CASE
            WHEN p_status IN ('FINISHED', 'EXPIRED') THEN NOW()
            ELSE finished_at
        END
    WHERE id = p_room_id
    RETURNING * INTO v_room;

    -- 6.5-BO'LIM TALABI: Keyingi savolga o'tilganda yoki test boshlanganda joriy savol reyting vaqtlarini yangi savol uchun tozalash
    IF v_is_new_question THEN
        UPDATE public.room_participants
        SET current_q_answered_at = NULL,
            current_q_time_ms = NULL,
            current_q_rank = NULL
        WHERE room_id = p_room_id;
    END IF;

    -- Test yakunlanganda barcha ishtirokchilar uchun javobsiz savollar sonini (unanswered_count) va mukofotlarni hisoblaymiz
    IF v_room.status = 'FINISHED' THEN
        v_total_q := COALESCE(
            v_room.questions_per_participant,
            array_length(v_room.active_question_ids, 1),
            v_quiz.questions_count,
            (SELECT COUNT(*)::INT FROM public.questions WHERE quiz_id = v_room.quiz_id),
            1
        );

        UPDATE public.room_participants
        SET unanswered_count = GREATEST(0, v_total_q - COALESCE(correct_count, 0) - COALESCE(wrong_count, 0)),
            is_completed = TRUE,
            participant_status = CASE WHEN participant_status = 'left' THEN 'left' ELSE 'finished' END
        WHERE room_id = p_room_id;

        PERFORM public.distribute_room_test_coins(p_room_id);
    END IF;

    RETURN to_jsonb(v_room);
END;
$$;

-- 6. Online testda javob yuborish RPC (3, 6.2, 6.6, 9, 12-bo'limlar:
--    1. Ko'p javobli savolda FAQAT belgilangan variantlar to'plami to'g'ri javoblar to'plamiga AYNAN MOS kelgandagina to'g'ri hisoblanadi.
--    2. Bir savolga qayta javob yuborilsa, birinchi qabul qilingan server vaqti (first_answered_at) o'zgarmaydi!
--    3. Joriy savoldagi javob berish tartibi (1..4 Chaqmoq, 5..6 Raketa, 7+ Toshbaqa) server vaqti asosida hisoblanadi.)
CREATE OR REPLACE FUNCTION public.submit_quiz_answer(
    p_room_id UUID,
    p_question_id UUID,
    p_selected_option_ids UUID[],
    p_time_spent_ms INTEGER DEFAULT 0,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(auth.uid(), public.resolve_user_id(p_user_id), p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_correct_ids UUID[];
    v_selected_sorted UUID[];
    v_question_max_points INTEGER := 1;
    v_raw_correct_selected INTEGER := 0;
    v_earned_points INTEGER := 0;
    v_wrong_selected_count INTEGER := 0;
    v_is_correct BOOLEAN := FALSE;
    v_is_unanswered BOOLEAN := FALSE;
    v_status_str TEXT := 'wrong';
    v_participant public.room_participants;
    v_existing_entry JSONB := NULL;
    v_first_answered_at TIMESTAMPTZ := NOW();
    v_first_time_ms INTEGER := 0;
    v_new_log JSONB := '[]'::jsonb;
    v_filtered_log JSONB := '[]'::jsonb;
    v_log_entry JSONB;
    v_sum_score INTEGER := 0;
    v_sum_max INTEGER := 0;
    v_sum_correct INTEGER := 0;
    v_sum_wrong INTEGER := 0;
    v_sum_unanswered INTEGER := 0;
    v_sum_time_ms INTEGER := 0;
    v_sum_correct_time_ms INTEGER := 0;
    v_elapsed_sec INTEGER := 0;
    v_server_elapsed_ms INTEGER := 0;
    v_effective_time_ms INTEGER := 0;
    v_q_limit_sec INTEGER := 20;
    v_total_q INTEGER := 1;
    v_total_parts INTEGER := 0;
    v_answered_parts INTEGER := 0;
    v_all_answered BOOLEAN := FALSE;
    v_q_speed_rank INTEGER := 1;
    v_anim_tier TEXT := 'lightning';
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL OR v_room.status <> 'IN_PROGRESS' THEN
        RAISE EXCEPTION 'Test hozir faol holatda emas!';
    END IF;

    IF v_room.host_id = v_uid THEN
        RAISE EXCEPTION 'Xona tashkilotchisi ishtirokchi sifatida javob bera olmaydi!';
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;
    v_q_limit_sec := COALESCE(v_room.custom_time_per_question, v_quiz.time_per_question, 20);
    v_total_q := COALESCE(
        v_room.questions_per_participant,
        array_length(v_room.active_question_ids, 1),
        v_quiz.questions_count,
        1
    );

    -- Serverning haqiqiy vaqti (NOW() - current_question_started_at) asosida sarflangan vaqtni hisoblash
    IF v_room.current_question_started_at IS NOT NULL THEN
        v_server_elapsed_ms := GREATEST(100, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)) * 1000)::INT);
        v_elapsed_sec := FLOOR(v_server_elapsed_ms / 1000.0)::INT;
        IF v_elapsed_sec > (v_q_limit_sec + 4) THEN
            RETURN jsonb_build_object('accepted', FALSE, 'reason', 'TIME_EXPIRED');
        END IF;
        v_effective_time_ms := LEAST(v_q_limit_sec * 1000, v_server_elapsed_ms);
    ELSE
        v_effective_time_ms := GREATEST(100, LEAST(v_q_limit_sec * 1000, COALESCE(p_time_spent_ms, 1000)));
    END IF;

    SELECT * INTO v_participant
    FROM public.room_participants
    WHERE room_id = p_room_id AND user_id = v_uid
    FOR UPDATE;

    IF v_participant.id IS NULL THEN
        RAISE EXCEPTION 'Siz ushbu xona ishtirokchisi emassiz!';
    END IF;

    SELECT
        COUNT(*) FILTER (WHERE COALESCE(participant_status, 'active') <> 'left'),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index AND COALESCE(participant_status, 'active') <> 'left')
    INTO v_total_parts, v_answered_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    IF v_total_parts > 0 AND v_answered_parts >= v_total_parts AND v_participant.answered_question_index = v_room.current_question_index THEN
        RETURN jsonb_build_object('accepted', FALSE, 'reason', 'ALL_ANSWERED_LOCKED');
    END IF;

    SELECT ARRAY_AGG(id ORDER BY id) INTO v_correct_ids
    FROM public.options
    WHERE question_id = p_question_id AND is_correct = TRUE;

    v_question_max_points := GREATEST(1, COALESCE(array_length(v_correct_ids, 1), 1));

    IF p_selected_option_ids IS NULL OR COALESCE(array_length(p_selected_option_ids, 1), 0) = 0 THEN
        v_is_unanswered := TRUE;
        v_is_correct := FALSE;
        v_earned_points := 0;
        v_status_str := 'unanswered';
    ELSE
        SELECT ARRAY_AGG(DISTINCT x ORDER BY x) INTO v_selected_sorted
        FROM UNNEST(p_selected_option_ids) AS x;

        SELECT COUNT(*) INTO v_raw_correct_selected
        FROM public.options
        WHERE question_id = p_question_id
          AND id = ANY(v_selected_sorted)
          AND is_correct = TRUE;

        SELECT COUNT(*) INTO v_wrong_selected_count
        FROM public.options
        WHERE question_id = p_question_id
          AND id = ANY(v_selected_sorted)
          AND is_correct = FALSE;

        -- 3 VA 12.3-BO'LIM QAT'IY TALABI:
        -- Ko'p javobli va bir javobli savollarda FAQAT belgilangan variantlar to'plami
        -- to'g'ri javoblar to'plamiga AYNAN MOS kelgandagina (barcha to'g'ri variantlar tanlangan
        -- va birorta ham ortiqcha noto'g'ri variant tanlanmagan bo'lsa) javob to'g'ri hisoblanadi!
        -- Ortiqcha yoki yetishmayotgan variantlar noto'g'ri javob ('wrong') deb hisoblanadi.
        IF v_raw_correct_selected = v_question_max_points AND v_wrong_selected_count = 0 THEN
            v_earned_points := v_question_max_points;
            v_is_correct := TRUE;
            v_status_str := 'correct';
        ELSE
            v_earned_points := 0;
            v_is_correct := FALSE;
            v_status_str := 'wrong';
        END IF;
    END IF;

    -- 6.6-BO'LIM TALABI: Agar foydalanuvchi joriy savolga javobini qayta yuborsa,
    -- birinchi qabul qilingan javobning server vaqtini (first_answered_at va first_time_ms) O'ZGARTIRMAYMIZ!
    SELECT elem INTO v_existing_entry
    FROM jsonb_array_elements(COALESCE(v_participant.answers_log, '[]'::jsonb)) AS elem
    WHERE COALESCE((elem->>'question_index')::INT, -999) = v_room.current_question_index
       OR COALESCE(elem->>'question_id', '') = p_question_id::TEXT
    LIMIT 1;

    IF v_existing_entry IS NOT NULL AND (v_existing_entry->>'first_answered_at') IS NOT NULL THEN
        v_first_answered_at := (v_existing_entry->>'first_answered_at')::TIMESTAMPTZ;
        v_first_time_ms := COALESCE((v_existing_entry->>'time_spent_ms')::INT, v_effective_time_ms);
    ELSIF v_participant.answered_question_index = v_room.current_question_index AND v_participant.current_q_answered_at IS NOT NULL THEN
        v_first_answered_at := v_participant.current_q_answered_at;
        v_first_time_ms := COALESCE(v_participant.current_q_time_ms, v_effective_time_ms);
    ELSE
        v_first_answered_at := NOW();
        v_first_time_ms := v_effective_time_ms;
    END IF;

    v_log_entry := jsonb_build_object(
        'question_id', p_question_id,
        'question_index', v_room.current_question_index,
        'selected_ids', COALESCE(to_jsonb(p_selected_option_ids), '[]'::jsonb),
        'earned_points', v_earned_points,
        'max_points', v_question_max_points,
        'time_spent_ms', v_first_time_ms,
        'first_answered_at', v_first_answered_at,
        'correct_time_ms', CASE WHEN v_status_str = 'correct' THEN v_first_time_ms ELSE 0 END,
        'status', v_status_str
    );

    SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
    INTO v_filtered_log
    FROM jsonb_array_elements(COALESCE(v_participant.answers_log, '[]'::jsonb)) AS elem
    WHERE COALESCE((elem->>'question_index')::INT, -999) <> v_room.current_question_index
      AND COALESCE(elem->>'question_id', '') <> p_question_id::TEXT;

    v_new_log := v_filtered_log || jsonb_build_array(v_log_entry);

    SELECT
        COALESCE(SUM(COALESCE((e->>'earned_points')::INT, 0)), 0),
        COALESCE(SUM(COALESCE((e->>'max_points')::INT, 1)), 0),
        COUNT(*) FILTER (WHERE (e->>'status') = 'correct'),
        COUNT(*) FILTER (WHERE (e->>'status') = 'wrong'),
        COUNT(*) FILTER (WHERE (e->>'status') = 'unanswered'),
        COALESCE(SUM(COALESCE((e->>'time_spent_ms')::INT, 0)), 0),
        COALESCE(SUM(CASE WHEN (e->>'status') = 'correct' THEN COALESCE((e->>'time_spent_ms')::INT, 0) ELSE 0 END), 0)
    INTO v_sum_score, v_sum_max, v_sum_correct, v_sum_wrong, v_sum_unanswered, v_sum_time_ms, v_sum_correct_time_ms
    FROM jsonb_array_elements(v_new_log) AS e;

    v_sum_unanswered := GREATEST(v_sum_unanswered, GREATEST(0, (v_room.current_question_index + 1) - v_sum_correct - v_sum_wrong));

    UPDATE public.room_participants
    SET total_score = v_sum_score,
        max_possible_score = v_sum_max,
        correct_count = v_sum_correct,
        wrong_count = v_sum_wrong,
        unanswered_count = v_sum_unanswered,
        total_time_ms = v_sum_time_ms,
        correct_time_ms = v_sum_correct_time_ms,
        answered_question_index = v_room.current_question_index,
        current_q_answered_at = v_first_answered_at,
        current_q_time_ms = v_first_time_ms,
        participant_status = 'active',
        last_active_at = NOW(),
        answers_log = v_new_log
    WHERE id = v_participant.id
    RETURNING * INTO v_participant;

    -- Joriy savol bo'yicha javob berish tezligi o'rnini (1-o'rin, 2-o'rin...) server vaqti asosida aniqlash
    SELECT COALESCE(COUNT(*), 0) + 1
    INTO v_q_speed_rank
    FROM public.room_participants rp
    WHERE rp.room_id = p_room_id
      AND rp.id <> v_participant.id
      AND rp.answered_question_index = v_room.current_question_index
      AND rp.current_q_answered_at IS NOT NULL
      AND (
          rp.current_q_answered_at < v_first_answered_at
          OR (rp.current_q_answered_at = v_first_answered_at AND COALESCE(rp.participant_slot_index, 999) < COALESCE(v_participant.participant_slot_index, 999))
      );

    UPDATE public.room_participants
    SET current_q_rank = v_q_speed_rank
    WHERE id = v_participant.id;

    v_anim_tier := CASE
        WHEN v_q_speed_rank BETWEEN 1 AND 4 THEN 'lightning'
        WHEN v_q_speed_rank BETWEEN 5 AND 6 THEN 'rocket'
        ELSE 'turtle'
    END;

    SELECT
        COUNT(*) FILTER (WHERE COALESCE(participant_status, 'active') <> 'left'),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index AND COALESCE(participant_status, 'active') <> 'left')
    INTO v_total_parts, v_answered_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    v_all_answered := (v_total_parts > 0 AND v_answered_parts >= v_total_parts);

    RETURN jsonb_build_object(
        'accepted', TRUE,
        'all_participants_answered', v_all_answered,
        'answered_participants_count', v_answered_parts,
        'total_participants_count', v_total_parts,
        'question_speed_rank', v_q_speed_rank,
        'animation_tier', v_anim_tier,
        'first_answered_at', v_first_answered_at,
        'question_time_ms', v_first_time_ms,
        'score', v_participant.total_score,
        'correct_count', v_participant.correct_count,
        'wrong_count', v_participant.wrong_count,
        'unanswered_count', v_participant.unanswered_count,
        'correct_time_ms', v_participant.correct_time_ms,
        'server_now', NOW()
    );
END;
$$;

-- 7. Xona holatini, real-time monitoring va 2D animatsion reyting ma'lumotlarini qaytarish RPC (6 va 10-bo'limlar)
CREATE OR REPLACE FUNCTION public.get_room_state_rpc(
    p_room_id UUID,
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(auth.uid(), public.resolve_user_id(p_user_id), p_user_id);
    v_room public.rooms;
    v_quiz public.quizzes;
    v_participants JSONB := '[]'::jsonb;
    v_questions JSONB := '[]'::jsonb;
    v_elapsed_ms INTEGER := 0;
    v_rem_ms INTEGER := 20000;
    v_rem_sec INTEGER := 20;
    v_eff_timer INTEGER := 20;
    v_total_parts INTEGER := 0;
    v_active_parts INTEGER := 0;
    v_answered_parts INTEGER := 0;
    v_unanswered_parts INTEGER := 0;
    v_left_parts INTEGER := 0;
    v_all_answered BOOLEAN := FALSE;
    v_question_revealed BOOLEAN := FALSE;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.id IS NULL THEN
        RETURN NULL;
    END IF;

    -- Agar so'rov yuborgan foydalanuvchi ishtirokchi bo'lsa, uning oxirgi faolligini yangilab qo'yamiz
    IF v_uid IS NOT NULL AND v_uid <> v_room.host_id THEN
        UPDATE public.room_participants
        SET last_active_at = NOW(),
            participant_status = CASE WHEN participant_status = 'disconnected' THEN 'active' ELSE participant_status END
        WHERE room_id = p_room_id AND user_id = v_uid;
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_room.quiz_id;
    v_eff_timer := COALESCE(v_room.custom_time_per_question, v_quiz.time_per_question, 20);

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE COALESCE(participant_status, 'active') <> 'left'),
        COUNT(*) FILTER (WHERE answered_question_index = v_room.current_question_index AND COALESCE(participant_status, 'active') <> 'left'),
        COUNT(*) FILTER (WHERE COALESCE(participant_status, 'active') = 'left')
    INTO v_total_parts, v_active_parts, v_answered_parts, v_left_parts
    FROM public.room_participants
    WHERE room_id = p_room_id;

    v_unanswered_parts := GREATEST(0, v_active_parts - v_answered_parts);
    v_all_answered := (v_active_parts > 0 AND v_answered_parts >= v_active_parts);

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', ranked.id,
            'room_id', ranked.room_id,
            'user_id', ranked.user_id,
            'nickname_at_runtime', ranked.nickname_at_runtime,
            'first_name_at_runtime', ranked.first_name_at_runtime,
            'avatar_url_at_runtime', ranked.avatar_url_at_runtime,
            'role_at_runtime', ranked.role_at_runtime,
            'special_frame_at_runtime', ranked.special_frame_at_runtime,
            'total_score', CASE WHEN v_room.status = 'FINISHED' THEN ranked.total_score ELSE ranked.total_score END,
            'max_possible_score', ranked.max_possible_score,
            'correct_count', ranked.correct_count,
            'wrong_count', ranked.wrong_count,
            'unanswered_count', ranked.unanswered_count,
            'total_time_ms', ranked.total_time_ms,
            'correct_time_ms', ranked.correct_time_ms,
            'correct_time_sec', ROUND((ranked.correct_time_ms / 1000.0)::NUMERIC, 1),
            'answered_question_index', ranked.answered_question_index,
            'current_q_answered_at', ranked.current_q_answered_at,
            'current_q_time_ms', ranked.current_q_time_ms,
            'current_q_time_sec', CASE WHEN ranked.current_q_time_ms IS NOT NULL THEN ROUND((ranked.current_q_time_ms / 1000.0)::NUMERIC, 2) ELSE NULL END,
            'current_q_speed_rank', ranked.q_speed_rank,
            'current_q_animation_tier', CASE
                WHEN COALESCE(ranked.participant_status, 'active') = 'left' THEN 'left'
                WHEN ranked.answered_question_index = v_room.current_question_index AND ranked.q_speed_rank BETWEEN 1 AND 4 THEN 'lightning'
                WHEN ranked.answered_question_index = v_room.current_question_index AND ranked.q_speed_rank BETWEEN 5 AND 6 THEN 'rocket'
                WHEN ranked.answered_question_index = v_room.current_question_index AND ranked.q_speed_rank >= 7 THEN 'turtle'
                ELSE 'baby'
            END,
            'participant_status', CASE
                WHEN COALESCE(ranked.participant_status, 'active') = 'left' THEN 'left'
                WHEN v_room.status = 'FINISHED' OR ranked.is_completed = TRUE THEN 'finished'
                WHEN v_room.status = 'IN_PROGRESS' AND ranked.last_active_at IS NOT NULL AND EXTRACT(EPOCH FROM (NOW() - ranked.last_active_at)) > 45 THEN 'disconnected'
                ELSE COALESCE(ranked.participant_status, 'active')
            END,
            'last_active_at', ranked.last_active_at,
            'left_at', ranked.left_at,
            'assigned_question_ids', ranked.assigned_question_ids,
            'participant_slot_index', ranked.participant_slot_index,
            'option_shuffle_seed', ranked.option_shuffle_seed,
            'final_rank', COALESCE(ranked.final_rank, ranked.computed_rank),
            'computed_rank', ranked.computed_rank,
            'is_completed', ranked.is_completed,
            'coins_rewarded', ranked.coins_rewarded,
            'test_coins_awarded', ranked.test_coins_awarded,
            'joined_at', ranked.joined_at,
            'answers_log', CASE
                WHEN v_room.status = 'FINISHED'
                     OR (v_uid IS NOT NULL AND (ranked.user_id = v_uid OR v_room.host_id = v_uid))
                THEN COALESCE(ranked.answers_log, '[]'::jsonb)
                ELSE '[]'::jsonb
            END
        )
        ORDER BY
            ranked.correct_count DESC,
            ranked.correct_time_ms ASC,
            ranked.joined_at ASC
    ), '[]'::jsonb)
    INTO v_participants
    FROM (
        SELECT
            rp.*,
            DENSE_RANK() OVER (
                ORDER BY
                    COALESCE(rp.correct_count, 0) DESC,
                    COALESCE(rp.correct_time_ms, 0) ASC
            )::INT AS computed_rank,
            CASE
                WHEN rp.answered_question_index = v_room.current_question_index THEN
                    ROW_NUMBER() OVER (
                        PARTITION BY (rp.answered_question_index = v_room.current_question_index)
                        ORDER BY
                            COALESCE(rp.current_q_answered_at, NOW() + INTERVAL '1 hour') ASC,
                            COALESCE(rp.current_q_time_ms, 999999) ASC,
                            COALESCE(rp.participant_slot_index, 999) ASC,
                            rp.joined_at ASC
                    )::INT
                ELSE NULL
            END AS q_speed_rank
        FROM public.room_participants rp
        WHERE rp.room_id = p_room_id
    ) ranked;

    IF v_room.status = 'IN_PROGRESS' AND v_room.current_question_started_at IS NOT NULL THEN
        v_elapsed_ms := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - v_room.current_question_started_at)) * 1000)::INT);
        v_rem_ms := GREATEST(0, (v_eff_timer * 1000) - v_elapsed_ms);
        v_rem_sec := CEIL(v_rem_ms / 1000.0)::INT;
    ELSIF v_room.status = 'PAUSED' AND v_room.paused_remaining_seconds IS NOT NULL THEN
        v_rem_sec := GREATEST(1, v_room.paused_remaining_seconds);
        v_rem_ms := v_rem_sec * 1000;
    ELSE
        v_rem_sec := v_eff_timer;
        v_rem_ms := v_eff_timer * 1000;
    END IF;

    IF v_all_answered THEN
        v_rem_sec := 0;
        v_rem_ms := 0;
    END IF;

    v_question_revealed := (v_rem_ms <= 0 OR v_all_answered OR v_room.status = 'FINISHED');
    v_questions := public.get_room_questions_safe(p_room_id, v_uid);

    RETURN jsonb_build_object(
        'room', to_jsonb(v_room),
        'quiz', to_jsonb(v_quiz),
        'participants', v_participants,
        'questions', v_questions,
        'computed_remaining_seconds', v_rem_sec,
        'computed_remaining_ms', v_rem_ms,
        'question_started_at', v_room.current_question_started_at,
        'all_participants_answered', v_all_answered,
        'answered_participants_count', v_answered_parts,
        'unanswered_participants_count', v_unanswered_parts,
        'left_participants_count', v_left_parts,
        'total_participants_count', v_total_parts,
        'active_participants_count', v_active_parts,
        'question_revealed', v_question_revealed,
        'server_now', NOW()
    );
END;
$$;

-- 8. Do'stlarni qidirish RPC (8.2-bo'lim:
--    Foydalanuvchi profili, oxirgi faollik vaqti (last_seen_at), online holati (is_online_now)
--    va oxirgi faollik vaqtiga qarab saralash: Hozir faol -> daqiqa oldin -> soat oldin -> kun oldin)
CREATE OR REPLACE FUNCTION public.search_users_by_nickname(
    p_query TEXT DEFAULT '',
    p_user_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := COALESCE(auth.uid(), public.resolve_user_id(p_user_id), p_user_id);
    v_q TEXT := '%' || LOWER(TRIM(COALESCE(p_query, ''))) || '%';
    v_results JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autentifikatsiya talab qilinadi!';
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(r)), '[]'::jsonb)
    INTO v_results
    FROM (
        SELECT
            p.id,
            p.nickname,
            COALESCE(p.first_name, p.nickname) AS first_name,
            COALESCE(p.last_name, '') AS last_name,
            TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')) AS full_name,
            p.avatar_url,
            p.role,
            CASE WHEN p.role = 'admin' THEN 'none' ELSE COALESCE(p.special_frame, 'none') END AS special_frame,
            COALESCE(p.user_status, 'Talaba') AS user_status,
            COALESCE(p.institution, '') AS institution,
            p.participated_tests_count,
            p.created_quizzes_count,
            p.total_score_earned,
            COALESCE(p.test_coins, 0) AS test_coins,
            COALESCE(p.last_seen_at, p.last_login_at, p.updated_at, p.created_at) AS last_seen_at,
            (EXTRACT(EPOCH FROM (NOW() - COALESCE(p.last_seen_at, p.last_login_at, p.updated_at, p.created_at))) <= 150) AS is_online_now,
            GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - COALESCE(p.last_seen_at, p.last_login_at, p.updated_at, p.created_at))))::INT) AS seconds_since_seen,
            NOW() AS server_now,
            COALESCE((
                SELECT CASE
                    WHEN f.status = 'accepted' THEN 'friends'
                    WHEN f.status = 'pending' AND f.requester_id = v_uid THEN 'pending_sent'
                    WHEN f.status = 'pending' AND f.addressee_id = v_uid THEN 'pending_received'
                    ELSE 'none'
                END
                FROM public.friendships f
                WHERE (f.requester_id = v_uid AND f.addressee_id = p.id)
                   OR (f.requester_id = p.id AND f.addressee_id = v_uid)
                LIMIT 1
            ), 'none') AS friendship_status
        FROM public.profiles p
        WHERE p.id <> v_uid
          AND (
              TRIM(COALESCE(p_query, '')) = ''
              OR LOWER(p.nickname) LIKE v_q
              OR LOWER(COALESCE(p.first_name, '')) LIKE v_q
              OR LOWER(COALESCE(p.last_name, '')) LIKE v_q
              OR LOWER(COALESCE(p.login_username, '')) LIKE v_q
          )
        ORDER BY
            (EXTRACT(EPOCH FROM (NOW() - COALESCE(p.last_seen_at, p.last_login_at, p.updated_at, p.created_at))) <= 150) DESC,
            COALESCE(p.last_seen_at, p.last_login_at, p.updated_at, p.created_at) DESC NULLS LAST
        LIMIT 30
    ) r;

    RETURN v_results;
END;
$$;

GRANT EXECUTE ON FUNCTION public.verify_room_admin_access(UUID, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_participant_room_status_rpc(UUID, UUID, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_room_questions_safe(UUID, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_room_state_rpc(UUID, UUID, TEXT, INTEGER, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_quiz_answer(UUID, UUID, UUID[], INTEGER, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_room_state_rpc(UUID, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_users_by_nickname(TEXT, UUID) TO anon, authenticated;
