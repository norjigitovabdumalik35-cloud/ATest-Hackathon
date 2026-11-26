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
