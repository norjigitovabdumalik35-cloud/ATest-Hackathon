/**
 * ==========================================================================
 * ATEST PLATFORMASI — WEB AUDIO API OVOZLI EFFEKT GENERATORI (js/sound.js)
 * Versiya: 7.0 — Yagona ovoz boshqaruvi, Brauzer Autoplay unlock mexanizmi,
 * iPhone uslubidagi tiniq bildirishnoma signali (Tri-tone / Chime) va
 * ustma-ust tushmaydigan Web Audio sintezatori.
 * ==========================================================================
 */

const AtestSound = {
    ctx: null,
    isMuted: false,
    _unlocked: false,
    _unlockBound: false,
    activeOscillators: new Set(),
    activeTimeouts: new Set(),
    _completionLockUntil: 0,
    _lastNotifSoundAt: 0,

    init() {
        try {
            const savedMute = localStorage.getItem("atest_sound_muted");
            this.isMuted = savedMute === "1";
        } catch (e) {
            this.isMuted = false;
        }
        this.bindFirstInteractionUnlock();
        this.updateMuteButtons();
    },

    /**
     * Brauzer autoplay cheklovlarini yechish:
     * Foydalanuvchining birinchi click, touchstart yoki keydown harakatida
     * AudioContext ishga tushiriladi va "running" holatiga o'tkaziladi.
     */
    bindFirstInteractionUnlock() {
        if (this._unlockBound || typeof window === "undefined") return;
        this._unlockBound = true;

        const unlockHandler = () => {
            if (this._unlocked) return;
            try {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (!AudioCtx) return;
                if (!this.ctx) {
                    this.ctx = new AudioCtx();
                }
                if (this.ctx.state === "suspended") {
                    this.ctx.resume().catch(() => {});
                }
                // Ovozsiz 1-namunali impuls yuborib mobil Safari/Chrome audio dvigatelini ochish
                const buffer = this.ctx.createBuffer(1, 1, 22050);
                const source = this.ctx.createBufferSource();
                source.buffer = buffer;
                source.connect(this.ctx.destination);
                if (source.start) source.start(0);
                this._unlocked = true;
            } catch (e) {}
        };

        ["pointerdown", "touchstart", "click", "keydown"].forEach(evt => {
            window.addEventListener(evt, unlockHandler, { passive: true, once: false });
        });
    },

    getContext() {
        if (this.isMuted) return null;
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) {
                try {
                    this.ctx = new AudioCtx();
                } catch (e) {
                    return null;
                }
            }
        }
        if (this.ctx && this.ctx.state === "suspended") {
            this.ctx.resume().catch(() => {});
        }
        return this.ctx;
    },

    /**
     * Barcha faol va rejalashtirilgan ovozlarni darhol to'xtatish
     */
    stopAllSounds() {
        this.activeTimeouts.forEach(tId => {
            clearTimeout(tId);
        });
        this.activeTimeouts.clear();

        this.activeOscillators.forEach(item => {
            try {
                if (item.osc) {
                    item.osc.onended = null;
                    item.osc.stop();
                    item.osc.disconnect();
                }
                if (item.gain) {
                    item.gain.disconnect();
                }
            } catch (e) {}
        });
        this.activeOscillators.clear();
        this._completionLockUntil = 0;
    },

    _scheduleTimeout(fn, delayMs) {
        const tId = setTimeout(() => {
            this.activeTimeouts.delete(tId);
            if (!this.isMuted) {
                fn();
            }
        }, delayMs);
        this.activeTimeouts.add(tId);
        return tId;
    },

    toggleMute() {
        this.isMuted = !this.isMuted;
        if (this.isMuted) {
            this.stopAllSounds();
        }
        try {
            localStorage.setItem("atest_sound_muted", this.isMuted ? "1" : "0");
        } catch (e) {}
        this.updateMuteButtons();
        if (!this.isMuted) {
            this.playNotificationSound();
        }
        return this.isMuted;
    },

    updateMuteButtons() {
        const volOnSvg = `<svg class="lucide-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/></svg>`;
        const volOffSvg = `<svg class="lucide-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/></svg>`;

        const headerBtn = document.getElementById("header-mute-btn");
        if (headerBtn) {
            headerBtn.innerHTML = this.isMuted ? volOffSvg : volOnSvg;
            headerBtn.title = this.isMuted ? "Ovoz o'chirilgan (Yoqish)" : "Ovoz yoqilgan (O'chirish)";
            headerBtn.setAttribute("aria-pressed", this.isMuted ? "true" : "false");
        }

        const profileStatus = document.getElementById("profile-mute-status");
        if (profileStatus) {
            profileStatus.innerHTML = this.isMuted
                ? `${volOffSvg} <span>Ovoz o'chiq</span>`
                : `${volOnSvg} <span>Ovoz yoqiq</span>`;
        }
    },

    playTone(freq, type = "sine", duration = 0.12, volume = 0.12, delay = 0) {
        if (this.isMuted) return;
        const ctx = this.getContext();
        if (!ctx) return;

        const safeDuration = Math.min(Math.max(duration, 0.02), 1.5);
        const startTime = ctx.currentTime + Math.max(0, delay);
        const stopTime = startTime + safeDuration;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(freq, startTime);

        gain.gain.setValueAtTime(0.0001, startTime);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume), startTime + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

        osc.connect(gain);
        gain.connect(ctx.destination);

        const record = { osc, gain };
        this.activeOscillators.add(record);

        osc.onended = () => {
            this.activeOscillators.delete(record);
            try {
                osc.disconnect();
                gain.disconnect();
            } catch (e) {}
        };

        osc.start(startTime);
        osc.stop(stopTime + 0.02);
    },

    // 1. Tugma bosish ovozi (yumshoq click)
    playClick() {
        if (this.isMuted) return;
        this.playTone(580, "sine", 0.045, 0.055, 0);
    },

    // 2. iPhone uslubidagi qisqa, tiniq va yoqimli bildirishnoma signali (7.1-bo'lim talabi)
    playNotificationSound() {
        if (this.isMuted) return;
        const now = Date.now();
        // Bir vaqtda bir nechta bildirishnoma kelganda quloqni bezovta qilmaslik uchun 350ms himoya
        if (now - this._lastNotifSoundAt < 350) return;
        this._lastNotifSoundAt = now;

        // iPhone Tri-tone / Crystal Chime uslubidagi yoqimli, yumshoq 3-nota harmoniyasi (B5 -> E6 -> G#6)
        this.playTone(987.77, "sine", 0.11, 0.095, 0.00);     // B5
        this.playTone(1318.51, "sine", 0.13, 0.105, 0.085);   // E6
        this.playTone(1661.22, "triangle", 0.24, 0.09, 0.175); // G#6
        this.playTone(830.61, "sine", 0.22, 0.045, 0.175);    // Yumshoq ostki rezonans
    },

    // 3. Testga muvaffaqiyatli qo'shilish ovozi
    playJoinSuccess() {
        if (this.isMuted) return;
        this.playTone(523.25, "triangle", 0.11, 0.11, 0);
        this.playTone(659.25, "triangle", 0.13, 0.12, 0.09);
        this.playTone(783.99, "triangle", 0.18, 0.13, 0.19);
    },

    // 4. Test yaratish yakunlangandagi ovoz
    playQuizCreated() {
        if (this.isMuted) return;
        this.playTone(440, "sine", 0.1, 0.11, 0);
        this.playTone(554.37, "sine", 0.1, 0.11, 0.08);
        this.playTone(659.25, "sine", 0.12, 0.12, 0.16);
        this.playTone(880, "triangle", 0.24, 0.14, 0.25);
    },

    // 5. Online test boshlangandagi signal ovozi
    playOnlineStart() {
        if (this.isMuted) return;
        this.playTone(587.33, "triangle", 0.12, 0.13, 0);
        this.playTone(587.33, "triangle", 0.12, 0.13, 0.15);
        this.playTone(880, "triangle", 0.28, 0.15, 0.30);
    },

    // 6. To'g'ri javob ovozi (ovozlar ustma-ust tushmasligi uchun oldingilar tozalanadi)
    playCorrectAnswer() {
        if (this.isMuted) return;
        this.stopAllSounds();
        this.playTone(587.33, "sine", 0.09, 0.12, 0);      // D5
        this.playTone(783.99, "sine", 0.11, 0.13, 0.075);  // G5
        this.playTone(1046.50, "triangle", 0.22, 0.14, 0.155); // C6 (xursandchilik akkordi)
    },

    // 7. Noto'g'ri javob ovozi (ovozlar ustma-ust tushmasligi uchun oldingilar tozalanadi)
    playWrongAnswer() {
        if (this.isMuted) return;
        this.stopAllSounds();
        this.playTone(311.13, "triangle", 0.12, 0.10, 0);    // D#4
        this.playTone(233.08, "sawtooth", 0.22, 0.085, 0.11); // A#3 (xato signali)
    },

    // 7.1. Token / TestCoin mukofoti berilgandagi maxsus 3D oltin tanga ovozi (9-bo'lim talabi)
    playTokenRewardSound() {
        if (this.isMuted) return;
        this.playTone(987.77, "sine", 0.09, 0.13, 0.00);       // B5
        this.playTone(1318.51, "triangle", 0.14, 0.15, 0.07);  // E6
        this.playTone(1567.98, "sine", 0.16, 0.14, 0.16);      // G6
        this.playTone(1975.53, "triangle", 0.34, 0.16, 0.25);  // B6 (oltin tanga jiringlashi)
    },

    // 8. Test tugagandagi ovoz (~2.2 soniya, avtomatik to'xtaydi)
    playQuizFinished() {
        if (this.isMuted) return;
        const now = Date.now();
        if (now < this._completionLockUntil) return;
        this.stopAllSounds();
        this._completionLockUntil = now + 2400;

        this.playTone(523.25, "triangle", 0.16, 0.11, 0);
        this.playTone(659.25, "triangle", 0.16, 0.11, 0.16);
        this.playTone(783.99, "triangle", 0.20, 0.12, 0.32);
        this.playTone(1046.50, "sine", 0.45, 0.13, 0.52);
    },

    // 9. G'oliblar shohsupasi (Podium) va yuqori natija uchun yoqimli g'alaba ohangi
    playFanfare() {
        if (this.isMuted) return;
        const now = Date.now();
        if (now < this._completionLockUntil) return;
        this.stopAllSounds();
        this._completionLockUntil = now + 3500;

        const introNotes = [
            { f: 523.25, d: 0.14, t: 0.00, v: 0.12 },
            { f: 659.25, d: 0.14, t: 0.15, v: 0.12 },
            { f: 783.99, d: 0.14, t: 0.30, v: 0.13 },
            { f: 1046.50, d: 0.32, t: 0.46, v: 0.15 }
        ];
        const melodyNotes = [
            { f: 783.99, d: 0.18, t: 0.88, v: 0.12 },
            { f: 880.00, d: 0.18, t: 1.08, v: 0.13 },
            { f: 987.77, d: 0.20, t: 1.28, v: 0.13 },
            { f: 1046.50, d: 0.55, t: 1.50, v: 0.15 },
            { f: 659.25, d: 0.48, t: 1.52, v: 0.09 },
            { f: 783.99, d: 0.48, t: 1.54, v: 0.09 }
        ];

        [...introNotes, ...melodyNotes].forEach(n => {
            this.playTone(n.f, "triangle", n.d, n.v, n.t);
        });

        this._scheduleTimeout(() => {
            this.activeOscillators.forEach(item => {
                try {
                    if (item.osc) {
                        item.osc.stop();
                        item.osc.disconnect();
                    }
                } catch (e) {}
            });
            this.activeOscillators.clear();
        }, 3200);
    },

    playHappy() {
        this.playJoinSuccess();
    },

    playTick() {
        if (this.isMuted) return;
        this.playTone(820, "sine", 0.035, 0.04, 0);
    },

    // 10. Ko'p javobli savollarda belgilangan variantlar soni mos kelmaganda qisqa, chalg'itmaydigan maxsus signal (3-bo'lim talabi)
    playMultiCountWarning() {
        if (this.isMuted) return;
        this.playTone(660, "triangle", 0.065, 0.085, 0.00);
        this.playTone(520, "sine", 0.095, 0.09, 0.075);
    },

    // 11. 1-4 o'rin Chaqmoq animatsiyasi uchun qisqa elektr uchqun effekti (6.3-bo'lim talabi)
    playLightningSpark() {
        if (this.isMuted) return;
        this.playTone(1174.66, "triangle", 0.055, 0.07, 0.00);
        this.playTone(1567.98, "sine", 0.085, 0.08, 0.05);
    }
};
