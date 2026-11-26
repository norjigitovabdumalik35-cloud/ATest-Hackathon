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
