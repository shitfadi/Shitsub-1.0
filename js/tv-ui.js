/* =========================================================
   SHITSUB - Google TV Mode Controller (v11 - Horizontal Swipe + Zero Jitter)
   ========================================================= */

(function () {
    if (!document.documentElement.classList.contains("tv-mode")) {
        return;
    }

    function initTvMode() {
        document.body.classList.add("tv-mode");

        const appRoot = document.querySelector(".app") || document.body;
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
        const searchQueryInput = document.getElementById("subsourceQuery");
        const searchSubmitBtn = document.getElementById("subsourceSearchBtn");

        let currentView = "";
        let overlayHistoryPushed = false;

        if (quickBar) quickBar.hidden = false;
        if (styleStrip) styleStrip.hidden = false;

        function safeFocus(el) {
            if (!el || typeof el.focus !== "function") return;
            try {
                el.focus({ preventScroll: true });
            } catch (_) {
                el.focus();
            }
        }

        // 1. BULLETPROOF RELOAD APP FOR TV WEBVIEW + SERVICE WORKER
        let isReloading = false;
        function hardReloadTvApp(e) {
            if (e) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
            if (isReloading) return;
            isReloading = true;

            const titleEl = reloadBtn && reloadBtn.querySelector(".menu-item-title");
            if (titleEl) titleEl.textContent = "Reloading...";

            const finishReload = () => {
                try {
                    const url = new URL(window.location.href);
                    url.searchParams.set("_r", String(Date.now()));
                    window.location.href = url.toString();
                } catch (_) {
                    window.location.reload();
                }
                setTimeout(() => {
                    try { window.location.reload(); } catch (_) {}
                }, 250);
            };

            if (window.caches && typeof window.caches.keys === "function") {
                window.caches.keys()
                    .then((keys) => Promise.all(keys.map((k) => window.caches.delete(k))))
                    .then(finishReload)
                    .catch(finishReload);
            } else {
                finishReload();
            }
        }

        if (reloadBtn) {
            reloadBtn.setAttribute("tabindex", "0");
            reloadBtn.addEventListener("click", hardReloadTvApp, true);
            reloadBtn.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " " || e.keyCode === 13 || e.keyCode === 23) {
                    hardReloadTvApp(e);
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

        // 3. HORIZONTAL SWIPING MOVIE CARDS (5 AT A TIME + HORIZONTAL LOAD MORE + ZERO-REFLOW MATH)
        const TV_CARD_BATCH_SIZE = 5;
        const CARD_STRIDE_PX = 226; // 210px card width + 16px gap
        let tvExtraCardQueue = [];
        let tvRowItems = [];
        let tvActiveCard = null;
        let tvIsMutatingCards = false;
        let tvLastKeyTime = 0;
        let cachedRowWidth = movieResultsContainer ? movieResultsContainer.clientWidth : 1192;

        window.addEventListener("resize", () => {
            if (movieResultsContainer) {
                cachedRowWidth = movieResultsContainer.clientWidth || 1192;
            }
        });

        function suspendCardImage(card) {
            const img = card.querySelector("img");
            if (!img) return;
            const src = img.getAttribute("src");
            if (src) {
                img.dataset.tvSrc = src;
                img.removeAttribute("src");
            }
        }

        function restoreCardImage(card, eager) {
            const img = card.querySelector("img");
            if (!img) return;
            if (!img.getAttribute("src") && img.dataset.tvSrc) {
                img.setAttribute("src", img.dataset.tvSrc);
            }
            img.setAttribute("decoding", "async");
            img.setAttribute("loading", eager ? "eager" : "lazy");
        }

        // Zero-reflow horizontal scroll: pure arithmetic (NEVER calls getBoundingClientRect!)
        function scrollIndexIntoViewNoReflow(index) {
            if (!movieResultsContainer || index < 0) return;
            const viewW = cachedRowWidth || 1192;
            const itemLeft = index * CARD_STRIDE_PX;
            const itemRight = itemLeft + 210;
            const curScroll = movieResultsContainer.scrollLeft;

            if (itemRight > curScroll + viewW - 24) {
                movieResultsContainer.scrollLeft = Math.max(0, itemRight - viewW + 28);
            } else if (itemLeft < curScroll + 16) {
                movieResultsContainer.scrollLeft = Math.max(0, itemLeft - 16);
            }
        }

        function setFocusedCard(item) {
            if (tvActiveCard && tvActiveCard !== item) {
                tvActiveCard.classList.remove("tv-card-focused");
            }
            tvActiveCard = item || null;
            if (tvActiveCard && tvActiveCard.classList.contains("subsource-movie-card")) {
                tvActiveCard.classList.add("tv-card-focused");
            }
        }

        function refreshRowItemsCache() {
            if (!movieResultsContainer) {
                tvRowItems = [];
                return;
            }
            tvRowItems = Array.from(movieResultsContainer.querySelectorAll(".subsource-movie-card, .tv-load-more-btn"));
            cachedRowWidth = movieResultsContainer.clientWidth || cachedRowWidth || 1192;
        }

        function renderLoadMoreCardIfNeeded() {
            if (!movieResultsContainer) return;
            const existing = movieResultsContainer.querySelector(".tv-load-more-btn");
            if (existing) existing.remove();

            if (tvExtraCardQueue.length === 0) {
                refreshRowItemsCache();
                return;
            }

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
                appendNextHorizontalBatch();
            });

            movieResultsContainer.appendChild(moreBtn);
            refreshRowItemsCache();
        }

        function appendNextHorizontalBatch() {
            if (!movieResultsContainer || tvExtraCardQueue.length === 0) return;
            tvIsMutatingCards = true;
            try {
                const oldBtn = movieResultsContainer.querySelector(".tv-load-more-btn");
                if (oldBtn) oldBtn.remove();

                const nextBatch = tvExtraCardQueue.splice(0, TV_CARD_BATCH_SIZE);
                const frag = document.createDocumentFragment();
                nextBatch.forEach((card) => {
                    card.setAttribute("tabindex", "0");
                    restoreCardImage(card, true);
                    frag.appendChild(card);
                });

                movieResultsContainer.appendChild(frag);
                renderLoadMoreCardIfNeeded();

                if (nextBatch[0]) {
                    const newIdx = tvRowItems.indexOf(nextBatch[0]);
                    safeFocus(nextBatch[0]);
                    setFocusedCard(nextBatch[0]);
                    scrollIndexIntoViewNoReflow(newIdx);
                }
            } finally {
                tvIsMutatingCards = false;
            }
        }

        function applyTvHorizontalCardCap() {
            if (!movieResultsContainer || tvIsMutatingCards) return;
            tvIsMutatingCards = true;
            try {
                tvExtraCardQueue = [];
                tvActiveCard = null;
                movieResultsContainer.scrollLeft = 0;

                const existingMore = movieResultsContainer.querySelector(".tv-load-more-btn");
                if (existingMore) existingMore.remove();

                const allCards = Array.from(movieResultsContainer.querySelectorAll(".subsource-movie-card"));
                allCards.forEach((card, idx) => {
                    if (idx >= TV_CARD_BATCH_SIZE) {
                        suspendCardImage(card);
                        card.remove();
                        tvExtraCardQueue.push(card);
                        return;
                    }
                    if (!card.hasAttribute("tabindex")) {
                        card.setAttribute("tabindex", "0");
                    }
                    restoreCardImage(card, true);
                });

                renderLoadMoreCardIfNeeded();
            } finally {
                tvIsMutatingCards = false;
            }
        }

        if (movieResultsContainer) {
            applyTvHorizontalCardCap();
            new MutationObserver(() => {
                if (!tvIsMutatingCards) applyTvHorizontalCardCap();
            }).observe(movieResultsContainer, { childList: true, subtree: false });

            movieResultsContainer.addEventListener("focusin", (e) => {
                const item = e.target.closest(".subsource-movie-card, .tv-load-more-btn");
                if (!item) return;
                setFocusedCard(item);
                const idx = tvRowItems.indexOf(item);
                if (idx !== -1) scrollIndexIntoViewNoReflow(idx);
            });

            movieResultsContainer.addEventListener("focusout", (e) => {
                if (!movieResultsContainer.contains(e.relatedTarget)) {
                    setFocusedCard(null);
                }
            });

            movieResultsContainer.addEventListener("keydown", (e) => {
                const activeItem = document.activeElement && document.activeElement.closest(".subsource-movie-card, .tv-load-more-btn");
                if (!activeItem) return;

                const now = performance.now();
                if (e.repeat && now - tvLastKeyTime < 65) {
                    e.preventDefault();
                    return;
                }
                tvLastKeyTime = now;

                const idx = tvRowItems.indexOf(activeItem);
                if (idx === -1) return;

                if (e.key === "ArrowRight" || e.keyCode === 39) {
                    if (idx < tvRowItems.length - 1) {
                        e.preventDefault();
                        e.stopPropagation();
                        const next = tvRowItems[idx + 1];
                        safeFocus(next);
                        setFocusedCard(next);
                        scrollIndexIntoViewNoReflow(idx + 1);
                    }
                } else if (e.key === "ArrowLeft" || e.keyCode === 37) {
                    if (idx > 0) {
                        e.preventDefault();
                        e.stopPropagation();
                        const prev = tvRowItems[idx - 1];
                        safeFocus(prev);
                        setFocusedCard(prev);
                        scrollIndexIntoViewNoReflow(idx - 1);
                    }
                } else if (e.key === "ArrowUp" || e.keyCode === 38) {
                    e.preventDefault();
                    e.stopPropagation();
                    window.scrollTo(0, 0);
                    safeFocus(searchQueryInput || tabSearch);
                } else if (e.key === "ArrowDown" || e.keyCode === 40) {
                    e.preventDefault();
                    e.stopPropagation();
                    const translateBtn = document.getElementById("translateBtn");
                    if (translateBtn && !translateBtn.disabled) {
                        safeFocus(translateBtn);
                    }
                } else if (e.key === "Enter" || e.keyCode === 13 || e.keyCode === 23) {
                    e.preventDefault();
                    activeItem.click();
                }
            });
        }

        // 4. DETERMINISTIC UP/DOWN D-PAD TRANSITIONS BETWEEN NAV BAR, STYLE STRIP & SEARCH
        // Prevents Android WebView's slow spatial-nav scan & vertical scroll jitter
        if (quickBar) {
            quickBar.addEventListener("keydown", (e) => {
                if (e.key === "ArrowDown" || e.keyCode === 40) {
                    const activeStyle = styleStrip && !styleStrip.hidden && (styleStrip.querySelector(".tv-style-chip.active") || styleStrip.querySelector(".tv-style-chip"));
                    if (activeStyle && currentView !== "api") {
                        e.preventDefault();
                        e.stopPropagation();
                        safeFocus(activeStyle);
                    } else if (currentView === "api" && editApiBtnTv && !editApiBtnTv.hidden) {
                        e.preventDefault();
                        e.stopPropagation();
                        safeFocus(editApiBtnTv);
                    }
                }
            });
        }

        if (styleStrip) {
            styleStrip.addEventListener("keydown", (e) => {
                if (e.key === "ArrowUp" || e.keyCode === 38) {
                    e.preventDefault();
                    e.stopPropagation();
                    window.scrollTo(0, 0);
                    const activeNav = (quickBar && quickBar.querySelector(".tv-pill-btn.active")) || tabSearch;
                    safeFocus(activeNav);
                } else if (e.key === "ArrowDown" || e.keyCode === 40) {
                    if (currentView === "search" && searchQueryInput) {
                        e.preventDefault();
                        e.stopPropagation();
                        safeFocus(searchQueryInput);
                    } else if (currentView === "prompt" && editPromptBtnTv && !editPromptBtnTv.hidden) {
                        e.preventDefault();
                        e.stopPropagation();
                        safeFocus(editPromptBtnTv);
                    }
                }
            });
        }

        if (searchQueryInput) {
            searchQueryInput.addEventListener("keydown", (e) => {
                if (e.key === "ArrowUp" || e.keyCode === 38) {
                    e.preventDefault();
                    e.stopPropagation();
                    window.scrollTo(0, 0);
                    const activeStyle = styleStrip && (styleStrip.querySelector(".tv-style-chip.active") || styleStrip.querySelector(".tv-style-chip"));
                    safeFocus(activeStyle || tabSearch);
                } else if (e.key === "ArrowDown" || e.keyCode === 40) {
                    if (tvRowItems.length > 0 && movieResultsContainer && !movieResultsContainer.hidden) {
                        e.preventDefault();
                        e.stopPropagation();
                        safeFocus(tvRowItems[0]);
                        setFocusedCard(tvRowItems[0]);
                        scrollIndexIntoViewNoReflow(0);
                    }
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
            window.scrollTo(0, 0);
            safeFocus(pillMenu);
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
                safeFocus(promptInput);
            } else if (!editing && editPromptBtnTv) {
                safeFocus(editPromptBtnTv);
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
                safeFocus(apiInputTv);
            } else if (!editing && editApiBtnTv) {
                safeFocus(editApiBtnTv);
            }
        }

        function setActiveView(view, force) {
            if (!force && currentView === view) return;
            currentView = view;

            appRoot.classList.remove(
                "tv-view-search",
                "tv-view-manual",
                "tv-view-prompt",
                "tv-view-api"
            );
            appRoot.classList.add("tv-view-" + view);

            if (promptDrawer) promptDrawer.hidden = view !== "prompt";
            if (apiDrawer) apiDrawer.hidden = view !== "api";

            [tabSearch, tabManual, pillPrompt, pillApi].forEach((el) => {
                if (el) el.classList.remove("active");
            });

            window.scrollTo(0, 0);

            if (view === "search") {
                if (typeof switchSourceMode === "function") switchSourceMode("search");
                if (tabSearch) tabSearch.classList.add("active");
            } else if (view === "manual") {
                if (typeof switchSourceMode === "function") switchSourceMode("manual");
                if (tabManual) tabManual.classList.add("active");
            } else if (view === "prompt") {
                if (pillPrompt) pillPrompt.classList.add("active");
                pushOverlayHistory();
                syncPromptDrawerState(false);
            } else if (view === "api") {
                if (pillApi) pillApi.classList.add("active");
                pushOverlayHistory();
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
                requestAnimationFrame(() => {
                    const firstMenuBtn = sideMenu && sideMenu.querySelector("#reloadBtn, #menuCloseBtn, button");
                    safeFocus(firstMenuBtn);
                });
            });
        }

        if (editPromptBtnTv) editPromptBtnTv.addEventListener("click", () => syncPromptDrawerState(true));
        if (cancelPromptBtnTv) cancelPromptBtnTv.addEventListener("click", () => syncPromptDrawerState(false));
        if (closePromptBtn) closePromptBtn.addEventListener("click", () => {
            setActiveView("search");
            safeFocus(tabSearch);
        });

        if (editApiBtnTv) editApiBtnTv.addEventListener("click", () => syncApiDrawerState(true));
        if (cancelApiBtnTv) cancelApiBtnTv.addEventListener("click", () => syncApiDrawerState(false));
        if (closeApiBtn) closeApiBtn.addEventListener("click", () => {
            setActiveView("search");
            safeFocus(tabSearch);
        });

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
                safeFocus(tabSearch);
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
                safeFocus(tabSearch);
                e.preventDefault();
                e.stopPropagation();
            }
        });

        setActiveView("search", true);
        refreshTvBadges();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initTvMode);
    } else {
        initTvMode();
    }
})();
