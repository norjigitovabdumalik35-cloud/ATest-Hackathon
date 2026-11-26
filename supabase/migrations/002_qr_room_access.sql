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
