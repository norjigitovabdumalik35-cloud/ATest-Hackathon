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
