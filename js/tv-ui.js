/* =========================================================
   SHITSUB - Google TV Mode Controller (v7 - Deterministic D-Pad & View/Edit Drawers)
   ========================================================= */

(function () {
    if (!document.documentElement.classList.contains("tv-mode")) {
        return;
    }

    function initTvMode() {
        document.body.classList.add("tv-mode");

        const quickBar = document.getElementById("tvQuickBar");
        const styleStrip = document.getElementById("tvStyleStrip");
        const tabSearch = document.getElementById("tvTabSearch");
        const tabManual = document.getElementById("tvTabManual");
        const pillPrompt = document.getElementById("tvPillPrompt");
        const pillApi = document.getElementById("tvPillApi");
        const pillMenu = document.getElementById("tvPillMenu");

        const promptDrawer = document.getElementById("tvPromptDrawer");
        const apiDrawer = document.getElementById("tvApiDrawer");

        const editPromptBtnTv = document.getElementById("tvEditPromptBtn");
        const closePromptBtn = document.getElementById("tvClosePromptDrawer");
        const promptPreviewBox = document.getElementById("tvPromptPreviewBox");
        const promptEditorBox = document.getElementById("tvPromptEditorBox");
        const promptInput = document.getElementById("tvCustomPromptInput");
        const savePromptBtnTv = document.getElementById("tvSavePromptBtn");
        const cancelPromptBtnTv = document.getElementById("tvCancelPromptBtn");

        const editApiBtnTv = document.getElementById("tvEditApiBtn");
        const closeApiBtn = document.getElementById("tvCloseApiDrawer");
        const apiPreviewBox = document.getElementById("tvApiPreviewBox");
        const apiEditorBox = document.getElementById("tvApiEditorBox");
        const apiInputTv = document.getElementById("tvApiKeyInput");
        const saveApiBtnTv = document.getElementById("tvSaveApiKeyBtn");
        const cancelApiBtnTv = document.getElementById("tvCancelApiBtn");
        const apiMsgTv = document.getElementById("tvApiKeyMsg");

        const apiBadge = document.getElementById("tvApiBadge");
        const apiBadgeText = document.getElementById("tvApiBadgeText");

        const sideMenu = document.getElementById("sideMenu");
        const menuCloseBtn = document.getElementById("menuCloseBtn");
        const reloadBtn = document.getElementById("reloadBtn");
        const recentChipsContainer = document.getElementById("subsourceRecentChips");
        const movieResultsContainer = document.getElementById("subsourceMovieResults");

        let currentView = "search";
        let overlayHistoryPushed = false;

        if (quickBar) quickBar.hidden = false;
        if (styleStrip) styleStrip.hidden = false;

        // 1. RELIABLE RELOAD APP IN TV WEBVIEW (cache-busting hard reload)
        if (reloadBtn) {
            reloadBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopImmediatePropagation();
                try {
                    const url = new URL(window.location.href);
                    url.searchParams.set("_r", String(Date.now()));
                    window.location.replace(url.toString());
                } catch (_) {
                    window.location.reload();
                }
            }, true);
        }

        // 2. CLEAN RECENT SEARCH CHIPS FOR TV REMOTE
        function sanitizeRecentChipsForTv() {
            if (!recentChipsContainer) return;
            const els = recentChipsContainer.querySelectorAll("button, span, a");
            els.forEach((el) => {
                const text = (el.textContent || "").trim();
                const aria = (el.getAttribute("aria-label") || "").toLowerCase();
                const title = (el.getAttribute("title") || "").toLowerCase();
                const isDeleteBtn =
                    text === "×" || text === "x" || text === "X" || text === "✕" || text === "✖" ||
                    aria.includes("remove") || aria.includes("delete") ||
                    title.includes("remove") || title.includes("delete") ||
                    el.classList.contains("subsource-recent-remove") ||
                    el.classList.contains("subsource-recent-delete");

                if (isDeleteBtn) {
                    el.style.display = "none";
                    el.setAttribute("tabindex", "-1");
                    el.setAttribute("aria-hidden", "true");
                }
            });
        }

        if (recentChipsContainer) {
            sanitizeRecentChipsForTv();
            new MutationObserver(sanitizeRecentChipsForTv).observe(recentChipsContainer, { childList: true, subtree: true });
        }

        // 3. CAP RENDERED POSTERS TO 8 AT A TIME + "LOAD MORE" BUTTON + ZERO-LAG D-PAD
        const TV_CARD_BATCH_SIZE = 8;
        let tvVisibleCardLimit = TV_CARD_BATCH_SIZE;
        let tvExtraCardQueue = [];
        let tvIsMutatingCards = false;

        function scrollItemIntoViewInstant(el) {
            if (!movieResultsContainer || !el) return;
            const containerRect = movieResultsContainer.getBoundingClientRect();
            const itemRect = el.getBoundingClientRect();
            const pad = 24;
            if (itemRect.right > containerRect.right - pad) {
                movieResultsContainer.scrollLeft += (itemRect.right - containerRect.right) + pad;
            } else if (itemRect.left < containerRect.left + pad) {
                movieResultsContainer.scrollLeft -= (containerRect.left - itemRect.left) + pad;
            }
        }

        function appendNextCardBatch() {
            if (!movieResultsContainer || tvExtraCardQueue.length === 0) return;
            tvIsMutatingCards = true;
            try {
                const oldMoreBtn = movieResultsContainer.querySelector(".tv-load-more-btn");
                if (oldMoreBtn) oldMoreBtn.remove();

                const nextBatch = tvExtraCardQueue.splice(0, TV_CARD_BATCH_SIZE);
                tvVisibleCardLimit += nextBatch.length;

                nextBatch.forEach((card, offset) => {
                    card.setAttribute("tabindex", "0");
                    const img = card.querySelector("img");
                    if (img) {
                        img.setAttribute("decoding", "async");
                        img.setAttribute("loading", "lazy");
                    }
                    movieResultsContainer.appendChild(card);
                });

                renderLoadMoreButtonIfNeeded();

                if (nextBatch[0]) {
                    nextBatch[0].focus({ preventScroll: true });
                    scrollItemIntoViewInstant(nextBatch[0]);
                }
            } finally {
                tvIsMutatingCards = false;
            }
        }

        function renderLoadMoreButtonIfNeeded() {
            if (!movieResultsContainer) return;
            const existingBtn = movieResultsContainer.querySelector(".tv-load-more-btn");
            if (existingBtn) existingBtn.remove();

            if (tvExtraCardQueue.length === 0) return;

            const remaining = tvExtraCardQueue.length;
            const nextCount = Math.min(TV_CARD_BATCH_SIZE, remaining);
            const moreBtn = document.createElement("button");
            moreBtn.type = "button";
            moreBtn.className = "tv-load-more-btn";
            moreBtn.setAttribute("tabindex", "0");
            moreBtn.innerHTML =
                `<span>Load More</span>` +
                `<span class="tv-load-more-sub">+${nextCount} of ${remaining} more</span>`;

            moreBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                appendNextCardBatch();
            });

            movieResultsContainer.appendChild(moreBtn);
        }

        function applyTvCardCapAndOptimize() {
            if (!movieResultsContainer || tvIsMutatingCards) return;
            tvIsMutatingCards = true;
            try {
                // Reset queue on fresh search render
                tvVisibleCardLimit = TV_CARD_BATCH_SIZE;
                tvExtraCardQueue = [];

                const existingMore = movieResultsContainer.querySelector(".tv-load-more-btn");
                if (existingMore) existingMore.remove();

                const allCards = Array.from(movieResultsContainer.querySelectorAll(".subsource-movie-card"));
                allCards.forEach((card, idx) => {
                    if (idx >= TV_CARD_BATCH_SIZE) {
                        card.remove();
                        tvExtraCardQueue.push(card);
                        return;
                    }
                    if (!card.hasAttribute("tabindex")) {
                        card.setAttribute("tabindex", "0");
                    }
                    card.dataset.tvCardIndex = String(idx);
                    const img = card.querySelector("img");
                    if (img) {
                        img.setAttribute("decoding", "async");
                        img.setAttribute("loading", idx < 5 ? "eager" : "lazy");
                    }
                });

                renderLoadMoreButtonIfNeeded();
            } finally {
                tvIsMutatingCards = false;
            }
        }

        if (movieResultsContainer) {
            applyTvCardCapAndOptimize();
            new MutationObserver(() => {
                if (!tvIsMutatingCards) applyTvCardCapAndOptimize();
            }).observe(movieResultsContainer, { childList: true, subtree: false });

            movieResultsContainer.addEventListener("focusin", (e) => {
                const item = e.target.closest(".subsource-movie-card, .tv-load-more-btn");
                if (!item) return;
                movieResultsContainer.querySelectorAll(".tv-card-focused").forEach((c) => c.classList.remove("tv-card-focused"));
                if (item.classList.contains("subsource-movie-card")) {
                    item.classList.add("tv-card-focused");
                }
                scrollItemIntoViewInstant(item);
            });

            movieResultsContainer.addEventListener("keydown", (e) => {
                const activeItem = document.activeElement && document.activeElement.closest(".subsource-movie-card, .tv-load-more-btn");
                if (!activeItem) return;

                const rowItems = Array.from(movieResultsContainer.querySelectorAll(".subsource-movie-card, .tv-load-more-btn"));
                const idx = rowItems.indexOf(activeItem);
                if (idx === -1) return;

                if (e.key === "ArrowRight" || e.keyCode === 39) {
                    if (idx < rowItems.length - 1) {
                        e.preventDefault();
                        e.stopPropagation();
                        const next = rowItems[idx + 1];
                        next.focus({ preventScroll: true });
                        scrollItemIntoViewInstant(next);
                    }
                } else if (e.key === "ArrowLeft" || e.keyCode === 37) {
                    if (idx > 0) {
                        e.preventDefault();
                        e.stopPropagation();
                        const prev = rowItems[idx - 1];
                        prev.focus({ preventScroll: true });
                        scrollItemIntoViewInstant(prev);
                    }
                } else if (e.key === "ArrowUp" || e.keyCode === 38) {
                    e.preventDefault();
                    e.stopPropagation();
                    const searchInput = document.getElementById("subsourceQuery");
                    if (searchInput) searchInput.focus();
                } else if (e.key === "ArrowDown" || e.keyCode === 40) {
                    e.preventDefault();
                    e.stopPropagation();
                    const translateBtn = document.getElementById("translateBtn");
                    if (translateBtn && !translateBtn.disabled) translateBtn.focus();
                } else if (e.key === "Enter" || e.keyCode === 13 || e.keyCode === 23) {
                    e.preventDefault();
                    activeItem.click();
                }
            });
        }

        function isSideMenuOpen() {
            if (!sideMenu) return false;
            return sideMenu.classList.contains("open") || sideMenu.getAttribute("aria-hidden") === "false";
        }

        function closeSideMenuSafely() {
            if (!isSideMenuOpen()) return false;
            if (typeof closeMenu === "function") {
                closeMenu();
            } else if (menuCloseBtn) {
                menuCloseBtn.click();
            } else if (sideMenu) {
                sideMenu.classList.remove("open");
                sideMenu.setAttribute("aria-hidden", "true");
            }
            if (pillMenu) pillMenu.focus();
            return true;
        }

        function pushOverlayHistory() {
            if (!overlayHistoryPushed) {
                try {
                    history.pushState({ tvOverlay: true }, "");
                    overlayHistoryPushed = true;
                } catch (_) {}
            }
        }

        function maskApiKey(key) {
            if (!key) return "";
            if (key.length <= 10) return "••••••••";
            return key.slice(0, 6) + "••••••••••••" + key.slice(-4);
        }

        function syncPromptDrawerState(editing) {
            const saved = (localStorage.getItem(getCustomPromptKey()) || "").trim();
            if (promptPreviewBox) {
                promptPreviewBox.textContent = saved ? saved : "No custom prompt saved. Click Edit to add extra instructions.";
                promptPreviewBox.hidden = Boolean(editing);
            }
            if (promptEditorBox) {
                promptEditorBox.hidden = !editing;
            }
            if (editPromptBtnTv) {
                editPromptBtnTv.hidden = Boolean(editing);
                editPromptBtnTv.textContent = saved ? "Edit" : "Add Prompt";
            }
            if (editing && promptInput) {
                promptInput.value = saved;
                promptInput.focus();
            } else if (!editing && editPromptBtnTv) {
                editPromptBtnTv.focus();
            }
        }

        function syncApiDrawerState(editing) {
            const saved = (localStorage.getItem(CONFIG.STORAGE_KEYS.API_KEY) || "").trim();
            if (apiPreviewBox) {
                apiPreviewBox.textContent = saved
                    ? `Connected (${maskApiKey(saved)})`
                    : "Not connected. Click Edit Key to add your Gemini API key.";
                apiPreviewBox.hidden = Boolean(editing);
            }
            if (apiEditorBox) {
                apiEditorBox.hidden = !editing;
            }
            if (editApiBtnTv) {
                editApiBtnTv.hidden = Boolean(editing);
                editApiBtnTv.textContent = saved ? "Edit Key" : "Add Key";
            }
            if (editing && apiInputTv) {
                apiInputTv.value = saved;
                apiInputTv.focus();
            } else if (!editing && editApiBtnTv) {
                editApiBtnTv.focus();
            }
        }

        function setActiveView(view) {
            currentView = view;
            document.documentElement.classList.remove(
                "tv-view-search",
                "tv-view-manual",
                "tv-view-prompt",
                "tv-view-api"
            );
            document.documentElement.classList.add("tv-view-" + view);

            if (promptDrawer) promptDrawer.hidden = view !== "prompt";
            if (apiDrawer) apiDrawer.hidden = view !== "api";

            [tabSearch, tabManual, pillPrompt, pillApi].forEach((el) => {
                if (el) el.classList.remove("active");
            });

            if (view === "search") {
                if (typeof switchSourceMode === "function") switchSourceMode("search");
                if (tabSearch) tabSearch.classList.add("active");
            } else if (view === "manual") {
                if (typeof switchSourceMode === "function") switchSourceMode("manual");
                if (tabManual) tabManual.classList.add("active");
            } else if (view === "prompt") {
                if (pillPrompt) pillPrompt.classList.add("active");
                pushOverlayHistory();
                // Open in VIEW mode first so TV keyboard never auto-pops!
                syncPromptDrawerState(false);
            } else if (view === "api") {
                if (pillApi) pillApi.classList.add("active");
                pushOverlayHistory();
                // Open in VIEW mode first so TV keyboard never auto-pops!
                syncApiDrawerState(false);
            }
        }

        function refreshTvBadges() {
            const savedKey = (localStorage.getItem(CONFIG.STORAGE_KEYS.API_KEY) || "").trim();
            if (apiBadge) {
                apiBadge.classList.toggle("ready", Boolean(savedKey));
            }
            if (apiBadgeText) {
                apiBadgeText.textContent = savedKey ? "Connected" : "Not Connected";
            }
            if (pillApi) {
                pillApi.textContent = savedKey ? "API Key •" : "Gemini API Key";
            }

            const presetKey = typeof getPresetStorageKey === "function"
                ? getPresetStorageKey()
                : "shitsub_style_preset_malayalam";
            const currentPreset = localStorage.getItem(presetKey) || "adult";

            document.querySelectorAll(".tv-style-chip").forEach((btn) => {
                const isActive = btn.dataset.tvPreset === currentPreset;
                btn.classList.toggle("active", isActive);
                btn.setAttribute("aria-checked", isActive ? "true" : "false");
            });

            const promptVal = (localStorage.getItem(getCustomPromptKey()) || "").trim();
            if (pillPrompt) {
                pillPrompt.textContent = promptVal ? "Custom Prompt •" : "Custom Prompt";
            }
        }

        if (tabSearch) tabSearch.addEventListener("click", () => setActiveView("search"));
        if (tabManual) tabManual.addEventListener("click", () => setActiveView("manual"));

        if (pillPrompt) {
            pillPrompt.addEventListener("click", () => {
                setActiveView(currentView === "prompt" ? "search" : "prompt");
            });
        }

        if (pillApi) {
            pillApi.addEventListener("click", () => {
                setActiveView(currentView === "api" ? "search" : "api");
            });
        }

        if (pillMenu) {
            pillMenu.addEventListener("click", () => {
                pushOverlayHistory();
                if (typeof openMenu === "function") openMenu();
                setTimeout(() => {
                    const firstMenuBtn = sideMenu && sideMenu.querySelector("#reloadBtn, #menuCloseBtn, button");
                    if (firstMenuBtn) firstMenuBtn.focus();
                }, 40);
            });
        }

        if (editPromptBtnTv) editPromptBtnTv.addEventListener("click", () => syncPromptDrawerState(true));
        if (cancelPromptBtnTv) cancelPromptBtnTv.addEventListener("click", () => syncPromptDrawerState(false));
        if (closePromptBtn) closePromptBtn.addEventListener("click", () => setActiveView("search"));

        if (editApiBtnTv) editApiBtnTv.addEventListener("click", () => syncApiDrawerState(true));
        if (cancelApiBtnTv) cancelApiBtnTv.addEventListener("click", () => syncApiDrawerState(false));
        if (closeApiBtn) closeApiBtn.addEventListener("click", () => setActiveView("search"));

        document.querySelectorAll(".tv-style-chip").forEach((btn) => {
            btn.addEventListener("click", () => {
                const chosen = btn.dataset.tvPreset;
                if (typeof selectPreset === "function") {
                    selectPreset(chosen, true);
                }
                refreshTvBadges();
            });
        });

        if (savePromptBtnTv && promptInput) {
            savePromptBtnTv.addEventListener("click", () => {
                const cleaned = promptInput.value.trim();
                localStorage.setItem(getCustomPromptKey(), cleaned);
                const mainPromptBox = document.getElementById("customPrompt");
                if (mainPromptBox) mainPromptBox.value = cleaned;
                if (typeof syncCustomPromptStatus === "function") syncCustomPromptStatus();
                refreshTvBadges();
                syncPromptDrawerState(false);
            });
        }

        if (saveApiBtnTv && apiInputTv) {
            saveApiBtnTv.addEventListener("click", () => {
                const keyVal = apiInputTv.value.trim();
                if (!keyVal) {
                    if (apiMsgTv) apiMsgTv.textContent = "Please paste a valid Gemini API key.";
                    return;
                }
                localStorage.setItem(CONFIG.STORAGE_KEYS.API_KEY, keyVal);
                const mainApiInput = document.getElementById("apiKey");
                if (mainApiInput) mainApiInput.value = keyVal;
                if (typeof loadSavedApiKey === "function") loadSavedApiKey();
                if (apiMsgTv) apiMsgTv.textContent = "API key saved on this TV.";
                refreshTvBadges();
                syncApiDrawerState(false);
            });
        }

        window.addEventListener("popstate", () => {
            overlayHistoryPushed = false;
            if (closeSideMenuSafely()) return;
            if (currentView === "prompt" || currentView === "api") {
                setActiveView("search");
            }
        });

        document.addEventListener("keydown", (e) => {
            const isBack = e.key === "Escape" || e.key === "GoBack" || e.key === "BrowserBack" || e.keyCode === 4 || e.keyCode === 27 || e.keyCode === 10009;
            if (!isBack) return;

            if (closeSideMenuSafely()) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            if (currentView === "prompt" || currentView === "api") {
                setActiveView("search");
                e.preventDefault();
                e.stopPropagation();
            }
        });

        setActiveView("search");
        refreshTvBadges();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initTvMode);
    } else {
        initTvMode();
    }
})();
