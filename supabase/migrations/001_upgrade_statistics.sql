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
