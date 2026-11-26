/**
 * ==========================================================================
 * ATEST PLATFORMASI — INDEXEDDB SAQLASH VA AVTOMATIK TIKLASH TIZIMI (js/storage.js)
 * Versiya: 7.0 — Katta hajmli testlar (>100 savol), Test yaratish qoralamalari (Drafts),
 * Solo test ishlash jarayoni, Online test sessiyasi va Offline sinxronizatsiya navbati
 * uchun ishonchli IndexedDB + Debounce/Batch saqlash dvigateli.
 * ==========================================================================
 */

const AtestStorage = {
    DB_NAME: "AtestPlatformDB_v7",
    DB_VERSION: 1,
    _dbPromise: null,
    _debounceTimers: {},
    _lastSavedHashes: {},

    STORES: {
        CREATOR_DRAFTS: "creator_drafts",
        SOLO_SESSIONS: "solo_sessions",
        ONLINE_SESSIONS: "online_sessions",
        LARGE_QUIZZES: "large_quizzes",
        SYNC_QUEUE: "sync_queue"
    },

    openDB() {
        if (this._dbPromise) return this._dbPromise;
        if (typeof indexedDB === "undefined") {
            return Promise.resolve(null);
        }

        this._dbPromise = new Promise((resolve) => {
            try {
                const req = indexedDB.open(this.DB_NAME, this.DB_VERSION);

                req.onupgradeneeded = (e) => {
                    const db = e.target.result;

                    if (!db.objectStoreNames.contains(this.STORES.CREATOR_DRAFTS)) {
                        const store = db.createObjectStore(this.STORES.CREATOR_DRAFTS, { keyPath: "draft_id" });
                        store.createIndex("user_id", "user_id", { unique: false });
                        store.createIndex("updated_at", "updated_at", { unique: false });
                    }

                    if (!db.objectStoreNames.contains(this.STORES.SOLO_SESSIONS)) {
                        const store = db.createObjectStore(this.STORES.SOLO_SESSIONS, { keyPath: "user_id" });
                        store.createIndex("updated_at", "updated_at", { unique: false });
                    }

                    if (!db.objectStoreNames.contains(this.STORES.ONLINE_SESSIONS)) {
                        const store = db.createObjectStore(this.STORES.ONLINE_SESSIONS, { keyPath: "user_id" });
                        store.createIndex("room_id", "room_id", { unique: false });
                    }

                    if (!db.objectStoreNames.contains(this.STORES.LARGE_QUIZZES)) {
                        const store = db.createObjectStore(this.STORES.LARGE_QUIZZES, { keyPath: "id" });
                        store.createIndex("author_id", "author_id", { unique: false });
                    }

                    if (!db.objectStoreNames.contains(this.STORES.SYNC_QUEUE)) {
                        const store = db.createObjectStore(this.STORES.SYNC_QUEUE, { keyPath: "queue_id" });
                        store.createIndex("user_id", "user_id", { unique: false });
                    }
                };

                req.onsuccess = (e) => {
                    resolve(e.target.result);
                };

                req.onerror = () => {
                    console.warn("[ATest IndexedDB] Baza ochishda xatolik, fallback xotira ishlatiladi.");
                    resolve(null);
                };
            } catch (err) {
                resolve(null);
            }
        });

        return this._dbPromise;
    },

    _quickHash(obj) {
        try {
            const str = JSON.stringify(obj);
            let h = 2166136261;
            for (let i = 0; i < str.length; i++) {
                h ^= str.charCodeAt(i);
                h = Math.imul(h, 16777619);
            }
            return (h >>> 0).toString(16) + "_" + str.length;
        } catch (e) {
            return String(Date.now());
        }
    },

    async putRecord(storeName, record) {
        const db = await this.openDB();
        if (!db) {
            try {
                const key = `atest_idb_fallback_${storeName}_${record.draft_id || record.user_id || record.id || record.queue_id}`;
                localStorage.setItem(key, JSON.stringify(record));
                return true;
            } catch (e) {
                return false;
            }
        }

        return new Promise((resolve, reject) => {
            try {
                const tx = db.transaction(storeName, "readwrite");
                const store = tx.objectStore(storeName);
                store.put(record);
                tx.oncomplete = () => resolve(true);
                tx.onerror = (err) => reject(err);
            } catch (err) {
                reject(err);
            }
        });
    },

    async getRecord(storeName, key) {
        const db = await this.openDB();
        if (!db) {
            try {
                const raw = localStorage.getItem(`atest_idb_fallback_${storeName}_${key}`);
                return raw ? JSON.parse(raw) : null;
            } catch (e) {
                return null;
            }
        }

        return new Promise((resolve) => {
            try {
                const tx = db.transaction(storeName, "readonly");
                const store = tx.objectStore(storeName);
                const req = store.get(key);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            } catch (e) {
                resolve(null);
            }
        });
    },

    async getAllRecords(storeName, indexName = null, indexVal = null) {
        const db = await this.openDB();
        if (!db) {
            const results = [];
            const prefix = `atest_idb_fallback_${storeName}_`;
            try {
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith(prefix)) {
                        const parsed = JSON.parse(localStorage.getItem(k));
                        if (parsed && (!indexName || parsed[indexName] === indexVal)) {
                            results.push(parsed);
                        }
                    }
                }
            } catch (e) {}
            return results;
        }

        return new Promise((resolve) => {
            try {
                const tx = db.transaction(storeName, "readonly");
                const store = tx.objectStore(storeName);
                const req = (indexName && indexVal !== null)
                    ? store.index(indexName).getAll(indexVal)
                    : store.getAll();
                req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
                req.onerror = () => resolve([]);
            } catch (e) {
                resolve([]);
            }
        });
    },

    async deleteRecord(storeName, key) {
        const db = await this.openDB();
        try {
            localStorage.removeItem(`atest_idb_fallback_${storeName}_${key}`);
        } catch (e) {}
        if (!db) return true;

        return new Promise((resolve) => {
            try {
                const tx = db.transaction(storeName, "readwrite");
                const store = tx.objectStore(storeName);
                store.delete(key);
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => resolve(false);
            } catch (e) {
                resolve(false);
            }
        });
    },

    /* ==========================================================================
       4.1 & 4.2. TEST YARATISH QORALAMALARINI (DRAFTS) AVTOMATIK SAQLASH
       ========================================================================== */
    isDraftMeaningful(draftObj) {
        if (!draftObj) return false;
        if (String(draftObj.title || "").trim().length > 0) return true;
        const qs = Array.isArray(draftObj.questions) ? draftObj.questions : [];
        if (qs.length > 1) return true;
        if (qs.length === 1) {
            const q0 = qs[0];
            if (String(q0.question_text || "").trim().length > 0) return true;
            if (Array.isArray(q0.options) && q0.options.some(o => String(o.text || "").trim().length > 0)) return true;
            if (Array.isArray(q0.options) && q0.options.length > 2) return true;
        }
        return false;
    },

    scheduleSaveCreatorDraft(draftObj, immediate = false, onStatusChange = null) {
        if (!draftObj || !draftObj.user_id) return;
        const timerKey = `draft_${draftObj.draft_id || draftObj.user_id}`;
        clearTimeout(this._debounceTimers[timerKey]);

        const performSave = async () => {
            if (!this.isDraftMeaningful(draftObj)) return false;
            const hashKey = `draft_${draftObj.draft_id}`;
            const currentHash = this._quickHash({
                title: draftObj.title,
                time: draftObj.time_per_question,
                sq: draftObj.shuffle_questions,
                so: draftObj.shuffle_options,
                sync: draftObj.is_online_shared,
                idx: draftObj.current_index,
                q: draftObj.questions
            });
            if (this._lastSavedHashes[hashKey] === currentHash) {
                if (typeof onStatusChange === "function") onStatusChange("saved");
                return true;
            }
            try {
                if (typeof onStatusChange === "function") onStatusChange("saving");
                const payload = {
                    ...draftObj,
                    questions_count: Array.isArray(draftObj.questions) ? draftObj.questions.length : 0,
                    updated_at: new Date().toISOString()
                };
                await this.putRecord(this.STORES.CREATOR_DRAFTS, payload);
                this._lastSavedHashes[hashKey] = currentHash;
                if (typeof onStatusChange === "function") onStatusChange("saved");
                return true;
            } catch (err) {
                console.error("[ATest AutoSave] Qoralamani saqlashda xato:", err);
                if (typeof onStatusChange === "function") onStatusChange("error");
                return false;
            }
        };

        if (immediate) {
            return performSave();
        }

        const delay = (typeof ATEST_CONFIG !== "undefined" && ATEST_CONFIG.AUTOSAVE_DEBOUNCE_MS) || 450;
        this._debounceTimers[timerKey] = setTimeout(performSave, delay);
    },

    async getUserCreatorDrafts(userId) {
        if (!userId) return [];
        const all = await this.getAllRecords(this.STORES.CREATOR_DRAFTS, "user_id", userId);
        return all
            .filter(d => this.isDraftMeaningful(d))
            .sort((a, b) => new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime());
    },

    async deleteCreatorDraft(draftId) {
        if (!draftId) return;
        delete this._lastSavedHashes[`draft_${draftId}`];
        await this.deleteRecord(this.STORES.CREATOR_DRAFTS, draftId);
    },

    /* ==========================================================================
       4.3. SOLO TEST ISHLASH JARAYONINI SAQLASH VA DAVOM ETTIRISH
       ========================================================================== */
    async saveSoloSession(sessionObj) {
        if (!sessionObj || !sessionObj.user_id) return false;
        try {
            const payload = {
                ...sessionObj,
                updated_at: new Date().toISOString()
            };
            await this.putRecord(this.STORES.SOLO_SESSIONS, payload);
            return true;
        } catch (e) {
            return false;
        }
    },

    async getSoloSession(userId) {
        if (!userId) return null;
        return await this.getRecord(this.STORES.SOLO_SESSIONS, userId);
    },

    async clearSoloSession(userId) {
        if (!userId) return;
        await this.deleteRecord(this.STORES.SOLO_SESSIONS, userId);
    },

    /* ==========================================================================
       4.4. ONLINE TEST ISHLASH SESSIYASINI SAQLASH
       ========================================================================== */
    async saveOnlineSession(userId, onlineSessionObj) {
        if (!userId || !onlineSessionObj) return false;
        try {
            await this.putRecord(this.STORES.ONLINE_SESSIONS, {
                user_id: userId,
                ...onlineSessionObj,
                updated_at: new Date().toISOString()
            });
            return true;
        } catch (e) {
            return false;
        }
    },

    async getOnlineSession(userId) {
        if (!userId) return null;
        return await this.getRecord(this.STORES.ONLINE_SESSIONS, userId);
    },

    async clearOnlineSession(userId) {
        if (!userId) return;
        await this.deleteRecord(this.STORES.ONLINE_SESSIONS, userId);
    },

    /* ==========================================================================
       8.5. KATTA HAJMLI TESTLARNI (>100 SAVOL) INDEXEDDB ORQALI SAQLASH
       ========================================================================== */
    async saveLargeQuizQuestions(quizId, authorId, questionsArray) {
        if (!quizId || !Array.isArray(questionsArray)) return false;
        try {
            await this.putRecord(this.STORES.LARGE_QUIZZES, {
                id: quizId,
                author_id: authorId || "guest",
                questions: questionsArray,
                questions_count: questionsArray.length,
                updated_at: new Date().toISOString()
            });
            return true;
        } catch (e) {
            return false;
        }
    },

    async getLargeQuizQuestions(quizId) {
        if (!quizId) return null;
        const rec = await this.getRecord(this.STORES.LARGE_QUIZZES, quizId);
        return rec && Array.isArray(rec.questions) ? rec.questions : null;
    },

    async deleteLargeQuizQuestions(quizId) {
        if (!quizId) return;
        await this.deleteRecord(this.STORES.LARGE_QUIZZES, quizId);
    },

    /* ==========================================================================
       11. OFFLINE SINXRONIZATSIYA NAVBATI (SYNC QUEUE)
       ========================================================================== */
    async enqueueSyncOperation(userId, actionType, payloadData, uniqueKey = null) {
        if (!userId) return;
        const queueId = uniqueKey || `${userId}_${actionType}_${Date.now()}`;
        await this.putRecord(this.STORES.SYNC_QUEUE, {
            queue_id: queueId,
            user_id: userId,
            action_type: actionType,
            payload: payloadData,
            created_at: new Date().toISOString()
        });
    },

    async getPendingSyncOperations(userId) {
        if (!userId) return [];
        return await this.getAllRecords(this.STORES.SYNC_QUEUE, "user_id", userId);
    },

    async removeSyncOperation(queueId) {
        if (!queueId) return;
        await this.deleteRecord(this.STORES.SYNC_QUEUE, queueId);
    }
};
