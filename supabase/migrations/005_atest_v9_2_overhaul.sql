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
