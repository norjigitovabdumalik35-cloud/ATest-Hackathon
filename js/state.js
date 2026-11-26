/**
 * ==========================================================================
 * ATEST PLATFORMASI — MA'LUMOTLAR BAZASI VA HOLAT BOSHQARUVI (js/state.js)
 * Versiya: 5.0 — Ikki bosqichli ro'yxatdan o'tish, Do'stlar tizimi,
 * Online testga do'stlarni taklif qilish, 3D Suzuvchi va Menyuli Bildirishnomalar,
 * Sayt yaratuvchisining maxsus "ALIMARDON" belgisi va Sovg'a hoshiyalari,
 * Bloklash/Shikoyatlar, Reklama va Supabase Free Plan xotira optimizatsiyasi.
 * ==========================================================================
 */

const LEGACY_DEMO_QUIZ_IDS = new Set(["quiz_bio_101", "quiz_js_102"]);
const LEGACY_DEMO_AUTHORS = new Set(["system_author_1", "user_demo_1", "user_demo_2"]);

const AtestState = {
    currentUser: null,
    quizzes: [],
    soloHistory: [],
    multiHistory: [],
    authoredHistory: [],
    registeredUsers: [],
    userAppeals: [],
    advertisements: [],
    localAdsArchive: [],
    activeHomeAd: null,
    rewardedRoomCoinsMap: {},
    activeRoom: null,

    // Do'stlar va Bildirishnomalar holati (v5.0)
    friendsList: [],
    incomingFriendRequests: [],
    outgoingFriendRequests: [],
    localFriendships: [],
    notifications: [],
    unreadNotificationsCount: 0,
    shownPopupNotifIds: new Set(),

    // Ulanish va Realtime kanallari
    channel: null,
    supabaseClient: null,
    realtimeChannel: null,
    notifRealtimeChannel: null,
    adminRealtimeChannel: null,
    globalAdsRealtimeChannel: null,
    isOnlineNetwork: true,
    isSqlSchemaReadyOnServer: true,
    _authListenerBound: false,
    _isSigningOut: false,
    _lastSyncTimestamp: 0,
    _notifSyncTimeout: null,
    _adminSyncTimeout: null,
    _adsSyncTimeout: null,
    _heartbeatInterval: null,
    _lastHeartbeatSentAt: 0,
    serverClockOffsetMs: 0,

    generateUUID() {
        if (typeof crypto !== "undefined" && crypto.randomUUID) {
            return crypto.randomUUID();
        }
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === "x" ? r : (r & 0x3) | 0x8;
            return v.toString(16);
        });
    },

    nowFormatted() {
        return new Date().toISOString().slice(0, 16).replace("T", " ");
    },


    /**
     * 9-BO'LIM TALABI: Adolatli baholash algoritmi (Ko'p javobli va bitta javobli savollar uchun)
     * - Har bir savolda nechta to'g'ri javob mavjud bo'lsa, maksimal ball shu son bilan belgilanadi.
     * - Foydalanuvchi tanlagan har bir to'g'ri javob uchun +1 ball beriladi.
     * - Umumiy natija = (To'g'ri topilgan javoblar / Barcha mavjud to'g'ri javoblar) * 100%.
     */
    _onlineHiddenAnswerVault: {},

    /**
     * 5-BO'LIM TALABI: Online test davomida (status !== 'FINISHED') to'g'ri javoblar
     * oddiy foydalanuvchi va test tuzuvchi (Room Admin) uchun ham yashiriladi.
     */
    maskOnlineQuestionsCorrectFlags(questions = [], roomStatus = "IN_PROGRESS") {
        if (!Array.isArray(questions)) return [];
        const isFinished = String(roomStatus || "").toUpperCase() === "FINISHED";
        return questions.map(q => {
            if (!q) return q;
            const opts = Array.isArray(q.options) ? q.options : [];
            const explicitCorrectIds = opts.filter(o => o && o.is_correct === true).map(o => String(o.id));
            if (explicitCorrectIds.length > 0 && q.id) {
                this._onlineHiddenAnswerVault[String(q.id)] = explicitCorrectIds;
            }
            const vaultIds = this._onlineHiddenAnswerVault[String(q.id)] || [];
            const computedCorrectCount = typeof q.correct_count === "number" && q.correct_count > 0
                ? q.correct_count
                : Math.max(1, explicitCorrectIds.length || vaultIds.length || 1);
            return {
                ...q,
                correct_count: computedCorrectCount,
                options: opts.map(o => ({
                    ...o,
                    is_correct: isFinished
                        ? (o.is_correct === true || vaultIds.includes(String(o.id)))
                        : null
                }))
            };
        });
    },

    restoreOnlineQuestionsCorrectFlags(questions = [], quizId = null) {
        if (!Array.isArray(questions)) return [];
        const origQuiz = quizId ? this.quizzes.find(qz => String(qz.id) === String(quizId)) : null;
        const origMap = new Map();
        if (origQuiz && Array.isArray(origQuiz.questions)) {
            origQuiz.questions.forEach(oq => {
                if (oq && oq.id && Array.isArray(oq.options)) {
                    origMap.set(String(oq.id), new Set(oq.options.filter(oo => oo.is_correct).map(oo => String(oo.id))));
                }
            });
        }
        return questions.map(q => {
            if (!q) return q;
            const qid = String(q.id || "");
            const vaultSet = new Set(this._onlineHiddenAnswerVault[qid] || []);
            const origSet = origMap.get(qid) || new Set();
            return {
                ...q,
                options: (Array.isArray(q.options) ? q.options : []).map(o => {
                    const oid = String(o.id || "");
                    const isCorr = o.is_correct === true || vaultSet.has(oid) || origSet.has(oid);
                    return { ...o, is_correct: isCorr };
                })
            };
        });
    },

    evaluateQuestionPartialScore(question, selectedOptionIds = []) {
        if (!question) {
            return { earnedPoints: 0, maxPoints: 1, wrongSelectedCount: 0, status: "unanswered", isCorrect: false, isPartial: false };
        }
        const opts = Array.isArray(question.options) ? question.options : [];
        const vaultCorrectIds = (question.id && this._onlineHiddenAnswerVault && this._onlineHiddenAnswerVault[String(question.id)]) || [];
        const vaultSet = new Set(vaultCorrectIds.map(String));
        const correctOpts = opts.filter(o => Boolean(o.is_correct) || vaultSet.has(String(o.id)));
        const maxPoints = Math.max(1, typeof question.correct_count === "number" && question.correct_count > 0 ? question.correct_count : correctOpts.length);

        const chosenSet = new Set((Array.isArray(selectedOptionIds) ? selectedOptionIds : []).map(String));
        if (chosenSet.size === 0) {
            return {
                earnedPoints: 0,
                maxPoints,
                wrongSelectedCount: 0,
                status: "unanswered",
                isCorrect: false,
                isPartial: false
            };
        }

        let rawCorrectSelected = 0;
        let wrongSelectedCount = 0;

        if (correctOpts.length > 0) {
            opts.forEach(o => {
                const oid = String(o.id);
                if (chosenSet.has(oid)) {
                    if (Boolean(o.is_correct) || vaultSet.has(oid)) rawCorrectSelected++;
                    else wrongSelectedCount++;
                }
            });
        }

        // 3 VA 12.3-BO'LIM QAT'IY TALABI:
        // Ko'p javobli va bir javobli savollarda FAQAT belgilangan variantlar to'plami
        // to'g'ri javoblar to'plamiga AYNAN MOS kelgandagina javob to'g'ri hisoblanadi!
        // Ortiqcha yoki yetishmayotgan variantlar noto'g'ri ('wrong') deb hisoblanadi.
        let earnedPoints = 0;
        let isFullCorrect = false;
        let isPartial = false;
        let status = "wrong";

        if (rawCorrectSelected === maxPoints && wrongSelectedCount === 0 && chosenSet.size === maxPoints) {
            earnedPoints = maxPoints;
            isFullCorrect = true;
            status = "correct";
        } else {
            earnedPoints = 0;
            isFullCorrect = false;
            isPartial = false;
            status = "wrong";
        }

        return {
            earnedPoints,
            maxPoints,
            wrongSelectedCount,
            status,
            isCorrect: isFullCorrect,
            isPartial
        };
    },

    /**
     * 6.3-BO'LIM TALABI: Matematik kombinatorik sig'imni hisoblash: C(n, k) va P(n, k)
     * 35 nafar ishtirokchiga takrorlanmaydigan savollar kombinatsiyasi va tartibini kafolatlashni tekshiradi.
     */
    computeCombinatorialCapacity(totalN, selectK = null, requiredParticipants = 35) {
        const n = Math.max(0, parseInt(totalN, 10) || 0);
        const k = Math.max(0, Math.min(n, selectK !== null && selectK !== undefined ? (parseInt(selectK, 10) || n) : n));
        const req = Math.max(1, parseInt(requiredParticipants, 10) || 35);
        const CAP = 1e15;

        if (n <= 0 || k <= 0) {
            return {
                n,
                k,
                combinationsCnk: 0,
                permutationsPnk: 0,
                requiredParticipants: req,
                isGuaranteedForRoom: false,
                isSubsetUniquePossible: false,
                maxUniqueParticipants: 0
            };
        }

        // C(n, k) = n! / (k! * (n - k)!)
        let cnk = 1;
        const r = Math.min(k, n - k);
        for (let i = 1; i <= r; i++) {
            cnk = Math.floor((cnk * (n - r + i)) / i);
            if (cnk > CAP) {
                cnk = CAP;
                break;
            }
        }

        // P(n, k) = n! / (n - k)!
        let pnk = 1;
        for (let i = 0; i < k; i++) {
            pnk = pnk * (n - i);
            if (pnk > CAP) {
                pnk = CAP;
                break;
            }
        }

        return {
            n,
            k,
            combinationsCnk: cnk,
            permutationsPnk: pnk,
            requiredParticipants: req,
            isGuaranteedForRoom: pnk >= req,
            isSubsetUniquePossible: cnk >= req,
            maxUniqueParticipants: Math.min(CAP, pnk)
        };
    },

    _hashDeterministic53(str) {
        let h1 = 0xdeadbeef ^ str.length;
        let h2 = 0x41c6ce57 ^ str.length;
        for (let i = 0; i < str.length; i++) {
            const ch = str.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761);
            h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return 4294967296 * (2097151 & h2) + (h1 >>> 0);
    },

    /**
     * 6-BO'LIM TALABI: Har bir ishtirokchi uchun haqiqiy kombinatorik C(n, k) + P(n, k)
     * takrorlanmaydigan savollar kombinatsiyasi va javob variantlari tartibi.
     * - Serverdan assigned_question_ids kelgan bo'lsa, aynan o'sha tartibni saqlaydi.
     * - Aks holda ishtirokchining xonadagi sloti (0..34) va user_id asosida boshqa
     *   ishtirokchilar bilan to'qnashmaydigan (collision-free) kombinatsiya hosil qiladi.
     */
    getOrderedQuestionsForParticipant(room, userId = null) {
        if (!room || !Array.isArray(room.questions) || room.questions.length === 0) return [];
        const baseQs = JSON.parse(JSON.stringify(room.questions));
        const isUnique = Boolean(room.unique_combination || room.unique_question_order);
        const uid = String(userId || (this.currentUser && this.currentUser.id) || "");

        if (!isUnique || !uid || (room.host_id && uid === String(room.host_id))) {
            return baseQs;
        }

        // Agar ushbu massiv allaqachon aynan shu foydalanuvchi uchun kombinatorik tartiblangan bo'lsa
        if (room._orderedForUser === uid && Array.isArray(room._cachedOrderedQuestions) && room._cachedOrderedQuestions.length > 0) {
            return room._cachedOrderedQuestions;
        }

        const poolLen = baseQs.length;
        const targetK = Math.min(poolLen, Math.max(1, parseInt(room.questions_per_participant, 10) || poolLen));
        const roomKey = String(room.id || room.pin_code || "room");

        // Ishtirokchining xonadagi tartib raqami (slotIndex: 0..34)
        const parts = Array.isArray(room.participants) ? room.participants : [];
        let mySlot = parts.findIndex(p => String(p.user_id) === uid);
        if (mySlot < 0) {
            mySlot = this._hashDeterministic53(roomKey + "::slot::" + uid) % 35;
        }

        // Agar serverdan assigned_question_ids berilgan bo'lsa, uni birinchi ustuvorlikda qo'llaymiz va variantlarni deterministik aralashtiramiz
        const meObj = parts.find(p => String(p.user_id) === uid);
        if (meObj && Array.isArray(meObj.assigned_question_ids) && meObj.assigned_question_ids.length > 0) {
            const byId = new Map(baseQs.map(q => [String(q.id), q]));
            let fromServerIds = meObj.assigned_question_ids.map(id => byId.get(String(id))).filter(Boolean);
            if (fromServerIds.length === targetK) {
                if (room.shuffle_options_mode !== false) {
                    const optSeed = meObj.option_shuffle_seed || `${roomKey}:opt:${uid}`;
                    fromServerIds = fromServerIds.map(q => {
                        const opts = Array.isArray(q.options) ? [...q.options] : [];
                        opts.sort((a, b) => {
                            return this._hashDeterministic53(`${optSeed}:${q.id}:${a.id}`) -
                                   this._hashDeterministic53(`${optSeed}:${q.id}:${b.id}`);
                        });
                        return { ...q, options: opts };
                    });
                }
                return fromServerIds;
            }
        }

        // Coprime stride va Latin-square siljitish orqali barcha slotlar uchun to'qnashuvsiz kombinatsiya qurish
        const roomPool = [...baseQs].sort((a, b) => {
            return this._hashDeterministic53(roomKey + ":pool:" + String(a.id)) -
                   this._hashDeterministic53(roomKey + ":pool:" + String(b.id));
        });

        const stride = poolLen <= 2 ? 1 : (poolLen % 7 !== 0 ? 7 : (poolLen % 5 !== 0 ? 5 : (poolLen % 3 !== 0 ? 3 : 1)));

        const buildForSlotAndAttempt = (slotIdx, attempt) => {
            let subset = [];
            if (targetK < poolLen) {
                const usedIds = new Set();
                for (let i = 0; i < targetK; i++) {
                    const pos = (slotIdx * targetK + attempt * 3 + i * stride) % poolLen;
                    const qItem = roomPool[pos];
                    if (qItem && !usedIds.has(qItem.id)) {
                        usedIds.add(qItem.id);
                        subset.push(qItem);
                    }
                }
                if (subset.length < targetK) {
                    for (const qItem of roomPool) {
                        if (!usedIds.has(qItem.id)) {
                            usedIds.add(qItem.id);
                            subset.push(qItem);
                            if (subset.length === targetK) break;
                        }
                    }
                }
            } else {
                subset = [...roomPool];
            }

            const seedStr = `${roomKey}:slot_${slotIdx}:uid_${uid}:att_${attempt}`;
            let ordered = subset
                .map((q, idx) => ({
                    q,
                    w: this._hashDeterministic53(`${seedStr}:${q.id || idx}:${idx}`)
                }))
                .sort((a, b) => a.w - b.w)
                .map(x => x.q);

            if (attempt === 0 && ordered.length > 1) {
                const rot = slotIdx % ordered.length;
                if (rot > 0) {
                    ordered = [...ordered.slice(rot), ...ordered.slice(0, rot)];
                }
            }
            return ordered;
        };

        // Oldingi slotlardagi ishtirokchilar kombinatsiyalari bilan to'qnashmasligini tekshirish
        const usedSignatures = new Set();
        const usedFirstQIds = new Set();
        for (let s = 0; s < parts.length; s++) {
            const p = parts[s];
            if (!p || String(p.user_id) === uid) continue;
            const otherUid = String(p.user_id || s);
            const otherOrdered = buildForSlotAndAttempt(s, 0);
            usedSignatures.add(otherOrdered.map(q => q.id).join(","));
            if (otherOrdered[0]) usedFirstQIds.add(otherOrdered[0].id);
        }

        let finalOrdered = buildForSlotAndAttempt(mySlot, 0);
        for (let att = 0; att < 48; att++) {
            const cand = buildForSlotAndAttempt(mySlot, att);
            const sig = cand.map(q => q.id).join(",");
            const q1 = cand[0] ? cand[0].id : null;
            if (!usedSignatures.has(sig)) {
                if (!usedFirstQIds.has(q1) || mySlot >= targetK || att >= 12) {
                    finalOrdered = cand;
                    break;
                }
            }
        }

        // Javob variantlarini ham har bir ishtirokchi uchun individual deterministik aralashtirish (to'g'ri javob bog'liqligini saqlagan holda)
        const shouldShuffleOpts = room.shuffle_options_mode !== false;
        if (shouldShuffleOpts) {
            finalOrdered = finalOrdered.map(q => {
                const opts = Array.isArray(q.options) ? [...q.options] : [];
                opts.sort((a, b) => {
                    return this._hashDeterministic53(`${roomKey}:opt:${uid}:${q.id}:${a.id}`) -
                           this._hashDeterministic53(`${roomKey}:opt:${uid}:${q.id}:${b.id}`);
                });
                return { ...q, options: opts };
            });
        }

        return finalOrdered;
    },

    computeTotalMaxScoreForQuestions(questions = []) {
        if (!Array.isArray(questions) || questions.length === 0) return 1;
        let sum = 0;
        questions.forEach(q => {
            if (!q) return;
            const cCnt = typeof q.correct_count === "number" && q.correct_count > 0
                ? q.correct_count
                : (Array.isArray(q.options) ? q.options.filter(o => o.is_correct).length : 1);
            sum += Math.max(1, cCnt);
        });
        return Math.max(1, sum);
    },

    computeFairAccuracyPercent(earnedScore, maxPossibleScore) {
        const safeMax = Math.max(1, Number(maxPossibleScore) || 1);
        const safeEarned = Math.max(0, Number(earnedScore) || 0);
        const rawPct = (safeEarned / safeMax) * 100;
        return Math.min(100, Math.round(rawPct * 10) / 10);
    },

    formatPercentDisplay(pctVal) {
        const num = Number(pctVal) || 0;
        if (Number.isInteger(num)) return `${num}%`;
        return `${num.toFixed(1).replace(".", ",")}%`;
    },

    /**
     * 10-BO'LIM TALABI: Admin panelida foydalanuvchining oxirgi faolligini hisoblash
     * (🟢 Online, ⚪ 12 daqiqa oldin online, ⚪ 1 soat oldin online, ⚪ 1 kun oldin online, ⚪ 1 hafta oldin online)
     */
    getRelativeLastSeenStatus(userObj, serverNowIso = null) {
        if (!userObj) {
            return { isOnline: false, label: "Noma'lum", badgeHtml: `<span class="user-presence-pill is-offline"><span class="presence-dot-gray"></span><span>Noma'lum</span></span>` };
        }
        // Agar joriy foydalanuvchining o'zi bo'lsa va saytda bo'lsa -> doim Online
        if (this.currentUser && userObj.id === this.currentUser.id && this.isOnlineNetwork) {
            return {
                isOnline: true,
                label: "Online",
                badgeHtml: `<span class="user-presence-pill is-online"><span class="presence-dot-green"></span><span>🟢 Online</span></span>`
            };
        }

        const thresholdSec = (typeof ATEST_CONFIG !== "undefined" && ATEST_CONFIG.ONLINE_THRESHOLD_SECONDS) || 150;
        let diffSec = null;

        if (typeof userObj.seconds_since_seen === "number" && userObj.seconds_since_seen >= 0) {
            diffSec = userObj.seconds_since_seen;
        } else {
            const refIso = userObj.last_seen_at || userObj.last_login_at || userObj.updated_at || userObj.created_at;
            const refMs = refIso ? new Date(refIso).getTime() : 0;
            const nowMs = serverNowIso ? new Date(serverNowIso).getTime() : (Date.now() + (this.serverClockOffsetMs || 0));
            if (refMs > 0 && nowMs > 0) {
                diffSec = Math.max(0, Math.floor((nowMs - refMs) / 1000));
            }
        }

        if (userObj.is_online_now === true || (diffSec !== null && diffSec <= thresholdSec)) {
            return {
                isOnline: true,
                label: "Online",
                badgeHtml: `<span class="user-presence-pill is-online"><span class="presence-dot-green"></span><span>🟢 Online</span></span>`
            };
        }

        if (diffSec === null) {
            return {
                isOnline: false,
                label: "Yaqinda online",
                badgeHtml: `<span class="user-presence-pill is-offline"><span class="presence-dot-gray"></span><span>⚪ Yaqinda online</span></span>`
            };
        }

        const mins = Math.max(1, Math.floor(diffSec / 60));
        const hours = Math.floor(mins / 60);
        const days = Math.floor(hours / 24);
        const weeks = Math.floor(days / 7);

        let text = "";
        if (mins < 60) {
            text = `${mins} daqiqa oldin online`;
        } else if (hours < 24) {
            text = `${hours} soat oldin online`;
        } else if (days < 7) {
            text = `${days} kun oldin online`;
        } else if (weeks < 5) {
            text = `${weeks} hafta oldin online`;
        } else {
            const months = Math.max(1, Math.floor(days / 30));
            text = `${months} oy oldin online`;
        }

        return {
            isOnline: false,
            label: text,
            badgeHtml: `<span class="user-presence-pill is-offline"><span class="presence-dot-gray"></span><span>⚪ ${text}</span></span>`
        };
    },

    formatDateTimeParts(isoOrStr) {
        if (!isoOrStr) {
            const now = new Date();
            return {
                date: now.toLocaleDateString("uz-UZ"),
                time: now.toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit" }),
                full: this.nowFormatted()
            };
        }
        const d = new Date(isoOrStr);
        if (isNaN(d.getTime())) {
            const parts = String(isoOrStr).split(" ");
            return {
                date: parts[0] || String(isoOrStr),
                time: parts[1] || "00:00",
                full: String(isoOrStr)
            };
        }
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        const hh = String(d.getHours()).padStart(2, "0");
        const min = String(d.getMinutes()).padStart(2, "0");
        return {
            date: `${yyyy}-${mm}-${dd}`,
            time: `${hh}:${min}`,
            full: `${yyyy}-${mm}-${dd} ${hh}:${min}`
        };
    },

    async hashPasswordClientFallback(plainPassword) {
        const raw = "atest_v5_salt_" + String(plainPassword || "");
        if (typeof crypto !== "undefined" && crypto.subtle && typeof TextEncoder !== "undefined") {
            try {
                const msgBuffer = new TextEncoder().encode(raw);
                const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
                const hashArray = Array.from(new Uint8Array(hashBuffer));
                return "sha256$" + hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
            } catch (e) {}
        }
        let h = 2166136261;
        for (let i = 0; i < raw.length; i++) {
            h ^= raw.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return "fnv$" + (h >>> 0).toString(16);
    },

    // 3-BO'LIM TALABI: Admin login va email manzili frontend kodida ochiq saqlanmaydi.
    // Tekshiruv serverda (check_admin_identifier_challenge RPC) va kriptografik FNV-1a xesh orqali bajariladi.
    _computeIdentifierGuardHash(str) {
        const s = "atest_v8_guard::" + String(str || "").trim().toLowerCase();
        let h1 = 0x811c9dc5;
        let h2 = 0x01000193;
        for (let i = 0; i < s.length; i++) {
            const c = s.charCodeAt(i);
            h1 ^= c;
            h1 = Math.imul(h1, 0x01000193) >>> 0;
            h2 ^= (c + i);
            h2 = Math.imul(h2, 0x811c9dc5) >>> 0;
        }
        return h1.toString(16).padStart(8, "0") + "_" + h2.toString(16).padStart(8, "0");
    },

    isAdminUsername(name) {
        const h = this._computeIdentifierGuardHash(name);
        return h === "a196d11f_c6e4eb79" || h === "78c62eb0_f3ab0c18";
    },

    isAdminEmail(val) {
        const h = this._computeIdentifierGuardHash(val);
        return h === "85a5be92_10c3eb5a";
    },

    isAdminIdentifier(val) {
        return this.isAdminUsername(val) || this.isAdminEmail(val);
    },

    async checkIsAdminChallengeOnServer(rawIdentifier) {
        const clean = String(rawIdentifier || "").trim();
        if (!clean) return false;
        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("check_admin_identifier_challenge", {
                    p_identifier: clean
                });
                if (!error && data && typeof data.requires_admin_auth === "boolean") {
                    return data.requires_admin_auth;
                }
            } catch (e) {}
        }
        return this.isAdminIdentifier(clean);
    },

    getUserDisplayName(user = this.currentUser) {
        if (!user) return "";
        const combined = `${user.first_name || ""} ${user.last_name || ""}`.trim();
        return String(
            user.nickname ||
            user.full_name ||
            combined ||
            user.login_username ||
            ""
        ).trim();
    },

    getUserFullName(user = this.currentUser) {
        if (!user) return "";
        const combined = `${user.first_name || ""} ${user.last_name || ""}`.trim();
        return String(
            user.full_name ||
            combined ||
            user.nickname ||
            user.login_username ||
            ""
        ).trim();
    },

    normalizeUserObject(userObj) {
        if (!userObj || typeof userObj !== "object") return null;
        const disp = this.getUserDisplayName(userObj) || "Ishtirokchi";
        const full = this.getUserFullName(userObj) || disp;
        userObj.nickname = String(userObj.nickname || disp).trim() || disp;
        userObj.full_name = String(userObj.full_name || full).trim() || full;
        if (!userObj.first_name && userObj.full_name) {
            userObj.first_name = userObj.full_name.split(" ")[0] || userObj.nickname;
        }
        if (!userObj.registration_status) {
            userObj.registration_status = (userObj.login_username || userObj.email || userObj.is_google_linked || userObj.role === "admin")
                ? "full"
                : "quick";
        }
        if (userObj.role === "admin" || !userObj.special_frame || userObj.special_frame === "alimardon_solar") {
            userObj.special_frame = "none";
        }
        userObj.test_coins = Math.max(0, parseInt(userObj.test_coins, 10) || 0);
        delete userObj.password_hash;
        return userObj;
    },

    hasSupabaseConfigured() {
        const url = String(ATEST_CONFIG.SUPABASE_URL || "").trim();
        const key = String(ATEST_CONFIG.SUPABASE_ANON_KEY || "").trim();
        return Boolean(
            url &&
            key &&
            url.startsWith("http") &&
            typeof window.supabase !== "undefined" &&
            typeof window.supabase.createClient === "function"
        );
    },

    initSupabaseClient() {
        if (this.supabaseClient) {
            return this.supabaseClient;
        }
        if (!this.hasSupabaseConfigured()) {
            return null;
        }
        try {
            const cleanUrl = String(ATEST_CONFIG.SUPABASE_URL || "").trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
            // Agar foydalanuvchi yoki eski konfiguratsiyada sb_publishable_ oxiriga ortiqcha '8' qo'shilib qolgan bo'lsa avtomatik tozalaymiz
            let cleanKey = String(ATEST_CONFIG.SUPABASE_ANON_KEY || "").trim();
            if (cleanKey === "sb_publishable_8lf2Bxkn7qkf9exRbPa1LA_cE8XruV-8") {
                cleanKey = "sb_publishable_8lf2Bxkn7qkf9exRbPa1LA_cE8XruV-";
            }
            this.supabaseClient = window.supabase.createClient(
                cleanUrl,
                cleanKey,
                {
                    auth: {
                        persistSession: true,
                        autoRefreshToken: true,
                        detectSessionInUrl: true,
                        storageKey: "atest_supabase_auth_v5"
                    }
                }
            );
        } catch (e) {
            this.supabaseClient = null;
        }
        return this.supabaseClient;
    },

    init() {
        this.initSupabaseClient();

        // 1. Ro'yxatdan o'tgan foydalanuvchilar keshini yuklash
        try {
            const savedReg = localStorage.getItem("atest_registered_users");
            this.registeredUsers = savedReg ? JSON.parse(savedReg) : [];
        } catch (e) {
            this.registeredUsers = [];
        }

        // 2. Shikoyatlar, Reklamalar va Lokal Do'stliklar keshini yuklash
        try {
            const savedAppeals = localStorage.getItem("atest_block_appeals_v4");
            this.userAppeals = savedAppeals ? JSON.parse(savedAppeals) : [];
        } catch (e) {
            this.userAppeals = [];
        }

        try {
            const savedAds = localStorage.getItem("atest_advertisements_v4");
            this.advertisements = savedAds ? JSON.parse(savedAds) : [];
            this.refreshLocalActiveAd();
        } catch (e) {
            this.advertisements = [];
            this.activeHomeAd = null;
        }

        try {
            const savedArchive = localStorage.getItem("atest_admin_ads_archive_v6");
            this.localAdsArchive = savedArchive ? JSON.parse(savedArchive) : [];
        } catch (e) {
            this.localAdsArchive = [];
        }

        try {
            const savedCoinsMap = localStorage.getItem("atest_rewarded_room_coins_v6");
            this.rewardedRoomCoinsMap = savedCoinsMap ? JSON.parse(savedCoinsMap) : {};
        } catch (e) {
            this.rewardedRoomCoinsMap = {};
        }

        try {
            const savedFriends = localStorage.getItem("atest_local_friendships_v5");
            this.localFriendships = savedFriends ? JSON.parse(savedFriends) : [];
        } catch (e) {
            this.localFriendships = [];
        }

        // 3. Joriy foydalanuvchi sessiyasini yuklash
        try {
            const savedUser = localStorage.getItem("atest_user_v2");
            if (savedUser) {
                const parsed = JSON.parse(savedUser);
                if (parsed && parsed.id && !LEGACY_DEMO_AUTHORS.has(parsed.id)) {
                    delete parsed.password_hash;
                    if (!parsed.registration_status) {
                        parsed.registration_status = (parsed.login_username || parsed.email || parsed.is_google_linked || parsed.role === "admin")
                            ? "full"
                            : "quick";
                    }
                    if (!parsed.special_frame) {
                        parsed.special_frame = "none";
                    }
                    this.currentUser = parsed;
                } else {
                    this.currentUser = null;
                }
            } else {
                this.currentUser = null;
            }
        } catch (e) {
            this.currentUser = null;
        }

        // 4. Foydalanuvchi yaratgan testlarni yuklash
        try {
            const savedQuizzes = localStorage.getItem("atest_quizzes_v2");
            if (savedQuizzes) {
                const parsedQuizzes = JSON.parse(savedQuizzes);
                this.quizzes = Array.isArray(parsedQuizzes)
                    ? parsedQuizzes.filter(q => q && !LEGACY_DEMO_QUIZ_IDS.has(q.id) && !LEGACY_DEMO_AUTHORS.has(q.author_id))
                    : [];
                this.saveQuizzes();
            } else {
                this.quizzes = [];
            }
        } catch (e) {
            this.quizzes = [];
        }

        // 5. Foydalanuvchi test tarixi, bildirishnomalari va do'stlarini yuklash
        this.loadUserHistoryFromStorage();
        this.loadUserNotificationsFromStorage();
        this.rebuildLocalFriendsState();

        // 6. Faol xonani tekshirish
        try {
            const r = localStorage.getItem("atest_active_room_v2");
            if (r) {
                const parsedRoom = JSON.parse(r);
                if (this.isRoomStillValid(parsedRoom)) {
                    this.activeRoom = parsedRoom;
                } else {
                    localStorage.removeItem("atest_active_room_v2");
                    this.activeRoom = null;
                }
            }
        } catch (e) {
            this.activeRoom = null;
        }

        // 7. Real-time BroadcastChannel (bir nechta brauzer oynasida sinxron ishlash)
        if (typeof BroadcastChannel !== "undefined") {
            this.channel = new BroadcastChannel("atest_realtime_room_v2");
            this.channel.onmessage = (event) => {
                if (!event.data) return;
                if (event.data.type === "ROOM_UPDATED") {
                    const incRoom = event.data.room;
                    if (incRoom && this.currentUser && incRoom.unique_combination && String(incRoom.host_id) !== String(this.currentUser.id)) {
                        const myOrdered = this.getOrderedQuestionsForParticipant(incRoom, this.currentUser.id);
                        incRoom.questions = myOrdered;
                        incRoom._orderedForUser = String(this.currentUser.id);
                        incRoom._cachedOrderedQuestions = myOrdered;
                    }
                    this.activeRoom = incRoom;
                    if (typeof AtestApp !== "undefined") {
                        AtestApp.onRealtimeRoomUpdate(this.activeRoom);
                    }
                } else if (event.data.type === "USERS_UPDATED") {
                    try {
                        const savedReg = localStorage.getItem("atest_registered_users");
                        if (savedReg) this.registeredUsers = JSON.parse(savedReg);
                    } catch (err) {}
                    this.syncCurrentUserBlockAndFrameFromRegistry();
                } else if (event.data.type === "ADS_UPDATED") {
                    try {
                        const savedAds = localStorage.getItem("atest_advertisements_v4");
                        if (savedAds) this.advertisements = JSON.parse(savedAds);
                        this.refreshLocalActiveAd();
                        if (typeof AtestApp !== "undefined") {
                            AtestApp.renderHomeAdBanner();
                        }
                    } catch (err) {}
                } else if (event.data.type === "APPEALS_UPDATED") {
                    try {
                        const savedAppeals = localStorage.getItem("atest_block_appeals_v4");
                        if (savedAppeals) this.userAppeals = JSON.parse(savedAppeals);
                        if (typeof AtestApp !== "undefined") {
                            AtestApp.onAppealsUpdated();
                        }
                    } catch (err) {}
                } else if (event.data.type === "NOTIFICATIONS_UPDATED") {
                    if (this.currentUser && (!event.data.targetUserId || event.data.targetUserId === this.currentUser.id)) {
                        this.loadUserNotificationsFromStorage();
                        this.rebuildLocalFriendsState();
                        if (typeof AtestApp !== "undefined") {
                            AtestApp.onNotificationsUpdated();
                        }
                    }
                } else if (event.data.type === "USER_SIGNED_OUT") {
                    this.currentUser = null;
                    if (typeof AtestApp !== "undefined") {
                        AtestApp.onUserSignedOut();
                    }
                }
            };
        }

        window.addEventListener("storage", (e) => {
            if (e.key === "atest_active_room_v2") {
                try {
                    this.activeRoom = e.newValue ? JSON.parse(e.newValue) : null;
                    if (typeof AtestApp !== "undefined") {
                        AtestApp.onRealtimeRoomUpdate(this.activeRoom);
                    }
                } catch (err) {}
            } else if (e.key === "atest_registered_users" && e.newValue) {
                try {
                    this.registeredUsers = JSON.parse(e.newValue);
                    this.syncCurrentUserBlockAndFrameFromRegistry();
                } catch (err) {}
            } else if (e.key === "atest_advertisements_v4" && e.newValue) {
                try {
                    this.advertisements = JSON.parse(e.newValue);
                    this.refreshLocalActiveAd();
                    if (typeof AtestApp !== "undefined") {
                        AtestApp.renderHomeAdBanner();
                    }
                } catch (err) {}
            } else if (e.key && e.key.startsWith("atest_notifs_v5_")) {
                this.loadUserNotificationsFromStorage();
                this.rebuildLocalFriendsState();
                if (typeof AtestApp !== "undefined") {
                    AtestApp.onNotificationsUpdated();
                }
            }
        });

        window.addEventListener("online", () => {
            this.isOnlineNetwork = true;
            if (typeof AtestApp !== "undefined") {
                AtestApp.showToast("Internet aloqasi tiklandi. Ma'lumotlar sinxronlanmoqda...", "info");
                this.syncFromSupabase(true);
            }
        });

        window.addEventListener("offline", () => {
            this.isOnlineNetwork = false;
            if (typeof AtestApp !== "undefined") {
                AtestApp.showToast("Internet aloqasi uzildi. Lokal rejimda davom etmoqda.", "warning");
            }
        });

        if (this.currentUser) {
            this.normalizeUserObject(this.currentUser);
            if (this.currentUser.role === "admin") {
                this.activeHomeAd = null;
            }
        }
        this.setupSupabaseAuthListener();
        this.subscribeGlobalRealtime();
        if (this.currentUser) {
            this.subscribeUserNotificationsRealtime();
            if (this.currentUser.role === "admin") {
                this.subscribeAdminRealtime();
            }
        }
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible" && this.isOnlineNetwork) {
                this.subscribeGlobalRealtime();
                if (this.currentUser) {
                    this.subscribeUserNotificationsRealtime();
                    if (this.currentUser.role === "admin") {
                        this.subscribeAdminRealtime();
                    }
                }
                this.syncFromSupabase(false);
            }
        });
        this.hydrateLargeQuizzesFromIndexedDB();
        this.startUserPresenceHeartbeat();
        this.registerServiceWorkerIfAvailable();
        this.syncFromSupabase(true);
    },

    registerServiceWorkerIfAvailable() {
        if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
            try {
                if (window.location.protocol === "https:" || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
                    navigator.serviceWorker.register("./sw.js").catch(() => {});
                }
            } catch (e) {}
        }
    },

    startUserPresenceHeartbeat() {
        if (this._heartbeatInterval) clearInterval(this._heartbeatInterval);
        const beatMs = (typeof ATEST_CONFIG !== "undefined" && ATEST_CONFIG.HEARTBEAT_INTERVAL_MS) || 60000;
        this.sendUserPresenceHeartbeat(true);
        this._heartbeatInterval = setInterval(() => {
            if (document.visibilityState === "visible" && this.isOnlineNetwork && this.currentUser) {
                this.sendUserPresenceHeartbeat(false);
            }
        }, beatMs);
    },

    async sendUserPresenceHeartbeat(force = false) {
        if (!this.currentUser) return;
        const now = Date.now();
        if (!force && now - this._lastHeartbeatSentAt < 25000) return;
        this._lastHeartbeatSentAt = now;
        const nowIso = new Date().toISOString();
        this.currentUser.last_seen_at = nowIso;

        const idx = this.registeredUsers.findIndex(u => u.id === this.currentUser.id);
        if (idx !== -1) {
            this.registeredUsers[idx].last_seen_at = nowIso;
            try {
                localStorage.setItem("atest_registered_users", JSON.stringify(this.registeredUsers));
            } catch (e) {}
        }

        if (!this.isOnlineNetwork) return;
        this.initSupabaseClient();
        if (!this.supabaseClient) return;

        try {
            const { data, error } = await this.supabaseClient.rpc("update_user_last_seen", {
                p_user_id: this.currentUser.id
            });
            if (!error && data && data.server_now) {
                const srvMs = new Date(data.server_now).getTime();
                if (!isNaN(srvMs)) {
                    this.serverClockOffsetMs = srvMs - Date.now();
                }
            } else if (error && String(error.message || "").includes("Could not find")) {
                await this.supabaseClient
                    .from("profiles")
                    .update({ last_seen_at: nowIso, updated_at: nowIso })
                    .eq("id", this.currentUser.id);
            }
        } catch (e) {}
    },

    syncCurrentUserBlockAndFrameFromRegistry() {
        if (!this.currentUser) return;
        const found = this.registeredUsers.find(u => u.id === this.currentUser.id);
        if (found) {
            this.currentUser.is_blocked = Boolean(found.is_blocked);
            this.currentUser.blocked_reason = found.blocked_reason || null;
            this.currentUser.blocked_at = found.blocked_at || null;
            this.currentUser.blocked_until = found.blocked_until || null;
            if (this.currentUser.role === "admin") {
                this.currentUser.special_frame = "none";
            } else if (found.special_frame !== undefined) {
                this.currentUser.special_frame = found.special_frame || "none";
            }
            this.checkAndAutoExpireCurrentUserBlock();
            if (typeof AtestApp !== "undefined") {
                AtestApp.renderHeaderUser();
                AtestApp.checkAndShowBlockedOverlay();
            }
        }
    },

    checkAndAutoExpireCurrentUserBlock() {
        if (!this.currentUser) return false;
        if (this.currentUser.role === "admin") {
            this.currentUser.is_blocked = false;
            return false;
        }
        if (this.currentUser.is_blocked && this.currentUser.blocked_until) {
            const untilMs = new Date(this.currentUser.blocked_until).getTime();
            if (!isNaN(untilMs) && Date.now() >= untilMs) {
                this.currentUser.is_blocked = false;
                this.currentUser.blocked_reason = null;
                this.currentUser.blocked_at = null;
                this.currentUser.blocked_until = null;
                this.saveUser();
                return false;
            }
            return true;
        }
        return Boolean(this.currentUser.is_blocked);
    },

    isCurrentUserBlocked() {
        return this.checkAndAutoExpireCurrentUserBlock();
    },

    getUserQuizzes() {
        if (!this.currentUser) return [];
        return this.quizzes.filter(q => q && q.author_id === this.currentUser.id);
    },

    isRoomStillValid(room) {
        if (!room) return false;
        if (room.status === "FINISHED" || room.status === "EXPIRED") return false;
        if (room.pin_expires_at && Date.now() > room.pin_expires_at && room.status === "LOBBY") {
            return false;
        }
        return true;
    },

    loadUserHistoryFromStorage() {
        const uid = this.currentUser ? this.currentUser.id : "guest";
        try {
            const sHist = localStorage.getItem(`atest_solo_history_${uid}`);
            this.soloHistory = sHist ? JSON.parse(sHist) : [];
            const mHist = localStorage.getItem(`atest_multi_history_${uid}`);
            this.multiHistory = mHist ? JSON.parse(mHist) : [];
            const aHist = localStorage.getItem(`atest_authored_history_${uid}`);
            this.authoredHistory = aHist ? JSON.parse(aHist) : [];
        } catch (e) {
            this.soloHistory = [];
            this.multiHistory = [];
            this.authoredHistory = [];
        }
    },

    loadUserNotificationsFromStorage() {
        if (!this.currentUser) {
            this.notifications = [];
            this.unreadNotificationsCount = 0;
            this.shownPopupNotifIds = new Set();
            return;
        }
        const uid = this.currentUser.id;
        try {
            const rawNotifs = localStorage.getItem(`atest_notifs_v5_${uid}`);
            this.notifications = rawNotifs ? JSON.parse(rawNotifs) : [];
            const rawShown = localStorage.getItem(`atest_shown_popups_v5_${uid}`);
            this.shownPopupNotifIds = new Set(rawShown ? JSON.parse(rawShown) : []);
        } catch (e) {
            this.notifications = [];
            this.shownPopupNotifIds = new Set();
        }
        this.unreadNotificationsCount = this.notifications.filter(n => !n.is_read).length;
    },

    saveUserNotificationsToStorage(targetUserId = null) {
        const uid = targetUserId || (this.currentUser ? this.currentUser.id : null);
        if (!uid) return;
        try {
            if (this.currentUser && uid === this.currentUser.id) {
                const maxNotifs = ATEST_CONFIG.MAX_NOTIFICATIONS_PER_USER || 60;
                if (this.notifications.length > maxNotifs) {
                    this.notifications = this.notifications.slice(0, maxNotifs);
                }
                this.unreadNotificationsCount = this.notifications.filter(n => !n.is_read).length;
                localStorage.setItem(`atest_notifs_v5_${uid}`, JSON.stringify(this.notifications));
                localStorage.setItem(`atest_shown_popups_v5_${uid}`, JSON.stringify(Array.from(this.shownPopupNotifIds)));
            }
            if (this.channel) {
                this.channel.postMessage({ type: "NOTIFICATIONS_UPDATED", targetUserId: uid });
            }
        } catch (e) {}
    },

    pushLocalNotificationToUser(targetUserId, notifObj) {
        if (!targetUserId) return null;
        const fullNotif = {
            id: notifObj.id || ("notif_" + Date.now() + "_" + Math.floor(Math.random() * 1000)),
            user_id: targetUserId,
            sender_id: notifObj.sender_id || (this.currentUser ? this.currentUser.id : null),
            sender_nickname: notifObj.sender_nickname || (this.currentUser ? this.currentUser.nickname : "ATest"),
            sender_avatar_url: notifObj.sender_avatar_url || (this.currentUser ? this.currentUser.avatar_url : null),
            sender_role: notifObj.sender_role || (this.currentUser ? this.currentUser.role : "user"),
            sender_frame: notifObj.sender_frame || (this.currentUser ? (this.currentUser.special_frame || "none") : "none"),
            notif_type: notifObj.notif_type || "system_notice",
            title: notifObj.title || "Yangi bildirishnoma",
            body_text: notifObj.body_text || "",
            reference_id: notifObj.reference_id || null,
            payload: notifObj.payload || {},
            is_read: false,
            created_at: notifObj.created_at || new Date().toISOString()
        };

        try {
            const key = `atest_notifs_v5_${targetUserId}`;
            const existingRaw = localStorage.getItem(key);
            let list = existingRaw ? JSON.parse(existingRaw) : [];
            // Takroriy bildirishnomalarni oldini olish
            if (fullNotif.reference_id) {
                list = list.filter(x => !(x.notif_type === fullNotif.notif_type && x.reference_id === fullNotif.reference_id));
            }
            list.unshift(fullNotif);
            if (list.length > 60) list = list.slice(0, 60);
            localStorage.setItem(key, JSON.stringify(list));

            if (this.currentUser && this.currentUser.id === targetUserId) {
                this.notifications = list;
                this.unreadNotificationsCount = list.filter(n => !n.is_read).length;
            }
            if (this.channel) {
                this.channel.postMessage({ type: "NOTIFICATIONS_UPDATED", targetUserId });
            }
        } catch (e) {}
        return fullNotif;
    },

    saveUser() {
        try {
            if (this.currentUser) {
                const safeCopy = { ...this.currentUser };
                delete safeCopy.password_hash;
                localStorage.setItem("atest_user_v2", JSON.stringify(safeCopy));
                this.syncCurrentUserToRegistry();
            } else {
                localStorage.removeItem("atest_user_v2");
            }
        } catch (e) {}
    },

    syncCurrentUserToRegistry(extraHiddenHash = null) {
        if (!this.currentUser) return;
        const u = this.currentUser;
        const myQuizzesCount = this.quizzes.filter(q => q.author_id === u.id).length;
        const idx = this.registeredUsers.findIndex(item => item.id === u.id);
        const existingRec = idx !== -1 ? this.registeredUsers[idx] : {};
        const normalizedRole = ["admin", "developer", "user"].includes(u.role) ? u.role : "user";
        const regStatus = (u.registration_status === "full" || u.login_username || normalizedRole === "admin") ? "full" : "quick";

        const record = {
            ...existingRec,
            id: u.id,
            nickname: u.nickname || u.first_name || "Ishtirokchi",
            first_name: u.first_name || "",
            last_name: u.last_name || "",
            full_name: u.full_name || `${u.first_name || u.nickname || ""} ${u.last_name || ""}`.trim(),
            login_username: u.login_username || existingRec.login_username || "",
            institution: u.institution || existingRec.institution || "",
            birth_year: u.birth_year || existingRec.birth_year || null,
            user_status: u.user_status || existingRec.user_status || "Talaba",
            registration_status: regStatus,
            special_frame: u.special_frame || existingRec.special_frame || "none",
            email: u.email || existingRec.email || null,
            avatar_url: u.avatar_url !== undefined ? u.avatar_url : (existingRec.avatar_url || null),
            avatar_storage_path: u.avatar_storage_path !== undefined ? u.avatar_storage_path : (existingRec.avatar_storage_path || null),
            auth_provider: u.auth_provider || (regStatus === "full" ? "login" : "anonymous"),
            role: normalizedRole,
            created_at: u.created_at || existingRec.created_at || new Date().toISOString(),
            last_login_at: u.last_login_at || new Date().toISOString(),
            login_count: Math.max(u.login_count || 1, existingRec.login_count || 1),
            created_quizzes_count: Math.max(u.created_quizzes_count || 0, myQuizzesCount),
            participated_tests_count: u.participated_tests_count || 0,
            completed_tests_count: u.completed_tests_count || 0,
            total_score_earned: u.total_score_earned || 0,
            test_coins: Math.max(0, parseInt(u.test_coins, 10) || existingRec.test_coins || 0),
            avg_accuracy_percent: u.avg_accuracy_percent || 0,
            is_blocked: Boolean(u.is_blocked),
            blocked_reason: u.blocked_reason || null,
            blocked_at: u.blocked_at || null,
            blocked_until: u.blocked_until || null
        };

        if (extraHiddenHash) {
            record._local_secret_hash = extraHiddenHash;
        }

        if (idx !== -1) {
            this.registeredUsers[idx] = record;
        } else {
            this.registeredUsers.unshift(record);
        }

        try {
            localStorage.setItem("atest_registered_users", JSON.stringify(this.registeredUsers));
            if (this.channel) {
                this.channel.postMessage({ type: "USERS_UPDATED" });
            }
        } catch (e) {}
    },

    saveQuizzes() {
        try {
            this.quizzes = this.quizzes.filter(
                q => q && !LEGACY_DEMO_QUIZ_IDS.has(q.id) && !LEGACY_DEMO_AUTHORS.has(q.author_id)
            );
            const maxOnlineQ = 100;
            const lightQuizzesForLocalStorage = this.quizzes.map(q => {
                const qLen = Array.isArray(q.questions) ? q.questions.length : (q.questions_count || 0);
                if (qLen > maxOnlineQ && typeof AtestStorage !== "undefined") {
                    if (Array.isArray(q.questions) && q.questions.length > 0) {
                        AtestStorage.saveLargeQuizQuestions(q.id, q.author_id, q.questions);
                    }
                    return {
                        ...q,
                        questions_count: qLen,
                        is_large_local: true,
                        is_online_shared: q.is_online_shared !== false,
                        questions: Array.isArray(q.questions) ? q.questions : []
                    };
                }
                return {
                    ...q,
                    questions_count: qLen,
                    is_online_shared: q.is_online_shared !== false
                };
            });

            try {
                localStorage.setItem("atest_quizzes_v2", JSON.stringify(lightQuizzesForLocalStorage));
            } catch (quotaErr) {
                // Agar localStorage to'lib qolsa, katta testlarning questions massivini faqat IndexedDB da qoldirib metadata saqlaymiz
                const metadataOnly = lightQuizzesForLocalStorage.map(q => {
                    if (q.is_large_local || (Array.isArray(q.questions) && q.questions.length > maxOnlineQ)) {
                        return { ...q, questions: [] };
                    }
                    return q;
                });
                localStorage.setItem("atest_quizzes_v2", JSON.stringify(metadataOnly));
            }

            if (this.currentUser) {
                this.currentUser.created_quizzes_count = this.quizzes.filter(
                    q => q.author_id === this.currentUser.id
                ).length;
                this.saveUser();
            }
        } catch (e) {}
    },

    async hydrateLargeQuizzesFromIndexedDB() {
        if (typeof AtestStorage === "undefined") return;
        let hydratedAny = false;
        for (let i = 0; i < this.quizzes.length; i++) {
            const q = this.quizzes[i];
            if (q && (q.is_large_local || (q.questions_count > 100 && (!Array.isArray(q.questions) || q.questions.length === 0)))) {
                const storedQs = await AtestStorage.getLargeQuizQuestions(q.id);
                if (Array.isArray(storedQs) && storedQs.length > 0) {
                    q.questions = storedQs;
                    q.questions_count = storedQs.length;
                    hydratedAny = true;
                }
            }
        }
        if (hydratedAny && typeof AtestApp !== "undefined" && AtestApp.currentTab === "home") {
            AtestApp.renderHomeQuizzes();
        }
    },

    saveStats() {
        if (!this.currentUser) return;
        const uid = this.currentUser.id;
        const maxItems = ATEST_CONFIG.MAX_HISTORY_ITEMS_PER_USER || 100;

        if (this.soloHistory.length > maxItems) {
            this.soloHistory = this.soloHistory.slice(0, maxItems);
        }
        if (this.multiHistory.length > maxItems) {
            this.multiHistory = this.multiHistory.slice(0, maxItems);
        }

        try {
            localStorage.setItem(`atest_solo_history_${uid}`, JSON.stringify(this.soloHistory));
            localStorage.setItem(`atest_multi_history_${uid}`, JSON.stringify(this.multiHistory));
        } catch (e) {}
    },

    /* ==========================================================================
       1-BOSQICH: TEZKOR RO'YXATDAN O'TISH
       ========================================================================== */
    async registerUserByName(rawName, onboardingCompleted = true) {
        const cleanName = String(rawName || "").trim();
        if (!cleanName) {
            throw new Error("Iltimos, ismingiz yoki nickname'ingizni kiriting!");
        }
        if (this.isAdminIdentifier(cleanName)) {
            throw new Error("ADMIN_INTERCEPT");
        }

        let userId = (this.currentUser && this.currentUser.id) ? this.currentUser.id : this.generateUUID();
        const nowIso = new Date().toISOString();
        const createdAt = (this.currentUser && this.currentUser.created_at) ? this.currentUser.created_at : nowIso;
        let dbProf = null;
        let lastDbError = null;

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data: sessionData } = await this.supabaseClient.auth.getSession();
                if (sessionData && sessionData.session && sessionData.session.user) {
                    if (!this.currentUser || !this.currentUser.id) {
                        userId = sessionData.session.user.id;
                    }
                } else {
                    const { data: anonData, error: anonErr } = await this.supabaseClient.auth.signInAnonymously();
                    if (!anonErr && anonData && anonData.user && (!this.currentUser || !this.currentUser.id)) {
                        userId = anonData.user.id;
                    }
                }

                // 1-urinish: 5 parametrli upsert_user_profile RPC
                let { data: upRes, error: upErr } = await this.supabaseClient.rpc("upsert_user_profile", {
                    p_nickname: cleanName,
                    p_email: null,
                    p_google_id: null,
                    p_is_google_linked: false,
                    p_user_id: userId
                });

                // 2-urinish: agar serverda eski 4 parametrli funksiya turgan bo'lsa
                if (upErr && String(upErr.message || "").includes("Could not find")) {
                    const retryRes = await this.supabaseClient.rpc("upsert_user_profile", {
                        p_nickname: cleanName,
                        p_email: null,
                        p_google_id: null,
                        p_is_google_linked: false
                    });
                    upRes = retryRes.data;
                    upErr = retryRes.error;
                }

                if (!upErr && upRes && upRes.id) {
                    dbProf = upRes;
                    userId = dbProf.id;
                } else {
                    if (upErr) lastDbError = upErr;
                    // 3-urinish: Bevosita profiles jadvaliga UPSERT qilish
                    const { data: directRow, error: directErr } = await this.supabaseClient
                        .from("profiles")
                        .upsert({
                            id: userId,
                            nickname: cleanName,
                            first_name: cleanName,
                            full_name: cleanName,
                            registration_status: "quick",
                            auth_provider: "anonymous",
                            role: "user",
                            special_frame: "none",
                            login_count: 1,
                            last_login_at: nowIso,
                            updated_at: nowIso
                        }, { onConflict: "id" })
                        .select("*")
                        .maybeSingle();

                    if (!directErr && directRow && directRow.id) {
                        dbProf = directRow;
                        userId = directRow.id;
                        lastDbError = null;
                    } else if (directErr && !lastDbError) {
                        lastDbError = directErr;
                    }
                }
            } catch (e) {
                lastDbError = e;
            }

            if (!dbProf && lastDbError) {
                const errMsg = String(lastDbError.message || lastDbError || "");
                const lowerErr = errMsg.toLowerCase();
                const isBusinessRuleError = (
                    lowerErr.includes("himoyalangan") ||
                    lowerErr.includes("bloklangan") ||
                    lowerErr.includes("band qilingan") ||
                    lowerErr.includes("bo'sh bo'lishi")
                );
                if (isBusinessRuleError) {
                    throw new Error(errMsg);
                }
                this.lastServerSyncWarning = errMsg;
                console.warn("[ATest Registration] Server sinxronlash ogohlantirishi (lokal sessiya davom ettirildi):", errMsg);
            }
        }

        this.currentUser = this.normalizeUserObject({
            id: (dbProf && dbProf.id) || userId,
            nickname: (dbProf && dbProf.nickname) || cleanName,
            first_name: (dbProf && dbProf.first_name) || cleanName,
            last_name: (dbProf && dbProf.last_name) || "",
            full_name: (dbProf && dbProf.full_name) || cleanName,
            login_username: (dbProf && dbProf.login_username) || "",
            institution: (dbProf && dbProf.institution) || "",
            birth_year: (dbProf && dbProf.birth_year) || null,
            user_status: (dbProf && dbProf.user_status) || "Talaba",
            registration_status: (dbProf && dbProf.registration_status) || "quick",
            special_frame: (dbProf && dbProf.special_frame) || "none",
            email: (dbProf && dbProf.email) || null,
            avatar_url: (dbProf && dbProf.avatar_url) || null,
            avatar_storage_path: (dbProf && dbProf.avatar_storage_path) || null,
            auth_provider: (dbProf && dbProf.auth_provider) || "anonymous",
            role: (dbProf && dbProf.role) || "user",
            onboarding_completed: Boolean(onboardingCompleted),
            created_at: (dbProf && dbProf.created_at) || createdAt,
            last_login_at: (dbProf && dbProf.last_login_at) || nowIso,
            login_count: (dbProf && dbProf.login_count) || 1,
            created_quizzes_count: (dbProf && dbProf.created_quizzes_count) || 0,
            participated_tests_count: (dbProf && dbProf.participated_tests_count) || 0,
            completed_tests_count: (dbProf && dbProf.completed_tests_count) || 0,
            total_score_earned: (dbProf && dbProf.total_score_earned) || 0,
            avg_accuracy_percent: 0,
            is_blocked: Boolean(dbProf && dbProf.is_blocked),
            blocked_reason: (dbProf && dbProf.blocked_reason) || null,
            blocked_at: (dbProf && dbProf.blocked_at) || null,
            blocked_until: (dbProf && dbProf.blocked_until) || null
        });

        this.saveUser();
        this.loadUserHistoryFromStorage();
        this.loadUserNotificationsFromStorage();
        this.rebuildLocalFriendsState();
        this.subscribeUserNotificationsRealtime();
        return this.currentUser;
    },

    async ensureCurrentUserSyncedToServer() {
        if (!this.currentUser) return null;
        this.normalizeUserObject(this.currentUser);
        this.initSupabaseClient();
        if (!this.supabaseClient) return this.currentUser;

        try {
            // 1. Avval serverda ushbu profil bor-yo'qligini tekshiramiz
            const { data: existingProf, error: getErr } = await this.supabaseClient.rpc("get_my_profile_rpc", {
                p_user_id: this.currentUser.id
            });

            if (!getErr && existingProf && existingProf.id) {
                const prevRole = this.currentUser.role;
                this.currentUser = this.normalizeUserObject({
                    ...this.currentUser,
                    ...existingProf,
                    role: prevRole === "admin" ? "admin" : (existingProf.role || "user")
                });
                this.saveUser();
                return this.currentUser;
            }

            // 2. Agar get_my_profile_rpc topilmasa yoki profil hali bazada bo'lmasa, upsert_user_profile orqali yaratamiz/sinxronlaymiz
            const dispName = this.getUserDisplayName(this.currentUser) || "Ishtirokchi";
            let { data: upProf, error: upErr } = await this.supabaseClient.rpc("upsert_user_profile", {
                p_nickname: dispName,
                p_email: this.currentUser.email || null,
                p_google_id: null,
                p_is_google_linked: false,
                p_user_id: this.currentUser.id
            });

            if (upErr && String(upErr.message || "").includes("Could not find")) {
                const retry = await this.supabaseClient.rpc("upsert_user_profile", {
                    p_nickname: dispName,
                    p_email: this.currentUser.email || null,
                    p_google_id: null,
                    p_is_google_linked: false
                });
                upProf = retry.data;
                upErr = retry.error;
            }

            if (!upErr && upProf && upProf.id) {
                this.currentUser = this.normalizeUserObject({
                    ...this.currentUser,
                    ...upProf
                });
                this.saveUser();
                return this.currentUser;
            }

            // 3. Bevosita profiles jadvaliga upsert zaxirasi
            const { data: directProf, error: directErr } = await this.supabaseClient
                .from("profiles")
                .upsert({
                    id: this.currentUser.id,
                    nickname: dispName,
                    first_name: this.currentUser.first_name || dispName,
                    last_name: this.currentUser.last_name || "",
                    full_name: this.getUserFullName(this.currentUser) || dispName,
                    registration_status: this.currentUser.registration_status || "quick",
                    auth_provider: this.currentUser.auth_provider || "anonymous",
                    role: this.currentUser.role === "admin" ? "admin" : "user",
                    updated_at: new Date().toISOString()
                }, { onConflict: "id" })
                .select("*")
                .maybeSingle();

            if (!directErr && directProf && directProf.id) {
                this.currentUser = this.normalizeUserObject({
                    ...this.currentUser,
                    ...directProf
                });
                this.saveUser();
            }
        } catch (e) {
            console.warn("[ATest Supabase] ensureCurrentUserSyncedToServer xatosi:", e);
        }
        return this.currentUser;
    },

    /* ==========================================================================
       2-BOSQICH: TO'LIQ RO'YXATDAN O'TISH (ID, TESTLAR VA DO'STLAR SAQLANADI!)
       ========================================================================== */
    isFullRegisteredUser(user = this.currentUser) {
        if (!user) return false;
        return Boolean(
            user.registration_status === "full" ||
            (user.login_username && String(user.login_username).trim().length >= 3) ||
            user.role === "admin" ||
            user.role === "developer"
        );
    },

    canCreateOrHostTests() {
        return this.isFullRegisteredUser(this.currentUser) && !this.isCurrentUserBlocked();
    },

    async suggestLoginsForUser(firstName, lastName, birthYear = null) {
        const fn = String(firstName || "").trim().replace(/[^a-zA-Z0-9]/g, "");
        const ln = String(lastName || "").trim().replace(/[^a-zA-Z0-9]/g, "");
        if (!fn) return [];
        const yr = birthYear && Number(birthYear) > 1900 ? String(birthYear).slice(-2) : "20";

        const curUid = this.currentUser ? this.currentUser.id : null;
        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                let { data, error } = await this.supabaseClient.rpc("suggest_available_logins", {
                    p_first_name: fn,
                    p_last_name: ln,
                    p_birth_year: birthYear ? Number(birthYear) : null,
                    p_user_id: curUid
                });
                if (error && String(error.message || "").includes("Could not find")) {
                    const retry = await this.supabaseClient.rpc("suggest_available_logins", {
                        p_first_name: fn,
                        p_last_name: ln,
                        p_birth_year: birthYear ? Number(birthYear) : null
                    });
                    data = retry.data;
                    error = retry.error;
                }
                if (!error && data && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
                    return data.suggestions;
                }
            } catch (e) {}
        }

        const rawCandidates = ln
            ? [`${fn}${ln}`, `${ln}${fn}`, `${fn}_${yr}`, `${fn}_${ln}`]
            : [`${fn}_${yr}`, `${fn}`, `${fn}_${Math.floor(10 + Math.random() * 89)}`];

        return rawCandidates.filter(cand => {
            if (cand.length < 3 || this.isAdminUsername(cand)) return false;
            return !this.registeredUsers.some(
                u => u.id !== curUid && (u.login_username || "").toLowerCase() === cand.toLowerCase()
            );
        }).slice(0, 4);
    },

    async checkLoginAvailability(loginStr) {
        const clean = String(loginStr || "").trim();
        if (clean.length < 3) {
            return { available: false, reason: "Login kamida 3 ta belgidan iborat bo'lishi kerak" };
        }
        if (this.isAdminUsername(clean) && (!this.currentUser || this.currentUser.role !== "admin")) {
            return { available: false, reason: "Ushbu login administrator uchun himoyalangan" };
        }

        const curUid = this.currentUser ? this.currentUser.id : null;
        const localTaken = this.registeredUsers.some(
            u => u.id !== curUid && (u.login_username || "").toLowerCase() === clean.toLowerCase()
        );
        if (localTaken) {
            return { available: false, reason: "Ushbu login allaqachon band qilingan" };
        }

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                let { data, error } = await this.supabaseClient.rpc("check_login_availability", {
                    p_login: clean,
                    p_user_id: curUid
                });
                if (error && String(error.message || "").includes("Could not find")) {
                    const retry = await this.supabaseClient.rpc("check_login_availability", {
                        p_login: clean
                    });
                    data = retry.data;
                    error = retry.error;
                }
                if (!error && data) {
                    return data;
                }
            } catch (e) {}
        }

        return { available: true, login: clean, reason: "Login bo'sh" };
    },

    async updateMyLoginUsername(newUsername) {
        if (!this.currentUser) {
            throw new Error("Avval tizimga kiring!");
        }
        if (this.isCurrentUserBlocked()) {
            throw new Error("Sizning profilingiz vaqtincha bloklangan!");
        }

        const clean = String(newUsername || "").trim();
        if (clean.length < 3) {
            throw new Error("Username kamida 3 ta belgidan iborat bo‘lishi kerak!");
        }
        if (!/^[A-Za-z0-9_.-]+$/.test(clean)) {
            throw new Error("Username faqat lotin harflari, raqamlar va (_, ., -) belgilaridan iborat bo‘lishi mumkin!");
        }
        if (this.isAdminUsername(clean) && this.currentUser.role !== "admin") {
            throw new Error("Ushbu username administrator uchun himoyalangan!");
        }
        if (this.currentUser.login_username && this.currentUser.login_username.toLowerCase() === clean.toLowerCase()) {
            this.currentUser.login_username = clean;
            this.saveUser();
            return this.currentUser;
        }

        const avail = await this.checkLoginAvailability(clean);
        if (!avail.available) {
            throw new Error(avail.reason || `Ushbu username ("${clean}") allaqachon boshqa foydalanuvchi tomonidan band qilingan!`);
        }

        const uid = this.currentUser.id;
        let dbProf = null;
        let lastErr = null;

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("update_user_login_username", {
                    p_new_username: clean,
                    p_user_id: uid
                });
                if (!error && data && data.id) {
                    dbProf = data;
                } else {
                    if (error) lastErr = error;
                    const { data: directRow, error: directErr } = await this.supabaseClient
                        .from("profiles")
                        .update({
                            login_username: clean,
                            updated_at: new Date().toISOString()
                        })
                        .eq("id", uid)
                        .select("*")
                        .maybeSingle();
                    if (!directErr && directRow && directRow.id) {
                        dbProf = directRow;
                        lastErr = null;
                    } else if (directErr && !lastErr) {
                        lastErr = directErr;
                    }
                }
            } catch (e) {
                lastErr = e;
            }

            if (!dbProf && lastErr) {
                const msg = String(lastErr.message || lastErr || "");
                if (msg.toLowerCase().includes("unique") || msg.toLowerCase().includes("band qilingan") || msg.toLowerCase().includes("duplicate")) {
                    throw new Error(`Ushbu username ("${clean}") allaqachon boshqa foydalanuvchi tomonidan band qilingan!`);
                }
            }
        }

        this.currentUser = this.normalizeUserObject({
            ...this.currentUser,
            ...(dbProf || {}),
            id: uid,
            login_username: clean
        });
        this.saveUser();
        return this.currentUser;
    },

    async completeOrUpdateFullProfile(payload) {
        if (!this.currentUser) {
            throw new Error("Avval tizimga kiring!");
        }
        if (this.isCurrentUserBlocked()) {
            throw new Error("Sizning profilingiz vaqtincha bloklangan!");
        }

        const firstName = String(payload.first_name || "").trim();
        const lastName = String(payload.last_name || "").trim();
        const nickname = String(payload.nickname || this.currentUser.nickname || firstName || "").trim();
        const institution = String(payload.institution || "").trim();
        const birthYear = parseInt(payload.birth_year, 10);
        const userStatus = String(payload.user_status || "Talaba").trim();
        const loginUsername = String(payload.login_username || "").trim();
        const rawPassword = String(payload.password || "");

        if (!firstName) throw new Error("Iltimos, ismingizni kiriting!");
        if (!lastName) throw new Error("Iltimos, familiyangizni kiriting!");
        if (loginUsername.length < 3) {
            throw new Error("Login kamida 3 ta belgidan iborat bo'lishi kerak!");
        }
        if (this.isAdminUsername(loginUsername) && this.currentUser.role !== "admin") {
            throw new Error("Ushbu login administrator uchun himoyalangan!");
        }
        if (!institution) throw new Error("Iltimos, ta'lim muassasangizni kiriting!");
        const currentYear = new Date().getFullYear();
        if (!birthYear || birthYear < 1940 || birthYear > currentYear) {
            throw new Error(`Tug'ilgan yilni to'g'ri kiriting (1940 — ${currentYear})!`);
        }

        const wasFull = this.isFullRegisteredUser(this.currentUser);
        if (!wasFull && rawPassword.length < 4) {
            throw new Error("Iltimos, tizimga qayta kirish uchun parol yarating (kamida 4 ta belgi)!");
        }
        if (rawPassword && rawPassword.length > 0 && rawPassword.length < 4) {
            throw new Error("Yangi parol kamida 4 ta belgidan iborat bo'lishi kerak!");
        }

        const availCheck = await this.checkLoginAvailability(loginUsername);
        if (!availCheck.available) {
            throw new Error(availCheck.reason || "Ushbu login allaqachon band qilingan!");
        }

        let dbUpdated = null;
        let lastDbError = null;
        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                // MUHIM: Foydalanuvchining mavjud ID'sini saqlab qolamiz (yangi anonim ID bilan almashtirib yubormaymiz!)
                const targetUid = this.currentUser.id || this.generateUUID();

                let { data, error } = await this.supabaseClient.rpc("complete_or_update_full_profile", {
                    p_first_name: firstName,
                    p_last_name: lastName,
                    p_institution: institution,
                    p_birth_year: birthYear,
                    p_user_status: userStatus,
                    p_login_username: loginUsername,
                    p_password: rawPassword || null,
                    p_nickname: nickname,
                    p_avatar_url: this.currentUser.avatar_url || null,
                    p_avatar_storage_path: this.currentUser.avatar_storage_path || null,
                    p_user_id: targetUid
                });

                if (error && String(error.message || "").includes("Could not find")) {
                    const retry = await this.supabaseClient.rpc("complete_or_update_full_profile", {
                        p_first_name: firstName,
                        p_last_name: lastName,
                        p_institution: institution,
                        p_birth_year: birthYear,
                        p_user_status: userStatus,
                        p_login_username: loginUsername,
                        p_password: rawPassword || null,
                        p_nickname: nickname,
                        p_avatar_url: this.currentUser.avatar_url || null,
                        p_avatar_storage_path: this.currentUser.avatar_storage_path || null
                    });
                    data = retry.data;
                    error = retry.error;
                }

                if (!error && data && data.id) {
                    dbUpdated = data;
                } else if (error) {
                    lastDbError = error;
                }
            } catch (e) {
                lastDbError = e;
            }

            if (!dbUpdated && lastDbError) {
                const errMsg = String(lastDbError.message || lastDbError || "");
                const lowerErr = errMsg.toLowerCase();
                const isBusinessRuleError = (
                    lowerErr.includes("himoyalangan") ||
                    lowerErr.includes("bloklangan") ||
                    lowerErr.includes("band qilingan") ||
                    lowerErr.includes("unique") ||
                    lowerErr.includes("duplicate") ||
                    lowerErr.includes("parol") ||
                    lowerErr.includes("kamida") ||
                    lowerErr.includes("kiriting")
                );
                if (isBusinessRuleError) {
                    throw new Error(errMsg);
                }
                this.lastServerSyncWarning = errMsg;
                console.warn("[ATest Full Profile] Server sinxronlash ogohlantirishi (lokal sessiya yangilandi):", errMsg);
            }
        }

        const oldId = this.currentUser.id;
        const newId = (dbUpdated && dbUpdated.id) ? dbUpdated.id : oldId;

        // Agar anonim sessiya yangilangan bo'lsa, lokal testlar, tarix va do'stliklarni aynan shu profilga bog'laymiz
        if (newId !== oldId) {
            this.quizzes.forEach(q => {
                if (q.author_id === oldId) {
                    q.author_id = newId;
                    q.author_nickname = nickname;
                }
            });
            this.localFriendships.forEach(f => {
                if (f.requester_id === oldId) f.requester_id = newId;
                if (f.addressee_id === oldId) f.addressee_id = newId;
            });
            try {
                localStorage.setItem("atest_local_friendships_v5", JSON.stringify(this.localFriendships));
                const sOld = localStorage.getItem(`atest_solo_history_${oldId}`);
                const mOld = localStorage.getItem(`atest_multi_history_${oldId}`);
                const nOld = localStorage.getItem(`atest_notifs_v5_${oldId}`);
                if (sOld) {
                    localStorage.setItem(`atest_solo_history_${newId}`, sOld);
                    localStorage.removeItem(`atest_solo_history_${oldId}`);
                }
                if (mOld) {
                    localStorage.setItem(`atest_multi_history_${newId}`, mOld);
                    localStorage.removeItem(`atest_multi_history_${oldId}`);
                }
                if (nOld) {
                    localStorage.setItem(`atest_notifs_v5_${newId}`, nOld);
                    localStorage.removeItem(`atest_notifs_v5_${oldId}`);
                }
            } catch (e) {}
            this.registeredUsers = this.registeredUsers.filter(u => u.id !== oldId);
        } else {
            this.quizzes.forEach(q => {
                if (q.author_id === newId) {
                    q.author_nickname = nickname;
                }
            });
        }

        let localSecretHash = null;
        if (rawPassword) {
            localSecretHash = await this.hashPasswordClientFallback(rawPassword);
        }

        this.currentUser = {
            ...this.currentUser,
            ...(dbUpdated || {}),
            id: newId,
            nickname: nickname,
            first_name: firstName,
            last_name: lastName,
            full_name: `${firstName} ${lastName}`.trim(),
            institution: institution,
            birth_year: birthYear,
            user_status: userStatus,
            login_username: loginUsername,
            registration_status: "full",
            auth_provider: "login",
            onboarding_completed: true
        };
        delete this.currentUser.password_hash;

        this.saveQuizzes();
        this.saveUser();
        if (localSecretHash) {
            this.syncCurrentUserToRegistry(localSecretHash);
        }
        this.subscribeUserNotificationsRealtime();
        return this.currentUser;
    },

    async loginWithCredentials(loginInput, passwordInput) {
        const cleanLogin = String(loginInput || "").trim();
        const cleanPass = String(passwordInput || "");

        if (!cleanLogin) throw new Error("Iltimos, loginingizni kiriting!");
        if (!cleanPass) throw new Error("Iltimos, parolingizni kiriting!");

        if (await this.checkIsAdminChallengeOnServer(cleanLogin)) {
            if (!cleanLogin.includes("@")) {
                throw new Error("ADMIN_INTERCEPT");
            }
            const adminRes = await this.authenticateAdmin(
                "",
                cleanLogin.toLowerCase(),
                cleanPass
            );
            return adminRes.user;
        }

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                // MUHIM: Login va parol bilan kirishda signInAnonymously() chaqirilmaydi!
                // Aks holda auth.users triggeri bazada ortiqcha dublikat 'Ishtirokchi' profilini yaratib yuboradi.
                const { data, error } = await this.supabaseClient.rpc("authenticate_with_login_password", {
                    p_login: cleanLogin,
                    p_password: cleanPass
                });

                if (error && !String(error.message).includes("Could not find")) {
                    throw new Error(error.message || "Login yoki parol noto'g'ri!");
                }

                if (data && data.profile) {
                    const prof = data.profile;
                    delete prof.password_hash;

                    this.currentUser = this.normalizeUserObject({
                        ...prof,
                        nickname: prof.nickname || prof.first_name || cleanLogin,
                        first_name: prof.first_name || "",
                        last_name: prof.last_name || "",
                        full_name: prof.full_name || `${prof.first_name || ""} ${prof.last_name || ""}`.trim() || prof.nickname,
                        special_frame: prof.role === "admin" ? "none" : (prof.special_frame || "none"),
                        registration_status: "full",
                        onboarding_completed: true
                    });

                    if (Array.isArray(data.quizzes) && data.quizzes.length > 0) {
                        const remoteQuizzes = data.quizzes.map(q => ({
                            id: q.id,
                            author_id: q.author_id,
                            author_nickname: q.author_nickname || this.currentUser.nickname,
                            title: q.title,
                            time_per_question: q.time_per_question,
                            shuffle_questions: Boolean(q.shuffle_questions),
                            shuffle_options: Boolean(q.shuffle_options),
                            solo_plays_count: q.solo_plays_count || 0,
                            multiplayer_plays_count: q.multiplayer_plays_count || 0,
                            is_online_shared: true,
                            created_at: this.formatDateTimeParts(q.created_at).full,
                            questions: (q.questions || []).map(qs => ({
                                id: qs.id,
                                question_text: qs.question_text,
                                options: (qs.options || []).map(o => ({
                                    id: o.id,
                                    text: o.text || o.option_text,
                                    is_correct: Boolean(o.is_correct)
                                }))
                            }))
                        }));
                        const otherLocal = this.quizzes.filter(q => q.author_id !== this.currentUser.id);
                        this.quizzes = [...remoteQuizzes, ...otherLocal];
                        this.saveQuizzes();
                    }

                    this.loadUserHistoryFromStorage();
                    if (Array.isArray(data.history) && data.history.length > 0) {
                        const remoteSolo = [];
                        const remoteMulti = [];
                        data.history.forEach(h => {
                            const entry = {
                                id: h.id,
                                quiz_id: h.quiz_id,
                                room_id: h.room_id,
                                quiz_title: h.quiz_title,
                                score: h.score || 0,
                                correct_count: h.correct_count || h.score || 0,
                                wrong_count: h.wrong_count || 0,
                                unanswered_count: h.unanswered_count || 0,
                                total: h.total_questions || 1,
                                percent: h.accuracy_percent || 0,
                                duration_sec: h.duration_sec || 0,
                                rank: h.rank_position || 1,
                                participants_count: h.participants_count || 1,
                                badge: h.badge_label || "Ishtirokchi",
                                date: this.formatDateTimeParts(h.completed_at).full
                            };
                            if (h.mode === "SOLO") remoteSolo.push(entry);
                            else remoteMulti.push(entry);
                        });
                        if (remoteSolo.length > 0) this.soloHistory = remoteSolo;
                        if (remoteMulti.length > 0) this.multiHistory = remoteMulti;
                        this.saveStats();
                    }
                    this.loadUserNotificationsFromStorage();
                    this.rebuildLocalFriendsState();
                    this.subscribeUserNotificationsRealtime();

                    const clientHash = await this.hashPasswordClientFallback(cleanPass);
                    this.saveUser();
                    this.syncCurrentUserToRegistry(clientHash);
                    return this.currentUser;
                }
            } catch (err) {
                const localMatch = await this._tryLocalRegistryLogin(cleanLogin, cleanPass);
                if (localMatch) return localMatch;
                throw err;
            }
        }

        const localMatch = await this._tryLocalRegistryLogin(cleanLogin, cleanPass);
        if (localMatch) return localMatch;
        throw new Error("Login yoki parol noto'g'ri!");
    },

    async _tryLocalRegistryLogin(cleanLogin, cleanPass) {
        const candidate = this.registeredUsers.find(
            u => (u.login_username || "").toLowerCase() === cleanLogin.toLowerCase()
        );
        if (!candidate || !candidate._local_secret_hash) return null;

        const inputHash = await this.hashPasswordClientFallback(cleanPass);
        if (candidate._local_secret_hash !== inputHash) {
            return null;
        }

        candidate.login_count = (candidate.login_count || 1) + 1;
        candidate.last_login_at = new Date().toISOString();

        this.currentUser = {
            ...candidate,
            registration_status: "full",
            onboarding_completed: true
        };
        delete this.currentUser._local_secret_hash;

        this.saveUser();
        this.loadUserHistoryFromStorage();
        this.loadUserNotificationsFromStorage();
        this.rebuildLocalFriendsState();
        return this.currentUser;
    },

    /* ==========================================================================
       4. DO'STLAR TIZIMI (QIDIRISH, TAKLIF YUBORISH, QABUL QILISH, O'CHIRISH)
       ========================================================================== */
    rebuildLocalFriendsState() {
        if (!this.currentUser) {
            this.friendsList = [];
            this.incomingFriendRequests = [];
            this.outgoingFriendRequests = [];
            return;
        }
        const uid = this.currentUser.id;
        const accepted = [];
        const incoming = [];
        const outgoing = [];

        this.localFriendships.forEach(f => {
            if (f.requester_id !== uid && f.addressee_id !== uid) return;
            const otherId = f.requester_id === uid ? f.addressee_id : f.requester_id;
            const otherUser = this.registeredUsers.find(u => u.id === otherId) || {
                id: otherId,
                nickname: f.other_nickname || "Foydalanuvchi",
                avatar_url: f.other_avatar_url || null,
                role: f.other_role || "user",
                special_frame: f.other_frame || "none",
                user_status: "Talaba",
                institution: ""
            };
            const item = {
                friendship_id: f.id,
                user_id: otherUser.id,
                nickname: otherUser.nickname,
                first_name: otherUser.first_name || otherUser.nickname,
                avatar_url: otherUser.avatar_url || null,
                role: otherUser.role || "user",
                special_frame: otherUser.special_frame || "none",
                user_status: otherUser.user_status || "Talaba",
                institution: otherUser.institution || "",
                created_at: f.created_at
            };
            if (f.status === "accepted") {
                accepted.push(item);
            } else if (f.status === "pending") {
                if (f.addressee_id === uid) incoming.push(item);
                else outgoing.push(item);
            }
        });

        this.friendsList = accepted;
        this.incomingFriendRequests = incoming;
        this.outgoingFriendRequests = outgoing;
    },

    getFriendshipStatusWith(targetUserId) {
        if (!this.currentUser || !targetUserId || targetUserId === this.currentUser.id) return "self";
        if (this.friendsList.some(f => f.user_id === targetUserId)) return "friends";
        if (this.outgoingFriendRequests.some(f => f.user_id === targetUserId)) return "pending_sent";
        if (this.incomingFriendRequests.some(f => f.user_id === targetUserId)) return "pending_received";
        return "none";
    },

    async fetchMyFriendsAndRequests() {
        if (!this.currentUser) return { friends: [], incoming: [], outgoing: [] };

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("get_my_friends_and_requests", {
                    p_user_id: this.currentUser.id
                });
                if (!error && data) {
                    this.isSqlSchemaReadyOnServer = true;
                    this.friendsList = Array.isArray(data.friends) ? data.friends : [];
                    this.incomingFriendRequests = Array.isArray(data.incoming) ? data.incoming : [];
                    this.outgoingFriendRequests = Array.isArray(data.outgoing) ? data.outgoing : [];
                    return data;
                }
            } catch (e) {}
        }

        this.rebuildLocalFriendsState();
        return {
            friends: this.friendsList,
            incoming: this.incomingFriendRequests,
            outgoing: this.outgoingFriendRequests
        };
    },

    sortUsersByLastSeenDesc(usersList = []) {
        if (!Array.isArray(usersList)) return [];
        const nowMs = Date.now() + (this.serverClockOffsetMs || 0);
        const thresholdSec = (typeof ATEST_CONFIG !== "undefined" && ATEST_CONFIG.ONLINE_THRESHOLD_SECONDS) || 150;
        return [...usersList].sort((a, b) => {
            const getRefMs = (u) => {
                if (!u) return 0;
                if (typeof u.seconds_since_seen === "number" && u.seconds_since_seen >= 0) {
                    return nowMs - (u.seconds_since_seen * 1000);
                }
                const iso = u.last_seen_at || u.last_login_at || u.updated_at || u.created_at;
                const ms = iso ? new Date(iso).getTime() : 0;
                return isNaN(ms) ? 0 : ms;
            };
            const msA = getRefMs(a);
            const msB = getRefMs(b);
            const onA = Boolean(a && a.is_online_now) || (msA > 0 && ((nowMs - msA) / 1000) <= thresholdSec);
            const onB = Boolean(b && b.is_online_now) || (msB > 0 && ((nowMs - msB) / 1000) <= thresholdSec);
            if (onA !== onB) return onA ? -1 : 1;
            if (msB !== msA) return msB - msA;
            return String((a && a.nickname) || "").localeCompare(String((b && b.nickname) || ""));
        });
    },

    async searchUsersByNickname(queryStr = "") {
        if (!this.currentUser) return [];
        const cleanQ = String(queryStr || "").trim().toLowerCase();

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("search_users_by_nickname", {
                    p_query: cleanQ,
                    p_user_id: this.currentUser.id
                });
                if (!error && Array.isArray(data) && data.length > 0) {
                    return this.sortUsersByLastSeenDesc(data);
                }
            } catch (e) {}
        }

        // Lokal registr keshidan qidirish (8.2-bo'lim: last_seen bo'yicha saralangan holda)
        this.syncCurrentUserToRegistry();
        const filtered = this.registeredUsers
            .filter(u => u.id !== this.currentUser.id && (
                !cleanQ ||
                (u.nickname || "").toLowerCase().includes(cleanQ) ||
                (u.first_name || "").toLowerCase().includes(cleanQ) ||
                (u.last_name || "").toLowerCase().includes(cleanQ) ||
                (u.login_username || "").toLowerCase().includes(cleanQ)
            ))
            .map(u => {
                const lastSeenIso = u.last_seen_at || u.last_login_at || u.updated_at || u.created_at || null;
                return {
                    id: u.id,
                    nickname: u.nickname,
                    first_name: u.first_name || u.nickname,
                    last_name: u.last_name || "",
                    full_name: [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.nickname,
                    avatar_url: u.avatar_url || null,
                    role: u.role || "user",
                    special_frame: u.special_frame || "none",
                    user_status: u.user_status || "Talaba",
                    institution: u.institution || "",
                    participated_tests_count: u.participated_tests_count || 0,
                    created_quizzes_count: u.created_quizzes_count || 0,
                    total_score_earned: u.total_score_earned || 0,
                    last_seen_at: lastSeenIso,
                    friendship_status: this.getFriendshipStatusWith(u.id)
                };
            });
        return this.sortUsersByLastSeenDesc(filtered).slice(0, 30);
    },

    async fetchPublicUserProfile(targetUserId) {
        if (!targetUserId) throw new Error("Foydalanuvchi ID ko'rsatilmadi!");

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("get_public_user_profile", {
                    p_target_user_id: targetUserId
                });
                if (!error && data && data.id) {
                    return data;
                }
            } catch (e) {}
        }

        let localUser = this.registeredUsers.find(u => u.id === targetUserId);
        if (!localUser && this.activeRoom && Array.isArray(this.activeRoom.participants)) {
            const part = this.activeRoom.participants.find(p => p.user_id === targetUserId);
            if (part) {
                localUser = {
                    id: part.user_id,
                    nickname: part.nickname,
                    first_name: part.first_name || part.nickname,
                    avatar_url: part.avatar_url || null,
                    role: part.role || "user",
                    special_frame: part.special_frame || "none",
                    user_status: "Ishtirokchi",
                    institution: "",
                    participated_tests_count: 1,
                    created_quizzes_count: 0,
                    total_score_earned: part.score || 0
                };
            }
        }
        if (!localUser) {
            throw new Error("Foydalanuvchi profili topilmadi!");
        }

        return {
            ...localUser,
            friendship_status: this.getFriendshipStatusWith(localUser.id)
        };
    },

    async sendFriendRequestToUser(targetUserId, targetUserSnapshot = null) {
        if (!this.currentUser) throw new Error("Avval tizimga kiring!");
        if (targetUserId === this.currentUser.id) {
            throw new Error("O'zingizga do'stlik taklifi yubora olmaysiz!");
        }

        const currentRel = this.getFriendshipStatusWith(targetUserId);
        if (currentRel === "friends") {
            throw new Error("Siz ushbu foydalanuvchi bilan allaqachon do'stsiz!");
        }
        if (currentRel === "pending_sent") {
            throw new Error("Do'stlik taklifi allaqachon yuborilgan!");
        }

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("send_friend_request", {
                    p_target_user_id: targetUserId,
                    p_user_id: this.currentUser.id
                });
                if (!error && data) {
                    await this.fetchMyFriendsAndRequests();
                    return data;
                } else if (error && !String(error.message).includes("Could not find")) {
                    throw new Error(error.message);
                }
            } catch (e) {
                if (e.message && !e.message.includes("Failed to fetch") && !e.message.includes("Could not find")) {
                    throw e;
                }
            }
        }

        // Lokal / Mock Adapter (SQL ishga tushirilishidan oldin ham VS Code'da sinash uchun)
        let fRec = this.localFriendships.find(
            f => (f.requester_id === this.currentUser.id && f.addressee_id === targetUserId) ||
                 (f.requester_id === targetUserId && f.addressee_id === this.currentUser.id)
        );
        if (!fRec) {
            fRec = {
                id: "fr_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
                requester_id: this.currentUser.id,
                addressee_id: targetUserId,
                other_nickname: targetUserSnapshot ? targetUserSnapshot.nickname : "Foydalanuvchi",
                other_avatar_url: targetUserSnapshot ? targetUserSnapshot.avatar_url : null,
                other_role: targetUserSnapshot ? targetUserSnapshot.role : "user",
                other_frame: targetUserSnapshot ? targetUserSnapshot.special_frame : "none",
                status: "pending",
                created_at: new Date().toISOString()
            };
            this.localFriendships.unshift(fRec);
        } else {
            fRec.status = fRec.addressee_id === this.currentUser.id ? "accepted" : "pending";
        }
        localStorage.setItem("atest_local_friendships_v5", JSON.stringify(this.localFriendships));
        this.rebuildLocalFriendsState();

        this.pushLocalNotificationToUser(targetUserId, {
            notif_type: "friend_request",
            title: "Yangi do‘stlik taklifi",
            body_text: `${this.currentUser.nickname} sizni do‘stlikka taklif qildi.`,
            reference_id: fRec.id,
            payload: { friendship_id: fRec.id, action_status: "pending" }
        });

        return { status: fRec.status, friendship: fRec };
    },

    async respondToFriendRequest(friendshipId, accept = true) {
        if (!this.currentUser) throw new Error("Avval tizimga kiring!");
        const newStatus = accept ? "accepted" : "declined";

        this.initSupabaseClient();
        if (this.supabaseClient && !String(friendshipId).startsWith("fr_")) {
            try {
                const { data, error } = await this.supabaseClient.rpc("respond_friend_request", {
                    p_friendship_id: friendshipId,
                    p_accept: Boolean(accept),
                    p_user_id: this.currentUser.id
                });
                if (!error && data) {
                    await this.fetchMyFriendsAndRequests();
                    await this.fetchMyNotifications();
                    return data;
                }
            } catch (e) {}
        }

        const idx = this.localFriendships.findIndex(f => f.id === friendshipId);
        let requesterId = null;
        if (idx !== -1) {
            this.localFriendships[idx].status = newStatus;
            requesterId = this.localFriendships[idx].requester_id;
            localStorage.setItem("atest_local_friendships_v5", JSON.stringify(this.localFriendships));
        }

        this.notifications.forEach(n => {
            if (n.reference_id === friendshipId || (n.payload && n.payload.friendship_id === friendshipId)) {
                n.is_read = true;
                n.payload = { ...(n.payload || {}), action_status: newStatus };
            }
        });
        this.saveUserNotificationsToStorage();
        this.rebuildLocalFriendsState();

        if (accept && requesterId) {
            this.pushLocalNotificationToUser(requesterId, {
                notif_type: "friend_accepted",
                title: "Do‘stlik qabul qilindi!",
                body_text: `${this.currentUser.nickname} sizning do‘stlik taklifingizni qabul qildi.`,
                reference_id: friendshipId,
                payload: { friendship_id: friendshipId, action_status: "accepted" }
            });
        }

        return { status: newStatus };
    },

    async removeFriendByUserId(friendUserId) {
        if (!this.currentUser) return false;

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                await this.supabaseClient.rpc("remove_friend", {
                    p_friend_user_id: friendUserId,
                    p_user_id: this.currentUser.id
                });
            } catch (e) {}
        }

        this.localFriendships = this.localFriendships.filter(
            f => !((f.requester_id === this.currentUser.id && f.addressee_id === friendUserId) ||
                   (f.requester_id === friendUserId && f.addressee_id === this.currentUser.id))
        );
        localStorage.setItem("atest_local_friendships_v5", JSON.stringify(this.localFriendships));
        await this.fetchMyFriendsAndRequests();
        return true;
    },

    /* ==========================================================================
       5. ONLINE TESTGA DO'STLARNI TAKLIF QILISH (KOD KIRITMASDAN QO'SHILISH!)
       ========================================================================== */
    async sendTestInvitationToFriend(friendUserId) {
        if (!this.currentUser) throw new Error("Avval tizimga kiring!");
        const room = this.activeRoom;
        if (!room || room.status !== "LOBBY") {
            throw new Error("Online test xonasi hozir faol (kutish) holatida emas!");
        }

        this.initSupabaseClient();
        if (this.supabaseClient && !String(room.id).startsWith("room_")) {
            try {
                const { data, error } = await this.supabaseClient.rpc("send_test_invitation", {
                    p_room_id: room.id,
                    p_friend_user_id: friendUserId,
                    p_user_id: this.currentUser.id
                });
                if (!error && data) {
                    return data;
                } else if (error && !String(error.message).includes("Could not find")) {
                    throw new Error(error.message);
                }
            } catch (e) {
                if (e.message && !e.message.includes("Failed to fetch") && !e.message.includes("Could not find")) {
                    throw e;
                }
            }
        }

        // Lokal / BroadcastChannel taklifi
        const invId = "tinv_" + Date.now();
        this.pushLocalNotificationToUser(friendUserId, {
            notif_type: "test_invite",
            title: "Online testga taklif!",
            body_text: `${this.currentUser.nickname} sizni "${room.quiz_title}" testiga taklif qildi.`,
            reference_id: invId,
            payload: {
                invitation_id: invId,
                room_id: room.id,
                pin_code: room.pin_code,
                quiz_title: room.quiz_title,
                action_status: "pending"
            }
        });
        return { id: invId, room_id: room.id, pin_code: room.pin_code };
    },

    async respondToTestInvitation(invitationId, roomId, pinCode, accept = true) {
        if (!this.currentUser) throw new Error("Avval tizimga kiring!");

        // Bildirishnomadagi holatni yangilash
        this.notifications.forEach(n => {
            if (n.reference_id === invitationId || (n.payload && (n.payload.invitation_id === invitationId || n.payload.room_id === roomId))) {
                n.is_read = true;
                n.payload = { ...(n.payload || {}), action_status: accept ? "accepted" : "declined" };
            }
        });
        this.saveUserNotificationsToStorage();

        this.initSupabaseClient();
        if (this.supabaseClient && roomId && !String(roomId).startsWith("room_")) {
            try {
                const { data, error } = await this.supabaseClient.rpc("respond_test_invitation", {
                    p_invitation_id: invitationId && !String(invitationId).startsWith("tinv_") ? invitationId : null,
                    p_room_id: roomId,
                    p_accept: Boolean(accept),
                    p_user_id: this.currentUser.id
                });
                if (error && !String(error.message).includes("Could not find")) {
                    throw new Error(error.message);
                }
                if (data) {
                    return data;
                }
            } catch (e) {
                if (e.message && !e.message.includes("Failed to fetch") && !e.message.includes("Could not find")) {
                    throw e;
                }
            }
        }

        if (!accept) {
            return { status: "declined" };
        }

        // Agar faol xona mavjud bo'lsa, PIN kodini tekshirib, kod kiritmasdan bevosita qo'shamiz
        if (this.activeRoom && (this.activeRoom.id === roomId || this.activeRoom.pin_code === pinCode)) {
            if (this.activeRoom.status !== "LOBBY" || !this.isRoomStillValid(this.activeRoom)) {
                throw new Error("Ushbu online test xonasi allaqachon yopilgan yoki test boshlangan!");
            }
            return { status: "accepted", pin_code: this.activeRoom.pin_code, room_id: this.activeRoom.id };
        }

        if (pinCode) {
            return { status: "accepted", pin_code: pinCode, room_id: roomId };
        }

        throw new Error("Ushbu online test xonasi allaqachon yopilgan!");
    },

    /* ==========================================================================
       6. BILDIRISHNOMALAR VA TO'LIQ REALTIME SINXRONIZATSIYA TIZIMI
       ========================================================================== */
    subscribeGlobalRealtime() {
        this.initSupabaseClient();
        if (!this.supabaseClient) return;
        if (this.globalAdsRealtimeChannel) return;

        try {
            this.globalAdsRealtimeChannel = this.supabaseClient
                .channel("atest_global_ads_sync")
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "advertisements" },
                    (payload) => {
                        clearTimeout(this._adsSyncTimeout);
                        if (payload && payload.eventType === "DELETE" && payload.old && payload.old.id) {
                            const delId = payload.old.id;
                            this.advertisements = this.advertisements.filter(a => a.id !== delId);
                            if (this.activeHomeAd && this.activeHomeAd.id === delId) {
                                this.activeHomeAd = null;
                            }
                            this.removeAdNotificationsByAdId(delId);
                            this.saveAdsToLocal();
                        }
                        this._adsSyncTimeout = setTimeout(async () => {
                            await this.fetchActiveHomeAdFromServer();
                            if (typeof AtestApp !== "undefined") {
                                AtestApp.renderHomeAdBanner();
                                AtestApp.renderHeaderNotificationBadge();
                                if (AtestApp.currentTab === "ads-history" && this.currentUser && this.currentUser.role === "admin") {
                                    AtestApp.renderAdsHistorySection();
                                }
                            }
                        }, 120);
                    }
                )
                .subscribe();
        } catch (e) {}
    },

    unsubscribeGlobalRealtime() {
        if (this.globalAdsRealtimeChannel && this.supabaseClient) {
            try {
                this.supabaseClient.removeChannel(this.globalAdsRealtimeChannel);
            } catch (e) {}
            this.globalAdsRealtimeChannel = null;
        }
    },

    removeAdNotificationsByAdId(adId) {
        if (!adId) return;
        const adNotifId = `notif_ad_${adId}`;
        const beforeLen = this.notifications.length;
        this.notifications = this.notifications.filter(
            n => n.id !== adNotifId && n.reference_id !== adId
        );
        if (this.notifications.length !== beforeLen) {
            this.saveUserNotificationsToStorage();
        }
    },

    subscribeUserNotificationsRealtime() {
        this.unsubscribeUserNotificationsRealtime();
        this.initSupabaseClient();
        if (!this.supabaseClient || !this.currentUser) return;

        const uid = this.currentUser.id;
        const triggerDebouncedNotifSync = () => {
            clearTimeout(this._notifSyncTimeout);
            this._notifSyncTimeout = setTimeout(() => {
                this.fetchMyNotifications(true);
            }, 120);
        };

        try {
            this.notifRealtimeChannel = this.supabaseClient
                .channel(`atest_user_live_${uid}`)
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${uid}` },
                    (payload) => {
                        const row = (payload && (payload.new || payload.old)) || {};
                        if (row.user_id && row.user_id !== uid) return;
                        triggerDebouncedNotifSync();
                    }
                )
                .on(
                    "postgres_changes",
                    { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${uid}` },
                    (payload) => {
                        if (payload && payload.new && payload.new.id === uid && this.currentUser && this.currentUser.id === uid) {
                            const updated = payload.new;
                            const isAdm = this.currentUser.role === "admin";
                            this.currentUser = this.normalizeUserObject({
                                ...this.currentUser,
                                ...updated,
                                id: uid,
                                role: isAdm ? "admin" : (updated.role || "user"),
                                special_frame: isAdm ? "none" : (updated.special_frame || "none")
                            });
                            this.saveUser();
                            if (typeof AtestApp !== "undefined") {
                                AtestApp.renderHeaderUser();
                                AtestApp.checkAndShowBlockedOverlay();
                                if (AtestApp.currentTab === "profile") {
                                    AtestApp.renderProfile();
                                }
                            }
                        }
                    }
                )
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "gifts", filter: `receiver_id=eq.${uid}` },
                    async (payload) => {
                        const row = (payload && (payload.new || payload.old)) || {};
                        if (row.receiver_id && row.receiver_id !== uid) return;
                        await this.ensureCurrentUserSyncedToServer();
                        triggerDebouncedNotifSync();
                        if (typeof AtestApp !== "undefined") {
                            AtestApp.renderHeaderUser();
                            if (AtestApp.currentTab === "profile") {
                                AtestApp.renderProfile();
                            }
                        }
                    }
                )
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "friendships" },
                    async (payload) => {
                        const row = (payload && (payload.new || payload.old)) || {};
                        if (!row.requester_id || row.requester_id === uid || row.addressee_id === uid) {
                            await this.fetchMyFriendsAndRequests();
                            if (typeof AtestApp !== "undefined" && AtestApp.currentTab === "profile") {
                                AtestApp.renderProfileFriendsSection();
                            }
                        }
                    }
                )
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "test_invitations", filter: `receiver_id=eq.${uid}` },
                    () => {
                        triggerDebouncedNotifSync();
                    }
                )
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "block_appeals", filter: `user_id=eq.${uid}` },
                    async () => {
                        await this.fetchCurrentUserBlockAndAppeals();
                        if (typeof AtestApp !== "undefined") {
                            AtestApp.onAppealsUpdated();
                        }
                    }
                )
                .subscribe();
        } catch (e) {}
    },

    unsubscribeUserNotificationsRealtime() {
        if (this.notifRealtimeChannel && this.supabaseClient) {
            try {
                this.supabaseClient.removeChannel(this.notifRealtimeChannel);
            } catch (e) {}
            this.notifRealtimeChannel = null;
        }
    },

    subscribeAdminRealtime() {
        this.unsubscribeAdminRealtime();
        this.initSupabaseClient();
        if (!this.supabaseClient || !this.currentUser || this.currentUser.role !== "admin") return;

        const triggerDebouncedAdminRefresh = () => {
            clearTimeout(this._adminSyncTimeout);
            this._adminSyncTimeout = setTimeout(() => {
                if (typeof AtestApp !== "undefined") {
                    if (AtestApp.currentTab === "users") {
                        AtestApp.renderAdminUsersSection();
                    }
                    AtestApp.renderNavigationByRole();
                }
            }, 180);
        };

        try {
            this.adminRealtimeChannel = this.supabaseClient
                .channel("atest_admin_live_sync")
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "profiles" },
                    () => {
                        triggerDebouncedAdminRefresh();
                    }
                )
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "block_appeals" },
                    () => {
                        triggerDebouncedAdminRefresh();
                    }
                )
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "support_tickets" },
                    () => {
                        AtestState.fetchSupportTickets("all").then(() => {
                            if (typeof AtestApp !== "undefined") {
                                AtestApp.renderNavigationByRole();
                                if (AtestApp.currentTab === "support") {
                                    AtestApp.renderSupportSection(false);
                                }
                            }
                        });
                    }
                )
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "support_messages" },
                    () => {
                        AtestState.fetchSupportTickets("all").then(() => {
                            if (typeof AtestApp !== "undefined" && AtestApp.currentTab === "support") {
                                AtestApp.renderSupportSection(false);
                            }
                        });
                    }
                )
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "gifts" },
                    () => {
                        triggerDebouncedAdminRefresh();
                    }
                )
                .subscribe();
        } catch (e) {
            console.warn("[ATest Realtime] Admin realtime obunasida xato:", e);
        }
    },

    unsubscribeAdminRealtime() {
        if (this.adminRealtimeChannel && this.supabaseClient) {
            try {
                this.supabaseClient.removeChannel(this.adminRealtimeChannel);
            } catch (e) {}
            this.adminRealtimeChannel = null;
        }
    },

    async fetchMyNotifications(triggerPopupForNew = true) {
        if (!this.currentUser) return [];

        this.loadUserNotificationsFromStorage();

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                let { data, error } = await this.supabaseClient.rpc("get_my_notifications", {
                    p_limit: 50,
                    p_user_id: this.currentUser.id
                });
                if (error && String(error.message || "").includes("Could not find")) {
                    const retry = await this.supabaseClient.rpc("get_my_notifications", {
                        p_limit: 50
                    });
                    data = retry.data;
                    error = retry.error;
                }
                if (!error && data && Array.isArray(data.notifications)) {
                    const localOnly = this.notifications.filter(n => String(n.id).startsWith("notif_"));
                    const mergedMap = new Map();
                    [...data.notifications, ...localOnly].forEach(item => {
                        if (item && item.id) mergedMap.set(item.id, item);
                    });
                    this.notifications = Array.from(mergedMap.values()).sort(
                        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
                    );
                    if (this.currentUser && this.currentUser.role !== "admin") {
                        const latestGift = this.notifications.find(n => n.notif_type === "gift_frame" && n.payload && n.payload.frame_id);
                        if (latestGift && (!this.currentUser.special_frame || this.currentUser.special_frame === "none")) {
                            this.currentUser.special_frame = latestGift.payload.frame_id;
                            this.saveUser();
                        }
                    }
                    this.saveUserNotificationsToStorage();
                }
            } catch (e) {}
        }

        // MUHIM: Admin o'z profilida o'zi joylashtirgan reklamani ko'rmaydi!
        // Faqat oddiy foydalanuvchilar uchun yangi faol reklama bildirishnomasi ko'rsatiladi.
        if (this.currentUser.role !== "admin" && this.activeHomeAd && this.activeHomeAd.id) {
            const adNotifId = `notif_ad_${this.activeHomeAd.id}`;
            const wasDismissedByUser = localStorage.getItem(`atest_dismissed_ad_notif_${this.currentUser.id}_${this.activeHomeAd.id}`) === '1';
            const alreadyInList = wasDismissedByUser || this.notifications.some(n => n.id === adNotifId || n.reference_id === this.activeHomeAd.id);
            if (!alreadyInList) {
                const adNotif = {
                    id: adNotifId,
                    user_id: this.currentUser.id,
                    sender_id: this.activeHomeAd.author_id || null,
                    sender_nickname: "ALIMARDON",
                    sender_avatar_url: null,
                    sender_role: "admin",
                    sender_frame: "none",
                    notif_type: "admin_ad",
                    title: this.activeHomeAd.title,
                    body_text: this.activeHomeAd.content_text,
                    reference_id: !String(this.activeHomeAd.id).startsWith("ad_") ? this.activeHomeAd.id : null,
                    payload: {
                        image_url: this.activeHomeAd.image_url || null,
                        link_url: this.activeHomeAd.link_url || null
                    },
                    is_read: false,
                    created_at: this.activeHomeAd.created_at || new Date().toISOString()
                };
                this.notifications.unshift(adNotif);
                this.saveUserNotificationsToStorage();
            }
        } else if (this.currentUser.role === "admin" || !this.activeHomeAd) {
            // Admin profilida yoki faol reklama o'chirilganda reklama bildirishnomalarini tozalaymiz
            const activeAdId = this.activeHomeAd ? this.activeHomeAd.id : null;
            this.notifications = this.notifications.filter(n => {
                if (n.notif_type !== "admin_ad") return true;
                if (this.currentUser.role === "admin") return false;
                return activeAdId && (n.id === `notif_ad_${activeAdId}` || n.reference_id === activeAdId);
            });
            this.saveUserNotificationsToStorage();
        }

        this.unreadNotificationsCount = this.notifications.filter(n => !n.is_read).length;

        if (triggerPopupForNew && typeof AtestApp !== "undefined") {
            const unshownUnread = this.notifications.filter(
                n => !n.is_read && !this.shownPopupNotifIds.has(n.id)
            );
            unshownUnread.slice(0, 3).reverse().forEach(n => {
                this.shownPopupNotifIds.add(n.id);
                AtestApp.showFloating3DNotification(n);
            });
            if (unshownUnread.length > 0) {
                this.saveUserNotificationsToStorage();
            }
            AtestApp.renderHeaderNotificationBadge();
        }

        return this.notifications;
    },

    async markNotificationsAsRead(notificationId = null) {
        if (!this.currentUser) return;

        if (notificationId) {
            this.notifications.forEach(n => {
                if (n.id === notificationId) n.is_read = true;
            });
        } else {
            this.notifications.forEach(n => {
                n.is_read = true;
            });
        }
        this.saveUserNotificationsToStorage();

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                await this.supabaseClient.rpc("mark_notifications_read", {
                    p_notification_id: notificationId && !String(notificationId).startsWith("notif_") ? notificationId : null,
                    p_user_id: this.currentUser.id
                });
            } catch (e) {}
        }
    },

    /**
     * 7.4-BO'LIM TALABI: Foydalanuvchining barcha bildirishnomalarini o'chirish
     * Faqat joriy foydalanuvchining o'z bildirishnomalariga ta'sir qiladi!
     */
    async deleteAllMyNotifications() {
        if (!this.currentUser) return false;
        const uid = this.currentUser.id;

        // Agar faol reklama bo'lsa, u qayta chiqib qolmasligi uchun shownPopupNotifIds va dismissedAdIds da belgilaymiz
        if (this.activeHomeAd && this.activeHomeAd.id) {
            try {
                localStorage.setItem(`atest_dismissed_ad_notif_${uid}_${this.activeHomeAd.id}`, "1");
            } catch (e) {}
        }

        this.notifications = [];
        this.unreadNotificationsCount = 0;
        this.saveUserNotificationsToStorage(uid);

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { error } = await this.supabaseClient.rpc("delete_all_my_notifications", {
                    p_user_id: uid
                });
                if (error && String(error.message || "").includes("Could not find")) {
                    await this.supabaseClient
                        .from("notifications")
                        .delete()
                        .eq("user_id", uid);
                }
            } catch (e) {}
        }
        return true;
    },

    /* ==========================================================================
       7.2 VA 8.1-BO'LIMLAR: ADMIN XABARI YUBORISH VA MAXSUS HOSHIYA SOVG'A QILISH
       ========================================================================== */
    async adminSendDirectMessageToUser(targetUserId, messageText) {
        if (!this.currentUser || this.currentUser.role !== "admin") {
            throw new Error("Faqat sayt yaratuvchisi (Admin) xabar yubora oladi!");
        }
        if (targetUserId === this.currentUser.id) {
            throw new Error("Admin o'ziga xabar yubora olmaydi!");
        }
        const cleanMsg = String(messageText || "").trim();
        if (!cleanMsg) throw new Error("Iltimos, xabar matnini yozing!");

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("admin_send_message_to_user", {
                    p_target_user_id: targetUserId,
                    p_message_text: cleanMsg
                });
                if (error && !String(error.message || "").includes("Could not find")) {
                    throw new Error(error.message);
                }
                if (!error && data) {
                    this.pushLocalNotificationToUser(targetUserId, data);
                    return data;
                }
            } catch (e) {
                if (e.message && !e.message.includes("Failed to fetch") && !e.message.includes("Could not find")) {
                    throw e;
                }
            }
        }

        return this.pushLocalNotificationToUser(targetUserId, {
            sender_id: this.currentUser.id,
            sender_nickname: "ALIMARDON",
            sender_role: "admin",
            sender_frame: "none",
            notif_type: "admin_message",
            title: "Sayt Yaratuvchisi (ALIMARDON) xabari",
            body_text: cleanMsg,
            payload: { from_creator: true }
        });
    },

    async adminGiftSpecialFrameToUser(targetUserId, frameId) {
        if (!this.currentUser || this.currentUser.role !== "admin") {
            throw new Error("Faqat sayt yaratuvchisi (Admin) maxsus hoshiya sovg'a qila oladi!");
        }
        if (!targetUserId || targetUserId === this.currentUser.id) {
            throw new Error("Admin o'ziga o'zi sovg'a yubora olmaydi!");
        }
        const targetInRegistry = this.registeredUsers.find(u => u.id === targetUserId);
        if (targetInRegistry && targetInRegistry.role === "admin") {
            throw new Error("Admin profiliga sovg'a ramkasi o'rnatilmaydi!");
        }

        const cleanFrame = String(frameId || "none").trim();
        const frameConfig = (ATEST_CONFIG.GIFT_FRAMES && ATEST_CONFIG.GIFT_FRAMES[cleanFrame]) || ATEST_CONFIG.GIFT_FRAMES.none;

        this.initSupabaseClient();
        if (this.supabaseClient) {
            const { error } = await this.supabaseClient.rpc("admin_set_user_special_frame", {
                p_target_user_id: targetUserId,
                p_frame_id: cleanFrame,
                p_frame_label: frameConfig.name
            });
            if (error && !String(error.message || "").includes("Could not find")) {
                throw new Error(error.message || "Sovg'ani bazaga saqlashda xatolik!");
            }
        }

        const idx = this.registeredUsers.findIndex(u => u.id === targetUserId);
        if (idx !== -1) {
            this.registeredUsers[idx].special_frame = cleanFrame;
            localStorage.setItem("atest_registered_users", JSON.stringify(this.registeredUsers));
            if (this.channel) {
                this.channel.postMessage({ type: "USERS_UPDATED" });
            }
        }

        if (cleanFrame !== "none") {
            this.pushLocalNotificationToUser(targetUserId, {
                sender_id: this.currentUser.id,
                sender_nickname: "ALIMARDON",
                sender_role: "admin",
                sender_frame: "none",
                notif_type: "gift_frame",
                title: "Maxsus Profil Ramkasi Sovg‘a Qilindi!",
                body_text: `Sayt yaratuvchisi ALIMARDON sizga "${frameConfig.name}" maxsus profil ramkasini sovg‘a qildi!`,
                payload: {
                    frame_id: cleanFrame,
                    frame_label: frameConfig.name,
                    sender_id: this.currentUser.id,
                    receiver_id: targetUserId
                }
            });
        }

        return true;
    },

    /* ==========================================================================
       RASM OPTIMALLASHTIRISH VA SUPABASE STORAGE BOSHQARUVI (AVATARS & ADS)
       ========================================================================== */
    async optimizeImageFile(fileOrBlob, maxDim = 600, quality = 0.82) {
        return new Promise((resolve, reject) => {
            if (!fileOrBlob || !fileOrBlob.type || !fileOrBlob.type.startsWith("image/")) {
                reject(new Error("Iltimos, to'g'ri rasm faylini (JPG, PNG, WEBP) tanlang!"));
                return;
            }
            const reader = new FileReader();
            reader.onerror = () => reject(new Error("Rasm faylini o'qishda xatolik yuz berdi!"));
            reader.onload = (ev) => {
                const img = new Image();
                img.onerror = () => reject(new Error("Rasm formati qo'llab-quvvatlanmaydi!"));
                img.onload = () => {
                    let width = img.width;
                    let height = img.height;
                    if (width > maxDim || height > maxDim) {
                        if (width >= height) {
                            height = Math.round((height * maxDim) / width);
                            width = maxDim;
                        } else {
                            width = Math.round((width * maxDim) / height);
                            height = maxDim;
                        }
                    }
                    const canvas = document.createElement("canvas");
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext("2d");
                    ctx.drawImage(img, 0, 0, width, height);

                    let mime = "image/webp";
                    let dataUrl = canvas.toDataURL(mime, quality);
                    if (!dataUrl.startsWith("data:image/webp")) {
                        mime = "image/jpeg";
                        dataUrl = canvas.toDataURL(mime, quality);
                    }

                    canvas.toBlob((blob) => {
                        resolve({
                            blob: blob || fileOrBlob,
                            dataUrl: dataUrl,
                            mimeType: mime,
                            ext: mime === "image/webp" ? "webp" : "jpg",
                            width,
                            height
                        });
                    }, mime, quality);
                };
                img.src = ev.target.result;
            };
            reader.readAsDataURL(fileOrBlob);
        });
    },

    async removeFileFromSupabaseStorage(bucketName, storagePath) {
        if (!storagePath || !this.supabaseClient) return;
        try {
            await this.supabaseClient.storage.from(bucketName).remove([storagePath]);
        } catch (e) {}
    },

    async uploadAndReplaceProfileAvatar(fileOrBlob) {
        if (!this.currentUser) throw new Error("Avval tizimga kiring!");

        const optimized = await this.optimizeImageFile(
            fileOrBlob,
            ATEST_CONFIG.AVATAR_MAX_DIMENSION || 360,
            ATEST_CONFIG.AVATAR_QUALITY || 0.84
        );

        const uid = this.currentUser.id;
        const oldStoragePath = this.currentUser.avatar_storage_path || null;
        let finalAvatarUrl = optimized.dataUrl;
        let newStoragePath = null;

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const bucket = ATEST_CONFIG.STORAGE_BUCKET_AVATARS || "avatars";
                const fileName = `${uid}/avatar_${Date.now()}.${optimized.ext}`;
                const { error: upErr } = await this.supabaseClient.storage
                    .from(bucket)
                    .upload(fileName, optimized.blob, {
                        contentType: optimized.mimeType,
                        upsert: true
                    });

                if (!upErr) {
                    const { data: pubData } = this.supabaseClient.storage.from(bucket).getPublicUrl(fileName);
                    if (pubData && pubData.publicUrl) {
                        finalAvatarUrl = pubData.publicUrl;
                        newStoragePath = fileName;
                    }
                }

                if (oldStoragePath && oldStoragePath !== newStoragePath) {
                    await this.removeFileFromSupabaseStorage(bucket, oldStoragePath);
                }

                await this.supabaseClient.rpc("update_profile_avatar", {
                    p_avatar_url: finalAvatarUrl,
                    p_storage_path: newStoragePath,
                    p_user_id: uid
                });
            } catch (e) {}
        }

        this.currentUser.avatar_url = finalAvatarUrl;
        this.currentUser.avatar_storage_path = newStoragePath;
        this.saveUser();
        return finalAvatarUrl;
    },

    async deleteProfileAvatar() {
        if (!this.currentUser) return;
        const oldPath = this.currentUser.avatar_storage_path;

        this.initSupabaseClient();
        if (this.supabaseClient) {
            if (oldPath) {
                await this.removeFileFromSupabaseStorage(
                    ATEST_CONFIG.STORAGE_BUCKET_AVATARS || "avatars",
                    oldPath
                );
            }
            try {
                await this.supabaseClient.rpc("update_profile_avatar", {
                    p_avatar_url: null,
                    p_storage_path: null,
                    p_user_id: this.currentUser.id
                });
            } catch (e) {}
        }

        this.currentUser.avatar_url = null;
        this.currentUser.avatar_storage_path = null;
        this.saveUser();
    },

    /* ==========================================================================
       FOYDALANUVCHINI BLOKLASH VA SHIKOYATLAR BOSHQARUVI
       ========================================================================== */
    async adminBlockUserOnServer(targetUserId, reason, durationMinutes) {
        if (!this.currentUser || this.currentUser.role !== "admin") {
            throw new Error("Faqat administrator foydalanuvchini bloklay oladi!");
        }
        const cleanReason = String(reason || "").trim();
        if (!cleanReason) {
            throw new Error("Iltimos, bloklash sababini kiriting!");
        }
        const durMins = Math.min(10080, Math.max(30, parseInt(durationMinutes, 10) || 30));
        const nowIso = new Date().toISOString();
        const untilIso = new Date(Date.now() + durMins * 60000).toISOString();

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { error } = await this.supabaseClient.rpc("admin_block_user", {
                    p_target_user_id: targetUserId,
                    p_reason: cleanReason,
                    p_duration_minutes: durMins
                });
                if (error && !String(error.message).includes("Could not find")) {
                    throw new Error(error.message);
                }
            } catch (e) {
                if (e.message && !e.message.includes("Failed to fetch") && !e.message.includes("Could not find")) {
                    throw e;
                }
            }
        }

        const idx = this.registeredUsers.findIndex(u => u.id === targetUserId);
        if (idx !== -1) {
            this.registeredUsers[idx].is_blocked = true;
            this.registeredUsers[idx].blocked_reason = cleanReason;
            this.registeredUsers[idx].blocked_at = nowIso;
            this.registeredUsers[idx].blocked_until = untilIso;
            try {
                localStorage.setItem("atest_registered_users", JSON.stringify(this.registeredUsers));
                if (this.channel) this.channel.postMessage({ type: "USERS_UPDATED" });
            } catch (e) {}
        }

        return {
            user_id: targetUserId,
            is_blocked: true,
            blocked_reason: cleanReason,
            blocked_at: nowIso,
            blocked_until: untilIso
        };
    },

    async adminUnblockUserOnServer(targetUserId) {
        if (!this.currentUser || this.currentUser.role !== "admin") {
            throw new Error("Faqat administrator blokni bekor qila oladi!");
        }

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                await this.supabaseClient.rpc("admin_unblock_user", {
                    p_target_user_id: targetUserId
                });
            } catch (e) {}
        }

        const idx = this.registeredUsers.findIndex(u => u.id === targetUserId);
        if (idx !== -1) {
            this.registeredUsers[idx].is_blocked = false;
            this.registeredUsers[idx].blocked_reason = null;
            this.registeredUsers[idx].blocked_at = null;
            this.registeredUsers[idx].blocked_until = null;
            try {
                localStorage.setItem("atest_registered_users", JSON.stringify(this.registeredUsers));
                if (this.channel) this.channel.postMessage({ type: "USERS_UPDATED" });
            } catch (e) {}
        }

        return true;
    },

    async adminDeleteUserCompletely(targetUserId) {
        if (!this.currentUser || this.currentUser.role !== "admin") {
            throw new Error("Faqat platforma Administratori foydalanuvchini butunlay o‘chira oladi!");
        }
        if (!targetUserId) {
            throw new Error("Foydalanuvchi ID ko‘rsatilmadi!");
        }
        if (targetUserId === this.currentUser.id) {
            throw new Error("Xavfsizlik himoyasi: Administrator o‘z-o‘zini o‘chira olmaydi!");
        }
        const targetRec = this.registeredUsers.find(u => u.id === targetUserId);
        if (targetRec && targetRec.role === "admin") {
            throw new Error("Xavfsizlik himoyasi: Administrator hisobini o‘chirish mumkin emas!");
        }

        let avatarPath = targetRec ? targetRec.avatar_storage_path : null;

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("admin_delete_user_completely", {
                    p_target_user_id: targetUserId
                });
                if (error && !String(error.message || "").includes("Could not find")) {
                    throw new Error(error.message);
                }
                if (data && data.avatar_storage_path) {
                    avatarPath = data.avatar_storage_path;
                }
                if (error && String(error.message || "").includes("Could not find")) {
                    // Fallback direct cleanup if SQL migration was not re-run yet
                    await this.supabaseClient.from("gifts").delete().or(`sender_id.eq.${targetUserId},receiver_id.eq.${targetUserId}`);
                    await this.supabaseClient.from("block_appeals").delete().eq("user_id", targetUserId);
                    await this.supabaseClient.from("user_blocks").delete().eq("user_id", targetUserId);
                    await this.supabaseClient.from("notifications").delete().or(`user_id.eq.${targetUserId},sender_id.eq.${targetUserId}`);
                    await this.supabaseClient.from("test_invitations").delete().or(`sender_id.eq.${targetUserId},receiver_id.eq.${targetUserId}`);
                    await this.supabaseClient.from("friendships").delete().or(`requester_id.eq.${targetUserId},addressee_id.eq.${targetUserId}`);
                    await this.supabaseClient.from("room_participants").delete().eq("user_id", targetUserId);
                    await this.supabaseClient.from("test_history").delete().eq("user_id", targetUserId);
                    await this.supabaseClient.from("rooms").delete().eq("host_id", targetUserId);
                    await this.supabaseClient.from("quizzes").delete().eq("author_id", targetUserId);
                    await this.supabaseClient.from("profiles").delete().eq("id", targetUserId);
                }
            } catch (e) {
                if (e.message && !e.message.includes("Failed to fetch") && !e.message.includes("NetworkError")) {
                    throw e;
                }
            }

            if (avatarPath) {
                await this.removeFileFromSupabaseStorage(
                    ATEST_CONFIG.STORAGE_BUCKET_AVATARS || "avatars",
                    avatarPath
                );
            }
        }

        // Lokal kesh va jadvallardan foydalanuvchiga tegishli barcha yozuvlarni tozalash
        this.registeredUsers = this.registeredUsers.filter(u => u.id !== targetUserId);
        this.userAppeals = this.userAppeals.filter(a => a.user_id !== targetUserId);
        this.localFriendships = this.localFriendships.filter(
            f => f.requester_id !== targetUserId && f.addressee_id !== targetUserId
        );
        this.quizzes = this.quizzes.filter(q => q.author_id !== targetUserId);

        try {
            localStorage.setItem("atest_registered_users", JSON.stringify(this.registeredUsers));
            localStorage.setItem("atest_block_appeals_v4", JSON.stringify(this.userAppeals));
            localStorage.setItem("atest_local_friendships_v5", JSON.stringify(this.localFriendships));
            localStorage.removeItem(`atest_solo_history_${targetUserId}`);
            localStorage.removeItem(`atest_multi_history_${targetUserId}`);
            localStorage.removeItem(`atest_notifs_v5_${targetUserId}`);
            localStorage.removeItem(`atest_shown_popups_v5_${targetUserId}`);
            if (this.channel) {
                this.channel.postMessage({ type: "USERS_UPDATED" });
            }
        } catch (e) {}

        return { deleted: true, user_id: targetUserId };
    },

    async submitUserBlockAppeal(appealText) {
        if (!this.currentUser) throw new Error("Avval tizimga kiring!");
        const cleanText = String(appealText || "").trim();
        if (!cleanText) throw new Error("Iltimos, shikoyat matnini yozing!");

        let savedAppeal = null;
        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("submit_block_appeal", {
                    p_appeal_text: cleanText,
                    p_user_id: this.currentUser.id
                });
                if (!error && data) {
                    savedAppeal = data;
                }
            } catch (e) {}
        }

        if (!savedAppeal) {
            savedAppeal = {
                id: "appeal_" + Date.now(),
                user_id: this.currentUser.id,
                appeal_text: cleanText,
                admin_reply: null,
                is_read_by_admin: false,
                is_read_by_user: true,
                status: "pending",
                created_at: new Date().toISOString(),
                replied_at: null
            };
        }

        this.userAppeals.unshift(savedAppeal);
        this.saveAppealsToLocal();
        return savedAppeal;
    },

    async fetchCurrentUserBlockAndAppeals() {
        if (!this.currentUser) return { is_blocked: false, appeals: [] };

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("get_my_block_and_appeals", {
                    p_user_id: this.currentUser.id
                });
                if (!error && data) {
                    this.currentUser.is_blocked = Boolean(data.is_blocked);
                    this.currentUser.blocked_reason = data.blocked_reason || null;
                    this.currentUser.blocked_at = data.blocked_at || null;
                    this.currentUser.blocked_until = data.blocked_until || null;
                    this.saveUser();

                    if (Array.isArray(data.appeals)) {
                        const others = this.userAppeals.filter(a => a.user_id !== this.currentUser.id);
                        this.userAppeals = [...data.appeals, ...others];
                        this.saveAppealsToLocal();
                    }
                }
            } catch (e) {}
        }

        this.checkAndAutoExpireCurrentUserBlock();
        const myAppeals = this.userAppeals.filter(a => a.user_id === this.currentUser.id);
        return {
            is_blocked: Boolean(this.currentUser.is_blocked),
            blocked_reason: this.currentUser.blocked_reason,
            blocked_at: this.currentUser.blocked_at,
            blocked_until: this.currentUser.blocked_until,
            appeals: myAppeals
        };
    },

    async adminFetchUserAppeals(targetUserId) {
        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("admin_get_user_appeals", {
                    p_target_user_id: targetUserId
                });
                if (!error && Array.isArray(data)) {
                    const others = this.userAppeals.filter(a => a.user_id !== targetUserId);
                    this.userAppeals = [...data, ...others];
                    this.saveAppealsToLocal();
                    return data;
                }
            } catch (e) {}
        }

        this.userAppeals.forEach(a => {
            if (a.user_id === targetUserId) {
                a.is_read_by_admin = true;
            }
        });
        this.saveAppealsToLocal();
        return this.userAppeals.filter(a => a.user_id === targetUserId);
    },

    async adminReplyToUserAppeal(appealId, replyText, alsoUnblock = false) {
        const cleanReply = String(replyText || "").trim();
        if (!cleanReply) throw new Error("Iltimos, javob matnini kiriting!");

        let targetUserId = null;
        this.initSupabaseClient();
        if (this.supabaseClient && !String(appealId).startsWith("appeal_")) {
            try {
                const { data, error } = await this.supabaseClient.rpc("admin_reply_to_appeal", {
                    p_appeal_id: appealId,
                    p_reply_text: cleanReply,
                    p_also_unblock: Boolean(alsoUnblock)
                });
                if (!error && data) {
                    targetUserId = data.user_id;
                }
            } catch (e) {}
        }

        const idx = this.userAppeals.findIndex(a => a.id === appealId);
        if (idx !== -1) {
            this.userAppeals[idx].admin_reply = cleanReply;
            this.userAppeals[idx].replied_at = new Date().toISOString();
            this.userAppeals[idx].is_read_by_admin = true;
            this.userAppeals[idx].is_read_by_user = false;
            this.userAppeals[idx].status = alsoUnblock ? "resolved" : "replied";
            targetUserId = targetUserId || this.userAppeals[idx].user_id;
            this.saveAppealsToLocal();
        }

        if (targetUserId) {
            this.pushLocalNotificationToUser(targetUserId, {
                sender_nickname: "ALIMARDON",
                sender_role: "admin",
                sender_frame: "alimardon_solar",
                notif_type: "admin_message",
                title: "Shikoyatingizga Administrator Javobi",
                body_text: cleanReply,
                reference_id: appealId
            });
        }

        if (alsoUnblock && targetUserId) {
            await this.adminUnblockUserOnServer(targetUserId);
        }

        return true;
    },

    saveAppealsToLocal() {
        try {
            localStorage.setItem("atest_block_appeals_v4", JSON.stringify(this.userAppeals));
            if (this.channel) {
                this.channel.postMessage({ type: "APPEALS_UPDATED" });
            }
        } catch (e) {}
    },

    /* ==========================================================================
       REKLAMA VA REKLAMALAR TARIXI BOSHQARUVI
       ========================================================================== */
    refreshLocalActiveAd() {
        const nowMs = Date.now();
        let changed = false;
        this.advertisements.forEach(ad => {
            const expMs = new Date(ad.expires_at).getTime();
            if (!isNaN(expMs) && expMs <= nowMs && ad.is_active) {
                ad.is_active = false;
                ad.computed_status = "expired";
                changed = true;
            }
        });
        if (changed) {
            try {
                localStorage.setItem("atest_advertisements_v4", JSON.stringify(this.advertisements));
            } catch (e) {}
        }

        // MUHIM TALAB: Admin o'z profilida o'zi joylashtirgan reklamani ko'rmaydi!
        if (this.currentUser && this.currentUser.role === "admin") {
            this.activeHomeAd = null;
            return null;
        }

        const activeAds = this.advertisements
            .filter(ad => ad && ad.is_active && new Date(ad.expires_at).getTime() > nowMs)
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

        this.activeHomeAd = activeAds.length > 0 ? activeAds[0] : null;
        return this.activeHomeAd;
    },

    async fetchActiveHomeAdFromServer() {
        // Admin profilida reklama banneri ko'rsatilmaydi
        if (this.currentUser && this.currentUser.role === "admin") {
            this.activeHomeAd = null;
            return null;
        }

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("get_active_home_advertisement");
                if (!error) {
                    if (data && data.id && data.is_active !== false) {
                        this.activeHomeAd = data;
                        // Boshqa eski server reklamalarini faol emas deb yangilaymiz
                        this.advertisements = this.advertisements.map(a => {
                            if (!String(a.id).startsWith("ad_") && a.id !== data.id) {
                                return { ...a, is_active: false };
                            }
                            return a;
                        });
                        const idx = this.advertisements.findIndex(a => a.id === data.id);
                        if (idx !== -1) this.advertisements[idx] = data;
                        else this.advertisements.unshift(data);
                        try {
                            localStorage.setItem("atest_advertisements_v4", JSON.stringify(this.advertisements));
                        } catch (e) {}
                        return this.activeHomeAd;
                    } else {
                        // Serverda faol reklama yo'q (Admin reklamani o'chirgan yoki to'xtatgan) — lokal keshdan ham tozalaymiz!
                        const localUnsynced = this.advertisements.filter(
                            a => String(a.id).startsWith("ad_") && a.is_active && new Date(a.expires_at).getTime() > Date.now()
                        );
                        if (localUnsynced.length === 0) {
                            this.advertisements = this.advertisements.filter(a => String(a.id).startsWith("ad_"));
                            this.activeHomeAd = null;
                            try {
                                localStorage.setItem("atest_advertisements_v4", JSON.stringify(this.advertisements));
                            } catch (e) {}
                            this.notifications = this.notifications.filter(n => n.notif_type !== "admin_ad");
                            this.saveUserNotificationsToStorage();
                            return null;
                        }
                    }
                }
            } catch (e) {}
        }
        return this.refreshLocalActiveAd();
    },

    async adminFetchAllAdvertisements() {
        if (!this.currentUser || this.currentUser.role !== "admin") {
            throw new Error("Faqat Admin reklamalarni boshqara oladi!");
        }
        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("admin_get_advertisements_history");
                if (!error && Array.isArray(data)) {
                    const localUnsynced = this.advertisements.filter(a => String(a.id).startsWith("ad_"));
                    this.advertisements = [...data, ...localUnsynced];
                    localStorage.setItem("atest_advertisements_v4", JSON.stringify(this.advertisements));
                }
            } catch (e) {}
        }
        this.refreshLocalActiveAd();
        return this.advertisements;
    },

    async adminSaveOrUpdateAdvertisement(adData, imageFileOrBlob = null) {
        if (!this.currentUser || this.currentUser.role !== "admin") {
            throw new Error("Faqat Admin reklama joylashtira oladi!");
        }
        const title = String(adData.title || "").trim();
        const contentText = String(adData.content_text || "").trim();
        let linkUrl = String(adData.link_url || "").trim();
        if (linkUrl && !/^https?:\/\//i.test(linkUrl)) {
            linkUrl = "https://" + linkUrl;
        }
        const durationDays = Math.min(31, Math.max(1, parseInt(adData.duration_days, 10) || 7));
        const isActive = adData.is_active !== undefined ? Boolean(adData.is_active) : true;

        if (!title) throw new Error("Iltimos, reklama sarlavhasini kiriting!");
        if (!contentText) throw new Error("Iltimos, reklama matnini kiriting!");

        let imageUrl = adData.existing_image_url || null;
        let storagePath = adData.existing_storage_path || null;

        this.initSupabaseClient();

        if (imageFileOrBlob) {
            const optimized = await this.optimizeImageFile(
                imageFileOrBlob,
                ATEST_CONFIG.AD_IMAGE_MAX_DIMENSION || 1200,
                ATEST_CONFIG.AD_IMAGE_QUALITY || 0.82
            );
            imageUrl = optimized.dataUrl;

            if (this.supabaseClient) {
                try {
                    const bucket = ATEST_CONFIG.STORAGE_BUCKET_ADS || "ads";
                    const fileName = `banners/ad_${Date.now()}_${Math.floor(Math.random() * 1000)}.${optimized.ext}`;
                    const { error: upErr } = await this.supabaseClient.storage
                        .from(bucket)
                        .upload(fileName, optimized.blob, {
                            contentType: optimized.mimeType,
                            upsert: true
                        });
                    if (!upErr) {
                        const { data: pubData } = this.supabaseClient.storage.from(bucket).getPublicUrl(fileName);
                        if (pubData && pubData.publicUrl) {
                            imageUrl = pubData.publicUrl;
                            storagePath = fileName;
                        }
                    }
                } catch (e) {}
            }
        }

        const isEdit = Boolean(adData.id);
        let savedRecord = null;

        if (this.supabaseClient && (!isEdit || !String(adData.id).startsWith("ad_"))) {
            try {
                const { data, error } = await this.supabaseClient.rpc("admin_save_advertisement", {
                    p_ad_id: isEdit ? adData.id : null,
                    p_title: title,
                    p_content_text: contentText,
                    p_link_url: linkUrl || null,
                    p_image_url: imageUrl,
                    p_storage_path: storagePath,
                    p_duration_days: durationDays,
                    p_is_active: isActive
                });
                if (!error && data && data.ad) {
                    savedRecord = data.ad;
                    if (data.old_storage_path) {
                        await this.removeFileFromSupabaseStorage(
                            ATEST_CONFIG.STORAGE_BUCKET_ADS || "ads",
                            data.old_storage_path
                        );
                    }
                }
            } catch (e) {}
        }

        const nowIso = new Date().toISOString();
        const expiresIso = new Date(Date.now() + durationDays * 86400000).toISOString();

        if (!savedRecord) {
            if (isEdit) {
                const idx = this.advertisements.findIndex(a => a.id === adData.id);
                if (idx !== -1) {
                    const prev = this.advertisements[idx];
                    if (storagePath && prev.storage_path && prev.storage_path !== storagePath) {
                        await this.removeFileFromSupabaseStorage(ATEST_CONFIG.STORAGE_BUCKET_ADS || "ads", prev.storage_path);
                    }
                    savedRecord = {
                        ...prev,
                        title,
                        content_text: contentText,
                        link_url: linkUrl || null,
                        image_url: imageUrl,
                        storage_path: storagePath,
                        duration_days: durationDays,
                        is_active: isActive,
                        expires_at: expiresIso,
                        updated_at: nowIso
                    };
                    this.advertisements[idx] = savedRecord;
                }
            } else {
                savedRecord = {
                    id: "ad_" + Date.now(),
                    author_id: this.currentUser.id,
                    title,
                    content_text: contentText,
                    link_url: linkUrl || null,
                    image_url: imageUrl,
                    storage_path: storagePath,
                    duration_days: durationDays,
                    is_active: isActive,
                    starts_at: nowIso,
                    expires_at: expiresIso,
                    created_at: nowIso,
                    updated_at: nowIso
                };
                this.advertisements.unshift(savedRecord);
            }
        } else {
            const idx = this.advertisements.findIndex(a => a.id === savedRecord.id);
            if (idx !== -1) this.advertisements[idx] = savedRecord;
            else this.advertisements.unshift(savedRecord);
        }

        this.saveAdsToLocal();
        return savedRecord;
    },

    async adminDeleteAdvertisementById(adId) {
        if (!this.currentUser || this.currentUser.role !== "admin") {
            throw new Error("Faqat Admin reklamani o'chira oladi!");
        }
        const target = this.advertisements.find(a => a.id === adId);
        let storagePathToRemove = target ? target.storage_path : null;

        this.initSupabaseClient();
        if (this.supabaseClient && !String(adId).startsWith("ad_")) {
            try {
                const { data } = await this.supabaseClient.rpc("admin_delete_advertisement", {
                    p_ad_id: adId
                });
                if (data && data.storage_path) {
                    storagePathToRemove = data.storage_path;
                }
            } catch (e) {}
        }

        if (storagePathToRemove) {
            await this.removeFileFromSupabaseStorage(
                ATEST_CONFIG.STORAGE_BUCKET_ADS || "ads",
                storagePathToRemove
            );
        }

        if (target) {
            this.upsertLocalAdArchiveItem({ ...target, is_active: false }, "deleted");
        }
        this.advertisements = this.advertisements.filter(a => a.id !== adId);
        if (this.activeHomeAd && this.activeHomeAd.id === adId) {
            this.activeHomeAd = null;
        }
        this.removeAdNotificationsByAdId(adId);
        this.saveAdsToLocal();
        return true;
    },

    async adminCleanExpiredAdvertisements() {
        const nowMs = Date.now();
        const expiredList = this.advertisements.filter(a => new Date(a.expires_at).getTime() <= nowMs);
        for (const exp of expiredList) {
            await this.adminDeleteAdvertisementById(exp.id);
        }
        return expiredList.length;
    },

    upsertLocalAdArchiveItem(adObj, forcedStatus = null) {
        if (!adObj || !adObj.id) return;
        const nowMs = Date.now();
        const expMs = new Date(adObj.expires_at || 0).getTime();
        const computedStatus = forcedStatus
            ? forcedStatus
            : (expMs > 0 && expMs <= nowMs ? "expired" : (adObj.is_active ? "active" : "paused"));

        // Ixcham tarix yozuvi (katta base64 rasm saqlanmaydi, faqat asosiy metama'lumotlar)
        const compactEntry = {
            id: adObj.id,
            title: adObj.title || "Reklama",
            content_text: adObj.content_text || "",
            link_url: adObj.link_url || null,
            image_url: (adObj.image_url && !String(adObj.image_url).startsWith("data:")) ? adObj.image_url : null,
            duration_days: adObj.duration_days || 7,
            is_active: computedStatus === "active",
            archive_status: computedStatus,
            starts_at: adObj.starts_at || adObj.created_at || new Date().toISOString(),
            expires_at: adObj.expires_at || new Date().toISOString(),
            created_at: adObj.created_at || new Date().toISOString(),
            deleted_at: forcedStatus === "deleted" ? new Date().toISOString() : (adObj.deleted_at || null)
        };

        const idx = this.localAdsArchive.findIndex(x => x.id === compactEntry.id);
        if (idx !== -1) {
            this.localAdsArchive[idx] = { ...this.localAdsArchive[idx], ...compactEntry };
        } else {
            this.localAdsArchive.unshift(compactEntry);
        }
        if (this.localAdsArchive.length > 50) {
            this.localAdsArchive = this.localAdsArchive.slice(0, 50);
        }
        try {
            localStorage.setItem("atest_admin_ads_archive_v6", JSON.stringify(this.localAdsArchive));
        } catch (e) {}
    },

    saveAdsToLocal() {
        this.refreshLocalActiveAd();
        this.advertisements.forEach(ad => {
            this.upsertLocalAdArchiveItem(ad);
        });
        try {
            localStorage.setItem("atest_advertisements_v4", JSON.stringify(this.advertisements));
            if (this.channel) {
                this.channel.postMessage({ type: "ADS_UPDATED" });
            }
        } catch (e) {}
    },

    /* ==========================================================================
       SUPABASE AUTH LISTENER, SESSION TIKLASH VA ADMIN TEKSHIRUVI
       ========================================================================== */
    setupSupabaseAuthListener() {
        this.initSupabaseClient();
        if (!this.supabaseClient || this._authListenerBound) return;
        this._authListenerBound = true;

        this.supabaseClient.auth.onAuthStateChange(async (event, session) => {
            if (this._isSigningOut) return;
            if (event === "SIGNED_OUT") {
                return;
            }
            if (session && session.user && !session.user.is_anonymous) {
                await this.restoreOrVerifyAuthenticatedSession(session);
            }
        });

        // Sahifa yangilanganda mavjud Supabase Auth sessiyasini darhol tekshiramiz
        this.restoreSessionOnPageLoad();
    },

    async restoreSessionOnPageLoad() {
        this.initSupabaseClient();
        if (!this.supabaseClient) return;
        try {
            const { data: sessionData, error } = await this.supabaseClient.auth.getSession();
            if (!error && sessionData && sessionData.session && sessionData.session.user && !sessionData.session.user.is_anonymous) {
                await this.restoreOrVerifyAuthenticatedSession(sessionData.session);
            } else if (this.currentUser && this.currentUser.role === "admin") {
                // XAVFSIZLIK: Agar localStorage'da role='admin' bo'lsa-yu, haqiqiy Supabase Auth sessiyasi bo'lmasa — soxtalashtirishning oldini olamiz!
                this.currentUser.role = "user";
                this.currentUser.special_frame = "none";
                this.saveUser();
                if (typeof AtestApp !== "undefined") {
                    AtestApp.renderHeaderUser();
                    AtestApp.renderNavigationByRole();
                    if (["users", "ads-create", "ads-history"].includes(AtestApp.currentTab)) {
                        AtestApp.switchTab("home");
                    }
                }
            }
        } catch (e) {}
    },

    async verifyServerAdminAuthorityForUid(uid, email = "") {
        this.initSupabaseClient();
        if (!this.supabaseClient || !uid) {
            return { isAdmin: false, profile: null, adminRole: null };
        }

        let isAdminConfirmed = false;
        let fetchedProfile = null;
        let fetchedAdminRole = null;

        // 1-usul: verify_current_admin_session yoki claim_or_verify_admin RPC orqali server tekshiruvi
        try {
            const { data: vData, error: vErr } = await this.supabaseClient.rpc("verify_current_admin_session");
            if (!vErr && vData && vData.is_admin === true) {
                isAdminConfirmed = true;
                if (vData.profile) fetchedProfile = vData.profile;
            }
        } catch (e) {}

        // 2-usul: Bevosita public.profiles (id = uid) va public.admin_roles (user_id = uid, is_active = true) jadvallaridan o'qish
        try {
            const { data: profRow } = await this.supabaseClient
                .from("profiles")
                .select("*")
                .eq("id", uid)
                .maybeSingle();

            if (profRow) {
                fetchedProfile = profRow;
                if (profRow.role === "admin") {
                    isAdminConfirmed = true;
                }
            }
        } catch (e) {}

        try {
            const { data: roleRow } = await this.supabaseClient
                .from("admin_roles")
                .select("*")
                .eq("user_id", uid)
                .maybeSingle();

            if (roleRow) {
                fetchedAdminRole = roleRow;
                if (roleRow.is_active === true) {
                    isAdminConfirmed = true;
                } else if (roleRow.is_active === false) {
                    // Agar admin_roles da is_active = false qilingan bo'lsa, admin huquqi bekor qilingan hisoblanadi
                    isAdminConfirmed = false;
                }
            }
        } catch (e) {}

        // 3-usul: Agar claim_or_verify_admin RPC mavjud bo'lsa, server tomonda auth.uid() orqali tekshiramiz
        if (!isAdminConfirmed && email) {
            try {
                const { data: claimData, error: claimErr } = await this.supabaseClient.rpc("claim_or_verify_admin", {
                    p_email: email
                });
                if (!claimErr && claimData && claimData.is_admin) {
                    isAdminConfirmed = true;
                    if (claimData.profile) fetchedProfile = claimData.profile;
                }
            } catch (e) {}
        }

        return {
            isAdmin: isAdminConfirmed,
            profile: fetchedProfile,
            adminRole: fetchedAdminRole
        };
    },

    async restoreOrVerifyAuthenticatedSession(session) {
        if (!session || !session.user) return;
        const authUser = session.user;
        const uid = authUser.id;
        const email = String(authUser.email || "").trim().toLowerCase();

        const verification = await this.verifyServerAdminAuthorityForUid(uid, email);
        const prof = verification.profile;

        if (verification.isAdmin) {
            const nowIso = new Date().toISOString();
            const wasEmptyUser = !this.currentUser;
            this.currentUser = {
                ...(this.currentUser || {}),
                ...(prof || {}),
                id: uid,
                nickname: (prof && prof.nickname) || ATEST_CONFIG.CREATOR_BADGE_TITLE || "ALIMARDON",
                first_name: (prof && prof.first_name) || "Administrator",
                last_name: (prof && prof.last_name) || "",
                full_name: (prof && prof.full_name) || (prof && prof.nickname) || "ALIMARDON",
                login_username: (prof && prof.login_username) || "admin",
                institution: (prof && prof.institution) || "ATest Platformasi Boshqaruvi",
                birth_year: (prof && prof.birth_year) || 2004,
                user_status: (prof && prof.user_status) || "O'qituvchi",
                registration_status: "full",
                special_frame: "none",
                email: email || (prof && prof.email) || null,
                avatar_url: (prof && prof.avatar_url) || (this.currentUser && this.currentUser.avatar_url) || null,
                auth_provider: "email",
                is_google_linked: true,
                onboarding_completed: true,
                role: "admin",
                is_blocked: false,
                created_at: (prof && prof.created_at) || nowIso,
                last_login_at: nowIso
            };
            delete this.currentUser.password_hash;
            this.saveUser();
            this.activeHomeAd = null;
            this.loadUserHistoryFromStorage();
            this.loadUserNotificationsFromStorage();
            this.rebuildLocalFriendsState();
            this.subscribeUserNotificationsRealtime();
            this.subscribeAdminRealtime();

            if (typeof AtestApp !== "undefined") {
                AtestApp.hideOnboardingScreen();
                AtestApp.renderHeaderUser();
                AtestApp.renderNavigationByRole();
                if (wasEmptyUser) {
                    AtestApp.switchTab("home");
                }
            }
            await this.syncFromSupabase(true);
        } else if (this.currentUser && this.currentUser.role === "admin") {
            // Soxta admin rolini oddiy foydalanuvchiga tushiramiz
            this.currentUser.role = "user";
            this.currentUser.special_frame = (prof && prof.special_frame) || "none";
            this.saveUser();
            if (typeof AtestApp !== "undefined") {
                AtestApp.renderHeaderUser();
                AtestApp.renderNavigationByRole();
            }
        }
    },

    async signOutUser() {
        this._isSigningOut = true;
        try {
            this.unsubscribeRoomRealtime();
            this.unsubscribeUserNotificationsRealtime();
            this.unsubscribeAdminRealtime();

            this.initSupabaseClient();
            if (this.supabaseClient) {
                try {
                    await this.supabaseClient.auth.signOut();
                } catch (e) {}
            }

            this.currentUser = null;
            this.activeRoom = null;
            this.soloHistory = [];
            this.multiHistory = [];
            this.friendsList = [];
            this.incomingFriendRequests = [];
            this.outgoingFriendRequests = [];
            this.notifications = [];
            this.unreadNotificationsCount = 0;

            try {
                localStorage.removeItem("atest_user_v2");
                localStorage.removeItem("atest_active_room_v2");
                localStorage.removeItem("atest_supabase_auth_v5");
            } catch (e) {}

            if (typeof window !== "undefined" && window.history && window.history.replaceState) {
                window.history.replaceState({ signedOut: true }, document.title, window.location.pathname);
            }

            if (this.channel) {
                try {
                    this.channel.postMessage({ type: "USER_SIGNED_OUT" });
                } catch (e) {}
            }
        } finally {
            this._isSigningOut = false;
        }
    },

    /* ==========================================================================
       9-BO'LIM: ADMIN REJIMIGA XAVFSIZ SERVER-SIDE KIRISH
       1. Supabase Auth signInWithPassword(email, password) orqali haqiqiy UID olinadi.
       2. Mavjud admin qayta signUp qilinmaydi!
       3. UID -> profiles.id (role = 'admin') VA admin_roles.user_id (is_active = true) tekshiriladi.
       ========================================================================== */
    async authenticateAdmin(username, email, password) {
        const cleanEmail = String(email || "").trim().toLowerCase();
        const cleanPass = String(password || "");

        if (!cleanEmail || !cleanEmail.includes("@")) {
            throw new Error("Iltimos, tasdiqlangan administrator email manzilini kiriting!");
        }
        if (!cleanPass || cleanPass.length < 6) {
            throw new Error("Iltimos, administrator parolini to'g'ri kiriting!");
        }

        this.initSupabaseClient();
        if (!this.supabaseClient) {
            throw new Error("Admin autentifikatsiyasi faqat Supabase serveri orqali amalga oshiriladi. Internet aloqasini tekshiring!");
        }

        // Agar avval anonim sessiya ochilgan bo'lsa, toza Admin kirishi uchun uni yopamiz
        try {
            const { data: curSess } = await this.supabaseClient.auth.getSession();
            if (curSess && curSess.session && curSess.session.user && curSess.session.user.is_anonymous) {
                await this.supabaseClient.auth.signOut();
            }
        } catch (e) {}

        // 1. Haqiqiy Supabase Auth orqali email va parolni tekshirish (qayta signUp QILINMAYDI!)
        const signInRes = await this.supabaseClient.auth.signInWithPassword({
            email: cleanEmail,
            password: cleanPass
        });

        if (signInRes.error || !signInRes.data || !signInRes.data.user) {
            const rawErr = signInRes.error ? String(signInRes.error.message || "") : "";
            if (rawErr.toLowerCase().includes("invalid api key")) {
                throw new Error("Supabase Publishable API Key xatosi aniqlandi. js/config.js faylini yangilang!");
            }
            if (rawErr.toLowerCase().includes("invalid login credentials")) {
                throw new Error("Admin email yoki paroli noto'g'ri!");
            }
            if (rawErr.toLowerCase().includes("email not confirmed")) {
                throw new Error("Admin emaili tasdiqlanmagan! Supabase Studio -> Authentication -> Users bo'limida Confirm user tugmasini bosing.");
            }
            throw new Error(rawErr || "Admin autentifikatsiyasida xatolik yuz berdi!");
        }

        const authUser = signInRes.data.user;
        const adminUid = authUser.id;

        // 2. Serverda UID bo'yicha profiles.role = 'admin' va admin_roles.is_active = true ekanini tekshirish
        let rpcStatus = "VERIFIED_ADMIN";
        let rpcProfile = null;

        const { data: rpcData, error: rpcErr } = await this.supabaseClient.rpc("claim_or_verify_admin", {
            p_email: cleanEmail
        });

        if (!rpcErr && rpcData && rpcData.is_admin) {
            rpcStatus = rpcData.status || "VERIFIED_ADMIN";
            rpcProfile = rpcData.profile || null;
        } else {
            // Bevosita profiles va admin_roles jadvallaridan UID bo'yicha tekshiramiz
            const verification = await this.verifyServerAdminAuthorityForUid(adminUid, cleanEmail);
            if (!verification.isAdmin) {
                await this.supabaseClient.auth.signOut();
                throw new Error(
                    (rpcErr && rpcErr.message) ||
                    "Ruxsat rad etildi: Ushbu hisobda profiles.role = 'admin' yoki admin_roles.is_active = true tasdiqlanmadi!"
                );
            }
            rpcProfile = verification.profile;
        }

        const nowIso = new Date().toISOString();
        this.currentUser = {
            ...(rpcProfile || {}),
            id: adminUid,
            nickname: (rpcProfile && rpcProfile.nickname) || ATEST_CONFIG.CREATOR_BADGE_TITLE || "ALIMARDON",
            first_name: (rpcProfile && rpcProfile.first_name) || "Administrator",
            last_name: (rpcProfile && rpcProfile.last_name) || "",
            full_name: (rpcProfile && rpcProfile.full_name) || (rpcProfile && rpcProfile.nickname) || "ALIMARDON",
            login_username: (rpcProfile && rpcProfile.login_username) || "admin",
            institution: (rpcProfile && rpcProfile.institution) || "ATest Platformasi Boshqaruvi",
            birth_year: (rpcProfile && rpcProfile.birth_year) || 2004,
            user_status: (rpcProfile && rpcProfile.user_status) || "O'qituvchi",
            registration_status: "full",
            special_frame: "none",
            email: cleanEmail,
            avatar_url: (rpcProfile && rpcProfile.avatar_url) || null,
            auth_provider: "email",
            is_google_linked: true,
            onboarding_completed: true,
            role: "admin",
            is_blocked: false,
            created_at: (rpcProfile && rpcProfile.created_at) || nowIso,
            last_login_at: nowIso,
            login_count: ((rpcProfile && rpcProfile.login_count) || 0) + 1,
            created_quizzes_count: this.quizzes.filter(q => q.author_id === adminUid).length,
            participated_tests_count: (rpcProfile && rpcProfile.participated_tests_count) || 0,
            completed_tests_count: (rpcProfile && rpcProfile.completed_tests_count) || 0
        };
        delete this.currentUser.password_hash;

        this.saveUser();
        this.loadUserHistoryFromStorage();
        this.loadUserNotificationsFromStorage();
        this.rebuildLocalFriendsState();
        this.subscribeUserNotificationsRealtime();
        this.subscribeAdminRealtime();
        await this.syncFromSupabase(true);
        return { status: rpcStatus, user: this.currentUser };
    },

    /* ==========================================================================
       SUPABASE BILAN PROFIL, DO'STLAR, BILDIRISHNOMA VA TESTLARNI SINXRONLASH
       ========================================================================== */
    async syncFromSupabase(force = false) {
        this.initSupabaseClient();
        if (!this.supabaseClient) return;

        const nowMs = Date.now();
        if (!force && nowMs - this._lastSyncTimestamp < 5000) {
            return;
        }
        this._lastSyncTimestamp = nowMs;

        try {
            await this.fetchActiveHomeAdFromServer();
            if (typeof AtestApp !== "undefined") {
                AtestApp.renderHomeAdBanner();
            }

            if (!this.currentUser) return;

            // 1. Joriy foydalanuvchi profilining serverda mavjudligini va yangilanganligini ta'minlash
            await this.ensureCurrentUserSyncedToServer();

            await this.fetchCurrentUserBlockAndAppeals();
            if (typeof AtestApp !== "undefined") {
                AtestApp.checkAndShowBlockedOverlay();
                AtestApp.renderHeaderUser();
                AtestApp.renderNavigationByRole();
            }

            // 2. Do'stlar va Bildirishnomalarni yuklash
            await this.fetchMyFriendsAndRequests();
            await this.fetchMyNotifications(true);

            // 3. Foydalanuvchi testlarini serverdan yuklash (get_user_quizzes_rpc yoki quizzes jadvali orqali)
            let remoteQuizzes = null;
            try {
                const { data: rpcQuizzes, error: rpcQErr } = await this.supabaseClient.rpc("get_user_quizzes_rpc", {
                    p_user_id: this.currentUser.id
                });
                if (!rpcQErr && Array.isArray(rpcQuizzes)) {
                    remoteQuizzes = rpcQuizzes.map(q => ({
                        id: q.id,
                        author_id: q.author_id,
                        author_nickname: q.author_nickname || this.getUserDisplayName(this.currentUser) || "Muallif",
                        title: q.title,
                        time_per_question: q.time_per_question,
                        shuffle_questions: Boolean(q.shuffle_questions),
                        shuffle_options: Boolean(q.shuffle_options),
                        solo_plays_count: q.solo_plays_count || 0,
                        multiplayer_plays_count: q.multiplayer_plays_count || 0,
                        is_online_shared: true,
                        created_at: String(q.created_at || "").slice(0, 16).replace("T", " "),
                        questions: (q.questions || []).map(qs => ({
                            id: qs.id,
                            question_text: qs.question_text,
                            options: (qs.options || []).map(o => ({
                                id: o.id,
                                text: o.text || o.option_text,
                                is_correct: Boolean(o.is_correct)
                            }))
                        }))
                    }));
                }
            } catch (e) {}

            if (!remoteQuizzes) {
                const { data: qData, error: qErr } = await this.supabaseClient
                    .from("quizzes")
                    .select("id, author_id, author_nickname, title, time_per_question, shuffle_questions, shuffle_options, solo_plays_count, multiplayer_plays_count, created_at, questions(id, order_number, question_text, options(id, option_text, is_correct, order_index))")
                    .eq("author_id", this.currentUser.id)
                    .order("created_at", { ascending: false })
                    .limit(50);

                if (!qErr && Array.isArray(qData)) {
                    remoteQuizzes = qData.map(q => ({
                        id: q.id,
                        author_id: q.author_id,
                        author_nickname: q.author_nickname || this.getUserDisplayName(this.currentUser) || "Muallif",
                        title: q.title,
                        time_per_question: q.time_per_question,
                        shuffle_questions: q.shuffle_questions,
                        shuffle_options: q.shuffle_options,
                        solo_plays_count: q.solo_plays_count || 0,
                        multiplayer_plays_count: q.multiplayer_plays_count || 0,
                        is_online_shared: true,
                        created_at: String(q.created_at || "").slice(0, 16).replace("T", " "),
                        questions: (q.questions || [])
                            .sort((a, b) => (a.order_number || 0) - (b.order_number || 0))
                            .map(qs => ({
                                id: qs.id,
                                question_text: qs.question_text,
                                options: (qs.options || [])
                                    .sort((a, b) => (a.order_index || 0) - (b.order_index || 0))
                                    .map(o => ({
                                        id: o.id,
                                        text: o.option_text,
                                        is_correct: Boolean(o.is_correct)
                                    }))
                            }))
                    }));
                }
            }

            if (Array.isArray(remoteQuizzes)) {
                const otherUsersLocalQuizzes = this.quizzes.filter(
                    q => q.author_id !== this.currentUser.id
                );
                const unsyncedLocalMine = this.quizzes.filter(
                    q => q.author_id === this.currentUser.id && String(q.id).startsWith("quiz_")
                );
                // Offline rejimda yaratilgan va online ulashish belgilangan barcha testlarni serverga avtomatik sinxronlash
                const remoteIds = new Set(remoteQuizzes.map(rq => rq.id));
                const remainingUnsynced = [];
                for (let uq of unsyncedLocalMine) {
                    if (uq.is_online_shared !== false && Array.isArray(uq.questions) && uq.questions.length > 0) {
                        try {
                            await this.saveQuizToBackend(uq, false, true);
                            if (!String(uq.id).startsWith("quiz_") && !remoteIds.has(uq.id)) {
                                remoteIds.add(uq.id);
                                remoteQuizzes.unshift(uq);
                            } else if (String(uq.id).startsWith("quiz_")) {
                                remainingUnsynced.push(uq);
                            }
                        } catch (e) {
                            remainingUnsynced.push(uq);
                        }
                    } else {
                        remainingUnsynced.push(uq);
                    }
                }
                this.quizzes = [...remoteQuizzes, ...remainingUnsynced, ...otherUsersLocalQuizzes];
                this.saveQuizzes();

                if (typeof AtestApp !== "undefined" && AtestApp.currentTab === "home") {
                    AtestApp.renderHomeQuizzes();
                }
            }

            // 4. Test tarixi va foydalanuvchi yaratgan testlar natijalarini serverdan sinxronlash (18-band)
            await this.fetchFullUserStatisticsFromServer();
        } catch (e) {
            console.warn("[ATest Supabase] syncFromSupabase xatosi:", e);
        }
    },

    async saveQuizToBackend(quizObj, isEdit = false, forceOnlineSync = false) {
        const previousId = quizObj.id;
        quizObj._serverSyncSuccess = false;
        quizObj._serverSyncError = null;

        if (!forceOnlineSync && quizObj.is_online_shared === false) {
            if (Array.isArray(quizObj.questions) && quizObj.questions.length > 100 && typeof AtestStorage !== "undefined") {
                await AtestStorage.saveLargeQuizQuestions(quizObj.id, quizObj.author_id, quizObj.questions);
            }
            return quizObj;
        }

        this.initSupabaseClient();
        if (this.supabaseClient && this.currentUser) {
            await this.ensureCurrentUserSyncedToServer();

            // 1-usul: Atomik save_full_quiz_rpc orqali serverga saqlash (6-band: qisman yozilishning oldini oladi)
            try {
                const existingUuid = (!String(quizObj.id).startsWith("quiz_")) ? quizObj.id : null;
                const { data: rpcSaved, error: rpcErr } = await this.supabaseClient.rpc("save_full_quiz_rpc", {
                    p_user_id: this.currentUser.id,
                    p_quiz_id: isEdit ? existingUuid : null,
                    p_title: quizObj.title,
                    p_time_per_question: quizObj.time_per_question || 20,
                    p_shuffle_questions: Boolean(quizObj.shuffle_questions),
                    p_shuffle_options: Boolean(quizObj.shuffle_options),
                    p_questions: quizObj.questions
                });

                if (!rpcErr && rpcSaved) {
                    const returnedQuizId = (rpcSaved.quiz && rpcSaved.quiz.id) ? rpcSaved.quiz.id : (typeof rpcSaved === "string" ? rpcSaved : null);
                    if (returnedQuizId) {
                        quizObj.id = returnedQuizId;
                        if (typeof AtestApp !== "undefined" && AtestApp.pendingStartQuizId === previousId) {
                            AtestApp.pendingStartQuizId = returnedQuizId;
                        }
                        quizObj.author_id = (rpcSaved.quiz && rpcSaved.quiz.author_id) || this.currentUser.id;
                        quizObj.author_nickname = (rpcSaved.quiz && rpcSaved.quiz.author_nickname) || this.getUserDisplayName(this.currentUser);
                        quizObj.is_online_shared = true;
                        quizObj._serverSyncSuccess = true;
                        if (Array.isArray(rpcSaved.questions) && rpcSaved.questions.length > 0) {
                            quizObj.questions = rpcSaved.questions.map(qs => ({
                                id: qs.id,
                                question_text: qs.question_text,
                                options: (qs.options || []).map(o => ({
                                    id: o.id,
                                    text: o.text || o.option_text,
                                    is_correct: Boolean(o.is_correct)
                                }))
                            }));
                        }
                        if (Array.isArray(quizObj.questions) && quizObj.questions.length > 100 && typeof AtestStorage !== "undefined") {
                            if (previousId && previousId !== quizObj.id && typeof AtestStorage.deleteLargeQuizQuestions === "function") {
                                await AtestStorage.deleteLargeQuizQuestions(previousId);
                            }
                            await AtestStorage.saveLargeQuizQuestions(quizObj.id, quizObj.author_id, quizObj.questions);
                        }
                        return quizObj;
                    }
                } else if (rpcErr) {
                    quizObj._serverSyncError = rpcErr.message;
                    console.warn("[ATest Supabase] save_full_quiz_rpc ogohlantirishi:", rpcErr.message);
                }
            } catch (e) {
                quizObj._serverSyncError = e && e.message ? e.message : String(e);
                console.warn("[ATest Supabase] save_full_quiz_rpc xatosi:", e);
            }

            // 2-usul: Zaxira sifatida bevosita jadvallarga yozish (agar RPC hali o'rnatilmagan bo'lsa)
            try {
                const payload = {
                    author_id: this.currentUser.id,
                    author_nickname: this.getUserDisplayName(this.currentUser) || "Muallif",
                    title: quizObj.title,
                    time_per_question: quizObj.time_per_question || 20,
                    shuffle_questions: Boolean(quizObj.shuffle_questions),
                    shuffle_options: Boolean(quizObj.shuffle_options),
                    questions_count: quizObj.questions.length,
                    is_online_shared: true,
                    updated_at: new Date().toISOString()
                };

                let savedQuizId = quizObj.id;
                if (isEdit && !String(quizObj.id).startsWith("quiz_")) {
                    const { error: uErr } = await this.supabaseClient
                        .from("quizzes")
                        .update(payload)
                        .eq("id", quizObj.id);
                    if (!uErr) {
                        await this.supabaseClient.from("questions").delete().eq("quiz_id", quizObj.id);
                    } else {
                        quizObj._serverSyncError = uErr.message;
                    }
                } else {
                    const { data: insQuiz, error: iErr } = await this.supabaseClient
                        .from("quizzes")
                        .insert(payload)
                        .select("id")
                        .single();
                    if (!iErr && insQuiz && insQuiz.id) {
                        savedQuizId = insQuiz.id;
                        quizObj.id = savedQuizId;
                        quizObj.is_online_shared = true;
                    } else if (iErr) {
                        quizObj._serverSyncError = iErr.message;
                    }
                }

                if (!String(savedQuizId).startsWith("quiz_")) {
                    let allInsertedOk = true;
                    for (let i = 0; i < quizObj.questions.length; i++) {
                        const q = quizObj.questions[i];
                        const { data: insQ, error: qErr } = await this.supabaseClient
                            .from("questions")
                            .insert({
                                quiz_id: savedQuizId,
                                order_number: i + 1,
                                question_text: q.question_text
                            })
                            .select("id")
                            .single();

                        if (!qErr && insQ && insQ.id) {
                            q.id = insQ.id;
                            const optRows = q.options.map((opt, oIdx) => ({
                                question_id: insQ.id,
                                option_text: opt.text,
                                is_correct: Boolean(opt.is_correct),
                                order_index: oIdx + 1
                            }));
                            const { error: oErr } = await this.supabaseClient.from("options").insert(optRows);
                            if (oErr) {
                                allInsertedOk = false;
                                quizObj._serverSyncError = oErr.message;
                                break;
                            }
                        } else {
                            allInsertedOk = false;
                            if (qErr) quizObj._serverSyncError = qErr.message;
                            break;
                        }
                    }

                    if (!allInsertedOk) {
                        // Qisman yozilishning oldini olish (6.4-talab): xato bo'lsa yarim saqlangan testni o'chirib qaytarish
                        await this.supabaseClient.from("quizzes").delete().eq("id", savedQuizId);
                        quizObj.id = previousId;
                        quizObj._serverSyncSuccess = false;
                    } else {
                        quizObj._serverSyncSuccess = true;
                        quizObj._serverSyncError = null;
                    }
                }
            } catch (e) {
                quizObj._serverSyncError = e && e.message ? e.message : String(e);
                console.warn("[ATest Supabase] saveQuizToBackend fallback xatosi:", e);
            }
        }

        if (Array.isArray(quizObj.questions) && quizObj.questions.length > 100 && typeof AtestStorage !== "undefined") {
            if (previousId && previousId !== quizObj.id && typeof AtestStorage.deleteLargeQuizQuestions === "function") {
                await AtestStorage.deleteLargeQuizQuestions(previousId);
            }
            await AtestStorage.saveLargeQuizQuestions(quizObj.id, quizObj.author_id, quizObj.questions);
        }

        return quizObj;
    },

    async deleteQuizFromBackend(quizId) {
        this.initSupabaseClient();
        if (this.supabaseClient && !String(quizId).startsWith("quiz_")) {
            try {
                const { error } = await this.supabaseClient.rpc("delete_quiz_rpc", {
                    p_user_id: this.currentUser ? this.currentUser.id : null,
                    p_quiz_id: quizId
                });
                if (error) {
                    await this.supabaseClient.from("quizzes").delete().eq("id", quizId);
                }
            } catch (e) {}
        }
    },

    /**
     * 4-BO'LIM TALABI: TestCoin hisoblash qoidasi
     * - Faqat kamida 8 nafar haqiqiy ishtirokchi (participants_count >= 8) qatnashgan
     *   Online (MULTI) testda:
     *   1-o'rin = 3 TestCoin, 2-o'rin = 2 TestCoin, 3-o'rin = 1 TestCoin, 4+ o'rin = 0 TestCoin.
     * - 8 tadan kam ishtirokchi yoki Solo test = 0 TestCoin.
     * - Har bir room_id uchun bir foydalanuvchiga faqat 1 marta beriladi!
     */
    /**
     * 9-BO'LIM TALABI: Online testda Top-3 Reyting va Token mukofoti:
     * 1-o'rin — 3 ta testcoin(token)
     * 2-o'rin — 2 ta token
     * 3-o'rin — 3 ta token
     * Token faqat online testda beriladi, offline (solo) testda berilmaydi.
     */
    computeTestCoinReward(mode, rankPosition, participantsCount, correctCount = 1) {
        if (mode !== "MULTI") return 0;
        const totalParts = parseInt(participantsCount, 10) || 0;
        if (totalParts < 5) return 0;
        if (typeof correctCount === "number" && correctCount <= 0) return 0;
        const rank = parseInt(rankPosition, 10) || 0;
        if (rank === 1) return 3;
        if (rank === 2) return 2;
        if (rank === 3) return 1;
        return 0;
    },

    async recordTestResult(entry, mode) {
        if (!this.currentUser) return;

        const uid = this.currentUser.id;
        let earnedCoins = 0;

        if (mode === "MULTI") {
            const roomKey = entry.room_id ? `${uid}_${entry.room_id}` : null;
            const alreadyRewarded = roomKey && Boolean(this.rewardedRoomCoinsMap[roomKey]);
            if (!alreadyRewarded) {
                earnedCoins = this.computeTestCoinReward("MULTI", entry.rank, entry.participants_count, entry.correct_count !== undefined ? entry.correct_count : entry.score);
                if (roomKey) {
                    this.rewardedRoomCoinsMap[roomKey] = {
                        coins: earnedCoins,
                        awarded_at: new Date().toISOString()
                    };
                    try {
                        localStorage.setItem("atest_rewarded_room_coins_v6", JSON.stringify(this.rewardedRoomCoinsMap));
                    } catch (e) {}
                }
                if (earnedCoins > 0) {
                    this.currentUser.test_coins = (this.currentUser.test_coins || 0) + earnedCoins;
                }
            } else {
                earnedCoins = this.rewardedRoomCoinsMap[roomKey].coins || 0;
            }
        }
        entry.test_coins_earned = earnedCoins;

        if (mode === "SOLO") {
            this.soloHistory.unshift(entry);
            this.currentUser.participated_tests_count = (this.currentUser.participated_tests_count || 0) + 1;
        } else {
            this.multiHistory.unshift(entry);
        }

        this.currentUser.completed_tests_count = (this.currentUser.completed_tests_count || 0) + 1;
        this.currentUser.total_score_earned = (this.currentUser.total_score_earned || 0) + (entry.score || 0);

        const allEntries = [...this.soloHistory, ...this.multiHistory];
        if (allEntries.length > 0) {
            const sumPct = allEntries.reduce((acc, it) => {
                const p = typeof it.percent === "number"
                    ? it.percent
                    : (it.total > 0 ? Math.round((it.score / it.total) * 100) : 0);
                return acc + p;
            }, 0);
            this.currentUser.avg_accuracy_percent = Math.round(sumPct / allEntries.length);
        }

        this.saveStats();
        this.saveUser();

        // 18-band: Yakka (SOLO) va Online (MULTI) test tarixini serverda saqlash
        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                await this.supabaseClient.rpc("record_test_history", {
                    p_quiz_id: entry.quiz_id && !String(entry.quiz_id).startsWith("quiz_") ? entry.quiz_id : null,
                    p_room_id: entry.room_id && !String(entry.room_id).startsWith("room_") ? entry.room_id : null,
                    p_quiz_title: entry.quiz_title,
                    p_mode: mode,
                    p_score: entry.score,
                    p_total_questions: entry.total,
                    p_duration_sec: entry.duration_sec || 0,
                    p_rank_position: entry.rank || 1,
                    p_participants_count: entry.participants_count || 1,
                    p_badge_label: entry.badge || null,
                    p_user_id: this.currentUser.id,
                    p_correct_time_ms: entry.correct_time_ms !== undefined ? entry.correct_time_ms : ((entry.duration_sec || 0) * 1000),
                    p_author_nickname: entry.author_nickname || null
                });
                if (mode === "MULTI" && entry.room_id && !String(entry.room_id).startsWith("room_")) {
                    const { data: coinSync } = await this.supabaseClient.rpc("claim_or_sync_room_test_coins", {
                        p_room_id: entry.room_id,
                        p_user_id: this.currentUser.id
                    });
                    if (coinSync && typeof coinSync.total_test_coins === "number") {
                        this.currentUser.test_coins = Math.max(this.currentUser.test_coins || 0, coinSync.total_test_coins);
                        this.saveUser();
                    }
                }
            } catch (e) {}
        }
    },

    async deleteHistoryRecord(historyId, mode) {
        if (mode === "solo") {
            this.soloHistory = this.soloHistory.filter(item => item.id !== historyId);
        } else if (mode === "multi") {
            this.multiHistory = this.multiHistory.filter(item => item.id !== historyId);
        }
        this.saveStats();

        if (mode === "multi") {
            this.initSupabaseClient();
            if (this.supabaseClient && !String(historyId).startsWith("sh_") && !String(historyId).startsWith("mh_")) {
                try {
                    await this.supabaseClient.rpc("delete_user_test_history", {
                        p_history_id: historyId,
                        p_mode: "MULTI",
                        p_user_id: this.currentUser ? this.currentUser.id : null
                    });
                } catch (e) {}
            }
        }
    },

    async clearAllHistory(mode) {
        if (mode === "solo") {
            this.soloHistory = [];
        } else if (mode === "multi") {
            this.multiHistory = [];
        } else {
            this.soloHistory = [];
            this.multiHistory = [];
        }
        this.saveStats();

        if (mode !== "solo") {
            this.initSupabaseClient();
            if (this.supabaseClient) {
                try {
                    await this.supabaseClient.rpc("delete_user_test_history", {
                        p_history_id: null,
                        p_mode: mode === "multi" ? "MULTI" : null,
                        p_user_id: this.currentUser ? this.currentUser.id : null
                    });
                } catch (e) {}
            }
        }
    },

    /* ==========================================================================
       ADMIN UCHUN «FOYDALANUVCHILAR TO'G'RISIDA MA'LUMOT» (SUPABASE REAL MA'LUMOTLARI)
       ========================================================================== */
    async fetchAdminUsersPaginated(page = 1, pageSize = 12, searchQuery = "", sortBy = "created_desc", filterStatus = "all") {
        if (!this.currentUser || this.currentUser.role !== "admin") {
            throw new Error("Ruxsat rad etildi: Faqat platforma Admini ko'ra oladi!");
        }

        const offset = Math.max(0, (page - 1) * pageSize);
        const cleanSearch = String(searchQuery || "").trim().toLowerCase();

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                // 1-usul: get_admin_users_paginated RPC (barcha ko'rsatkichlar va shikoyatlar soni bilan)
                const { data, error } = await this.supabaseClient.rpc("get_admin_users_paginated", {
                    p_limit: pageSize,
                    p_offset: offset,
                    p_search: cleanSearch,
                    p_sort_by: sortBy,
                    p_filter_status: filterStatus
                });
                if (!error && data && Array.isArray(data.users)) {
                    data.users.forEach(u => {
                        if (!u || !u.id) return;
                        const idx = this.registeredUsers.findIndex(item => item.id === u.id);
                        if (idx !== -1) this.registeredUsers[idx] = { ...this.registeredUsers[idx], ...u };
                        else this.registeredUsers.push(u);
                    });
                    return data;
                } else if (error) {
                    console.warn("[ATest Admin] get_admin_users_paginated RPC xatosi, profiles jadvalidan bevosita olinmoqda:", error.message);
                }

                // 2-usul: Agar RPC xato bersa, bevosita public.profiles jadvalidan haqiqiy ma'lumotlarni o'qiymiz
                const { data: rawProfiles, error: profErr } = await this.supabaseClient
                    .from("profiles")
                    .select("id, nickname, first_name, last_name, full_name, login_username, institution, birth_year, user_status, registration_status, special_frame, email, avatar_url, auth_provider, created_at, last_login_at, last_seen_at, login_count, is_google_linked, role, is_blocked, blocked_reason, blocked_at, blocked_until, created_quizzes_count, participated_tests_count, completed_tests_count, total_score_earned")
                    .order("created_at", { ascending: false });

                if (!profErr && Array.isArray(rawProfiles)) {
                    const uniqueMap = new Map();
                    rawProfiles.forEach(p => {
                        if (p && p.id) uniqueMap.set(p.id, p);
                    });
                    const allDbUsers = Array.from(uniqueMap.values());
                    this.registeredUsers = allDbUsers;
                    try {
                        localStorage.setItem("atest_registered_users", JSON.stringify(this.registeredUsers));
                    } catch (e) {}
                }
            } catch (e) {
                console.warn("[ATest Admin] fetchAdminUsersPaginated xatosi:", e);
            }
        }

        this.syncCurrentUserToRegistry();

        // Takroriy foydalanuvchilarni ID bo'yicha yagona ro'yxatga keltiramiz
        const dedupMap = new Map();
        this.registeredUsers.forEach(u => {
            if (u && u.id && !dedupMap.has(u.id)) {
                dedupMap.set(u.id, u);
            }
        });
        const uniqueUsersList = Array.from(dedupMap.values());

        const nowMs = Date.now();
        uniqueUsersList.forEach(u => {
            if (u.is_blocked && u.blocked_until && new Date(u.blocked_until).getTime() <= nowMs) {
                u.is_blocked = false;
                u.blocked_reason = null;
                u.blocked_at = null;
                u.blocked_until = null;
            }
        });

        let filtered = uniqueUsersList.filter(u => {
            const unreadCount = this.userAppeals.filter(a => a.user_id === u.id && !a.is_read_by_admin).length;
            if (filterStatus === "active" && u.is_blocked) return false;
            if (filterStatus === "blocked" && !u.is_blocked) return false;
            if (filterStatus === "full" && u.registration_status !== "full") return false;
            if (filterStatus === "quick" && u.registration_status === "full") return false;
            if (filterStatus === "appeals" && unreadCount === 0) return false;

            if (!cleanSearch) return true;
            return (
                (u.nickname || "").toLowerCase().includes(cleanSearch) ||
                (u.first_name || "").toLowerCase().includes(cleanSearch) ||
                (u.last_name || "").toLowerCase().includes(cleanSearch) ||
                (u.full_name || "").toLowerCase().includes(cleanSearch) ||
                (u.login_username || "").toLowerCase().includes(cleanSearch) ||
                (u.institution || "").toLowerCase().includes(cleanSearch) ||
                (u.email || "").toLowerCase().includes(cleanSearch)
            );
        });

        filtered.sort((a, b) => {
            if (sortBy === "last_login_desc") {
                return new Date(b.last_login_at || 0).getTime() - new Date(a.last_login_at || 0).getTime();
            }
            if (sortBy === "score_desc") {
                return (b.total_score_earned || 0) - (a.total_score_earned || 0);
            }
            if (sortBy === "tests_desc") {
                return (b.participated_tests_count || 0) - (a.participated_tests_count || 0);
            }
            if (sortBy === "created_quizzes_desc") {
                return (b.created_quizzes_count || 0) - (a.created_quizzes_count || 0);
            }
            if (sortBy === "logins_desc") {
                return (b.login_count || 1) - (a.login_count || 1);
            }
            if (sortBy === "name_asc") {
                return String(a.nickname || "").localeCompare(String(b.nickname || ""));
            }
            return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        });

        const totalUsers = uniqueUsersList.length;
        const filteredTotal = filtered.length;
        const fullUsers = uniqueUsersList.filter(u => u.registration_status === "full" || u.login_username || u.role === "admin").length;
        const blockedUsers = uniqueUsersList.filter(u => u.is_blocked).length;
        const unreadAppeals = this.userAppeals.filter(a => !a.is_read_by_admin).length;
        const totalCompleted = uniqueUsersList.reduce((acc, u) => acc + (u.completed_tests_count || 0), 0);

        const pageSlice = filtered.slice(offset, offset + pageSize).map(u => {
            const unreadForUser = this.userAppeals.filter(a => a.user_id === u.id && !a.is_read_by_admin).length;
            const totalForUser = this.userAppeals.filter(a => a.user_id === u.id).length;
            return {
                id: u.id,
                nickname: u.nickname,
                first_name: u.first_name || "",
                last_name: u.last_name || "",
                full_name: u.full_name || u.nickname,
                login_username: u.login_username || "",
                institution: u.institution || "",
                birth_year: u.birth_year || null,
                user_status: u.user_status || "Ko'rsatilmagan",
                registration_status: u.registration_status || "quick",
                special_frame: u.special_frame || "none",
                email: u.email || null,
                avatar_url: u.avatar_url || null,
                created_at: u.created_at,
                last_login_at: u.last_login_at || u.created_at,
                last_seen_at: u.last_seen_at || u.last_login_at || u.created_at,
                is_online_now: Boolean(u.is_online_now),
                seconds_since_seen: typeof u.seconds_since_seen === 'number' ? u.seconds_since_seen : null,
                login_count: u.login_count || 1,
                role: u.role || "user",
                is_blocked: Boolean(u.is_blocked),
                blocked_reason: u.blocked_reason || null,
                blocked_at: u.blocked_at || null,
                blocked_until: u.blocked_until || null,
                created_quizzes_count: Math.max(u.created_quizzes_count || 0, this.quizzes.filter(q => q.author_id === u.id).length),
                participated_tests_count: u.participated_tests_count || 0,
                completed_tests_count: u.completed_tests_count || 0,
                avg_accuracy_percent: u.avg_accuracy_percent || 0,
                total_score_earned: u.total_score_earned || 0,
                unread_appeals_count: unreadForUser,
                total_appeals_count: totalForUser
            };
        });

        return {
            total_users: totalUsers,
            filtered_total: filteredTotal,
            full_registered_users: fullUsers,
            google_linked_users: fullUsers,
            blocked_users: blockedUsers,
            unread_appeals: unreadAppeals,
            total_quizzes: this.quizzes.length,
            total_completed_tests: totalCompleted,
            users: pageSlice
        };
    },

    /* ==========================================================================
       ONLINE TEST XONASI REALTIME BOG'LANISHI
       ========================================================================== */
    subscribeRoomRealtime(roomId) {
        this.unsubscribeRoomRealtime();
        this.initSupabaseClient();
        if (!this.supabaseClient || !roomId || String(roomId).startsWith("room_")) return;

        try {
            this.realtimeChannel = this.supabaseClient
                .channel(`atest_room_${roomId}`)
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "rooms", filter: `id=eq.${roomId}` },
                    () => {
                        if (typeof AtestApp !== "undefined") {
                            if (typeof AtestApp.scheduleRoomStateRefresh === "function") {
                                AtestApp.scheduleRoomStateRefresh(roomId, 240);
                            } else {
                                AtestApp.refreshRoomStateFromSupabase(roomId);
                            }
                        }
                    }
                )
                .on(
                    "postgres_changes",
                    { event: "*", schema: "public", table: "room_participants", filter: `room_id=eq.${roomId}` },
                    () => {
                        if (typeof AtestApp !== "undefined") {
                            if (typeof AtestApp.scheduleRoomStateRefresh === "function") {
                                AtestApp.scheduleRoomStateRefresh(roomId, 240);
                            } else {
                                AtestApp.refreshRoomStateFromSupabase(roomId);
                            }
                        }
                    }
                )
                .subscribe();
        } catch (e) {}
    },

    unsubscribeRoomRealtime() {
        if (this.realtimeChannel && this.supabaseClient) {
            try {
                this.supabaseClient.removeChannel(this.realtimeChannel);
            } catch (e) {}
            this.realtimeChannel = null;
        }
    },

    broadcastRoom(roomObj) {
        this.activeRoom = roomObj;
        try {
            if (roomObj) {
                localStorage.setItem("atest_active_room_v2", JSON.stringify(roomObj));
            } else {
                localStorage.removeItem("atest_active_room_v2");
            }
        } catch (e) {}

        if (this.channel) {
            this.channel.postMessage({
                type: "ROOM_UPDATED",
                room: roomObj
            });
        }
    },

    /* ==========================================================================
       v8.0: SERVER VAQTINI SINXRONLASHTIRISH, YAKKA BILDIRISHNOMANI O'CHIRISH
       HAMDA TAKLIF VA MUROJAATLAR TIZIMI (SUPPORT TICKETS)
       ========================================================================== */
    serverTimeOffsetMs: 0,
    supportTickets: [],

    updateServerTimeOffset(serverNowIso) {
        if (!serverNowIso) return;
        const srvMs = new Date(serverNowIso).getTime();
        if (!isNaN(srvMs) && srvMs > 0) {
            this.serverTimeOffsetMs = srvMs - Date.now();
        }
    },

    getServerSynchronizedNowMs() {
        return Date.now() + (this.serverTimeOffsetMs || 0);
    },

    async deleteSingleNotification(notificationId) {
        if (!this.currentUser || !notificationId) return false;
        const uid = this.currentUser.id;

        if (String(notificationId).startsWith("notif_ad_") && this.activeHomeAd && this.activeHomeAd.id) {
            try {
                localStorage.setItem(`atest_dismissed_ad_notif_${uid}_${this.activeHomeAd.id}`, "1");
            } catch (e) {}
        }

        this.notifications = (this.notifications || []).filter(n => n.id !== notificationId);
        this.unreadNotificationsCount = this.notifications.filter(n => !n.is_read).length;
        this.saveUserNotificationsToStorage(uid);

        this.initSupabaseClient();
        if (this.supabaseClient && !String(notificationId).startsWith("notif_")) {
            try {
                const { error } = await this.supabaseClient.rpc("delete_single_notification", {
                    p_notification_id: notificationId,
                    p_user_id: uid
                });
                if (error && String(error.message || "").includes("Could not find")) {
                    await this.supabaseClient
                        .from("notifications")
                        .delete()
                        .eq("id", notificationId)
                        .eq("user_id", uid);
                }
            } catch (e) {}
        }
        return true;
    },

    loadLocalSupportTickets() {
        try {
            const raw = localStorage.getItem("atest_support_tickets_v8");
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    this.supportTickets = parsed;
                }
            }
        } catch (e) {}
    },

    saveLocalSupportTickets() {
        try {
            localStorage.setItem("atest_support_tickets_v8", JSON.stringify(this.supportTickets || []));
        } catch (e) {}
    },

    async fetchSupportTickets(filterStatus = "all") {
        if (!this.currentUser) return [];
        this.loadLocalSupportTickets();
        const uid = this.currentUser.id;
        const isAdmin = this.currentUser.role === "admin";

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("get_support_tickets_rpc", {
                    p_user_id: uid,
                    p_filter_status: filterStatus || "all"
                });
                if (!error && Array.isArray(data)) {
                    if (filterStatus === "all" || !filterStatus) {
                        this.supportTickets = data;
                        this.saveLocalSupportTickets();
                    }
                    return data;
                }
            } catch (e) {}
        }

        // Offline / local fallback
        let list = (this.supportTickets || []).filter(t => isAdmin || t.user_id === uid);
        if (!isAdmin) {
            list.forEach(t => { t.is_read_by_user = true; });
            this.saveLocalSupportTickets();
        }
        if (filterStatus && filterStatus !== "all") {
            if (filterStatus === "unread") {
                list = list.filter(t => isAdmin ? !t.is_read_by_admin : !t.is_read_by_user);
            } else {
                list = list.filter(t => t.status === filterStatus);
            }
        }
        return list.sort((a, b) => new Date(b.updated_at || b.created_at || 0).getTime() - new Date(a.updated_at || a.created_at || 0).getTime());
    },

    async submitNewSupportTicket(category, subject, messageText) {
        if (!this.currentUser) {
            throw new Error("Murojaat yuborish uchun avval tizimga kiring!");
        }
        const cleanCat = String(category || "suggestion").trim();
        const cleanSubj = String(subject || "").trim();
        const cleanMsg = String(messageText || "").trim();

        if (!cleanSubj) throw new Error("Iltimos, murojaat mavzusini kiriting!");
        if (!cleanMsg) throw new Error("Iltimos, xabar matnini yozing!");

        const uid = this.currentUser.id;
        const nick = this.getUserDisplayName(this.currentUser) || "Foydalanuvchi";
        const nowIso = new Date().toISOString();

        this.initSupabaseClient();
        if (this.supabaseClient) {
            try {
                const { data, error } = await this.supabaseClient.rpc("submit_support_ticket", {
                    p_category: cleanCat,
                    p_subject: cleanSubj,
                    p_message: cleanMsg,
                    p_user_id: uid
                });
                if (!error && data && data.ticket) {
                    const newTicket = {
                        ...data.ticket,
                        messages: data.first_message ? [data.first_message] : []
                    };
                    this.loadLocalSupportTickets();
                    this.supportTickets.unshift(newTicket);
                    this.saveLocalSupportTickets();
                    return newTicket;
                }
            } catch (e) {}
        }

        // Local fallback
        this.loadLocalSupportTickets();
        const localTicketId = "ticket_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
        const localMsg = {
            id: "smsg_" + Date.now(),
            ticket_id: localTicketId,
            sender_id: uid,
            sender_role: this.currentUser.role === "admin" ? "admin" : "user",
            sender_nickname: nick,
            message_text: cleanMsg,
            created_at: nowIso
        };
        const localTicket = {
            id: localTicketId,
            user_id: uid,
            user_nickname: nick,
            user_full_name: this.getUserFullName(this.currentUser) || nick,
            user_avatar_url: this.currentUser.avatar_url || null,
            user_special_frame: this.currentUser.special_frame || "none",
            category: cleanCat,
            subject: cleanSubj,
            status: "open",
            is_read_by_admin: false,
            is_read_by_user: true,
            created_at: nowIso,
            updated_at: nowIso,
            messages: [localMsg]
        };
        this.supportTickets.unshift(localTicket);
        this.saveLocalSupportTickets();
        return localTicket;
    },

    async sendSupportTicketReply(ticketId, messageText, newStatus = null) {
        if (!this.currentUser) throw new Error("Avval tizimga kiring!");
        const cleanMsg = String(messageText || "").trim();
        if (!cleanMsg) throw new Error("Xabar matnini kiriting!");

        const uid = this.currentUser.id;
        const isAdmin = this.currentUser.role === "admin";
        const nowIso = new Date().toISOString();

        this.initSupabaseClient();
        if (this.supabaseClient && !String(ticketId).startsWith("ticket_")) {
            try {
                const { data, error } = await this.supabaseClient.rpc("send_support_message", {
                    p_ticket_id: ticketId,
                    p_message: cleanMsg,
                    p_new_status: newStatus,
                    p_user_id: uid
                });
                if (!error && data && data.ticket) {
                    await this.fetchSupportTickets("all");
                    return data;
                }
            } catch (e) {}
        }

        // Local fallback
        this.loadLocalSupportTickets();
        const t = this.supportTickets.find(item => item.id === ticketId);
        if (!t) throw new Error("Murojaat topilmadi!");
        if (!Array.isArray(t.messages)) t.messages = [];
        const msgObj = {
            id: "smsg_" + Date.now(),
            ticket_id: ticketId,
            sender_id: uid,
            sender_role: isAdmin ? "admin" : "user",
            sender_nickname: isAdmin ? "ALIMARDON (Admin)" : (this.getUserDisplayName(this.currentUser) || "Foydalanuvchi"),
            message_text: cleanMsg,
            created_at: nowIso
        };
        t.messages.push(msgObj);
        t.updated_at = nowIso;
        if (isAdmin) {
            t.status = newStatus || "answered";
            t.is_read_by_admin = true;
            t.is_read_by_user = false;
            this.pushLocalNotificationToUser(t.user_id, {
                id: "notif_sup_" + Date.now(),
                user_id: t.user_id,
                sender_id: uid,
                sender_nickname: "ALIMARDON",
                sender_role: "admin",
                sender_frame: "alimardon_solar",
                notif_type: "support_reply",
                title: `Murojaatingizga javob: ${t.subject}`,
                body_text: cleanMsg,
                reference_id: t.id,
                payload: { ticket_id: t.id, subject: t.subject, status: t.status },
                is_read: false,
                created_at: nowIso
            });
        } else {
            if (t.status === "closed") t.status = "open";
            t.is_read_by_admin = false;
            t.is_read_by_user = true;
        }
        this.saveLocalSupportTickets();
        return { ticket: t, message: msgObj };
    },

    async adminUpdateSupportTicketStatus(ticketId, status) {
        if (!this.currentUser || this.currentUser.role !== "admin") {
            throw new Error("Faqat administrator murojaat holatini o'zgartira oladi!");
        }
        this.initSupabaseClient();
        if (this.supabaseClient && !String(ticketId).startsWith("ticket_")) {
            try {
                await this.supabaseClient.rpc("admin_update_support_ticket_status", {
                    p_ticket_id: ticketId,
                    p_status: status
                });
            } catch (e) {}
        }
        this.loadLocalSupportTickets();
        const t = this.supportTickets.find(item => item.id === ticketId);
        if (t) {
            t.status = status;
            t.is_read_by_admin = true;
            t.updated_at = new Date().toISOString();
            this.saveLocalSupportTickets();
        }
        return true;
    }
,
    /* ==========================================================================
       v9.0: QR KOD ORQALI XONAGA QO'SHILISH, TAKRORLANMAS KOMBINATSIYA VA
       TO'LIQ STATISTIKA SINXRONIZATSIYASI (9, 14, 16, 17, 18-BO'LIMLAR)
       ========================================================================== */
    computeDeterministicQuestionPermutation(questionsArray, seedString) {
        if (!Array.isArray(questionsArray) || questionsArray.length <= 1) {
            return Array.isArray(questionsArray) ? [...questionsArray] : [];
        }
        const hashStr = (str) => {
            let h1 = 0xdeadbeef ^ str.length;
            let h2 = 0x41c6ce57 ^ str.length;
            for (let i = 0; i < str.length; i++) {
                const ch = str.charCodeAt(i);
                h1 = Math.imul(h1 ^ ch, 2654435761);
                h2 = Math.imul(h2 ^ ch, 1597334677);
            }
            h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
            h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
            return 4294967296 * (2097151 & h2) + (h1 >>> 0);
        };
        return [...questionsArray]
            .map((q, idx) => ({
                q,
                sortKey: hashStr(`${seedString || "atest"}:${q.id || idx}:${idx}`)
            }))
            .sort((a, b) => a.sortKey - b.sortKey)
            .map((item, newIdx) => ({
                ...item.q,
                order_number: newIdx + 1
            }));
    },

    async fetchFullUserStatisticsFromServer() {
        if (!this.currentUser) return null;
        this.initSupabaseClient();
        if (!this.supabaseClient) return null;

        try {
            const { data, error } = await this.supabaseClient.rpc("get_user_full_statistics_rpc", {
                p_user_id: this.currentUser.id,
                p_limit: 120
            });
            if (!error && data && data.success) {
                const myHist = Array.isArray(data.my_history) ? data.my_history : [];
                const authoredRes = Array.isArray(data.authored_results) ? data.authored_results : [];

                if (myHist.length > 0) {
                    const remoteSolo = [];
                    const remoteMulti = [];
                    myHist.forEach(h => {
                        const entry = {
                            id: h.id,
                            quiz_id: h.quiz_id,
                            room_id: h.room_id,
                            quiz_title: h.quiz_title || "Test",
                            author_id: h.author_id || null,
                            author_nickname: h.author_nickname || "Muallif",
                            participant_nickname: h.participant_nickname || this.getUserDisplayName(this.currentUser),
                            mode: h.mode || "SOLO",
                            score: h.score || 0,
                            correct_count: h.correct_count !== undefined ? h.correct_count : (h.score || 0),
                            wrong_count: h.wrong_count || 0,
                            unanswered_count: h.unanswered_count || 0,
                            total: h.total_questions || 1,
                            percent: h.accuracy_percent || 0,
                            duration_sec: h.duration_sec || 0,
                            correct_time_ms: h.correct_time_ms !== undefined ? h.correct_time_ms : ((h.duration_sec || 0) * 1000),
                            correct_time_sec: h.correct_time_sec !== undefined ? Number(h.correct_time_sec) : (h.duration_sec || 0),
                            rank: h.rank_position || 1,
                            participants_count: h.participants_count || 1,
                            badge: h.badge_label || "Ishtirokchi",
                            test_coins_earned: h.test_coins_earned || 0,
                            date: this.formatDateTimeParts(h.completed_at).full
                        };
                        if (String(h.mode || "").toUpperCase() === "SOLO") {
                            remoteSolo.push(entry);
                        } else {
                            remoteMulti.push(entry);
                        }
                    });
                    if (remoteSolo.length > 0) this.soloHistory = remoteSolo;
                    if (remoteMulti.length > 0) this.multiHistory = remoteMulti;
                }

                this.authoredHistory = authoredRes.map(a => ({
                    id: a.id,
                    participant_id: a.participant_id,
                    participant_nickname: a.participant_nickname || "Ishtirokchi",
                    quiz_id: a.quiz_id,
                    room_id: a.room_id,
                    quiz_title: a.quiz_title || "Test",
                    author_id: a.author_id,
                    author_nickname: a.author_nickname || this.getUserDisplayName(this.currentUser),
                    mode: a.mode || "SOLO",
                    score: a.score || 0,
                    correct_count: a.correct_count !== undefined ? a.correct_count : (a.score || 0),
                    total: a.total_questions || 1,
                    percent: a.accuracy_percent || 0,
                    duration_sec: a.duration_sec || 0,
                    correct_time_ms: a.correct_time_ms !== undefined ? a.correct_time_ms : ((a.duration_sec || 0) * 1000),
                    correct_time_sec: a.correct_time_sec !== undefined ? Number(a.correct_time_sec) : (a.duration_sec || 0),
                    rank: a.rank_position || 1,
                    participants_count: a.participants_count || 1,
                    date: this.formatDateTimeParts(a.completed_at).full
                }));

                try {
                    const uid = this.currentUser.id;
                    localStorage.setItem(`atest_authored_history_${uid}`, JSON.stringify(this.authoredHistory));
                } catch (e) {}
                this.saveStats();
                return data;
            }
        } catch (e) {}
        return null;
    },

};
