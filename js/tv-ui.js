/* =========================================================
   SHITSUB - Google TV Mode Controller (v10 - Ultra-Smooth 5-Card Paging)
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
        const searchQueryInput = document.getElementById("subsourceQuery");
        const searchSubmitBtn = document.getElementById("subsourceSearchBtn");

        const moviePager = document.getElementById("tvMoviePager");
        const prevPageBtn = document.getElementById("tvPrevPageBtn");
        const loadMoreBtn = document.getElementById("tvLoadMoreBtn");
        const pagerInfo = document.getElementById("tvPagerInfo");

        let currentView = "search";
        let overlayHistoryPushed = false;

        if (quickBar) quickBar.hidden = false;
        if (styleStrip) styleStrip.hidden = false;

        // Trigger lazy Turnstile load on first search interaction so it is ready before search
        const ensureTurnstileReady = () => {
            if (typeof window.__loadShitsubTurnstile === "function") {
                window.__loadShitsubTurnstile();
            }
        };
        if (searchQueryInput) searchQueryInput.addEventListener("focus", ensureTurnstileReady, { once: true });
        if (searchSubmitBtn) searchSubmitBtn.addEventListener("click", ensureTurnstileReady, { once: true });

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

            // Clear Cache Storage (preserves localStorage API key & custom prompt)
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

        // 3. ULTRA-SMOOTH 5-CARD FIXED PAGING (ZERO HORIZONTAL SCROLL, ZERO REFLOW)
        const TV_PAGE_SIZE = 5;
        let tvAllCards = [];
        let tvVisibleCards = [];
        let tvPageIndex = 0;
        let tvActiveCard = null;
        let tvIsUpdatingGrid = false;
        let tvLastKeyTime = 0;

        function suspendCardImage(card) {
            const img = card.querySelector("img");
            if (!img) return;
            const currentSrc = img.getAttribute("src");
            if (currentSrc) {
                img.dataset.tvSrc = currentSrc;
                img.removeAttribute("src");
            }
        }

        function restoreCardImage(card) {
            const img = card.querySelector("img");
            if (!img) return;
            if (!img.getAttribute("src") && img.dataset.tvSrc) {
                img.setAttribute("src", img.dataset.tvSrc);
            }
            img.setAttribute("decoding", "async");
            img.setAttribute("loading", "eager");
        }

        function updatePagerUi() {
            if (!moviePager) return;
            const total = tvAllCards.length;
            if (total <= TV_PAGE_SIZE || (movieResultsContainer && movieResultsContainer.hidden)) {
                moviePager.hidden = true;
                return;
            }
            const start = tvPageIndex * TV_PAGE_SIZE;
            const end = Math.min(start + TV_PAGE_SIZE, total);
            const remaining = total - end;

            moviePager.hidden = false;
            if (prevPageBtn) prevPageBtn.hidden = tvPageIndex === 0;
            if (loadMoreBtn) {
                loadMoreBtn.hidden = remaining <= 0;
                if (remaining > 0) {
                    loadMoreBtn.textContent = `Load More (+${Math.min(TV_PAGE_SIZE, remaining)}) →`;
                }
            }
            if (pagerInfo) {
                pagerInfo.textContent = `Showing ${start + 1}–${end} of ${total}`;
            }
        }

        function setFocusedCard(card) {
            if (tvActiveCard && tvActiveCard !== card) {
                tvActiveCard.classList.remove("tv-card-focused");
            }
            tvActiveCard = card || null;
            if (tvActiveCard) {
                tvActiveCard.classList.add("tv-card-focused");
            }
        }

        function renderTvCardPage(pageIdx, focusFirst) {
            if (!movieResultsContainer) return;
            tvIsUpdatingGrid = true;
            try {
                // Suspend images on currently visible cards before swapping out
                tvVisibleCards.forEach(suspendCardImage);

                const totalPages = Math.max(1, Math.ceil(tvAllCards.length / TV_PAGE_SIZE));
                tvPageIndex = Math.max(0, Math.min(pageIdx, totalPages - 1));

                const start = tvPageIndex * TV_PAGE_SIZE;
                const slice = tvAllCards.slice(start, start + TV_PAGE_SIZE);
                tvVisibleCards = slice;

                const frag = document.createDocumentFragment();
                slice.forEach((card, i) => {
                    card.setAttribute("tabindex", "0");
                    card.dataset.tvSlot = String(i);
                    card.classList.remove("tv-card-focused");
                    restoreCardImage(card);
                    frag.appendChild(card);
                });

                movieResultsContainer.innerHTML = "";
                movieResultsContainer.appendChild(frag);
                tvActiveCard = null;
                updatePagerUi();

                if (focusFirst && slice[0]) {
                    slice[0].focus({ preventScroll: true });
                    setFocusedCard(slice[0]);
                }
            } finally {
                tvIsUpdatingGrid = false;
            }
        }

        function captureFreshSearchResults() {
            if (!movieResultsContainer || tvIsUpdatingGrid) return;
            const rawCards = Array.from(movieResultsContainer.querySelectorAll(".subsource-movie-card"));
            if (rawCards.length === 0) {
                tvAllCards = [];
                tvVisibleCards = [];
                tvActiveCard = null;
                if (moviePager) moviePager.hidden = true;
                return;
            }

            // Immediately cancel image fetches on cards 6+ BEFORE browser decodes them!
            rawCards.forEach((card, idx) => {
                if (idx >= TV_PAGE_SIZE) {
                    suspendCardImage(card);
                }
            });

            tvAllCards = rawCards;
            renderTvCardPage(0, false);
        }

        if (prevPageBtn) {
            prevPageBtn.addEventListener("click", (e) => {
                e.preventDefault();
                if (tvPageIndex > 0) renderTvCardPage(tvPageIndex - 1, true);
            });
        }

        if (loadMoreBtn) {
            loadMoreBtn.addEventListener("click", (e) => {
                e.preventDefault();
                const maxPage = Math.ceil(tvAllCards.length / TV_PAGE_SIZE) - 1;
                if (tvPageIndex < maxPage) renderTvCardPage(tvPageIndex + 1, true);
            });
        }

        if (movieResultsContainer) {
            captureFreshSearchResults();
            new MutationObserver(() => {
                if (!tvIsUpdatingGrid) captureFreshSearchResults();
            }).observe(movieResultsContainer, { childList: true, subtree: false });

            // Watch hidden attribute so pager hides cleanly when results clear or title is selected
            new MutationObserver(updatePagerUi).observe(movieResultsContainer, { attributes: true, attributeFilter: ["hidden"] });

            movieResultsContainer.addEventListener("focusin", (e) => {
                const card = e.target.closest(".subsource-movie-card");
                if (card) setFocusedCard(card);
            });

            movieResultsContainer.addEventListener("focusout", (e) => {
                if (!movieResultsContainer.contains(e.relatedTarget)) {
                    setFocusedCard(null);
                }
            });

            movieResultsContainer.addEventListener("keydown", (e) => {
                const card = document.activeElement && document.activeElement.closest(".subsource-movie-card");
                if (!card) return;

                // Throttle held-down D-pad repeats so weak TV CPUs never queue stale focus jumps
                const now = performance.now();
                if (e.repeat && now - tvLastKeyTime < 70) {
                    e.preventDefault();
                    return;
                }
                tvLastKeyTime = now;

                const idx = tvVisibleCards.indexOf(card);
                if (idx === -1) return;

                if (e.key === "ArrowRight" || e.keyCode === 39) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (idx < tvVisibleCards.length - 1) {
                        const next = tvVisibleCards[idx + 1];
                        next.focus({ preventScroll: true });
                        setFocusedCard(next);
                    } else if (loadMoreBtn && !loadMoreBtn.hidden) {
                        loadMoreBtn.focus({ preventScroll: true });
                    }
                } else if (e.key === "ArrowLeft" || e.keyCode === 37) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (idx > 0) {
                        const prev = tvVisibleCards[idx - 1];
                        prev.focus({ preventScroll: true });
                        setFocusedCard(prev);
                    } else if (prevPageBtn && !prevPageBtn.hidden) {
                        prevPageBtn.focus({ preventScroll: true });
                    }
                } else if (e.key === "ArrowUp" || e.keyCode === 38) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (searchQueryInput) searchQueryInput.focus();
                } else if (e.key === "ArrowDown" || e.keyCode === 40) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (loadMoreBtn && !loadMoreBtn.hidden) {
                        loadMoreBtn.focus();
                    } else if (prevPageBtn && !prevPageBtn.hidden) {
                        prevPageBtn.focus();
                    } else {
                        const translateBtn = document.getElementById("translateBtn");
                        if (translateBtn && !translateBtn.disabled) translateBtn.focus();
                    }
                } else if (e.key === "Enter" || e.keyCode === 13 || e.keyCode === 23) {
                    e.preventDefault();
                    card.click();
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
