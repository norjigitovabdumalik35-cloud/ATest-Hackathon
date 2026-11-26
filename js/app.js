/**
 * ==========================================================================
 * ATEST PLATFORMASI — ASOSIY SPA ILOVA VA BARCHA MODULLAR (js/app.js)
 * Versiya: 4.0 — Ikki bosqichli ro'yxatdan o'tish (Tezkor va To'liq profil),
 * Chap Ustunli Sidebar Navigatsiyasi, Maxsus Admin Paneli, Foydalanuvchilarni
 * Bloklash (30 daqiqa — 7 kun) va 3D Blok Oynasi, Shikoyat va Admin Javobi,
 * Reklama va Reklamalar Tarixi, Vizual Savollar Tahlili hamda Jamoaviy Reyting.
 * ==========================================================================
 */

const BLOCK_DURATION_STEPS = [
    { minutes: 30,    label: "30 daqiqa" },
    { minutes: 60,    label: "1 soat" },
    { minutes: 120,   label: "2 soat" },
    { minutes: 240,   label: "4 soat" },
    { minutes: 360,   label: "6 soat" },
    { minutes: 720,   label: "12 soat" },
    { minutes: 1440,  label: "1 kun" },
    { minutes: 2880,  label: "2 kun" },
    { minutes: 4320,  label: "3 kun" },
    { minutes: 7200,  label: "5 kun" },
    { minutes: 10080, label: "7 kun" }
];

const AtestApp = {
    currentTab: "home",
    completedRoomPodiumIds: new Set(),
    completedSoloSessionIds: new Set(),
    statsActiveMode: "solo",

    // Test Creator holati
    editorDraftId: null,
    editorQuizId: null,
    selectedDraftIdForResume: null,
    pendingImportParsedData: null,
    editorTitle: "",
    editorTime: 20,
    editorShuffleQ: false,
    editorShuffleO: false,
    editorSyncOnline: true,
    editorQuestions: [],
    editorCurrentIndex: 0,
    touchStartX: 0,
    touchEndX: 0,
    isSavingQuiz: false,

    // Start Modal uchun tanlangan test
    pendingStartQuizId: null,
    pendingStartQuizObj: null,

    // Solo Test Engine va Pause/Resume holati
    soloQuiz: null,
    soloQuestions: [],
    soloIndex: 0,
    soloSelectedIds: [],
    soloTimerInterval: null,
    soloRemainingSec: 0,
    soloRemainingMs: 0,
    soloElapsedBeforePauseMs: 0,
    isSoloPaused: false,
    _soloDeadlinePerfMs: 0,
    soloStartTimeMs: 0,
    soloResults: [],
    isSubmittingSolo: false,
    _isRefreshingRoomState: false,
    _pendingRoomRefreshId: null,
    _roomRefreshDebounceTimer: null,
    _multiQuestionDeadlinePerfMs: 0,
    _multiDeadlineForQIndex: -1,
    _lastRenderedMultiSig: "",

    // Online Multiplayer Engine holati
    multiRole: null, // 'ADMIN' yoki 'PARTICIPANT'
    multiTimerInterval: null,
    participantTimerInterval: null,
    roomSyncPollInterval: null,
    adminUsersPollInterval: null,
    pinDisplayInterval: null,
    pinDisplaySecLeft: 300,
    isPinMaskedOnScreen: false,
    homeQuizSearchQuery: "",
    pendingStartModeChoice: "solo",
    pendingQrRoomToken: null,
    _soloSandglassRaf: null,
    _multiSandglassRaf: null,
    soloQuestionStartedAtMs: 0,
    multiSelectedIds: [],
    multiAnsweredCurrent: false,
    multiQuestionStartMs: 0,
    multiMyAnswersLog: [],
    drawerOpen: false,
    isJoiningRoom: false,

    // Admin Users Pagination, Search, Filter & Sort holati
    adminUsersPage: 1,
    adminUsersSearch: "",
    adminUsersSort: "created_desc",
    adminUsersFilter: "all",
    adminUsersTotal: 0,
    pendingBlockTargetUser: null,

    // Bloklangan foydalanuvchi jonli taymeri
    blockCountdownInterval: null,

    // Reklama muharriri holati
    pendingAdImageBlob: null,
    pendingAdExistingImageUrl: null,
    pendingAdExistingStoragePath: null,
    isSavingAd: false,

    // Login tekshiruvi debounce taymeri
    _loginCheckTimeout: null,

    // Tasdiqlash modali callback
    pendingConfirmCallback: null,

    // v5.0: Bildirishnomalar, Do'stlar va Admin sovg'a/xabar holatlari
    activeNotifFilter: "all",
    pendingAdminMsgTarget: null,
    pendingAdminGiftTarget: null,

    init() {
        try { AtestSound.init(); } catch (e) { console.error("[ATest Boot] Sound init xatosi:", e); }
        try { AtestState.init(); } catch (e) { console.error("[ATest Boot] State init xatosi:", e); }
        try { this.bindStaticEvents(); } catch (e) { console.error("[ATest Boot] bindStaticEvents xatosi:", e); }
        try { this.renderHeaderUser(); } catch (e) { console.error("[ATest Boot] renderHeaderUser xatosi:", e); }
        try { this.renderNavigationByRole(); } catch (e) { console.error("[ATest Boot] renderNavigationByRole xatosi:", e); }
        try { this.renderHeaderNotificationBadge(); } catch (e) { console.error("[ATest Boot] renderHeaderNotificationBadge xatosi:", e); }
        try { this.renderHomeAdBanner(); } catch (e) { console.error("[ATest Boot] renderHomeAdBanner xatosi:", e); }

        window.addEventListener("popstate", () => {
            if (!AtestState.currentUser) {
                this.showOnboardingScreen();
            }
        });

        window.addEventListener("pagehide", () => {
            this.flushActiveStatesBeforeUnload();
        });
        window.addEventListener("beforeunload", () => {
            this.flushActiveStatesBeforeUnload();
        });

        if (!AtestState.currentUser) {
            this.showOnboardingScreen();
        } else {
            this.hideOnboardingScreen();
            this.checkAndShowBlockedOverlay();
            this.routeUserByRoleIfNeeded(AtestState.currentUser.role, true);
            this.checkAndRestoreActiveSessionsOnStartup();
        }
    },

    routeUserByRoleIfNeeded(role, isInitial = false) {
        if (AtestState.isCurrentUserBlocked()) {
            this.checkAndShowBlockedOverlay();
            return;
        }
        if (role === "admin" && isInitial) {
            this.switchTab("home");
        } else {
            this.switchTab(this.currentTab || "home");
        }
    },

    onUserSignedOut() {
        this.stopSoloTimer();
        this.stopMultiplayerIntervals();
        this.stopAdminUsersAutoRefresh();
        if (this.blockCountdownInterval) clearInterval(this.blockCountdownInterval);
        this.closeMobileSidebar();
        this.clearSensitiveUIState();
        this.renderHeaderUser();
        this.renderNavigationByRole();
        document.getElementById("blocked-user-screen").classList.add("hidden");
        this.showOnboardingScreen();
    },

    clearSensitiveUIState() {
        const fieldsToClear = [
            "welcome-name-input", "auth-login-username", "auth-login-password",
            "prof-edit-firstname", "prof-edit-lastname", "prof-edit-nickname",
            "prof-edit-institution", "prof-edit-birthyear", "prof-edit-login",
            "prof-edit-password", "admin-auth-email", "admin-auth-password",
            "join-pin-input", "blocked-appeal-textarea", "block-reason-input"
        ];
        fieldsToClear.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = "";
        });
        const dispName = document.getElementById("profile-display-name");
        if (dispName) dispName.textContent = "Foydalanuvchi";
        const avatarBig = document.getElementById("profile-avatar-big");
        if (avatarBig) avatarBig.textContent = "U";
        const adminCards = document.getElementById("admin-users-cards-list");
        if (adminCards) adminCards.innerHTML = "";
    },

    bindStaticEvents() {
        // 1. Chap Sidebar va Yuqori Sticky 3-Tugmali Navigatsiya Tugmalari
        document.querySelectorAll(".app-sidebar .nav-item, .header-three-nav .nav-item, #header-support-top-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                AtestSound.playClick();
                this.closeMobileSidebar();
                const tab = btn.getAttribute("data-tab");
                if (tab === "create") {
                    this.openCreatorNew();
                } else {
                    this.switchTab(tab);
                }
            });
        });

        const headerBrandHome = document.getElementById("header-brand-home-trigger");
        if (headerBrandHome) {
            headerBrandHome.addEventListener("click", () => {
                AtestSound.playClick();
                if (AtestState.currentUser) {
                    this.switchTab("home");
                }
            });
        }

        // Mobil Sidebar Ochish / Yopish
        const mobileMenuBtn = document.getElementById("mobile-sidebar-toggle-btn");
        if (mobileMenuBtn) {
            mobileMenuBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.openMobileSidebar();
            });
        }
        const mobileCloseBtn = document.getElementById("sidebar-mobile-close-btn");
        if (mobileCloseBtn) {
            mobileCloseBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.closeMobileSidebar();
            });
        }
        const mobileBackdrop = document.getElementById("sidebar-mobile-backdrop");
        if (mobileBackdrop) {
            mobileBackdrop.addEventListener("click", () => {
                this.closeMobileSidebar();
            });
        }

        // 2. Onboarding (1-bosqich tezkor kirish va Login/Parol)
        document.querySelectorAll(".example-chip").forEach(chip => {
            chip.addEventListener("click", () => {
                AtestSound.playClick();
                const sample = chip.getAttribute("data-sample");
                const inp = document.getElementById("welcome-name-input");
                if (inp && sample) {
                    inp.value = sample;
                    inp.focus();
                }
            });
        });

        const welcomeSubmitBtn = document.getElementById("welcome-name-submit-btn");
        if (welcomeSubmitBtn) {
            welcomeSubmitBtn.addEventListener("click", () => {
                this.handleWelcomeNameSubmit();
            });
        }
        const welcomeInput = document.getElementById("welcome-name-input");
        if (welcomeInput) {
            welcomeInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    this.handleWelcomeNameSubmit();
                }
            });
        }

        const switchToLoginBtn = document.getElementById("switch-to-login-panel-btn");
        if (switchToLoginBtn) {
            switchToLoginBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("auth-panel-quick").classList.add("hidden");
                document.getElementById("auth-panel-login").classList.remove("hidden");
                document.getElementById("auth-login-username").focus();
            });
        }

        const switchToQuickBtn = document.getElementById("switch-to-quick-panel-btn");
        if (switchToQuickBtn) {
            switchToQuickBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("auth-panel-login").classList.add("hidden");
                document.getElementById("auth-panel-quick").classList.remove("hidden");
                document.getElementById("welcome-name-input").focus();
            });
        }

        const loginSubmitBtn = document.getElementById("auth-login-submit-btn");
        if (loginSubmitBtn) {
            loginSubmitBtn.addEventListener("click", () => {
                this.handleCredentialsLoginSubmit();
            });
        }
        const loginPassInput = document.getElementById("auth-login-password");
        if (loginPassInput) {
            loginPassInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    this.handleCredentialsLoginSubmit();
                }
            });
        }

        // 3. Home tezkor tugmalar
        const homePlusBtn = document.getElementById("home-create-plus-btn");
        if (homePlusBtn) {
            homePlusBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.openCreatorNew();
            });
        }

        const quickJoinBtn = document.getElementById("home-quick-join-btn");
        if (quickJoinBtn) {
            quickJoinBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.switchTab("join");
            });
        }

        // 4. Ovoz Mute/Unmute tugmalari
        const muteBtn = document.getElementById("header-mute-btn");
        if (muteBtn) {
            muteBtn.addEventListener("click", () => {
                const muted = AtestSound.toggleMute();
                this.showToast(muted ? "Ovoz effektlari o'chirildi" : "Ovoz effektlari yoqildi", "info");
            });
        }

        const profMuteBtn = document.getElementById("profile-toggle-mute-btn");
        if (profMuteBtn) {
            profMuteBtn.addEventListener("click", () => {
                const muted = AtestSound.toggleMute();
                this.showToast(muted ? "Ovoz effektlari o'chirildi" : "Ovoz effektlari yoqildi", "info");
            });
        }

        // 5. Maxsus Admin Autentifikatsiya modali
        document.getElementById("close-admin-auth-modal-btn").addEventListener("click", () => {
            AtestSound.playClick();
            document.getElementById("admin-auth-modal").classList.add("hidden");
            if (!AtestState.currentUser) {
                this.showOnboardingScreen();
            }
        });

        document.getElementById("admin-auth-submit-btn").addEventListener("click", () => {
            this.handleAdminAuthSubmit();
        });

        ["admin-auth-email", "admin-auth-password"].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener("keydown", (e) => {
                    if (e.key === "Enter") {
                        e.preventDefault();
                        this.handleAdminAuthSubmit();
                    }
                });
            }
        });

        // 6. Tasdiqlash modali
        document.getElementById("confirm-modal-cancel-btn").addEventListener("click", () => {
            AtestSound.playClick();
            this.closeConfirmModal();
        });

        document.getElementById("confirm-modal-accept-btn").addEventListener("click", () => {
            AtestSound.playClick();
            const cb = this.pendingConfirmCallback;
            this.closeConfirmModal();
            if (typeof cb === "function") {
                cb();
            }
        });

        // 7. Creator ichidagi tugmalar
        document.getElementById("creator-add-question-btn").addEventListener("click", () => {
            AtestSound.playClick();
            this.saveCurrentEditorQuestionInputs();
            this.editorQuestions.push(this.createBlankQuestion());
            this.editorCurrentIndex = this.editorQuestions.length - 1;
            this.renderCreator();
        });

        document.getElementById("creator-prev-q-btn").addEventListener("click", () => {
            if (this.editorCurrentIndex > 0) {
                AtestSound.playClick();
                this.saveCurrentEditorQuestionInputs();
                this.editorCurrentIndex--;
                this.renderCreator();
            }
        });

        document.getElementById("creator-next-q-btn").addEventListener("click", () => {
            if (this.editorCurrentIndex < this.editorQuestions.length - 1) {
                AtestSound.playClick();
                this.saveCurrentEditorQuestionInputs();
                this.editorCurrentIndex++;
                this.renderCreator();
            }
        });

        document.getElementById("creator-delete-q-btn").addEventListener("click", () => {
            if (this.editorQuestions.length <= 1) {
                AtestSound.playWrongAnswer();
                this.showToast("Testda kamida 1 ta savol bo'lishi shart!", "warning");
                return;
            }
            AtestSound.playClick();
            this.editorQuestions.splice(this.editorCurrentIndex, 1);
            if (this.editorCurrentIndex >= this.editorQuestions.length) {
                this.editorCurrentIndex = this.editorQuestions.length - 1;
            }
            this.renderCreator();
        });

        document.getElementById("creator-bottom-add-opt-btn").addEventListener("click", () => {
            this.addOptionAt(this.editorQuestions[this.editorCurrentIndex].options.length - 1);
        });

        document.getElementById("creator-finish-btn").addEventListener("click", () => {
            this.openFinishModal();
        });

        document.getElementById("close-finish-modal-btn").addEventListener("click", () => {
            document.getElementById("finish-config-modal").classList.add("hidden");
        });

        const timerSlider = document.getElementById("config-timer-slider");
        const timerInput = document.getElementById("config-timer-input");
        timerSlider.addEventListener("input", () => {
            timerInput.value = timerSlider.value;
        });
        timerInput.addEventListener("input", () => {
            let val = parseInt(timerInput.value, 10) || 20;
            if (val < 5) val = 5;
            if (val > 100) val = 100;
            timerSlider.value = val;
        });

        document.getElementById("save-final-quiz-btn").addEventListener("click", () => {
            this.saveFinalQuiz();
        });

        const swipeArea = document.getElementById("creator-swipe-area");
        swipeArea.addEventListener("touchstart", (e) => {
            this.touchStartX = e.changedTouches[0].screenX;
        }, { passive: true });

        swipeArea.addEventListener("touchend", (e) => {
            this.touchEndX = e.changedTouches[0].screenX;
            const diff = this.touchStartX - this.touchEndX;
            if (Math.abs(diff) > 65) {
                this.saveCurrentEditorQuestionInputs();
                if (diff > 0 && this.editorCurrentIndex < this.editorQuestions.length - 1) {
                    AtestSound.playClick();
                    this.editorCurrentIndex++;
                    this.renderCreator();
                } else if (diff < 0 && this.editorCurrentIndex > 0) {
                    AtestSound.playClick();
                    this.editorCurrentIndex--;
                    this.renderCreator();
                }
            }
        }, { passive: true });

        // 8. Start Mode Modal (Solo vs Online)
        document.getElementById("close-start-mode-modal").addEventListener("click", () => {
            document.getElementById("start-mode-modal").classList.add("hidden");
        });

        document.getElementById("start-solo-mode-btn").addEventListener("click", () => {
            document.getElementById("start-mode-modal").classList.add("hidden");
            if (this.pendingStartQuizId) {
                this.startSoloQuiz(this.pendingStartQuizId);
            }
        });

        document.getElementById("start-online-mode-btn").addEventListener("click", () => {
            document.getElementById("start-mode-modal").classList.add("hidden");
            if (this.pendingStartQuizId) {
                this.createOnlineRoomAsAdmin(this.pendingStartQuizId);
            }
        });

        // 9. Solo Play Controls (Pause / Resume / Cancel / Submit)
        document.getElementById("solo-submit-answer-btn").addEventListener("click", () => {
            if (this.isSoloPaused) return;
            this.submitSoloCurrentAnswer();
        });

        const soloPauseBtn = document.getElementById("solo-pause-btn");
        if (soloPauseBtn) {
            soloPauseBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.toggleSoloPause();
            });
        }

        const soloInlineResumeBtn = document.getElementById("solo-inline-resume-btn");
        if (soloInlineResumeBtn) {
            soloInlineResumeBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.resumeSoloQuizFromPause();
            });
        }

        const soloInlineCancelBtn = document.getElementById("solo-inline-cancel-btn");
        if (soloInlineCancelBtn) {
            soloInlineCancelBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.promptCancelPausedSoloQuiz();
            });
        }

        document.getElementById("solo-quit-btn").addEventListener("click", () => {
            AtestSound.playClick();
            this.pauseSoloQuiz(true);
        });

        const soloHomeBtn = document.getElementById("solo-res-home-btn");
        if (soloHomeBtn) {
            soloHomeBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.switchTab("home");
            });
        }

        // 10. Join Room PIN
        document.getElementById("join-room-submit-btn").addEventListener("click", () => {
            this.joinOnlineRoomByPin();
        });

        const joinPinInput = document.getElementById("join-pin-input");
        if (joinPinInput) {
            joinPinInput.addEventListener("input", () => {
                joinPinInput.value = joinPinInput.value.replace(/\D/g, "").slice(0, 6);
            });
            joinPinInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    this.joinOnlineRoomByPin();
                }
            });
        }

        // 11. Multiplayer Lobby va Admin Controls
        document.getElementById("admin-show-pin-btn").addEventListener("click", () => {
            this.revealPinForOneMinute();
        });

        document.getElementById("admin-refresh-pin-btn").addEventListener("click", () => {
            this.regenerateRoomPin();
        });

        document.getElementById("admin-start-room-btn").addEventListener("click", () => {
            this.adminStartMultiplayerQuiz();
        });

        document.getElementById("lobby-leave-btn").addEventListener("click", () => {
            this.leaveMultiplayerRoom();
        });

        document.getElementById("admin-pause-btn").addEventListener("click", () => {
            this.adminTogglePause();
        });

        document.getElementById("admin-next-q-btn").addEventListener("click", () => {
            this.adminAdvanceNextQuestion();
        });

        document.getElementById("admin-stop-btn").addEventListener("click", () => {
            this.adminStopQuizEarly();
        });

        document.getElementById("multi-submit-answer-btn").addEventListener("click", () => {
            this.participantSubmitAnswer();
        });

        document.getElementById("toggle-leaderboard-drawer-btn").addEventListener("click", () => {
            this.toggleLeaderboardDrawer(true);
        });

        document.getElementById("close-leaderboard-drawer-btn").addEventListener("click", () => {
            this.toggleLeaderboardDrawer(false);
        });

        document.getElementById("podium-home-btn").addEventListener("click", () => {
            this.switchTab("home");
        });

        // 12. Statistics Tabs & Delete All
        document.getElementById("stats-tab-solo").addEventListener("click", () => {
            AtestSound.playClick();
            this.renderStats("solo");
        });
        document.getElementById("stats-tab-multi").addEventListener("click", () => {
            AtestSound.playClick();
            this.renderStats("multi");
        });
        document.getElementById("stats-clear-all-btn").addEventListener("click", () => {
            AtestSound.playClick();
            this.promptClearAllHistory();
        });

        // 13. Yangi Profil va 2-bosqich Ro'yxatdan o'tish
        const toggleProfEditBtn = document.getElementById("toggle-profile-edit-btn");
        if (toggleProfEditBtn) {
            toggleProfEditBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.openProfileFullEditForm();
            });
        }
        const closeProfEditBtn = document.getElementById("close-profile-edit-btn");
        if (closeProfEditBtn) {
            closeProfEditBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("profile-full-form-card").classList.add("hidden");
            });
        }

        // Profil rasmi yuklash va o'chirish
        const avatarUploadBtn = document.getElementById("profile-avatar-upload-btn");
        const avatarFileInput = document.getElementById("profile-avatar-file-input");
        if (avatarUploadBtn && avatarFileInput) {
            avatarUploadBtn.addEventListener("click", () => {
                AtestSound.playClick();
                avatarFileInput.click();
            });
            avatarFileInput.addEventListener("change", (e) => {
                const file = e.target.files && e.target.files[0];
                if (file) {
                    this.handleProfileAvatarUpload(file);
                }
                avatarFileInput.value = "";
            });
        }

        const avatarRemoveBtn = document.getElementById("profile-avatar-remove-btn");
        if (avatarRemoveBtn) {
            avatarRemoveBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.handleProfileAvatarRemove();
            });
        }

        // Ism va Familiya o'zgarganda avtomatik login variantlarini taklif qilish
        ["prof-edit-firstname", "prof-edit-lastname", "prof-edit-birthyear"].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener("input", () => {
                    this.refreshLoginSuggestionsUI();
                });
            }
        });

        const profLoginInput = document.getElementById("prof-edit-login");
        if (profLoginInput) {
            profLoginInput.addEventListener("input", () => {
                clearTimeout(this._loginCheckTimeout);
                this._loginCheckTimeout = setTimeout(() => {
                    this.validateLoginFieldRealtime(profLoginInput.value);
                }, 250);
            });
        }

        const saveFullProfBtn = document.getElementById("prof-save-full-btn");
        if (saveFullProfBtn) {
            saveFullProfBtn.addEventListener("click", () => {
                this.handleSaveFullProfileForm();
            });
        }

        // 5-BO'LIM: Profil menyusida Username (login_username) bevosita tahrirlash tugmalari
        const inlineEditUsernameBtn = document.getElementById("profile-inline-edit-username-btn");
        const inlineUsernameBox = document.getElementById("profile-username-inline-editor");
        const inlineUsernameInput = document.getElementById("profile-inline-username-input");
        const inlineUsernameSaveBtn = document.getElementById("profile-inline-username-save-btn");
        const inlineUsernameCancelBtn = document.getElementById("profile-inline-username-cancel-btn");
        const inlineUsernameMsg = document.getElementById("profile-inline-username-msg");

        if (inlineEditUsernameBtn && inlineUsernameBox && inlineUsernameInput) {
            inlineEditUsernameBtn.addEventListener("click", () => {
                AtestSound.playClick();
                const curU = AtestState.currentUser;
                inlineUsernameInput.value = (curU && curU.login_username) ? curU.login_username : "";
                if (inlineUsernameMsg) inlineUsernameMsg.textContent = "";
                inlineUsernameBox.classList.remove("hidden");
                inlineUsernameInput.focus();
            });
        }

        if (inlineUsernameCancelBtn && inlineUsernameBox) {
            inlineUsernameCancelBtn.addEventListener("click", () => {
                AtestSound.playClick();
                inlineUsernameBox.classList.add("hidden");
                if (inlineUsernameMsg) inlineUsernameMsg.textContent = "";
            });
        }

        if (inlineUsernameInput) {
            inlineUsernameInput.addEventListener("input", () => {
                clearTimeout(this._inlineUsernameCheckTimeout);
                this._inlineUsernameCheckTimeout = setTimeout(async () => {
                    const val = inlineUsernameInput.value.trim();
                    if (!inlineUsernameMsg) return;
                    if (!val) {
                        inlineUsernameMsg.textContent = "";
                        return;
                    }
                    const res = await AtestState.checkLoginAvailability(val);
                    inlineUsernameMsg.style.color = res.available ? "var(--success-color)" : "var(--danger-color)";
                    inlineUsernameMsg.innerHTML = res.available
                        ? `${AtestIcons.svg("check", 14)} <span>Username bo‘sh</span>`
                        : `${AtestIcons.svg("x", 14)} <span>${this.escapeHtml(res.reason)}</span>`;
                }, 220);
            });
            inlineUsernameInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    this.handleInlineUsernameSave();
                }
            });
        }

        if (inlineUsernameSaveBtn) {
            inlineUsernameSaveBtn.addEventListener("click", () => {
                this.handleInlineUsernameSave();
            });
        }

        const logoutBtn = document.getElementById("profile-logout-btn");
        if (logoutBtn) {
            logoutBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.promptUserLogout();
            });
        }

        // 14. Admin Foydalanuvchilar Bo'limi va Bloklash Modali
        const searchInput = document.getElementById("admin-users-search-input");
        if (searchInput) {
            searchInput.addEventListener("input", () => {
                this.adminUsersSearch = searchInput.value;
                this.adminUsersPage = 1;
                this.renderAdminUsersSection();
            });
        }

        const filterSelect = document.getElementById("admin-users-filter-select");
        if (filterSelect) {
            filterSelect.addEventListener("change", () => {
                this.adminUsersFilter = filterSelect.value;
                this.adminUsersPage = 1;
                this.renderAdminUsersSection();
            });
        }

        const sortSelect = document.getElementById("admin-users-sort-select");
        if (sortSelect) {
            sortSelect.addEventListener("change", () => {
                this.adminUsersSort = sortSelect.value;
                this.adminUsersPage = 1;
                this.renderAdminUsersSection();
            });
        }

        document.getElementById("admin-refresh-users-btn").addEventListener("click", () => {
            AtestSound.playClick();
            this.renderAdminUsersSection();
        });

        document.getElementById("admin-prev-page-btn").addEventListener("click", () => {
            if (this.adminUsersPage > 1) {
                AtestSound.playClick();
                this.adminUsersPage--;
                this.renderAdminUsersSection();
            }
        });

        document.getElementById("admin-next-page-btn").addEventListener("click", () => {
            const pageSize = ATEST_CONFIG.ADMIN_USERS_PAGE_SIZE || 12;
            const maxPage = Math.max(1, Math.ceil(this.adminUsersTotal / pageSize));
            if (this.adminUsersPage < maxPage) {
                AtestSound.playClick();
                this.adminUsersPage++;
                this.renderAdminUsersSection();
            }
        });

        // Bloklash modali va slider
        document.getElementById("close-block-user-modal-btn").addEventListener("click", () => {
            AtestSound.playClick();
            document.getElementById("block-user-modal").classList.add("hidden");
        });

        const blockSlider = document.getElementById("block-duration-slider");
        if (blockSlider) {
            blockSlider.addEventListener("input", () => {
                this.updateBlockSliderLabel(parseInt(blockSlider.value, 10));
            });
        }

        document.querySelectorAll(".block-dur-preset").forEach(chip => {
            chip.addEventListener("click", () => {
                AtestSound.playClick();
                const stepIdx = parseInt(chip.getAttribute("data-step"), 10) || 0;
                const slider = document.getElementById("block-duration-slider");
                if (slider) slider.value = stepIdx;
                this.updateBlockSliderLabel(stepIdx);
            });
        });

        document.getElementById("confirm-block-user-btn").addEventListener("click", () => {
            this.handleAdminConfirmBlockUser();
        });

        // Admin Shikoyatlar modali
        document.getElementById("close-admin-appeals-modal-btn").addEventListener("click", () => {
            AtestSound.playClick();
            document.getElementById("admin-appeals-modal").classList.add("hidden");
        });

        // 15. Bloklangan foydalanuvchi oynasi tugmalari
        const toggleAppealBtn = document.getElementById("toggle-appeal-form-btn");
        if (toggleAppealBtn) {
            toggleAppealBtn.addEventListener("click", () => {
                AtestSound.playClick();
                const formWrap = document.getElementById("blocked-appeal-form-wrap");
                formWrap.classList.toggle("hidden");
                if (!formWrap.classList.contains("hidden")) {
                    document.getElementById("blocked-appeal-textarea").focus();
                }
            });
        }

        const submitAppealBtn = document.getElementById("submit-appeal-btn");
        if (submitAppealBtn) {
            submitAppealBtn.addEventListener("click", () => {
                this.handleBlockedUserSubmitAppeal();
            });
        }

        const blockedLogoutBtn = document.getElementById("blocked-logout-btn");
        if (blockedLogoutBtn) {
            blockedLogoutBtn.addEventListener("click", async () => {
                AtestSound.playClick();
                await AtestState.signOutUser();
                this.onUserSignedOut();
            });
        }

        // 16. Admin Reklama va Reklamalar Tarixi Bo'limlari
        const adGalleryBtn = document.getElementById("ad-choose-gallery-btn");
        const adFileInput = document.getElementById("ad-image-file-input");
        if (adGalleryBtn && adFileInput) {
            adGalleryBtn.addEventListener("click", () => {
                AtestSound.playClick();
                adFileInput.click();
            });
            adFileInput.addEventListener("change", (e) => {
                const file = e.target.files && e.target.files[0];
                if (file) {
                    this.handleAdImageSelected(file);
                }
                adFileInput.value = "";
            });
        }

        const adPasteBtn = document.getElementById("ad-paste-clipboard-btn");
        if (adPasteBtn) {
            adPasteBtn.addEventListener("click", () => {
                this.handleAdPasteFromClipboardButton();
            });
        }

        // Sahifada Reklama bo'limi ochiqligida Ctrl+V (paste) orqali rasm joylashtirish
        window.addEventListener("paste", (e) => {
            if (this.currentTab !== "ads-create") return;
            const items = (e.clipboardData || window.clipboardData || {}).items;
            if (!items) return;
            for (let i = 0; i < items.length; i++) {
                if (items[i].type && items[i].type.startsWith("image/")) {
                    const blob = items[i].getAsFile();
                    if (blob) {
                        e.preventDefault();
                        this.handleAdImageSelected(blob);
                        break;
                    }
                }
            }
        });

        const adRemoveImgBtn = document.getElementById("ad-remove-image-btn");
        if (adRemoveImgBtn) {
            adRemoveImgBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.pendingAdImageBlob = null;
                this.pendingAdExistingImageUrl = null;
                this.pendingAdExistingStoragePath = null;
                document.getElementById("ad-image-preview-box").classList.add("hidden");
                document.getElementById("ad-image-preview-img").src = "";
            });
        }

        const adDurSlider = document.getElementById("ad-duration-slider");
        if (adDurSlider) {
            adDurSlider.addEventListener("input", () => {
                this.updateAdDurationSliderUI(parseInt(adDurSlider.value, 10) || 7);
            });
        }

        document.querySelectorAll(".ad-dur-preset").forEach(chip => {
            chip.addEventListener("click", () => {
                AtestSound.playClick();
                const days = parseInt(chip.getAttribute("data-days"), 10) || 7;
                const slider = document.getElementById("ad-duration-slider");
                if (slider) slider.value = days;
                this.updateAdDurationSliderUI(days);
            });
        });

        document.getElementById("ad-save-submit-btn").addEventListener("click", () => {
            this.handleSaveAdvertisement();
        });

        document.getElementById("ad-cancel-edit-btn").addEventListener("click", () => {
            AtestSound.playClick();
            this.resetAdCreateForm();
        });

        document.getElementById("ad-go-history-btn").addEventListener("click", () => {
            AtestSound.playClick();
            this.switchTab("ads-history");
        });

        document.getElementById("ads-new-create-btn").addEventListener("click", () => {
            AtestSound.playClick();
            this.resetAdCreateForm();
            this.switchTab("ads-create");
        });

        document.getElementById("ads-clean-expired-btn").addEventListener("click", () => {
            AtestSound.playClick();
            this.handleCleanExpiredAds();
        });

        const devRefreshBtn = document.getElementById("dev-refresh-btn");
        if (devRefreshBtn) {
            devRefreshBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.renderDeveloperSection();
            });
        }

        // 17. v5.0: Bildirishnomalar menyusi, Do'stlar tizimi, Online taklif va Admin sovg'a/xabar
        this.bindV5FeaturesEvents();
        this.bindV8ModernizationEvents();
    },

    /* ==========================================================================
       MOBIL SIDEBAR BOSHQARUVI
       ========================================================================== */
    openMobileSidebar() {
        const sb = document.getElementById("app-left-sidebar");
        const bd = document.getElementById("sidebar-mobile-backdrop");
        if (sb) sb.classList.add("mobile-open");
        if (bd) bd.classList.remove("hidden");
    },

    closeMobileSidebar() {
        const sb = document.getElementById("app-left-sidebar");
        const bd = document.getElementById("sidebar-mobile-backdrop");
        if (sb) sb.classList.remove("mobile-open");
        if (bd) bd.classList.add("hidden");
    },

    /* ==========================================================================
       1-BOSQICH TEZKOR RO'YXATDAN O'TISH VA LOGIN/PAROL BILAN KIRISH
       ========================================================================== */
    showOnboardingScreen() {
        const mainShell = document.getElementById("main-app-shell");
        const onboardingEl = document.getElementById("view-onboarding");
        if (mainShell) mainShell.classList.add("hidden");
        if (onboardingEl) onboardingEl.classList.remove("hidden");
        document.getElementById("auth-panel-quick").classList.remove("hidden");
        document.getElementById("auth-panel-login").classList.add("hidden");
    },

    hideOnboardingScreen() {
        const mainShell = document.getElementById("main-app-shell");
        const onboardingEl = document.getElementById("view-onboarding");
        if (onboardingEl) onboardingEl.classList.add("hidden");
        if (mainShell) mainShell.classList.remove("hidden");
    },

    async handleWelcomeNameSubmit() {
        const inp = document.getElementById("welcome-name-input");
        const val = inp ? inp.value.trim() : "";

        if (!val) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, davom etish uchun ismingiz yoki nickname'ingizni kiriting!", "warning");
            return;
        }

        const btn = document.getElementById("welcome-name-submit-btn");
        btn.disabled = true;
        try {
            // 3-BO'LIM TALABI: Server orqali tekshiriladi, frontendda admin email/login ko'rsatilmaydi!
            const isAdminChallenge = await AtestState.checkIsAdminChallengeOnServer(val);
            if (isAdminChallenge) {
                AtestSound.playClick();
                this.openAdminAuthModal("");
                return;
            }
            await AtestState.registerUserByName(val, true);
            this.hideOnboardingScreen();
            this.renderHeaderUser();
            this.renderNavigationByRole();
            this.checkAndShowBlockedOverlay();
            AtestSound.playJoinSuccess();
            if (this.pendingQrRoomToken) {
                const { roomToken, urlPin } = this.pendingQrRoomToken;
                this.pendingQrRoomToken = null;
                const qrModal = document.getElementById("qr-nickname-modal");
                if (qrModal) qrModal.classList.add("hidden");
                await this.executeJoinRoomFromQrToken(roomToken, urlPin);
                return;
            }
            this.switchTab("home");
            this.showToast(`Xush kelibsiz, ${val}! Online testlarda qatnashishingiz mumkin.`, "success");
        } catch (err) {
            if (err.message === "ADMIN_INTERCEPT") {
                this.openAdminAuthModal();
                return;
            }
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Xatolik yuz berdi", "error");
        } finally {
            btn.disabled = false;
        }
    },

    async handleCredentialsLoginSubmit() {
        const loginVal = document.getElementById("auth-login-username").value.trim();
        const passVal = document.getElementById("auth-login-password").value;

        if (!loginVal) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, login yoki email manzilingizni kiriting!", "warning");
            return;
        }
        if (!passVal && (await AtestState.checkIsAdminChallengeOnServer(loginVal))) {
            AtestSound.playClick();
            this.openAdminAuthModal("");
            return;
        }
        if (!passVal) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, parolingizni kiriting!", "warning");
            return;
        }

        const btn = document.getElementById("auth-login-submit-btn");
        btn.disabled = true;
        btn.innerHTML = `${AtestIcons.svg("clock", 18)} <span>Tekshirilmoqda...</span>`;

        try {
            const user = await AtestState.loginWithCredentials(loginVal, passVal);
            this.hideOnboardingScreen();
            this.renderHeaderUser();
            this.renderNavigationByRole();
            this.checkAndShowBlockedOverlay();
            if (user && user.role === "admin") {
                AtestSound.playFanfare();
                this.showToast("Xush kelibsiz, Administrator!", "success");
                this.switchTab("users");
            } else {
                AtestSound.playJoinSuccess();
                this.switchTab("home");
                this.showToast(`Xush kelibsiz, ${user.full_name || user.nickname}!`, "success");
            }
        } catch (err) {
            if (err.message === "ADMIN_INTERCEPT") {
                this.openAdminAuthModal();
                return;
            }
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Login yoki parol noto'g'ri!", "error");
        } finally {
            btn.disabled = false;
            btn.innerHTML = `<span>Tizimga Kirish</span> ${AtestIcons.svg("arrow-right", 18)}`;
        }
    },

    /* ==========================================================================
       BLOKLANGAN FOYDALANUVCHI 3D OYNASI VA SHIKOYAT YUBORISH
       ========================================================================== */
    checkAndShowBlockedOverlay() {
        const overlay = document.getElementById("blocked-user-screen");
        if (!overlay) return;

        if (!AtestState.currentUser || !AtestState.isCurrentUserBlocked()) {
            overlay.classList.add("hidden");
            if (this.blockCountdownInterval) {
                clearInterval(this.blockCountdownInterval);
                this.blockCountdownInterval = null;
            }
            return;
        }

        const u = AtestState.currentUser;
        const startParts = AtestState.formatDateTimeParts(u.blocked_at);
        const endParts = AtestState.formatDateTimeParts(u.blocked_until);

        document.getElementById("blocked-info-reason").textContent = u.blocked_reason || "Qoidabuzarlik sababli vaqtincha cheklov";
        document.getElementById("blocked-info-start-date").textContent = startParts.date;
        document.getElementById("blocked-info-start-time").textContent = startParts.time;
        document.getElementById("blocked-info-end-date").textContent = endParts.date;
        document.getElementById("blocked-info-end-time").textContent = endParts.time;

        overlay.classList.remove("hidden");
        this.renderBlockedUserAppealsHistory();
        this.startBlockedUserCountdown();
    },

    startBlockedUserCountdown() {
        if (this.blockCountdownInterval) clearInterval(this.blockCountdownInterval);
        const updateTick = () => {
            const u = AtestState.currentUser;
            if (!u || !u.is_blocked || !u.blocked_until) {
                this.checkAndShowBlockedOverlay();
                return;
            }
            const diffMs = new Date(u.blocked_until).getTime() - Date.now();
            if (diffMs <= 0) {
                AtestState.checkAndAutoExpireCurrentUserBlock();
                this.checkAndShowBlockedOverlay();
                this.showToast("Blok muddati tugadi! Profilingiz qayta faollashtirildi.", "success");
                return;
            }
            const totalSec = Math.floor(diffMs / 1000);
            const days = Math.floor(totalSec / 86400);
            const hours = Math.floor((totalSec % 86400) / 3600);
            const mins = Math.floor((totalSec % 3600) / 60);
            const secs = totalSec % 60;

            const parts = [];
            if (days > 0) parts.push(`${days} kun`);
            parts.push(`${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`);

            const timerEl = document.getElementById("blocked-info-countdown");
            if (timerEl) {
                timerEl.textContent = parts.join(" ");
            }
        };
        updateTick();
        this.blockCountdownInterval = setInterval(updateTick, 1000);
    },

    async handleBlockedUserSubmitAppeal() {
        const ta = document.getElementById("blocked-appeal-textarea");
        const text = ta ? ta.value.trim() : "";
        if (!text) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, shikoyat matnini yozing!", "warning");
            return;
        }
        const btn = document.getElementById("submit-appeal-btn");
        btn.disabled = true;
        try {
            await AtestState.submitUserBlockAppeal(text);
            ta.value = "";
            document.getElementById("blocked-appeal-form-wrap").classList.add("hidden");
            this.renderBlockedUserAppealsHistory();
            AtestSound.playHappy();
            this.showToast("Shikoyatingiz administratorga muvaffaqiyatli yuborildi!", "success");
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message, "error");
        } finally {
            btn.disabled = false;
        }
    },

    renderBlockedUserAppealsHistory() {
        const box = document.getElementById("blocked-appeals-history");
        if (!box || !AtestState.currentUser) return;

        const myAppeals = AtestState.userAppeals.filter(a => a.user_id === AtestState.currentUser.id);
        if (myAppeals.length === 0) {
            box.innerHTML = "";
            return;
        }

        box.innerHTML = myAppeals.map(a => `
            <div style="padding:12px 14px; border-radius:12px; background:var(--bg-secondary); border:1px solid var(--border-color);">
                <div style="font-size:12.5px; color:var(--text-secondary); margin-bottom:4px;">
                    Sizning murojaatingiz (${this.escapeHtml(AtestState.formatDateTimeParts(a.created_at).full)}):
                </div>
                <div style="font-weight:700; font-size:14.5px; color:var(--text-primary);">${this.escapeHtml(a.appeal_text)}</div>
                ${a.admin_reply ? `
                    <div style="margin-top:8px; padding:8px 12px; border-radius:10px; background:var(--success-soft); border:1px solid #a7f3d0;">
                        <div style="font-size:12px; font-weight:700; color:var(--success-color); display:flex; align-items:center; gap:5px;">${AtestIcons.svg("shield-check", 14)} <span>Administrator javobi:</span></div>
                        <div style="font-size:14px; font-weight:700; color:var(--text-primary); margin-top:2px;">${this.escapeHtml(a.admin_reply)}</div>
                    </div>
                ` : `
                    <div style="margin-top:6px; font-size:12.5px; color:var(--warning-color); font-weight:700; display:flex; align-items:center; gap:5px;">${AtestIcons.svg("clock", 14)} <span>Administrator ko'rib chiqmoqda...</span></div>
                `}
            </div>
        `).join("");
    },

    onAppealsUpdated() {
        this.renderNavigationByRole();
        this.renderBlockedUserAppealsHistory();
        if (this.currentTab === "profile") {
            this.renderProfile();
        } else if (this.currentTab === "users") {
            this.renderAdminUsersSection();
        }
    },

    /* ==========================================================================
       SPA NAVIGATION, SIDEBAR VA HEADER HOLATI
       ========================================================================== */
    switchTab(tabName) {
        if (!AtestState.currentUser) {
            this.showOnboardingScreen();
            return;
        }

        if (AtestState.isCurrentUserBlocked()) {
            this.checkAndShowBlockedOverlay();
            return;
        }

        const adminOnlyTabs = ["users", "ads-create", "ads-history"];
        if (adminOnlyTabs.includes(tabName) && AtestState.currentUser.role !== "admin") {
            this.showToast("Ushbu bo'lim faqat platforma Administratori uchun ochiq!", "error");
            return;
        }

        // Agar foydalanuvchi Test yaratish yoki Solo test ishlash jarayonidan boshqa bo'limga o'tayotgan bo'lsa,
        // barcha ma'lumotlarini avtomatik ravishda IndexedDB'ga darhol saqlab qolamiz (4-bo'lim talabi)
        if (this.currentTab === "create" && tabName !== "create") {
            this.saveCurrentEditorQuestionInputs();
            this.triggerCreatorAutoSave(true);
        }
        if (this.currentTab === "solo-play" && tabName !== "solo-play") {
            this.persistCurrentSoloSessionToStorage();
        }

        this.currentTab = tabName;
        this.stopSoloTimer();
        AtestSound.stopAllSounds();
        this.hideOnboardingScreen();
        this.toggleLeaderboardDrawer(false);
        this.updateHeaderFocusMode(tabName);

        // Agar yakunlangan online test xonasi qolgan bo'lsa, boshqa menyuga o'tilganda to'liq yopamiz
        const multiTabs = ["multi-lobby", "multi-play", "multi-podium"];
        if (!multiTabs.includes(tabName)) {
            if (AtestState.activeRoom && (AtestState.activeRoom.status === "FINISHED" || AtestState.activeRoom.status === "EXPIRED")) {
                this.stopMultiplayerIntervals();
                AtestState.unsubscribeRoomRealtime();
                AtestState.activeRoom = null;
                try {
                    localStorage.removeItem("atest_active_room_v2");
                } catch (e) {}
            }
        }

        if (tabName !== "users") {
            this.stopAdminUsersAutoRefresh();
        }

        const views = [
            "view-home", "view-join", "view-creator", "view-stats",
            "view-profile", "view-users", "view-ads-create", "view-ads-history",
            "view-developer", "view-solo-play", "view-solo-result",
            "view-multi-lobby", "view-multi-play", "view-multi-podium",
            "view-support"
        ];
        views.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add("hidden");
        });

        document.querySelectorAll(".app-sidebar .nav-item, .header-three-nav .nav-item, #header-support-top-btn").forEach(btn => {
            btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName);
        });
        this.updateHeaderSlidingIndicator();
        const ws = document.querySelector(".app-main-workspace");
        if (ws) {
            ws.scrollTop = 0;
        }

        if (tabName === "home") {
            document.getElementById("view-home").classList.remove("hidden");
            this.renderHomeAdBanner();
            this.renderHomeQuizzes();
            this.renderHomeResumeBanners();
        } else if (tabName === "join") {
            document.getElementById("view-join").classList.remove("hidden");
            this.renderJoinSection();
        } else if (tabName === "create") {
            document.getElementById("view-creator").classList.remove("hidden");
            this.renderCreator();
        } else if (tabName === "stats") {
            document.getElementById("view-stats").classList.remove("hidden");
            this.renderStats(this.statsActiveMode || "solo");
        } else if (tabName === "profile") {
            document.getElementById("view-profile").classList.remove("hidden");
            this.renderProfile();
        } else if (tabName === "users") {
            document.getElementById("view-users").classList.remove("hidden");
            this.renderAdminUsersSection();
            this.startAdminUsersAutoRefresh();
        } else if (tabName === "ads-create") {
            document.getElementById("view-ads-create").classList.remove("hidden");
        } else if (tabName === "ads-history") {
            document.getElementById("view-ads-history").classList.remove("hidden");
            this.renderAdsHistorySection();
        } else if (tabName === "developer") {
            document.getElementById("view-developer").classList.remove("hidden");
            this.renderDeveloperSection();
        } else if (tabName === "support") {
            const supEl = document.getElementById("view-support");
            if (supEl) supEl.classList.remove("hidden");
            this.renderSupportSection(true);
        }
    },

    renderNavigationByRole() {
        const u = AtestState.currentUser;
        const adminGroup = document.getElementById("sidebar-admin-group");
        const rolePill = document.getElementById("header-role-pill");
        const sbIcon = document.getElementById("sidebar-status-icon");
        const sbTitle = document.getElementById("sidebar-status-title");
        const sbSub = document.getElementById("sidebar-status-sub");
        const unreadAdminBadge = document.getElementById("nav-users-unread-badge");
        const profReplyBadge = document.getElementById("nav-profile-reply-badge");

        const isFull = AtestState.isFullRegisteredUser(u);

        if (u && u.role === "admin") {
            if (adminGroup) adminGroup.classList.remove("hidden");
            if (rolePill) {
                rolePill.className = "role-pill admin-pill sidebar-role-pill-sm";
                rolePill.innerHTML = `${AtestIcons.svg("shield-check", 11)} <span>Administrator</span>`;
            }
            if (sbIcon) sbIcon.innerHTML = AtestIcons.svg("shield-check", 16);
            if (sbTitle) sbTitle.textContent = "Administrator";
            if (sbSub) sbSub.textContent = "To‘liq boshqaruv huquqi";

            const unreadCount = AtestState.userAppeals.filter(a => !a.is_read_by_admin).length;
            if (unreadAdminBadge) {
                unreadAdminBadge.textContent = String(unreadCount);
                unreadAdminBadge.classList.toggle("hidden", unreadCount === 0);
            }
        } else {
            if (adminGroup) adminGroup.classList.add("hidden");
            if (rolePill) {
                if (isFull) {
                    rolePill.className = "role-pill full-pill sidebar-role-pill-sm";
                    rolePill.innerHTML = `${AtestIcons.svg("circle-check", 11)} <span>To‘liq ro‘yxatdan o‘tgan</span>`;
                } else {
                    rolePill.className = "role-pill sidebar-role-pill-sm";
                    rolePill.innerHTML = `${AtestIcons.svg("zap", 11)} <span>Tezkor ro‘yxatdan o‘tgan</span>`;
                }
            }
            if (sbIcon) sbIcon.innerHTML = isFull ? AtestIcons.svg("circle-check", 16) : AtestIcons.svg("zap", 16);
            if (sbTitle) sbTitle.textContent = isFull ? "To‘liq ro‘yxatdan o‘tgan" : "Tezkor ro‘yxatdan o‘tgan";
            if (sbSub) sbSub.textContent = isFull ? "Barcha imkoniyatlar ochiq" : "Test yaratish uchun to‘liq o‘ting";
        }

        if (u && profReplyBadge) {
            const unreadReplies = AtestState.userAppeals.filter(
                a => a.user_id === u.id && a.admin_reply && !a.is_read_by_user
            ).length;
            profReplyBadge.textContent = String(unreadReplies);
            profReplyBadge.classList.toggle("hidden", unreadReplies === 0);
        }

        // 14-bo'lim talabi: Chap menyu pastidagi "💬 Taklif va murojaatlar" tugmasi va o'qilmagan javoblar/murojaatlar indikatori
        const supportSubEl = document.getElementById("nav-support-subtext");
        const supportBadgeEl = document.getElementById("nav-support-unread-badge");
        const headerSupportDot = document.getElementById("header-support-unread-dot");
        if (u) {
            AtestState.loadLocalSupportTickets();
            const isAdm = u.role === "admin";
            if (supportSubEl) {
                supportSubEl.textContent = "";
                supportSubEl.classList.add("hidden");
            }
            const unreadTickets = (AtestState.supportTickets || []).filter(t =>
                isAdm ? !t.is_read_by_admin : (t.user_id === u.id && !t.is_read_by_user)
            ).length;
            if (supportBadgeEl) {
                supportBadgeEl.textContent = String(unreadTickets);
                supportBadgeEl.classList.toggle("hidden", unreadTickets === 0);
            }
            if (headerSupportDot) {
                headerSupportDot.textContent = String(unreadTickets);
                headerSupportDot.classList.toggle("hidden", unreadTickets === 0);
            }
        }
        this.updateHeaderSlidingIndicator();
    },

    renderAvatarIntoElement(el, user, isLarge = false) {
        if (!el) return;
        const displayName = (user && (user.nickname || user.first_name)) ? (user.nickname || user.first_name) : "U";
        const initials = displayName.slice(0, 2).toUpperCase();
        const url = user && (user.avatar_url || user.avatar_url_at_runtime);
        if (url && (String(url).startsWith("http") || String(url).startsWith("data:image/"))) {
            el.innerHTML = `<img src="${this.escapeHtml(url)}" alt="${this.escapeHtml(displayName)}" class="profile-avatar-img" referrerpolicy="no-referrer">`;
            const img = el.querySelector("img");
            if (img) {
                img.onerror = () => {
                    el.textContent = initials;
                };
            }
        } else {
            el.textContent = initials;
        }
    },

    renderHeaderUser() {
        const u = AtestState.currentUser;
        const avatarEl = document.getElementById("header-user-avatar");
        const nameEl = document.getElementById("header-user-name");
        if (avatarEl && nameEl) {
            this.renderAvatarIntoElement(avatarEl, u, false);
            const frameClass = this.getAvatarFrameClass(u);
            avatarEl.className = `user-avatar-sm sidebar-user-avatar ${frameClass}`.trim();
            const dispName = AtestState.getUserDisplayName(u);
            if (u && u.role === "admin") {
                nameEl.innerHTML = `${this.escapeHtml(dispName || "ALIMARDON")} <span class="alimardon-solar-badge" style="font-size:10px; padding:1px 7px;">ALIMARDON</span>`;
            } else {
                nameEl.textContent = dispName ? dispName : "Kirish";
            }
        }
        const chip = document.getElementById("header-user-chip");
        if (chip) {
            chip.onclick = () => {
                AtestSound.playClick();
                if (!AtestState.currentUser) {
                    this.showOnboardingScreen();
                } else {
                    this.switchTab("profile");
                }
            };
        }
        this.renderNavigationByRole();
        this.renderHeaderNotificationBadge();
    },

    showToast(message, type = "info") {
        const container = document.getElementById("toast-container");
        if (!container) return;
        const item = document.createElement("div");
        const typeClass = type === "success" ? "toast-success" : (type === "error" ? "toast-error" : (type === "warning" ? "toast-warning" : ""));
        item.className = `toast-item ${typeClass}`.trim();

        const iconName = type === "success" ? "circle-check" : (type === "error" || type === "warning" ? "circle-alert" : "clipboard-check");
        item.innerHTML = `${AtestIcons.svg(iconName, 18)} <span>${this.escapeHtml(message)}</span>`;
        container.appendChild(item);
        setTimeout(() => {
            item.remove();
        }, 3600);
    },

    openConfirmModal(title, desc, onConfirm) {
        this.pendingConfirmCallback = onConfirm;
        const modalEl = document.getElementById("confirm-action-modal");
        if (modalEl && modalEl.parentElement !== document.body) {
            document.body.appendChild(modalEl);
        } else if (modalEl) {
            // Doimo barcha ochiq modal oynalar (shu jumladan Bildirishnomalar markazi) ustiga chiqishi uchun
            document.body.appendChild(modalEl);
        }
        document.getElementById("confirm-modal-title").textContent = title;
        document.getElementById("confirm-modal-desc").textContent = desc;
        if (modalEl) modalEl.classList.remove("hidden");
    },

    closeConfirmModal() {
        this.pendingConfirmCallback = null;
        document.getElementById("confirm-action-modal").classList.add("hidden");
    },

    /* ==========================================================================
       2-BOSQICH TEKSHIRUVI: TEZKOR FOYDALANUVCHINI TO'LIQ RO'YXATDAN O'TISHGA YO'NALTIRISH
       ========================================================================== */
    requireFullAccountOrRedirect() {
        if (!AtestState.currentUser) {
            this.showOnboardingScreen();
            return false;
        }
        if (AtestState.isCurrentUserBlocked()) {
            this.checkAndShowBlockedOverlay();
            return false;
        }
        if (AtestState.canCreateOrHostTests()) {
            return true;
        }
        AtestSound.playWrongAnswer();
        this.showToast("Bu imkoniyatdan foydalanish uchun profilingizni to‘liq ro‘yxatdan o‘tkazing", "warning");
        this.switchTab("profile");
        this.openProfileFullEditForm();
        return false;
    },

    /* ==========================================================================
       3-BO'LIM TALABI: XAVFSIZ SERVER-SIDE ADMIN AUTENTIFIKATSIYASI
       (Admin email va login frontendda hech qachon avto-to'ldirilmaydi!)
       ========================================================================== */
    openAdminAuthModal(prefillEmail = "") {
        const emailEl = document.getElementById("admin-auth-email");
        const passEl = document.getElementById("admin-auth-password");
        if (emailEl) emailEl.value = "";
        if (passEl) passEl.value = "";
        document.getElementById("admin-auth-modal").classList.remove("hidden");
        if (emailEl) {
            emailEl.focus();
        }
    },

    async handleAdminAuthSubmit() {
        const email = document.getElementById("admin-auth-email").value.trim();
        const password = document.getElementById("admin-auth-password").value;
        const submitBtn = document.getElementById("admin-auth-submit-btn");

        submitBtn.disabled = true;
        submitBtn.innerHTML = `${AtestIcons.svg("clock", 18)} <span>Tekshirilmoqda...</span>`;

        try {
            const res = await AtestState.authenticateAdmin(
                "",
                email,
                password
            );
            document.getElementById("admin-auth-modal").classList.add("hidden");
            this.hideOnboardingScreen();
            this.renderHeaderUser();
            this.renderNavigationByRole();
            AtestSound.playFanfare();
            this.showToast(
                res.status === "CREATED_INITIAL_ADMIN"
                    ? "Admin hisobi muvaffaqiyatli yaratildi va faollashtirildi!"
                    : "Xush kelibsiz, Administrator!",
                "success"
            );
            this.switchTab("users");
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Admin autentifikatsiyasida xatolik!", "error");
        } finally {
            submitBtn.disabled = false;
            submitBtn.innerHTML = `${AtestIcons.svg("shield-check", 18)} <span>Kirish</span>`;
        }
    },

    /* ==========================================================================
       HOME BO'LIMIDA REKLAMA BLOKI VA FOYDALANUVCHINING SHAXSIY TESTLARI
       ========================================================================== */
    renderHomeAdBanner() {
        const adSection = document.getElementById("home-ad-banner");
        const adInner = document.getElementById("home-ad-inner");
        const defaultHero = document.getElementById("home-default-hero");
        if (!adSection || !adInner || !defaultHero) return;

        // MUHIM TALAB: Admin o'z profilida o'zi joylashtirgan reklamani ko'rmaydi!
        if (AtestState.currentUser && AtestState.currentUser.role === "admin") {
            adSection.classList.add("hidden");
            defaultHero.classList.remove("hidden");
            return;
        }

        const ad = AtestState.refreshLocalActiveAd();
        if (!ad) {
            adSection.classList.add("hidden");
            defaultHero.classList.remove("hidden");
            return;
        }

        // Faol reklama mavjud — tanishtiruv o'rnida reklamani silliq ko'rsatamiz
        defaultHero.classList.add("hidden");
        adSection.classList.remove("hidden");

        const hasImg = Boolean(ad.image_url);
        adInner.className = `home-ad-layout ${hasImg ? "has-ad-image" : ""}`.trim();

        adInner.innerHTML = `
            ${hasImg ? `
                <div class="home-ad-img-wrap">
                    <img src="${this.escapeHtml(ad.image_url)}" alt="${this.escapeHtml(ad.title)}" class="home-ad-img">
                </div>
            ` : ``}
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span class="home-ad-badge">${AtestIcons.svg("megaphone", 14)} <span>MAXSUS E'LON</span></span>
                    <span style="font-size:12.5px; color:var(--text-secondary);">
                        Muddati: ${this.escapeHtml(AtestState.formatDateTimeParts(ad.expires_at).date)} gacha
                    </span>
                </div>
                <h2 class="home-ad-title">${this.escapeHtml(ad.title)}</h2>
                <p class="home-ad-text">${this.escapeHtml(ad.content_text)}</p>
                <div class="home-ad-actions">
                    ${ad.link_url ? `
                        <a href="${this.escapeHtml(ad.link_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
                            <span>Batafsil ko‘rish</span>
                            ${AtestIcons.svg("external-link", 16)}
                        </a>
                    ` : ``}
                    <button type="button" id="ad-banner-quick-join-btn" class="btn btn-secondary">
                        ${AtestIcons.svg("clipboard-check", 17)}
                        <span>Kod orqali testga kirish</span>
                    </button>
                </div>
            </div>
        `;

        const quickJoinFromAd = document.getElementById("ad-banner-quick-join-btn");
        if (quickJoinFromAd) {
            quickJoinFromAd.addEventListener("click", () => {
                AtestSound.playClick();
                this.switchTab("join");
            });
        }
    },

    renderHomeQuizzes() {
        const grid = document.getElementById("home-quiz-grid");
        const countBadge = document.getElementById("home-quiz-count");
        const searchWrap = document.getElementById("home-quiz-search-wrap");
        const clearSearchBtn = document.getElementById("home-quiz-search-clear-btn");
        if (!grid) return;

        const myQuizzes = AtestState.getUserQuizzes();
        const rawQuery = String(this.homeQuizSearchQuery || "").trim().toLowerCase();
        if (clearSearchBtn) {
            clearSearchBtn.classList.toggle("hidden", !rawQuery);
        }
        if (searchWrap) {
            searchWrap.classList.toggle("hidden", myQuizzes.length === 0 && !rawQuery);
        }

        const filteredQuizzes = rawQuery
            ? myQuizzes.filter(q => String(q.title || "").toLowerCase().includes(rawQuery))
            : myQuizzes;

        if (countBadge) {
            countBadge.innerHTML = rawQuery
                ? `${AtestIcons.svg("search", 14)} <span>${filteredQuizzes.length} / ${myQuizzes.length} ta test</span>`
                : `${AtestIcons.svg("clipboard-check", 15)} <span>${myQuizzes.length} ta test</span>`;
        }

        if (myQuizzes.length === 0) {
            grid.innerHTML = `
                <div class="glass-card" style="grid-column: 1 / -1; text-align:center; padding: 40px 20px;">
                    <div class="icon-box-hero">
                        ${AtestIcons.svg("file-plus-2", 30)}
                    </div>
                    <h3 style="font-size:21px; font-weight:700;">Sizda hozircha yaratilgan testlar mavjud emas</h3>
                    <p style="color:var(--text-secondary); margin: 8px auto 18px auto; max-width:520px;">
                        Yuqoridagi <strong>Yangi test yaratish</strong> tugmasini bosib o'z testingizni noldan yarating yoki <strong>Testga qo‘shilish</strong> bo'limi orqali 6 xonali kod bilan online testga qo'shiling.
                    </p>
                </div>
            `;
            return;
        }

        if (filteredQuizzes.length === 0) {
            grid.innerHTML = `
                <div class="glass-card" style="grid-column: 1 / -1; text-align:center; padding: 34px 20px;">
                    <div class="icon-box-hero">
                        ${AtestIcons.svg("search", 28)}
                    </div>
                    <h3 style="font-size:19px; font-weight:700;">"${this.escapeHtml(this.homeQuizSearchQuery)}" bo‘yicha test topilmadi</h3>
                    <p style="color:var(--text-secondary); margin: 6px auto 14px auto; max-width:440px;">
                        Boshqa kalit so‘z kiritib ko‘ring yoki qidiruv maydonini tozalang.
                    </p>
                    <button type="button" id="home-empty-reset-search-btn" class="btn btn-secondary btn-xs">
                        <span>Barcha testlarni ko‘rsatish</span>
                    </button>
                </div>
            `;
            const resetBtn = document.getElementById("home-empty-reset-search-btn");
            if (resetBtn) {
                resetBtn.addEventListener("click", () => {
                    AtestSound.playClick();
                    this.homeQuizSearchQuery = "";
                    const sInp = document.getElementById("home-quiz-search-input");
                    if (sInp) sInp.value = "";
                    this.renderHomeQuizzes();
                });
            }
            return;
        }

        grid.innerHTML = filteredQuizzes.map(q => `
            <article class="quiz-card">
                <div>
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                        <h3 class="quiz-card-title">${this.escapeHtml(q.title)}</h3>
                        <span class="meta-badge" title="Har bir savol uchun vaqt">${AtestIcons.svg("clock", 14)} <span>${q.time_per_question}s</span></span>
                    </div>
                    <div class="quiz-meta-badges">
                        <span class="meta-badge" title="Savollar soni">${AtestIcons.svg("clipboard-check", 14)} <span>${Array.isArray(q.questions) && q.questions.length > 0 ? q.questions.length : (q.questions_count || 0)} savol</span></span>
                        <span class="meta-badge" title="Yakka ishlashlar soni">${AtestIcons.svg("user-round", 14)} <span>${q.solo_plays_count || 0}</span></span>
                        <span class="meta-badge" title="Online jamoaviy ishlashlar soni">${AtestIcons.svg("users-round", 14)} <span>${q.multiplayer_plays_count || 0}</span></span>
                        <span class="meta-badge">${q.is_online_shared === false ? `${AtestIcons.svg("smartphone", 14)} <span>Lokal</span>` : `${AtestIcons.svg("cloud", 14)} <span>Online</span>`}</span>
                    </div>
                    <div class="quiz-date">
                        ${AtestIcons.svg("calendar", 14)}
                        <span>Yaratilgan: ${this.escapeHtml(q.created_at)} • Muallif: ${this.escapeHtml(q.author_nickname || "Siz")}</span>
                    </div>
                </div>
                <div class="quiz-card-actions">
                    <button type="button" class="btn btn-secondary quiz-edit-btn" data-id="${q.id}">
                        ${AtestIcons.svg("pencil", 16)}
                        <span>Tahrirlash</span>
                    </button>
                    <button type="button" class="btn btn-primary quiz-start-btn" data-id="${q.id}">
                        ${AtestIcons.svg("play", 16)}
                        <span>Boshlash</span>
                    </button>
                    <button type="button" class="btn btn-danger-outline quiz-delete-btn" data-id="${q.id}" title="Testni o'chirish">
                        ${AtestIcons.svg("trash-2", 16)}
                    </button>
                </div>
            </article>
        `).join("");

        grid.querySelectorAll(".quiz-edit-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                AtestSound.playClick();
                if (!this.requireFullAccountOrRedirect()) return;
                this.openCreatorEdit(btn.getAttribute("data-id"));
            });
        });

        grid.querySelectorAll(".quiz-start-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                AtestSound.playClick();
                if (!this.requireFullAccountOrRedirect()) return;
                this.openStartModeModal(btn.getAttribute("data-id"));
            });
        });

        grid.querySelectorAll(".quiz-delete-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                AtestSound.playClick();
                if (!this.requireFullAccountOrRedirect()) return;
                const id = btn.getAttribute("data-id");
                const targetQuiz = AtestState.quizzes.find(item => item.id === id);
                this.openConfirmModal(
                    "Testni o'chirishni tasdiqlang",
                    `"${targetQuiz ? targetQuiz.title : "Tanlangan test"}" testini butunlay o'chirmoqchimisiz?`,
                    async () => {
                        AtestState.quizzes = AtestState.quizzes.filter(item => item.id !== id);
                        AtestState.saveQuizzes();
                        await AtestState.deleteQuizFromBackend(id);
                        this.renderHomeQuizzes();
                        this.showToast("Test muvaffaqiyatli o'chirildi", "success");
                    }
                );
            });
        });
    },

    async openStartModeModal(quizId, defaultMode = null) {
        const quiz = AtestState.quizzes.find(q => q.id === quizId);
        if (!quiz) return;
        if ((!Array.isArray(quiz.questions) || quiz.questions.length === 0) && typeof AtestStorage !== "undefined") {
            const loadedQs = await AtestStorage.getLargeQuizQuestions(quiz.id);
            if (Array.isArray(loadedQs) && loadedQs.length > 0) {
                quiz.questions = loadedQs;
            }
        }
        this.pendingStartQuizId = quizId;
        this.openQuizStartSettingsModal(quiz, defaultMode);
    },

    /* ==========================================================================
       2. TEST YARATISH KONSTRUKTORI
       ========================================================================== */
    createBlankQuestion() {
        const seed = Date.now() + "_" + Math.floor(Math.random() * 10000);
        // 12.3-BO'LIM TALABI: Yangi savol yaratilganda barcha javob variantlari belgilanmagan (is_correct: false) holatda turadi!
        return {
            id: "q_" + seed,
            question_text: "",
            options: [
                { id: "opt_" + seed + "_1", text: "", is_correct: false },
                { id: "opt_" + seed + "_2", text: "", is_correct: false },
                { id: "opt_" + seed + "_3", text: "", is_correct: false },
                { id: "opt_" + seed + "_4", text: "", is_correct: false }
            ]
        };
    },

    async openCreatorNew(skipDraftCheck = false) {
        if (!this.requireFullAccountOrRedirect()) return;

        if (!skipDraftCheck && typeof AtestStorage !== "undefined" && AtestState.currentUser) {
            const drafts = await AtestStorage.getUserCreatorDrafts(AtestState.currentUser.id);
            if (drafts.length > 0) {
                this.openDraftResumeModal(drafts);
                return;
            }
        }

        this.editorDraftId = "draft_" + (AtestState.currentUser ? AtestState.currentUser.id : "guest") + "_new";
        this.editorQuizId = null;
        this.editorTitle = "";
        this.editorTime = 20;
        this.editorShuffleQ = false;
        this.editorShuffleO = false;
        this.editorSyncOnline = true;
        this.editorQuestions = [this.createBlankQuestion()];
        this.editorCurrentIndex = 0;
        this.switchTab("create");
    },

    async openCreatorEdit(quizId) {
        if (!this.requireFullAccountOrRedirect()) return;
        const quiz = AtestState.quizzes.find(q => q.id === quizId);
        if (!quiz) return;
        if (quiz.is_large_local && (!Array.isArray(quiz.questions) || quiz.questions.length === 0) && typeof AtestStorage !== "undefined") {
            const loadedQs = await AtestStorage.getLargeQuizQuestions(quiz.id);
            if (Array.isArray(loadedQs) && loadedQs.length > 0) {
                quiz.questions = loadedQs;
            }
        }
        this.editorDraftId = "draft_" + (AtestState.currentUser ? AtestState.currentUser.id : "guest") + "_edit_" + quiz.id;
        this.editorQuizId = quiz.id;
        this.editorTitle = quiz.title;
        this.editorTime = quiz.time_per_question;
        this.editorShuffleQ = !!quiz.shuffle_questions;
        this.editorShuffleO = !!quiz.shuffle_options;
        this.editorSyncOnline = quiz.is_online_shared !== false;
        this.editorQuestions = JSON.parse(JSON.stringify(quiz.questions));
        this.editorCurrentIndex = 0;
        this.switchTab("create");
        this.showToast("Test tahrirlash rejimi ochildi", "info");
    },

    saveCurrentEditorQuestionInputs() {
        const inlineTitleEl = document.getElementById("creator-inline-title-input");
        if (inlineTitleEl) {
            this.editorTitle = inlineTitleEl.value;
        }
        const currentQ = this.editorQuestions[this.editorCurrentIndex];
        if (!currentQ) return;
        const qTextarea = document.getElementById("creator-question-textarea");
        if (qTextarea) {
            currentQ.question_text = qTextarea.value;
        }
        document.querySelectorAll(".opt-input").forEach((inputEl, idx) => {
            if (currentQ.options[idx]) {
                currentQ.options[idx].text = inputEl.value;
            }
        });
        this.revalidateSingleEditorQuestion(currentQ);
    },

    revalidateSingleEditorQuestion(q) {
        if (!q) return;
        const errs = [];
        if (!String(q.question_text || "").trim()) errs.push("Savol matni bo‘sh");
        if (!Array.isArray(q.options) || q.options.length < 2) errs.push("Kamida 2 ta variant bo‘lishi shart");
        if (Array.isArray(q.options) && q.options.some(o => !String(o.text || "").trim())) errs.push("Bo‘sh variant mavjud");
        if (Array.isArray(q.options) && !q.options.some(o => o.is_correct)) errs.push("To‘g‘ri javob belgilanmagan");
        q.has_error = errs.length > 0;
        q.error_reasons = errs;
    },

    renderCreator() {
        if (!Array.isArray(this.editorQuestions) || this.editorQuestions.length === 0) {
            this.editorQuestions = [this.createBlankQuestion()];
            this.editorCurrentIndex = 0;
        }
        const currentQ = this.editorQuestions[this.editorCurrentIndex];
        if (!currentQ) return;

        const inlineTitleEl = document.getElementById("creator-inline-title-input");
        if (inlineTitleEl && document.activeElement !== inlineTitleEl) {
            inlineTitleEl.value = this.editorTitle || "";
        }

        const errIndices = [];
        this.editorQuestions.forEach((q, i) => {
            const isComplete = String(q.question_text || "").trim().length > 0 &&
                Array.isArray(q.options) &&
                q.options.length >= 2 &&
                q.options.every(o => String(o.text || "").trim().length > 0) &&
                q.options.some(o => o.is_correct);
            if (q.has_error && isComplete) {
                q.has_error = false;
                q.error_reasons = [];
            }
            if (q.has_error) errIndices.push(i);
        });

        const errWrap = document.getElementById("creator-error-questions-filter-wrap");
        const errBadge = document.getElementById("creator-error-questions-badge");
        if (errWrap && errBadge) {
            if (errIndices.length > 0) {
                errWrap.classList.remove("hidden");
                errBadge.textContent = `${errIndices.length} ta xato savol`;
            } else {
                errWrap.classList.add("hidden");
            }
        }

        const stepper = document.getElementById("creator-question-stepper");
        stepper.innerHTML = this.editorQuestions.map((q, idx) => {
            const hasCorrect = q.options.some(o => o.is_correct) && String(q.question_text || "").trim().length > 0 && q.options.every(o => String(o.text || "").trim().length > 0);
            const isErr = Boolean(q.has_error);
            return `
                <button type="button" class="step-pill ${idx === this.editorCurrentIndex ? "active" : ""} ${isErr ? "has-error-pill" : ""}" data-idx="${idx}" title="${isErr && Array.isArray(q.error_reasons) ? this.escapeHtml(q.error_reasons.join(", ")) : ""}">
                    <span>${idx + 1}-savol</span>
                    <span>${hasCorrect ? AtestIcons.svg("circle-check", 15) : AtestIcons.svg("circle-alert", 15)}</span>
                </button>
            `;
        }).join("");

        stepper.querySelectorAll(".step-pill").forEach(btn => {
            btn.addEventListener("click", () => {
                AtestSound.playClick();
                this.saveCurrentEditorQuestionInputs();
                this.editorCurrentIndex = parseInt(btn.getAttribute("data-idx"), 10);
                this.renderCreator();
            });
        });

        document.getElementById("creator-q-badge").textContent =
            `${this.editorCurrentIndex + 1}-savol (Jami: ${this.editorQuestions.length})`;

        const textarea = document.getElementById("creator-question-textarea");
        textarea.value = currentQ.question_text;

        const optionsContainer = document.getElementById("creator-options-list");
        const canDelete = currentQ.options.length > ATEST_CONFIG.MIN_OPTIONS;
        const canAdd = currentQ.options.length < ATEST_CONFIG.MAX_OPTIONS;

        optionsContainer.innerHTML = currentQ.options.map((opt, idx) => `
            <div class="option-row ${opt.is_correct ? "is-correct-row" : ""}">
                <button type="button" class="opt-delete-btn" data-idx="${idx}" ${!canDelete ? "disabled" : ""} title="Variantni o'chirish">
                    ${AtestIcons.svg("trash-2", 16)}
                </button>
                <button type="button" class="opt-add-btn" data-idx="${idx}" ${!canAdd ? "disabled" : ""} title="Yangi variant qo'shish">
                    ${AtestIcons.svg("plus", 16)}
                </button>
                <input type="text" class="opt-input" data-idx="${idx}" placeholder="${idx + 1}-variant matnini kiriting..." value="${this.escapeHtml(opt.text)}">
                <button type="button" class="opt-correct-circle ${opt.is_correct ? "selected" : ""}" data-idx="${idx}" title="To'g'ri javob sifatida belgilash">
                    ${AtestIcons.svg("check", 16)}
                </button>
            </div>
        `).join("");

        optionsContainer.querySelectorAll(".opt-input").forEach(inp => {
            inp.addEventListener("input", () => {
                const i = parseInt(inp.getAttribute("data-idx"), 10);
                currentQ.options[i].text = inp.value;
                this.triggerCreatorAutoSave(false);
            });
        });

        optionsContainer.querySelectorAll(".opt-delete-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const i = parseInt(btn.getAttribute("data-idx"), 10);
                this.removeOptionAt(i);
            });
        });

        optionsContainer.querySelectorAll(".opt-add-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const i = parseInt(btn.getAttribute("data-idx"), 10);
                this.addOptionAt(i);
            });
        });

        optionsContainer.querySelectorAll(".opt-correct-circle").forEach(btn => {
            btn.addEventListener("click", () => {
                const i = parseInt(btn.getAttribute("data-idx"), 10);
                this.toggleOptionCorrect(i);
            });
        });

        document.getElementById("creator-prev-q-btn").disabled = this.editorCurrentIndex === 0;
        document.getElementById("creator-next-q-btn").disabled = this.editorCurrentIndex === this.editorQuestions.length - 1;

        // 13-bo'lim talabi: Mobil qurilmalarda 5-savoldan keyingi savollarga o'tganda aktiv savol tugmasini avtomatik markazga surish
        requestAnimationFrame(() => {
            const activePill = stepper ? stepper.querySelector(".step-pill.active") : null;
            if (activePill && typeof activePill.scrollIntoView === "function") {
                activePill.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
            }
        });

        this.triggerCreatorAutoSave(false);
    },

    addOptionAt(index) {
        this.saveCurrentEditorQuestionInputs();
        const currentQ = this.editorQuestions[this.editorCurrentIndex];
        if (currentQ.options.length >= ATEST_CONFIG.MAX_OPTIONS) {
            AtestSound.playWrongAnswer();
            this.showToast("Maksimal 10 ta variant qo'shish mumkin!", "warning");
            return;
        }
        AtestSound.playClick();
        currentQ.options.splice(index + 1, 0, {
            id: "opt_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
            text: "",
            is_correct: false
        });
        this.renderCreator();
    },

    removeOptionAt(index) {
        this.saveCurrentEditorQuestionInputs();
        const currentQ = this.editorQuestions[this.editorCurrentIndex];
        if (currentQ.options.length <= ATEST_CONFIG.MIN_OPTIONS) {
            AtestSound.playWrongAnswer();
            this.showToast("Kamida 2 ta variant bo'lishi shart!", "warning");
            return;
        }
        AtestSound.playClick();
        currentQ.options.splice(index, 1);
        this.renderCreator();
    },

    toggleOptionCorrect(index) {
        this.saveCurrentEditorQuestionInputs();
        const currentQ = this.editorQuestions[this.editorCurrentIndex];
        currentQ.options[index].is_correct = !currentQ.options[index].is_correct;
        if (currentQ.options[index].is_correct) {
            AtestSound.playCorrectAnswer();
        } else {
            AtestSound.playClick();
        }
        this.renderCreator();
    },

    openFinishModal() {
        this.saveCurrentEditorQuestionInputs();

        for (let i = 0; i < this.editorQuestions.length; i++) {
            const q = this.editorQuestions[i];
            if (!q.question_text.trim()) {
                this.editorCurrentIndex = i;
                this.renderCreator();
                AtestSound.playWrongAnswer();
                this.showToast(`${i + 1}-savol matnini kiriting!`, "warning");
                return;
            }
            const emptyOpt = q.options.findIndex(o => !o.text.trim());
            if (emptyOpt !== -1) {
                this.editorCurrentIndex = i;
                this.renderCreator();
                AtestSound.playWrongAnswer();
                this.showToast(`${i + 1}-savolning ${emptyOpt + 1}-variantini to'ldiring!`, "warning");
                return;
            }
            if (!q.options.some(o => o.is_correct)) {
                this.editorCurrentIndex = i;
                this.renderCreator();
                AtestSound.playWrongAnswer();
                this.showToast(`${i + 1}-savolda to'g'ri javob belgilanmagan`, "warning");
                return;
            }
        }

        AtestSound.playClick();
        document.getElementById("config-quiz-title").value = this.editorTitle;
        document.getElementById("config-timer-slider").value = this.editorTime;
        document.getElementById("config-timer-input").value = this.editorTime;
        document.getElementById("config-shuffle-questions").checked = this.editorShuffleQ;
        document.getElementById("config-shuffle-options").checked = this.editorShuffleO;
        const syncChk = document.getElementById("config-sync-online");
        if (syncChk) syncChk.checked = this.editorSyncOnline !== false;
        document.getElementById("finish-config-modal").classList.remove("hidden");
    },

    async saveFinalQuiz() {
        if (this.isSavingQuiz) return;

        const titleInput = document.getElementById("config-quiz-title").value.trim();
        if (!titleInput) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, test sarlavhasini kiriting!", "warning");
            return;
        }
        let timerSec = parseInt(document.getElementById("config-timer-input").value, 10) || 20;
        if (timerSec < 5) timerSec = 5;
        if (timerSec > 100) timerSec = 100;

        const shuffleQ = document.getElementById("config-shuffle-questions").checked;
        const shuffleO = document.getElementById("config-shuffle-options").checked;
        const syncOnlineEl = document.getElementById("config-sync-online");
        const isOnlineShared = syncOnlineEl ? syncOnlineEl.checked : true;
        const nowStr = AtestState.nowFormatted();

        this.isSavingQuiz = true;
        const saveBtn = document.getElementById("save-final-quiz-btn");
        saveBtn.disabled = true;
        saveBtn.innerHTML = `${AtestIcons.svg("clock", 18)} <span>Saqlanmoqda...</span>`;

        try {
            let quizRecord = null;
            const isEdit = Boolean(this.editorQuizId);

            if (isEdit) {
                const idx = AtestState.quizzes.findIndex(q => q.id === this.editorQuizId);
                if (idx !== -1) {
                    AtestState.quizzes[idx].title = titleInput;
                    AtestState.quizzes[idx].time_per_question = timerSec;
                    AtestState.quizzes[idx].shuffle_questions = shuffleQ;
                    AtestState.quizzes[idx].shuffle_options = shuffleO;
                    AtestState.quizzes[idx].is_online_shared = isOnlineShared;
                    AtestState.quizzes[idx].questions = JSON.parse(JSON.stringify(this.editorQuestions));
                    quizRecord = AtestState.quizzes[idx];
                }
            } else {
                quizRecord = {
                    id: "quiz_" + Date.now(),
                    author_id: AtestState.currentUser ? AtestState.currentUser.id : "guest",
                    author_nickname: AtestState.currentUser ? AtestState.currentUser.nickname : "Muallif",
                    title: titleInput,
                    time_per_question: timerSec,
                    shuffle_questions: shuffleQ,
                    shuffle_options: shuffleO,
                    is_online_shared: isOnlineShared,
                    solo_plays_count: 0,
                    multiplayer_plays_count: 0,
                    created_at: nowStr,
                    questions: JSON.parse(JSON.stringify(this.editorQuestions))
                };
                AtestState.quizzes.unshift(quizRecord);
            }

            if (Array.isArray(quizRecord.questions) && quizRecord.questions.length > 100 && typeof AtestStorage !== "undefined") {
                quizRecord.is_large_local = true;
                await AtestStorage.saveLargeQuizQuestions(quizRecord.id, quizRecord.author_id, quizRecord.questions);
            }
            if (quizRecord && isOnlineShared) {
                await AtestState.saveQuizToBackend(quizRecord, isEdit, true);
                if (AtestState.supabaseClient && quizRecord._serverSyncError && !quizRecord._serverSyncSuccess) {
                    if (!isEdit) {
                        AtestState.quizzes = AtestState.quizzes.filter(item => item !== quizRecord);
                    }
                    AtestSound.playWrongAnswer();
                    this.showToast(`Serverga saqlashda xatolik: ${quizRecord._serverSyncError}`, "error");
                    return;
                }
            }
            AtestState.saveQuizzes();

            if (this.editorDraftId && typeof AtestStorage !== "undefined") {
                await AtestStorage.deleteCreatorDraft(this.editorDraftId);
            }

            document.getElementById("finish-config-modal").classList.add("hidden");
            AtestSound.playQuizCreated();
            this.showToast(
                isOnlineShared
                    ? "Test serverda va ro‘yxatingizda muvaffaqiyatli saqlandi!"
                    : "Test qurilma xotirasida (lokal) saqlandi!",
                "success"
            );
            this.switchTab("home");
        } finally {
            this.isSavingQuiz = false;
            saveBtn.disabled = false;
            saveBtn.innerHTML = `${AtestIcons.svg("save", 18)} <span>Saqlash</span>`;
        }
    },

    /* ==========================================================================
       3. SOLO TEST ENGINE VA VIZUAL SAVOLLAR TAHLILI (12-BO'LIM TALABI)
       ========================================================================== */
    shuffleArray(arr) {
        const copy = [...arr];
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    },

    evaluateStrictAnswer(question, selectedOptionIds) {
        const evalRes = AtestState.evaluateQuestionPartialScore(question, selectedOptionIds);
        return evalRes.isCorrect;
    },

    async startSoloQuiz(quizId, forceStartFresh = false, startOptions = null) {
        const quiz = AtestState.quizzes.find(q => q.id === quizId) || this.pendingStartQuizObj;
        if (!quiz) return;

        // Agar >100 savolli katta test bo'lsa, savollarini IndexedDB dan yuklaymiz
        if ((!Array.isArray(quiz.questions) || quiz.questions.length === 0) && typeof AtestStorage !== "undefined") {
            const largeQs = await AtestStorage.getLargeQuizQuestions(quiz.id);
            if (Array.isArray(largeQs) && largeQs.length > 0) {
                quiz.questions = largeQs;
            }
        }

        // Agar foydalanuvchida tugallanmagan Solo test mavjud bo'lsa, oldin so'raymiz (4.3-bo'lim talabi)
        if (!forceStartFresh && !startOptions && typeof AtestStorage !== "undefined" && AtestState.currentUser) {
            const existingSession = await AtestStorage.getSoloSession(AtestState.currentUser.id);
            if (existingSession && Array.isArray(existingSession.soloQuestions) && existingSession.soloIndex < existingSession.soloQuestions.length) {
                this.openSoloResumeModal(existingSession, quiz.id);
                return;
            }
        }

        this.soloQuiz = quiz;
        let qList = JSON.parse(JSON.stringify(quiz.questions || []));

        // 1. Savollar oralig'ini tanlash (masalan, 1-savoldan 30-savolgacha)
        if (startOptions && !startOptions.allQuestions && startOptions.rangeStart && startOptions.rangeEnd) {
            const sIdx = Math.max(1, parseInt(startOptions.rangeStart, 10) || 1) - 1;
            const eIdx = Math.min(qList.length, parseInt(startOptions.rangeEnd, 10) || qList.length);
            if (sIdx < eIdx) {
                qList = qList.slice(sIdx, eIdx);
            }
        }

        const useShuffleQ = startOptions ? Boolean(startOptions.shuffleQuestions) : Boolean(quiz.shuffle_questions);
        const useShuffleO = startOptions ? Boolean(startOptions.shuffleOptions) : (quiz.shuffle_options !== false);
        if (startOptions && startOptions.timePerQuestion) {
            quiz.time_per_question = startOptions.timePerQuestion;
        }

        // 2. Savollar tartibini tasodifiy aralashtirish (Fisher-Yates)
        if (useShuffleQ) {
            qList = this.shuffleArray(qList);
        }

        // 3. Tanlangan savollar sonini qo'llash (agar k < oraliq uzunligi bo'lsa)
        if (startOptions && !startOptions.allQuestions && startOptions.questionCount) {
            const targetK = Math.max(1, Math.min(qList.length, parseInt(startOptions.questionCount, 10) || qList.length));
            if (targetK < qList.length) {
                qList = qList.slice(0, targetK);
            }
        }

        // 4. Har bir savolning javob variantlarini alohida aralashtirish (to'g'ri/noto'g'ri bog'liqlikni saqlagan holda)
        if (useShuffleO) {
            qList.forEach(q => {
                q.options = this.shuffleArray(q.options || []);
            });
        }

        this.soloQuestions = qList;
        this.soloIndex = 0;
        this.soloResults = [];
        this.isSoloPaused = false;
        this.soloElapsedBeforePauseMs = 0;
        this.soloStartTimeMs = Date.now();
        this.soloSessionId = "solo_" + this.soloStartTimeMs + "_" + Math.floor(Math.random() * 1000);
        this.isSubmittingSolo = false;

        this.switchTab("solo-play");
        document.getElementById("view-solo-play").classList.remove("hidden");
        this.renderAvatarIntoElement(document.getElementById("solo-player-avatar"), AtestState.currentUser, false);
        this.renderSoloQuestion(false);
    },

    async resumeSavedSoloSession(savedSession) {
        if (!savedSession || !Array.isArray(savedSession.soloQuestions)) return;
        this.soloQuiz = savedSession.soloQuiz;
        this.soloQuestions = savedSession.soloQuestions;
        this.soloIndex = savedSession.soloIndex || 0;
        this.soloResults = Array.isArray(savedSession.soloResults) ? savedSession.soloResults : [];
        this.soloSelectedIds = Array.isArray(savedSession.soloSelectedIds) ? savedSession.soloSelectedIds : [];
        this.soloStartTimeMs = savedSession.soloStartTimeMs || Date.now();
        this.soloSessionId = savedSession.soloSessionId || ("solo_" + Date.now());
        const defSec = this.soloQuiz ? (this.soloQuiz.time_per_question || 20) : 20;
        this.soloRemainingSec = typeof savedSession.soloRemainingSec === "number" && savedSession.soloRemainingSec > 0
            ? savedSession.soloRemainingSec
            : defSec;
        this.soloRemainingMs = typeof savedSession.soloRemainingMs === "number" && savedSession.soloRemainingMs > 0
            ? savedSession.soloRemainingMs
            : (this.soloRemainingSec * 1000);
        this.soloElapsedBeforePauseMs = savedSession.soloElapsedBeforePauseMs || 0;
        this.isSoloPaused = false;
        this.isSubmittingSolo = false;

        this.switchTab("solo-play");
        document.getElementById("view-solo-play").classList.remove("hidden");
        this.renderAvatarIntoElement(document.getElementById("solo-player-avatar"), AtestState.currentUser, false);
        this.renderSoloQuestion(true);
        this.showToast("Test avvalgi to‘xtagan joyidan davom ettirildi!", "success");
    },

    persistCurrentSoloSessionToStorage() {
        if (typeof AtestStorage === "undefined" || !AtestState.currentUser) return;
        if (!this.soloQuiz || !Array.isArray(this.soloQuestions) || this.soloQuestions.length === 0) return;
        if (this.soloIndex >= this.soloQuestions.length) return;

        AtestStorage.saveSoloSession({
            user_id: AtestState.currentUser.id,
            soloQuiz: {
                id: this.soloQuiz.id,
                title: this.soloQuiz.title,
                time_per_question: this.soloQuiz.time_per_question,
                shuffle_questions: this.soloQuiz.shuffle_questions,
                shuffle_options: this.soloQuiz.shuffle_options
            },
            soloQuestions: this.soloQuestions,
            soloIndex: this.soloIndex,
            soloSelectedIds: this.soloSelectedIds || [],
            soloRemainingSec: this.soloRemainingSec,
            soloRemainingMs: this.soloRemainingMs,
            soloElapsedBeforePauseMs: this.soloElapsedBeforePauseMs || 0,
            soloStartTimeMs: this.soloStartTimeMs,
            soloResults: this.soloResults,
            soloSessionId: this.soloSessionId
        });
    },

    updateSoloPauseButtonUI() {
        const pauseBtn = document.getElementById("solo-pause-btn");
        const pauseBanner = document.getElementById("solo-inline-pause-banner");
        const cardContainer = document.getElementById("solo-play-card-container");
        const submitBtn = document.getElementById("solo-submit-answer-btn");

        if (pauseBtn) {
            pauseBtn.classList.toggle("is-paused-active", Boolean(this.isSoloPaused));
            pauseBtn.title = this.isSoloPaused ? "Davom ettirish (Resume)" : "To‘xtatib turish (Pauza)";
            pauseBtn.setAttribute("aria-label", this.isSoloPaused ? "Davom ettirish" : "Pauza");
            pauseBtn.innerHTML = this.isSoloPaused
                ? `<svg class="lucide-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 3 20 12 6 21 6 3"/></svg>`
                : `<svg class="lucide-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`;
        }
        if (pauseBanner) {
            pauseBanner.classList.toggle("hidden", !this.isSoloPaused);
        }
        if (cardContainer) {
            cardContainer.classList.toggle("solo-is-paused", Boolean(this.isSoloPaused));
        }
        if (submitBtn) {
            submitBtn.disabled = Boolean(this.isSoloPaused) || Boolean(this.isSubmittingSolo);
        }
        document.querySelectorAll("#solo-options-box .play-option-btn").forEach(btn => {
            if (!this.isSubmittingSolo) {
                btn.disabled = Boolean(this.isSoloPaused);
            }
        });
    },

    toggleSoloPause() {
        if (this.isSubmittingSolo) return;
        if (this.isSoloPaused) {
            this.resumeSoloQuizFromPause();
        } else {
            this.pauseSoloQuiz(false);
        }
    },

    pauseSoloQuiz(openModalDialog = false) {
        if (!this.soloQuiz || this.isSubmittingSolo) return;
        if (!this.isSoloPaused) {
            const nowPerf = performance.now();
            const remMs = this._soloDeadlinePerfMs > nowPerf
                ? Math.max(250, Math.round(this._soloDeadlinePerfMs - nowPerf))
                : Math.max(250, (this.soloRemainingSec || 1) * 1000);
            this.soloRemainingMs = remMs;
            this.soloRemainingSec = Math.max(1, Math.ceil(remMs / 1000));
            this.soloElapsedBeforePauseMs = (this.soloElapsedBeforePauseMs || 0) + Math.max(0, Date.now() - (this.soloQuestionStartedAtMs || Date.now()));
            this.stopSoloTimer();
            this.isSoloPaused = true;
            this.updateSoloPauseButtonUI();
            this.persistCurrentSoloSessionToStorage();
        }
        if (openModalDialog) {
            this.openSoloResumeModal({
                soloQuiz: this.soloQuiz,
                soloQuestions: this.soloQuestions,
                soloIndex: this.soloIndex,
                soloSelectedIds: this.soloSelectedIds || [],
                soloRemainingSec: this.soloRemainingSec,
                soloRemainingMs: this.soloRemainingMs,
                soloElapsedBeforePauseMs: this.soloElapsedBeforePauseMs,
                soloStartTimeMs: this.soloStartTimeMs,
                soloResults: this.soloResults,
                soloSessionId: this.soloSessionId
            }, null);
        }
    },

    resumeSoloQuizFromPause() {
        if (!this.soloQuiz || !Array.isArray(this.soloQuestions)) return;
        const resumeModal = document.getElementById("solo-resume-modal");
        if (resumeModal) resumeModal.classList.add("hidden");

        this.isSoloPaused = false;
        this.soloQuestionStartedAtMs = Date.now();
        this.updateSoloPauseButtonUI();
        this.startSoloCountdownLoop(this.soloRemainingMs || ((this.soloRemainingSec || 20) * 1000));
        this.persistCurrentSoloSessionToStorage();
    },

    promptCancelPausedSoloQuiz() {
        this.pauseSoloQuiz(false);
        const resumeModal = document.getElementById("solo-resume-modal");
        if (resumeModal) resumeModal.classList.add("hidden");

        this.openConfirmModal(
            "Testni tugatishni tasdiqlang",
            "Haqiqatan ham joriy yakka (Solo) testni bekor qilib, testdan chiqmoqchimisiz?",
            async () => {
                this.stopSoloTimer();
                this.isSoloPaused = false;
                if (typeof AtestStorage !== "undefined" && AtestState.currentUser) {
                    await AtestStorage.clearSoloSession(AtestState.currentUser.id);
                }
                this.soloQuiz = null;
                this.soloQuestions = [];
                this.switchTab("home");
                this.renderHomeResumeBanners();
                this.showToast("Test bekor qilindi va menyuga qaytildi", "info");
            }
        );
    },

    startSoloCountdownLoop(durationMs) {
        this.stopSoloTimer();
        const totalQuizSec = Math.max(1, (this.soloQuiz ? this.soloQuiz.time_per_question : 20));
        const safeDurationMs = Math.max(250, durationMs || (totalQuizSec * 1000));
        this._soloDeadlinePerfMs = performance.now() + safeDurationMs;

        const animateSandglass = () => {
            if (this.isSoloPaused || !this.soloTimerInterval) return;
            const remMs = Math.max(0, this._soloDeadlinePerfMs - performance.now());
            this.soloRemainingMs = remMs;
            const bar = document.getElementById("solo-timer-bar");
            if (bar) {
                this.applySmoothSandglassBar(bar, remMs / 1000, totalQuizSec);
            }
            if (remMs > 0 && this.soloTimerInterval && !this.isSoloPaused) {
                this._soloSandglassRaf = requestAnimationFrame(animateSandglass);
            }
        };

        this.soloTimerInterval = setInterval(() => {
            if (this.isSoloPaused) return;
            const remMs = Math.max(0, this._soloDeadlinePerfMs - performance.now());
            this.soloRemainingMs = remMs;
            const nextSec = Math.ceil(remMs / 1000);
            if (nextSec !== this.soloRemainingSec) {
                this.soloRemainingSec = nextSec;
                if (this.soloRemainingSec <= 3 && this.soloRemainingSec > 0) {
                    AtestSound.playTick();
                }
                const label = document.getElementById("solo-timer-seconds");
                if (label) {
                    label.innerHTML = `${AtestIcons.svg("clock", 15)} <span>${this.soloRemainingSec}s</span>`;
                }
                if (this.soloRemainingSec % 2 === 0) {
                    this.persistCurrentSoloSessionToStorage();
                }
            }
            if (remMs <= 0) {
                this.soloRemainingSec = 0;
                this.soloRemainingMs = 0;
                this.submitSoloCurrentAnswer(true);
            }
        }, 120);

        this._soloSandglassRaf = requestAnimationFrame(animateSandglass);
    },

    renderSoloQuestion(isResumingQuestion = false) {
        this.stopSoloTimer();
        this.isSubmittingSolo = false;
        this.isSoloPaused = false;
        const q = this.soloQuestions[this.soloIndex];
        if (!q) {
            this.finishSoloQuiz();
            return;
        }

        const totalQuizSec = Math.max(1, (this.soloQuiz ? this.soloQuiz.time_per_question : 20));
        if (!isResumingQuestion) {
            this.soloSelectedIds = [];
            this.soloRemainingSec = totalQuizSec;
            this.soloRemainingMs = totalQuizSec * 1000;
            this.soloElapsedBeforePauseMs = 0;
        } else if (!this.soloRemainingMs || this.soloRemainingMs <= 0) {
            this.soloRemainingMs = (this.soloRemainingSec || totalQuizSec) * 1000;
        }

        const correctCount = q.options.filter(o => o.is_correct).length;

        document.getElementById("solo-quiz-title").textContent = this.soloQuiz.title;
        document.getElementById("solo-q-counter").textContent =
            `Savol: ${this.soloIndex + 1} / ${this.soloQuestions.length}`;
        document.getElementById("solo-q-text").textContent = q.question_text;
        document.getElementById("solo-multi-hint").innerHTML =
            correctCount > 1
                ? `${AtestIcons.svg("circle-alert", 16)} <span>Ko‘p javobli savol: <strong>${correctCount} ta to‘g‘ri javob</strong> mavjud (har bir to‘g‘ri tanlov = +1 ball)</span>`
                : `${AtestIcons.svg("circle-check", 16)} <span>Bitta to‘g‘ri javobni tanlang</span>`;

        const optionsBox = document.getElementById("solo-options-box");
        optionsBox.innerHTML = q.options.map((opt, idx) => `
            <button type="button" class="play-option-btn" data-id="${opt.id}">
                <span><strong>${idx + 1}.</strong> ${this.escapeHtml(opt.text)}</span>
                <span class="opt-check-indicator">${AtestIcons.svg("circle", 18)}</span>
            </button>
        `).join("");

        this.updateSoloOptionSelectionUI();
        this.updateSoloPauseButtonUI();

        optionsBox.querySelectorAll(".play-option-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                if (this.isSoloPaused || this.isSubmittingSolo) return;
                AtestSound.playClick();
                const optId = btn.getAttribute("data-id");
                if (correctCount === 1) {
                    this.soloSelectedIds = [optId];
                } else {
                    if (this.soloSelectedIds.includes(optId)) {
                        this.soloSelectedIds = this.soloSelectedIds.filter(id => id !== optId);
                    } else {
                        this.soloSelectedIds.push(optId);
                    }
                }
                this.updateSoloOptionSelectionUI();
                this.persistCurrentSoloSessionToStorage();
            });
        });

        this.soloQuestionStartedAtMs = Date.now();
        this.persistCurrentSoloSessionToStorage();
        this.updateSoloTimerUI();
        this.startSoloCountdownLoop(this.soloRemainingMs);
    },

    updateSoloOptionSelectionUI() {
        document.querySelectorAll("#solo-options-box .play-option-btn").forEach(btn => {
            const id = btn.getAttribute("data-id");
            const selected = this.soloSelectedIds.includes(id);
            btn.classList.toggle("selected", selected);
            btn.querySelector(".opt-check-indicator").innerHTML = selected
                ? AtestIcons.svg("circle-check", 18)
                : AtestIcons.svg("circle", 18);
        });
    },

    applySmoothSandglassBar(barEl, remainingSecFloat, totalSec) {
        if (!barEl) return;
        const safeTotal = Math.max(1, totalSec || 20);
        const ratio = Math.max(0, Math.min(1, remainingSecFloat / safeTotal));
        const pct = (ratio * 100).toFixed(2);
        barEl.classList.add("smooth-sandglass-bar");
        barEl.style.width = `${pct}%`;
        // Yashil (hue 145) -> Sariq (hue 42) -> Qizil (hue 0) silliq rang o'tishi
        const hue = Math.round(ratio * 145);
        const sat = ratio < 0.35 ? 86 : 78;
        const light = ratio < 0.5 ? 50 : 44;
        barEl.style.background = `linear-gradient(90deg, hsl(${hue}, ${sat}%, ${light}%), hsl(${Math.max(0, hue - 12)}, ${sat}%, ${Math.max(36, light - 6)}%))`;
    },

    applyTimerBarColor(barEl, remainingSec, totalSec) {
        this.applySmoothSandglassBar(barEl, remainingSec, totalSec);
    },

    updateSoloTimerUI() {
        const total = this.soloQuiz ? this.soloQuiz.time_per_question : 20;
        const bar = document.getElementById("solo-timer-bar");
        const label = document.getElementById("solo-timer-seconds");
        const floatSec = this.soloRemainingMs > 0 ? (this.soloRemainingMs / 1000) : this.soloRemainingSec;
        this.applySmoothSandglassBar(bar, floatSec, total);
        if (label) {
            label.innerHTML = `${AtestIcons.svg("clock", 15)} <span>${this.soloRemainingSec}s</span>`;
        }
    },

    stopSoloTimer() {
        if (this.soloTimerInterval) {
            clearInterval(this.soloTimerInterval);
            this.soloTimerInterval = null;
        }
        if (this._soloSandglassRaf) {
            cancelAnimationFrame(this._soloSandglassRaf);
            this._soloSandglassRaf = null;
        }
    },

    submitSoloCurrentAnswer(isTimeout = false) {
        if (this.isSubmittingSolo || this.isSoloPaused) return;
        if (!isTimeout && this.soloSelectedIds.length === 0) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, javob variantini tanlang!", "warning");
            return;
        }

        this.isSubmittingSolo = true;
        this.stopSoloTimer();
        const q = this.soloQuestions[this.soloIndex];
        const chosen = isTimeout ? [] : [...this.soloSelectedIds];
        const evalRes = AtestState.evaluateQuestionPartialScore(q, chosen);

        if (evalRes.isCorrect || evalRes.earnedPoints > 0) {
            AtestSound.playCorrectAnswer();
        } else {
            AtestSound.playWrongAnswer();
        }

        const optionsBox = document.getElementById("solo-options-box");
        if (optionsBox) {
            optionsBox.querySelectorAll(".play-option-btn").forEach(btn => {
                btn.disabled = true;
                const optId = btn.getAttribute("data-id");
                const optObj = (q.options || []).find(o => o.id === optId);
                const isSelected = chosen.includes(optId);
                const isCorrectOpt = Boolean(optObj && optObj.is_correct);
                btn.classList.remove("selected", "selected-pending-yellow");

                if (isCorrectOpt) {
                    btn.classList.add("option-reveal-correct");
                    const ind = btn.querySelector(".opt-check-indicator");
                    if (ind) ind.innerHTML = AtestIcons.svg("circle-check", 18);
                } else if (isSelected && !isCorrectOpt) {
                    btn.classList.add("option-reveal-wrong");
                    const ind = btn.querySelector(".opt-check-indicator");
                    if (ind) ind.innerHTML = AtestIcons.svg("x", 18);
                }
            });
        }

        const submitBtn = document.getElementById("solo-submit-answer-btn");
        if (submitBtn) submitBtn.disabled = true;

        const activeSliceMs = Math.max(100, Date.now() - (this.soloQuestionStartedAtMs || Date.now()));
        const qElapsedMs = (this.soloElapsedBeforePauseMs || 0) + activeSliceMs;
        this.soloResults.push({
            question_id: q.id,
            question_text: q.question_text,
            selected_ids: chosen,
            options: q.options,
            earned_points: evalRes.earnedPoints,
            max_points: evalRes.maxPoints,
            status: evalRes.status,
            is_correct: evalRes.isCorrect,
            is_partial: evalRes.isPartial,
            time_spent_ms: qElapsedMs,
            correct_time_ms: (evalRes.isCorrect || evalRes.isPartial) ? qElapsedMs : 0
        });

        clearTimeout(this._soloRevealTimeout);
        this._soloRevealTimeout = setTimeout(() => {
            if (submitBtn) submitBtn.disabled = false;
            this.soloIndex++;
            this.renderSoloQuestion(false);
        }, 950);
    },

    /**
     * 8-BO'LIM TALABI: Solo va Online test yakunlanganda savolma-savol ko'rib chiqish mexanizmi.
     * - Har bir savol alohida ko'rsatiladi.
     * - To'g'ri javoblar yashil (dot-green), noto'g'ri javoblar qizil (dot-red),
     *   javob berilmagan savollar alohida (dot-unanswered) belgi bilan ajratiladi.
     * - Har qanday savolning o'ziga bosganda uning barcha javob variantlari va
     *   foydalanuvchi tanlovi ochiladi/yopiladi.
     */
    renderVisualQuestionAnalysis(containerEl, analysisItems) {
        if (!containerEl) return;
        if (!Array.isArray(analysisItems) || analysisItems.length === 0) {
            containerEl.innerHTML = `<div style="color:var(--text-secondary); padding:12px;">Tahlil ma'lumotlari mavjud emas.</div>`;
            return;
        }

        containerEl.innerHTML = analysisItems.map((item, idx) => {
            const selectedSet = new Set(Array.isArray(item.selected_ids) ? item.selected_ids.map(String) : []);
            const st = item.status || (selectedSet.size === 0 ? "unanswered" : (item.is_correct ? "correct" : "wrong"));
            const dotClass = st === "correct"
                ? "dot-green"
                : (st === "partial" ? "dot-yellow" : (st === "wrong" ? "dot-red" : "dot-unanswered"));
            const dotSymbol = st === "correct"
                ? AtestIcons.svg("check", 15)
                : (st === "partial"
                    ? `${item.earned_points || 1}/${item.max_points || 2}`
                    : (st === "wrong" ? AtestIcons.svg("x", 15) : AtestIcons.svg("clock", 14)));
            const statusLabel = st === "correct"
                ? "To‘g‘ri"
                : (st === "partial" ? `Qisman (${item.earned_points}/${item.max_points})` : (st === "wrong" ? "Xato" : "Javobsiz"));
            const dotTitle = st === "correct"
                ? `To‘g‘ri javob (${item.earned_points || 1}/${item.max_points || 1} ball) — Variantlarni ko‘rish uchun bosing`
                : (st === "partial"
                    ? `Qisman to‘g‘ri (${item.earned_points}/${item.max_points} ball) — Variantlarni ko‘rish uchun bosing`
                    : (st === "wrong" ? "Noto‘g‘ri javob — Variantlarni ko‘rish uchun bosing" : "Javob belgilanmagan — Variantlarni ko‘rish uchun bosing"));

            const optionsList = Array.isArray(item.options) ? item.options : [];
            const optionsHtml = optionsList.map((opt, oIdx) => {
                const optIdStr = String(opt.id || "");
                const isSelected = selectedSet.has(optIdStr);
                const isCorrect = Boolean(opt.is_correct);
                let rowClass = "";
                let badgeHtml = "";

                if (isCorrect && isSelected) {
                    rowClass = "opt-row-correct";
                    badgeHtml = `<span class="analysis-opt-tag">✓ Sizning to‘g‘ri javobingiz</span>`;
                } else if (isCorrect) {
                    rowClass = "opt-row-correct";
                    badgeHtml = `<span class="analysis-opt-tag">✓ To‘g‘ri javob</span>`;
                } else if (isSelected && !isCorrect) {
                    rowClass = "opt-row-user-wrong";
                    badgeHtml = `<span class="analysis-opt-tag">✗ Siz tanlagan xato javob</span>`;
                }

                return `
                    <div class="analysis-opt-row ${rowClass}">
                        <span><strong>${oIdx + 1}.</strong> ${this.escapeHtml(opt.text || opt.option_text || "")}</span>
                        ${badgeHtml}
                    </div>
                `;
            }).join("");

            const unansweredBanner = st === "unanswered"
                ? `<div style="font-size:12.5px; font-weight:700; color:#b45309; background:#fef3c7; border:1px solid #fde68a; padding:6px 10px; border-radius:8px; margin-bottom:4px; display:flex; align-items:center; gap:6px;">
                       ${AtestIcons.svg("clock", 14)}
                       <span>Ushbu savolga javob belgilanmagan (Javobsiz)</span>
                   </div>`
                : "";

            return `
                <div class="analysis-q-item clickable-question" data-idx="${idx}">
                    <div class="analysis-q-top">
                        <span class="analysis-q-title">${idx + 1}. ${this.escapeHtml(item.question_text)}</span>
                        <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
                            <span style="font-size:12px; font-weight:700; color:${st === "correct" ? "var(--success-color)" : (st === "wrong" ? "var(--danger-color)" : "#b45309")};">${statusLabel}</span>
                            <button type="button" class="analysis-circle-dot ${dotClass}" style="${st === "partial" ? "width:auto; min-width:36px; padding:0 8px; border-radius:999px; font-size:12px;" : ""}" title="${this.escapeHtml(dotTitle)}" aria-label="${this.escapeHtml(dotTitle)}">
                                ${dotSymbol}
                            </button>
                        </div>
                    </div>
                    <div class="analysis-options-breakdown analysis-answer-reveal hidden">
                        ${unansweredBanner}
                        ${optionsHtml}
                    </div>
                </div>
            `;
        }).join("");

        containerEl.querySelectorAll(".analysis-q-item.clickable-question").forEach(row => {
            row.addEventListener("click", () => {
                AtestSound.playClick();
                const revealBox = row.querySelector(".analysis-answer-reveal");
                if (revealBox) {
                    revealBox.classList.toggle("hidden");
                }
            });
        });
    },

    async finishSoloQuiz() {
        this.stopSoloTimer();
        this.isSoloPaused = false;
        if (typeof AtestStorage !== "undefined" && AtestState.currentUser) {
            await AtestStorage.clearSoloSession(AtestState.currentUser.id);
        }
        const sessionKey = this.soloSessionId || ("solo_" + (this.soloStartTimeMs || Date.now()));
        if (this.completedSoloSessionIds.has(sessionKey)) {
            return;
        }
        this.completedSoloSessionIds.add(sessionKey);

        const totalQ = this.soloQuestions.length;
        const maxPossiblePoints = AtestState.computeTotalMaxScoreForQuestions(this.soloQuestions);
        const earnedPoints = this.soloResults.reduce((acc, r) => acc + (typeof r.earned_points === "number" ? r.earned_points : (r.is_correct ? 1 : 0)), 0);

        const correctCount = this.soloResults.filter(r => r.status === "correct" || r.status === "partial").length;
        const wrongCount = this.soloResults.filter(r => r.status === "wrong").length;
        const unansweredCount = this.soloResults.filter(r => r.status === "unanswered").length;

        const percent = AtestState.computeFairAccuracyPercent(earnedPoints, maxPossiblePoints);
        const percentText = AtestState.formatPercentDisplay(percent);
        const elapsedSec = Math.max(1, Math.round((Date.now() - this.soloStartTimeMs) / 1000));

        const origQuiz = AtestState.quizzes.find(q => q.id === this.soloQuiz.id);
        if (origQuiz) {
            origQuiz.solo_plays_count = (origQuiz.solo_plays_count || 0) + 1;
            AtestState.saveQuizzes();
        }

        const soloCorrectTimeMs = this.soloResults.reduce((acc, r) => acc + (r.correct_time_ms || 0), 0);
        const soloCorrectTimeSec = Number((soloCorrectTimeMs / 1000).toFixed(1));

        await AtestState.recordTestResult({
            id: "sh_" + Date.now(),
            quiz_id: this.soloQuiz.id,
            quiz_title: this.soloQuiz.title,
            author_id: this.soloQuiz.author_id || null,
            author_nickname: this.soloQuiz.author_nickname || "Muallif",
            participant_nickname: AtestState.getUserDisplayName(AtestState.currentUser) || "Siz",
            score: earnedPoints,
            max_score: maxPossiblePoints,
            correct_count: correctCount,
            wrong_count: wrongCount,
            unanswered_count: unansweredCount,
            total: maxPossiblePoints,
            questions_count: totalQ,
            percent: percent,
            duration_sec: elapsedSec,
            correct_time_ms: soloCorrectTimeMs,
            correct_time_sec: soloCorrectTimeSec,
            rank: 1,
            participants_count: 1,
            date: AtestState.nowFormatted()
        }, "SOLO");

        if (percent >= 70) {
            AtestSound.playFanfare();
        } else {
            AtestSound.playQuizFinished();
        }

        this.updateHeaderFocusMode("solo-result");
        document.getElementById("view-solo-play").classList.add("hidden");
        document.getElementById("view-solo-result").classList.remove("hidden");

        document.getElementById("solo-res-score").innerHTML = `
            ${earnedPoints} / ${maxPossiblePoints} ball
            ${earnedPoints === maxPossiblePoints && maxPossiblePoints > 0 ? `<span class="perfect-gold-badge" style="vertical-align:middle; margin-left:8px;">${AtestIcons.svg("sparkles", 14)} <span>Mukammal 100%</span></span>` : ``}
        `;
        document.getElementById("solo-res-percent").textContent = `${percentText} natija • Jami savollar: ${totalQ} ta • Sarflangan vaqt: ${elapsedSec} soniya`;

        const countersEl = document.getElementById("solo-res-counters");
        if (countersEl) {
            countersEl.innerHTML = `
                <span class="meta-badge" style="color:var(--success-color);">${AtestIcons.svg("circle-check", 14)} <span>To‘g‘ri javoblar: ${correctCount} / ${totalQ}</span></span>
                <span class="meta-badge" style="color:var(--danger-color);">${AtestIcons.svg("circle-alert", 14)} <span>Xato savollar: ${wrongCount}</span></span>
                <span class="meta-badge" style="color:var(--warning-color);">${AtestIcons.svg("clock", 14)} <span>Belgilanmagan: ${unansweredCount}</span></span>
            `;
        }

        const reviewBox = document.getElementById("solo-res-review-list");
        this.renderVisualQuestionAnalysis(reviewBox, this.soloResults);
    },

    /* ==========================================================================
       4. JOIN TEST VA ONLINE MULTIPLAYER XONASI (SILLIQ 60FPS TIMER VA KOMBINATORIKA)
       ========================================================================== */
    generateSixDigitPin() {
        return String(Math.floor(100000 + Math.random() * 900000));
    },

    stopMultiplayerIntervals() {
        if (this.multiTimerInterval) {
            clearInterval(this.multiTimerInterval);
            this.multiTimerInterval = null;
        }
        if (this.participantTimerInterval) {
            clearInterval(this.participantTimerInterval);
            this.participantTimerInterval = null;
        }
        if (this._multiSandglassRaf) {
            cancelAnimationFrame(this._multiSandglassRaf);
            this._multiSandglassRaf = null;
        }
        if (this.roomSyncPollInterval) {
            clearInterval(this.roomSyncPollInterval);
            this.roomSyncPollInterval = null;
        }
        if (this.pinDisplayInterval) {
            clearInterval(this.pinDisplayInterval);
            this.pinDisplayInterval = null;
        }
        if (this._roomRefreshDebounceTimer) {
            clearTimeout(this._roomRefreshDebounceTimer);
            this._roomRefreshDebounceTimer = null;
        }
    },

    /**
     * 10-BO'LIM TALABI: 35+ ishtirokchi bir vaqtda javob yuborganda Realtime hodisalarini
     * birlashtirish (Debounce + In-flight Coalescing) — ortiqcha Supabase so'rovlarini keskin kamaytiradi.
     */
    scheduleRoomStateRefresh(roomId, delayMs = 240) {
        if (!roomId || String(roomId).startsWith("room_")) return;
        this._pendingRoomRefreshId = roomId;
        if (this._roomRefreshDebounceTimer) return;
        this._roomRefreshDebounceTimer = setTimeout(async () => {
            this._roomRefreshDebounceTimer = null;
            const targetId = this._pendingRoomRefreshId;
            if (targetId) {
                await this.refreshRoomStateFromSupabase(targetId, true);
            }
        }, Math.max(80, delayMs));
    },

    startRoomSyncPolling(roomId) {
        if (this.roomSyncPollInterval) {
            clearInterval(this.roomSyncPollInterval);
            this.roomSyncPollInterval = null;
        }
        if (!roomId || String(roomId).startsWith("room_")) return;

        this.roomSyncPollInterval = setInterval(async () => {
            if (!AtestState.activeRoom || AtestState.activeRoom.id !== roomId) {
                clearInterval(this.roomSyncPollInterval);
                this.roomSyncPollInterval = null;
                return;
            }
            if (document.visibilityState === "hidden") return;
            await this.refreshRoomStateFromSupabase(roomId);
        }, 3500);
    },

    /**
     * 3-BO'LIM TALABI: Online testda serverning authoritative timestamp qiymatiga tayangan
     * 60fps requestAnimationFrame silliq vaqt animatsiyasi (Solo rejimidek uzluksiz).
     */
    syncMultiplayerQuestionDeadline(room, computedRemainingMs = null) {
        if (!room) return;
        const totalSec = Math.max(1, room.time_per_question || 20);
        const qIdx = room.current_question_index || 0;

        if (room.status === "PAUSED" || room.question_revealed || room.all_participants_answered) {
            const remMs = (room.question_revealed || room.all_participants_answered)
                ? 0
                : (typeof computedRemainingMs === "number" ? computedRemainingMs : (room.remaining_seconds || totalSec) * 1000);
            this._multiQuestionDeadlinePerfMs = performance.now() + Math.max(0, remMs);
            this._multiDeadlineForQIndex = qIdx;
            return;
        }

        let targetRemMs = null;
        if (typeof computedRemainingMs === "number" && computedRemainingMs >= 0) {
            targetRemMs = computedRemainingMs;
        } else if (room.question_started_at) {
            const startedSrvMs = new Date(room.question_started_at).getTime();
            const nowSrvMs = AtestState.getServerSynchronizedNowMs();
            if (!isNaN(startedSrvMs) && startedSrvMs > 0) {
                const elapsedMs = Math.max(0, nowSrvMs - startedSrvMs);
                targetRemMs = Math.max(0, (totalSec * 1000) - elapsedMs);
            }
        }
        if (targetRemMs === null) {
            targetRemMs = Math.max(0, (room.remaining_seconds !== undefined ? room.remaining_seconds : totalSec) * 1000);
        }

        const newDeadlinePerf = performance.now() + targetRemMs;
        // Agar savol o'zgargan bo'lsa yoki server bilan farq >450ms bo'lsa, deadline yangilanadi (kichik tebranishlarda animatsiya sakramasligi uchun)
        if (this._multiDeadlineForQIndex !== qIdx || !this._multiQuestionDeadlinePerfMs || Math.abs(newDeadlinePerf - this._multiQuestionDeadlinePerfMs) > 450) {
            this._multiQuestionDeadlinePerfMs = newDeadlinePerf;
            this._multiDeadlineForQIndex = qIdx;
        }
    },

    startMultiplayerSmoothTimerLoop() {
        if (this._multiSandglassRaf) {
            cancelAnimationFrame(this._multiSandglassRaf);
            this._multiSandglassRaf = null;
        }
        if (this.participantTimerInterval) {
            clearInterval(this.participantTimerInterval);
            this.participantTimerInterval = null;
        }

        const room = AtestState.activeRoom;
        if (!room) return;
        this.syncMultiplayerQuestionDeadline(room, room.computed_remaining_ms);

        const stepSmoothBar = () => {
            const r = AtestState.activeRoom;
            if (!r || r.status === "FINISHED" || r.status === "EXPIRED") {
                this._multiSandglassRaf = null;
                return;
            }
            const totalSec = Math.max(1, r.time_per_question || 20);
            const barEl = document.getElementById("multi-timer-bar");
            const secEl = document.getElementById("multi-timer-seconds");

            if (r.status === "PAUSED") {
                this._multiQuestionDeadlinePerfMs = performance.now() + ((r.remaining_seconds || 1) * 1000);
                if (barEl) this.applySmoothSandglassBar(barEl, r.remaining_seconds || 0, totalSec);
                this._multiSandglassRaf = requestAnimationFrame(stepSmoothBar);
                return;
            }

            const remMs = (r.question_revealed || r.all_participants_answered)
                ? 0
                : Math.max(0, (this._multiQuestionDeadlinePerfMs || performance.now()) - performance.now());
            const remFloatSec = remMs / 1000;
            const nextCeilSec = Math.ceil(remFloatSec);

            if (barEl) {
                this.applySmoothSandglassBar(barEl, remFloatSec, totalSec);
            }

            if (nextCeilSec !== r.remaining_seconds) {
                r.remaining_seconds = nextCeilSec;
                if (nextCeilSec <= 3 && nextCeilSec > 0 && r.status === "IN_PROGRESS") {
                    AtestSound.playTick();
                }
                if (secEl) {
                    secEl.innerHTML = `${AtestIcons.svg("clock", 15)} <span>${nextCeilSec}s</span>`;
                }
            }

            if (remMs <= 0 && r.status === "IN_PROGRESS" && !r.question_revealed) {
                r.remaining_seconds = 0;
                r.question_revealed = true;
                this.renderMultiplayerGameUI();
                if (this.multiRole !== "ADMIN" && !String(r.id).startsWith("room_")) {
                    this.scheduleRoomStateRefresh(r.id, 150);
                }
            }

            this._multiSandglassRaf = requestAnimationFrame(stepSmoothBar);
        };

        this._multiSandglassRaf = requestAnimationFrame(stepSmoothBar);
    },

    startParticipantLocalTimerTick() {
        this.startMultiplayerSmoothTimerLoop();
    },

    startAdminUsersAutoRefresh() {
        this.stopAdminUsersAutoRefresh();
        if (!AtestState.currentUser || AtestState.currentUser.role !== "admin") return;
        this.adminUsersPollInterval = setInterval(() => {
            if (this.currentTab !== "users" || document.visibilityState === "hidden") return;
            this.renderAdminUsersSection();
        }, 8000);
    },

    stopAdminUsersAutoRefresh() {
        if (this.adminUsersPollInterval) {
            clearInterval(this.adminUsersPollInterval);
            this.adminUsersPollInterval = null;
        }
    },

    async createOnlineRoomAsAdmin(quizId, startOptions = null) {
        if (!this.requireFullAccountOrRedirect()) return;
        const quiz = AtestState.quizzes.find(q => q.id === quizId) || this.pendingStartQuizObj;
        if (!quiz) return;
        if ((!Array.isArray(quiz.questions) || quiz.questions.length === 0) && typeof AtestStorage !== "undefined") {
            const loadedQs = await AtestStorage.getLargeQuizQuestions(quiz.id);
            if (Array.isArray(loadedQs) && loadedQs.length > 0) {
                quiz.questions = loadedQs;
            }
        }

        this.stopMultiplayerIntervals();

        await AtestState.ensureCurrentUserSyncedToServer();

        if (String(quiz.id).startsWith("quiz_")) {
            await AtestState.saveQuizToBackend(quiz, false, true);
            AtestState.saveQuizzes();
        }

        let questions = JSON.parse(JSON.stringify(quiz.questions || []));
        let rangeStartVal = 1;
        let rangeEndVal = questions.length;

        // 1. Savollar oralig'ini tanlash
        if (startOptions && !startOptions.allQuestions && startOptions.rangeStart && startOptions.rangeEnd) {
            rangeStartVal = Math.max(1, parseInt(startOptions.rangeStart, 10) || 1);
            rangeEndVal = Math.min(questions.length, parseInt(startOptions.rangeEnd, 10) || questions.length);
            if (rangeStartVal <= rangeEndVal) {
                questions = questions.slice(rangeStartVal - 1, rangeEndVal);
            }
        }

        const poolN = questions.length;
        const useShuffleQ = startOptions ? Boolean(startOptions.shuffleQuestions) : Boolean(quiz.shuffle_questions);
        const useShuffleO = startOptions ? Boolean(startOptions.shuffleOptions) : (quiz.shuffle_options !== false);
        const uniqueCombo = Boolean(startOptions && startOptions.uniqueCombination);
        const effectiveTimeSec = (startOptions && startOptions.timePerQuestion) ? startOptions.timePerQuestion : (quiz.time_per_question || 20);
        const targetK = (startOptions && !startOptions.allQuestions && startOptions.questionCount)
            ? Math.max(1, Math.min(poolN, parseInt(startOptions.questionCount, 10) || poolN))
            : poolN;

        // Agar Takrorlanmas kombinatsiya O'CHIRILGAN bo'lsa, odatiy tartibda savollar aralashtiriladi va targetK ga kesiladi
        // Agar Takrorlanmas kombinatsiya YOQILGAN bo'lsa, butun poolN bazasi saqlanadi va har bir ishtirokchiga server/algoritm targetK tadan takrorlanmas kombinatsiya C(n, k) beradi!
        if (useShuffleQ && !uniqueCombo) {
            questions = this.shuffleArray(questions);
        }
        if (!uniqueCombo && targetK < questions.length) {
            questions = questions.slice(0, targetK);
        }
        if (useShuffleO && !uniqueCombo) {
            questions.forEach(q => { q.options = this.shuffleArray(q.options || []); });
        }

        const nowMs = Date.now();
        const fiveMinutesMs = 300 * 1000;

        let pinCode = this.generateSixDigitPin();
        let qrToken = (window.AtestConfig && typeof window.AtestConfig.generateQRToken === "function")
            ? window.AtestConfig.generateQRToken()
            : ("atqr_" + AtestState.generateUUID().replace(/-/g, ""));
        let roomId = "room_" + nowMs;
        let serverPinUntilMs = nowMs + fiveMinutesMs;
        let serverQrUntilMs = nowMs + fiveMinutesMs;

        if (AtestState.supabaseClient && !String(quiz.id).startsWith("quiz_")) {
            try {
                let { data: sbRoom, error: sbErr } = await AtestState.supabaseClient.rpc("create_online_room", {
                    p_quiz_id: quiz.id,
                    p_host_id: AtestState.currentUser.id
                });
                if (Array.isArray(sbRoom) && sbRoom[0]) {
                    sbRoom = sbRoom[0];
                }
                if (!sbErr && sbRoom && (sbRoom.pin_code || sbRoom.room_id || sbRoom.id)) {
                    pinCode = sbRoom.pin_code || pinCode;
                    roomId = sbRoom.id || sbRoom.room_id || roomId;
                    if (sbRoom.qr_token) qrToken = sbRoom.qr_token;
                    if (sbRoom.pin_display_until) serverPinUntilMs = new Date(sbRoom.pin_display_until).getTime();
                    if (sbRoom.qr_expires_at) serverQrUntilMs = new Date(sbRoom.qr_expires_at).getTime();
                } else if (sbErr) {
                    const { data: directRoom, error: directRoomErr } = await AtestState.supabaseClient
                        .from("rooms")
                        .insert({
                            pin_code: pinCode,
                            qr_token: qrToken,
                            qr_expires_at: new Date(nowMs + fiveMinutesMs).toISOString(),
                            quiz_id: quiz.id,
                            host_id: AtestState.currentUser.id,
                            status: "LOBBY",
                            current_question_index: 0,
                            pin_display_until: new Date(nowMs + fiveMinutesMs).toISOString(),
                            pin_expires_at: new Date(nowMs + fiveMinutesMs).toISOString()
                        })
                        .select("*")
                        .maybeSingle();
                    if (!directRoomErr && directRoom && directRoom.id) {
                        pinCode = directRoom.pin_code;
                        roomId = directRoom.id;
                        if (directRoom.qr_token) qrToken = directRoom.qr_token;
                    } else {
                        this.showToast(sbErr.message || "Online xona yaratishda xatolik!", "error");
                        return;
                    }
                }

                // MUHIM TUZATISH: configure_room_test_settings_rpc ni AWAIT bilan chaqiramiz (race condition bo'lmasligi uchun!)
                const activeQIds = questions.map(q => q.id).filter(id => id && !String(id).startsWith("q_"));
                if (!String(roomId).startsWith("room_")) {
                    const { error: cfgErr } = await AtestState.supabaseClient.rpc("configure_room_test_settings_rpc", {
                        p_room_id: roomId,
                        p_host_id: AtestState.currentUser.id,
                        p_active_question_ids: activeQIds.length > 0 ? activeQIds : null,
                        p_unique_combination: uniqueCombo,
                        p_shuffle_questions: useShuffleQ,
                        p_shuffle_options: useShuffleO,
                        p_range_start: rangeStartVal,
                        p_range_end: rangeEndVal,
                        p_question_time_sec: effectiveTimeSec,
                        p_questions_per_participant: targetK
                    });
                    if (cfgErr && String(cfgErr.message || "").includes("Could not find")) {
                        await AtestState.supabaseClient.rpc("configure_room_test_settings_rpc", {
                            p_room_id: roomId,
                            p_host_id: AtestState.currentUser.id,
                            p_active_question_ids: activeQIds.length > 0 ? activeQIds : null,
                            p_unique_combination: uniqueCombo,
                            p_shuffle_questions: useShuffleQ,
                            p_shuffle_options: useShuffleO,
                            p_range_start: rangeStartVal,
                            p_range_end: rangeEndVal,
                            p_question_time_sec: effectiveTimeSec
                        }).catch(() => {});
                    }
                }
            } catch (e) {
                console.error("[ATest Online Room] createOnlineRoomAsAdmin xatosi:", e);
            }
        }

        const rawHostQuestions = uniqueCombo && targetK < questions.length ? questions.slice(0, targetK) : questions;
        const hostQuestions = AtestState.maskOnlineQuestionsCorrectFlags(rawHostQuestions, "LOBBY");
        const capInfo = AtestState.computeCombinatorialCapacity(poolN, targetK, 35);
        const hostName = AtestState.getUserDisplayName(AtestState.currentUser) || "Tashkilotchi";
        const room = {
            id: roomId,
            pin_code: pinCode,
            qr_token: qrToken,
            qr_expires_at: serverQrUntilMs,
            quiz_id: quiz.id,
            quiz_title: (startOptions && startOptions.quizTitle) ? startOptions.quizTitle : quiz.title,
            author_nickname: hostName,
            host_id: AtestState.currentUser.id,
            time_per_question: effectiveTimeSec,
            unique_combination: uniqueCombo,
            shuffle_questions_mode: useShuffleQ,
            shuffle_options_mode: useShuffleO,
            questions_per_participant: targetK,
            total_pool_questions: poolN,
            combinatorial_capacity: capInfo,
            range_start_q: rangeStartVal,
            range_end_q: rangeEndVal,
            questions: hostQuestions,
            status: "LOBBY",
            current_question_index: 0,
            remaining_seconds: effectiveTimeSec,
            computed_remaining_ms: effectiveTimeSec * 1000,
            pin_display_until: Math.max(serverPinUntilMs, nowMs + fiveMinutesMs),
            pin_expires_at: Math.max(serverPinUntilMs, nowMs + fiveMinutesMs),
            participants: []
        };

        this.multiRole = "ADMIN";
        this.isPinMaskedOnScreen = false;
        this.multiMyAnswersLog = [];
        this._lastRenderedMultiSig = "";
        AtestState.broadcastRoom(room);
        AtestState.subscribeRoomRealtime(room.id);
        this.startRoomSyncPolling(room.id);
        this.startPinDisplayCountdown();
        this.openMultiplayerLobbyView();
        AtestSound.playOnlineStart();
        this.showToast(`Online xona ochildi! 6 xonali kod: ${room.pin_code}`, "success");
    },

    startPinDisplayCountdown() {
        if (this.pinDisplayInterval) clearInterval(this.pinDisplayInterval);
        // 11-BO'LIM TALABI: 5 daqiqa = 300 soniya
        this.pinDisplaySecLeft = 300;
        this.isPinMaskedOnScreen = false;

        this.pinDisplayInterval = setInterval(() => {
            const room = AtestState.activeRoom;
            if (!room || room.status !== "LOBBY") {
                clearInterval(this.pinDisplayInterval);
                return;
            }

            if (room.pin_expires_at && Date.now() > room.pin_expires_at) {
                room.status = "EXPIRED";
                AtestState.broadcastRoom(room);
                clearInterval(this.pinDisplayInterval);
                this.showToast("PIN va QR kodning 5 daqiqalik amal qilish muddati tugadi!", "warning");
                this.updateLobbyPinDisplayUI();
                return;
            }

            if (this.pinDisplaySecLeft > 0) {
                this.pinDisplaySecLeft--;
                if (this.pinDisplaySecLeft === 0) {
                    this.isPinMaskedOnScreen = true;
                }
                this.updateLobbyPinDisplayUI();
            }
        }, 1000);
    },

    updateLobbyPinDisplayUI() {
        const room = AtestState.activeRoom;
        if (!room) return;

        const codeEl = document.getElementById("lobby-pin-code");
        const dispTimerEl = document.getElementById("lobby-pin-display-timer");
        const valTimerEl = document.getElementById("lobby-pin-validity-timer");
        const qrBoxEl = document.getElementById("lobby-qr-box");
        const qrSectionEl = document.getElementById("lobby-qr-section");

        if (codeEl) {
            if (this.isPinMaskedOnScreen) {
                codeEl.textContent = "••••••";
                codeEl.classList.add("masked-pin");
            } else {
                codeEl.textContent = room.pin_code;
                codeEl.classList.remove("masked-pin");
            }
        }

        // 9.1 & 9.2-BO'LIM TALABLARI: 6 xonali PIN kod ostida takrorlanmas QR kodni chizish
        if (qrBoxEl && qrSectionEl) {
            if (this.isPinMaskedOnScreen) {
                qrSectionEl.style.opacity = "0.35";
            } else {
                qrSectionEl.style.opacity = "1";
                const qrUrl = this.buildRoomQrJoinUrl(room);
                if (qrBoxEl.getAttribute("data-qr-url") !== qrUrl) {
                    qrBoxEl.setAttribute("data-qr-url", qrUrl);
                    qrBoxEl.innerHTML = this.generateQrCodeSvg(qrUrl);
                }
            }
        }

        const mm = String(Math.floor(this.pinDisplaySecLeft / 60)).padStart(2, "0");
        const ss = String(this.pinDisplaySecLeft % 60).padStart(2, "0");

        if (dispTimerEl) {
            dispTimerEl.innerHTML = this.isPinMaskedOnScreen
                ? `${AtestIcons.svg("eye-off", 15)} <span>5 daqiqalik muddat tugadi (Kodni yangilang)</span>`
                : `${AtestIcons.svg("eye", 15)} <span>PIN va QR vaqti: ${mm}:${ss} (${this.pinDisplaySecLeft}s)</span>`;
        }

        if (valTimerEl) {
            valTimerEl.innerHTML = `${AtestIcons.svg("clock", 15)} <span>Amal qilish muddati: 5 daqiqa</span>`;
        }
    },

    async revealPinForOneMinute() {
        const room = AtestState.activeRoom;
        if (!room || room.status !== "LOBBY") return;

        AtestSound.playClick();
        const fiveMinMs = 300 * 1000;
        room.pin_display_until = Date.now() + fiveMinMs;
        room.pin_expires_at = Date.now() + fiveMinMs;
        room.qr_expires_at = Date.now() + fiveMinMs;
        if (AtestState.supabaseClient && !String(room.id).startsWith("room_")) {
            try {
                await AtestState.supabaseClient.rpc("refresh_room_pin", {
                    p_room_id: room.id,
                    p_generate_new_code: false,
                    p_host_id: AtestState.currentUser ? AtestState.currentUser.id : null
                });
            } catch (e) {}
        }
        this.startPinDisplayCountdown();
        this.updateLobbyPinDisplayUI();
        this.showToast("PIN va QR kod yana 5 daqiqa davomida faol!", "info");
    },

    isCurrentUserRoomAdmin(room = AtestState.activeRoom) {
        if (!room || !AtestState.currentUser) return false;
        return this.multiRole === "ADMIN" && String(room.host_id) === String(AtestState.currentUser.id);
    },

    async regenerateRoomPin() {
        const room = AtestState.activeRoom;
        if (!room || room.status !== "LOBBY") return;
        if (!this.isCurrentUserRoomAdmin(room)) {
            this.showToast("Faqat test xonasi administratori yangi kod yarata oladi!", "warning");
            return;
        }

        let newPin = this.generateSixDigitPin();
        let newQrToken = (window.AtestConfig && typeof window.AtestConfig.generateQRToken === "function")
            ? window.AtestConfig.generateQRToken()
            : ("atqr_" + AtestState.generateUUID().replace(/-/g, ""));

        if (AtestState.supabaseClient && !String(room.id).startsWith("room_")) {
            try {
                let { data } = await AtestState.supabaseClient.rpc("refresh_room_pin", {
                    p_room_id: room.id,
                    p_generate_new_code: true,
                    p_host_id: AtestState.currentUser ? AtestState.currentUser.id : null
                });
                if (Array.isArray(data) && data[0]) data = data[0];
                if (data && data.pin_code) {
                    newPin = data.pin_code;
                }
                if (data && data.qr_token) {
                    newQrToken = data.qr_token;
                }
            } catch (e) {}
        }

        const fiveMinMs = 300 * 1000;
        room.pin_code = newPin;
        room.qr_token = newQrToken;
        room.pin_display_until = Date.now() + fiveMinMs;
        room.pin_expires_at = Date.now() + fiveMinMs;
        room.qr_expires_at = Date.now() + fiveMinMs;

        AtestState.broadcastRoom(room);
        AtestSound.playClick();
        this.startPinDisplayCountdown();
        this.renderMultiplayerLobby();
        this.showToast(`Yangi 6 xonali PIN va QR kod yaratildi: ${room.pin_code} (5 daqiqa faol)`, "success");
    },

    renderJoinSection() {
        const hintEl = document.getElementById("join-active-room-hint");
        const pinInput = document.getElementById("join-pin-input");
        if (pinInput) {
            pinInput.value = "";
        }
        if (hintEl) {
            hintEl.textContent = "Test tashkilotchisi tomonidan e'lon qilingan 6 xonali kodni kiriting.";
        }
    },

    /**
     * 3 VA 5-BO'LIM TALABLARI:
     * - Foydalanuvchi profilining yuklanishi kutib turiladi va full_name / nickname yagona manbadan olinadi.
     * - Ismi/profili mavjud foydalanuvchiga hech qachon "Ism kiritilmagan" xatosi chiqmaydi!
     * - Boshqa telefondan 6 xonali PIN kod kiritilganda Supabase rooms va room_participants orqali xonaga qo'shiladi.
     */
    async joinOnlineRoomByPin() {
        if (this.isJoiningRoom) return;
        if (!AtestState.currentUser) {
            this.showOnboardingScreen();
            return;
        }
        if (AtestState.isCurrentUserBlocked()) {
            this.checkAndShowBlockedOverlay();
            return;
        }

        const pinInput = document.getElementById("join-pin-input").value.replace(/\D/g, "").trim();
        if (!/^\d{6}$/.test(pinInput)) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, faqat 6 xonali raqamli kodni kiriting!", "warning");
            return;
        }

        this.isJoiningRoom = true;
        const joinBtn = document.getElementById("join-room-submit-btn");
        joinBtn.disabled = true;
        joinBtn.innerHTML = `${AtestIcons.svg("clock", 18)} <span>Tekshirilmoqda...</span>`;

        try {
            // 1. Profil ma'lumotlarini server bilan sinxronlaymiz va foydalanuvchi ismini yagona manbadan olamiz
            await AtestState.ensureCurrentUserSyncedToServer();
            const participantDisplayName =
                AtestState.getUserDisplayName(AtestState.currentUser) ||
                AtestState.getUserFullName(AtestState.currentUser) ||
                (AtestState.currentUser && AtestState.currentUser.login_username) ||
                "Ishtirokchi";

            if (AtestState.supabaseClient) {
                let { data: rpcJoin, error: rpcErr } = await AtestState.supabaseClient.rpc("join_room_by_pin", {
                    p_pin_code: pinInput,
                    p_nickname: participantDisplayName,
                    p_user_id: AtestState.currentUser.id
                });

                if (rpcErr && String(rpcErr.message || "").includes("Could not find")) {
                    const retryJoin = await AtestState.supabaseClient.rpc("join_room_by_pin", {
                        p_pin_code: pinInput,
                        p_nickname: participantDisplayName
                    });
                    rpcJoin = retryJoin.data;
                    rpcErr = retryJoin.error;
                }

                if (!rpcErr && rpcJoin && rpcJoin.room) {
                    this.stopMultiplayerIntervals();
                    this.multiRole = rpcJoin.is_host ? "ADMIN" : "PARTICIPANT";
                    this.multiMyAnswersLog = [];

                    const initialParticipants = Array.isArray(rpcJoin.participants)
                        ? rpcJoin.participants.map(p => ({
                            user_id: p.user_id,
                            nickname: p.nickname_at_runtime || p.nickname || "Ishtirokchi",
                            first_name: p.first_name_at_runtime || p.first_name || p.nickname_at_runtime || "Ishtirokchi",
                            avatar_url: p.avatar_url_at_runtime || p.avatar_url || null,
                            role: p.role_at_runtime || p.role || "user",
                            special_frame: p.special_frame_at_runtime || p.special_frame || "none",
                            avatar: (p.nickname_at_runtime || p.nickname || "U").slice(0, 2).toUpperCase(),
                            score: p.total_score || p.score || 0,
                            correct_count: p.correct_count || 0,
                            wrong_count: p.wrong_count || 0,
                            unanswered_count: p.unanswered_count || 0,
                            total_time_sec: Math.round((p.total_time_ms || 0) / 1000),
                            correct_time_ms: typeof p.correct_time_ms === "number" ? p.correct_time_ms : 0,
                            correct_time_sec: typeof p.correct_time_sec === "number" ? Number(p.correct_time_sec) : Number(((p.correct_time_ms || 0) / 1000).toFixed(1)),
                            answered_q_index: typeof p.answered_question_index === "number" ? p.answered_question_index : -1,
                            answers_log: Array.isArray(p.answers_log) ? p.answers_log : []
                        }))
                        : [];

                    AtestState.activeRoom = {
                        id: rpcJoin.room.id,
                        pin_code: rpcJoin.room.pin_code,
                        quiz_id: rpcJoin.room.quiz_id,
                        quiz_title: (rpcJoin.quiz && rpcJoin.quiz.title) || "Online Test",
                        author_nickname: (rpcJoin.quiz && rpcJoin.quiz.author_nickname) || "Tashkilotchi",
                        host_id: rpcJoin.room.host_id,
                        time_per_question: (rpcJoin.quiz && rpcJoin.quiz.time_per_question) || 20,
                        status: rpcJoin.room.status || "LOBBY",
                        current_question_index: rpcJoin.room.current_question_index || 0,
                        remaining_seconds: typeof rpcJoin.computed_remaining_seconds === "number"
                            ? rpcJoin.computed_remaining_seconds
                            : ((rpcJoin.quiz && rpcJoin.quiz.time_per_question) || 20),
                        pin_display_until: new Date(rpcJoin.room.pin_display_until).getTime(),
                        pin_expires_at: new Date(rpcJoin.room.pin_expires_at).getTime(),
                        questions: Array.isArray(rpcJoin.questions) ? rpcJoin.questions : [],
                        participants: initialParticipants
                    };

                    await this.refreshRoomStateFromSupabase(rpcJoin.room.id);
                    AtestState.subscribeRoomRealtime(rpcJoin.room.id);
                    this.startRoomSyncPolling(rpcJoin.room.id);
                    AtestSound.playJoinSuccess();

                    if (AtestState.activeRoom.status === "IN_PROGRESS" || AtestState.activeRoom.status === "PAUSED") {
                        this.enterMultiplayerGameScreen();
                    } else {
                        this.openMultiplayerLobbyView();
                    }

                    this.showToast(
                        rpcJoin.is_host
                            ? "Siz ushbu xonaning tashkilotchisisiz!"
                            : (rpcJoin.already_joined
                                ? "Mavjud ishtirokchi sessiyangiz tiklandi!"
                                : "Online test xonasiga muvaffaqiyatli qo'shildingiz!"),
                        "success"
                    );
                    return;
                } else if (rpcErr) {
                    console.warn("[ATest Join Room] join_room_by_pin xatosi:", rpcErr.message);
                    if (!AtestState.activeRoom || AtestState.activeRoom.pin_code !== pinInput) {
                        throw new Error(rpcErr.message || "Xonaga ulanishda xatolik!");
                    }
                }
            }

            // Lokal (bir xil brauzer ichidagi) xona zaxirasi
            const room = AtestState.activeRoom;
            if (!room || room.pin_code !== pinInput) {
                throw new Error(`Bunday 6 xonali kodga (${pinInput}) ega faol online test xonasi topilmadi!`);
            }

            if (room.status === "FINISHED") {
                throw new Error("Ushbu online test allaqachon yakunlangan!");
            }

            if (room.status === "EXPIRED" || (room.pin_expires_at && Date.now() > room.pin_expires_at)) {
                room.status = "EXPIRED";
                AtestState.broadcastRoom(room);
                throw new Error("Ushbu 6 xonali kodning amal qilish muddati tugagan!");
            }

            const user = AtestState.currentUser;
            if (room.host_id === user.id) {
                this.multiRole = "ADMIN";
                this.openMultiplayerLobbyView();
                this.showToast("Siz ushbu xonaning tashkilotchisisiz", "info");
                return;
            }

            const existingParticipant = room.participants.find(p => p.user_id === user.id);

            if (room.status !== "LOBBY" && !existingParticipant) {
                throw new Error("Ushbu xonada test allaqachon boshlangan!");
            }

            const dispNick = AtestState.getUserDisplayName(user) || "Ishtirokchi";
            const fullFirst = AtestState.getUserFullName(user) || dispNick;

            if (!existingParticipant) {
                if (room.participants.length >= ATEST_CONFIG.MAX_ROOM_PARTICIPANTS) {
                    throw new Error("Xona to'lgan (Maksimal 20 nafar ishtirokchi)!");
                }

                room.participants.push({
                    user_id: user.id,
                    nickname: dispNick,
                    first_name: fullFirst,
                    avatar_url: user.avatar_url || null,
                    role: user.role || "user",
                    special_frame: user.special_frame || "none",
                    avatar: dispNick.slice(0, 2).toUpperCase(),
                    score: 0,
                    correct_count: 0,
                    wrong_count: 0,
                    unanswered_count: 0,
                    total_time_sec: 0,
                    answered_q_index: -1,
                    answers_log: []
                });

                user.participated_tests_count = (user.participated_tests_count || 0) + 1;
                AtestState.saveUser();
            } else {
                existingParticipant.nickname = dispNick;
                existingParticipant.first_name = fullFirst;
                existingParticipant.avatar_url = user.avatar_url || existingParticipant.avatar_url || null;
            }

            this.multiRole = "PARTICIPANT";
            this.multiMyAnswersLog = [];
            AtestState.broadcastRoom(room);
            AtestSound.playJoinSuccess();
            this.openMultiplayerLobbyView();
            this.showToast(
                existingParticipant
                    ? "Mavjud ishtirokchi sessiyangiz tiklandi!"
                    : "Online test xonasiga muvaffaqiyatli qo'shildingiz!",
                "success"
            );
        } catch (err) {
            console.error("[ATest Join Room] Xato:", err);
            AtestSound.playWrongAnswer();
            this.showToast(err.message, "error");
        } finally {
            this.isJoiningRoom = false;
            joinBtn.disabled = false;
            joinBtn.innerHTML = `${AtestIcons.svg("play", 18)} <span>Xonaga Qo'shilish</span>`;
        }
    },

    async refreshRoomStateFromSupabase(roomId, triggerLifecycle = true) {
        if (!AtestState.supabaseClient || !roomId || String(roomId).startsWith("room_")) return;
        if (this._isRefreshingRoomState) {
            this._pendingRoomRefreshId = roomId;
            return;
        }
        this._isRefreshingRoomState = true;
        try {
            const existingRoom = AtestState.activeRoom || {};
            const prevStatus = existingRoom.status;
            const prevQIndex = typeof existingRoom.current_question_index === "number" ? existingRoom.current_question_index : 0;
            const curUid = AtestState.currentUser ? AtestState.currentUser.id : null;

            let rData = null;
            let pData = null;
            let qSafe = null;
            let quizMeta = null;
            let computedRemSec = null;
            let computedRemMs = null;

            // 1-usul: Yagona get_room_state_rpc orqali to'liq xona holatini olish
            const { data: rpcState, error: rpcErr } = await AtestState.supabaseClient.rpc("get_room_state_rpc", {
                p_room_id: roomId,
                p_user_id: curUid
            });

            let allParticipantsAnswered = false;
            let questionRevealedByServer = false;
            if (!rpcErr && rpcState && rpcState.room) {
                rData = rpcState.room;
                quizMeta = rpcState.quiz || null;
                pData = Array.isArray(rpcState.participants) ? rpcState.participants : [];
                qSafe = Array.isArray(rpcState.questions) ? rpcState.questions : [];
                if (typeof rpcState.computed_remaining_seconds === "number") {
                    computedRemSec = rpcState.computed_remaining_seconds;
                }
                if (typeof rpcState.computed_remaining_ms === "number") {
                    computedRemMs = rpcState.computed_remaining_ms;
                }
                if (rpcState.server_now) {
                    AtestState.updateServerTimeOffset(rpcState.server_now);
                }
                allParticipantsAnswered = Boolean(rpcState.all_participants_answered);
                questionRevealedByServer = Boolean(rpcState.question_revealed);
            } else {
                // 2-usul: Zaxira sifatida jadvallardan o'qish
                const { data: roomRow } = await AtestState.supabaseClient
                    .from("rooms")
                    .select("id, pin_code, quiz_id, host_id, status, current_question_index, current_question_started_at, paused_remaining_seconds, pin_display_until, pin_expires_at, unique_combination, questions_per_participant, custom_time_per_question")
                    .eq("id", roomId)
                    .maybeSingle();
                if (!roomRow) return;
                rData = roomRow;

                const { data: partRows } = await AtestState.supabaseClient
                    .from("room_participants")
                    .select("user_id, nickname_at_runtime, first_name_at_runtime, avatar_url_at_runtime, role_at_runtime, special_frame_at_runtime, total_score, correct_count, wrong_count, unanswered_count, total_time_ms, correct_time_ms, answered_question_index, answers_log, assigned_question_ids")
                    .eq("room_id", roomId);
                pData = partRows || [];

                const { data: qRows } = await AtestState.supabaseClient.rpc("get_room_questions_safe", {
                    p_room_id: roomId,
                    p_user_id: curUid
                });
                qSafe = qRows || [];
            }

            if (!rData) return;

            const localQuiz = AtestState.quizzes.find(q => q.id === rData.quiz_id);
            const timePerQ = rData.custom_time_per_question || (quizMeta && quizMeta.time_per_question) || (localQuiz && localQuiz.time_per_question) || existingRoom.time_per_question || 20;

            const newQIndex = rData.current_question_index || 0;
            if (newQIndex !== prevQIndex || (prevStatus === "LOBBY" && rData.status === "IN_PROGRESS")) {
                this.multiSelectedIds = [];
                this.multiAnsweredCurrent = false;
                this.multiQuestionStartMs = Date.now();
                this._revealedSoundPlayedForQIndex = -1;
            }

            let nextRemSec = existingRoom.remaining_seconds !== undefined ? existingRoom.remaining_seconds : timePerQ;
            if (typeof computedRemSec === "number") {
                nextRemSec = computedRemSec;
            } else if (newQIndex !== prevQIndex || (prevStatus === "LOBBY" && rData.status === "IN_PROGRESS")) {
                nextRemSec = timePerQ;
                computedRemMs = timePerQ * 1000;
            }

            const mappedParticipants = (pData || []).map(p => {
                const logs = Array.isArray(p.answers_log) ? p.answers_log : [];
                const curLog = logs.find(l => l && l.question_index === newQIndex);
                const qAnsAt = p.current_q_answered_at || (curLog && curLog.first_answered_at) || null;
                const qTimeMs = typeof p.current_q_time_ms === "number"
                    ? p.current_q_time_ms
                    : (curLog && typeof curLog.time_spent_ms === "number" ? curLog.time_spent_ms : null);
                return {
                    user_id: p.user_id,
                    nickname: p.nickname_at_runtime,
                    first_name: p.first_name_at_runtime || p.nickname_at_runtime,
                    avatar_url: p.avatar_url_at_runtime || null,
                    role: p.role_at_runtime || "user",
                    special_frame: p.special_frame_at_runtime || "none",
                    avatar: (p.nickname_at_runtime || "U").slice(0, 2).toUpperCase(),
                    score: p.total_score || 0,
                    correct_count: p.correct_count || 0,
                    wrong_count: p.wrong_count || 0,
                    unanswered_count: p.unanswered_count || 0,
                    total_time_sec: Math.round((p.total_time_ms || 0) / 1000),
                    correct_time_ms: typeof p.correct_time_ms === "number" ? p.correct_time_ms : 0,
                    correct_time_sec: typeof p.correct_time_sec === "number" ? Number(p.correct_time_sec) : Number(((p.correct_time_ms || 0) / 1000).toFixed(1)),
                    answered_q_index: p.answered_question_index,
                    current_q_answered_at: qAnsAt,
                    current_q_time_ms: qTimeMs,
                    current_q_time_sec: qTimeMs !== null ? Number((qTimeMs / 1000).toFixed(2)) : null,
                    current_q_speed_rank: typeof p.current_q_speed_rank === "number" ? p.current_q_speed_rank : null,
                    current_q_animation_tier: p.current_q_animation_tier || null,
                    participant_status: p.participant_status || "active",
                    last_active_at: p.last_active_at || null,
                    left_at: p.left_at || null,
                    participant_slot_index: typeof p.participant_slot_index === "number" ? p.participant_slot_index : null,
                    option_shuffle_seed: p.option_shuffle_seed || null,
                    assigned_question_ids: Array.isArray(p.assigned_question_ids) ? p.assigned_question_ids : null,
                    answers_log: logs
                };
            });

            // Agar joriy ishtirokchi ushbu savolga allaqachon javob bergan bo'lsa, tanlagan variantlarini tiklaymiz
            if (curUid && this.multiRole === "PARTICIPANT") {
                const meInRoom = mappedParticipants.find(p => p.user_id === curUid);
                if (meInRoom && meInRoom.answered_q_index === newQIndex) {
                    this.multiAnsweredCurrent = true;
                    if ((!this.multiSelectedIds || this.multiSelectedIds.length === 0) && Array.isArray(meInRoom.answers_log)) {
                        const myLogEntry = meInRoom.answers_log.find(l => l.question_index === newQIndex);
                        if (myLogEntry && Array.isArray(myLogEntry.selected_ids)) {
                            this.multiSelectedIds = [...myLogEntry.selected_ids];
                        }
                    }
                }
            }

            const totalPartsCnt = mappedParticipants.length;
            const answeredPartsCnt = mappedParticipants.filter(p => p.answered_q_index === newQIndex).length;
            const computedAllAnswered = allParticipantsAnswered || (totalPartsCnt > 0 && answeredPartsCnt >= totalPartsCnt);
            if (computedAllAnswered) {
                nextRemSec = 0;
                computedRemMs = 0;
            }

            const isUniqueCombo = Boolean(rData.unique_combination !== undefined ? rData.unique_combination : existingRoom.unique_combination);
            let rawResolvedQuestions = Array.isArray(qSafe) && qSafe.length > 0 ? qSafe : (existingRoom.questions || []);
            let resolvedQuestions = rData.status === "FINISHED"
                ? AtestState.restoreOnlineQuestionsCorrectFlags(rawResolvedQuestions, rData.quiz_id)
                : AtestState.maskOnlineQuestionsCorrectFlags(rawResolvedQuestions, rData.status);

            const updatedRoom = {
                ...existingRoom,
                id: rData.id,
                pin_code: rData.pin_code,
                qr_token: rData.qr_token || existingRoom.qr_token,
                quiz_id: rData.quiz_id,
                quiz_title: (quizMeta && quizMeta.title) || (localQuiz && localQuiz.title) || existingRoom.quiz_title || "Online Test",
                author_nickname: (quizMeta && quizMeta.author_nickname) || (localQuiz && localQuiz.author_nickname) || existingRoom.author_nickname || "Tashkilotchi",
                host_id: rData.host_id,
                time_per_question: timePerQ,
                unique_combination: isUniqueCombo,
                questions_per_participant: rData.questions_per_participant || existingRoom.questions_per_participant || resolvedQuestions.length,
                status: rData.status,
                current_question_index: newQIndex,
                question_started_at: rData.current_question_started_at || (rpcState && rpcState.question_started_at) || existingRoom.question_started_at,
                remaining_seconds: nextRemSec,
                computed_remaining_ms: computedRemMs !== null ? computedRemMs : (nextRemSec * 1000),
                all_participants_answered: computedAllAnswered,
                question_revealed: questionRevealedByServer || computedAllAnswered || nextRemSec <= 0,
                pin_display_until: new Date(rData.pin_display_until).getTime(),
                pin_expires_at: new Date(rData.pin_expires_at).getTime(),
                questions: resolvedQuestions,
                participants: mappedParticipants
            };

            // Agar Takrorlanmas kombinatsiya yoqilgan bo'lsa va ishtirokchi bo'lsa: kombinatsiyani kafolatlaymiz va test davomida o'zgarmas qilib qulflaymiz!
            if (isUniqueCombo && curUid && String(rData.host_id) !== String(curUid)) {
                const mePart = mappedParticipants.find(p => String(p.user_id) === String(curUid));
                const serverAlreadyAssigned = mePart && Array.isArray(mePart.assigned_question_ids) && mePart.assigned_question_ids.length > 0;
                if (serverAlreadyAssigned) {
                    updatedRoom._orderedForUser = String(curUid);
                    updatedRoom._cachedOrderedQuestions = resolvedQuestions;
                } else {
                    const orderedQs = AtestState.getOrderedQuestionsForParticipant(updatedRoom, curUid);
                    updatedRoom.questions = orderedQs;
                    updatedRoom._orderedForUser = String(curUid);
                    updatedRoom._cachedOrderedQuestions = orderedQs;
                }
            }

            this.syncMultiplayerQuestionDeadline(updatedRoom, updatedRoom.computed_remaining_ms);
            AtestState.activeRoom = updatedRoom;
            if (triggerLifecycle) {
                this.onRealtimeRoomUpdate(updatedRoom);
            }
        } catch (e) {
            console.warn("[ATest Room Sync] refreshRoomStateFromSupabase xatosi:", e);
        } finally {
            this._isRefreshingRoomState = false;
        }
    },

    renderParticipantAvatarHtml(p, sizePx = 32) {
        const initials = (p && p.nickname ? p.nickname.slice(0, 2) : "U").toUpperCase();
        const url = p && (p.avatar_url || p.avatar_url_at_runtime || p.sender_avatar_url);
        const frameClass = this.getAvatarFrameClass(p);
        if (url && (String(url).startsWith("http") || String(url).startsWith("data:image/"))) {
            return `<span class="user-avatar-sm ${frameClass}" style="width:${sizePx}px; height:${sizePx}px;"><img src="${this.escapeHtml(url)}" alt="${this.escapeHtml(p.nickname || "Avatar")}" class="profile-avatar-img"></span>`;
        }
        return `<span class="user-avatar-sm ${frameClass}" style="width:${sizePx}px; height:${sizePx}px;">${this.escapeHtml(initials)}</span>`;
    },

    openMultiplayerLobbyView() {
        const views = [
            "view-home", "view-join", "view-creator", "view-stats",
            "view-profile", "view-users", "view-ads-create", "view-ads-history",
            "view-developer", "view-solo-play", "view-solo-result",
            "view-multi-play", "view-multi-podium"
        ];
        views.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add("hidden");
        });
        this.currentTab = "multi-lobby";
        this.updateHeaderFocusMode("multi-lobby");
        document.getElementById("view-multi-lobby").classList.remove("hidden");
        this.renderMultiplayerLobby();
    },

    renderMultiplayerLobby() {
        const room = AtestState.activeRoom;
        if (!room) return;

        this.updateLobbyPinDisplayUI();
        document.getElementById("lobby-quiz-title").textContent = room.quiz_title;
        document.getElementById("lobby-quiz-meta").textContent =
            `Tashkilotchi: ${room.author_nickname} • ${(room.questions || []).length} ta savol • Har biriga ${room.time_per_question}s`;
        document.getElementById("lobby-participants-count").innerHTML =
            `${AtestIcons.svg("users-round", 16)} <span>Haqiqiy ishtirokchilar: ${(room.participants || []).length} / ${ATEST_CONFIG.MAX_ROOM_PARTICIPANTS}</span>`;

        const grid = document.getElementById("lobby-participants-grid");
        if (!room.participants || room.participants.length === 0) {
            grid.innerHTML = `
                <div style="grid-column:1/-1; color:var(--text-secondary); text-align:center; padding:18px; background:var(--bg-secondary); border-radius:12px; border:1px dashed var(--border-strong);">
                    Hozircha hech kim qo'shilmadi. Ishtirokchilar <strong>Testga qo‘shilish</strong> bo'limiga kirib <strong>${room.pin_code}</strong> kodini kiritishlari yoki <strong>Do‘stlarni taklif qilish</strong> orqali qo‘shilishlari mumkin.
                </div>
            `;
        } else {
            grid.innerHTML = room.participants.map(p => `
                <div class="participant-pill clickable-participant" data-view-user-id="${this.escapeHtml(p.user_id || "")}" title="Profilni ko'rish va do'st qo'shish">
                    ${this.renderParticipantAvatarHtml(p, 34)}
                    <div style="min-width:0; flex:1;">
                        <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                            <span style="overflow:hidden; text-overflow:ellipsis;">${this.escapeHtml(p.nickname)}</span>
                            ${this.renderCreatorOrFrameBadgeHtml(p)}
                        </div>
                    </div>
                </div>
            `).join("");
            this.bindClickableParticipantElements(grid);
        }

        const adminActions = document.getElementById("lobby-admin-actions");
        const participantWaitMsg = document.getElementById("lobby-participant-wait");
        if (this.multiRole === "ADMIN") {
            adminActions.classList.remove("hidden");
            participantWaitMsg.classList.add("hidden");
        } else {
            adminActions.classList.add("hidden");
            participantWaitMsg.classList.remove("hidden");
        }
    },

    async leaveMultiplayerRoom() {
        const r = AtestState.activeRoom;
        this.stopMultiplayerIntervals();
        AtestState.unsubscribeRoomRealtime();
        this.closeFullAdminMonitorModal();

        if (this.isCurrentUserRoomAdmin(r) && r) {
            r.status = "EXPIRED";
            if (AtestState.supabaseClient && !String(r.id).startsWith("room_")) {
                try {
                    await AtestState.supabaseClient.rpc("update_room_state_rpc", {
                        p_room_id: r.id,
                        p_host_id: AtestState.currentUser ? AtestState.currentUser.id : null,
                        p_status: "EXPIRED",
                        p_question_index: r.current_question_index || 0,
                        p_paused_remaining: null
                    });
                } catch (e) {}
            }
            AtestState.broadcastRoom(null);
        } else if (r) {
            // 6.4-BO'LIM TALABI: Ishtirokchi testdan chiqib ketganda uning holatini 'left' deb belgilash
            const uid = AtestState.currentUser ? AtestState.currentUser.id : null;
            if (uid && Array.isArray(r.participants)) {
                const meP = r.participants.find(p => String(p.user_id) === String(uid));
                if (meP) {
                    meP.participant_status = "left";
                    meP.left_at = new Date().toISOString();
                }
            }
            if (AtestState.supabaseClient && !String(r.id).startsWith("room_") && uid) {
                try {
                    await AtestState.supabaseClient.rpc("update_participant_room_status_rpc", {
                        p_room_id: r.id,
                        p_user_id: uid,
                        p_status: "left"
                    });
                } catch (e) {}
            }
            AtestState.broadcastRoom(r);
            AtestState.activeRoom = null;
        }
        this.switchTab("home");
    },

    async adminStartMultiplayerQuiz() {
        const room = AtestState.activeRoom;
        if (!room) return;
        if (!this.isCurrentUserRoomAdmin(room)) {
            AtestSound.playWrongAnswer();
            this.showToast("Ruxsat rad etildi: Faqat test xonasi administratori testni boshlay oladi!", "warning");
            return;
        }

        // Boshlashdan oldin ishtirokchilar ro'yxatini serverdan yana bir marta yangilab olamiz
        if (AtestState.supabaseClient && !String(room.id).startsWith("room_")) {
            await this.refreshRoomStateFromSupabase(room.id);
        }

        if (!AtestState.activeRoom.participants || AtestState.activeRoom.participants.length === 0) {
            AtestSound.playWrongAnswer();
            this.showToast("Testni boshlash uchun xonaga kamida 1 nafar haqiqiy ishtirokchi qo'shilishi kerak!", "warning");
            return;
        }

        if (this.pinDisplayInterval) clearInterval(this.pinDisplayInterval);
        room.status = "IN_PROGRESS";
        room.current_question_index = 0;
        room.remaining_seconds = room.time_per_question;
        this._playedQuestionAnimKeys = new Set();

        if (AtestState.supabaseClient && !String(room.id).startsWith("room_")) {
            try {
                const { error } = await AtestState.supabaseClient.rpc("update_room_state_rpc", {
                    p_room_id: room.id,
                    p_host_id: AtestState.currentUser ? AtestState.currentUser.id : null,
                    p_status: "IN_PROGRESS",
                    p_question_index: 0,
                    p_paused_remaining: null
                });
                if (error && !String(error.message || "").includes("Ruxsat rad etildi")) {
                    await AtestState.supabaseClient
                        .from("rooms")
                        .update({
                            status: "IN_PROGRESS",
                            current_question_index: 0,
                            current_question_started_at: new Date().toISOString()
                        })
                        .eq("id", room.id);
                }
            } catch (e) {
                console.error("[ATest Room Start] update_room_state_rpc xatosi:", e);
            }
        }

        const origQuiz = AtestState.quizzes.find(q => q.id === room.quiz_id);
        if (origQuiz) {
            origQuiz.multiplayer_plays_count = (origQuiz.multiplayer_plays_count || 0) + 1;
            AtestState.saveQuizzes();
        }

        AtestSound.playOnlineStart();
        AtestState.broadcastRoom(room);
        this.enterMultiplayerGameScreen();
        this.startAdminRoomHeartbeat();
    },

    startAdminRoomHeartbeat() {
        if (this.multiTimerInterval) clearInterval(this.multiTimerInterval);
        const roomInit = AtestState.activeRoom;
        if (!this.isCurrentUserRoomAdmin(roomInit)) return;
        if (roomInit) {
            this._multiQuestionDeadlinePerfMs = performance.now() + ((roomInit.remaining_seconds || roomInit.time_per_question || 20) * 1000);
            this._multiDeadlineForQIndex = roomInit.current_question_index || 0;
        }
        this.startMultiplayerSmoothTimerLoop();

        this.multiTimerInterval = setInterval(() => {
            const room = AtestState.activeRoom;
            if (!room || !this.isCurrentUserRoomAdmin(room) || room.status === "FINISHED" || room.status === "EXPIRED") {
                clearInterval(this.multiTimerInterval);
                return;
            }
            if (room.status === "PAUSED") {
                return;
            }

            const activeParts = (room.participants || []).filter(p => (p.participant_status || "active") !== "left");
            const totalParts = activeParts.length;
            const answeredParts = activeParts.filter(p => p.answered_q_index === room.current_question_index).length;
            const allAnswered = totalParts > 0 && answeredParts >= totalParts;

            const remMs = Math.max(0, (this._multiQuestionDeadlinePerfMs || performance.now()) - performance.now());
            room.remaining_seconds = allAnswered ? 0 : Math.ceil(remMs / 1000);

            if (allAnswered || room.remaining_seconds <= 0) {
                room.remaining_seconds = 0;
                room.question_revealed = true;
                this._multiQuestionDeadlinePerfMs = performance.now();
                if (!this._adminRevealAdvanceLock) {
                    this._adminRevealAdvanceLock = true;
                    AtestState.broadcastRoom(room);
                    this.renderMultiplayerGameUI();
                    setTimeout(() => {
                        this._adminRevealAdvanceLock = false;
                        this.adminAdvanceNextQuestion();
                    }, 1800);
                }
                return;
            }
        }, 250);
    },

    async adminTogglePause() {
        const room = AtestState.activeRoom;
        if (!room) return;
        if (!this.isCurrentUserRoomAdmin(room)) {
            AtestSound.playWrongAnswer();
            this.showToast("Ruxsat rad etildi: Faqat test xonasi administratori testni pauzaga qo'ya oladi!", "warning");
            return;
        }
        AtestSound.playClick();
        if (room.status === "IN_PROGRESS") {
            room.status = "PAUSED";
            this.showToast("Test vaqtinchalik to'xtatildi (PAUSE)", "warning");
        } else if (room.status === "PAUSED") {
            room.status = "IN_PROGRESS";
            this._multiQuestionDeadlinePerfMs = performance.now() + ((room.remaining_seconds || 1) * 1000);
            this.showToast("Test davom ettirildi (RESUME)", "info");
        }
        if (AtestState.supabaseClient && !String(room.id).startsWith("room_")) {
            try {
                await AtestState.supabaseClient.rpc("update_room_state_rpc", {
                    p_room_id: room.id,
                    p_host_id: AtestState.currentUser ? AtestState.currentUser.id : null,
                    p_status: room.status,
                    p_question_index: room.current_question_index,
                    p_paused_remaining: room.remaining_seconds
                });
            } catch (e) {}
        }
        AtestState.broadcastRoom(room);
        this.renderMultiplayerGameUI();
    },

    async adminAdvanceNextQuestion() {
        const room = AtestState.activeRoom;
        if (!room) return;
        if (!this.isCurrentUserRoomAdmin(room)) {
            AtestSound.playWrongAnswer();
            this.showToast("Ruxsat rad etildi: Faqat test xonasi administratori keyingi savolga o'tkaza oladi!", "warning");
            return;
        }
        if (room.current_question_index + 1 < room.questions.length) {
            room.current_question_index++;
            room.remaining_seconds = room.time_per_question;
            room.computed_remaining_ms = room.time_per_question * 1000;
            room.question_revealed = false;
            room.all_participants_answered = false;
            this._multiQuestionDeadlinePerfMs = performance.now() + (room.time_per_question * 1000);
            this._multiDeadlineForQIndex = room.current_question_index;
            this.multiSelectedIds = [];
            this.multiAnsweredCurrent = false;
            this.multiQuestionStartMs = Date.now();
            this.hideMultiAnswerCountWarning();

            // 6.5-BO'LIM: Keyingi savolga o'tilganda joriy savol reyting vaqtlarini yangi savol uchun tozalash
            (room.participants || []).forEach(p => {
                p.current_q_answered_at = null;
                p.current_q_time_ms = null;
                p.current_q_time_sec = null;
                p.current_q_speed_rank = null;
                p.current_q_animation_tier = (p.participant_status === "left") ? "left" : "baby";
            });

            if (AtestState.supabaseClient && !String(room.id).startsWith("room_")) {
                try {
                    await AtestState.supabaseClient.rpc("update_room_state_rpc", {
                        p_room_id: room.id,
                        p_host_id: AtestState.currentUser ? AtestState.currentUser.id : null,
                        p_status: "IN_PROGRESS",
                        p_question_index: room.current_question_index,
                        p_paused_remaining: null
                    });
                } catch (e) {}
            }

            AtestState.broadcastRoom(room);
            this.renderMultiplayerGameUI();
        } else {
            this.adminFinishQuiz();
        }
    },

    adminStopQuizEarly() {
        const room = AtestState.activeRoom;
        if (!this.isCurrentUserRoomAdmin(room)) {
            AtestSound.playWrongAnswer();
            this.showToast("Ruxsat rad etildi: Faqat test xonasi administratori testni yakunlay oladi!", "warning");
            return;
        }
        AtestSound.playClick();
        this.showToast("Test tashkilotchi tomonidan yakunlandi!", "info");
        this.adminFinishQuiz();
    },

    async adminFinishQuiz() {
        const room = AtestState.activeRoom;
        if (!room) return;
        if (!this.isCurrentUserRoomAdmin(room)) {
            AtestSound.playWrongAnswer();
            this.showToast("Ruxsat rad etildi: Faqat test xonasi administratori testni yakunlay oladi!", "warning");
            return;
        }
        if (this.multiTimerInterval) clearInterval(this.multiTimerInterval);
        room.status = "FINISHED";
        room.questions = AtestState.restoreOnlineQuestionsCorrectFlags(room.questions || [], room.quiz_id);
        this.closeFullAdminMonitorModal();

        if (AtestState.supabaseClient && !String(room.id).startsWith("room_")) {
            try {
                await AtestState.supabaseClient.rpc("update_room_state_rpc", {
                    p_room_id: room.id,
                    p_host_id: AtestState.currentUser ? AtestState.currentUser.id : null,
                    p_status: "FINISHED",
                    p_question_index: room.current_question_index,
                    p_paused_remaining: null
                });
                await this.refreshRoomStateFromSupabase(room.id, false);
            } catch (e) {}
        }

        AtestState.broadcastRoom(room);
        await this.showMultiplayerPodium();
    },

    onRealtimeRoomUpdate(room) {
        if (!room) return;
        const lobbyVisible = !document.getElementById("view-multi-lobby").classList.contains("hidden");
        const playVisible = !document.getElementById("view-multi-play").classList.contains("hidden");
        const inMultiplayerContext = lobbyVisible || playVisible || ["multi-lobby", "multi-play"].includes(this.currentTab);

        if (room.status === "LOBBY" && lobbyVisible) {
            this.renderMultiplayerLobby();
        } else if ((room.status === "IN_PROGRESS" || room.status === "PAUSED") && inMultiplayerContext) {
            if (!playVisible) {
                this.enterMultiplayerGameScreen();
            } else {
                this.renderMultiplayerGameUI();
            }
        } else if (room.status === "FINISHED") {
            this.stopMultiplayerIntervals();
            AtestState.unsubscribeRoomRealtime();
            if (inMultiplayerContext && !this.completedRoomPodiumIds.has(room.id)) {
                this.showMultiplayerPodium();
            }
        }
    },

    enterMultiplayerGameScreen() {
        this.currentTab = "multi-play";
        this.updateHeaderFocusMode("multi-play");
        document.getElementById("view-multi-lobby").classList.add("hidden");
        document.getElementById("view-multi-play").classList.remove("hidden");
        this.multiSelectedIds = [];
        this.multiAnsweredCurrent = false;
        this.multiQuestionStartMs = Date.now();
        this.startParticipantLocalTimerTick();
        this.renderMultiplayerGameUI();
    },

    _playedQuestionAnimKeys: new Set(),
    _activeQuestionAnimTimers: new Map(),
    _adminMonitorActiveTab: "ranking",
    _multiWarnTimer: null,

    showMultiAnswerCountWarning(requiredCount, selectedCount) {
        const box = document.getElementById("multi-count-warning-box");
        const titleEl = document.getElementById("multi-count-warning-title");
        const descEl = document.getElementById("multi-count-warning-desc");
        if (!box || !descEl) return;

        const diffText = selectedCount > requiredCount
            ? `belgilangan me'yordan ortiq (${selectedCount - requiredCount} ta ko‘p) variant tanladingiz`
            : `belgilangan me'yordan kam (${requiredCount - selectedCount} ta kam) variant tanladingiz`;

        if (titleEl) {
            titleEl.textContent = `Diqqat: Savolda ${requiredCount} ta javob belgilanishi kerak!`;
        }
        descEl.innerHTML = `To‘g‘ri javoblar soni: <strong>${requiredCount} ta</strong> &bull; Siz belgiladingiz: <strong>${selectedCount} ta</strong> (${diffText}).`;

        box.classList.remove("hidden");
        box.classList.remove("warn-pop-anim");
        void box.offsetWidth;
        box.classList.add("warn-pop-anim");

        if (typeof AtestSound !== "undefined" && typeof AtestSound.playMultiCountWarning === "function") {
            AtestSound.playMultiCountWarning();
        }

        clearTimeout(this._multiWarnTimer);
        this._multiWarnTimer = setTimeout(() => {
            this.hideMultiAnswerCountWarning();
        }, 4200);
    },

    hideMultiAnswerCountWarning() {
        const box = document.getElementById("multi-count-warning-box");
        if (box) box.classList.add("hidden");
        clearTimeout(this._multiWarnTimer);
    },

    triggerParticipantOwnLightningEffect(rankNum) {
        if (this.multiRole === "ADMIN" || rankNum < 1 || rankNum > 4) return;
        const fx = document.getElementById("participant-top4-lightning-fx");
        if (!fx) return;
        const room = AtestState.activeRoom;
        const qIdx = room ? (room.current_question_index || 0) : 0;
        const key = `own_spark_${room ? room.id : "r"}_q${qIdx}`;
        if (this._playedQuestionAnimKeys && this._playedQuestionAnimKeys.has(key)) return;
        if (!this._playedQuestionAnimKeys) this._playedQuestionAnimKeys = new Set();
        this._playedQuestionAnimKeys.add(key);

        fx.innerHTML = `
            <div class="own-lightning-card">
                <div class="anim-2d-stage stage-lightning">
                    <svg class="svg-2d-lightning" viewBox="0 0 64 64" width="34" height="34" aria-hidden="true">
                        <polygon class="bolt-core" points="36,4 14,34 30,34 24,60 50,26 33,26" />
                        <circle class="spark-dot s1" cx="12" cy="18" r="2.5" />
                        <circle class="spark-dot s2" cx="52" cy="14" r="2" />
                        <circle class="spark-dot s3" cx="48" cy="48" r="2.5" />
                        <circle class="spark-dot s4" cx="16" cy="50" r="2" />
                    </svg>
                </div>
                <div>
                    <div class="own-lightning-title">⚡ Chaqmoq tezligi! (${rankNum}-bo‘lib javob berdingiz)</div>
                    <div class="own-lightning-sub">Top 1–4 tezkor ishtirokchilar qatoridasiz!</div>
                </div>
            </div>
        `;
        fx.classList.remove("hidden");
        if (typeof AtestSound !== "undefined" && typeof AtestSound.playLightningSpark === "function") {
            AtestSound.playLightningSpark();
        }
        clearTimeout(this._ownLightningTimer);
        this._ownLightningTimer = setTimeout(() => {
            fx.classList.add("hidden");
        }, 2400);
    },

    getQuestionSpeedRankedParticipants(room) {
        if (!room || !Array.isArray(room.participants)) {
            return { answeredList: [], unansweredList: [], leftList: [], allOrdered: [] };
        }
        const curQIdx = room.current_question_index || 0;
        const answeredList = [];
        const unansweredList = [];
        const leftList = [];

        room.participants.forEach((p, idx) => {
            const st = String(p.participant_status || "active").toLowerCase();
            if (st === "left" || st === "disconnected") {
                leftList.push({ ...p, _origIdx: idx });
            } else if (p.answered_q_index === curQIdx) {
                answeredList.push({ ...p, _origIdx: idx });
            } else {
                unansweredList.push({ ...p, _origIdx: idx });
            }
        });

        // 6.2 & 6.6-BO'LIMLAR: Javobning server tomonidan qabul qilingan haqiqiy vaqtiga asoslangan barqaror tartiblash
        answeredList.sort((a, b) => {
            if (typeof a.current_q_speed_rank === "number" && typeof b.current_q_speed_rank === "number" && a.current_q_speed_rank !== b.current_q_speed_rank) {
                return a.current_q_speed_rank - b.current_q_speed_rank;
            }
            const tA = a.current_q_answered_at ? new Date(a.current_q_answered_at).getTime() : Number.MAX_SAFE_INTEGER;
            const tB = b.current_q_answered_at ? new Date(b.current_q_answered_at).getTime() : Number.MAX_SAFE_INTEGER;
            if (tA !== tB) return tA - tB;
            const msA = typeof a.current_q_time_ms === "number" ? a.current_q_time_ms : Number.MAX_SAFE_INTEGER;
            const msB = typeof b.current_q_time_ms === "number" ? b.current_q_time_ms : Number.MAX_SAFE_INTEGER;
            if (msA !== msB) return msA - msB;
            const slotA = typeof a.participant_slot_index === "number" ? a.participant_slot_index : a._origIdx;
            const slotB = typeof b.participant_slot_index === "number" ? b.participant_slot_index : b._origIdx;
            return slotA - slotB;
        });

        answeredList.forEach((p, i) => {
            const rank = i + 1;
            p.computed_q_speed_rank = rank;
            if (rank <= 4) p.computed_anim_tier = "lightning";
            else if (rank <= 6) p.computed_anim_tier = "rocket";
            else p.computed_anim_tier = "turtle";
        });

        unansweredList.forEach(p => {
            p.computed_q_speed_rank = null;
            p.computed_anim_tier = "baby";
        });

        leftList.forEach(p => {
            p.computed_q_speed_rank = null;
            p.computed_anim_tier = "left";
        });

        return {
            answeredList,
            unansweredList,
            leftList,
            allOrdered: [...answeredList, ...unansweredList, ...leftList]
        };
    },

    render2DMonitorAnimationBadgeHtml(tier, isAnimatingNow = true, speedRank = null) {
        const animStateClass = isAnimatingNow ? "anim-burst-active" : "anim-settled";
        if (tier === "lightning") {
            return `
                <div class="monitor-2d-badge badge-tier-lightning ${animStateClass}" title="1–4-o'rin: Chaqmoq tezligi (#${speedRank})">
                    <div class="anim-2d-stage stage-lightning">
                        <svg class="svg-2d-lightning" viewBox="0 0 64 64" width="32" height="32" aria-hidden="true">
                            <polygon class="bolt-glow" points="36,2 11,35 29,35 22,62 53,25 34,25" />
                            <polygon class="bolt-core" points="36,4 14,34 30,34 24,60 50,26 33,26" />
                            <circle class="spark-dot s1" cx="10" cy="18" r="2.8" />
                            <circle class="spark-dot s2" cx="54" cy="14" r="2.4" />
                            <circle class="spark-dot s3" cx="50" cy="48" r="2.8" />
                            <circle class="spark-dot s4" cx="14" cy="50" r="2.2" />
                        </svg>
                    </div>
                    <span class="tier-label">Chaqmoq #${speedRank}</span>
                </div>
            `;
        }
        if (tier === "rocket") {
            return `
                <div class="monitor-2d-badge badge-tier-rocket ${animStateClass}" title="5–6-o'rin: Raketa tezligi (#${speedRank})">
                    <div class="anim-2d-stage stage-rocket">
                        <svg class="svg-2d-rocket" viewBox="0 0 64 64" width="32" height="32" aria-hidden="true">
                            <path class="rocket-smoke sm1" d="M8 54 C4 54, 4 60, 9 60 C13 60, 14 55, 8 54 Z" />
                            <path class="rocket-smoke sm2" d="M16 49 C12 51, 13 57, 18 56 Z" />
                            <polygon class="rocket-flame" points="22,42 10,54 26,48" />
                            <path class="rocket-body" d="M48 12 C36 14, 26 24, 22 36 L28 42 C40 38, 50 28, 52 16 Z" />
                            <polygon class="rocket-fin" points="22,36 14,38 18,44" />
                            <polygon class="rocket-fin" points="28,42 26,50 20,46" />
                            <circle class="rocket-window" cx="38" cy="26" r="4.5" />
                        </svg>
                    </div>
                    <span class="tier-label">Raketa #${speedRank}</span>
                </div>
            `;
        }
        if (tier === "turtle") {
            return `
                <div class="monitor-2d-badge badge-tier-turtle ${animStateClass}" title="7+ o'rin: Toshbaqa yurishi (#${speedRank})">
                    <div class="anim-2d-stage stage-turtle">
                        <svg class="svg-2d-turtle" viewBox="0 0 64 64" width="32" height="32" aria-hidden="true">
                            <ellipse class="turtle-leg leg-fl" cx="42" cy="46" rx="4" ry="5.5" />
                            <ellipse class="turtle-leg leg-bl" cx="22" cy="46" rx="4" ry="5.5" />
                            <path class="turtle-head" d="M46 34 C54 30, 58 34, 56 39 C54 42, 48 41, 46 38 Z" />
                            <circle class="turtle-eye" cx="53" cy="35" r="1.4" />
                            <path class="turtle-shell" d="M14 38 C14 22, 46 22, 46 38 Z" />
                            <path class="turtle-shell-rim" d="M12 38 L48 38" />
                        </svg>
                    </div>
                    <span class="tier-label">Toshbaqa #${speedRank}</span>
                </div>
            `;
        }
        if (tier === "baby") {
            return `
                <div class="monitor-2d-badge badge-tier-baby anim-burst-active" title="Hali javob bermagan: Emaklayotgan chaqaloq">
                    <div class="anim-2d-stage stage-baby">
                        <svg class="svg-2d-baby" viewBox="0 0 64 64" width="32" height="32" aria-hidden="true">
                            <circle class="baby-head" cx="46" cy="26" r="8" />
                            <path class="baby-curl" d="M46 18 C48 14, 52 15, 50 19" fill="none" stroke-width="2" />
                            <ellipse class="baby-body" cx="31" cy="34" rx="11" ry="7.5" />
                            <path class="baby-arm" d="M38 38 L43 48" stroke-width="4" stroke-linecap="round" />
                            <path class="baby-leg" d="M22 38 L16 47 L23 48" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
                        </svg>
                    </div>
                    <span class="tier-label">Hali javob bermadi</span>
                </div>
            `;
        }
        return `
            <div class="monitor-2d-badge badge-tier-left" title="Testdan chiqib ketgan yoki aloqa uzilgan">
                <span class="tier-label">Chiqib ketgan</span>
            </div>
        `;
    },

    openFullAdminMonitorModal() {
        const room = AtestState.activeRoom;
        if (!room || !this.isCurrentUserRoomAdmin(room)) return;
        const modal = document.getElementById("admin-full-monitor-modal");
        if (!modal) return;
        modal.classList.remove("hidden");
        const q = (room.questions || [])[room.current_question_index];
        this.renderAdminMonitoringUI(room, q);
    },

    closeFullAdminMonitorModal() {
        const modal = document.getElementById("admin-full-monitor-modal");
        if (modal) modal.classList.add("hidden");
    },

    renderAdminMonitoringUI(room, currentQ) {
        const compactPanel = document.getElementById("admin-compact-monitor-panel");
        if (!room || !this.isCurrentUserRoomAdmin(room)) {
            if (compactPanel) compactPanel.classList.add("hidden");
            return;
        }
        if (compactPanel) compactPanel.classList.remove("hidden");

        const { answeredList, unansweredList, leftList, allOrdered } = this.getQuestionSpeedRankedParticipants(room);
        const totalCnt = (room.participants || []).length;
        const answeredCnt = answeredList.length;
        const unansweredCnt = unansweredList.length;
        const leftCnt = leftList.length;
        const isUnique = Boolean(room.unique_combination);

        // 6.1. Kichik monitoring oynasi ko'rsatkichlari
        const setTxt = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = String(val);
        };
        setTxt("mon-compact-total", totalCnt);
        setTxt("mon-compact-answered", answeredCnt);
        setTxt("mon-compact-unanswered", unansweredCnt);
        setTxt("mon-compact-left", leftCnt);

        const compactTitle = document.getElementById("admin-compact-monitor-mode-title");
        const compactBadge = document.getElementById("admin-compact-monitor-mode-badge");
        if (compactTitle) {
            compactTitle.textContent = isUnique
                ? "Real-Time 2D Animatsion Reyting va Monitoring"
                : "Savol Kuzatuvi va Real-Time Monitoring";
        }
        if (compactBadge) {
            compactBadge.textContent = isUnique ? "Individual Kombinatsiya" : "Umumiy Savol Rejimi";
        }

        // 6.2 & 10. Katta monitoring oynasini yangilash
        setTxt("mon-full-total", totalCnt);
        setTxt("mon-full-answered", answeredCnt);
        setTxt("mon-full-unanswered", unansweredCnt);
        setTxt("mon-full-left", leftCnt);

        const qNum = (room.current_question_index || 0) + 1;
        const totQ = (room.questions || []).length || 1;
        setTxt("admin-monitor-q-badge", `${qNum}-savol / ${totQ}`);
        setTxt("admin-monitor-combo-mode-pill", isUnique ? "Takrorlanmas kombinatsiya YOQILGAN" : "Takrorlanmas kombinatsiya O‘CHIRILGAN");

        const modalPauseBtn = document.getElementById("modal-admin-pause-btn");
        if (modalPauseBtn) {
            modalPauseBtn.textContent = room.status === "PAUSED" ? "Davom ettirish (RESUME)" : "To‘xtatib turish (PAUSE)";
        }

        // 10-BO'LIM: Takrorlanmas kombinatsiya yoqilganda eski savol kuzatish mexanizmi o'chiriladi
        const viewSwitcher = document.getElementById("admin-monitor-view-switcher");
        const qObservePanel = document.getElementById("admin-monitor-question-observe-panel");
        const tabRankBtn = document.getElementById("monitor-tab-ranking-btn");
        const tabQBtn = document.getElementById("monitor-tab-question-btn");

        if (isUnique) {
            if (viewSwitcher) viewSwitcher.classList.add("hidden");
            if (qObservePanel) qObservePanel.classList.add("hidden");
        } else {
            if (viewSwitcher) viewSwitcher.classList.remove("hidden");
            if (tabRankBtn) tabRankBtn.classList.toggle("active", this._adminMonitorActiveTab !== "question");
            if (tabQBtn) tabQBtn.classList.toggle("active", this._adminMonitorActiveTab === "question");

            if (qObservePanel) {
                qObservePanel.classList.toggle("hidden", this._adminMonitorActiveTab !== "question");
                const qTextEl = document.getElementById("admin-obs-question-text");
                const qOptsEl = document.getElementById("admin-obs-options-grid");
                if (qTextEl && currentQ) {
                    qTextEl.textContent = `${qNum}. ${currentQ.question_text || ""}`;
                }
                if (qOptsEl && currentQ) {
                    // 5-BO'LIM TALABI: Test tuzuvchiga ham to'g'ri javoblar test yakunlanmaguncha ko'rsatilmaydi!
                    qOptsEl.innerHTML = (currentQ.options || []).map((opt, idx) => `
                        <div class="admin-obs-option-item">
                            <span class="admin-obs-opt-num">${idx + 1}</span>
                            <span class="admin-obs-opt-txt">${this.escapeHtml(opt.text)}</span>
                        </div>
                    `).join("");
                }
            }
        }

        const listContainer = document.getElementById("admin-monitor-participants-container");
        if (!listContainer) return;

        if (allOrdered.length === 0) {
            listContainer.innerHTML = `<div style="padding:28px; text-align:center; color:var(--text-secondary);">Xonada hozircha ishtirokchilar yo‘q.</div>`;
            return;
        }

        if (!this._playedQuestionAnimKeys) this._playedQuestionAnimKeys = new Set();

        listContainer.innerHTML = allOrdered.map(p => {
            const rank = p.computed_q_speed_rank;
            const tier = p.computed_anim_tier || "baby";
            const pStatus = String(p.participant_status || "active").toLowerCase();
            const animKey = `${room.id}_q${room.current_question_index || 0}_u${p.user_id}_${tier}`;

            let shouldAnimateBurst = false;
            if (tier === "baby") {
                shouldAnimateBurst = true;
            } else if (tier !== "left") {
                if (!this._playedQuestionAnimKeys.has(animKey)) {
                    shouldAnimateBurst = true;
                    this._playedQuestionAnimKeys.add(animKey);
                    setTimeout(() => {
                        const rowEl = listContainer.querySelector(`[data-mon-uid="${p.user_id}"] .monitor-2d-badge`);
                        if (rowEl) {
                            rowEl.classList.remove("anim-burst-active");
                            rowEl.classList.add("anim-settled");
                        }
                    }, 2600);
                }
            }

            const answeredTimeStr = p.current_q_answered_at
                ? new Date(p.current_q_answered_at).toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
                : "—";
            const speedSecStr = typeof p.current_q_time_sec === "number"
                ? `${p.current_q_time_sec} s`
                : (typeof p.current_q_time_ms === "number" ? `${(p.current_q_time_ms / 1000).toFixed(1)} s` : "Kutilmoqda");

            let statusPillHtml = "";
            if (pStatus === "left") {
                statusPillHtml = `<span class="mon-status-pill pill-left">Testdan chiqib ketgan</span>`;
            } else if (pStatus === "disconnected") {
                statusPillHtml = `<span class="mon-status-pill pill-disconnected">Aloqa uzilgan</span>`;
            } else if (pStatus === "finished" || p.is_completed) {
                statusPillHtml = `<span class="mon-status-pill pill-finished">Testni yakunlagan</span>`;
            } else if (rank !== null) {
                statusPillHtml = `<span class="mon-status-pill pill-answered">Javob berdi (${speedSecStr})</span>`;
            } else {
                statusPillHtml = `<span class="mon-status-pill pill-waiting">Hali javob bermagan</span>`;
            }

            const rankCircleHtml = rank !== null
                ? `<span class="mon-rank-circle rank-pos-${Math.min(7, rank)}">#${rank}</span>`
                : `<span class="mon-rank-circle rank-pos-wait">•</span>`;

            return `
                <div class="admin-monitor-participant-row row-tier-${tier}" data-mon-uid="${this.escapeHtml(p.user_id || "")}">
                    <div class="mon-row-left">
                        ${rankCircleHtml}
                        ${this.renderParticipantAvatarHtml(p, 38)}
                        <div class="mon-user-meta">
                            <div class="mon-user-name-line">
                                <strong>${this.escapeHtml(p.nickname || p.first_name || "Ishtirokchi")}</strong>
                                ${this.renderCreatorOrFrameBadgeHtml(p)}
                            </div>
                            <div class="mon-user-sub-line">
                                <span>Vaqt: <strong>${answeredTimeStr}</strong></span>
                                <span>•</span>
                                <span>Tezlik: <strong>${speedSecStr}</strong></span>
                            </div>
                        </div>
                    </div>
                    <div class="mon-row-right">
                        ${statusPillHtml}
                        ${this.render2DMonitorAnimationBadgeHtml(tier, shouldAnimateBurst, rank)}
                    </div>
                </div>
            `;
        }).join("");
    },

    renderMultiplayerGameUI() {
        const room = AtestState.activeRoom;
        if (!room) return;
        const q = (room.questions || [])[room.current_question_index];
        if (!q) return;

        document.getElementById("multi-room-pin-badge").innerHTML = `${AtestIcons.svg("key-round", 14)} <span>Xona: ${room.pin_code}</span>`;
        document.getElementById("multi-q-counter").textContent =
            `${room.current_question_index + 1}-savol / ${room.questions.length}`;
        document.getElementById("multi-timer-seconds").innerHTML = `${AtestIcons.svg("clock", 15)} <span>${room.remaining_seconds}s</span>`;

        const activeParticipants = (room.participants || []).filter(p => (p.participant_status || "active") !== "left");
        const totalParts = activeParticipants.length;
        const answeredCount = activeParticipants.filter(p => p.answered_q_index === room.current_question_index).length;
        const allAnsweredNow = Boolean(room.all_participants_answered) || (totalParts > 0 && answeredCount >= totalParts);
        const isQuestionLocked = Boolean(room.question_revealed) || room.remaining_seconds <= 0 || allAnsweredNow;

        // 6.1, 6.2, 6.3, 10-BO'LIMLAR: Test tuzuvchi (Room Admin) monitoring paneli va 2D animatsion reytingni yangilash
        this.renderAdminMonitoringUI(room, q);

        const liveStrip = document.getElementById("multi-live-participants-strip");
        if (liveStrip) {
            liveStrip.innerHTML = (room.participants || []).map(p => {
                const isLeft = String(p.participant_status || "active") === "left";
                const answered = !isLeft && p.answered_q_index === room.current_question_index;
                return `
                    <div class="live-strip-chip clickable-participant ${answered ? "answered-now" : ""} ${isLeft ? "participant-left-chip" : ""}" data-view-user-id="${this.escapeHtml(p.user_id || "")}" title="${isLeft ? "Testdan chiqib ketgan" : (answered ? "Javob berdi (Profilni ko'rish)" : "O'ylamoqda... (Profilni ko'rish)")}">
                        ${this.renderParticipantAvatarHtml(p, 24)}
                        <span>${this.escapeHtml(p.nickname)}</span>
                        ${this.renderCreatorOrFrameBadgeHtml(p)}
                        <span>${isLeft ? AtestIcons.svg("log-out", 13) : (answered ? AtestIcons.svg("check", 14) : AtestIcons.svg("clock", 14))}</span>
                    </div>
                `;
            }).join("");
            this.bindClickableParticipantElements(liveStrip);
        }

        const bar = document.getElementById("multi-timer-bar");
        this.applyTimerBarColor(bar, room.remaining_seconds, room.time_per_question || 20);

        const pauseBanner = document.getElementById("multi-pause-banner");
        pauseBanner.classList.toggle("hidden", room.status !== "PAUSED");

        // 10-BO'LIM TALABI: Agar takrorlanmas kombinatsiya yoqilgan bo'lsa va foydalanuvchi ADMIN bo'lsa,
        // har bir qatnashchining individual savol tartibi maxfiyligi saqlanadi!
        const qTextEl = document.getElementById("multi-q-text");
        if (this.isCurrentUserRoomAdmin(room) && room.unique_combination) {
            qTextEl.innerHTML = `<span style="color:var(--accent-primary);">Individual Kombinatsiya Rejimi (${room.current_question_index + 1}-bosqich):</span> Har bir ishtirokchi o‘zining shaxsiy tartibidagi savolni ishlamoqda.`;
        } else {
            qTextEl.textContent = q.question_text;
        }

        const roleBanner = document.getElementById("multi-role-notice");
        const adminDock = document.getElementById("multi-admin-dock");
        const submitBtn = document.getElementById("multi-submit-answer-btn");
        const multiCtrlBar = document.getElementById("multi-selection-control-bar");

        const correctCount = Math.max(
            1,
            typeof q.correct_count === "number" && q.correct_count > 0
                ? q.correct_count
                : (q.options || []).filter(o => o.is_correct).length || 1
        );
        const selectedCount = Array.isArray(this.multiSelectedIds) ? this.multiSelectedIds.length : 0;

        if (this.isCurrentUserRoomAdmin(room)) {
            if (multiCtrlBar) multiCtrlBar.classList.add("hidden");
            roleBanner.innerHTML = isQuestionLocked
                ? `${AtestIcons.svg("circle-check", 16)} <strong>Savol vaqti yakunlandi!</strong> Javob berganlar: <strong>${answeredCount} / ${totalParts}</strong>. Keyingi savolga o‘tilmoqda...`
                : `${AtestIcons.svg("shield-check", 16)} <strong>Tashkilotchi Boshqaruv Rejimi:</strong> Javob berganlar: <strong>${answeredCount} / ${totalParts}</strong> (To‘g‘ri javoblar test yakunigacha yashirilgan)`;
            adminDock.classList.remove("hidden");
            submitBtn.classList.add("hidden");

            const pauseBtn = document.getElementById("admin-pause-btn");
            if (pauseBtn) {
                pauseBtn.innerHTML = room.status === "PAUSED"
                    ? `${AtestIcons.svg("play", 16)} <span>Davom ettirish</span>`
                    : `${AtestIcons.svg("pause", 16)} <span>To'xtatib turish</span>`;
            }
        } else {
            // 3-BO'LIM TALABI: Talaba javoblarni belgilash vaqtida savolda nechta to'g'ri javob borligi,
            // nechta variantni belgilagani va javob belgilangan/belgilanmagan holatini ko'radi (lekin qaysi variant to'g'riligi ko'rsatilmaydi!)
            if (multiCtrlBar) {
                multiCtrlBar.classList.remove("hidden");
                const reqEl = document.getElementById("multi-req-correct-count");
                const selEl = document.getElementById("multi-user-selected-count");
                const stPill = document.getElementById("multi-selection-state-pill");
                if (reqEl) reqEl.textContent = `${correctCount} ta`;
                if (selEl) selEl.textContent = `${selectedCount} ta`;
                if (stPill) {
                    stPill.classList.remove("state-empty", "state-selected", "state-mismatch");
                    if (selectedCount === 0) {
                        stPill.classList.add("state-empty");
                        stPill.innerHTML = `<span>Holat: Javob belgilanmagan</span>`;
                    } else if (selectedCount === correctCount) {
                        stPill.classList.add("state-selected");
                        stPill.innerHTML = `<span>Holat: Javob belgilangan (${selectedCount}/${correctCount})</span>`;
                    } else {
                        stPill.classList.add("state-mismatch");
                        stPill.innerHTML = `<span>Holat: ${selectedCount} ta tanlandi (Kerakli: ${correctCount} ta)</span>`;
                    }
                }
            }

            if (isQuestionLocked) {
                roleBanner.innerHTML = `${AtestIcons.svg("clock", 16)} <strong>Ushbu savol uchun vaqt yakunlandi.</strong> Natijalar test yakunlangach e'lon qilinadi.`;
            } else if (this.multiAnsweredCurrent) {
                roleBanner.innerHTML = `${AtestIcons.svg("circle-check", 16)} <strong style="color:#b45309;">Javobingiz qabul qilindi (${answeredCount}/${totalParts}).</strong> Vaqt tugaguncha tanlovni o‘zgartirishingiz mumkin.`;
            } else {
                roleBanner.innerHTML = `${AtestIcons.svg("clipboard-check", 16)} <strong>Ishtirokchi Rejimi:</strong> ${correctCount > 1 ? `Ushbu savolda <strong>${correctCount} ta</strong> javob variantini belgilang va tasdiqlang.` : `To‘g‘ri deb bilgan javob variantini belgilang.`}`;
            }

            adminDock.classList.add("hidden");
            submitBtn.classList.remove("hidden");
            submitBtn.disabled = isQuestionLocked || room.status === "PAUSED";
            submitBtn.innerHTML = isQuestionLocked
                ? `${AtestIcons.svg("lock", 18)} <span>Savol yakunlandi</span>`
                : (this.multiAnsweredCurrent
                    ? `${AtestIcons.svg("refresh-cw", 18)} <span>Javobni Yangilash / Tasdiqlash</span>`
                    : `${AtestIcons.svg("circle-check", 18)} <span>Javobni Tasdiqlash</span>`);
        }

        const optionsBox = document.getElementById("multi-options-box");
        const isDisabled = this.isCurrentUserRoomAdmin(room) || room.status === "PAUSED" || isQuestionLocked;

        // 5 va 10-BO'LIMLAR: Agar takrorlanmas kombinatsiya yoqilgan bo'lsa va ADMIN bo'lsa, variantlar o'rniga monitoring eslatmasi chiqadi.
        // Oddiy rejimda esa variantlar ko'rsatiladi, ammo to'g'ri javob test tugamaguncha HECH KIMGA oshkor qilinmaydi!
        if (this.isCurrentUserRoomAdmin(room) && room.unique_combination) {
            optionsBox.innerHTML = `
                <div class="admin-unique-privacy-card">
                    <p style="margin:0; font-weight:700; color:var(--text-primary);">🔒 Individual savollar kombinatsiyasi faol</p>
                    <p style="margin:4px 0 0 0; font-size:13.5px; color:var(--text-secondary);">
                        Har bir qatnashchining savollar va variantlar tartibi individual aralashtirilgan. Yuqoridagi <strong>Real-Time Monitoring Paneli</strong> orqali ishtirokchilarning javob berish tezligi va 2D animatsion reytingini kuzating.
                    </p>
                </div>
            `;
        } else {
            optionsBox.innerHTML = (q.options || []).map((opt, idx) => {
                const selected = (this.multiSelectedIds || []).includes(opt.id);
                let stateClass = "";
                let rightIcon = AtestIcons.svg("circle", 18);

                if (this.isCurrentUserRoomAdmin(room)) {
                    // 5-BO'LIM QAT'IY TALABI: Test tuzuvchi ham online test davomida to'g'ri javobni ko'rmaydi!
                    rightIcon = AtestIcons.svg("circle", 18);
                } else if (selected) {
                    stateClass = "selected-pending-yellow option-3d-selected";
                    rightIcon = AtestIcons.svg("circle-dot", 18);
                }

                return `
                    <button type="button" class="play-option-btn ${stateClass}" data-id="${opt.id}" ${isDisabled ? "disabled" : ""}>
                        <span><strong>${idx + 1}.</strong> ${this.escapeHtml(opt.text)}</span>
                        <span class="opt-check-indicator">${rightIcon}</span>
                    </button>
                `;
            }).join("");
        }

        if (!isDisabled) {
            optionsBox.querySelectorAll(".play-option-btn").forEach(btn => {
                btn.addEventListener("click", () => {
                    AtestSound.playClick();
                    const id = btn.getAttribute("data-id");
                    const alreadySelected = (this.multiSelectedIds || []).includes(id);

                    // 17.4-BO'LIM TALABI: Qayta bosilganda tanlovni bekor qilish imkoniyati va ko'p javobli savollarda bir nechta variant belgilash
                    if (correctCount <= 1) {
                        if (alreadySelected) {
                            this.multiSelectedIds = [];
                            this.hideMultiAnswerCountWarning();
                            this.renderMultiplayerGameUI();
                        } else {
                            this.multiSelectedIds = [id];
                            this.hideMultiAnswerCountWarning();
                            this.renderMultiplayerGameUI();
                            this.participantSubmitAnswer(true);
                        }
                    } else {
                        if (alreadySelected) {
                            this.multiSelectedIds = this.multiSelectedIds.filter(x => x !== id);
                        } else {
                            this.multiSelectedIds.push(id);
                        }
                        if (this.multiSelectedIds.length > correctCount) {
                            this.showMultiAnswerCountWarning(correctCount, this.multiSelectedIds.length);
                        } else {
                            this.hideMultiAnswerCountWarning();
                        }
                        this.renderMultiplayerGameUI();
                    }
                });
            });
        }

        this.renderLiveLeaderboardDrawer();
    },

    async participantSubmitAnswer(isAutoSelect = false) {
        const room = AtestState.activeRoom;
        if (!room || room.status !== "IN_PROGRESS" || this.isCurrentUserRoomAdmin(room)) return;
        const isLocked = Boolean(room.question_revealed) || room.remaining_seconds <= 0;
        if (isLocked) return;

        const q = room.questions[room.current_question_index];
        if (!q) return;

        const correctCount = Math.max(
            1,
            typeof q.correct_count === "number" && q.correct_count > 0
                ? q.correct_count
                : (q.options || []).filter(o => o.is_correct).length || 1
        );

        if (!this.multiSelectedIds || this.multiSelectedIds.length === 0) {
            if (!isAutoSelect) {
                AtestSound.playMultiCountWarning();
                this.showMultiAnswerCountWarning(correctCount, 0);
            }
            return;
        }

        // 3-BO'LIM TALABI: Agar talaba ko'p javobli savolda to'g'ri javoblar sonidan ortiq yoki kam variant belgilasa,
        // maxsus ogohlantirish oynasi va qisqa audio signal chiqadi!
        if (!isAutoSelect && correctCount > 1 && this.multiSelectedIds.length !== correctCount) {
            this.showMultiAnswerCountWarning(correctCount, this.multiSelectedIds.length);
        } else {
            this.hideMultiAnswerCountWarning();
        }

        this.multiAnsweredCurrent = true;
        const spentMs = Math.max(100, Date.now() - (this.multiQuestionStartMs || Date.now()));

        // Lokal javoblar jurnalida joriy savol uchun yozuvni yangilaymiz
        this.multiMyAnswersLog = (this.multiMyAnswersLog || []).filter(
            item => item.question_index !== room.current_question_index && item.question_id !== q.id
        );
        this.multiMyAnswersLog.push({
            question_id: q.id,
            question_index: room.current_question_index,
            selected_ids: [...this.multiSelectedIds]
        });

        this.renderMultiplayerGameUI();

        if (AtestState.supabaseClient && !String(room.id).startsWith("room_")) {
            try {
                let { data: subRes, error } = await AtestState.supabaseClient.rpc("submit_quiz_answer", {
                    p_room_id: room.id,
                    p_question_id: q.id,
                    p_selected_option_ids: this.multiSelectedIds,
                    p_time_spent_ms: spentMs,
                    p_user_id: AtestState.currentUser ? AtestState.currentUser.id : null
                });
                if (error && String(error.message || "").includes("Could not find")) {
                    const fallbackCall = await AtestState.supabaseClient.rpc("submit_quiz_answer", {
                        p_room_id: room.id,
                        p_question_id: q.id,
                        p_selected_option_ids: this.multiSelectedIds,
                        p_time_spent_ms: spentMs
                    });
                    subRes = fallbackCall.data;
                }
                if (subRes && typeof subRes.question_speed_rank === "number" && subRes.question_speed_rank >= 1 && subRes.question_speed_rank <= 4) {
                    this.triggerParticipantOwnLightningEffect(subRes.question_speed_rank);
                }
                await this.refreshRoomStateFromSupabase(room.id);
            } catch (e) {
                console.error("[ATest Submit Answer] Xato:", e);
            }
        } else {
            const evalRes = AtestState.evaluateQuestionPartialScore(q, this.multiSelectedIds);
            const user = AtestState.currentUser;
            const p = room.participants.find(item => item.user_id === user.id);

            if (p) {
                if (!Array.isArray(p.answers_log)) p.answers_log = [];
                const prevEntry = p.answers_log.find(l => l.question_index === room.current_question_index);
                // 6.6-BO'LIM TALABI: Qayta yuborilganda birinchi qabul qilingan vaqt o'zgarmaydi!
                const firstAnsIso = (prevEntry && prevEntry.first_answered_at) || p.current_q_answered_at || new Date().toISOString();
                const firstTimeMs = (prevEntry && typeof prevEntry.time_spent_ms === "number") ? prevEntry.time_spent_ms : spentMs;

                p.answers_log = p.answers_log.filter(l => l.question_index !== room.current_question_index);
                p.answers_log.push({
                    question_id: q.id,
                    question_index: room.current_question_index,
                    selected_ids: [...this.multiSelectedIds],
                    earned_points: evalRes.earnedPoints,
                    max_points: evalRes.maxPoints,
                    status: evalRes.status,
                    first_answered_at: firstAnsIso,
                    time_spent_ms: firstTimeMs
                });
                p.answered_q_index = room.current_question_index;
                p.current_q_answered_at = firstAnsIso;
                p.current_q_time_ms = firstTimeMs;
                p.current_q_time_sec = Number((firstTimeMs / 1000).toFixed(2));
                p.score = p.answers_log.reduce((s, l) => s + (l.earned_points || 0), 0);
                p.correct_count = p.answers_log.filter(l => l.status === "correct").length;
                p.wrong_count = p.answers_log.filter(l => l.status === "wrong").length;
                p.total_time_sec = Math.round(p.answers_log.reduce((s, l) => s + (l.time_spent_ms || 1000), 0) / 1000);
                p.correct_time_ms = p.answers_log.reduce((s, l) => s + (l.status === "correct" ? (l.time_spent_ms || 0) : 0), 0);
                p.correct_time_sec = Number((p.correct_time_ms / 1000).toFixed(1));

                const { answeredList } = this.getQuestionSpeedRankedParticipants(room);
                const mySpeedObj = answeredList.find(x => String(x.user_id) === String(user.id));
                if (mySpeedObj && mySpeedObj.computed_q_speed_rank <= 4) {
                    this.triggerParticipantOwnLightningEffect(mySpeedObj.computed_q_speed_rank);
                }
            }
            const activeP = (room.participants || []).filter(pt => (pt.participant_status || "active") !== "left");
            const totP = activeP.length;
            const ansP = activeP.filter(pt => pt.answered_q_index === room.current_question_index).length;
            if (totP > 0 && ansP >= totP) {
                room.all_participants_answered = true;
                room.question_revealed = true;
                room.remaining_seconds = 0;
            }
            AtestState.broadcastRoom(room);
        }

        if (!isAutoSelect) {
            AtestSound.playClick();
            this.showToast("Javobingiz saqlandi!", "success");
        }
        this.renderMultiplayerGameUI();
    },

    toggleLeaderboardDrawer(open) {
        this.drawerOpen = Boolean(open);
        const drawer = document.getElementById("live-leaderboard-drawer");
        const backdrop = document.getElementById("leaderboard-drawer-backdrop");
        if (drawer) {
            drawer.classList.toggle("hidden-drawer", !this.drawerOpen);
        }
        if (backdrop) {
            backdrop.classList.toggle("hidden", !this.drawerOpen);
        }
        document.body.classList.toggle("leaderboard-drawer-open", this.drawerOpen);
        if (this.drawerOpen) {
            this.renderLiveLeaderboardDrawer();
        }
    },

    getSortedParticipants(room) {
        // 16.3-BO'LIM VA 5.G TALABI:
        // 1-mezon: To'g'ri javoblar soni (correct_count DESC).
        // 2-mezon: FAQAT to'g'ri javoblar uchun sarflangan umumiy vaqt (correct_time_ms ASC).
        // Noto'g'ri javoblar vaqti (total_time_ms) yoki total_score bu tartibni buzmasligi shart!
        // Agar correct_count va correct_time_ms bir xil bo'lsa, ishtirokchilarga teng o'rin (computed_rank) beriladi.
        const sorted = [...(room.participants || [])].sort((a, b) => {
            const corrA = typeof a.correct_count === "number" ? a.correct_count : (a.score || 0);
            const corrB = typeof b.correct_count === "number" ? b.correct_count : (b.score || 0);
            if (corrB !== corrA) return corrB - corrA;
            const cTimeA = typeof a.correct_time_ms === "number" ? a.correct_time_ms : Math.round((a.correct_time_sec || 0) * 1000);
            const cTimeB = typeof b.correct_time_ms === "number" ? b.correct_time_ms : Math.round((b.correct_time_sec || 0) * 1000);
            if (cTimeA !== cTimeB) return cTimeA - cTimeB;
            return 0;
        });

        let currentDenseRank = 1;
        for (let i = 0; i < sorted.length; i++) {
            const p = sorted[i];
            const corrP = typeof p.correct_count === "number" ? p.correct_count : (p.score || 0);
            const cTimeP = typeof p.correct_time_ms === "number" ? p.correct_time_ms : Math.round((p.correct_time_sec || 0) * 1000);
            if (i === 0) {
                currentDenseRank = 1;
            } else {
                const prev = sorted[i - 1];
                const corrPrev = typeof prev.correct_count === "number" ? prev.correct_count : (prev.score || 0);
                const cTimePrev = typeof prev.correct_time_ms === "number" ? prev.correct_time_ms : Math.round((prev.correct_time_sec || 0) * 1000);
                if (corrP !== corrPrev || cTimeP !== cTimePrev) {
                    currentDenseRank = currentDenseRank + 1;
                }
            }
            p.computed_rank = currentDenseRank;
        }
        return sorted;
    },

    renderGoldCoinHtml(size = "sm") {
        const cls = size === "lg" ? "atest-gold-coin atest-gold-coin-lg" : "atest-gold-coin atest-gold-coin-sm";
        return `<span class="${cls}" aria-hidden="true"><span class="atest-gold-coin-inner">TC</span></span>`;
    },

    renderLiveLeaderboardDrawer() {
        const room = AtestState.activeRoom;
        const listEl = document.getElementById("drawer-leaderboard-list");
        if (!room || !listEl) return;

        const totalQ = (room.questions || []).length || 1;
        const sorted = this.getSortedParticipants(room);
        if (sorted.length === 0) {
            listEl.innerHTML = `<div style="color:var(--text-secondary); text-align:center; padding:16px;">Ishtirokchilar yo'q</div>`;
            return;
        }
        listEl.innerHTML = sorted.map((p, idx) => {
            const cTimeSec = typeof p.correct_time_sec === "number"
                ? p.correct_time_sec
                : Number(((p.correct_time_ms || 0) / 1000).toFixed(1));
            const rNum = p.computed_rank || p.final_rank || (idx + 1);
            const rankBadge = rNum <= 3
                ? `<span style="color:${rNum === 1 ? "var(--gold-color)" : rNum === 2 ? "var(--silver-color)" : "var(--bronze-color)"}; display:inline-flex; align-items:center; gap:2px;">${AtestIcons.svg("trophy", 15)} #${rNum}</span>`
                : `#${rNum}`;
            return `
                <div class="participant-pill" style="justify-content:space-between; margin-bottom:8px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <strong style="min-width:34px;">${rankBadge}</strong>
                        ${this.renderParticipantAvatarHtml(p, 28)}
                        <span>${this.escapeHtml(p.nickname)}</span>
                    </div>
                    <div style="font-size:13px; display:flex; align-items:center; gap:8px;">
                        <strong style="color:var(--success-color);">${p.correct_count || 0} / ${totalQ} to‘g‘ri</strong>
                        <span style="color:var(--text-secondary);" title="To'g'ri javoblar uchun sarflangan vaqt">${AtestIcons.svg("clock", 13)} ${cTimeSec}s</span>
                    </div>
                </div>
            `;
        }).join("");
    },

    /* ==========================================================================
       13-BO'LIM: JAMOAVIY TEST NATIJALARI, REYTING BELGILARI VA SAVOLLAR TAHLILI
       ========================================================================== */
    async showMultiplayerPodium() {
        this.stopMultiplayerIntervals();
        AtestState.unsubscribeRoomRealtime();

        const room = AtestState.activeRoom;
        if (!room) return;

        const roomId = room.id || ("room_fallback_" + (room.pin_code || ""));
        const isFirstCompletion = !this.completedRoomPodiumIds.has(roomId);
        this.completedRoomPodiumIds.add(roomId);

        if (isFirstCompletion && AtestState.supabaseClient && !String(room.id).startsWith("room_")) {
            await this.refreshRoomStateFromSupabase(room.id, false);
        }

        // Barcha boshqa bo'limlarni yashirib, faqat Podium ekranini ko'rsatamiz
        const allViews = [
            "view-home", "view-join", "view-creator", "view-stats",
            "view-profile", "view-users", "view-ads-create", "view-ads-history",
            "view-developer", "view-solo-play", "view-solo-result",
            "view-multi-lobby", "view-multi-play"
        ];
        allViews.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add("hidden");
        });

        this.currentTab = "multi-podium";
        this.toggleLeaderboardDrawer(false);
        this.updateHeaderFocusMode("multi-podium");
        document.getElementById("view-multi-podium").classList.remove("hidden");

        if (isFirstCompletion) {
            AtestSound.playFanfare();
        }

        const activeRoomNow = AtestState.activeRoom || room;
        const totalQuestions = (activeRoomNow.questions || []).length || 1;
        const maxPossiblePoints = AtestState.computeTotalMaxScoreForQuestions(activeRoomNow.questions || []);
        const sorted = this.getSortedParticipants(activeRoomNow);
        const p1 = sorted[0];
        const p2 = sorted[1];
        const p3 = sorted[2];
        const p4 = sorted[3];
        const p5 = sorted[4];
        const p6 = sorted[5];

        const renderPodiumSpot = (p, placeNum, medalColor, borderClass, titleText) => {
            const pCorrect = p ? (typeof p.correct_count === "number" ? p.correct_count : (p.score || 0)) : 0;
            const rewardTokens = AtestState.computeTestCoinReward("MULTI", placeNum, sorted.length, pCorrect);
            if (!p) {
                return `
                    <div class="podium-spot ${borderClass}">
                        <div style="color:${medalColor};">${AtestIcons.svg("trophy", 30)}</div>
                        <div style="font-weight:700; margin-top:6px;">${titleText}</div>
                        <div style="color:var(--text-muted); margin-top:4px;">—</div>
                        <div class="podium-token-badge" style="opacity:0.55;">${this.renderGoldCoinHtml("sm")} <span>+${rewardTokens} token</span></div>
                    </div>
                `;
            }
            const cTimeSec = typeof p.correct_time_sec === "number"
                ? p.correct_time_sec
                : Number(((p.correct_time_ms || 0) / 1000).toFixed(1));
            const isPerfect = (pCorrect >= totalQuestions && totalQuestions > 0);
            return `
                <div class="podium-spot ${borderClass} clickable-participant" data-view-user-id="${this.escapeHtml(p.user_id || "")}" style="cursor:pointer;" title="Profilni ko'rish">
                    <div style="color:${medalColor}; line-height:1;">${AtestIcons.svg("trophy", 32)}</div>
                    <div style="display:flex; justify-content:center; margin-top:8px;">
                        ${this.renderParticipantAvatarHtml(p, 46)}
                    </div>
                    <div style="font-weight:700; margin-top:6px;">${titleText}</div>
                    <div style="font-size:16px; font-weight:700; color:var(--text-primary); margin-top:2px;">${this.escapeHtml(p.nickname)}</div>
                    <div style="font-size:14.5px; font-weight:700; color:var(--accent-primary); margin-top:4px;">To‘g‘ri: ${pCorrect} / ${totalQuestions} ta</div>
                    <div style="font-size:12.5px; color:var(--text-secondary); margin-top:2px;">To‘g‘ri javob vaqti: <strong>${cTimeSec}s</strong></div>
                    <div class="podium-token-badge">${this.renderGoldCoinHtml("sm")} <span>+${rewardTokens} token</span></div>
                    ${isPerfect ? `<div style="margin-top:6px;"><span class="perfect-gold-badge">${AtestIcons.svg("sparkles", 13)} <span>Mukammal 100%</span></span></div>` : ``}
                </div>
            `;
        };

        const stage = document.getElementById("podium-top3-stage");
        stage.innerHTML = `
            ${renderPodiumSpot(p2, 2, "var(--silver-color)", "podium-2", "2-o‘rin • Kumush Medal")}
            ${renderPodiumSpot(p1, 1, "var(--gold-color)", "podium-1", "1-o‘rin • Oltin Medal")}
            ${renderPodiumSpot(p3, 3, "var(--bronze-color)", "podium-3", "3-o‘rin • Bronza Medal")}
        `;

        const stickersRow = document.getElementById("podium-4-6-stickers");
        let stickersHtml = "";
        const extraHonors = [
            { p: p4, icon: "award", label: "4-O‘RIN • FAXRIY SERTIFIKAT" },
            { p: p5, icon: "medal", label: "5-O‘RIN • FAOL ISHTIROKCHI MEDALI" },
            { p: p6, icon: "award", label: "6-O‘RIN • MAXSUS SERTIFIKAT" }
        ];
        extraHonors.forEach(h => {
            if (h.p) {
                stickersHtml += `
                    <div class="sticker-card">
                        <span class="icon-box-accent">${AtestIcons.svg(h.icon, 22)}</span>
                        <div>
                            <div style="font-size:12px; font-weight:700; color:var(--accent-primary);">${h.label}</div>
                            <div style="font-weight:700; font-size:15.5px; display:flex; align-items:center; gap:6px; margin-top:2px;">
                                ${this.renderParticipantAvatarHtml(h.p, 24)}
                                <span>${this.escapeHtml(h.p.nickname)} (${h.p.score} ball)</span>
                            </div>
                        </div>
                    </div>
                `;
            }
        });
        if (stickersRow) stickersRow.innerHTML = stickersHtml;

        const fullList = document.getElementById("podium-full-rankings");
        fullList.innerHTML = sorted.map((p, idx) => {
            const rankNum = p.computed_rank || p.final_rank || (idx + 1);
            const correctCnt = p.correct_count || 0;
            const wrongCnt = p.wrong_count || 0;
            const unansweredCnt = Math.max(0, totalQuestions - correctCnt - wrongCnt);
            const isPerfect = (correctCnt === totalQuestions && totalQuestions > 0);
            const medalBadge = rankNum === 1
                ? "Oltin Medal"
                : rankNum === 2
                    ? "Kumush Medal"
                    : rankNum === 3
                        ? "Bronza Medal"
                        : rankNum === 4
                            ? "4-o‘rin Sertifikati"
                            : rankNum === 5
                                ? "5-o‘rin Medali"
                                : rankNum === 6
                                    ? "6-o‘rin Sertifikati"
                                    : `${rankNum}-o‘rin`;

            return `
                <div class="ranking-row-card">
                    <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                        <strong style="font-size:17px; min-width:28px;">#${rankNum}</strong>
                        ${this.renderParticipantAvatarHtml(p, 38)}
                        <div class="clickable-participant" data-view-user-id="${this.escapeHtml(p.user_id || "")}" style="cursor:pointer;" title="Foydalanuvchi profilini ko'rish">
                            <div style="font-weight:700; font-size:16px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                <span>${this.escapeHtml(p.nickname)}</span>
                                ${this.renderCreatorOrFrameBadgeHtml(p)}
                                <span class="meta-badge">${AtestIcons.svg(rankNum <= 3 ? "trophy" : "award", 14)} <span>${medalBadge}</span></span>
                                ${isPerfect ? `<span class="perfect-gold-badge">${AtestIcons.svg("sparkles", 13)} <span>Mukammal (Xatosiz)</span></span>` : ``}
                            </div>
                            <div style="font-size:13px; color:var(--text-secondary);">
                                Ismi: <strong>${this.escapeHtml(p.first_name || p.nickname)}</strong> • <span style="color:var(--accent-primary);">Profilni ko‘rish</span>
                            </div>
                        </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <span class="meta-badge" style="background:#fffbeb; border-color:#f59e0b; color:#92400e; font-weight:800; display:inline-flex; align-items:center; gap:5px;">
                            ${this.renderGoldCoinHtml("sm")} <span>+${AtestState.computeTestCoinReward("MULTI", rankNum, sorted.length, correctCnt)} token</span>
                        </span>
                        <span class="meta-badge" style="color:var(--success-color); font-weight:700;">${AtestIcons.svg("circle-check", 14)} <span>To‘g‘ri: ${correctCnt} / ${totalQuestions}</span></span>
                        <span class="meta-badge" style="color:var(--accent-primary); font-weight:700;" title="To'g'ri javoblar uchun sarflangan umumiy vaqt">${AtestIcons.svg("clock", 14)} <span>Vaqt: ${typeof p.correct_time_sec === "number" ? p.correct_time_sec : Number(((p.correct_time_ms || 0) / 1000).toFixed(1))}s</span></span>
                        <strong style="font-size:15px; padding:5px 12px; border-radius:8px; background:var(--accent-soft); color:var(--accent-primary);">
                            ${correctCnt} / ${totalQuestions} (${AtestState.formatPercentDisplay(AtestState.computeFairAccuracyPercent(correctCnt, totalQuestions))})
                        </strong>
                    </div>
                </div>
            `;
        }).join("");
        this.bindClickableParticipantElements(fullList);

        const reviewWrap = document.getElementById("multi-podium-review-wrap");
        const reviewList = document.getElementById("multi-podium-review-list");
        const myCountersEl = document.getElementById("multi-podium-my-counters");
        const myScoreTitleEl = document.getElementById("multi-podium-my-score-title");
        const myScoreSubEl = document.getElementById("multi-podium-my-score-sub");

        if (reviewWrap && reviewList && Array.isArray(activeRoomNow.questions) && activeRoomNow.questions.length > 0) {
            const myParticipant = AtestState.currentUser
                ? sorted.find(p => String(p.user_id) === String(AtestState.currentUser.id))
                : null;
            const serverLog = (myParticipant && Array.isArray(myParticipant.answers_log) && myParticipant.answers_log.length > 0)
                ? myParticipant.answers_log
                : (this.multiMyAnswersLog || []);

            const analysisItems = (activeRoomNow.questions || []).map((q, qIdx) => {
                // MUHIM: Takrorlanmas kombinatsiyada avvalo asl question_id bo'yicha qidiramiz!
                let foundLog = (serverLog || []).find(l => String(l.question_id) === String(q.id));
                if (!foundLog && !activeRoomNow.unique_combination) {
                    foundLog = (serverLog || []).find(l => l.question_index === qIdx);
                }
                const selectedIds = foundLog && Array.isArray(foundLog.selected_ids) ? foundLog.selected_ids : [];
                const evalRes = AtestState.evaluateQuestionPartialScore(q, selectedIds);
                return {
                    question_id: q.id,
                    question_text: q.question_text,
                    options: q.options || [],
                    selected_ids: selectedIds,
                    earned_points: evalRes.earnedPoints,
                    max_points: evalRes.maxPoints,
                    status: evalRes.status,
                    is_correct: evalRes.isCorrect,
                    is_partial: evalRes.isPartial
                };
            });

            const corrCnt = analysisItems.filter(a => a.status === "correct" || a.status === "partial").length;
            const wrngCnt = analysisItems.filter(a => a.status === "wrong").length;
            const unansCnt = analysisItems.filter(a => a.status === "unanswered").length;
            const totQ = analysisItems.length;
            const pctVal = AtestState.computeFairAccuracyPercent(corrCnt, totQ);
            const cTimeSec = myParticipant
                ? (typeof myParticipant.correct_time_sec === "number" ? myParticipant.correct_time_sec : Number(((myParticipant.correct_time_ms || 0) / 1000).toFixed(1)))
                : 0;

            if (myScoreTitleEl) {
                myScoreTitleEl.textContent = myParticipant
                    ? `Sizning natijangiz: ${corrCnt} / ${totQ} to‘g‘ri (${AtestState.formatPercentDisplay(pctVal)})`
                    : `Test savollari va to‘g‘ri javoblar tahlili (${totQ} ta savol)`;
            }
            if (myScoreSubEl) {
                myScoreSubEl.textContent = myParticipant
                    ? `Egallangan o‘rin: #${myParticipant.computed_rank || 1} • To‘g‘ri javoblar uchun sarflangan vaqt: ${cTimeSec} soniya`
                    : `Har bir savol ustiga bosib barcha variantlarni va to‘g‘ri javobni ko‘rishingiz mumkin`;
            }
            if (myCountersEl) {
                myCountersEl.innerHTML = `
                    <span class="meta-badge" style="color:var(--success-color);">${AtestIcons.svg("circle-check", 14)} <span>To‘g‘ri javoblar: ${corrCnt} / ${totQ}</span></span>
                    <span class="meta-badge" style="color:var(--danger-color);">${AtestIcons.svg("circle-alert", 14)} <span>Noto‘g‘ri javoblar: ${wrngCnt}</span></span>
                    <span class="meta-badge" style="color:var(--warning-color);">${AtestIcons.svg("clock", 14)} <span>Javob berilmagan: ${unansCnt}</span></span>
                `;
            }

            reviewWrap.classList.remove("hidden");
            this.renderVisualQuestionAnalysis(reviewList, analysisItems);
        } else if (reviewWrap) {
            reviewWrap.classList.add("hidden");
        }

        if (AtestState.currentUser) {
            const myIndex = sorted.findIndex(p => p.user_id === AtestState.currentUser.id);
            if (myIndex !== -1 && !activeRoomNow._historyRecordedForUser) {
                activeRoomNow._historyRecordedForUser = true;
                const rankNum = sorted[myIndex].computed_rank || sorted[myIndex].final_rank || (myIndex + 1);
                const myScore = sorted[myIndex].score;
                const badgeLabel = rankNum === 1 ? "Oltin Medal" : rankNum === 2 ? "Kumush Medal" : rankNum === 3 ? "Bronza Medal" : rankNum === 4 ? "Faxriy Sertifikat" : rankNum === 5 ? "Faol Ishtirokchi" : rankNum === 6 ? "Maxsus Sertifikat" : `${rankNum}-o'rin`;

                const myPartObj = sorted[myIndex] || {};
                const myCorrectCnt = typeof myPartObj.correct_count === "number" ? myPartObj.correct_count : myScore;
                const myWrongCnt = typeof myPartObj.wrong_count === "number" ? myPartObj.wrong_count : 0;
                const myUnansweredCnt = Math.max(0, totalQuestions - myCorrectCnt - myWrongCnt);

                const myCorrectTimeMs = typeof myPartObj.correct_time_ms === "number" ? myPartObj.correct_time_ms : 0;
                const myCorrectTimeSec = typeof myPartObj.correct_time_sec === "number"
                    ? myPartObj.correct_time_sec
                    : Number((myCorrectTimeMs / 1000).toFixed(1));

                await AtestState.recordTestResult({
                    id: "mh_" + Date.now(),
                    quiz_id: activeRoomNow.quiz_id,
                    room_id: activeRoomNow.id,
                    quiz_title: activeRoomNow.quiz_title,
                    author_nickname: activeRoomNow.author_nickname || "Tashkilotchi",
                    participant_nickname: AtestState.getUserDisplayName(AtestState.currentUser) || "Siz",
                    score: myScore,
                    correct_count: myCorrectCnt,
                    wrong_count: myWrongCnt,
                    unanswered_count: myUnansweredCnt,
                    total: totalQuestions,
                    percent: AtestState.computeFairAccuracyPercent(myCorrectCnt, totalQuestions),
                    duration_sec: Math.round(myCorrectTimeSec),
                    correct_time_ms: myCorrectTimeMs,
                    correct_time_sec: myCorrectTimeSec,
                    rank: rankNum,
                    participants_count: sorted.length,
                    badge: badgeLabel,
                    date: AtestState.nowFormatted()
                }, "MULTI");

                // 17-BO'LIM TALABI: Kamida 5 ishtirokchi bo'lganda Top-3 g'olibga token beriladi (yagona 3D oltin tanga bilan)
                const earnedTokensNow = AtestState.computeTestCoinReward("MULTI", rankNum, sorted.length, myCorrectCnt);
                const rewardShowcase = document.getElementById("podium-token-reward-showcase");
                if (rewardShowcase && earnedTokensNow > 0) {
                    rewardShowcase.classList.remove("hidden");
                    rewardShowcase.innerHTML = `
                        <div class="podium-token-3d-orb" aria-hidden="true">${this.renderGoldCoinHtml("lg")}</div>
                        <div style="text-align:left;">
                            <div style="font-size:12px; font-weight:800; color:#b45309; text-transform:uppercase; letter-spacing:0.5px;">TOP-${rankNum} G‘OLIBI MUKOFOTI</div>
                            <div style="font-size:20px; font-weight:800; color:#78350f;">Siz +${earnedTokensNow} ta TestCoin (Token) yutib oldingiz!</div>
                            <div style="font-size:13.5px; color:#92400e; display:flex; align-items:center; gap:5px;">
                                <span>Jami balans:</span>
                                ${this.renderGoldCoinHtml("sm")}
                                <strong>${AtestState.currentUser.test_coins || earnedTokensNow}</strong>
                                <span>(Profilingizga saqlandi)</span>
                            </div>
                        </div>
                    `;
                    if (isFirstCompletion && typeof AtestSound.playTokenRewardSound === "function") {
                        setTimeout(() => AtestSound.playTokenRewardSound(), 650);
                    }
                } else if (rewardShowcase) {
                    rewardShowcase.classList.add("hidden");
                }
            }
        }
        this.bindClickableParticipantElements(stage);

        AtestState.broadcastRoom(null);
    },

    /* ==========================================================================
       6. STATISTIKA BO'LIMI
       ========================================================================== */
    renderStats(tab) {
        this.statsActiveMode = tab || "solo";
        const soloBtn = document.getElementById("stats-tab-solo");
        const multiBtn = document.getElementById("stats-tab-multi");
        const authoredBtn = document.getElementById("stats-tab-authored");
        const summaryCards = document.getElementById("stats-summary-cards");
        const container = document.getElementById("stats-history-container");

        if (soloBtn) soloBtn.className = this.statsActiveMode === "solo" ? "btn btn-primary" : "btn btn-secondary";
        if (multiBtn) multiBtn.className = this.statsActiveMode === "multi" ? "btn btn-primary" : "btn btn-secondary";
        if (authoredBtn) authoredBtn.className = this.statsActiveMode === "authored" ? "btn btn-primary" : "btn btn-secondary";

        const u = AtestState.currentUser;
        const soloCount = AtestState.soloHistory.length;
        const multiCount = AtestState.multiHistory.length;
        const authoredCount = (AtestState.authoredHistory || []).length;
        const totalCompleted = soloCount + multiCount;

        const coinAmountEl = document.getElementById("stats-testcoin-amount");
        if (coinAmountEl) {
            coinAmountEl.textContent = String(u ? (u.test_coins || 0) : 0);
        }

        if (summaryCards) {
            summaryCards.innerHTML = `
                <div class="stat-metric-card">
                    <div class="stat-metric-label">${AtestIcons.svg("user-round", 15)} <span>Yakka ishlangan testlar</span></div>
                    <div class="stat-metric-value">${soloCount} ta</div>
                </div>
                <div class="stat-metric-card">
                    <div class="stat-metric-label">${AtestIcons.svg("users-round", 15)} <span>Online jamoaviy testlar</span></div>
                    <div class="stat-metric-value">${multiCount} ta</div>
                </div>
                <div class="stat-metric-card">
                    <div class="stat-metric-label">${AtestIcons.svg("trophy", 15)} <span>Jami yakunlangan</span></div>
                    <div class="stat-metric-value">${totalCompleted} ta</div>
                </div>
                <div class="stat-metric-card">
                    <div class="stat-metric-label">${AtestIcons.svg("chart-no-axes-combined", 15)} <span>O'rtacha aniqlik</span></div>
                    <div class="stat-metric-value">${u ? (u.avg_accuracy_percent || 0) : 0}%</div>
                </div>
            `;
        }

        if (tab === "solo") {
            if (AtestState.soloHistory.length === 0) {
                container.innerHTML = `
                    <div class="glass-card" style="text-align:center; padding:32px;">
                        <div class="icon-box-hero">${AtestIcons.svg("clipboard-check", 28)}</div>
                        <h4>Hozircha yakka tartibda ishlangan testlar tarixi yo'q</h4>
                        <p style="color:var(--text-secondary); font-size:14.5px; margin-top:4px;">Yakka tartibda ishlagan test natijalaringiz shu yerda saqlanadi.</p>
                    </div>
                `;
                return;
            }
            container.innerHTML = AtestState.soloHistory.map(item => {
                const corr = typeof item.correct_count === "number" ? item.correct_count : (item.score || 0);
                const wrng = typeof item.wrong_count === "number" ? item.wrong_count : Math.max(0, (item.total || 0) - corr - (item.unanswered_count || 0));
                return `
                <div class="glass-card" style="margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; padding:16px 20px;">
                    <div>
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                            <div style="font-weight:700; font-size:18px;">${this.escapeHtml(item.quiz_title)}</div>
                            <span class="meta-badge" style="font-size:12px;">Yakka (Offline)</span>
                        </div>
                        <div style="font-size:13.5px; color:var(--text-secondary); display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:4px;">
                            ${AtestIcons.svg("calendar", 14)} <span>${this.escapeHtml(item.date)}</span>
                            <span>•</span>
                            <span>Ishtirokchi: <strong>${this.escapeHtml(item.participant_nickname || (u ? u.nickname : "Siz"))}</strong></span>
                            <span>•</span>
                            <span>Muallif: <strong>${this.escapeHtml(item.author_nickname || "Muallif")}</strong></span>
                            <span>•</span>
                            <span style="color:var(--success-color); font-weight:700;">To‘g‘ri: ${corr} / ${item.total}</span>
                            <span>•</span>
                            <span style="color:var(--accent-primary); font-weight:700;">To‘g‘ri javob vaqti: ${item.correct_time_sec !== undefined ? item.correct_time_sec : (item.duration_sec || 0)}s</span>
                        </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                        <span class="meta-badge" style="font-size:15px; color:var(--success-color);">
                            ${AtestIcons.svg("trophy", 15)}
                            <span>${item.score} / ${item.total} ball (${item.percent}%)</span>
                        </span>
                        <button type="button" class="btn btn-danger-outline delete-history-item-btn" data-id="${item.id}" data-mode="solo" style="min-height:38px; padding:6px 12px;">
                            ${AtestIcons.svg("trash-2", 15)}
                            <span>O'chirish</span>
                        </button>
                    </div>
                </div>
                `;
            }).join("");
        } else if (this.statsActiveMode === "authored") {
            const authoredList = AtestState.authoredHistory || [];
            if (authoredList.length === 0) {
                container.innerHTML = `
                    <div class="glass-card" style="text-align:center; padding:32px;">
                        <div class="icon-box-hero">${AtestIcons.svg("clipboard-check", 28)}</div>
                        <h4>Siz yaratgan testlar bo‘yicha natijalar hozircha yo‘q</h4>
                        <p style="color:var(--text-secondary); font-size:14.5px; margin-top:4px;">Siz yaratgan testlarni ishtirokchilar ishlaganda ularning natijalari shu yerda ko‘rinadi.</p>
                    </div>
                `;
                return;
            }
            container.innerHTML = authoredList.map(item => {
                const corr = typeof item.correct_count === "number" ? item.correct_count : (item.score || 0);
                const cSec = item.correct_time_sec !== undefined ? item.correct_time_sec : (item.duration_sec || 0);
                const modeLabel = String(item.mode || "SOLO").toUpperCase() === "MULTI" ? "Online Test" : "Yakka (Solo)";
                return `
                <div class="glass-card" style="margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; padding:16px 20px;">
                    <div>
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                            <div style="font-weight:700; font-size:18px;">${this.escapeHtml(item.quiz_title)}</div>
                            <span class="meta-badge" style="font-size:12px; color:var(--accent-primary);">${modeLabel}</span>
                        </div>
                        <div style="font-size:13.5px; color:var(--text-secondary); display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:4px;">
                            ${AtestIcons.svg("calendar", 14)} <span>${this.escapeHtml(item.date)}</span>
                            <span>•</span>
                            <span>Ishtirokchi: <strong>${this.escapeHtml(item.participant_nickname || "Ishtirokchi")}</strong></span>
                            <span>•</span>
                            <span>Muallif: <strong>${this.escapeHtml(item.author_nickname || "Siz")}</strong></span>
                            <span>•</span>
                            <span>O‘rin: <strong>#${item.rank || 1}</strong> / ${item.participants_count || 1}</span>
                            <span>•</span>
                            <span style="color:var(--success-color); font-weight:700;">To‘g‘ri: ${corr} / ${item.total}</span>
                            <span>•</span>
                            <span style="color:var(--accent-primary); font-weight:700;">To‘g‘ri javob vaqti: ${cSec}s</span>
                        </div>
                    </div>
                    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                        <span class="meta-badge" style="color:var(--success-color); font-size:15px;">
                            ${AtestIcons.svg("trophy", 15)}
                            <span>${corr} / ${item.total} (${item.percent || 0}%)</span>
                        </span>
                    </div>
                </div>
                `;
            }).join("");
            return;
        } else {
            if (AtestState.multiHistory.length === 0) {
                container.innerHTML = `
                    <div class="glass-card" style="text-align:center; padding:32px;">
                        <div class="icon-box-hero">${AtestIcons.svg("users-round", 28)}</div>
                        <h4>Hozircha online jamoaviy testlar tarixi yo'q</h4>
                        <p style="color:var(--text-secondary); font-size:14.5px; margin-top:4px;">6 xonali kod orqali qatnashgan online test natijalaringiz shu yerda ko'rinadi.</p>
                    </div>
                `;
                return;
            }
            container.innerHTML = AtestState.multiHistory.map(item => {
                const corr = typeof item.correct_count === "number" ? item.correct_count : (item.score || 0);
                const wrng = typeof item.wrong_count === "number" ? item.wrong_count : Math.max(0, (item.total || 0) - corr);
                const pctVal = typeof item.percent === "number" ? item.percent : (item.total > 0 ? Math.round((corr / item.total) * 100) : 0);
                const coinsEarned = item.test_coins_earned || 0;
                return `
                <div class="glass-card" style="margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; padding:16px 20px;">
                    <div>
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                            <div style="font-weight:700; font-size:18px;">${this.escapeHtml(item.quiz_title)}</div>
                            <span class="meta-badge" style="font-size:12px; color:var(--accent-primary);">Online Jamoaviy</span>
                            ${coinsEarned > 0 ? `<span class="testcoin-earned-pill">+${coinsEarned} TestCoin</span>` : ``}
                        </div>
                        <div style="font-size:13.5px; color:var(--text-secondary); display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:4px;">
                            ${AtestIcons.svg("calendar", 14)} <span>${this.escapeHtml(item.date)}</span>
                            <span>•</span>
                            <span>Ishtirokchi: <strong>${this.escapeHtml(item.participant_nickname || (u ? u.nickname : "Siz"))}</strong></span>
                            <span>•</span>
                            <span>Muallif: <strong>${this.escapeHtml(item.author_nickname || "Tashkilotchi")}</strong></span>
                            <span>•</span>
                            ${AtestIcons.svg("users-round", 14)} <span><strong>${item.rank}-o'rin</strong> / ${item.participants_count} ishtirokchi</span>
                            <span>•</span>
                            <span style="color:var(--success-color); font-weight:700;">To‘g‘ri: ${corr} / ${item.total}</span>
                            <span>•</span>
                            <span style="color:var(--accent-primary); font-weight:700;">To‘g‘ri javob vaqti: ${item.correct_time_sec !== undefined ? item.correct_time_sec : (item.duration_sec || 0)}s</span>
                        </div>
                    </div>
                    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                        <span class="meta-badge">${this.escapeHtml(item.badge)}</span>
                        <span class="meta-badge" style="color:var(--success-color); font-size:15px;">
                            ${AtestIcons.svg("trophy", 15)}
                            <span>${item.score} / ${item.total} ball (${pctVal}%)</span>
                        </span>
                        <button type="button" class="btn btn-danger-outline delete-history-item-btn" data-id="${item.id}" data-mode="multi" style="min-height:38px; padding:6px 12px;">
                            ${AtestIcons.svg("trash-2", 15)}
                            <span>O'chirish</span>
                        </button>
                    </div>
                </div>
                `;
            }).join("");
        }

        container.querySelectorAll(".delete-history-item-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                AtestSound.playClick();
                const id = btn.getAttribute("data-id");
                const mode = btn.getAttribute("data-mode");
                this.openConfirmModal(
                    "Test tarixini o'chirish",
                    "Haqiqatan ham ushbu test natijasini tarixdan o'chirmoqchimisiz?",
                    async () => {
                        await AtestState.deleteHistoryRecord(id, mode);
                        this.renderStats(this.statsActiveMode);
                        this.showToast("Test tarixi yozuvi o'chirildi", "success");
                    }
                );
            });
        });
    },

    promptClearAllHistory() {
        const mode = this.statsActiveMode || "solo";
        const list = mode === "solo" ? AtestState.soloHistory : AtestState.multiHistory;
        if (list.length === 0) {
            AtestSound.playWrongAnswer();
            this.showToast("Tozalash uchun tarix yozuvlari mavjud emas!", "warning");
            return;
        }
        const label = mode === "solo" ? "Yakka (Solo)" : "Online Jamoaviy";
        this.openConfirmModal(
            "Barcha tarixni tozalash",
            `Haqiqatan ham o'zingizning barcha ${label} test tarixingizni butunlay o'chirmoqchimisiz?`,
            async () => {
                await AtestState.clearAllHistory(mode);
                this.renderStats(mode);
                this.showToast(`${label} test tarixi tozalandi`, "success");
            }
        );
    },

    /* ==========================================================================
       7. PROFIL BO'LIMINI QAYTA ISHLASH (11-BO'LIM TALABI)
       ========================================================================== */
    renderProfile() {
        const u = AtestState.currentUser;
        if (!u) {
            this.showOnboardingScreen();
            return;
        }

        const isFull = AtestState.isFullRegisteredUser(u);

        this.renderAvatarIntoElement(document.getElementById("profile-avatar-big"), u, true);
        const frameWrap = document.getElementById("profile-avatar-frame-wrap");
        if (frameWrap) {
            frameWrap.className = `avatar-frame-shell ${this.getAvatarFrameClass(u)}`.trim();
        }
        const frameLabelEl = document.getElementById("profile-special-frame-label");
        if (frameLabelEl) {
            const frameBadgeHtml = this.getSpecialFrameLabelText(u);
            if (frameBadgeHtml && u.role !== "admin") {
                const fId = u.special_frame || "none";
                const fCfg = (ATEST_CONFIG.GIFT_FRAMES && ATEST_CONFIG.GIFT_FRAMES[fId]) || null;
                frameLabelEl.className = `special-frame-pill frame-pill-${this.escapeHtml(fId)}`;
                frameLabelEl.innerHTML = `${AtestIcons.svg((fCfg && fCfg.icon) || "sparkles", 13)} <span>${this.escapeHtml(frameBadgeHtml)}</span>`;
                frameLabelEl.classList.remove("hidden");
            } else {
                frameLabelEl.innerHTML = "";
                frameLabelEl.classList.add("hidden");
            }
        }

        const removeAvatarBtn = document.getElementById("profile-avatar-remove-btn");
        if (removeAvatarBtn) {
            removeAvatarBtn.classList.toggle("hidden", !u.avatar_url);
        }

        document.getElementById("profile-display-name").textContent = isFull ? (u.full_name || u.nickname) : u.nickname;
        const badgeSlot = document.getElementById("profile-creator-badge-slot");
        if (badgeSlot) {
            badgeSlot.innerHTML = u.role === "admin"
                ? `<span class="alimardon-solar-badge">${AtestIcons.svg("shield-check", 13)} <span>ALIMARDON</span></span>`
                : "";
        }

        document.getElementById("profile-status-text").textContent = isFull
            ? `Nickname: ${u.nickname} • To‘liq ro‘yxatdan o‘tgan profil`
            : `Nickname: ${u.nickname} • Online testlarda qatnashish va do‘stlar tizimi faol`;

        const stickerEl = document.getElementById("profile-reg-status-sticker");
        if (stickerEl) {
            if (u.role === "admin") {
                stickerEl.className = "reg-status-sticker sticker-admin";
                stickerEl.innerHTML = `${AtestIcons.svg("shield-check", 14)} <span>Yaratuvchi / Admin</span>`;
            } else if (isFull) {
                stickerEl.className = "reg-status-sticker sticker-full";
                stickerEl.innerHTML = `${AtestIcons.svg("circle-check", 14)} <span>To‘liq ro‘yxatdan o‘tgan</span>`;
            } else {
                stickerEl.className = "reg-status-sticker sticker-quick";
                stickerEl.innerHTML = `${AtestIcons.svg("zap", 14)} <span>Tezkor ro‘yxatdan o‘tgan</span>`;
            }
        }

        // 10-bo'lim talabi: Profil sahifasidagi Token balansi (TC 8)
        const tokenValEl = document.getElementById("profile-token-balance-value");
        if (tokenValEl) {
            tokenValEl.textContent = String(u.test_coins || 0);
        }

        const usernameDispEl = document.getElementById("profile-username-display");
        if (usernameDispEl) {
            usernameDispEl.textContent = u.login_username ? `@${u.login_username}` : "O‘rnatilmagan";
        }
        const usernameEditBox = document.getElementById("profile-username-inline-editor");
        if (usernameEditBox) {
            usernameEditBox.classList.add("hidden");
        }

                // Ixcham ma'lumotlar tasmasi (faqat to'liq ro'yxatdan o'tganda ko'rinadi)
        const compactPills = document.getElementById("profile-full-compact-pills");
        if (compactPills) {
            if (isFull) {
                const pills = [];
                if (u.login_username) pills.push(`${AtestIcons.svg("key-round", 13)} <span>Login: ${this.escapeHtml(u.login_username)}</span>`);
                if (u.user_status) pills.push(`${AtestIcons.svg("graduation-cap", 13)} <span>${this.escapeHtml(u.user_status)}</span>`);
                if (u.institution) pills.push(`${AtestIcons.svg("building-2", 13)} <span>${this.escapeHtml(u.institution)}</span>`);
                if (u.birth_year) pills.push(`${AtestIcons.svg("calendar", 13)} <span>${this.escapeHtml(String(u.birth_year))}-yil</span>`);
                compactPills.innerHTML = pills.map(p => `<span class="profile-compact-pill">${p}</span>`).join("");
                compactPills.classList.toggle("hidden", pills.length === 0);
            } else {
                compactPills.innerHTML = "";
                compactPills.classList.add("hidden");
            }
        }

        // 3-bo'lim talabi: Tezkor foydalanuvchi uchun "Profilni To'liq Ro'yxatdan O'tkazish va Tahrirlash"
        // bo'limi bevosita ko'rinib turadi va maydonlari BO'SH bo'ladi.
        // To'liq ro'yxatdan o'tgandan keyin esa yashirinib, tugma orqali tahrirlanadi.
        const formCard = document.getElementById("profile-full-form-card");
        const toggleBtn = document.getElementById("toggle-profile-edit-btn");
        const closeFormBtn = document.getElementById("close-profile-edit-btn");
        const editBtnLabel = document.getElementById("toggle-profile-edit-label");
        const formHeading = document.getElementById("profile-form-heading");
        const formSubtext = document.getElementById("profile-form-subtext");

        if (!isFull) {
            if (toggleBtn) toggleBtn.classList.add("hidden");
            if (closeFormBtn) closeFormBtn.classList.add("hidden");
            if (formHeading) formHeading.textContent = "Profilni To‘liq Ro‘yxatdan O‘tkazish va Tahrirlash";
            if (formSubtext) {
                formSubtext.textContent = "Test yaratish, tahrirlash va shaxsiy testlaringizni boshqarish uchun quyidagi ma'lumotlarni to‘ldiring. Barcha oldingi test natijalaringiz va statistikangiz saqlanib qoladi!";
            }
            if (formCard) formCard.classList.remove("hidden");
            this.populateProfileFormFields(false);
        } else {
            if (toggleBtn) toggleBtn.classList.remove("hidden");
            if (closeFormBtn) closeFormBtn.classList.remove("hidden");
            if (editBtnLabel) editBtnLabel.textContent = "Profil ma'lumotlarini tahrirlash";
            if (formHeading) formHeading.textContent = "Profil Ma'lumotlarini Tahrirlash";
            if (formSubtext) {
                formSubtext.textContent = "Shaxsiy ma'lumotlaringiz, login yoki parolingizni yangilashingiz mumkin.";
            }
            if (formCard) formCard.classList.add("hidden");
        }

        // Yashirin moslik maydonlari
        document.getElementById("prof-view-nickname").textContent = u.nickname || "—";
        document.getElementById("prof-view-firstname").textContent = u.first_name || "—";
        document.getElementById("prof-view-lastname").textContent = u.last_name || "—";
        document.getElementById("prof-view-login").textContent = u.login_username || "—";
        document.getElementById("prof-view-institution").textContent = u.institution || "—";
        document.getElementById("prof-view-birthyear").textContent = u.birth_year ? String(u.birth_year) : "—";
        document.getElementById("prof-view-status").textContent = u.user_status || "—";
        document.getElementById("prof-view-regstatus").textContent = isFull ? "To‘liq ro‘yxatdan o‘tgan" : "Tezkor ro‘yxatdan o‘tgan";

        // 4-bo'lim: Do'stlar ro'yxati va do'stlik takliflarini chizish
        this.renderProfileFriendsSection();

        // Admin javoblari (Agar foydalanuvchi murojaat yuborgan bo'lsa)
        const appealsCard = document.getElementById("profile-appeals-card");
        const appealsList = document.getElementById("profile-appeals-list");
        const myAppeals = AtestState.userAppeals.filter(a => a.user_id === u.id);

        if (appealsCard && appealsList) {
            if (myAppeals.length === 0) {
                appealsCard.classList.add("hidden");
            } else {
                appealsCard.classList.remove("hidden");
                myAppeals.forEach(a => { a.is_read_by_user = true; });
                AtestState.saveAppealsToLocal();
                this.renderNavigationByRole();

                appealsList.innerHTML = myAppeals.map(a => `
                    <div style="padding:12px 14px; border-radius:12px; background:var(--bg-secondary); border:1px solid var(--border-color); margin-bottom:10px;">
                        <div style="font-size:12.5px; color:var(--text-secondary);">
                            Murojaat vaqti: ${this.escapeHtml(AtestState.formatDateTimeParts(a.created_at).full)}
                        </div>
                        <div style="font-weight:700; margin-top:2px;">${this.escapeHtml(a.appeal_text)}</div>
                        ${a.admin_reply ? `
                            <div style="margin-top:8px; padding:10px 12px; border-radius:10px; background:var(--success-soft); border:1px solid #a7f3d0;">
                                <div style="font-size:12.5px; font-weight:700; color:var(--success-color); display:flex; align-items:center; gap:5px;">${AtestIcons.svg("shield-check", 14)} <span>Administrator javobi:</span></div>
                                <div style="font-weight:700; margin-top:2px;">${this.escapeHtml(a.admin_reply)}</div>
                            </div>
                        ` : `
                            <div style="margin-top:6px; font-size:13px; color:var(--warning-color); font-weight:700; display:flex; align-items:center; gap:5px;">${AtestIcons.svg("clock", 14)} <span>Ko‘rib chiqilmoqda...</span></div>
                        `}
                    </div>
                `).join("");
            }
        }

        AtestSound.updateMuteButtons();
    },

    populateProfileFormFields(fillExistingForFullUser = false) {
        const u = AtestState.currentUser;
        if (!u) return;

        // MUHIM (3-bo'lim talabi): Tezkor ro'yxatdan o'tgan foydalanuvchi uchun barcha maydonlar
        // BO'SH bo'lishi shart! Oldindan "Alimardon" yoki nickname yozib qo'yilmasin.
        if (!fillExistingForFullUser) {
            document.getElementById("prof-edit-firstname").value = "";
            document.getElementById("prof-edit-lastname").value = "";
            document.getElementById("prof-edit-nickname").value = u.nickname || "";
            document.getElementById("prof-edit-institution").value = "";
            document.getElementById("prof-edit-birthyear").value = "";
            document.getElementById("prof-edit-status").value = "";
            document.getElementById("prof-edit-login").value = "";
            document.getElementById("prof-edit-password").value = "";
            document.getElementById("prof-login-check-msg").textContent = "";
            const chipsBox = document.getElementById("prof-login-suggestions");
            if (chipsBox) chipsBox.innerHTML = `<span style="font-size:12.5px; color:var(--text-muted);">Ism va familiya kiritilgach takliflar chiqadi</span>`;
        } else {
            document.getElementById("prof-edit-firstname").value = u.first_name || "";
            document.getElementById("prof-edit-lastname").value = u.last_name || "";
            document.getElementById("prof-edit-nickname").value = u.nickname || "";
            document.getElementById("prof-edit-institution").value = u.institution || "";
            document.getElementById("prof-edit-birthyear").value = u.birth_year || "";
            document.getElementById("prof-edit-status").value = u.user_status || "Talaba";
            document.getElementById("prof-edit-login").value = u.login_username || "";
            document.getElementById("prof-edit-password").value = "";
            document.getElementById("prof-login-check-msg").textContent = "";
            this.refreshLoginSuggestionsUI();
        }
    },

    async openProfileFullEditForm() {
        const u = AtestState.currentUser;
        if (!u) return;

        const isFull = AtestState.isFullRegisteredUser(u);
        const formCard = document.getElementById("profile-full-form-card");
        formCard.classList.remove("hidden");

        this.populateProfileFormFields(isFull);
        formCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
    },

    async refreshLoginSuggestionsUI() {
        const fn = document.getElementById("prof-edit-firstname").value.trim();
        const ln = document.getElementById("prof-edit-lastname").value.trim();
        const yr = document.getElementById("prof-edit-birthyear").value.trim();
        const chipsBox = document.getElementById("prof-login-suggestions");
        if (!chipsBox) return;

        if (!fn && !ln) {
            chipsBox.innerHTML = `<span style="font-size:12.5px; color:var(--text-muted);">Ism va familiya kiritilgach takliflar chiqadi</span>`;
            return;
        }

        const suggestions = await AtestState.suggestLoginsForUser(fn, ln, yr);
        chipsBox.innerHTML = suggestions.map(s => `
            <button type="button" class="login-suggestion-chip" data-login="${this.escapeHtml(s)}">${this.escapeHtml(s)}</button>
        `).join("");

        const loginInp = document.getElementById("prof-edit-login");
        chipsBox.querySelectorAll(".login-suggestion-chip").forEach(chip => {
            chip.addEventListener("click", () => {
                AtestSound.playClick();
                const chosen = chip.getAttribute("data-login");
                if (loginInp && chosen) {
                    loginInp.value = chosen;
                    this.validateLoginFieldRealtime(chosen);
                }
            });
        });
    },

    async validateLoginFieldRealtime(val) {
        const msgEl = document.getElementById("prof-login-check-msg");
        if (!msgEl) return;
        const clean = String(val || "").trim();
        if (!clean) {
            msgEl.textContent = "";
            return;
        }
        const res = await AtestState.checkLoginAvailability(clean);
        msgEl.style.color = res.available ? "var(--success-color)" : "var(--danger-color)";
        msgEl.innerHTML = res.available ? `${AtestIcons.svg("check", 14)} <span>Login bo‘sh</span>` : `${AtestIcons.svg("x", 14)} <span>${this.escapeHtml(res.reason)}</span>`;
    },

    async handleInlineUsernameSave() {
        const inp = document.getElementById("profile-inline-username-input");
        const saveBtn = document.getElementById("profile-inline-username-save-btn");
        const box = document.getElementById("profile-username-inline-editor");
        if (!inp || !saveBtn) return;

        const newVal = inp.value.trim();
        if (!newVal) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, yangi username kiriting!", "warning");
            return;
        }

        saveBtn.disabled = true;
        try {
            await AtestState.updateMyLoginUsername(newVal);
            if (box) box.classList.add("hidden");
            const loginFormInp = document.getElementById("prof-edit-login");
            if (loginFormInp) loginFormInp.value = newVal;
            this.renderHeaderUser();
            this.renderProfile();
            AtestSound.playHappy();
            this.showToast(`Username muvaffaqiyatli "@${newVal}" ga yangilandi!`, "success");
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Username yangilashda xatolik!", "error");
        } finally {
            saveBtn.disabled = false;
        }
    },

    async handleSaveFullProfileForm() {
        const btn = document.getElementById("prof-save-full-btn");
        btn.disabled = true;
        try {
            const payload = {
                first_name: document.getElementById("prof-edit-firstname").value,
                last_name: document.getElementById("prof-edit-lastname").value,
                nickname: document.getElementById("prof-edit-nickname").value,
                institution: document.getElementById("prof-edit-institution").value,
                birth_year: document.getElementById("prof-edit-birthyear").value,
                user_status: document.getElementById("prof-edit-status").value,
                login_username: document.getElementById("prof-edit-login").value,
                password: document.getElementById("prof-edit-password").value
            };

            await AtestState.completeOrUpdateFullProfile(payload);
            this.clearFormDraftPersistence();
            document.getElementById("profile-full-form-card").classList.add("hidden");
            this.renderHeaderUser();
            this.renderNavigationByRole();
            this.renderProfile();
            AtestSound.playHappy();
            this.showToast("Profilingiz to‘liq ro‘yxatdan o‘tkazildi va saqlandi! Endi test yaratishingiz mumkin.", "success");
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message, "error");
        } finally {
            btn.disabled = false;
        }
    },

    async handleProfileAvatarUpload(file) {
        const btn = document.getElementById("profile-avatar-upload-btn");
        if (btn) btn.disabled = true;
        try {
            await AtestState.uploadAndReplaceProfileAvatar(file);
            this.renderHeaderUser();
            this.renderProfile();
            AtestSound.playHappy();
            this.showToast("Profil rasmingiz muvaffaqiyatli yangilandi!", "success");
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Rasmni yuklashda xatolik!", "error");
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async handleProfileAvatarRemove() {
        this.openConfirmModal(
            "Profil rasmini o'chirish",
            "Haqiqatan ham profil rasmingizni o'chirib tashlamoqchimisiz?",
            async () => {
                await AtestState.deleteProfileAvatar();
                this.renderHeaderUser();
                this.renderProfile();
                this.showToast("Profil rasmi o'chirildi", "info");
            }
        );
    },

    promptUserLogout() {
        const u = AtestState.currentUser;
        const name = u ? u.nickname : "Foydalanuvchi";
        this.openConfirmModal(
            "Tizimdan chiqish",
            `Haqiqatan ham "${name}" hisobidan chiqmoqchimisiz?`,
            async () => {
                await AtestState.signOutUser();
                this.onUserSignedOut();
                this.showToast("Tizimdan muvaffaqiyatli chiqdingiz!", "info");
            }
        );
    },

    /* ==========================================================================
       8. ADMIN PANELI: «FOYDALANUVCHILAR TO'G'RISIDA MA'LUMOT», BLOKLASH VA SHIKOYATLAR
       ========================================================================== */
    async renderAdminUsersSection() {
        if (!AtestState.currentUser || AtestState.currentUser.role !== "admin") {
            return;
        }

        const pageSize = ATEST_CONFIG.ADMIN_USERS_PAGE_SIZE || 12;
        const overviewEl = document.getElementById("admin-overview-cards");
        const cardsListEl = document.getElementById("admin-users-cards-list");
        const pageInfo = document.getElementById("admin-pagination-info");
        const prevBtn = document.getElementById("admin-prev-page-btn");
        const nextBtn = document.getElementById("admin-next-page-btn");

        try {
            const data = await AtestState.fetchAdminUsersPaginated(
                this.adminUsersPage,
                pageSize,
                this.adminUsersSearch,
                this.adminUsersSort,
                this.adminUsersFilter
            );

            this.adminUsersTotal = typeof data.filtered_total === "number" ? data.filtered_total : (data.total_users || 0);
            const users = data.users || [];

            if (overviewEl) {
                overviewEl.innerHTML = `
                    <div class="stat-metric-card">
                        <div class="stat-metric-label">${AtestIcons.svg("users-round", 15)} <span>Jami foydalanuvchilar</span></div>
                        <div class="stat-metric-value">${data.total_users || 0} nafar</div>
                    </div>
                    <div class="stat-metric-card">
                        <div class="stat-metric-label">${AtestIcons.svg("circle-check", 15)} <span>To‘liq ro‘yxatdan o‘tgan</span></div>
                        <div class="stat-metric-value">${data.full_registered_users || 0} nafar</div>
                    </div>
                    <div class="stat-metric-card">
                        <div class="stat-metric-label">${AtestIcons.svg("ban", 15)} <span>Bloklangan profillar</span></div>
                        <div class="stat-metric-value" style="color:var(--danger-color);">${data.blocked_users || 0} nafar</div>
                    </div>
                    <div class="stat-metric-card">
                        <div class="stat-metric-label">${AtestIcons.svg("message-square", 15)} <span>O‘qilmagan shikoyatlar</span></div>
                        <div class="stat-metric-value" style="color:var(--warning-color);">${data.unread_appeals || 0} ta</div>
                    </div>
                `;
            }

            if (users.length === 0) {
                cardsListEl.innerHTML = `
                    <div class="glass-card" style="grid-column: 1 / -1; text-align:center; padding:32px; color:var(--text-secondary);">
                        Tanlangan mezon bo‘yicha foydalanuvchilar topilmadi.
                    </div>
                `;
            } else {
                cardsListEl.innerHTML = users.map(u => {
                    const isSelfAdmin = (u.id === AtestState.currentUser.id || u.role === "admin");
                    const createdParts = AtestState.formatDateTimeParts(u.created_at);
                    const lastLoginParts = AtestState.formatDateTimeParts(u.last_login_at);
                    const isFull = (u.registration_status === "full" || Boolean(u.login_username) || u.role === "admin");
                    const unreadCnt = u.unread_appeals_count || 0;
                    const totalAppeals = u.total_appeals_count || 0;

                    return `
                        <article class="admin-user-card ${u.is_blocked ? "is-blocked-card" : ""}">
                            <div>
                                <div class="admin-user-top">
                                    <div class="admin-user-identity">
                                        <div class="admin-user-avatar ${this.getAvatarFrameClass(u)}">
                                            ${u.avatar_url
                                                ? `<img src="${this.escapeHtml(u.avatar_url)}" alt="${this.escapeHtml(u.nickname)}" class="profile-avatar-img">`
                                                : this.escapeHtml((u.nickname || "U").slice(0, 2).toUpperCase())}
                                        </div>
                                        <div>
                                            <div style="font-weight:700; font-size:17px; color:var(--text-primary); display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                                <span>${this.escapeHtml(u.first_name || u.nickname)} ${this.escapeHtml(u.last_name || "")}</span>
                                                ${this.renderCreatorOrFrameBadgeHtml(u)}
                                            </div>
                                            <div style="font-size:13.5px; color:var(--text-secondary);">
                                                Nickname: <strong>${this.escapeHtml(u.nickname)}</strong> • Login: <strong>${this.escapeHtml(u.login_username || "—")}</strong>
                                            </div>
                                        </div>
                                    </div>

                                    <!-- Profil faollik holati: Online / Oxirgi faollik va Blok statusi (10-bo'lim talabi) -->
                                    <div style="display:flex; flex-direction:column; align-items:flex-end; gap:5px;">
                                        ${AtestState.getRelativeLastSeenStatus(u, data.server_now).badgeHtml}
                                        ${u.is_blocked ? `
                                            <span class="meta-badge" style="background:var(--danger-soft); color:var(--danger-color); border-color:#fecaca;">
                                                ${AtestIcons.svg("ban", 13)} <span>Bloklangan</span>
                                            </span>
                                        ` : ``}
                                    </div>
                                </div>

                                <!-- 16 ta ma'lumotlar to'plami (Parol hech qachon ko'rsatilmaydi!) -->
                                <div class="admin-user-meta-grid" style="margin-top:12px;">
                                    <div class="admin-meta-line">
                                        <span>Ta'lim muassasasi / Institut</span>
                                        <strong>${this.escapeHtml(u.institution || "Ko'rsatilmagan")}</strong>
                                    </div>
                                    <div class="admin-meta-line">
                                        <span>Tug‘ilgan yili / Maqomi</span>
                                        <strong>${u.birth_year ? u.birth_year + "-yil" : "—"} • ${this.escapeHtml(u.user_status || "—")}</strong>
                                    </div>
                                    <div class="admin-meta-line">
                                        <span>Ro‘yxatdan o‘tgan sana va vaqt</span>
                                        <strong>${this.escapeHtml(createdParts.date)} • ${this.escapeHtml(createdParts.time)}</strong>
                                    </div>
                                    <div class="admin-meta-line">
                                        <span>Oxirgi faolligi</span>
                                        <strong>${this.escapeHtml(AtestState.getRelativeLastSeenStatus(u, data.server_now).label)} (${this.escapeHtml(lastLoginParts.full)})</strong>
                                    </div>
                                    <div class="admin-meta-line">
                                        <span>Tizimga kirishlar soni</span>
                                        <strong>${u.login_count || 1} marta (${isFull ? "To‘liq" : "Tezkor"})</strong>
                                    </div>
                                    <div class="admin-meta-line">
                                        <span>Qatnashgan / Yaratgan testlari</span>
                                        <strong>${u.participated_tests_count || 0} qatnashgan • ${u.created_quizzes_count || 0} yaratgan</strong>
                                    </div>
                                    <div class="admin-meta-line" style="grid-column: 1 / -1;">
                                        <span>Testlarda to‘plagan natijalari</span>
                                        <strong style="color:var(--accent-primary);">
                                            Jami: ${u.total_score_earned || 0} ball • Yakunlangan: ${u.completed_tests_count || 0} ta • O‘rtacha aniqlik: ${u.avg_accuracy_percent || 0}%
                                        </strong>
                                    </div>
                                    ${u.is_blocked ? `
                                        <div class="admin-meta-line" style="grid-column: 1 / -1; color:var(--danger-color);">
                                            <span>Blok sababi va muddati</span>
                                            <strong>${this.escapeHtml(u.blocked_reason || "—")} (${this.escapeHtml(AtestState.formatDateTimeParts(u.blocked_until).full)} gacha)</strong>
                                        </div>
                                    ` : ``}
                                </div>
                            </div>

                            <div class="admin-user-actions">
                                ${!isSelfAdmin ? `
                                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                                        <button type="button" class="btn btn-secondary btn-xs admin-open-appeals-btn" data-uid="${this.escapeHtml(u.id)}" data-name="${this.escapeHtml(u.nickname)}">
                                            ${AtestIcons.svg("message-square", 14)}
                                            <span>Shikoyatlar (${totalAppeals})</span>
                                            ${unreadCnt > 0 ? `<span class="nav-badge">${unreadCnt} yangi</span>` : ``}
                                        </button>
                                        <button type="button" class="btn btn-secondary btn-xs admin-send-msg-btn" data-uid="${this.escapeHtml(u.id)}" data-name="${this.escapeHtml(u.nickname)}">
                                            ${AtestIcons.svg("mail", 14)}
                                            <span>Xabar yuborish</span>
                                        </button>
                                        <button type="button" class="btn btn-secondary btn-xs admin-gift-frame-btn" data-uid="${this.escapeHtml(u.id)}" data-name="${this.escapeHtml(u.nickname)}" data-frame="${this.escapeHtml(u.special_frame || "none")}">
                                            ${AtestIcons.svg("gift", 14)}
                                            <span>Ramka sovg‘a qilish</span>
                                        </button>
                                    </div>
                                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                                        ${u.is_blocked ? `
                                            <button type="button" class="btn btn-success btn-xs admin-unblock-btn" data-uid="${this.escapeHtml(u.id)}" data-name="${this.escapeHtml(u.nickname)}">
                                                ${AtestIcons.svg("unlock", 14)}
                                                <span>Blokni ochish</span>
                                            </button>
                                        ` : ``}
                                        <button type="button" class="btn btn-danger-outline btn-xs admin-block-btn" data-uid="${this.escapeHtml(u.id)}" data-name="${this.escapeHtml(u.nickname)}">
                                            ${AtestIcons.svg("ban", 14)}
                                            <span>Bloklash</span>
                                        </button>
                                        <button type="button" class="btn btn-danger btn-xs admin-delete-user-btn" data-uid="${this.escapeHtml(u.id)}" data-name="${this.escapeHtml(u.nickname)}">
                                            ${AtestIcons.svg("trash-2", 14)}
                                            <span>Butunlay o‘chirish</span>
                                        </button>
                                    </div>
                                ` : `
                                    <div style="display:flex; align-items:center; justify-content:space-between; width:100%; flex-wrap:wrap; gap:8px;">
                                        <span style="font-size:13px; color:var(--text-secondary);">Platforma Bosh Administratori hisobi</span>
                                        <span class="alimardon-solar-badge">${AtestIcons.svg("shield-check", 13)} <span>ALIMARDON (Asosiy Admin)</span></span>
                                    </div>
                                `}
                            </div>
                        </article>
                    `;
                }).join("");

                cardsListEl.querySelectorAll(".admin-block-btn").forEach(btn => {
                    btn.addEventListener("click", () => {
                        AtestSound.playClick();
                        this.openBlockUserModal(
                            btn.getAttribute("data-uid"),
                            btn.getAttribute("data-name")
                        );
                    });
                });

                cardsListEl.querySelectorAll(".admin-unblock-btn").forEach(btn => {
                    btn.addEventListener("click", () => {
                        AtestSound.playClick();
                        const uid = btn.getAttribute("data-uid");
                        const name = btn.getAttribute("data-name");
                        this.openConfirmModal(
                            "Blokni muddatidan oldin bekor qilish",
                            `"${name}" foydalanuvchisini blokdan chiqarishni tasdiqlaysizmi?`,
                            async () => {
                                await AtestState.adminUnblockUserOnServer(uid);
                                this.renderAdminUsersSection();
                                this.showToast(`${name} blokdan chiqarildi!`, "success");
                            }
                        );
                    });
                });

                cardsListEl.querySelectorAll(".admin-delete-user-btn").forEach(btn => {
                    btn.addEventListener("click", () => {
                        AtestSound.playClick();
                        const uid = btn.getAttribute("data-uid");
                        const name = btn.getAttribute("data-name");
                        this.openConfirmModal(
                            `Foydalanuvchini o‘chirish (${name})`,
                            "Ushbu foydalanuvchining barcha ma'lumotlari butunlay o‘chiriladi. Bu amalni qaytarib bo‘lmaydi. Davom etishni xohlaysizmi?",
                            async () => {
                                try {
                                    await AtestState.adminDeleteUserCompletely(uid);
                                    await this.renderAdminUsersSection();
                                    this.showToast(`"${name}" va uning barcha ma'lumotlari bazadan butunlay o‘chirildi!`, "success");
                                } catch (err) {
                                    AtestSound.playWrongAnswer();
                                    this.showToast(err.message || "Foydalanuvchini o‘chirishda xatolik!", "error");
                                }
                            }
                        );
                    });
                });

                cardsListEl.querySelectorAll(".admin-open-appeals-btn").forEach(btn => {
                    btn.addEventListener("click", () => {
                        AtestSound.playClick();
                        this.openAdminUserAppealsModal(
                            btn.getAttribute("data-uid"),
                            btn.getAttribute("data-name")
                        );
                    });
                });

                cardsListEl.querySelectorAll(".admin-send-msg-btn").forEach(btn => {
                    btn.addEventListener("click", () => {
                        AtestSound.playClick();
                        this.openAdminSendMessageModal(
                            btn.getAttribute("data-uid"),
                            btn.getAttribute("data-name")
                        );
                    });
                });

                cardsListEl.querySelectorAll(".admin-gift-frame-btn").forEach(btn => {
                    btn.addEventListener("click", () => {
                        AtestSound.playClick();
                        this.openAdminGiftFrameModal(
                            btn.getAttribute("data-uid"),
                            btn.getAttribute("data-name"),
                            btn.getAttribute("data-frame")
                        );
                    });
                });
            }

            const maxPage = Math.max(1, Math.ceil(this.adminUsersTotal / pageSize));
            if (pageInfo) {
                pageInfo.textContent = `Sahifa: ${this.adminUsersPage} / ${maxPage} (Jami: ${this.adminUsersTotal} ta foydalanuvchi)`;
            }
            if (prevBtn) prevBtn.disabled = this.adminUsersPage <= 1;
            if (nextBtn) nextBtn.disabled = this.adminUsersPage >= maxPage;
        } catch (err) {
            this.showToast(err.message, "error");
        }
    },

    openBlockUserModal(userId, userName) {
        this.pendingBlockTargetUser = { id: userId, name: userName };
        document.getElementById("block-target-user-label").innerHTML =
            `Tanlangan foydalanuvchi: <strong>${this.escapeHtml(userName)}</strong>`;
        document.getElementById("block-reason-input").value = "";
        const slider = document.getElementById("block-duration-slider");
        if (slider) slider.value = 2; // 2 soat default
        this.updateBlockSliderLabel(2);
        document.getElementById("block-user-modal").classList.remove("hidden");
        document.getElementById("block-reason-input").focus();
    },

    updateBlockSliderLabel(stepIdx) {
        const safeIdx = Math.min(BLOCK_DURATION_STEPS.length - 1, Math.max(0, stepIdx || 0));
        const item = BLOCK_DURATION_STEPS[safeIdx];
        const disp = document.getElementById("block-duration-display");
        if (disp && item) {
            disp.textContent = item.label;
        }
        document.querySelectorAll(".block-dur-preset").forEach(chip => {
            chip.classList.toggle("active", parseInt(chip.getAttribute("data-step"), 10) === safeIdx);
        });
    },

    async handleAdminConfirmBlockUser() {
        if (!this.pendingBlockTargetUser) return;
        const reason = document.getElementById("block-reason-input").value.trim();
        const stepIdx = parseInt(document.getElementById("block-duration-slider").value, 10) || 0;
        const stepObj = BLOCK_DURATION_STEPS[stepIdx] || BLOCK_DURATION_STEPS[0];

        if (!reason) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, bloklash sababini kiriting!", "warning");
            return;
        }

        const btn = document.getElementById("confirm-block-user-btn");
        btn.disabled = true;
        try {
            await AtestState.adminBlockUserOnServer(
                this.pendingBlockTargetUser.id,
                reason,
                stepObj.minutes
            );
            document.getElementById("block-user-modal").classList.add("hidden");
            AtestSound.playHappy();
            this.showToast(
                `${this.pendingBlockTargetUser.name} ${stepObj.label} muddatga bloklandi!`,
                "success"
            );
            this.renderAdminUsersSection();
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message, "error");
        } finally {
            btn.disabled = false;
        }
    },

    async openAdminUserAppealsModal(userId, userName) {
        const modal = document.getElementById("admin-appeals-modal");
        const titleEl = document.getElementById("admin-appeals-modal-title");
        const bodyEl = document.getElementById("admin-appeals-modal-body");

        titleEl.innerHTML = `${AtestIcons.svg("mail", 20)} <span>${this.escapeHtml(userName)} — Shikoyat va Murojaatlar</span>`;
        bodyEl.innerHTML = `<div style="padding:18px; text-align:center;">Yuklanmoqda...</div>`;
        modal.classList.remove("hidden");

        const appeals = await AtestState.adminFetchUserAppeals(userId);
        this.renderNavigationByRole();
        this.renderAdminUsersSection();

        if (!appeals || appeals.length === 0) {
            bodyEl.innerHTML = `
                <div style="padding:24px; text-align:center; color:var(--text-secondary);">
                    Ushbu foydalanuvchidan hozircha hech qanday shikoyat kelib tushmagan.
                </div>
            `;
            return;
        }

        bodyEl.innerHTML = appeals.map(a => `
            <div class="glass-card" style="padding:16px; margin-bottom:12px;">
                <div style="font-size:12.5px; color:var(--text-secondary); margin-bottom:4px;">
                    Yuborilgan vaqt: ${this.escapeHtml(AtestState.formatDateTimeParts(a.created_at).full)}
                </div>
                <div style="font-weight:700; font-size:15.5px; margin-bottom:10px; padding:10px; background:var(--bg-secondary); border-radius:10px;">
                    ${this.escapeHtml(a.appeal_text)}
                </div>
                <div class="form-group" style="margin-bottom:8px;">
                    <label class="form-label" style="font-size:13.5px;">Foydalanuvchiga javobingiz (Foydalanuvchi shaxsiy profilida ko‘rinadi):</label>
                    <textarea class="form-input admin-reply-textarea" data-id="${this.escapeHtml(a.id)}" rows="2" placeholder="Javob matnini yozing...">${this.escapeHtml(a.admin_reply || "")}</textarea>
                </div>
                <div style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap;">
                    <button type="button" class="btn btn-primary btn-xs admin-send-reply-btn" data-id="${this.escapeHtml(a.id)}" data-unblock="0">
                        <span>Javobni yuborish</span>
                    </button>
                    <button type="button" class="btn btn-success btn-xs admin-send-reply-btn" data-id="${this.escapeHtml(a.id)}" data-unblock="1">
                        <span>Javob yuborish va Blokdan chiqarish</span>
                    </button>
                </div>
            </div>
        `).join("");

        bodyEl.querySelectorAll(".admin-send-reply-btn").forEach(btn => {
            btn.addEventListener("click", async () => {
                const appealId = btn.getAttribute("data-id");
                const alsoUnblock = btn.getAttribute("data-unblock") === "1";
                const ta = bodyEl.querySelector(`.admin-reply-textarea[data-id="${appealId}"]`);
                const replyVal = ta ? ta.value.trim() : "";
                if (!replyVal) {
                    AtestSound.playWrongAnswer();
                    this.showToast("Iltimos, javob matnini yozing!", "warning");
                    return;
                }
                btn.disabled = true;
                try {
                    await AtestState.adminReplyToUserAppeal(appealId, replyVal, alsoUnblock);
                    AtestSound.playHappy();
                    this.showToast(
                        alsoUnblock
                            ? "Javob yuborildi va foydalanuvchi blokdan chiqarildi!"
                            : "Javob foydalanuvchi profiliga yuborildi!",
                        "success"
                    );
                    modal.classList.add("hidden");
                    this.renderAdminUsersSection();
                } catch (err) {
                    AtestSound.playWrongAnswer();
                    this.showToast(err.message, "error");
                } finally {
                    btn.disabled = false;
                }
            });
        });
    },

    /* ==========================================================================
       9. ADMIN REKLAMA VA REKLAMALAR TARIXI BO'LIMLARI (7, 8, 9-BO'LIM TALABLARI)
       ========================================================================== */
    updateAdDurationSliderUI(days) {
        const safeDays = Math.min(30, Math.max(1, days || 7));
        const label = document.getElementById("ad-duration-label");
        if (label) {
            label.textContent = safeDays === 30 ? "1 oy (30 kun)" : `${safeDays} kun`;
        }
        document.querySelectorAll(".ad-dur-preset").forEach(chip => {
            chip.classList.toggle("active", parseInt(chip.getAttribute("data-days"), 10) === safeDays);
        });
    },

    async handleAdImageSelected(fileOrBlob) {
        try {
            const optimized = await AtestState.optimizeImageFile(
                fileOrBlob,
                ATEST_CONFIG.AD_IMAGE_MAX_DIMENSION || 1200,
                ATEST_CONFIG.AD_IMAGE_QUALITY || 0.82
            );
            this.pendingAdImageBlob = optimized.blob;
            const previewBox = document.getElementById("ad-image-preview-box");
            const previewImg = document.getElementById("ad-image-preview-img");
            if (previewBox && previewImg) {
                previewImg.src = optimized.dataUrl;
                previewBox.classList.remove("hidden");
            }
            AtestSound.playClick();
            this.showToast("Reklama rasmi yuklandi va hajmi optimallashtirildi!", "success");
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message, "error");
        }
    },

    async handleAdPasteFromClipboardButton() {
        if (navigator.clipboard && navigator.clipboard.read) {
            try {
                const items = await navigator.clipboard.read();
                for (const item of items) {
                    const imgType = item.types.find(t => t.startsWith("image/"));
                    if (imgType) {
                        const blob = await item.getType(imgType);
                        await this.handleAdImageSelected(blob);
                        return;
                    }
                }
                this.showToast("Buferda (Clipboard) rasm topilmadi. Rasmni nusxalab Ctrl+V bosing.", "warning");
            } catch (e) {
                this.showToast("Rasmni joylashtirish uchun klaviaturada Ctrl+V (yoki Cmd+V) tugmasini bosing!", "info");
                document.getElementById("ad-drop-paste-zone").focus();
            }
        } else {
            this.showToast("Rasmni joylashtirish uchun klaviaturada Ctrl+V tugmasini bosing!", "info");
            document.getElementById("ad-drop-paste-zone").focus();
        }
    },

    resetAdCreateForm() {
        this.pendingAdImageBlob = null;
        this.pendingAdExistingImageUrl = null;
        this.pendingAdExistingStoragePath = null;
        document.getElementById("ad-edit-id").value = "";
        document.getElementById("ad-title-input").value = "";
        document.getElementById("ad-content-input").value = "";
        document.getElementById("ad-link-input").value = "";
        document.getElementById("ad-duration-slider").value = 7;
        this.updateAdDurationSliderUI(7);
        document.getElementById("ad-image-preview-box").classList.add("hidden");
        document.getElementById("ad-image-preview-img").src = "";
        document.getElementById("ad-form-page-title").textContent = "Yangi Reklama va E'lon Joylashtirish";
        document.getElementById("ad-save-submit-label").textContent = "Saqlash va Reklamani Faollashtirish";
        document.getElementById("ad-cancel-edit-btn").classList.add("hidden");
    },

    openEditAdInForm(ad) {
        if (!ad) return;
        this.pendingAdImageBlob = null;
        this.pendingAdExistingImageUrl = ad.image_url || null;
        this.pendingAdExistingStoragePath = ad.storage_path || null;

        document.getElementById("ad-edit-id").value = ad.id;
        document.getElementById("ad-title-input").value = ad.title || "";
        document.getElementById("ad-content-input").value = ad.content_text || "";
        document.getElementById("ad-link-input").value = ad.link_url || "";
        const days = ad.duration_days || 7;
        document.getElementById("ad-duration-slider").value = days;
        this.updateAdDurationSliderUI(days);

        const previewBox = document.getElementById("ad-image-preview-box");
        const previewImg = document.getElementById("ad-image-preview-img");
        if (ad.image_url) {
            previewImg.src = ad.image_url;
            previewBox.classList.remove("hidden");
        } else {
            previewImg.src = "";
            previewBox.classList.add("hidden");
        }

        document.getElementById("ad-form-page-title").textContent = "Reklamani Tahrirlash";
        document.getElementById("ad-save-submit-label").textContent = "O‘zgarishlarni Saqlash";
        document.getElementById("ad-cancel-edit-btn").classList.remove("hidden");
        this.switchTab("ads-create");
    },

    async handleSaveAdvertisement() {
        if (this.isSavingAd) return;
        const editId = document.getElementById("ad-edit-id").value.trim() || null;
        const title = document.getElementById("ad-title-input").value.trim();
        const content = document.getElementById("ad-content-input").value.trim();
        const link = document.getElementById("ad-link-input").value.trim();
        const days = parseInt(document.getElementById("ad-duration-slider").value, 10) || 7;

        if (!title) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, reklama sarlavhasini kiriting!", "warning");
            return;
        }
        if (!content) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, reklama matnini kiriting!", "warning");
            return;
        }

        this.isSavingAd = true;
        const btn = document.getElementById("ad-save-submit-btn");
        btn.disabled = true;

        try {
            await AtestState.adminSaveOrUpdateAdvertisement({
                id: editId,
                title,
                content_text: content,
                link_url: link,
                duration_days: days,
                is_active: true,
                existing_image_url: this.pendingAdExistingImageUrl,
                existing_storage_path: this.pendingAdExistingStoragePath
            }, this.pendingAdImageBlob);

            this.resetAdCreateForm();
            this.renderHomeAdBanner();
            AtestSound.playHappy();
            this.showToast(
                editId
                    ? "Reklama ma'lumotlari barcha foydalanuvchilar uchun yangilandi!"
                    : "Reklama faollashtirildi va barcha foydalanuvchilar uchun Menyu bo‘limiga joylashtirildi!",
                "success"
            );
            this.switchTab("ads-history");
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message, "error");
        } finally {
            this.isSavingAd = false;
            btn.disabled = false;
        }
    },

    async renderAdsHistorySection() {
        if (!AtestState.currentUser || AtestState.currentUser.role !== "admin") return;

        const activeContainer = document.getElementById("ads-active-history-list");
        const expiredContainer = document.getElementById("ads-expired-history-list");

        const allAds = await AtestState.adminFetchAllAdvertisements();
        const nowMs = Date.now();

        // Lokal arxiv bilan birlashtirish (Admin qurilmasida o'chirilgan va muddati tugagan reklamalar tarixi saqlanadi)
        const mergedMap = new Map();
        (AtestState.localAdsArchive || []).forEach(arch => {
            if (arch && arch.id) mergedMap.set(arch.id, { ...arch });
        });
        allAds.forEach(liveAd => {
            if (liveAd && liveAd.id) {
                mergedMap.set(liveAd.id, { ...liveAd, archive_status: new Date(liveAd.expires_at).getTime() <= nowMs ? "expired" : (liveAd.is_active ? "active" : "paused") });
            }
        });
        const combinedAds = Array.from(mergedMap.values()).sort(
            (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
        );

        const currentAds = combinedAds.filter(a => a.archive_status !== "deleted" && new Date(a.expires_at).getTime() > nowMs);
        const expiredAds = combinedAds.filter(a => a.archive_status === "deleted" || new Date(a.expires_at).getTime() <= nowMs);

        const renderAdCard = (ad, isExpired) => {
            const createdStr = AtestState.formatDateTimeParts(ad.created_at).full;
            const expiresStr = AtestState.formatDateTimeParts(ad.expires_at).full;
            const isDeletedArchive = ad.archive_status === "deleted";
            const statusBadge = isDeletedArchive
                ? `<span class="meta-badge" style="background:var(--danger-soft); color:var(--danger-color);">${AtestIcons.svg("trash-2", 14)} <span>O‘chirilgan (Lokal tarixda)</span></span>`
                : (isExpired
                    ? `<span class="meta-badge" style="color:var(--danger-color);">${AtestIcons.svg("clock", 14)} <span>Muddati tugagan</span></span>`
                    : (ad.is_active
                        ? `<span class="meta-badge" style="background:var(--success-soft); color:var(--success-color);">${AtestIcons.svg("circle-check", 14)} <span>Faol (Foydalanuvchilarda ko‘rinmoqda)</span></span>`
                        : `<span class="meta-badge" style="background:var(--warning-soft); color:var(--warning-color);">${AtestIcons.svg("pause", 14)} <span>Vaqtincha o‘chirilgan</span></span>`));

            return `
                <article class="glass-card" style="padding:18px; display:flex; flex-direction:column; justify-content:space-between; gap:14px;">
                    <div>
                        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
                            ${statusBadge}
                            <span style="font-size:12.5px; color:var(--text-secondary);">Muddati: ${ad.duration_days || 7} kun</span>
                        </div>
                        ${ad.image_url ? `
                            <div style="margin-bottom:10px; border-radius:10px; overflow:hidden; max-height:160px; border:1px solid var(--border-color);">
                                <img src="${this.escapeHtml(ad.image_url)}" alt="${this.escapeHtml(ad.title)}" style="width:100%; height:160px; object-fit:cover; display:block;">
                            </div>
                        ` : ``}
                        <h4 style="font-size:18px; font-weight:700; margin-bottom:4px;">${this.escapeHtml(ad.title)}</h4>
                        <p style="font-size:14.5px; color:var(--text-secondary); margin-bottom:8px; white-space:pre-line;">${this.escapeHtml(ad.content_text)}</p>
                        ${ad.link_url ? `
                            <div style="font-size:13.5px; margin-bottom:8px;">
                                Havola: <a href="${this.escapeHtml(ad.link_url)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent-primary); font-weight:700;">${this.escapeHtml(ad.link_url)}</a>
                            </div>
                        ` : ``}
                        <div style="font-size:12.5px; color:var(--text-muted);">
                            Joylashtirilgan: ${this.escapeHtml(createdStr)}<br>
                            Tugash sanasi: ${this.escapeHtml(expiresStr)}
                        </div>
                    </div>

                    <div style="display:flex; gap:8px; flex-wrap:wrap; padding-top:10px; border-top:1px solid var(--border-color);">
                        <button type="button" class="btn btn-secondary btn-xs ad-edit-btn" data-id="${this.escapeHtml(ad.id)}">
                            ${AtestIcons.svg("pencil", 14)}
                            <span>Tahrirlash</span>
                        </button>
                        <button type="button" class="btn btn-secondary btn-xs ad-toggle-btn" data-id="${this.escapeHtml(ad.id)}">
                            ${ad.is_active && !isExpired ? `${AtestIcons.svg("pause", 14)} <span>Vaqtincha o‘chirish</span>` : `${AtestIcons.svg("play", 14)} <span>Yoqish</span>`}
                        </button>
                        <button type="button" class="btn btn-danger-outline btn-xs ad-delete-btn" data-id="${this.escapeHtml(ad.id)}">
                            ${AtestIcons.svg("trash-2", 14)}
                            <span>O‘chirish</span>
                        </button>
                    </div>
                </article>
            `;
        };

        activeContainer.innerHTML = currentAds.length > 0
            ? currentAds.map(a => renderAdCard(a, false)).join("")
            : `<div class="glass-card" style="grid-column:1/-1; text-align:center; padding:24px; color:var(--text-secondary);">Hozirda faol reklamalar mavjud emas.</div>`;

        expiredContainer.innerHTML = expiredAds.length > 0
            ? expiredAds.map(a => renderAdCard(a, true)).join("")
            : `<div class="glass-card" style="grid-column:1/-1; text-align:center; padding:20px; color:var(--text-secondary);">Muddati tugagan reklamalar yo‘q.</div>`;

        document.querySelectorAll(".ad-edit-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                AtestSound.playClick();
                const target = AtestState.advertisements.find(x => x.id === btn.getAttribute("data-id"));
                if (target) this.openEditAdInForm(target);
            });
        });

        document.querySelectorAll(".ad-toggle-btn").forEach(btn => {
            btn.addEventListener("click", async () => {
                AtestSound.playClick();
                const target = AtestState.advertisements.find(x => x.id === btn.getAttribute("data-id"));
                if (!target) return;
                const nextState = !target.is_active;
                await AtestState.adminSaveOrUpdateAdvertisement({
                    id: target.id,
                    title: target.title,
                    content_text: target.content_text,
                    link_url: target.link_url,
                    duration_days: target.duration_days || 7,
                    is_active: nextState,
                    existing_image_url: target.image_url,
                    existing_storage_path: target.storage_path
                }, null);
                this.renderHomeAdBanner();
                this.renderAdsHistorySection();
                this.showToast(
                    nextState ? "Reklama qayta faollashtirildi!" : "Reklama vaqtincha o‘chirib qo‘yildi!",
                    "info"
                );
            });
        });

        document.querySelectorAll(".ad-delete-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                AtestSound.playClick();
                const id = btn.getAttribute("data-id");
                const target = AtestState.advertisements.find(x => x.id === id);
                this.openConfirmModal(
                    "Reklamani o‘chirish",
                    `"${target ? target.title : "Reklama"}" e'lonini va uning serverdagi rasmini butunlay o‘chirmoqchimisiz?`,
                    async () => {
                        await AtestState.adminDeleteAdvertisementById(id);
                        this.renderHomeAdBanner();
                        this.renderAdsHistorySection();
                        this.showToast("Reklama va uning rasmi serverdan o‘chirildi!", "success");
                    }
                );
            });
        });
    },

    async handleCleanExpiredAds() {
        const count = await AtestState.adminCleanExpiredAdvertisements();
        this.renderAdsHistorySection();
        this.showToast(
            count > 0
                ? `${count} ta muddati tugagan reklama va rasmlar tozalandi!`
                : "Tozalanadigan muddati tugagan reklamalar yo‘q.",
            "info"
        );
    },

    /* ==========================================================================
       10. DEVELOPER / TIZIM DIAGNOSTIKASI BO'LIMI
       ========================================================================== */
    async renderDeveloperSection() {
        if (!AtestState.currentUser || !["developer", "admin"].includes(AtestState.currentUser.role)) {
            return;
        }
        const cardsEl = document.getElementById("dev-telemetry-cards");
        const roomsBox = document.getElementById("dev-active-rooms-box");

        if (cardsEl) {
            cardsEl.innerHTML = `
                <div class="stat-metric-card">
                    <div class="stat-metric-label"><span>Supabase Aloqasi</span></div>
                    <div class="stat-metric-value" style="color:var(--success-color);">
                        ${AtestState.isOnlineNetwork ? "Online" : "Offline Cache"}
                    </div>
                </div>
                <div class="stat-metric-card">
                    <div class="stat-metric-label"><span>Jami Foydalanuvchilar</span></div>
                    <div class="stat-metric-value">${AtestState.registeredUsers.length}</div>
                </div>
                <div class="stat-metric-card">
                    <div class="stat-metric-label"><span>Jami Testlar</span></div>
                    <div class="stat-metric-value">${AtestState.quizzes.length} ta</div>
                </div>
                <div class="stat-metric-card">
                    <div class="stat-metric-label"><span>Faol Reklama</span></div>
                    <div class="stat-metric-value">${AtestState.activeHomeAd ? "Mavjud" : "Yo‘q"}</div>
                </div>
            `;
        }
        if (roomsBox) {
            roomsBox.innerHTML = AtestState.activeRoom
                ? `<div class="participant-pill">PIN: <strong>${this.escapeHtml(AtestState.activeRoom.pin_code)}</strong> — ${this.escapeHtml(AtestState.activeRoom.quiz_title)}</div>`
                : `<div style="color:var(--text-secondary); padding:14px;">Hozirda faol online xona yo‘q.</div>`;
        }
    },

    /* ==========================================================================
       11. ATEST v5.0 MODULLARI:
           - Yaratuvchi ALIMARDON 3D Quyoshli Nishoni va Sovg'a Ramkalar
           - Do'stlar Tizimi (Qidirish, Taklif Yuborish, Qabul/Rad etish, O'chirish)
           - Online Testga Do'stlarni Taklif Qilish (PIN kiritmasdan kirish)
           - Chap Yuqori 3D Suzuvchi Bildirishnoma (7 soniya) va Bildirishnomalar Menyusi
           - Admin Shaxsiy Xabar Yuborish va Maxsus Profil Ramkasi Sovg'a Qilish
       ========================================================================== */
    bindV5FeaturesEvents() {
        // Bildirishnomalar menyusi (Headerdagi kristal belgi)
        const notifBtn = document.getElementById("header-notifications-btn");
        if (notifBtn) {
            notifBtn.addEventListener("click", () => {
                AtestSound.playClick();
                if (!AtestState.currentUser) {
                    this.showOnboardingScreen();
                    return;
                }
                this.openNotificationsModal();
            });
        }

        const closeNotifBtn = document.getElementById("close-notifications-modal-btn");
        if (closeNotifBtn) {
            closeNotifBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("notifications-modal").classList.add("hidden");
            });
        }

        const markAllReadBtn = document.getElementById("mark-all-notifs-read-btn");
        if (markAllReadBtn) {
            markAllReadBtn.addEventListener("click", async () => {
                AtestSound.playClick();
                await AtestState.markNotificationsAsRead(null);
                this.renderHeaderNotificationBadge();
                this.renderNotificationsModalList();
                this.showToast("Barcha bildirishnomalar o‘qilgan deb belgilandi", "info");
            });
        }

        document.querySelectorAll(".notif-filter-chip").forEach(chip => {
            chip.addEventListener("click", () => {
                AtestSound.playClick();
                this.activeNotifFilter = chip.getAttribute("data-notif-filter") || "all";
                document.querySelectorAll(".notif-filter-chip").forEach(c => {
                    c.classList.toggle("active", c.getAttribute("data-notif-filter") === this.activeNotifFilter);
                });
                this.renderNotificationsModalList();
            });
        });

        // Do'st qo'shish modali
        const openAddFriendBtn = document.getElementById("open-add-friend-modal-btn");
        if (openAddFriendBtn) {
            openAddFriendBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.openAddFriendModal();
            });
        }

        const closeAddFriendBtn = document.getElementById("close-add-friend-modal-btn");
        if (closeAddFriendBtn) {
            closeAddFriendBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("add-friend-modal").classList.add("hidden");
            });
        }

        const friendSearchBtn = document.getElementById("friend-search-submit-btn");
        const friendSearchInp = document.getElementById("friend-search-input");
        if (friendSearchBtn) {
            friendSearchBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.performFriendNicknameSearch();
            });
        }
        if (friendSearchInp) {
            friendSearchInp.addEventListener("input", () => {
                this.performFriendNicknameSearch();
            });
            friendSearchInp.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    this.performFriendNicknameSearch();
                }
            });
        }

        // Ochiq foydalanuvchi profili modali
        const closePubProfBtn = document.getElementById("close-public-profile-modal-btn");
        if (closePubProfBtn) {
            closePubProfBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("user-public-profile-modal").classList.add("hidden");
            });
        }

        // Online Lobbyda Do'stlarni Taklif Qilish
        const lobbyInviteBtn = document.getElementById("lobby-invite-friends-btn");
        if (lobbyInviteBtn) {
            lobbyInviteBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.openInviteFriendsToRoomModal();
            });
        }

        const closeInviteFriendsBtn = document.getElementById("close-invite-friends-modal-btn");
        if (closeInviteFriendsBtn) {
            closeInviteFriendsBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("invite-friends-modal").classList.add("hidden");
            });
        }

        // Admin shaxsiy xabar yuborish modali
        const closeAdminMsgBtn = document.getElementById("close-admin-send-msg-modal-btn");
        if (closeAdminMsgBtn) {
            closeAdminMsgBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("admin-send-message-modal").classList.add("hidden");
            });
        }

        const confirmAdminMsgBtn = document.getElementById("confirm-admin-send-msg-btn");
        if (confirmAdminMsgBtn) {
            confirmAdminMsgBtn.addEventListener("click", () => {
                this.handleConfirmAdminSendMessage();
            });
        }

        // Admin maxsus profil ramkasi sovg'a qilish modali
        const closeAdminGiftBtn = document.getElementById("close-admin-gift-frame-modal-btn");
        if (closeAdminGiftBtn) {
            closeAdminGiftBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("admin-gift-frame-modal").classList.add("hidden");
            });
        }

        // v7.0: 1. Jonli Reyting Backdrop bosilganda yopish
        const lbBackdrop = document.getElementById("leaderboard-drawer-backdrop");
        if (lbBackdrop) {
            lbBackdrop.addEventListener("click", () => {
                AtestSound.playClick();
                this.toggleLeaderboardDrawer(false);
            });
        }

        // v7.0: 2. Barcha bildirishnomalarni o'chirish tugmasi (7.4-bo'lim)
        const deleteAllNotifsBtn = document.getElementById("delete-all-notifs-btn");
        if (deleteAllNotifsBtn) {
            deleteAllNotifsBtn.addEventListener("click", () => {
                AtestSound.playClick();
                if (!AtestState.notifications || AtestState.notifications.length === 0) {
                    this.showToast("O‘chirish uchun bildirishnomalar mavjud emas", "info");
                    return;
                }
                this.openConfirmModal(
                    "Barcha bildirishnomalarni o‘chirish",
                    "Haqiqatan ham o‘zingizga tegishli barcha bildirishnomalarni butunlay o‘chirmoqchimisiz?",
                    async () => {
                        await AtestState.deleteAllMyNotifications();
                        this.renderHeaderNotificationBadge();
                        this.renderNotificationsModalList();
                        this.showToast("Barcha bildirishnomalaringiz o‘chirildi!", "success");
                    }
                );
            });
        }

        // v7.0: 3. Creator ichida savol matni va test nomi o'zgarganda avto-saqlash
        const creatorTextarea = document.getElementById("creator-question-textarea");
        if (creatorTextarea) {
            creatorTextarea.addEventListener("input", () => {
                const q = this.editorQuestions[this.editorCurrentIndex];
                if (q) {
                    q.question_text = creatorTextarea.value;
                    this.triggerCreatorAutoSave(false);
                }
            });
        }
        const creatorInlineTitle = document.getElementById("creator-inline-title-input");
        if (creatorInlineTitle) {
            creatorInlineTitle.addEventListener("input", () => {
                this.editorTitle = creatorInlineTitle.value;
                this.triggerCreatorAutoSave(false);
            });
        }
        const jumpNextErrBtn = document.getElementById("creator-jump-next-error-btn");
        if (jumpNextErrBtn) {
            jumpNextErrBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.saveCurrentEditorQuestionInputs();
                const nextIdx = this.editorQuestions.findIndex((q, i) => i > this.editorCurrentIndex && q.has_error);
                const firstIdx = this.editorQuestions.findIndex(q => q.has_error);
                const target = nextIdx !== -1 ? nextIdx : firstIdx;
                if (target !== -1) {
                    this.editorCurrentIndex = target;
                    this.renderCreator();
                }
            });
        }

        // v7.0: 4. Qoralama (Draft) davom ettirish yoki bekor qilish modali tugmalari (4.2-bo'lim)
        const draftContinueBtn = document.getElementById("draft-resume-continue-btn");
        if (draftContinueBtn) {
            draftContinueBtn.addEventListener("click", async () => {
                AtestSound.playClick();
                if (!AtestState.currentUser) return;
                const drafts = await AtestStorage.getUserCreatorDrafts(AtestState.currentUser.id);
                const chosen = drafts.find(d => d.draft_id === this.selectedDraftIdForResume) || drafts[0];
                if (chosen) {
                    this.restoreCreatorFromDraft(chosen);
                }
            });
        }

        const draftDiscardBtn = document.getElementById("draft-resume-discard-btn");
        if (draftDiscardBtn) {
            draftDiscardBtn.addEventListener("click", async () => {
                AtestSound.playClick();
                if (!AtestState.currentUser) return;
                const drafts = await AtestStorage.getUserCreatorDrafts(AtestState.currentUser.id);
                const chosen = drafts.find(d => d.draft_id === this.selectedDraftIdForResume) || drafts[0];
                if (!chosen) return;
                document.getElementById("draft-resume-modal").classList.add("hidden");
                this.openConfirmModal(
                    "Qoralamani bekor qilishni tasdiqlang",
                    `Haqiqatan ham "${chosen.title || "Nomsiz qoralama"}" (${(chosen.questions || []).length} ta savol) qoralamasini butunlay o‘chirib bekor qilmoqchimisiz?`,
                    async () => {
                        await AtestStorage.deleteCreatorDraft(chosen.draft_id);
                        this.showToast("Qoralama o‘chirildi", "info");
                        this.openCreatorNew(true);
                    }
                );
            });
        }

        const draftFreshBtn = document.getElementById("draft-resume-start-fresh-btn");
        if (draftFreshBtn) {
            draftFreshBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("draft-resume-modal").classList.add("hidden");
                this.editorDraftId = "draft_" + (AtestState.currentUser ? AtestState.currentUser.id : "guest") + "_" + Date.now();
                this.editorQuizId = null;
                this.editorTitle = "";
                this.editorTime = 20;
                this.editorShuffleQ = false;
                this.editorShuffleO = false;
                this.editorSyncOnline = true;
                this.editorQuestions = [this.createBlankQuestion()];
                this.editorCurrentIndex = 0;
                this.switchTab("create");
            });
        }

        // v7.0 & v9.2: 5. Solo Testni davom ettirish yoki bekor qilish modali tugmalari (4.3-bo'lim)
        const soloResumeContBtn = document.getElementById("solo-resume-continue-btn");
        if (soloResumeContBtn) {
            soloResumeContBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("solo-resume-modal").classList.add("hidden");
                if (this.currentTab === "solo-play" && this.isSoloPaused) {
                    this.resumeSoloQuizFromPause();
                } else if (this._pendingSoloResumeSession) {
                    this.resumeSavedSoloSession(this._pendingSoloResumeSession);
                }
            });
        }

        const soloResumeCancelBtn = document.getElementById("solo-resume-cancel-btn");
        if (soloResumeCancelBtn) {
            soloResumeCancelBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("solo-resume-modal").classList.add("hidden");
                if (this.currentTab === "solo-play") {
                    this.promptCancelPausedSoloQuiz();
                    return;
                }
                this.openConfirmModal(
                    "Testni bekor qilish",
                    "Avvalgi davom ettirilmagan test jarayonini bekor qilib, yangidan boshlashni tasdiqlaysizmi?",
                    async () => {
                        if (AtestState.currentUser) {
                            await AtestStorage.clearSoloSession(AtestState.currentUser.id);
                        }
                        if (this._pendingSoloFallbackQuizId) {
                            this.startSoloQuiz(this._pendingSoloFallbackQuizId, true);
                        } else {
                            this.renderHomeResumeBanners();
                        }
                    }
                );
            });
        }

        // v7.0: 6. Fayldan Test Import Qilish (.TXT, .DOCX, .PDF — 8-bo'lim)
        ["home-file-import-btn", "sidebar-file-import-btn", "creator-open-import-btn"].forEach(btnId => {
            const el = document.getElementById(btnId);
            if (el) {
                el.addEventListener("click", (e) => {
                    e.stopPropagation();
                    AtestSound.playClick();
                    this.closeMobileSidebar();
                    this.openFileImportModal();
                });
            }
        });

        const closeImportModalBtn = document.getElementById("close-file-import-modal-btn");
        if (closeImportModalBtn) {
            closeImportModalBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("file-import-modal").classList.add("hidden");
            });
        }

        const importChooseBtn = document.getElementById("import-choose-file-btn");
        const importFileInp = document.getElementById("import-file-input");
        const importDropZone = document.getElementById("import-drop-zone");

        if (importChooseBtn && importFileInp) {
            importChooseBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                AtestSound.playClick();
                importFileInp.click();
            });
            importFileInp.addEventListener("change", (e) => {
                const file = e.target.files && e.target.files[0];
                if (file) {
                    this.handleImportFileSelected(file);
                }
                importFileInp.value = "";
            });
        }

        if (importDropZone && importFileInp) {
            importDropZone.addEventListener("click", (e) => {
                if (e.target.closest("#import-choose-file-btn")) return;
                importFileInp.click();
            });
            importDropZone.addEventListener("dragover", (e) => {
                e.preventDefault();
                importDropZone.classList.add("drag-over");
            });
            importDropZone.addEventListener("dragleave", () => {
                importDropZone.classList.remove("drag-over");
            });
            importDropZone.addEventListener("drop", (e) => {
                e.preventDefault();
                importDropZone.classList.remove("drag-over");
                const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
                if (file) {
                    this.handleImportFileSelected(file);
                }
            });
        }

        const impSlider = document.getElementById("import-config-timer-slider");
        const impTimerInp = document.getElementById("import-config-timer-input");
        if (impSlider && impTimerInp) {
            impSlider.addEventListener("input", () => {
                impTimerInp.value = impSlider.value;
            });
            impTimerInp.addEventListener("input", () => {
                let v = parseInt(impTimerInp.value, 10) || 20;
                if (v < 5) v = 5;
                if (v > 100) v = 100;
                impSlider.value = v;
            });
        }

        const impReselectBtn = document.getElementById("import-reselect-file-btn");
        if (impReselectBtn) {
            impReselectBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.openFileImportModal();
            });
        }

        const impOpenCreatorBtn = document.getElementById("import-open-in-creator-btn");
        if (impOpenCreatorBtn) {
            impOpenCreatorBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.transferImportedQuizToCreator();
            });
        }

        const impSaveDirectBtn = document.getElementById("import-save-direct-btn");
        if (impSaveDirectBtn) {
            impSaveDirectBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.saveImportedQuizDirectly();
            });
        }
    },

    getAvatarFrameClass(userObj) {
        if (!userObj) return "";
        const role = userObj.role || userObj.role_at_runtime || userObj.sender_role || userObj.other_role || "user";
        // MUHIM TALAB: Admin o'z profilida o'ziga sovg'a qilingan kabi bezakni (Gift Border) ko'rmaydi!
        if (role === "admin") {
            return "";
        }
        const frameId = userObj.special_frame || userObj.special_frame_at_runtime || userObj.sender_frame || userObj.other_frame || "none";
        if (!frameId || frameId === "none" || frameId === "alimardon_solar") {
            return "";
        }
        if (ATEST_CONFIG.GIFT_FRAMES && ATEST_CONFIG.GIFT_FRAMES[frameId]) {
            return ATEST_CONFIG.GIFT_FRAMES[frameId].cssClass || "";
        }
        return "";
    },

    getSpecialFrameLabelText(userObj) {
        if (!userObj) return "";
        const role = userObj.role || userObj.role_at_runtime || userObj.sender_role || "user";
        // Admin profilida sovg'a yorlig'i ko'rsatilmaydi
        if (role === "admin") {
            return "";
        }
        const frameId = userObj.special_frame || userObj.special_frame_at_runtime || userObj.sender_frame || "none";
        if (frameId && frameId !== "none" && frameId !== "alimardon_solar" && ATEST_CONFIG.GIFT_FRAMES && ATEST_CONFIG.GIFT_FRAMES[frameId]) {
            return ATEST_CONFIG.GIFT_FRAMES[frameId].badge || ATEST_CONFIG.GIFT_FRAMES[frameId].name || "";
        }
        return "";
    },

    renderCreatorOrFrameBadgeHtml(userObj) {
        if (!userObj) return "";
        const role = userObj.role || userObj.role_at_runtime || userObj.sender_role || userObj.other_role || "user";
        if (role === "admin") {
            return `<span class="alimardon-solar-badge" title="Platforma Yaratuvchisi va Bosh Administratori">${AtestIcons.svg("shield-check", 12)} <span>ALIMARDON</span></span>`;
        }
        const frameId = userObj.special_frame || userObj.special_frame_at_runtime || userObj.sender_frame || userObj.other_frame || "none";
        if (frameId && frameId !== "none" && frameId !== "alimardon_solar" && ATEST_CONFIG.GIFT_FRAMES && ATEST_CONFIG.GIFT_FRAMES[frameId]) {
            const fCfg = ATEST_CONFIG.GIFT_FRAMES[frameId];
            const b = fCfg.badge || fCfg.name;
            if (b) {
                return `<span class="special-frame-pill frame-pill-${this.escapeHtml(frameId)}">${AtestIcons.svg(fCfg.icon || "sparkles", 11)} <span>${this.escapeHtml(b)}</span></span>`;
            }
        }
        return "";
    },

    /* ==========================================================================
       ZAMONAVIY QO'NG'IROQCHA (BELL NOTIFICATION) BADGE VA BILDIRISHNOMALAR MENYUSI
       ========================================================================== */
    renderHeaderNotificationBadge() {
        const dotEl = document.getElementById("header-notif-red-dot");
        const notifBtn = document.getElementById("header-notifications-btn");
        if (!dotEl) return;
        const unreadCnt = (AtestState.notifications || []).filter(n => !n.is_read).length;
        AtestState.unreadNotificationsCount = unreadCnt;
        dotEl.textContent = unreadCnt > 99 ? "99+" : String(unreadCnt);
        dotEl.classList.toggle("hidden", unreadCnt <= 0);
        if (notifBtn) {
            notifBtn.classList.toggle("has-unread-bell", unreadCnt > 0);
        }
    },

    onNotificationsUpdated() {
        this.renderHeaderNotificationBadge();
        const unshownUnread = (AtestState.notifications || []).filter(
            n => !n.is_read && !AtestState.shownPopupNotifIds.has(n.id)
        );
        unshownUnread.slice(0, 3).reverse().forEach(n => {
            AtestState.shownPopupNotifIds.add(n.id);
            this.showFloating3DNotification(n);
        });
        if (unshownUnread.length > 0) {
            AtestState.saveUserNotificationsToStorage();
        }
        const notifModal = document.getElementById("notifications-modal");
        if (notifModal && !notifModal.classList.contains("hidden")) {
            this.renderNotificationsModalList();
        }
        if (this.currentTab === "profile") {
            this.renderProfileFriendsSection();
        }
    },

    showFloating3DNotification(notif) {
        if (!notif) return;
        const stack = document.getElementById("floating-3d-notifications-stack");
        if (!stack) return;

        // Bir vaqtda ekranda 3 tadan ko'p suzuvchi karta to'planib qolmasin
        while (stack.children.length >= 3) {
            stack.removeChild(stack.firstElementChild);
        }

        const card = document.createElement("div");
        const typeTheme = `notif-theme-${notif.notif_type || "system"}`;
        const effectiveFrame = (notif.payload && notif.payload.frame_id) || notif.sender_frame || (AtestState.currentUser && AtestState.currentUser.special_frame) || "none";
        const frameThemeClass = `notif-frame-${effectiveFrame}`;
        card.className = `floating-3d-notif-card ${typeTheme} ${frameThemeClass}`;
        card.setAttribute("data-notif-id", notif.id);

        const senderInfo = {
            nickname: notif.sender_nickname || "ATEST",
            avatar_url: notif.sender_avatar_url || null,
            role: notif.sender_role || "user",
            special_frame: notif.sender_frame || "none"
        };

        const payload = notif.payload || {};
        const actionStatus = payload.action_status || "pending";
        const isFriendReq = notif.notif_type === "friend_request" && actionStatus === "pending";
        const isTestInvite = notif.notif_type === "test_invite" && actionStatus === "pending";

        card.innerHTML = `
            <span class="notif-bubble b1"></span>
            <span class="notif-bubble b2"></span>
            <span class="notif-bubble b3"></span>
            <div class="floating-3d-notif-inner">
                <div class="floating-3d-notif-top">
                    <div class="floating-3d-notif-sender">
                        ${this.renderParticipantAvatarHtml(senderInfo, 36)}
                        <div>
                            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                <span class="floating-3d-notif-title">${this.escapeHtml(notif.title || "Yangi bildirishnoma")}</span>
                                ${this.renderCreatorOrFrameBadgeHtml(senderInfo)}
                            </div>
                            <div class="floating-3d-notif-msg">${this.escapeHtml(notif.body_text || "")}</div>
                        </div>
                    </div>
                    <button type="button" class="icon-btn floating-notif-close-btn" style="min-width:28px; min-height:28px; padding:0;" title="Yopish">${AtestIcons.svg("x", 15)}</button>
                </div>

                ${isFriendReq ? `
                    <div class="floating-3d-notif-actions">
                        <button type="button" class="btn btn-success btn-xs float-accept-friend-btn">
                            ${AtestIcons.svg("check", 14)}
                            <span>Qabul qilish</span>
                        </button>
                        <button type="button" class="btn btn-danger-outline btn-xs float-decline-friend-btn">
                            ${AtestIcons.svg("x", 14)}
                            <span>Rad etish</span>
                        </button>
                    </div>
                ` : ``}

                ${isTestInvite ? `
                    <div class="floating-3d-notif-actions">
                        <button type="button" class="btn btn-primary btn-xs float-join-test-btn">
                            ${AtestIcons.svg("play", 14)}
                            <span>Testga qo‘shilish</span>
                        </button>
                        <button type="button" class="btn btn-danger-outline btn-xs float-decline-test-btn">
                            ${AtestIcons.svg("x", 14)}
                            <span>Rad etish</span>
                        </button>
                    </div>
                ` : ``}
            </div>
            <div class="floating-3d-progress"></div>
        `;

        const dismissCard = () => {
            if (!card.parentElement) return;
            card.classList.add("notif-leaving");
            setTimeout(() => {
                if (card.parentElement) card.remove();
            }, 310);
        };

        const closeBtn = card.querySelector(".floating-notif-close-btn");
        if (closeBtn) {
            closeBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                dismissCard();
            });
        }

        const accFriendBtn = card.querySelector(".float-accept-friend-btn");
        if (accFriendBtn) {
            accFriendBtn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const fId = notif.reference_id || payload.friendship_id;
                dismissCard();
                await this.handleRespondFriendRequestAction(fId, true);
            });
        }

        const decFriendBtn = card.querySelector(".float-decline-friend-btn");
        if (decFriendBtn) {
            decFriendBtn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const fId = notif.reference_id || payload.friendship_id;
                dismissCard();
                await this.handleRespondFriendRequestAction(fId, false);
            });
        }

        const joinTestBtn = card.querySelector(".float-join-test-btn");
        if (joinTestBtn) {
            joinTestBtn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const invId = notif.reference_id || payload.invitation_id;
                dismissCard();
                await this.handleAcceptOrDeclineTestInvitation(invId, payload.room_id, payload.pin_code, true);
            });
        }

        const decTestBtn = card.querySelector(".float-decline-test-btn");
        if (decTestBtn) {
            decTestBtn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const invId = notif.reference_id || payload.invitation_id;
                dismissCard();
                await this.handleAcceptOrDeclineTestInvitation(invId, payload.room_id, payload.pin_code, false);
            });
        }

        stack.appendChild(card);
        AtestSound.playNotificationSound();

        const durationMs = ATEST_CONFIG.FLOATING_NOTIFICATION_DURATION_MS || 7000;
        setTimeout(() => {
            dismissCard();
        }, durationMs);
    },

    async openNotificationsModal() {
        const modal = document.getElementById("notifications-modal");
        if (!modal) return;
        modal.classList.remove("hidden");

        await AtestState.fetchMyNotifications(false);
        this.renderNotificationsModalList();

        // Modal ochilganda o'qilmagan bildirishnomalarni o'qilgan deb belgilaymiz va qizil nuqtani o'chiramiz
        await AtestState.markNotificationsAsRead(null);
        this.renderHeaderNotificationBadge();
    },

    renderNotificationsModalList() {
        const box = document.getElementById("notifications-list-container");
        if (!box) return;

        let list = AtestState.notifications || [];
        if (this.activeNotifFilter === "invites") {
            list = list.filter(n => ["friend_request", "friend_accepted", "test_invite"].includes(n.notif_type));
        } else if (this.activeNotifFilter === "admin") {
            list = list.filter(n => ["admin_message", "admin_ad", "gift_frame"].includes(n.notif_type));
        }

        if (list.length === 0) {
            box.innerHTML = `
                <div style="text-align:center; padding:32px 16px; color:var(--text-secondary);">
                    Hozircha bildirishnomalar mavjud emas.
                </div>
            `;
            return;
        }

        box.innerHTML = list.map(n => {
            const dt = AtestState.formatDateTimeParts(n.created_at);
            const senderObj = {
                id: n.sender_id,
                nickname: n.sender_nickname || "ATEST",
                avatar_url: n.sender_avatar_url || null,
                role: n.sender_role || "user",
                special_frame: n.sender_frame || "none"
            };
            const payload = n.payload || {};
            const actionStatus = payload.action_status || "pending";
            const isAdminItem = senderObj.role === "admin" || ["admin_message", "admin_ad", "gift_frame"].includes(n.notif_type);

            let actionAreaHtml = "";
            if (n.notif_type === "friend_request") {
                const fId = n.reference_id || payload.friendship_id || "";
                if (actionStatus === "accepted") {
                    actionAreaHtml = `<div style="margin-top:8px;"><span class="meta-badge" style="color:var(--success-color);">${AtestIcons.svg("circle-check", 14)} <span>Do‘stlik qabul qilingan</span></span></div>`;
                } else if (actionStatus === "declined") {
                    actionAreaHtml = `<div style="margin-top:8px;"><span class="meta-badge" style="color:var(--danger-color);">${AtestIcons.svg("x", 14)} <span>Rad etilgan</span></span></div>`;
                } else {
                    actionAreaHtml = `
                        <div style="display:flex; gap:8px; margin-top:10px; flex-wrap:wrap;">
                            <button type="button" class="btn btn-success btn-xs modal-notif-friend-btn" data-fid="${this.escapeHtml(fId)}" data-accept="1">
                                ${AtestIcons.svg("check", 14)}
                                <span>Qabul qilish</span>
                            </button>
                            <button type="button" class="btn btn-danger-outline btn-xs modal-notif-friend-btn" data-fid="${this.escapeHtml(fId)}" data-accept="0">
                                ${AtestIcons.svg("x", 14)}
                                <span>Rad etish</span>
                            </button>
                        </div>
                    `;
                }
            } else if (n.notif_type === "test_invite") {
                const invId = n.reference_id || payload.invitation_id || "";
                const roomId = payload.room_id || "";
                const pinCode = payload.pin_code || "";
                if (actionStatus === "accepted") {
                    actionAreaHtml = `<div style="margin-top:8px;"><span class="meta-badge" style="color:var(--success-color);">${AtestIcons.svg("circle-check", 14)} <span>Testga qo‘shilgansiz</span></span></div>`;
                } else if (actionStatus === "declined") {
                    actionAreaHtml = `<div style="margin-top:8px;"><span class="meta-badge" style="color:var(--danger-color);">${AtestIcons.svg("x", 14)} <span>Rad etilgan</span></span></div>`;
                } else {
                    actionAreaHtml = `
                        <div style="display:flex; gap:8px; margin-top:10px; flex-wrap:wrap;">
                            <button type="button" class="btn btn-primary btn-xs modal-notif-test-btn"
                                    data-invid="${this.escapeHtml(invId)}"
                                    data-roomid="${this.escapeHtml(roomId)}"
                                    data-pin="${this.escapeHtml(pinCode)}"
                                    data-accept="1">
                                ${AtestIcons.svg("play", 14)}
                                <span>Testga qo‘shilish</span>
                            </button>
                            <button type="button" class="btn btn-danger-outline btn-xs modal-notif-test-btn"
                                    data-invid="${this.escapeHtml(invId)}"
                                    data-roomid="${this.escapeHtml(roomId)}"
                                    data-pin="${this.escapeHtml(pinCode)}"
                                    data-accept="0">
                                ${AtestIcons.svg("x", 14)}
                                <span>Rad etish</span>
                            </button>
                        </div>
                    `;
                }
            } else if (n.notif_type === "admin_ad" && payload.link_url) {
                actionAreaHtml = `
                    <div style="margin-top:8px;">
                        <a href="${this.escapeHtml(payload.link_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">
                            <span>Batafsil ko‘rish</span>
                        </a>
                    </div>
                `;
            }

            return `
                <article class="notif-history-card ${!n.is_read ? "unread-notif" : ""} ${isAdminItem ? "admin-notif-highlight" : ""} notif-frame-${this.escapeHtml((payload && payload.frame_id) || senderObj.special_frame || (AtestState.currentUser && AtestState.currentUser.special_frame) || "none")}" data-notif-id="${this.escapeHtml(n.id || "")}">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
                        <div style="display:flex; align-items:flex-start; gap:10px;">
                            ${this.renderParticipantAvatarHtml(senderObj, 38)}
                            <div>
                                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                    <strong style="font-size:15px;">${this.escapeHtml(n.title || "Bildirishnoma")}</strong>
                                    ${this.renderCreatorOrFrameBadgeHtml(senderObj)}
                                    ${!n.is_read ? `<span class="meta-badge" style="background:var(--accent-primary); color:#fff; font-size:11px; padding:2px 7px;">Yangi</span>` : ``}
                                </div>
                                <div style="font-size:14px; color:var(--text-secondary); margin-top:3px;">
                                    ${this.escapeHtml(n.body_text || "")}
                                </div>
                            </div>
                        </div>
                        <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
                            <span style="font-size:12px; color:var(--text-muted); white-space:nowrap;">
                                ${this.escapeHtml(dt.date)} • ${this.escapeHtml(dt.time)}
                            </span>
                            <button type="button" class="notif-single-delete-btn" data-del-notif-id="${this.escapeHtml(n.id || "")}" title="Bildirishnomani o‘chirish">
                                ${AtestIcons.svg("trash-2", 14)}
                            </button>
                        </div>
                    </div>
                    ${actionAreaHtml}
                </article>
            `;
        }).join("");

        box.querySelectorAll(".modal-notif-friend-btn").forEach(btn => {
            btn.addEventListener("click", async () => {
                const fId = btn.getAttribute("data-fid");
                const accept = btn.getAttribute("data-accept") === "1";
                await this.handleRespondFriendRequestAction(fId, accept);
                this.renderNotificationsModalList();
            });
        });

        box.querySelectorAll(".modal-notif-test-btn").forEach(btn => {
            btn.addEventListener("click", async () => {
                const invId = btn.getAttribute("data-invid");
                const roomId = btn.getAttribute("data-roomid");
                const pin = btn.getAttribute("data-pin");
                const accept = btn.getAttribute("data-accept") === "1";
                await this.handleAcceptOrDeclineTestInvitation(invId, roomId, pin, accept);
                this.renderNotificationsModalList();
            });
        });

        box.querySelectorAll(".notif-single-delete-btn").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                AtestSound.playClick();
                const nId = btn.getAttribute("data-del-notif-id");
                if (!nId) return;
                this.openConfirmModal(
                    "Bildirishnomani o‘chirish",
                    "Ushbu bildirishnomani o‘chirishni tasdiqlaysizmi?",
                    async () => {
                        await AtestState.deleteSingleNotification(nId);
                        this.renderHeaderNotificationBadge();
                        this.renderNotificationsModalList();
                        this.showToast("Bildirishnoma o‘chirildi", "info");
                    }
                );
            });
        });

        box.querySelectorAll(".notif-history-card.unread-notif").forEach(card => {
            card.addEventListener("click", async (e) => {
                if (e.target.closest(".notif-single-delete-btn") || e.target.closest("button")) return;
                const nId = card.getAttribute("data-notif-id");
                if (nId) {
                    await AtestState.markNotificationsAsRead(nId);
                    this.renderHeaderNotificationBadge();
                    this.renderNotificationsModalList();
                }
            });
        });
    },

    /* ==========================================================================
       4-BO'LIM: DO'STLAR TIZIMI, NICKNAME QIDIRISH VA OCHIQ PROFIL OYNASI
       ========================================================================== */
    async renderProfileFriendsSection() {
        if (!AtestState.currentUser) return;
        const countBadge = document.getElementById("profile-friends-count-badge");
        const pendingWrap = document.getElementById("profile-pending-requests-wrap");
        const pendingList = document.getElementById("profile-pending-requests-list");
        const friendsGrid = document.getElementById("profile-friends-list");
        if (!friendsGrid) return;

        await AtestState.fetchMyFriendsAndRequests();

        const friends = AtestState.friendsList || [];
        const incoming = AtestState.incomingFriendRequests || [];

        if (countBadge) {
            countBadge.textContent = `${friends.length} ta do‘st`;
        }

        // Kelgan do'stlik takliflari
        if (pendingWrap && pendingList) {
            if (incoming.length === 0) {
                pendingWrap.classList.add("hidden");
                pendingList.innerHTML = "";
            } else {
                pendingWrap.classList.remove("hidden");
                pendingList.innerHTML = incoming.map(req => `
                    <div class="friend-item-card">
                        <div class="friend-item-left" data-view-user-id="${this.escapeHtml(req.user_id)}">
                            ${this.renderParticipantAvatarHtml(req, 38)}
                            <div style="min-width:0;">
                                <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                                    <span class="friend-item-name">${this.escapeHtml(req.nickname)}</span>
                                    ${this.renderCreatorOrFrameBadgeHtml(req)}
                                </div>
                                <div class="friend-item-sub">Sizga do‘stlik taklifi yubordi</div>
                            </div>
                        </div>
                        <div style="display:flex; gap:6px;">
                            <button type="button" class="btn btn-success btn-xs prof-req-respond-btn" data-fid="${this.escapeHtml(req.friendship_id)}" data-accept="1" title="Qabul qilish">${AtestIcons.svg("check", 15)}</button>
                            <button type="button" class="btn btn-danger-outline btn-xs prof-req-respond-btn" data-fid="${this.escapeHtml(req.friendship_id)}" data-accept="0" title="Rad etish">${AtestIcons.svg("x", 15)}</button>
                        </div>
                    </div>
                `).join("");

                this.bindClickableParticipantElements(pendingList);
                pendingList.querySelectorAll(".prof-req-respond-btn").forEach(btn => {
                    btn.addEventListener("click", async () => {
                        const fId = btn.getAttribute("data-fid");
                        const accept = btn.getAttribute("data-accept") === "1";
                        await this.handleRespondFriendRequestAction(fId, accept);
                    });
                });
            }
        }

        // Qabul qilingan do'stlar ro'yxati
        if (friends.length === 0) {
            friendsGrid.innerHTML = `
                <div style="grid-column:1/-1; text-align:center; padding:22px 14px; color:var(--text-secondary); background:var(--bg-secondary); border-radius:12px; border:1px dashed var(--border-strong);">
                    Sizda hozircha do‘stlar ro‘yxati bo‘sh. Yuqoridagi <strong>+ Do‘st qo‘shish</strong> tugmasi orqali do‘stlaringizni nickname bo‘yicha toping!
                </div>
            `;
            return;
        }

        friendsGrid.innerHTML = friends.map(f => `
            <div class="friend-item-card">
                <div class="friend-item-left" data-view-user-id="${this.escapeHtml(f.user_id)}" title="Profilini ko‘rish">
                    ${this.renderParticipantAvatarHtml(f, 40)}
                    <div style="min-width:0;">
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                            <span class="friend-item-name">${this.escapeHtml(f.nickname)}</span>
                            ${this.renderCreatorOrFrameBadgeHtml(f)}
                        </div>
                        <div class="friend-item-sub">${this.escapeHtml(f.user_status || "Ishtirokchi")}</div>
                    </div>
                </div>
                <button type="button" class="friend-remove-x-btn" data-remove-uid="${this.escapeHtml(f.user_id)}" data-remove-name="${this.escapeHtml(f.nickname)}" title="Do‘stlar ro‘yxatidan chiqarish">
                    ${AtestIcons.svg("x", 15)}
                </button>
            </div>
        `).join("");

        this.bindClickableParticipantElements(friendsGrid);

        friendsGrid.querySelectorAll(".friend-remove-x-btn").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                AtestSound.playClick();
                const uid = btn.getAttribute("data-remove-uid");
                const name = btn.getAttribute("data-remove-name");
                this.openConfirmModal(
                    "Do‘stlar ro‘yxatidan chiqarish",
                    `"${name}" foydalanuvchisini do‘stlar ro‘yxatidan o‘chirmoqchimisiz?`,
                    async () => {
                        await AtestState.removeFriendByUserId(uid);
                        this.renderProfileFriendsSection();
                        this.showToast(`${name} do‘stlar ro‘yxatidan chiqarildi`, "info");
                    }
                );
            });
        });
    },

    async handleRespondFriendRequestAction(friendshipId, accept) {
        try {
            await AtestState.respondToFriendRequest(friendshipId, accept);
            if (accept) {
                AtestSound.playHappy();
                this.showToast("Do‘stlik taklifi qabul qilindi! Do‘stlar ro‘yxatiga qo‘shildi.", "success");
            } else {
                AtestSound.playClick();
                this.showToast("Do‘stlik taklifi rad etildi.", "info");
            }
            this.renderHeaderNotificationBadge();
            if (this.currentTab === "profile") {
                this.renderProfileFriendsSection();
            }
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Amalni bajarishda xatolik", "error");
        }
    },

    async openAddFriendModal() {
        const modal = document.getElementById("add-friend-modal");
        const inp = document.getElementById("friend-search-input");
        if (!modal) return;
        modal.classList.remove("hidden");
        if (inp) {
            inp.value = "";
            inp.focus();
        }
        await this.performFriendNicknameSearch();
    },

    async performFriendNicknameSearch() {
        const inp = document.getElementById("friend-search-input");
        const box = document.getElementById("friend-search-results-list");
        if (!box) return;

        const query = inp ? inp.value.trim() : "";
        const results = await AtestState.searchUsersByNickname(query);

        if (!results || results.length === 0) {
            box.innerHTML = `
                <div style="text-align:center; padding:24px; color:var(--text-secondary);">
                    "${this.escapeHtml(query)}" bo‘yicha foydalanuvchi topilmadi.
                </div>
            `;
            return;
        }

        box.innerHTML = results.map(u => {
            const rel = u.friendship_status || AtestState.getFriendshipStatusWith(u.id);
            const presence = AtestState.getRelativeLastSeenStatus(u, u.server_now || null);
            const fullNameStr = (u.full_name || [u.first_name, u.last_name].filter(Boolean).join(" ")).trim();
            const showFullName = fullNameStr && fullNameStr.toLowerCase() !== String(u.nickname || "").toLowerCase();

            let rightActionHtml = "";
            if (rel === "friends") {
                rightActionHtml = `<span class="meta-badge" style="color:var(--success-color);">${AtestIcons.svg("user-check", 14)} <span>Do‘stingiz</span></span>`;
            } else if (rel === "pending_sent") {
                rightActionHtml = `<span class="meta-badge" style="color:var(--warning-color);">${AtestIcons.svg("clock", 14)} <span>Yuborilgan</span></span>`;
            } else if (rel === "pending_received") {
                rightActionHtml = `<span class="meta-badge" style="color:var(--accent-primary);">Taklif kelgan</span>`;
            } else {
                rightActionHtml = `
                    <button type="button" class="btn btn-primary btn-xs search-send-friend-btn" data-uid="${this.escapeHtml(u.id)}" title="Do‘stlik taklifi yuborish">
                        ${AtestIcons.svg("user-plus", 14)}
                        <span>Do‘st qo‘shish</span>
                    </button>
                `;
            }

            return `
                <div class="friend-item-card">
                    <div class="friend-item-left" data-view-user-id="${this.escapeHtml(u.id)}" title="Foydalanuvchi profilini ko'rish">
                        <div class="friend-avatar-presence-wrap">
                            ${this.renderParticipantAvatarHtml(u, 42)}
                            <span class="friend-avatar-status-dot ${presence.isOnline ? "dot-online" : "dot-offline"}"></span>
                        </div>
                        <div style="min-width:0;">
                            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                <span class="friend-item-name">${this.escapeHtml(u.nickname)}</span>
                                ${showFullName ? `<span class="friend-item-fullname">(${this.escapeHtml(fullNameStr)})</span>` : ""}
                                ${this.renderCreatorOrFrameBadgeHtml(u)}
                            </div>
                            <div class="friend-item-sub" style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:3px;">
                                ${presence.badgeHtml}
                                <span>• ${this.escapeHtml(u.user_status || "Ishtirokchi")}${u.institution ? " • " + this.escapeHtml(u.institution) : ""}</span>
                            </div>
                        </div>
                    </div>
                    ${rightActionHtml}
                </div>
            `;
        }).join("");

        this.bindClickableParticipantElements(box);

        box.querySelectorAll(".search-send-friend-btn").forEach(btn => {
            btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const targetId = btn.getAttribute("data-uid");
                const targetObj = results.find(x => x.id === targetId) || null;
                btn.disabled = true;
                try {
                    await AtestState.sendFriendRequestToUser(targetId, targetObj);
                    AtestSound.playHappy();
                    this.showToast("Do‘stlik taklifi muvaffaqiyatli yuborildi!", "success");
                    this.performFriendNicknameSearch();
                    if (this.currentTab === "profile") {
                        this.renderProfileFriendsSection();
                    }
                } catch (err) {
                    AtestSound.playWrongAnswer();
                    this.showToast(err.message, "warning");
                    btn.disabled = false;
                }
            });
        });
    },

    bindClickableParticipantElements(containerEl) {
        if (!containerEl) return;
        containerEl.querySelectorAll("[data-view-user-id]").forEach(el => {
            el.addEventListener("click", (e) => {
                const uid = el.getAttribute("data-view-user-id");
                if (!uid) return;
                e.stopPropagation();
                AtestSound.playClick();
                this.openPublicUserProfileModal(uid);
            });
        });
    },

    async openPublicUserProfileModal(targetUserId) {
        if (!targetUserId || !AtestState.currentUser) return;
        if (targetUserId === AtestState.currentUser.id) {
            this.switchTab("profile");
            return;
        }

        const modal = document.getElementById("user-public-profile-modal");
        const body = document.getElementById("public-profile-modal-body");
        if (!modal || !body) return;

        modal.classList.remove("hidden");
        body.innerHTML = `<div style="padding:24px;">Yuklanmoqda...</div>`;

        try {
            const prof = await AtestState.fetchPublicUserProfile(targetUserId);
            const rel = prof.friendship_status || AtestState.getFriendshipStatusWith(prof.id);

            let friendBtnHtml = "";
            if (rel === "friends") {
                friendBtnHtml = `<div style="margin-top:14px;"><span class="meta-badge" style="color:var(--success-color); font-size:14px;">${AtestIcons.svg("user-check", 15)} <span>Sizning do‘stingiz</span></span></div>`;
            } else if (rel === "pending_sent") {
                friendBtnHtml = `<div style="margin-top:14px;"><span class="meta-badge" style="color:var(--warning-color); font-size:14px;">${AtestIcons.svg("clock", 15)} <span>Do‘stlik taklifi yuborilgan</span></span></div>`;
            } else {
                friendBtnHtml = `
                    <button type="button" id="public-profile-send-friend-btn" class="btn btn-primary" style="width:100%; margin-top:16px;">
                        ${AtestIcons.svg("user-plus", 17)}
                        <span>Do‘stlik taklifi yuborish</span>
                    </button>
                `;
            }

            body.innerHTML = `
                <div style="display:flex; flex-direction:column; align-items:center; gap:8px; padding:8px 0;">
                    ${this.renderParticipantAvatarHtml(prof, 72)}
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; justify-content:center; margin-top:4px;">
                        <h3 style="font-size:22px; font-weight:700; margin:0;">${this.escapeHtml(prof.nickname)}</h3>
                        ${this.renderCreatorOrFrameBadgeHtml(prof)}
                    </div>
                    <div style="font-size:14px; color:var(--text-secondary);">
                        ${this.escapeHtml(prof.user_status || "Ishtirokchi")}
                        ${prof.institution ? ` • ${this.escapeHtml(prof.institution)}` : ``}
                    </div>
                </div>

                <!-- 10-BO'LIM TALABI: Qatnashgan testlari va To'plagan ballari o'rniga Token tangasi + Jami token miqdori -->
                <div style="display:flex; justify-content:center; margin-top:14px; margin-bottom:6px;">
                    <div class="profile-token-balance-card" style="margin-top:0; padding:12px 22px;">
                        <div class="profile-token-coin-3d" aria-hidden="true">
                            <span class="profile-token-emoji">TC</span>
                        </div>
                        <div class="profile-token-info" style="text-align:left;">
                            <span class="profile-token-label">Token balansi</span>
                            <div class="profile-token-amount-row">
                                <span class="profile-token-inline-icon">TC</span>
                                <strong class="profile-token-value">${prof.test_coins || 0}</strong>
                            </div>
                        </div>
                    </div>
                </div>

                ${friendBtnHtml}
            `;

            const addBtn = document.getElementById("public-profile-send-friend-btn");
            if (addBtn) {
                addBtn.addEventListener("click", async () => {
                    addBtn.disabled = true;
                    try {
                        await AtestState.sendFriendRequestToUser(prof.id, prof);
                        AtestSound.playHappy();
                        this.showToast(`${prof.nickname} ga do‘stlik taklifi yuborildi!`, "success");
                        this.openPublicUserProfileModal(prof.id);
                        if (this.currentTab === "profile") {
                            this.renderProfileFriendsSection();
                        }
                    } catch (err) {
                        AtestSound.playWrongAnswer();
                        this.showToast(err.message, "warning");
                        addBtn.disabled = false;
                    }
                });
            }
        } catch (err) {
            body.innerHTML = `<div style="padding:20px; color:var(--danger-color);">${this.escapeHtml(err.message)}</div>`;
        }
    },

    /* ==========================================================================
       5-BO'LIM: ONLINE TEST XONASIGA DO'STLARNI TAKLIF QILISH VA PIN SIZ QO'SHILISH
       ========================================================================== */
    async openInviteFriendsToRoomModal() {
        const room = AtestState.activeRoom;
        if (!room || room.status !== "LOBBY") {
            this.showToast("Faqat kutish zalidagi (LOBBY) online testga do‘stlarni taklif qilish mumkin!", "warning");
            return;
        }

        const modal = document.getElementById("invite-friends-modal");
        const box = document.getElementById("invite-friends-list-box");
        if (!modal || !box) return;

        modal.classList.remove("hidden");
        box.innerHTML = `<div style="padding:20px; text-align:center;">Do‘stlar ro‘yxati yuklanmoqda...</div>`;

        await AtestState.fetchMyFriendsAndRequests();
        const friends = AtestState.friendsList || [];

        if (friends.length === 0) {
            box.innerHTML = `
                <div style="text-align:center; padding:24px 14px; color:var(--text-secondary);">
                    Sizda hozircha do‘stlar ro‘yxati bo‘sh. Profil bo‘limidan do‘st qo‘shganingizdan so‘ng ularni bir bosishda online testga chaqirishingiz mumkin!
                </div>
            `;
            return;
        }

        box.innerHTML = friends.map(f => {
            const alreadyInRoom = (room.participants || []).some(p => p.user_id === f.user_id);
            return `
                <div class="friend-item-card">
                    <div class="friend-item-left" data-view-user-id="${this.escapeHtml(f.user_id)}">
                        ${this.renderParticipantAvatarHtml(f, 40)}
                        <div style="min-width:0;">
                            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                <span class="friend-item-name">${this.escapeHtml(f.nickname)}</span>
                                ${this.renderCreatorOrFrameBadgeHtml(f)}
                            </div>
                            <div class="friend-item-sub">${this.escapeHtml(f.user_status || "Do‘stingiz")}</div>
                        </div>
                    </div>
                    ${alreadyInRoom
                        ? `<span class="meta-badge" style="color:var(--success-color);">${AtestIcons.svg("circle-check", 14)} <span>Xonada</span></span>`
                        : `<button type="button" class="btn btn-primary btn-xs send-room-invite-btn" data-uid="${this.escapeHtml(f.user_id)}" data-name="${this.escapeHtml(f.nickname)}">
                               ${AtestIcons.svg("send", 13)}
                               <span>Taklif yuborish</span>
                           </button>`
                    }
                </div>
            `;
        }).join("");

        box.querySelectorAll(".send-room-invite-btn").forEach(btn => {
            btn.addEventListener("click", async () => {
                const uid = btn.getAttribute("data-uid");
                const name = btn.getAttribute("data-name");
                btn.disabled = true;
                try {
                    await AtestState.sendTestInvitationToFriend(uid);
                    btn.innerHTML = `${AtestIcons.svg("check", 13)} <span>Taklif yuborildi</span>`;
                    btn.className = "btn btn-secondary btn-xs";
                    AtestSound.playHappy();
                    this.showToast(`${name} ga online test taklifi yuborildi!`, "success");
                } catch (err) {
                    AtestSound.playWrongAnswer();
                    this.showToast(err.message, "error");
                    btn.disabled = false;
                }
            });
        });
    },

    async handleAcceptOrDeclineTestInvitation(invitationId, roomId, pinCode, accept = true) {
        try {
            const res = await AtestState.respondToTestInvitation(invitationId, roomId, pinCode, accept);
            this.renderHeaderNotificationBadge();

            if (!accept) {
                AtestSound.playClick();
                this.showToast("Online test taklifi rad etildi.", "info");
                return;
            }

            // Taklif qabul qilindi — 6 xonali PIN kodni qo'lda terib o'tirmasdan xonaga qo'shamiz!
            const notifModal = document.getElementById("notifications-modal");
            if (notifModal) notifModal.classList.add("hidden");

            const resolvedRoomId = (res && res.room && res.room.id) || (res && res.room_id) || roomId;
            const resolvedPin = (res && res.room && res.room.pin_code) || (res && res.pin_code) || pinCode;

            if (res && res.room && !String(resolvedRoomId).startsWith("room_")) {
                this.stopMultiplayerIntervals();
                this.multiRole = "PARTICIPANT";
                this.multiMyAnswersLog = [];
                await this.refreshRoomStateFromSupabase(resolvedRoomId);
                AtestState.subscribeRoomRealtime(resolvedRoomId);
                this.startRoomSyncPolling(resolvedRoomId);
                AtestSound.playJoinSuccess();
                if (AtestState.activeRoom && (AtestState.activeRoom.status === "IN_PROGRESS" || AtestState.activeRoom.status === "PAUSED")) {
                    this.enterMultiplayerGameScreen();
                } else {
                    this.openMultiplayerLobbyView();
                }
                this.showToast("Taklif orqali online test xonasiga darhol qo‘shildingiz!", "success");
                return;
            }

            if (resolvedPin && /^\d{6}$/.test(String(resolvedPin))) {
                const pinInp = document.getElementById("join-pin-input");
                if (pinInp) pinInp.value = String(resolvedPin);
                await this.joinOnlineRoomByPin();
            } else {
                this.showToast("Online test xonasiga qo‘shildingiz!", "success");
            }
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Ushbu online test xonasi allaqachon yopilgan!", "error");
        }
    },

    /* ==========================================================================
       7.1 VA 7.2-BO'LIMLAR: ADMIN SHAXSIY XABAR YUBORISH VA MAXSUS RAMKA SOVG'A QILISH
       ========================================================================== */
    openAdminSendMessageModal(userId, userName) {
        if (AtestState.currentUser && userId === AtestState.currentUser.id) {
            this.showToast("Admin o'ziga xabar yubora olmaydi!", "warning");
            return;
        }
        this.pendingAdminMsgTarget = { id: userId, name: userName };
        document.getElementById("admin-msg-target-label").innerHTML =
            `Qabul qiluvchi: <strong>${this.escapeHtml(userName)}</strong> (Yuboruvchi: <span class="alimardon-solar-badge">${AtestIcons.svg("shield-check", 12)} <span>ALIMARDON</span></span>)`;
        document.getElementById("admin-msg-title-input").value = "Sayt Yaratuvchisi (ALIMARDON) xabari";
        document.getElementById("admin-msg-body-input").value = "";
        document.getElementById("admin-send-message-modal").classList.remove("hidden");
        document.getElementById("admin-msg-body-input").focus();
    },

    async handleConfirmAdminSendMessage() {
        if (!this.pendingAdminMsgTarget) return;
        const bodyVal = document.getElementById("admin-msg-body-input").value.trim();
        if (!bodyVal) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, xabar matnini kiriting!", "warning");
            return;
        }
        const btn = document.getElementById("confirm-admin-send-msg-btn");
        btn.disabled = true;
        try {
            await AtestState.adminSendDirectMessageToUser(this.pendingAdminMsgTarget.id, bodyVal);
            document.getElementById("admin-send-message-modal").classList.add("hidden");
            AtestSound.playHappy();
            this.showToast(`${this.pendingAdminMsgTarget.name} ga xabaringiz yuborildi!`, "success");
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message, "error");
        } finally {
            btn.disabled = false;
        }
    },

    openAdminGiftFrameModal(userId, userName, currentFrame = "none") {
        if (AtestState.currentUser && userId === AtestState.currentUser.id) {
            this.showToast("Admin o'ziga o'zi sovg'a yubora olmaydi!", "warning");
            return;
        }
        this.pendingAdminGiftTarget = { id: userId, name: userName, currentFrame: currentFrame || "none" };
        document.getElementById("admin-gift-target-label").innerHTML =
            `Foydalanuvchi: <strong>${this.escapeHtml(userName)}</strong> uchun zamonaviy premium profil ramkasini tanlang yoki olib tashlang:`;

        const grid = document.getElementById("admin-gift-frames-options");
        const framesMap = ATEST_CONFIG.GIFT_FRAMES || {};

        grid.innerHTML = Object.values(framesMap).map(f => {
            const isSelected = f.id === this.pendingAdminGiftTarget.currentFrame;
            return `
                <div class="gift-frame-option-card ${isSelected ? "active-frame" : ""}" data-frame-id="${this.escapeHtml(f.id)}">
                    <div style="display:flex; align-items:center; gap:12px;">
                        <span class="avatar-frame-shell ${this.escapeHtml(f.cssClass || "")}" style="padding:3.5px;">
                            <span class="user-avatar-sm" style="width:38px; height:38px; border:2px solid #fff;">
                                ${this.escapeHtml((userName || "U").slice(0, 2).toUpperCase())}
                            </span>
                        </span>
                        <div>
                            <div style="font-weight:700; font-size:14.5px; display:flex; align-items:center; gap:5px;">
                                ${AtestIcons.svg(f.icon || "sparkles", 15)}
                                <span>${this.escapeHtml(f.name)}</span>
                            </div>
                            <div style="font-size:12px; color:var(--text-secondary);">${this.escapeHtml(f.desc || f.badge || "Standart ko‘rinish")}</div>
                        </div>
                    </div>
                    <span style="font-weight:700; color:var(--accent-primary); display:inline-flex; align-items:center; gap:4px;">
                        ${isSelected ? `${AtestIcons.svg("check", 14)} <span>Joriy</span>` : `<span>Tanlash</span>`}
                    </span>
                </div>
            `;
        }).join("");

        grid.querySelectorAll(".gift-frame-option-card").forEach(card => {
            card.addEventListener("click", async () => {
                const chosenFrame = card.getAttribute("data-frame-id") || "none";
                try {
                    await AtestState.adminGiftSpecialFrameToUser(this.pendingAdminGiftTarget.id, chosenFrame);
                    document.getElementById("admin-gift-frame-modal").classList.add("hidden");
                    AtestSound.playHappy();
                    this.showToast(
                        chosenFrame === "none"
                            ? `${this.pendingAdminGiftTarget.name} profilidan maxsus ramka olib tashlandi.`
                            : `${this.pendingAdminGiftTarget.name} ga maxsus profil ramkasi sovg‘a qilindi!`,
                        "success"
                    );
                    this.renderAdminUsersSection();
                } catch (err) {
                    AtestSound.playWrongAnswer();
                    this.showToast(err.message, "error");
                }
            });
        });

        document.getElementById("admin-gift-frame-modal").classList.remove("hidden");
    },

    /* ==========================================================================
       v7.0 YANGI FUNKSIYALAR:
       - Focus Mode (Test ishlash va Test yaratishda yuqori navigatsiyani yashirish)
       - Test yaratish, Solo test va Online testni avtomatik saqlash va davom ettirish
       - Barcha bildirishnomalarni o'chirish
       - Fayldan test import qilish (.TXT, .DOCX, .PDF)
       ========================================================================== */

    updateHeaderFocusMode(tabName = this.currentTab) {
        const focusTabs = ["create", "solo-play", "multi-play", "multi-lobby"];
        const isFocus = focusTabs.includes(tabName);
        document.body.classList.toggle("atest-focus-mode", isFocus);
    },

    flushActiveStatesBeforeUnload() {
        try {
            if (AtestState.currentUser) {
                AtestState.sendUserPresenceHeartbeat(true);
            }
            if (this.currentTab === "create") {
                this.saveCurrentEditorQuestionInputs();
                this.triggerCreatorAutoSave(true);
            } else if (this.currentTab === "solo-play") {
                this.persistCurrentSoloSessionToStorage();
            }
        } catch (e) {}
    },

    triggerCreatorAutoSave(immediate = false) {
        if (typeof AtestStorage === "undefined" || !AtestState.currentUser) return;
        const uid = AtestState.currentUser.id;
        if (!this.editorDraftId) {
            this.editorDraftId = this.editorQuizId
                ? `draft_${uid}_edit_${this.editorQuizId}`
                : `draft_${uid}_new`;
        }
        const inlineTitleEl = document.getElementById("creator-inline-title-input");
        if (inlineTitleEl) {
            this.editorTitle = inlineTitleEl.value;
        }
        const qTextarea = document.getElementById("creator-question-textarea");
        if (qTextarea && this.editorQuestions[this.editorCurrentIndex]) {
            this.editorQuestions[this.editorCurrentIndex].question_text = qTextarea.value;
        }

        const pillEl = document.getElementById("creator-autosave-indicator");
        const updateIndicator = (status) => {
            if (!pillEl) return;
            pillEl.classList.remove("saving", "error");
            if (status === "saving") {
                pillEl.classList.add("saving");
                pillEl.innerHTML = `${AtestIcons.svg("refresh-cw", 14)} <span>Saqlanmoqda...</span>`;
            } else if (status === "error") {
                pillEl.classList.add("error");
                pillEl.innerHTML = `${AtestIcons.svg("circle-alert", 14)} <span>Saqlashda xato!</span>`;
                this.showToast("Diqqat: Qoralamani lokal saqlashda xatolik yuz berdi!", "warning");
            } else {
                pillEl.innerHTML = `${AtestIcons.svg("circle-check", 14)} <span>Avto-saqlangan</span>`;
            }
        };

        AtestStorage.scheduleSaveCreatorDraft({
            draft_id: this.editorDraftId,
            user_id: uid,
            quiz_id: this.editorQuizId || null,
            title: this.editorTitle || "",
            time_per_question: this.editorTime || 20,
            shuffle_questions: Boolean(this.editorShuffleQ),
            shuffle_options: Boolean(this.editorShuffleO),
            is_online_shared: this.editorSyncOnline !== false,
            current_index: this.editorCurrentIndex || 0,
            questions: JSON.parse(JSON.stringify(this.editorQuestions || []))
        }, immediate, updateIndicator);
    },

    openDraftResumeModal(drafts = []) {
        if (!Array.isArray(drafts) || drafts.length === 0) {
            this.openCreatorNew(true);
            return;
        }
        const modal = document.getElementById("draft-resume-modal");
        const listBox = document.getElementById("draft-resume-list-box");
        if (!modal || !listBox) {
            this.openCreatorNew(true);
            return;
        }

        this.selectedDraftIdForResume = drafts[0].draft_id;

        const renderList = () => {
            listBox.innerHTML = drafts.map(d => {
                const isSelected = d.draft_id === this.selectedDraftIdForResume;
                const qCount = Array.isArray(d.questions) ? d.questions.length : (d.questions_count || 1);
                const titleStr = String(d.title || "").trim() || "Nomsiz qoralama test";
                const dt = AtestState.formatDateTimeParts(d.updated_at).full;
                return `
                    <div class="draft-item-row ${isSelected ? "selected-draft" : ""}" data-draft-id="${this.escapeHtml(d.draft_id)}">
                        <div>
                            <div style="font-weight:700; font-size:15.5px; color:var(--text-primary);">${this.escapeHtml(titleStr)}</div>
                            <div style="font-size:13px; color:var(--text-secondary);">${qCount} ta savol • Saqlangan: ${this.escapeHtml(dt)}</div>
                        </div>
                        <span class="meta-badge" style="${isSelected ? "background:var(--accent-primary); color:#fff;" : ""}">
                            ${isSelected ? "Tanlangan" : "Tanlash"}
                        </span>
                    </div>
                `;
            }).join("");

            listBox.querySelectorAll(".draft-item-row").forEach(row => {
                row.addEventListener("click", () => {
                    AtestSound.playClick();
                    this.selectedDraftIdForResume = row.getAttribute("data-draft-id");
                    renderList();
                });
            });
        };

        renderList();
        modal.classList.remove("hidden");
    },

    async restoreCreatorFromDraft(draftObj) {
        if (!draftObj) return;
        this.editorDraftId = draftObj.draft_id;
        this.editorQuizId = draftObj.quiz_id || null;
        this.editorTitle = draftObj.title || "";
        this.editorTime = draftObj.time_per_question || 20;
        this.editorShuffleQ = Boolean(draftObj.shuffle_questions);
        this.editorShuffleO = Boolean(draftObj.shuffle_options);
        this.editorSyncOnline = draftObj.is_online_shared !== false;
        this.editorQuestions = Array.isArray(draftObj.questions) && draftObj.questions.length > 0
            ? JSON.parse(JSON.stringify(draftObj.questions))
            : [this.createBlankQuestion()];
        this.editorCurrentIndex = Math.min(
            Math.max(0, draftObj.current_index || 0),
            this.editorQuestions.length - 1
        );
        document.getElementById("draft-resume-modal").classList.add("hidden");
        this.switchTab("create");
        this.showToast("Saqlangan test qoralamasi tiklandi!", "success");
    },

    openSoloResumeModal(savedSession, fallbackNewQuizId = null) {
        const modal = document.getElementById("solo-resume-modal");
        const infoEl = document.getElementById("solo-resume-info-text");
        if (!modal || !savedSession) return;

        const qTitle = (savedSession.soloQuiz && savedSession.soloQuiz.title) || "Test";
        const curNum = (savedSession.soloIndex || 0) + 1;
        const totalNum = Array.isArray(savedSession.soloQuestions) ? savedSession.soloQuestions.length : 1;
        const remSec = savedSession.soloRemainingSec || 20;

        if (infoEl) {
            infoEl.innerHTML = `<strong>"${this.escapeHtml(qTitle)}"</strong> testi <strong>${curNum} / ${totalNum}-savolda</strong> to‘xtab qolgan (Qolgan vaqt: ${remSec}s). Davom ettirasizmi?`;
        }

        this._pendingSoloResumeSession = savedSession;
        this._pendingSoloFallbackQuizId = fallbackNewQuizId;
        modal.classList.remove("hidden");
    },

    async renderHomeResumeBanners() {
        const slot = document.getElementById("home-resume-banners-slot");
        if (!slot || typeof AtestStorage === "undefined" || !AtestState.currentUser) {
            if (slot) slot.innerHTML = "";
            return;
        }

        const uid = AtestState.currentUser.id;
        const cardsHtml = [];

        // 1. Tugallanmagan Solo Test banneri
        const soloSess = await AtestStorage.getSoloSession(uid);
        if (soloSess && Array.isArray(soloSess.soloQuestions) && soloSess.soloIndex < soloSess.soloQuestions.length) {
            const qTitle = (soloSess.soloQuiz && soloSess.soloQuiz.title) || "Yakka test";
            const curQ = (soloSess.soloIndex || 0) + 1;
            const totQ = soloSess.soloQuestions.length;
            cardsHtml.push(`
                <div class="resume-banner-card">
                    <div>
                        <div style="font-weight:700; font-size:16px; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
                            ${AtestIcons.svg("clock", 18)}
                            <span>Sizda davom ettirilmagan test mavjud: "${this.escapeHtml(qTitle)}"</span>
                        </div>
                        <div style="font-size:13.5px; color:var(--text-secondary); margin-top:2px;">
                            Joriy savol: <strong>${curQ} / ${totQ}</strong> • Oldingi javoblaringiz saqlangan
                        </div>
                    </div>
                    <div style="display:flex; gap:10px; flex-wrap:wrap;">
                        <button type="button" class="ios-pill-continue-btn home-banner-resume-solo-btn">
                            ${AtestIcons.svg("play", 15)}
                            <span>Davom etish</span>
                        </button>
                        <button type="button" class="ios-pill-cancel-btn home-banner-cancel-solo-btn">
                            ${AtestIcons.svg("x", 15)}
                            <span>Testni bekor qilish</span>
                        </button>
                    </div>
                </div>
            `);
        }

        // 2. Tugallanmagan Test Yaratish Qoralamasi banneri
        const drafts = await AtestStorage.getUserCreatorDrafts(uid);
        if (drafts.length > 0) {
            const d0 = drafts[0];
            const dTitle = String(d0.title || "").trim() || "Nomsiz qoralama test";
            const qCnt = Array.isArray(d0.questions) ? d0.questions.length : 1;
            cardsHtml.push(`
                <div class="resume-banner-card" style="background:linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%); border-color:#93c5fd;">
                    <div>
                        <div style="font-weight:700; font-size:16px; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
                            ${AtestIcons.svg("save", 18)}
                            <span>Sizda tugallanmagan test qoralamasi mavjud: "${this.escapeHtml(dTitle)}"</span>
                        </div>
                        <div style="font-size:13.5px; color:var(--text-secondary); margin-top:2px;">
                            Kiritilgan savollar: <strong>${qCnt} ta</strong> ${drafts.length > 1 ? `(Jami ${drafts.length} ta qoralama)` : ""}
                        </div>
                    </div>
                    <div style="display:flex; gap:10px; flex-wrap:wrap;">
                        <button type="button" class="ios-pill-continue-btn home-banner-resume-draft-btn">
                            ${AtestIcons.svg("pencil", 15)}
                            <span>Davom etish</span>
                        </button>
                        <button type="button" class="ios-pill-cancel-btn home-banner-discard-draft-btn">
                            ${AtestIcons.svg("trash-2", 15)}
                            <span>Bekor qilish</span>
                        </button>
                    </div>
                </div>
            `);
        }

        slot.innerHTML = cardsHtml.join("");

        const resumeSoloBtn = slot.querySelector(".home-banner-resume-solo-btn");
        if (resumeSoloBtn && soloSess) {
            resumeSoloBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.resumeSavedSoloSession(soloSess);
            });
        }
        const cancelSoloBtn = slot.querySelector(".home-banner-cancel-solo-btn");
        if (cancelSoloBtn) {
            cancelSoloBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.openConfirmModal(
                    "Saqlangan testni bekor qilish",
                    "Haqiqatan ham davom ettirilmagan test jarayonini bekor qilib o‘chirmoqchimisiz?",
                    async () => {
                        await AtestStorage.clearSoloSession(uid);
                        this.renderHomeResumeBanners();
                        this.showToast("Davom ettirilmagan test bekor qilindi", "info");
                    }
                );
            });
        }

        const resumeDraftBtn = slot.querySelector(".home-banner-resume-draft-btn");
        if (resumeDraftBtn && drafts.length > 0) {
            resumeDraftBtn.addEventListener("click", () => {
                AtestSound.playClick();
                if (drafts.length === 1) {
                    this.restoreCreatorFromDraft(drafts[0]);
                } else {
                    this.openDraftResumeModal(drafts);
                }
            });
        }
        const discardDraftBtn = slot.querySelector(".home-banner-discard-draft-btn");
        if (discardDraftBtn && drafts.length > 0) {
            discardDraftBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.openConfirmModal(
                    "Qoralamani o‘chirishni tasdiqlang",
                    `Haqiqatan ham saqlangan test qoralamasini ("${drafts[0].title || "Nomsiz qoralama"}") butunlay o‘chirmoqchimisiz?`,
                    async () => {
                        await AtestStorage.deleteCreatorDraft(drafts[0].draft_id);
                        this.renderHomeResumeBanners();
                        this.showToast("Test qoralamasi o‘chirildi", "info");
                    }
                );
            });
        }
    },

    /**
     * 4.4-BO'LIM TALABI: Online test ishlash jarayonini adolatli tiklash
     * Foydalanuvchi sahifani yangilasa yoki 2-savolda chiqib ketib, jamoa 8-savolga yetganda qaytib kirsa:
     * - Serverdagi xona holati (`get_room_state_rpc`) va server vaqti tekshiriladi.
     * - Foydalanuvchi 2-savoldan emas, jamoa hozir ishlayotgan joriy savoldan (masalan 8-savoldan) davom ettiradi.
     * - Agar jamoaviy test tugagan (`FINISHED` / `EXPIRED`) bo'lsa, qayta kira olmaydi va xona yopiladi.
     */
    async checkAndRestoreActiveSessionsOnStartup() {
        if (!AtestState.currentUser) return;

        // 1. Faol online test xonasini tekshirish
        const activeRoom = AtestState.activeRoom;
        if (activeRoom && activeRoom.id) {
            const isHost = activeRoom.host_id === AtestState.currentUser.id;
            this.multiRole = isHost ? "ADMIN" : "PARTICIPANT";

            if (!String(activeRoom.id).startsWith("room_") && AtestState.supabaseClient && AtestState.isOnlineNetwork) {
                await this.refreshRoomStateFromSupabase(activeRoom.id, false);
            }

            const refreshedRoom = AtestState.activeRoom;
            if (!refreshedRoom || refreshedRoom.status === "FINISHED" || refreshedRoom.status === "EXPIRED") {
                AtestState.activeRoom = null;
                try {
                    localStorage.removeItem("atest_active_room_v2");
                } catch (e) {}
                this.renderHomeResumeBanners();
                return;
            }

            AtestState.subscribeRoomRealtime(refreshedRoom.id);
            this.startRoomSyncPolling(refreshedRoom.id);

            if (refreshedRoom.status === "LOBBY") {
                this.openMultiplayerLobbyView();
                if (isHost) this.startPinDisplayCountdown();
            } else if (refreshedRoom.status === "IN_PROGRESS" || refreshedRoom.status === "PAUSED") {
                this.enterMultiplayerGameScreen();
                if (isHost) {
                    this.startAdminRoomHeartbeat();
                } else {
                    const curQNum = (refreshedRoom.current_question_index || 0) + 1;
                    this.showToast(`Jamoaviy online testga qaytdingiz! Jamoa hozir ${curQNum}-savolda.`, "info");
                }
            }
            return;
        }

        // 2. Home sahifasida saqlangan Solo test va Creator qoralamalarini ko'rsatish
        this.renderHomeResumeBanners();
    },

    /* ==========================================================================
       8-BO'LIM: FAYLDAN TEST IMPORT QILISH (.TXT, .DOCX, .PDF) BOSHQARUVI
       ========================================================================== */
    openFileImportModal() {
        if (!this.requireFullAccountOrRedirect()) return;
        this.pendingImportParsedData = null;
        document.getElementById("import-step-upload").classList.remove("hidden");
        document.getElementById("import-step-result").classList.add("hidden");
        document.getElementById("import-progress-box").classList.add("hidden");
        const fileInp = document.getElementById("import-file-input");
        if (fileInp) fileInp.value = "";
        document.getElementById("file-import-modal").classList.remove("hidden");
    },

    async handleImportFileSelected(file) {
        if (!file || typeof AtestImporter === "undefined") return;

        const progBox = document.getElementById("import-progress-box");
        const progLabel = document.getElementById("import-progress-label");
        const progPct = document.getElementById("import-progress-percent");
        const progBar = document.getElementById("import-progress-bar");

        if (progBox) progBox.classList.remove("hidden");
        const updateProg = (pct, msg) => {
            if (progLabel && msg) progLabel.textContent = msg;
            if (progPct) progPct.textContent = `${pct}%`;
            if (progBar) progBar.style.width = `${pct}%`;
        };

        try {
            const parsed = await AtestImporter.parseFile(file, updateProg);
            this.pendingImportParsedData = parsed;

            document.getElementById("import-step-upload").classList.add("hidden");
            document.getElementById("import-step-result").classList.remove("hidden");

            document.getElementById("import-res-filename").textContent = parsed.fileName;
            document.getElementById("import-res-qcount").textContent = `${parsed.totalQuestions} ta`;
            document.getElementById("import-res-correctcount").textContent = `${parsed.totalCorrectOptions} ta`;
            document.getElementById("import-res-errcount").textContent = `${parsed.errorQuestionsCount} ta`;

            document.getElementById("import-config-title").value = parsed.suggestedTitle;
            document.getElementById("import-config-timer-slider").value = 20;
            document.getElementById("import-config-timer-input").value = 20;
            document.getElementById("import-config-shuffle-q").checked = false;
            document.getElementById("import-config-shuffle-o").checked = false;

            const syncChk = document.getElementById("import-config-sync-online");
            const syncSub = document.getElementById("import-config-sync-sub");
            const largeNotice = document.getElementById("import-large-file-notice");
            const errNotice = document.getElementById("import-error-questions-notice");

            if (syncChk) {
                syncChk.disabled = false;
                syncChk.checked = true;
            }
            if (syncSub) {
                syncSub.textContent = `Barcha ${parsed.totalQuestions} ta savol online jamoaviy va offline solo rejimda cheklovsiz ishlaydi`;
            }
            if (largeNotice) {
                if (parsed.totalQuestions > 100) {
                    largeNotice.classList.remove("hidden");
                    largeNotice.innerHTML = `${AtestIcons.svg("circle-check", 16)} <span>Faylda <strong>${parsed.totalQuestions} ta savol</strong> topildi. Katta hajmli testlar optimallashtirilgan rejimda (Online va Offline) cheklovsiz ishlaydi!</span>`;
                } else {
                    largeNotice.classList.add("hidden");
                }
            }

            if (errNotice) {
                if (parsed.errorQuestionsCount > 0) {
                    errNotice.classList.remove("hidden");
                    errNotice.innerHTML = `${AtestIcons.svg("circle-alert", 16)} <span>Diqqat: <strong>${parsed.errorQuestionsCount} ta savolda</strong> kamchilik (masalan, '+' to‘g‘ri javob belgilanmagan yoki variant yetishmaydi) aniqlandi. «Konstruktorda tekshirish / tahrirlash» tugmasini bosib ularni qizil belgilar orqali tuzatishingiz mumkin.</span>`;
                } else {
                    errNotice.classList.add("hidden");
                }
            }

            AtestSound.playQuizCreated();
            this.showToast(`"${parsed.fileName}" muvaffaqiyatli o‘qildi: ${parsed.totalQuestions} ta savol topildi!`, "success");
        } catch (err) {
            if (progBox) progBox.classList.add("hidden");
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Faylni o‘qishda xatolik yuz berdi!", "error");
        }
    },

    transferImportedQuizToCreator() {
        const parsed = this.pendingImportParsedData;
        if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) return;

        const titleVal = document.getElementById("import-config-title").value.trim() || parsed.suggestedTitle;
        const timerVal = Math.min(100, Math.max(5, parseInt(document.getElementById("import-config-timer-input").value, 10) || 20));
        const shuffleQ = document.getElementById("import-config-shuffle-q").checked;
        const shuffleO = document.getElementById("import-config-shuffle-o").checked;
        const syncOnline = document.getElementById("import-config-sync-online").checked;

        this.editorDraftId = "draft_" + (AtestState.currentUser ? AtestState.currentUser.id : "guest") + "_import_" + Date.now();
        this.editorQuizId = null;
        this.editorTitle = titleVal;
        this.editorTime = timerVal;
        this.editorShuffleQ = shuffleQ;
        this.editorShuffleO = shuffleO;
        this.editorSyncOnline = syncOnline;
        this.editorQuestions = JSON.parse(JSON.stringify(parsed.questions));

        // Agar xato aniqlangan savol bo'lsa, birinchi xato savolni darhol ochib ko'rsatamiz
        const firstErrIdx = this.editorQuestions.findIndex(q => q.has_error);
        this.editorCurrentIndex = firstErrIdx !== -1 ? firstErrIdx : 0;

        document.getElementById("file-import-modal").classList.add("hidden");
        this.switchTab("create");
        this.triggerCreatorAutoSave(true);

        if (firstErrIdx !== -1) {
            this.showToast(`Import qilindi! ${firstErrIdx + 1}-savoldagi xatolikni tekshirib to‘g‘rilang.`, "warning");
        } else {
            this.showToast(`Barcha ${this.editorQuestions.length} ta savol test konstruktoriga yuklandi!`, "success");
        }
    },

    async saveImportedQuizDirectly() {
        const parsed = this.pendingImportParsedData;
        if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) return;

        // 6-BO'LIM TALABI: Fayldan import qilingan testni saqlashdan oldin to'liq tekshirish
        for (let i = 0; i < parsed.questions.length; i++) {
            const pq = parsed.questions[i];
            if (!String(pq.question_text || "").trim()) {
                AtestSound.playWrongAnswer();
                this.showToast(`${i + 1}-savol matni bo‘sh! Konstruktorda tekshiring.`, "warning");
                this.transferImportedQuizToCreator();
                return;
            }
            if (!Array.isArray(pq.options) || pq.options.length < 2 || !pq.options.some(o => Boolean(o.is_correct))) {
                AtestSound.playWrongAnswer();
                this.showToast(`${i + 1}-savolda to'g'ri javob belgilanmagan`, "warning");
                this.transferImportedQuizToCreator();
                return;
            }
        }

        if (parsed.errorQuestionsCount > 0) {
            AtestSound.playWrongAnswer();
            this.showToast(`Faylda ${parsed.errorQuestionsCount} ta xato savol bor. Avval Konstruktorda tekshirib tuzating!`, "warning");
            this.transferImportedQuizToCreator();
            return;
        }

        const titleVal = document.getElementById("import-config-title").value.trim() || parsed.suggestedTitle;
        const timerVal = Math.min(180, Math.max(5, parseInt(document.getElementById("import-config-timer-input").value, 10) || 20));
        const shuffleQ = document.getElementById("import-config-shuffle-q").checked;
        const shuffleO = document.getElementById("import-config-shuffle-o").checked;
        const isLargeQuiz = parsed.questions.length > 100;
        const syncOnline = document.getElementById("import-config-sync-online").checked;

        const saveBtn = document.getElementById("import-save-direct-btn");
        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.innerHTML = `${AtestIcons.svg("clock", 17)} <span>Serverga saqlanmoqda...</span>`;
        }

        try {
            const newQuiz = {
                id: "quiz_" + Date.now(),
                author_id: AtestState.currentUser ? AtestState.currentUser.id : "guest",
                author_nickname: AtestState.currentUser ? AtestState.currentUser.nickname : "Muallif",
                title: titleVal,
                time_per_question: timerVal,
                shuffle_questions: shuffleQ,
                shuffle_options: shuffleO,
                is_online_shared: syncOnline,
                is_large_local: isLargeQuiz,
                questions_count: parsed.questions.length,
                solo_plays_count: 0,
                multiplayer_plays_count: 0,
                created_at: AtestState.nowFormatted(),
                questions: parsed.questions.map(q => ({
                    id: q.id,
                    question_text: q.question_text,
                    options: (q.options || []).map(o => ({
                        id: o.id,
                        text: o.text,
                        is_correct: Boolean(o.is_correct)
                    }))
                }))
            };

            // 6.6-talab: Saqlash muvaffaqiyatli tugamaguncha test saqlangan deb ko'rsatilmasin!
            if (syncOnline) {
                await AtestState.saveQuizToBackend(newQuiz, false, true);
                if (AtestState.supabaseClient && newQuiz._serverSyncError && !newQuiz._serverSyncSuccess) {
                    AtestSound.playWrongAnswer();
                    this.showToast(`Testni serverga saqlashda xatolik yuz berdi: ${newQuiz._serverSyncError}`, "error");
                    return;
                }
            }

            if (isLargeQuiz && typeof AtestStorage !== "undefined") {
                await AtestStorage.saveLargeQuizQuestions(newQuiz.id, newQuiz.author_id, newQuiz.questions);
            }

            AtestState.quizzes.unshift(newQuiz);
            AtestState.saveQuizzes();
            document.getElementById("file-import-modal").classList.add("hidden");
            AtestSound.playQuizCreated();
            this.switchTab("home");
            this.showToast(
                syncOnline
                    ? `"${titleVal}" (${parsed.questions.length} ta savol) Supabase serveriga muvaffaqiyatli saqlandi!`
                    : `"${titleVal}" (${parsed.questions.length} ta savol) qurilma xotirasiga saqlandi!`,
                "success"
            );
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Fayldan import qilingan testni saqlashda xatolik!", "error");
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = `${AtestIcons.svg("save", 17)} <span>Darhol Saqlash</span>`;
            }
        }
    },

    /* ==========================================================================
       11-BO'LIM: YUQORI MENYUDA IPHONE USLUBIDAGI HARAKATLANUVCHI INDIKATOR
       (Touch swipe, mouse drag va click animatsiyasi bilan)
       ========================================================================== */
    updateHeaderSlidingIndicator() {
        const nav = document.getElementById("header-ios-segmented-nav");
        const indicator = document.getElementById("header-nav-sliding-indicator");
        if (!nav || !indicator) return;

        const activeBtn = nav.querySelector(".header-nav-pill.active");
        if (!activeBtn || nav.offsetParent === null) {
            nav.classList.remove("has-indicator");
            return;
        }

        nav.classList.add("has-indicator");
        const offsetLeft = activeBtn.offsetLeft;
        const width = activeBtn.offsetWidth;
        indicator.style.width = `${width}px`;
        indicator.style.transform = `translate3d(${offsetLeft - 4}px, 0, 0)`;
    },

    initHeaderSlidingNavigation() {
        const nav = document.getElementById("header-ios-segmented-nav");
        if (!nav || this._headerSlidingBound) return;
        this._headerSlidingBound = true;

        const pills = Array.from(nav.querySelectorAll(".header-nav-pill"));
        const selectPillByClientX = (clientX, switchImmediately = false) => {
            for (const pill of pills) {
                const rect = pill.getBoundingClientRect();
                if (clientX >= rect.left && clientX <= rect.right) {
                    const tab = pill.getAttribute("data-tab");
                    if (tab && tab !== this.currentTab && switchImmediately) {
                        AtestSound.playClick();
                        this.switchTab(tab);
                    }
                    break;
                }
            }
        };

        let isDraggingNav = false;
        nav.addEventListener("touchstart", () => {
            isDraggingNav = true;
        }, { passive: true });

        nav.addEventListener("touchmove", (e) => {
            if (!isDraggingNav || !e.touches || !e.touches[0]) return;
            selectPillByClientX(e.touches[0].clientX, true);
        }, { passive: true });

        nav.addEventListener("touchend", () => {
            isDraggingNav = false;
        }, { passive: true });

        nav.addEventListener("mousedown", () => {
            isDraggingNav = true;
        });

        window.addEventListener("mousemove", (e) => {
            if (!isDraggingNav) return;
            selectPillByClientX(e.clientX, true);
        }, { passive: true });

        window.addEventListener("mouseup", () => {
            isDraggingNav = false;
        }, { passive: true });

        window.addEventListener("resize", () => {
            this.updateHeaderSlidingIndicator();
        }, { passive: true });

        requestAnimationFrame(() => this.updateHeaderSlidingIndicator());
    },

    /* ==========================================================================
       14-BO'LIM: FOYDALANUVCHILARDAN TAKLIF VA MUROJAATLAR QABUL QILISH TIZIMI
       ========================================================================== */
    activeSupportFilter: "all",
    selectedSupportTicketId: null,

    getSupportCategoryLabel(cat) {
        const map = {
            suggestion: "Taklif",
            improvement: "Yaxshilash fikri",
            bug: "Xatolik haqida xabar",
            problem: "Muammo",
            other: "Murojaat"
        };
        return map[cat] || "Murojaat";
    },

    getSupportStatusBadgeHtml(status) {
        if (status === "answered") {
            return `<span class="meta-badge" style="background:var(--success-soft); color:var(--success-color); border-color:#a7f3d0;">Javob berilgan</span>`;
        }
        if (status === "in_progress") {
            return `<span class="meta-badge" style="background:var(--warning-soft); color:var(--warning-color); border-color:#fde68a;">Ko‘rib chiqilmoqda</span>`;
        }
        if (status === "closed") {
            return `<span class="meta-badge" style="background:var(--bg-secondary); color:var(--text-secondary);">Yopilgan</span>`;
        }
        return `<span class="meta-badge" style="background:var(--accent-soft); color:var(--accent-primary); border-color:var(--accent-border);">Ochiq / Yangi</span>`;
    },

    async renderSupportSection(fetchRemote = true) {
        const u = AtestState.currentUser;
        if (!u) return;
        const isAdmin = u.role === "admin";

        const titleEl = document.getElementById("support-page-title");
        const subEl = document.getElementById("support-page-subtitle");
        const newBtn = document.getElementById("support-open-new-modal-btn");
        if (titleEl) {
            titleEl.textContent = isAdmin
                ? "Foydalanuvchilar Taklif va Murojaatlari Markazi"
                : "Taklif va murojaat uchun";
        }
        if (subEl) {
            subEl.textContent = isAdmin
                ? "Barcha foydalanuvchilar murojaatlarini ko‘rish, javob yozish va holatini boshqarish"
                : "Administratorga taklif, xatolik yoki muammo haqida yozing va javoblarni kuzating";
        }
        if (newBtn) {
            newBtn.classList.toggle("hidden", isAdmin);
        }

        const listBox = document.getElementById("support-tickets-list-box");
        const countBadge = document.getElementById("support-total-count-badge");

        const tickets = fetchRemote
            ? await AtestState.fetchSupportTickets(this.activeSupportFilter || "all")
            : (AtestState.supportTickets || []);

        this.renderNavigationByRole();

        if (countBadge) {
            countBadge.textContent = `${tickets.length} ta murojaat`;
        }

        if (!listBox) return;

        if (tickets.length === 0) {
            listBox.innerHTML = `
                <div style="text-align:center; padding:28px 12px; color:var(--text-secondary); font-size:14px;">
                    Hozircha murojaatlar mavjud emas.
                </div>
            `;
            document.getElementById("support-chat-empty-state").classList.remove("hidden");
            document.getElementById("support-chat-active-view").classList.add("hidden");
            return;
        }

        if (!this.selectedSupportTicketId || !tickets.some(t => t.id === this.selectedSupportTicketId)) {
            this.selectedSupportTicketId = tickets[0].id;
        }

        listBox.innerHTML = tickets.map(t => {
            const isSelected = t.id === this.selectedSupportTicketId;
            const isUnread = isAdmin ? !t.is_read_by_admin : !t.is_read_by_user;
            const dt = AtestState.formatDateTimeParts(t.updated_at || t.created_at);
            const msgs = Array.isArray(t.messages) ? t.messages : [];
            const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1].message_text : "";

            return `
                <div class="support-ticket-item ${isSelected ? "active-ticket" : ""} ${isUnread ? "unread-ticket" : ""}" data-ticket-id="${this.escapeHtml(t.id)}">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">
                        <span style="font-size:12px; font-weight:700; color:var(--accent-primary);">${this.escapeHtml(this.getSupportCategoryLabel(t.category))}</span>
                        ${this.getSupportStatusBadgeHtml(t.status)}
                    </div>
                    <div style="font-weight:700; font-size:15px; margin-top:4px; color:var(--text-primary); word-break:break-word;">
                        ${this.escapeHtml(t.subject)}
                    </div>
                    ${isAdmin ? `
                        <div style="font-size:12.5px; color:var(--text-secondary); margin-top:2px;">
                            Foydalanuvchi: <strong>${this.escapeHtml(t.user_nickname || "Foydalanuvchi")}</strong>
                        </div>
                    ` : ``}
                    <div style="font-size:13px; color:var(--text-secondary); margin-top:4px; display:-webkit-box; -webkit-line-clamp:1; -webkit-box-orient:vertical; overflow:hidden;">
                        ${this.escapeHtml(lastMsg)}
                    </div>
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px; font-size:11.5px; color:var(--text-muted);">
                        <span>${this.escapeHtml(dt.date)} • ${this.escapeHtml(dt.time)}</span>
                        ${isUnread ? `<span class="nav-badge">Yangi</span>` : `<span>${msgs.length} xabar</span>`}
                    </div>
                </div>
            `;
        }).join("");

        listBox.querySelectorAll(".support-ticket-item").forEach(item => {
            item.addEventListener("click", () => {
                AtestSound.playClick();
                this.selectedSupportTicketId = item.getAttribute("data-ticket-id");
                this.renderSupportSection(false);
            });
        });

        const activeTicket = tickets.find(t => t.id === this.selectedSupportTicketId);
        this.renderActiveSupportTicketChat(activeTicket);
    },

    renderActiveSupportTicketChat(ticket) {
        const emptyEl = document.getElementById("support-chat-empty-state");
        const activeEl = document.getElementById("support-chat-active-view");
        if (!emptyEl || !activeEl) return;

        if (!ticket) {
            emptyEl.classList.remove("hidden");
            activeEl.classList.add("hidden");
            return;
        }

        emptyEl.classList.add("hidden");
        activeEl.classList.remove("hidden");

        const isAdmin = AtestState.currentUser && AtestState.currentUser.role === "admin";
        if (isAdmin && !ticket.is_read_by_admin) {
            ticket.is_read_by_admin = true;
            AtestState.saveLocalSupportTickets();
            this.renderNavigationByRole();
        } else if (!isAdmin && !ticket.is_read_by_user) {
            ticket.is_read_by_user = true;
            AtestState.saveLocalSupportTickets();
            this.renderNavigationByRole();
        }

        document.getElementById("support-chat-cat-badge").textContent = this.getSupportCategoryLabel(ticket.category);
        document.getElementById("support-chat-status-badge").outerHTML = `<span id="support-chat-status-badge">${this.getSupportStatusBadgeHtml(ticket.status)}</span>`;
        document.getElementById("support-chat-subject").textContent = ticket.subject || "Murojaat";

        const userInfoEl = document.getElementById("support-chat-user-info");
        if (userInfoEl) {
            userInfoEl.textContent = isAdmin ? `Muallif: ${ticket.user_nickname || "Foydalanuvchi"}` : "";
        }

        const adminCtrl = document.getElementById("support-admin-status-controls");
        const statusSel = document.getElementById("support-admin-status-select");
        if (adminCtrl && statusSel) {
            adminCtrl.classList.toggle("hidden", !isAdmin);
            statusSel.value = ticket.status || "open";
        }

        const msgBox = document.getElementById("support-chat-messages-box");
        const msgs = Array.isArray(ticket.messages) ? ticket.messages : [];
        if (msgBox) {
            msgBox.innerHTML = msgs.map(m => {
                const isFromAdmin = m.sender_role === "admin";
                const isMine = (isAdmin && isFromAdmin) || (!isAdmin && !isFromAdmin);
                const dt = AtestState.formatDateTimeParts(m.created_at);
                return `
                    <div class="support-msg-row ${isMine ? "msg-own" : "msg-other"} ${!isMine && isFromAdmin ? "msg-admin-highlight" : ""}">
                        <div class="support-msg-bubble">
                            <div style="font-size:12px; font-weight:700; margin-bottom:3px; opacity:0.9;">
                                ${isFromAdmin ? `🛡️ Administrator (ALIMARDON)` : this.escapeHtml(m.sender_nickname || "Foydalanuvchi")}
                            </div>
                            <div>${this.escapeHtml(m.message_text)}</div>
                        </div>
                        <span class="support-msg-meta">${this.escapeHtml(dt.date)} • ${this.escapeHtml(dt.time)}</span>
                    </div>
                `;
            }).join("");
            msgBox.scrollTop = msgBox.scrollHeight;
        }
    },

    openNewSupportTicketModal() {
        if (!AtestState.currentUser) {
            this.showOnboardingScreen();
            return;
        }
        document.getElementById("support-ticket-category").value = "suggestion";
        document.getElementById("support-ticket-subject").value = "";
        document.getElementById("support-ticket-message").value = "";
        document.getElementById("support-new-ticket-modal").classList.remove("hidden");
    },

    async handleSubmitNewSupportTicket() {
        const cat = document.getElementById("support-ticket-category").value;
        const subj = document.getElementById("support-ticket-subject").value.trim();
        const msg = document.getElementById("support-ticket-message").value.trim();
        const btn = document.getElementById("submit-support-ticket-btn");

        if (!subj) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, murojaat mavzusini kiriting!", "warning");
            return;
        }
        if (!msg) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, xabar matnini yozing!", "warning");
            return;
        }

        if (btn) btn.disabled = true;
        try {
            const created = await AtestState.submitNewSupportTicket(cat, subj, msg);
            document.getElementById("support-new-ticket-modal").classList.add("hidden");
            this.selectedSupportTicketId = created.id;
            AtestSound.playQuizCreated();
            this.showToast("Murojaatingiz administratorga muvaffaqiyatli yuborildi!", "success");
            await this.renderSupportSection(true);
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Murojaat yuborishda xatolik!", "error");
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async handleSendSupportReply() {
        if (!this.selectedSupportTicketId) return;
        const ta = document.getElementById("support-reply-textarea");
        const btn = document.getElementById("support-send-reply-btn");
        const statusSel = document.getElementById("support-admin-status-select");
        const msg = ta ? ta.value.trim() : "";

        if (!msg) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, xabar matnini yozing!", "warning");
            return;
        }

        if (btn) btn.disabled = true;
        try {
            const isAdmin = AtestState.currentUser && AtestState.currentUser.role === "admin";
            const nextStatus = isAdmin ? (statusSel && statusSel.value !== "open" ? statusSel.value : "answered") : null;
            await AtestState.sendSupportTicketReply(this.selectedSupportTicketId, msg, nextStatus);
            if (ta) ta.value = "";
            AtestSound.playHappy();
            this.showToast(isAdmin ? "Javobingiz foydalanuvchiga yuborildi!" : "Xabaringiz yuborildi!", "success");
            await this.renderSupportSection(true);
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Xabar yuborishda xatolik!", "error");
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    bindV8ModernizationEvents() {
        this.initHeaderSlidingNavigation();
        this.bindV9UpgradeEvents();

        // Support (Taklif va murojaatlar) hodisalari
        ["support-open-new-modal-btn", "support-empty-new-btn"].forEach(id => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.addEventListener("click", () => {
                    AtestSound.playClick();
                    this.openNewSupportTicketModal();
                });
            }
        });

        ["close-support-new-modal-btn", "cancel-support-new-modal-btn"].forEach(id => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.addEventListener("click", () => {
                    AtestSound.playClick();
                    document.getElementById("support-new-ticket-modal").classList.add("hidden");
                });
            }
        });

        const submitTicketBtn = document.getElementById("submit-support-ticket-btn");
        if (submitTicketBtn) {
            submitTicketBtn.addEventListener("click", () => {
                this.handleSubmitNewSupportTicket();
            });
        }

        const refreshSupBtn = document.getElementById("support-refresh-btn");
        if (refreshSupBtn) {
            refreshSupBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.renderSupportSection(true);
            });
        }

        document.querySelectorAll(".support-filter-chip").forEach(chip => {
            chip.addEventListener("click", () => {
                AtestSound.playClick();
                this.activeSupportFilter = chip.getAttribute("data-support-filter") || "all";
                document.querySelectorAll(".support-filter-chip").forEach(c => {
                    c.classList.toggle("active", c.getAttribute("data-support-filter") === this.activeSupportFilter);
                });
                this.renderSupportSection(true);
            });
        });

        const sendReplyBtn = document.getElementById("support-send-reply-btn");
        if (sendReplyBtn) {
            sendReplyBtn.addEventListener("click", () => {
                this.handleSendSupportReply();
            });
        }

        const adminStatusSelect = document.getElementById("support-admin-status-select");
        if (adminStatusSelect) {
            adminStatusSelect.addEventListener("change", async () => {
                if (!this.selectedSupportTicketId) return;
                AtestSound.playClick();
                await AtestState.adminUpdateSupportTicketStatus(this.selectedSupportTicketId, adminStatusSelect.value);
                this.showToast("Murojaat holati yangilandi!", "info");
                this.renderSupportSection(false);
            });
        }

        // 12-bo'lim: Tasodifiy matn nusxalashni selektiv cheklash (input va textarea istisno)
        document.addEventListener("copy", (e) => {
            const target = e.target;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable || target.closest(".import-sample-code") || target.closest(".support-msg-bubble"))) {
                return;
            }
            const sel = window.getSelection ? String(window.getSelection()) : "";
            if (sel && sel.length > 0 && (this.currentTab === "solo-play" || this.currentTab === "multi-play")) {
                e.preventDefault();
            }
        });
    },


    /* ==========================================================================
       v9.0 FULL-STACK UPGRADE MODULES:
       - 7-band: Mening testlarim tezkor qidiruv tizimi
       - 9, 10, 11-bandlar: QR kod generatori, 5 daqiqalik muddat va QR orqali qo'shilish
       - 12.1-band: Kompyuter va noutbukda savollar ro'yxati vertikal/gorizontal silliq scroll
       - 13 & 14-bandlar: Testni boshlash sozlamalari, Savollar oralig'i va Takrorlanmas kombinatsiya
       - 18-band: Yaratgan testlarim natijalari tab
       - 19-band: Profil va ro'yxatdan o'tish formalari qoralamasini avtomatik saqlash va tiklash
       ========================================================================== */
    buildRoomQrJoinUrl(room) {
        const base = (window.location && window.location.origin && window.location.origin.startsWith("http"))
            ? window.location.origin
            : ((window.AtestConfig && window.AtestConfig.CONSTANTS && window.AtestConfig.CONSTANTS.SITE_BASE_URL) || "https://atestuz.netlify.app");
        const token = encodeURIComponent((room && room.qr_token) || "");
        const pin = encodeURIComponent((room && room.pin_code) || "");
        return `${base}/?room_token=${token}&pin=${pin}`;
    },

    /**
     * 7-BO'LIM TALABI: Haqiqiy Standart QR Kod (ISO/IEC 18004) generatori.
     * - iPhone Camera, Android Camera va Google Lens orqali 100% o'qiladi.
     * - 4 modulli Quiet Zone (oq hoshiya) va maksimal #000000 / #ffffff kontrastga ega.
     * - Format Information bitlari MSB-first (14 - i) standartida yoziladi.
     */
    generateQrCodeSvg(urlText) {
        const text = String(urlText || "https://atestuz.netlify.app");
        const matrix = this._encodeIsoQrMatrix(text);
        const size = matrix.length;
        const quiet = 4; // ISO/IEC 18004 talabi bo'yicha 4 modul Quiet Zone
        const total = size + quiet * 2;
        let paths = "";
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (matrix[r][c]) {
                    paths += `M${c + quiet},${r + quiet}h1v1h-1z`;
                }
            }
        }
        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="200" height="200" shape-rendering="crispEdges" role="img" aria-label="Online Test QR Code"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${paths}" fill="#000000"/></svg>`;
    },

    _encodeIsoQrMatrix(str) {
        const utf8 = [];
        for (let i = 0; i < str.length; i++) {
            let code = str.charCodeAt(i);
            if (code < 0x80) utf8.push(code);
            else if (code < 0x800) {
                utf8.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
            } else {
                utf8.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
            }
        }
        // ISO/IEC 18004 Version 2..8 (ECC Level L) — uzun URL va tokenlar hech qachon qirqilib qolmasligi uchun
        const vTable = [
            { ver: 2, size: 25, dataBytes: 34,  ecBytes: 10, blocks: 1, align: [6, 18] },
            { ver: 3, size: 29, dataBytes: 55,  ecBytes: 15, blocks: 1, align: [6, 22] },
            { ver: 4, size: 33, dataBytes: 80,  ecBytes: 20, blocks: 1, align: [6, 26] },
            { ver: 5, size: 37, dataBytes: 108, ecBytes: 26, blocks: 1, align: [6, 30] },
            { ver: 6, size: 41, dataBytes: 136, ecBytes: 18, blocks: 2, align: [6, 34] },
            { ver: 7, size: 45, dataBytes: 156, ecBytes: 20, blocks: 2, align: [6, 22, 38] },
            { ver: 8, size: 49, dataBytes: 194, ecBytes: 24, blocks: 2, align: [6, 24, 42] }
        ];
        let cfg = vTable.find(v => utf8.length + 3 <= v.dataBytes) || vTable[vTable.length - 1];
        const dataCapacity = cfg.dataBytes;
        const payload = utf8.slice(0, dataCapacity - 2);

        const bits = [];
        const pushBits = (val, len) => {
            for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
        };
        pushBits(0b0100, 4); // Byte mode (0100)
        pushBits(payload.length, 8);
        payload.forEach(b => pushBits(b, 8));
        pushBits(0, Math.min(4, dataCapacity * 8 - bits.length));
        while (bits.length % 8 !== 0) bits.push(0);

        const dataWords = [];
        for (let i = 0; i < bits.length; i += 8) {
            let b = 0;
            for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
            dataWords.push(b);
        }
        let padToggle = true;
        while (dataWords.length < dataCapacity) {
            dataWords.push(padToggle ? 0xec : 0x11);
            padToggle = !padToggle;
        }

        // Galois Field GF(256) Reed-Solomon ECC
        const gfExp = new Uint8Array(512);
        const gfLog = new Uint8Array(256);
        let x = 1;
        for (let i = 0; i < 255; i++) {
            gfExp[i] = x;
            gfLog[x] = i;
            x <<= 1;
            if (x & 0x100) x ^= 0x11d;
        }
        for (let i = 255; i < 512; i++) gfExp[i] = gfExp[i - 255];
        const gfMul = (a, b) => (a === 0 || b === 0) ? 0 : gfExp[gfLog[a] + gfLog[b]];

        const rsEncode = (msg, ecLen) => {
            let gen = [1];
            for (let i = 0; i < ecLen; i++) {
                const next = new Array(gen.length + 1).fill(0);
                for (let j = 0; j < gen.length; j++) {
                    next[j] ^= gen[j];
                    next[j + 1] ^= gfMul(gen[j], gfExp[i]);
                }
                gen = next;
            }
            const rem = new Array(ecLen).fill(0);
            for (let i = 0; i < msg.length; i++) {
                const factor = msg[i] ^ rem.shift();
                rem.push(0);
                if (factor !== 0) {
                    for (let j = 0; j < ecLen; j++) {
                        rem[j] ^= gfMul(gen[j + 1], factor);
                    }
                }
            }
            return rem;
        };

        let finalCodewords = [];
        if (cfg.blocks === 1) {
            const ec = rsEncode(dataWords, cfg.ecBytes);
            finalCodewords = [...dataWords, ...ec];
        } else {
            const half = dataWords.length / 2;
            const b1 = dataWords.slice(0, half);
            const b2 = dataWords.slice(half);
            const ec1 = rsEncode(b1, cfg.ecBytes);
            const ec2 = rsEncode(b2, cfg.ecBytes);
            for (let i = 0; i < half; i++) finalCodewords.push(b1[i], b2[i]);
            for (let i = 0; i < cfg.ecBytes; i++) finalCodewords.push(ec1[i], ec2[i]);
        }

        const N = cfg.size;
        const grid = Array.from({ length: N }, () => new Array(N).fill(false));
        const reserved = Array.from({ length: N }, () => new Array(N).fill(false));

        const setFinder = (r0, c0) => {
            for (let dr = -1; dr <= 7; dr++) {
                for (let dc = -1; dc <= 7; dc++) {
                    const r = r0 + dr, c = c0 + dc;
                    if (r < 0 || r >= N || c < 0 || c >= N) continue;
                    reserved[r][c] = true;
                    const inOuter = (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) || (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6));
                    const inCenter = (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
                    grid[r][c] = inOuter || inCenter;
                }
            }
        };
        setFinder(0, 0);
        setFinder(0, N - 7);
        setFinder(N - 7, 0);

        // Alignment patterns (skipping overlap with Finder patterns)
        const aPos = cfg.align;
        for (let r of aPos) {
            for (let c of aPos) {
                if (reserved[r][c]) continue;
                for (let dr = -2; dr <= 2; dr++) {
                    for (let dc = -2; dc <= 2; dc++) {
                        reserved[r + dr][c + dc] = true;
                        grid[r + dr][c + dc] = (Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0));
                    }
                }
            }
        }

        // Timing patterns
        for (let i = 8; i < N - 8; i++) {
            reserved[6][i] = reserved[i][6] = true;
            grid[6][i] = grid[i][6] = (i % 2 === 0);
        }
        // Dark module & format areas
        for (let i = 0; i < 9; i++) {
            if (i < N) { reserved[8][i] = true; reserved[i][8] = true; }
        }
        for (let i = 0; i < 8; i++) {
            reserved[8][N - 1 - i] = true;
            reserved[N - 1 - i][8] = true;
        }
        grid[N - 8][8] = true;

        // Version information (for Version >= 7)
        if (cfg.ver >= 7) {
            const verInfoTable = { 7: 0x07c94, 8: 0x085bc };
            const vBits = verInfoTable[cfg.ver] || 0;
            for (let i = 0; i < 18; i++) {
                const bit = Boolean((vBits >>> i) & 1);
                const r = Math.floor(i / 3);
                const c = (N - 11) + (i % 3);
                reserved[r][c] = reserved[c][r] = true;
                grid[r][c] = grid[c][r] = bit;
            }
        }

        // Place data bits
        const allBits = [];
        finalCodewords.forEach(b => {
            for (let i = 7; i >= 0; i--) allBits.push((b >>> i) & 1);
        });
        let bitIdx = 0;
        let up = true;
        for (let col = N - 1; col > 0; col -= 2) {
            if (col === 6) col--;
            for (let step = 0; step < N; step++) {
                const row = up ? (N - 1 - step) : step;
                for (let dc = 0; dc < 2; dc++) {
                    const c = col - dc;
                    if (!reserved[row][c]) {
                        let bit = bitIdx < allBits.length ? Boolean(allBits[bitIdx++]) : false;
                        // Mask 0: (row + c) % 2 === 0
                        if ((row + c) % 2 === 0) bit = !bit;
                        grid[row][c] = bit;
                    }
                }
            }
            up = !up;
        }

        // MUHIM TUZATISH: Format info for ECC Level L (01) and Mask 0 (000) -> 0x77c4
        // ISO/IEC 18004 standarti bo'yicha [8,0] va [N-1,8] koordinatalariga 14-bit (MSB), [0,8] va [8,N-1] ga esa 0-bit (LSB) yozilishi SHART!
        const fmt = 0x77c4;
        const fmtCoords1 = [
            [8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],
            [7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]
        ];
        const fmtCoords2 = [
            [N-1,8],[N-2,8],[N-3,8],[N-4,8],[N-5,8],[N-6,8],[N-7,8],
            [8,N-8],[8,N-7],[8,N-6],[8,N-5],[8,N-4],[8,N-3],[8,N-2],[8,N-1]
        ];
        for (let i = 0; i < 15; i++) {
            const bit = Boolean((fmt >>> (14 - i)) & 1);
            const [r1, c1] = fmtCoords1[i];
            const [r2, c2] = fmtCoords2[i];
            grid[r1][c1] = bit;
            grid[r2][c2] = bit;
        }
        return grid;
    },

    /* ==========================================================================
       2 & 6-BO'LIMLAR: TESTNI BOSHLASH SOZLAMALARI, SAVOLLAR SONI VA KOMBINATORIKA
       ========================================================================== */
    loadSavedStartSettingsPrefs() {
        try {
            const raw = localStorage.getItem("atest_start_settings_prefs_v2");
            return raw ? JSON.parse(raw) : {};
        } catch (e) {
            return {};
        }
    },

    saveStartSettingsPrefs(prefs) {
        try {
            localStorage.setItem("atest_start_settings_prefs_v2", JSON.stringify(prefs || {}));
        } catch (e) {}
    },

    updateStartSettingsCloudBadgeUI(quiz) {
        const badge = document.getElementById("start-settings-cloud-status-badge");
        const syncNowBtn = document.getElementById("start-settings-sync-now-btn");
        if (!quiz) return;
        const isSyncedUuid = quiz.id && !String(quiz.id).startsWith("quiz_");
        if (badge) {
            badge.textContent = isSyncedUuid ? "✓ Serverda saqlangan" : "Lokal (Serverga yuklanmagan)";
            badge.style.background = isSyncedUuid ? "var(--success-soft)" : "var(--warning-soft)";
            badge.style.color = isSyncedUuid ? "var(--success-color)" : "var(--warning-color)";
        }
        if (syncNowBtn) {
            syncNowBtn.classList.toggle("hidden", isSyncedUuid);
        }
    },

    openQuizStartSettingsModal(quizOrId, forcedMode = null) {
        const quiz = typeof quizOrId === "object" && quizOrId !== null
            ? quizOrId
            : AtestState.quizzes.find(q => q.id === quizOrId);
        if (!quiz) return;
        this.pendingStartQuizId = quiz.id;
        this.pendingStartQuizObj = quiz;
        const modal = document.getElementById("quiz-start-settings-modal");
        if (!modal) return;

        const prefs = this.loadSavedStartSettingsPrefs();
        const quizPrefs = (prefs.byQuiz && prefs.byQuiz[quiz.id]) || {};
        const totalQs = Array.isArray(quiz.questions) && quiz.questions.length > 0
            ? quiz.questions.length
            : (quiz.questions_count || 1);

        this.pendingStartModeChoice = forcedMode || prefs.lastMode || "solo";
        this.updateStartSettingsModeUI(this.pendingStartModeChoice);
        this.updateStartSettingsCloudBadgeUI(quiz);

        const titleEl = document.getElementById("start-settings-quiz-title");
        const timerSlider = document.getElementById("start-settings-timer-slider");
        const timerInput = document.getElementById("start-settings-timer-input");
        const shufQ = document.getElementById("start-settings-shuffle-q");
        const shufO = document.getElementById("start-settings-shuffle-o");
        const syncOnline = document.getElementById("start-settings-sync-online");
        const allQsChk = document.getElementById("start-settings-all-questions");
        const qCountInp = document.getElementById("start-settings-question-count");
        const rangeStartInp = document.getElementById("start-settings-range-start");
        const rangeEndInp = document.getElementById("start-settings-range-end");
        const uniqueComboChk = document.getElementById("start-settings-unique-combo");

        if (titleEl) titleEl.value = quiz.title || "";
        const timeSec = quizPrefs.timePerQuestion || prefs.timePerQuestion || quiz.time_per_question || 20;
        if (timerSlider) timerSlider.value = Math.min(120, Math.max(5, timeSec));
        if (timerInput) timerInput.value = Math.min(180, Math.max(5, timeSec));
        if (shufQ) {
            shufQ.checked = quizPrefs.shuffleQuestions !== undefined
                ? Boolean(quizPrefs.shuffleQuestions)
                : (prefs.shuffleQuestions !== undefined ? Boolean(prefs.shuffleQuestions) : Boolean(quiz.shuffle_questions));
        }
        if (shufO) {
            shufO.checked = quizPrefs.shuffleOptions !== undefined
                ? Boolean(quizPrefs.shuffleOptions)
                : (prefs.shuffleOptions !== undefined ? Boolean(prefs.shuffleOptions) : (quiz.shuffle_options !== false));
        }
        if (syncOnline) syncOnline.checked = quiz.is_online_shared !== false;

        // Savollar soni va oralig'i — avvalgi tanlangan qiymatlarni saqlab qolish!
        const savedAll = quizPrefs.allQuestions !== undefined ? Boolean(quizPrefs.allQuestions) : true;
        const savedStart = Math.max(1, Math.min(totalQs, parseInt(quizPrefs.rangeStart, 10) || 1));
        const savedEnd = Math.max(savedStart, Math.min(totalQs, parseInt(quizPrefs.rangeEnd, 10) || totalQs));
        const maxInRange = savedEnd - savedStart + 1;
        const savedCount = Math.max(1, Math.min(maxInRange, parseInt(quizPrefs.questionCount, 10) || maxInRange));

        if (allQsChk) allQsChk.checked = savedAll;
        if (rangeStartInp) {
            rangeStartInp.min = 1;
            rangeStartInp.max = totalQs;
            rangeStartInp.value = savedAll ? 1 : savedStart;
        }
        if (rangeEndInp) {
            rangeEndInp.min = 1;
            rangeEndInp.max = totalQs;
            rangeEndInp.value = savedAll ? totalQs : savedEnd;
        }
        if (qCountInp) {
            qCountInp.min = 1;
            qCountInp.max = totalQs;
            qCountInp.value = savedAll ? totalQs : savedCount;
        }
        if (uniqueComboChk) {
            uniqueComboChk.checked = quizPrefs.uniqueCombination !== undefined
                ? Boolean(quizPrefs.uniqueCombination)
                : Boolean(prefs.uniqueCombination);
        }

        this.syncPresetButtonsHighlight(savedAll ? "all" : savedCount, totalQs);
        this.updateStartSettingsRangeUI(totalQs);
        modal.classList.remove("hidden");
    },

    syncPresetButtonsHighlight(activeVal, totalQs = 1) {
        const bar = document.getElementById("start-settings-qcount-presets");
        if (!bar) return;
        const strVal = String(activeVal);
        const standardSet = new Set(["all", "10", "15", "20", "25", "30"]);
        bar.querySelectorAll(".qcount-preset-btn").forEach(btn => {
            const btnVal = btn.getAttribute("data-qcount");
            if (btnVal !== "all" && btnVal !== "custom") {
                const num = parseInt(btnVal, 10);
                btn.disabled = num > totalQs;
                btn.style.opacity = num > totalQs ? "0.42" : "1";
            }
            if (strVal === "all") {
                btn.classList.toggle("active", btnVal === "all");
            } else if (standardSet.has(strVal) && parseInt(strVal, 10) <= totalQs) {
                btn.classList.toggle("active", btnVal === strVal);
            } else {
                btn.classList.toggle("active", btnVal === "custom");
            }
        });
    },

    updateStartSettingsModeUI(mode) {
        this.pendingStartModeChoice = mode === "multi" ? "multi" : "solo";
        const soloTab = document.getElementById("start-mode-tab-solo");
        const multiTab = document.getElementById("start-mode-tab-multi");
        const uniqueRow = document.getElementById("start-settings-unique-combo-row");
        if (soloTab) soloTab.classList.toggle("active", this.pendingStartModeChoice === "solo");
        if (multiTab) multiTab.classList.toggle("active", this.pendingStartModeChoice === "multi");
        if (uniqueRow) uniqueRow.classList.toggle("hidden", this.pendingStartModeChoice !== "multi");
        this.updateCombinatorialMathBannerUI();
    },

    updateCombinatorialMathBannerUI() {
        const banner = document.getElementById("start-settings-combo-math-info");
        const uniqueChk = document.getElementById("start-settings-unique-combo");
        if (!banner) return;
        if (this.pendingStartModeChoice !== "multi" || !uniqueChk || !uniqueChk.checked) {
            banner.classList.add("hidden");
            return;
        }

        const quiz = AtestState.quizzes.find(q => q.id === this.pendingStartQuizId) || this.pendingStartQuizObj;
        const totalQs = quiz && Array.isArray(quiz.questions) && quiz.questions.length > 0
            ? quiz.questions.length
            : (quiz ? quiz.questions_count || 1 : 1);
        const allQsChk = document.getElementById("start-settings-all-questions");
        const startInp = document.getElementById("start-settings-range-start");
        const endInp = document.getElementById("start-settings-range-end");
        const qCountInp = document.getElementById("start-settings-question-count");

        const isAll = !allQsChk || allQsChk.checked;
        const sVal = isAll ? 1 : Math.max(1, parseInt(startInp?.value || "1", 10) || 1);
        const eVal = isAll ? totalQs : Math.min(totalQs, Math.max(sVal, parseInt(endInp?.value || String(totalQs), 10) || totalQs));
        const poolN = Math.max(1, eVal - sVal + 1);
        const targetK = poolN;
        if (qCountInp) qCountInp.value = String(poolN);

        const cap = AtestState.computeCombinatorialCapacity(poolN, targetK, 35);
        banner.classList.remove("hidden", "combo-math-ok", "combo-math-warn");

        const fmtBig = (num) => {
            if (num >= 1e9) return "1 000 000 000+";
            return Number(num).toLocaleString("ru-RU");
        };

        if (cap.isGuaranteedForRoom) {
            banner.classList.add("combo-math-ok");
            banner.innerHTML = `
                ✓ <strong>Matematik kafolat tasdiqlandi:</strong> Bazada <strong>N = ${cap.n}</strong> ta savol, har bir ishtirokchiga <strong>K = ${cap.k}</strong> ta savol.
                To‘plamlar kombinatsiyasi <strong>C(${cap.n}, ${cap.k}) = ${fmtBig(cap.combinationsCnk)}</strong> ta,
                tartiblangan ketma-ketliklar <strong>P(${cap.n}, ${cap.k}) = ${fmtBig(cap.permutationsPnk)}</strong> ta.
                Barcha <strong>35 nafar ishtirokchiga 100% takrorlanmaydigan individual variant</strong> kafolatlanadi!
            `;
        } else {
            banner.classList.add("combo-math-warn");
            banner.innerHTML = `
                ⚠️ <strong>Administrator uchun ogohlantirish:</strong> Tanlangan savollar sonida (N = ${cap.n}, K = ${cap.k}) maksimal mumkin bo‘lgan
                takrorlanmas kombinatsiyalar soni <strong>P(${cap.n}, ${cap.k}) = ${cap.permutationsPnk} ta</strong> (35 ishtirokchi uchun yetarli emas!).
                35 kishiga to‘liq takrorlanmaslikni kafolatlash uchun kamida <strong>5 ta savol</strong> tanlang.
            `;
        }
    },

    updateStartSettingsRangeUI(totalQsOverride = null) {
        const quiz = AtestState.quizzes.find(q => q.id === this.pendingStartQuizId) || this.pendingStartQuizObj;
        const totalQs = totalQsOverride || (quiz && Array.isArray(quiz.questions) && quiz.questions.length > 0 ? quiz.questions.length : (quiz ? quiz.questions_count || 1 : 1));
        const allQsChk = document.getElementById("start-settings-all-questions");
        const wrap = document.getElementById("start-settings-range-inputs-wrap");
        const qCountInp = document.getElementById("start-settings-question-count");
        const startInp = document.getElementById("start-settings-range-start");
        const endInp = document.getElementById("start-settings-range-end");
        const summaryEl = document.getElementById("start-settings-range-summary");
        const hintEl = document.getElementById("start-settings-total-q-hint");

        if (hintEl) {
            hintEl.textContent = `Test bazasida jami ${totalQs} ta savol mavjud`;
        }
        const isAll = !allQsChk || allQsChk.checked;
        if (wrap) {
            wrap.classList.toggle("hidden", isAll);
        }
        if (isAll) {
            if (summaryEl) {
                summaryEl.textContent = `Barcha savollar tanlangan: Jami ${totalQs} ta savol (1 dan ${totalQs} gacha)`;
                summaryEl.style.color = "var(--accent-primary)";
            }
            this.syncPresetButtonsHighlight("all", totalQs);
            this.updateCombinatorialMathBannerUI();
            return;
        }

        const sVal = parseInt(startInp ? startInp.value : "1", 10) || 1;
        const eVal = parseInt(endInp ? endInp.value : String(totalQs), 10) || totalQs;
        if (sVal < 1 || eVal > totalQs || sVal > eVal) {
            if (summaryEl) {
                summaryEl.textContent = `Oraliq xato! 1 dan ${totalQs} gacha to‘g‘ri oraliq kiriting.`;
                summaryEl.style.color = "var(--danger-color)";
            }
            this.updateCombinatorialMathBannerUI();
            return;
        }

        const rangeLen = eVal - sVal + 1;
        if (qCountInp) qCountInp.value = String(rangeLen);

        if (summaryEl) {
            summaryEl.textContent = `Tanlangan oraliq: ${sVal}-savoldan ${eVal}-savolgacha • Avtomatik hisoblangan savollar soni: ${rangeLen} ta`;
            summaryEl.style.color = "var(--success-color)";
        }
        this.updateCombinatorialMathBannerUI();
    },

    async handleIndependentQuizCloudSync() {
        const quiz = AtestState.quizzes.find(q => q.id === this.pendingStartQuizId) || this.pendingStartQuizObj;
        if (!quiz) return;
        const syncNowBtn = document.getElementById("start-settings-sync-now-btn");
        if (syncNowBtn) {
            syncNowBtn.disabled = true;
            syncNowBtn.innerHTML = `<span>Yuklanmoqda...</span>`;
        }
        try {
            quiz.is_online_shared = true;
            await AtestState.saveQuizToBackend(quiz, false, true);
            this.pendingStartQuizId = quiz.id;
            this.pendingStartQuizObj = quiz;
            AtestState.saveQuizzes();
            this.updateStartSettingsCloudBadgeUI(quiz);
            this.renderHomeQuizzes();
            AtestSound.playQuizCreated();
            this.showToast("Test savollarni aralashtirish sozlamasiga ta'sir qilmasdan serverga yuklandi!", "success");
        } catch (err) {
            this.showToast(err.message || "Serverga yuklashda xatolik!", "error");
        } finally {
            if (syncNowBtn) {
                syncNowBtn.disabled = false;
                syncNowBtn.innerHTML = `<svg class="lucide-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg><span>Yuklash</span>`;
            }
        }
    },

    async handleConfirmStartQuizFromSettings() {
        const quiz = AtestState.quizzes.find(q => q.id === this.pendingStartQuizId) || this.pendingStartQuizObj;
        if (!quiz) return;

        const totalQs = Array.isArray(quiz.questions) && quiz.questions.length > 0
            ? quiz.questions.length
            : (quiz.questions_count || 1);

        const titleVal = (document.getElementById("start-settings-quiz-title")?.value || "").trim() || quiz.title;
        let timeSec = parseInt(document.getElementById("start-settings-timer-input")?.value || "20", 10) || 20;
        timeSec = Math.min(180, Math.max(5, timeSec));

        const shuffleQuestions = Boolean(document.getElementById("start-settings-shuffle-q")?.checked);
        const shuffleOptions = Boolean(document.getElementById("start-settings-shuffle-o")?.checked);
        const syncOnline = Boolean(document.getElementById("start-settings-sync-online")?.checked);
        const allQuestions = Boolean(document.getElementById("start-settings-all-questions")?.checked);
        const rangeStart = parseInt(document.getElementById("start-settings-range-start")?.value || "1", 10) || 1;
        const rangeEnd = parseInt(document.getElementById("start-settings-range-end")?.value || String(totalQs), 10) || totalQs;
        const rawQCount = parseInt(document.getElementById("start-settings-question-count")?.value || String(totalQs), 10) || totalQs;
        const uniqueCombination = Boolean(document.getElementById("start-settings-unique-combo")?.checked);

        if (!allQuestions) {
            if (rangeStart < 1 || rangeEnd > totalQs || rangeStart > rangeEnd) {
                AtestSound.playWrongAnswer();
                this.showToast(`Savollar oralig'ini 1 va ${totalQs} orasida to'g'ri kiriting (Boshlanish <= Tugash)!`, "warning");
                return;
            }
        }

        const effRangeStart = allQuestions ? 1 : rangeStart;
        const effRangeEnd = allQuestions ? totalQs : rangeEnd;
        const rangePoolLen = effRangeEnd - effRangeStart + 1;
        const questionCount = allQuestions ? totalQs : rangePoolLen;

        // 6.3-BO'LIM TALABI: Kombinatsiyalar yetarli bo'lmasa administratorni ogohlantirish
        if (this.pendingStartModeChoice === "multi" && uniqueCombination) {
            const cap = AtestState.computeCombinatorialCapacity(rangePoolLen, questionCount, 35);
            if (!cap.isGuaranteedForRoom) {
                this.showToast(
                    `Diqqat: Tanlangan ${questionCount} ta savolda maksimal ${cap.permutationsPnk} ta takrorlanmas kombinatsiya mavjud (35 kishi uchun kamida 5 ta savol tavsiya etiladi).`,
                    "warning"
                );
            }
        }

        // Sozlamalarni global va har bir test uchun alohida xotirada saqlab qolish (2.1-talab)
        const existingPrefs = this.loadSavedStartSettingsPrefs();
        const byQuiz = existingPrefs.byQuiz || {};
        byQuiz[quiz.id] = {
            timePerQuestion: timeSec,
            shuffleQuestions,
            shuffleOptions,
            allQuestions,
            rangeStart: effRangeStart,
            rangeEnd: effRangeEnd,
            questionCount,
            uniqueCombination
        };
        this.saveStartSettingsPrefs({
            lastMode: this.pendingStartModeChoice,
            timePerQuestion: timeSec,
            shuffleQuestions,
            shuffleOptions,
            uniqueCombination,
            byQuiz
        });

        quiz.title = titleVal;
        quiz.time_per_question = timeSec;
        quiz.shuffle_questions = shuffleQuestions;
        quiz.shuffle_options = shuffleOptions;
        quiz.is_online_shared = syncOnline;
        AtestState.saveQuizzes();

        // MUHIM: Serverga yuklash savollarni aralashtirish ro'yxatini buzmasligi uchun asl nusxani saqlab turamiz
        if (syncOnline && String(quiz.id).startsWith("quiz_")) {
            await AtestState.saveQuizToBackend(quiz, false, true);
            this.pendingStartQuizId = quiz.id;
            byQuiz[quiz.id] = byQuiz[this.pendingStartQuizId] || byQuiz[quiz.id];
            this.saveStartSettingsPrefs({
                lastMode: this.pendingStartModeChoice,
                timePerQuestion: timeSec,
                shuffleQuestions,
                shuffleOptions,
                uniqueCombination,
                byQuiz
            });
            AtestState.saveQuizzes();
        }

        const startOptions = {
            quizTitle: titleVal,
            timePerQuestion: timeSec,
            shuffleQuestions,
            shuffleOptions,
            syncOnline,
            allQuestions,
            rangeStart: effRangeStart,
            rangeEnd: effRangeEnd,
            questionCount,
            uniqueCombination
        };

        document.getElementById("quiz-start-settings-modal").classList.add("hidden");

        if (this.pendingStartModeChoice === "multi") {
            await this.createOnlineRoomAsAdmin(quiz.id, startOptions);
        } else {
            await this.startSoloQuiz(quiz.id, true, startOptions);
        }
    },

    /* ==========================================================================
       7.2-BO'LIM: QR KOD SKANER QILINGANDA ISM KIRITIB BEVOSITA XONAGA KIRISH
       ========================================================================== */
    async checkUrlQrRoomTokenOnStartup() {
        try {
            const params = new URLSearchParams(window.location.search || "");
            const roomToken = (params.get("room_token") || "").trim();
            const urlPin = (params.get("pin") || "").replace(/\D/g, "").trim();

            if (!roomToken && !urlPin) return;

            this.pendingQrRoomToken = { roomToken, urlPin };

            if (window.history && window.history.replaceState) {
                window.history.replaceState({}, document.title, window.location.pathname);
            }

            // Agar foydalanuvchi hali tizimga kirmagan bo'lsa, faqat ism kiritish oynasini (#qr-nickname-modal) ko'rsatamiz
            if (!AtestState.currentUser) {
                const modal = document.getElementById("qr-nickname-modal");
                const inp = document.getElementById("qr-guest-nickname-input");
                if (modal) {
                    modal.classList.remove("hidden");
                    setTimeout(() => { if (inp) inp.focus(); }, 60);
                }
                return;
            }

            await this.executeJoinRoomFromQrToken(roomToken, urlPin);
        } catch (e) {
            console.warn("[ATest QR Join] URL token tekshiruvida xato:", e);
        }
    },

    async handleConfirmQrGuestNickname() {
        const inp = document.getElementById("qr-guest-nickname-input");
        const nick = inp ? inp.value.trim() : "";
        if (!nick) {
            AtestSound.playWrongAnswer();
            this.showToast("Iltimos, online xonaga kirish uchun ismingizni kiriting!", "warning");
            return;
        }
        const btn = document.getElementById("confirm-qr-nickname-join-btn");
        if (btn) btn.disabled = true;
        try {
            await AtestState.registerUserByName(nick, true);
            document.getElementById("qr-nickname-modal").classList.add("hidden");
            this.hideOnboardingScreen();
            this.renderHeaderUser();
            this.renderNavigationByRole();

            if (this.pendingQrRoomToken) {
                const { roomToken, urlPin } = this.pendingQrRoomToken;
                this.pendingQrRoomToken = null;
                await this.executeJoinRoomFromQrToken(roomToken, urlPin);
            }
        } catch (err) {
            AtestSound.playWrongAnswer();
            this.showToast(err.message || "Ismni saqlashda xatolik!", "error");
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    /**
     * 7.2 & 7.3-BO'LIM TALABI: Ism tasdiqlangandan keyin PIN kiritish oynasiga o'tmasdan
     * bevosita aynan o'sha Online Room ichiga (Lobby yoki o'yin ekraniga) olib kirish!
     */
    async executeJoinRoomFromQrToken(roomToken, fallbackPin = "") {
        if (!AtestState.currentUser) return;
        await AtestState.ensureCurrentUserSyncedToServer();
        const participantDisplayName = AtestState.getUserDisplayName(AtestState.currentUser) || "Ishtirokchi";

        if (roomToken && AtestState.supabaseClient) {
            try {
                const { data: rpcJoin, error: rpcErr } = await AtestState.supabaseClient.rpc("join_room_by_qr_token", {
                    p_qr_token: roomToken,
                    p_nickname: participantDisplayName,
                    p_user_id: AtestState.currentUser.id
                });
                if (!rpcErr && rpcJoin && rpcJoin.room) {
                    this.stopMultiplayerIntervals();
                    this.multiRole = rpcJoin.is_host ? "ADMIN" : "PARTICIPANT";
                    this.multiMyAnswersLog = [];

                    const initialParticipants = Array.isArray(rpcJoin.participants)
                        ? rpcJoin.participants.map(p => ({
                            user_id: p.user_id,
                            nickname: p.nickname_at_runtime || p.nickname || "Ishtirokchi",
                            first_name: p.first_name_at_runtime || p.first_name || p.nickname_at_runtime || "Ishtirokchi",
                            avatar_url: p.avatar_url_at_runtime || p.avatar_url || null,
                            role: p.role_at_runtime || p.role || "user",
                            special_frame: p.special_frame_at_runtime || p.special_frame || "none",
                            avatar: (p.nickname_at_runtime || p.nickname || "U").slice(0, 2).toUpperCase(),
                            score: p.total_score || p.score || 0,
                            correct_count: p.correct_count || 0,
                            wrong_count: p.wrong_count || 0,
                            unanswered_count: p.unanswered_count || 0,
                            total_time_sec: Math.round((p.total_time_ms || 0) / 1000),
                            correct_time_ms: typeof p.correct_time_ms === "number" ? p.correct_time_ms : 0,
                            correct_time_sec: typeof p.correct_time_sec === "number" ? Number(p.correct_time_sec) : Number(((p.correct_time_ms || 0) / 1000).toFixed(1)),
                            answered_q_index: typeof p.answered_question_index === "number" ? p.answered_question_index : -1,
                            assigned_question_ids: Array.isArray(p.assigned_question_ids) ? p.assigned_question_ids : null,
                            answers_log: Array.isArray(p.answers_log) ? p.answers_log : []
                        }))
                        : [];

                    const timePerQ = rpcJoin.room.custom_time_per_question || (rpcJoin.quiz && rpcJoin.quiz.time_per_question) || 20;
                    AtestState.activeRoom = {
                        id: rpcJoin.room.id,
                        pin_code: rpcJoin.room.pin_code,
                        qr_token: rpcJoin.room.qr_token || roomToken,
                        quiz_id: rpcJoin.room.quiz_id,
                        quiz_title: (rpcJoin.quiz && rpcJoin.quiz.title) || "Online Test",
                        author_nickname: (rpcJoin.quiz && rpcJoin.quiz.author_nickname) || "Tashkilotchi",
                        host_id: rpcJoin.room.host_id,
                        time_per_question: timePerQ,
                        unique_combination: Boolean(rpcJoin.room.unique_combination),
                        questions_per_participant: rpcJoin.room.questions_per_participant || (Array.isArray(rpcJoin.questions) ? rpcJoin.questions.length : 1),
                        status: rpcJoin.room.status || "LOBBY",
                        current_question_index: rpcJoin.room.current_question_index || 0,
                        remaining_seconds: typeof rpcJoin.computed_remaining_seconds === "number" ? rpcJoin.computed_remaining_seconds : timePerQ,
                        computed_remaining_ms: (typeof rpcJoin.computed_remaining_seconds === "number" ? rpcJoin.computed_remaining_seconds : timePerQ) * 1000,
                        pin_display_until: new Date(rpcJoin.room.pin_display_until).getTime(),
                        pin_expires_at: new Date(rpcJoin.room.pin_expires_at).getTime(),
                        questions: Array.isArray(rpcJoin.questions) ? rpcJoin.questions : [],
                        participants: initialParticipants
                    };

                    await this.refreshRoomStateFromSupabase(rpcJoin.room.id, false);
                    AtestState.subscribeRoomRealtime(rpcJoin.room.id);
                    this.startRoomSyncPolling(rpcJoin.room.id);
                    AtestSound.playJoinSuccess();

                    if (AtestState.activeRoom.status === "IN_PROGRESS" || AtestState.activeRoom.status === "PAUSED") {
                        this.enterMultiplayerGameScreen();
                    } else {
                        this.openMultiplayerLobbyView();
                    }
                    this.showToast("QR-kod orqali Online xonaga to‘g‘ridan-to‘g‘ri qo‘shildingiz!", "success");
                    return;
                } else if (rpcErr && !fallbackPin) {
                    this.showToast(rpcErr.message || "QR kod muddati tugagan yoki xona yopilgan!", "error");
                    return;
                }
            } catch (e) {
                console.warn("[ATest QR Join] join_room_by_qr_token xatosi:", e);
            }
        }

        if (fallbackPin && /^\d{6}$/.test(fallbackPin)) {
            const pinInp = document.getElementById("join-pin-input");
            if (pinInp) pinInp.value = fallbackPin;
            await this.joinOnlineRoomByPin();
        }
    },

    /* ==========================================================================
       5-BO'LIM: LIQUID GLASS WATER RIPPLE VA TOUCH FEEDBACK MEXANIZMI
       ========================================================================== */
    initLiquidGlassRippleEffects() {
        if (this._liquidRippleBound) return;
        this._liquidRippleBound = true;

        const selector = ".btn-primary, .btn-success, .btn-secondary, .btn-warning, .btn-danger, .solo-pause-icon-btn, .ios-action-btn, .liquid-glass-btn";
        const triggerRipple = (e) => {
            const btn = e.target && e.target.closest ? e.target.closest(selector) : null;
            if (!btn || btn.disabled) return;
            const rect = btn.getBoundingClientRect();
            const clientX = (e.touches && e.touches[0]) ? e.touches[0].clientX : e.clientX;
            const clientY = (e.touches && e.touches[0]) ? e.touches[0].clientY : e.clientY;
            if (typeof clientX === "number" && typeof clientY === "number" && rect.width > 0) {
                const x = Math.round(clientX - rect.left);
                const y = Math.round(clientY - rect.top);
                btn.style.setProperty("--ripple-x", `${x}px`);
                btn.style.setProperty("--ripple-y", `${y}px`);
            } else {
                btn.style.setProperty("--ripple-x", "50%");
                btn.style.setProperty("--ripple-y", "50%");
            }
            btn.classList.remove("liquid-ripple-active");
            void btn.offsetWidth;
            btn.classList.add("liquid-ripple-active");
            clearTimeout(btn._rippleCleanupTimer);
            btn._rippleCleanupTimer = setTimeout(() => {
                btn.classList.remove("liquid-ripple-active");
            }, 600);
        };

        document.addEventListener("pointerdown", triggerRipple, { passive: true });
    },

    /* ==========================================================================
       19-BO'LIM: PROFIL VA RO'YXATDAN O'TISH FORMALARINI AVTOMATIK SAQLASH
       ========================================================================== */
    initFormDraftPersistence() {
        const draftKey = "atest_profile_reg_draft_v1";
        const safeFields = [
            "welcome-name-input",
            "auth-login-username",
            "prof-edit-firstname",
            "prof-edit-lastname",
            "prof-edit-nickname",
            "prof-edit-institution",
            "prof-edit-birthyear",
            "prof-edit-status",
            "prof-edit-login"
        ];

        try {
            const raw = sessionStorage.getItem(draftKey) || localStorage.getItem(draftKey);
            if (raw) {
                const saved = JSON.parse(raw);
                safeFields.forEach(id => {
                    const el = document.getElementById(id);
                    if (el && saved[id] && !el.value) {
                        el.value = saved[id];
                    }
                });
            }
        } catch (e) {}

        const persistDraftNow = () => {
            try {
                const data = {};
                safeFields.forEach(id => {
                    const el = document.getElementById(id);
                    if (el && el.value) {
                        data[id] = el.value;
                    }
                });
                const json = JSON.stringify(data);
                sessionStorage.setItem(draftKey, json);
                localStorage.setItem(draftKey, json);
            } catch (e) {}
        };

        safeFields.forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener("input", persistDraftNow);
                el.addEventListener("change", persistDraftNow);
            }
        });
    },

    clearFormDraftPersistence() {
        try {
            sessionStorage.removeItem("atest_profile_reg_draft_v1");
            localStorage.removeItem("atest_profile_reg_draft_v1");
        } catch (e) {}
    },

    bindV9UpgradeEvents() {
        this.initLiquidGlassRippleEffects();

        // v9.3: Uch nuqtali menyudagi Profil bo'limi va Do'st qo'shish tugmalari (8.1-band)
        const sidebarOpenProfBtn = document.getElementById("sidebar-open-profile-btn");
        if (sidebarOpenProfBtn) {
            sidebarOpenProfBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                AtestSound.playClick();
                this.closeMobileSidebar();
                this.switchTab("profile");
            });
        }
        const sidebarAddFriendBtn = document.getElementById("sidebar-add-friend-btn");
        if (sidebarAddFriendBtn) {
            sidebarAddFriendBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                AtestSound.playClick();
                this.closeMobileSidebar();
                this.openAddFriendModal();
            });
        }
        const heroAddFriendBtn = document.getElementById("profile-hero-add-friend-btn");
        if (heroAddFriendBtn) {
            heroAddFriendBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.openAddFriendModal();
            });
        }

        // v9.3: Ko'p javobli savol ogohlantirish oynasini yopish tugmasi (3-band)
        const closeMultiWarnBtn = document.getElementById("close-multi-count-warning-btn");
        if (closeMultiWarnBtn) {
            closeMultiWarnBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.hideMultiAnswerCountWarning();
            });
        }

        // v9.3: Admin Real-Time Monitoring kichik paneli va katta modal oynasi hodisalari (6 va 10-bandlar)
        const compactMonPanel = document.getElementById("admin-compact-monitor-panel");
        if (compactMonPanel) {
            compactMonPanel.addEventListener("click", () => {
                AtestSound.playClick();
                this.openFullAdminMonitorModal();
            });
        }
        const openFullMonBtn = document.getElementById("open-full-monitor-modal-btn");
        if (openFullMonBtn) {
            openFullMonBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                AtestSound.playClick();
                this.openFullAdminMonitorModal();
            });
        }
        const closeFullMonBtn = document.getElementById("close-full-monitor-modal-btn");
        if (closeFullMonBtn) {
            closeFullMonBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.closeFullAdminMonitorModal();
            });
        }
        const monTabRankBtn = document.getElementById("monitor-tab-ranking-btn");
        if (monTabRankBtn) {
            monTabRankBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this._adminMonitorActiveTab = "ranking";
                const room = AtestState.activeRoom;
                if (room) this.renderAdminMonitoringUI(room, (room.questions || [])[room.current_question_index]);
            });
        }
        const monTabQBtn = document.getElementById("monitor-tab-question-btn");
        if (monTabQBtn) {
            monTabQBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this._adminMonitorActiveTab = "question";
                const room = AtestState.activeRoom;
                if (room) this.renderAdminMonitoringUI(room, (room.questions || [])[room.current_question_index]);
            });
        }
        const modalPauseBtn = document.getElementById("modal-admin-pause-btn");
        if (modalPauseBtn) {
            modalPauseBtn.addEventListener("click", () => {
                this.adminTogglePause();
            });
        }
        const modalNextBtn = document.getElementById("modal-admin-next-btn");
        if (modalNextBtn) {
            modalNextBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.adminAdvanceNextQuestion();
            });
        }
        const modalFinishBtn = document.getElementById("modal-admin-finish-btn");
        if (modalFinishBtn) {
            modalFinishBtn.addEventListener("click", () => {
                this.adminStopQuizEarly();
            });
        }

        // 1. Yuqori menyudagi "Taklif va murojaat" tugmasi (5.1-band)
        const topSupportBtn = document.getElementById("header-support-top-btn");
        if (topSupportBtn) {
            topSupportBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.closeMobileSidebar();
                this.switchTab("support");
            });
        }

        // 2. Mening testlarim ostidagi tezkor qidiruv maydoni (7-band)
        const quizSearchInput = document.getElementById("home-quiz-search-input");
        const quizSearchClear = document.getElementById("home-quiz-search-clear-btn");
        if (quizSearchInput) {
            quizSearchInput.addEventListener("input", () => {
                this.homeQuizSearchQuery = quizSearchInput.value;
                this.renderHomeQuizzes();
            });
        }
        if (quizSearchClear) {
            quizSearchClear.addEventListener("click", () => {
                AtestSound.playClick();
                this.homeQuizSearchQuery = "";
                if (quizSearchInput) {
                    quizSearchInput.value = "";
                    quizSearchInput.focus();
                }
                this.renderHomeQuizzes();
            });
        }

        // 3. Test yaratish bo'limida desktop/noutbukda g'ildirak (wheel) orqali savollar ro'yxatini silliq aylantirish (12.1-band)
        const stepperEl = document.getElementById("creator-question-stepper");
        if (stepperEl) {
            stepperEl.addEventListener("wheel", (e) => {
                if (window.innerWidth <= 780 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                    stepperEl.scrollLeft += e.deltaY;
                    e.preventDefault();
                }
            }, { passive: false });
        }

        // 4. Testni boshlash sozlamalari modali hodisalari (2, 6, 13 & 14-bandlar)
        const closeStartSettingsBtn = document.getElementById("close-start-settings-modal-btn");
        if (closeStartSettingsBtn) {
            closeStartSettingsBtn.addEventListener("click", () => {
                AtestSound.playClick();
                document.getElementById("quiz-start-settings-modal").classList.add("hidden");
            });
        }

        ["start-mode-tab-solo", "start-mode-tab-multi"].forEach(id => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    AtestSound.playClick();
                    this.updateStartSettingsModeUI(btn.getAttribute("data-start-mode"));
                });
            }
        });

        const startTimerSlider = document.getElementById("start-settings-timer-slider");
        const startTimerInput = document.getElementById("start-settings-timer-input");
        if (startTimerSlider && startTimerInput) {
            startTimerSlider.addEventListener("input", () => {
                startTimerInput.value = startTimerSlider.value;
            });
            startTimerInput.addEventListener("input", () => {
                let v = parseInt(startTimerInput.value, 10) || 20;
                if (v < 5) v = 5;
                if (v > 180) v = 180;
                startTimerSlider.value = Math.min(120, v);
            });
        }

        const syncNowBtn = document.getElementById("start-settings-sync-now-btn");
        if (syncNowBtn) {
            syncNowBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                AtestSound.playClick();
                this.handleIndependentQuizCloudSync();
            });
        }

        const allQsChk = document.getElementById("start-settings-all-questions");
        if (allQsChk) {
            allQsChk.addEventListener("change", (e) => {
                e.stopPropagation();
                AtestSound.playClick();
                const quiz = AtestState.quizzes.find(q => q.id === this.pendingStartQuizId) || this.pendingStartQuizObj;
                const totalQs = quiz && Array.isArray(quiz.questions) && quiz.questions.length > 0 ? quiz.questions.length : (quiz ? quiz.questions_count || 1 : 1);
                this.syncPresetButtonsHighlight(allQsChk.checked ? "all" : "custom", totalQs);
                this.updateStartSettingsRangeUI(totalQs);
            });
        }

        // Savollar sonini tezkor tanlash tugmalari (avvalgi oynaga qaytib ketmasligi 100% kafolatlangan)
        const presetsBar = document.getElementById("start-settings-qcount-presets");
        if (presetsBar) {
            presetsBar.querySelectorAll(".qcount-preset-btn").forEach(btn => {
                btn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (btn.disabled) return;
                    AtestSound.playClick();

                    const val = btn.getAttribute("data-qcount");
                    const quiz = AtestState.quizzes.find(q => q.id === this.pendingStartQuizId) || this.pendingStartQuizObj;
                    const totalQs = quiz && Array.isArray(quiz.questions) && quiz.questions.length > 0 ? quiz.questions.length : (quiz ? quiz.questions_count || 1 : 1);
                    const allChk = document.getElementById("start-settings-all-questions");
                    const qCountInp = document.getElementById("start-settings-question-count");
                    const startInp = document.getElementById("start-settings-range-start");
                    const endInp = document.getElementById("start-settings-range-end");

                    if (val === "all") {
                        if (allChk) allChk.checked = true;
                        if (startInp) startInp.value = 1;
                        if (endInp) endInp.value = totalQs;
                        if (qCountInp) qCountInp.value = totalQs;
                        this.syncPresetButtonsHighlight("all", totalQs);
                    } else if (val === "custom") {
                        if (allChk) allChk.checked = false;
                        this.syncPresetButtonsHighlight("custom", totalQs);
                        setTimeout(() => { if (qCountInp) qCountInp.focus(); }, 40);
                    } else {
                        const kNum = Math.max(1, Math.min(totalQs, parseInt(val, 10) || totalQs));
                        if (allChk) allChk.checked = false;
                        if (startInp) startInp.value = 1;
                        if (endInp) endInp.value = totalQs;
                        if (qCountInp) qCountInp.value = kNum;
                        this.syncPresetButtonsHighlight(String(kNum), totalQs);
                    }
                    this.updateStartSettingsRangeUI(totalQs);
                });
            });
        }

        ["start-settings-question-count", "start-settings-range-start", "start-settings-range-end"].forEach(id => {
            const inp = document.getElementById(id);
            if (inp) {
                inp.addEventListener("click", (e) => e.stopPropagation());
                inp.addEventListener("input", () => {
                    const quiz = AtestState.quizzes.find(q => q.id === this.pendingStartQuizId) || this.pendingStartQuizObj;
                    const totalQs = quiz && Array.isArray(quiz.questions) && quiz.questions.length > 0 ? quiz.questions.length : (quiz ? quiz.questions_count || 1 : 1);
                    const startEl = document.getElementById("start-settings-range-start");
                    const endEl = document.getElementById("start-settings-range-end");
                    const cntEl = document.getElementById("start-settings-question-count");
                    if (id === "start-settings-range-start" || id === "start-settings-range-end") {
                        const s = Math.max(1, parseInt(startEl?.value || "1", 10) || 1);
                        const eVal = Math.min(totalQs, Math.max(s, parseInt(endEl?.value || String(totalQs), 10) || totalQs));
                        if (cntEl) cntEl.value = eVal - s + 1;
                    }
                    this.syncPresetButtonsHighlight(cntEl ? cntEl.value : "custom", totalQs);
                    this.updateStartSettingsRangeUI(totalQs);
                });
            }
        });

        const uniqueComboChk = document.getElementById("start-settings-unique-combo");
        if (uniqueComboChk) {
            uniqueComboChk.addEventListener("change", () => {
                AtestSound.playClick();
                this.updateCombinatorialMathBannerUI();
            });
        }

        const confirmStartBtn = document.getElementById("confirm-start-quiz-settings-btn");
        if (confirmStartBtn) {
            confirmStartBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                AtestSound.playClick();
                this.handleConfirmStartQuizFromSettings();
            });
        }

        // 5. Online lobbida QR havolasini nusxalash, QR zoom va QR orqali kirish (7-band)
        const qrBoxEl = document.getElementById("lobby-qr-box");
        if (qrBoxEl) {
            qrBoxEl.addEventListener("click", () => {
                AtestSound.playClick();
                qrBoxEl.classList.toggle("qr-zoomed");
            });
        }

        const copyQrBtn = document.getElementById("lobby-copy-qr-link-btn");
        if (copyQrBtn) {
            copyQrBtn.addEventListener("click", async () => {
                const room = AtestState.activeRoom;
                if (!room) return;
                const url = this.buildRoomQrJoinUrl(room);
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        await navigator.clipboard.writeText(url);
                    }
                    AtestSound.playClick();
                    this.showToast("Online xona QR havolasi nusxalandi!", "success");
                } catch (e) {
                    this.showToast(url, "info");
                }
            });
        }

        const confirmQrNickBtn = document.getElementById("confirm-qr-nickname-join-btn");
        if (confirmQrNickBtn) {
            confirmQrNickBtn.addEventListener("click", () => {
                AtestSound.playClick();
                this.handleConfirmQrGuestNickname();
            });
        }
        const qrGuestInput = document.getElementById("qr-guest-nickname-input");
        if (qrGuestInput) {
            qrGuestInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    this.handleConfirmQrGuestNickname();
                }
            });
        }

        // 6. Statistika bo'limida "Yaratgan testlarim natijalari" tab (18-band)
        const statsAuthoredBtn = document.getElementById("stats-tab-authored");
        if (statsAuthoredBtn) {
            statsAuthoredBtn.addEventListener("click", async () => {
                AtestSound.playClick();
                await AtestState.fetchFullUserStatisticsFromServer();
                this.renderStats("authored");
            });
        }

        // 7. Profil va Ro'yxatdan o'tish formalari qoralamasini tiklash hamda URL QR tokenni darhol tekshirish
        this.initFormDraftPersistence();
        setTimeout(() => {
            this.checkUrlQrRoomTokenOnStartup();
        }, 50);
    },

    escapeHtml(str) {
        if (str === null || str === undefined) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }
};

(function bootstrapAtestPlatform() {
    const startApp = () => {
        if (window.__atestAppBootstrapped) return;
        window.__atestAppBootstrapped = true;
        try {
            AtestApp.init();
        } catch (err) {
            console.error("[ATest Critical Boot Error]", err);
            const onb = document.getElementById("view-onboarding");
            const shell = document.getElementById("main-app-shell");
            if (window.AtestState && AtestState.currentUser && shell) {
                shell.classList.remove("hidden");
                if (onb) onb.classList.add("hidden");
            } else if (onb) {
                onb.classList.remove("hidden");
            }
            if (window.AtestApp && typeof AtestApp.showToast === "function") {
                AtestApp.showToast("Tizimni ishga tushirishda xatolik: " + (err.message || err), "error");
            }
        }
    };
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", startApp);
    } else {
        startApp();
    }
})();
