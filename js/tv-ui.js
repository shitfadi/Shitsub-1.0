/* =========================================================
   SHITSUB - Google TV Mode Controller (v23 - Physical TV Remote Zero-Lag Fix)
   ---------------------------------------------------------
   Changes in v17:
   1. ZERO animations: instant scrollLeft jumps (no smooth-scroll glide,
      no resync timers, no will-change GPU layer bloat).
   2. TV Series fix: Up/Down exits Season & Episode number inputs so
      D-pad never gets trapped inside input[type="number"].
   3. Smart TV Back button: backs out of selected movie subtitles
      before exiting the app.
   4. DPAD_CENTER (keyCode 23) works reliably on buttons, links, and
      Manual SRT file input.
   5. Auto-focus on Multi-SRT ZIP picker and Translation Complete
      Download button.
   6. Memory cleanup: clears detached movie/subtitle queues when hidden
      so low-RAM TVs never leak DOM nodes across searches.
   7. 12s search-stall watchdog shows Retry/Manual fallback if SubSource
      or Turnstile hangs.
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
        const pillHistory = document.getElementById("tvPillHistory");
        const pillApi = document.getElementById("tvPillApi");
        const pillMenu = document.getElementById("tvPillMenu");

        const subsourceCard = document.getElementById("subsourceCard");
        const manualUploadCard = document.getElementById("manualUploadCard");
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
        const selectionArea = document.getElementById("subsourceSelectionArea");
        const changeTitleBtn = document.getElementById("subsourceChangeTitleBtn");
        const srtPicker = document.getElementById("subsourceSrtPicker");
        const srtChoiceList = document.getElementById("subsourceSrtChoiceList");
        const subListContainer = document.getElementById("subsourceSubList");
        const searchQueryInput = document.getElementById("subsourceQuery");
        const srtFileInput = document.getElementById("srtFile");
        const translateBtn = document.getElementById("translateBtn");
        const resultCard = document.getElementById("resultCard");
        const downloadBtn = document.getElementById("downloadBtn");

        const navButtons = [tabSearch, tabManual, pillHistory, pillPrompt, pillApi, pillMenu].filter(Boolean);
        const styleButtons = Array.from(document.querySelectorAll(".tv-style-chip"));

        let currentView = "";
        let overlayHistoryPushed = false;
        let waitingForFilePicker = false;
        let isFixingFocus = false;
        let lastSelectClickTime = 0;

        if (quickBar) quickBar.hidden = false;
        if (styleStrip) styleStrip.hidden = false;

        // Prevent WebView from EVER focusing non-interactive scrollable containers
        [
            movieResultsContainer,
            subListContainer,
            subsourceCard,
            manualUploadCard,
            document.getElementById("cfTurnstileBox")
        ].forEach((el) => {
            if (el) el.setAttribute("tabindex", "-1");
        });

        function safePromptStorageKey() {
            return typeof getCustomPromptKey === "function"
                ? getCustomPromptKey()
                : "shitsub_custom_prompt_malayalam";
        }

        function safePresetStorageKey() {
            return typeof getPresetStorageKey === "function"
                ? getPresetStorageKey()
                : "shitsub_style_preset_malayalam";
        }

        function safeApiStorageKey() {
            return (typeof CONFIG !== "undefined" && CONFIG && CONFIG.STORAGE_KEYS && CONFIG.STORAGE_KEYS.API_KEY)
                ? CONFIG.STORAGE_KEYS.API_KEY
                : "gemini_api_key";
        }

        function safeFocus(el) {
            if (!el || typeof el.focus !== "function") return;
            try {
                el.focus({ preventScroll: true });
            } catch (_) {
                try { el.focus(); } catch (__) {}
            }
        }

        function isVisible(el) {
            return Boolean(el && !el.hidden && el.offsetParent !== null);
        }

        // Instant vertical viewport adjustment (zero animation)
        function scrollElementIntoViewInstant(el) {
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const margin = 48;
            if (rect.bottom > window.innerHeight - margin) {
                window.scrollBy(0, rect.bottom - window.innerHeight + margin + 24);
            } else if (rect.top < margin) {
                window.scrollBy(0, rect.top - margin - 24);
            }
        }



        // =========================================================
        // 0A. STARTUP LOADING SCREEN & ACCURATE BUSY OVERLAY (v21)
        // - Startup splash waits for window.load + Turnstile + TV CPU
        //   settle (min 4.8s, max 8.5s) so first scroll is butter-smooth.
        // - Movie/Subtitle overlays wait for actual poster image decode
        //   and DOM paint settle (with min display time) so they never
        //   disappear early while the TV is still lagging.
        // =========================================================
        const startupSplash = document.getElementById("tvStartupSplash");
        const splashStatusEl = document.getElementById("tvSplashStatus");
        const busyOverlay = document.getElementById("tvBusyOverlay");
        const busyTitleEl = document.getElementById("tvBusyTitle");
        const busySubEl = document.getElementById("tvBusySub");

        let splashActive = Boolean(startupSplash && !startupSplash.classList.contains("tv-splash-hidden"));
        // No startup loading screen any more: the page is shown right away.
        if (!splashActive) {
            requestAnimationFrame(() => {
                safeFocus(tabSearch);
            });
        }
        let busyActive = false;
        let busyShownAt = 0;
        let busyMode = ""; // "search" | "movies" | "subtitles" | "download" | "more"
        let busySafetyTimer = 0;
        let busySettleTimer = 0;
        let busySessionId = 0;

        function dismissStartupSplash() {
            if (!splashActive) return;
            splashActive = false;
            if (startupSplash) {
                startupSplash.classList.add("tv-splash-hidden");
                setTimeout(() => {
                    try { startupSplash.remove(); } catch (_) {}
                }, 50);
            }
            requestAnimationFrame(() => {
                safeFocus(tabSearch);
            });
        }

        if (splashActive) {
            const splashStart = performance.now();
            const MIN_SPLASH_MS = 8000;          // Full 8s TV startup settle window
            const POST_READY_SETTLE_MS = 1500;   // Extra idle settle after load + Turnstile
            const MAX_SPLASH_MS = 10000;         // Hard upper cap so it never hangs

            let windowLoaded = document.readyState === "complete";
            let splashFinalizeScheduled = false;

            const tryFinalizeSplash = () => {
                if (!splashActive || splashFinalizeScheduled || !windowLoaded) return;

                const elapsed = performance.now() - splashStart;
                const turnstileReady = typeof window.turnstile !== "undefined";

                // Wait for Turnstile up to 7s; after that proceed anyway
                if (!turnstileReady && elapsed < 7000) {
                    if (splashStatusEl && elapsed > 2000) {
                        splashStatusEl.textContent = "Preparing TV interface...";
                    }
                    setTimeout(tryFinalizeSplash, 250);
                    return;
                }

                splashFinalizeScheduled = true;
                if (splashStatusEl) splashStatusEl.textContent = "Almost ready...";

                const waitMore = Math.max(POST_READY_SETTLE_MS, MIN_SPLASH_MS - elapsed);
                setTimeout(() => {
                    requestAnimationFrame(() => {
                        requestAnimationFrame(dismissStartupSplash);
                    });
                }, waitMore);
            };

            if (windowLoaded) {
                tryFinalizeSplash();
            } else {
                window.addEventListener("load", () => {
                    windowLoaded = true;
                    tryFinalizeSplash();
                }, { once: true });
            }

            setTimeout(dismissStartupSplash, MAX_SPLASH_MS);
        }

        function showBusyOverlay(title, sub, mode) {
            if (!busyOverlay || splashActive) return;
            clearTimeout(busySettleTimer);
            clearTimeout(busySafetyTimer);
            busySessionId++;
            if (!busyActive) {
                busyShownAt = performance.now();
            }
            busyMode = mode || busyMode || "generic";
            if (busyTitleEl) busyTitleEl.textContent = title || "Loading...";
            if (busySubEl) busySubEl.textContent = sub || "Please wait a moment";
            busyOverlay.hidden = false;
            busyActive = true;
            // Safety cap: never trap user if network fails silently
            busySafetyTimer = setTimeout(() => hideBusyOverlay(0, true), 18000);
        }

        function hideBusyOverlay(settleDelayMs, immediate) {
            if (!busyOverlay || !busyActive) return;
            clearTimeout(busySettleTimer);

            if (immediate || settleDelayMs === 0) {
                clearTimeout(busySafetyTimer);
                busyOverlay.hidden = true;
                busyActive = false;
                busyMode = "";
                return;
            }

            const MIN_BUSY_MS = 6000;
            const elapsed = performance.now() - busyShownAt;
            const requestedDelay = typeof settleDelayMs === "number" ? settleDelayMs : 950;
            const finalDelay = Math.max(requestedDelay, MIN_BUSY_MS - elapsed);

            const mySession = busySessionId;
            busySettleTimer = setTimeout(() => {
                if (mySession !== busySessionId) return;
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        if (mySession !== busySessionId) return;
                        clearTimeout(busySafetyTimer);
                        busyOverlay.hidden = true;
                        busyActive = false;
                        busyMode = "";
                    });
                });
            }, Math.max(0, finalDelay));
        }

        // Wait until visible poster images actually finish loading & decoding before hiding overlay
        function hideBusyAfterImagesSettle(container, postDecodeDelayMs, maxWaitMs) {
            if (!busyActive) return;
            const mySession = busySessionId;
            const postDelay = typeof postDecodeDelayMs === "number" ? postDecodeDelayMs : 850;
            const capMs = typeof maxWaitMs === "number" ? maxWaitMs : 3800;

            const imgs = container ? Array.from(container.querySelectorAll("img")) : [];
            if (imgs.length === 0) {
                hideBusyOverlay(postDelay, false);
                return;
            }

            let finished = false;
            const done = () => {
                if (finished || mySession !== busySessionId) return;
                finished = true;
                hideBusyOverlay(postDelay, false);
            };

            let pending = 0;
            const onOneReady = () => {
                pending--;
                if (pending <= 0) done();
            };

            imgs.forEach((img) => {
                if (!img.getAttribute("src")) return;
                if (img.complete && img.naturalWidth > 0) {
                    if (typeof img.decode === "function") {
                        pending++;
                        img.decode().then(onOneReady).catch(onOneReady);
                    }
                    return;
                }
                pending++;
                const handle = () => {
                    img.removeEventListener("load", handle);
                    img.removeEventListener("error", handle);
                    if (typeof img.decode === "function") {
                        img.decode().then(onOneReady).catch(onOneReady);
                    } else {
                        onOneReady();
                    }
                };
                img.addEventListener("load", handle, { once: true });
                img.addEventListener("error", handle, { once: true });
            });

            if (pending === 0) {
                done();
            } else {
                setTimeout(done, capMs);
            }
        }

        // =========================================================
        // 0. PRESS-OK-TO-TYPE KEYBOARD LOCK (STOPS AUTO KEYBOARD POPUPS)
        // Inputs stay readOnly + inputMode="none" while navigating with D-pad.
        // Pressing OK / Enter unlocks the box and opens the TV keyboard!
        // =========================================================
        const seasonInput = document.getElementById("subsourceSeason");
        const episodeInput = document.getElementById("subsourceEpisode");
        const searchCapsule = searchQueryInput && searchQueryInput.closest(".subsource-search-capsule");
        const lockedInputs = [searchQueryInput, seasonInput, episodeInput].filter(Boolean);

        // Add subtle "OK to type" pill next to Search button
        if (searchCapsule) {
            const searchSubmitBtn = document.getElementById("subsourceSearchBtn");
            const hint = document.createElement("span");
            hint.className = "tv-type-hint";
            hint.setAttribute("aria-hidden", "true");
            hint.textContent = "OK to type";
            if (searchSubmitBtn) {
                searchCapsule.insertBefore(hint, searchSubmitBtn);
            } else {
                searchCapsule.appendChild(hint);
            }
        }

        let isUnlockingInput = false;
        let unlockGuardTimer = 0;

        function lockTvInput(input) {
            if (!input) return;
            input.readOnly = true;
            input.setAttribute("inputmode", "none");
            input.dataset.tvTyping = "0";
            input.classList.add("tv-input-locked");
            input.classList.remove("tv-input-typing");
            if (input === searchQueryInput && searchCapsule) {
                searchCapsule.classList.toggle("tv-capsule-locked-focus", document.activeElement === input);
            }
        }

        function unlockTvInputForTyping(input, fromClick) {
            if (!input) return;
            if (typeof window.__loadShitsubTurnstile === "function") {
                window.__loadShitsubTurnstile();
            }

            // Guard blur listener so our synchronous blur->focus IME trigger does NOT re-lock the input!
            isUnlockingInput = true;
            clearTimeout(unlockGuardTimer);

            input.readOnly = false;
            const origMode = input.type === "number" ? "numeric" : "text";
            input.setAttribute("inputmode", origMode);
            input.dataset.tvTyping = "1";
            input.classList.remove("tv-input-locked");
            input.classList.add("tv-input-typing");
            if (input === searchQueryInput && searchCapsule) {
                searchCapsule.classList.remove("tv-capsule-locked-focus");
            }

            // Synchronous blur -> focus INSIDE the user gesture so Android WebView opens the soft keyboard
            try { input.blur(); } catch (_) {}
            try { input.focus(); } catch (_) {}
            if (!fromClick) {
                try { input.click(); } catch (_) {}
            }
            try {
                if (input.type === "text" && typeof input.setSelectionRange === "function") {
                    const len = input.value.length;
                    input.setSelectionRange(len, len);
                }
            } catch (_) {}

            unlockGuardTimer = setTimeout(() => {
                isUnlockingInput = false;
            }, 250);
        }

        function isTvInputLocked(el) {
            return Boolean(el && el.tagName === "INPUT" && el.classList.contains("tv-input-locked") && el.dataset.tvTyping !== "1");
        }

        lockedInputs.forEach((inp) => {
            lockTvInput(inp);
            inp.addEventListener("focus", () => {
                if (inp === searchQueryInput && searchCapsule && isTvInputLocked(inp)) {
                    searchCapsule.classList.add("tv-capsule-locked-focus");
                }
            });
            inp.addEventListener("click", () => {
                if (isTvInputLocked(inp)) {
                    unlockTvInputForTyping(inp, true);
                }
            });
            inp.addEventListener("blur", () => {
                if (isUnlockingInput) return;
                if (inp === searchQueryInput && searchCapsule) {
                    searchCapsule.classList.remove("tv-capsule-locked-focus");
                }
                lockTvInput(inp);
            });
        });

        // Trigger Turnstile + instant loading overlay on Search, Recent chips, and Find Subtitles
        if (recentChipsContainer) {
            recentChipsContainer.addEventListener("click", (e) => {
                if (typeof window.__loadShitsubTurnstile === "function") window.__loadShitsubTurnstile();
                if (e.target && e.target.closest(".subsource-recent-chip")) {
                    showBusyOverlay("Searching Movies...", "Fetching results from SubSource", "movies");
                }
            }, true);
        }
        const searchBtnEl = document.getElementById("subsourceSearchBtn");
        if (searchBtnEl) {
            searchBtnEl.addEventListener("click", () => {
                if (typeof window.__loadShitsubTurnstile === "function") window.__loadShitsubTurnstile();
                if (searchQueryInput && searchQueryInput.value.trim()) {
                    showBusyOverlay("Searching Movies...", "Fetching results from SubSource", "movies");
                }
            }, true);
        }
        const findSubtitlesBtn = document.getElementById("subsourceFindSubtitlesBtn");
        if (findSubtitlesBtn) {
            findSubtitlesBtn.addEventListener("click", () => {
                showBusyOverlay("Loading Subtitles...", "Fetching episode subtitles", "subtitles");
            }, true);
        }

        // =========================================================
        // 1. HORIZONTAL MOVIE ROW (5-CARD SYNC CAP + INSTANT SCROLL)
        // =========================================================
        const TV_CARD_BATCH_SIZE = 5;
        const CARD_STRIDE_PX = 226;
        const CARD_WIDTH_PX = 210;

        const TV_SMOOTH_ROW_SCROLL = true;
        let tvExtraCardQueue = [];
        let tvRowItems = [];
        let tvActiveCard = null;
        let tvIsMutatingCards = false;
        let cachedRowWidth = 1192;
        let rowTargetLeft = 0;
        let rowResyncTimer = 0;
        let capObserver = null;

        function discardOwnMovieMutations() {
            if (!capObserver) return;
            try { capObserver.takeRecords(); } catch (_) {}
        }

        function resetMovieRowScroll() {
            clearTimeout(rowResyncTimer);
            rowTargetLeft = 0;
            if (movieResultsContainer) {
                movieResultsContainer.scrollLeft = 0;
            }
        }

        function moveRowTo(left) {
            if (!movieResultsContainer) return;
            if (TV_SMOOTH_ROW_SCROLL && typeof movieResultsContainer.scrollTo === "function") {
                try {
                    movieResultsContainer.scrollTo({ left: left, top: 0, behavior: "smooth" });
                    return;
                } catch (_) {}
            }
            movieResultsContainer.scrollLeft = left;
        }

        function scheduleRowResync() {
            clearTimeout(rowResyncTimer);
            rowResyncTimer = setTimeout(() => {
                if (movieResultsContainer) {
                    rowTargetLeft = movieResultsContainer.scrollLeft;
                }
            }, 320);
        }

        function suspendCardImage(card) {
            const img = card.querySelector("img");
            if (!img) return;
            const src = img.getAttribute("src");
            if (src) {
                img.dataset.tvSrc = src;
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

        // Smooth horizontal movie card swipe (tracks target so fast presses stay smooth)
        function scrollIndexIntoViewInstant(index) {
            if (!movieResultsContainer || index < 0) return;
            const viewW = cachedRowWidth || 1192;
            const itemLeft = index * CARD_STRIDE_PX;
            const itemRight = itemLeft + CARD_WIDTH_PX;

            let target = rowTargetLeft;
            if (itemRight > target + viewW - 24) {
                target = Math.max(0, itemRight - viewW + 28);
            } else if (itemLeft < target + 16) {
                target = Math.max(0, itemLeft - 16);
            }

            if (target === rowTargetLeft) return;
            rowTargetLeft = target;
            moveRowTo(target);
            scheduleRowResync();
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
            if (movieResultsContainer.clientWidth > 0) {
                cachedRowWidth = movieResultsContainer.clientWidth;
            }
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
            showBusyOverlay("Loading More...", "Preparing next posters", "more");
            tvIsMutatingCards = true;
            try {
                const oldBtn = movieResultsContainer.querySelector(".tv-load-more-btn");
                if (oldBtn) oldBtn.remove();

                const nextBatch = tvExtraCardQueue.splice(0, TV_CARD_BATCH_SIZE);
                const frag = document.createDocumentFragment();
                nextBatch.forEach((card) => {
                    card.setAttribute("tabindex", "0");
                    restoreCardImage(card);
                    frag.appendChild(card);
                });

                movieResultsContainer.appendChild(frag);
                renderLoadMoreCardIfNeeded();

                if (nextBatch[0]) {
                    const newIdx = tvRowItems.indexOf(nextBatch[0]);
                    safeFocus(nextBatch[0]);
                    setFocusedCard(nextBatch[0]);
                    scrollIndexIntoViewInstant(newIdx);
                }
                hideBusyAfterImagesSettle(movieResultsContainer, 650, 4000);
            } finally {
                tvIsMutatingCards = false;
                discardOwnMovieMutations();
            }
        }

        function applyTvHorizontalCardCap() {
            if (!movieResultsContainer || tvIsMutatingCards) return;
            tvIsMutatingCards = true;
            try {
                tvExtraCardQueue = [];
                tvActiveCard = null;
                resetMovieRowScroll();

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
                    restoreCardImage(card);
                });

                renderLoadMoreCardIfNeeded();
                if (tvRowItems.length > 0 && busyActive) {
                    hideBusyAfterImagesSettle(movieResultsContainer, 900, 4500);
                }
            } finally {
                tvIsMutatingCards = false;
                discardOwnMovieMutations();
            }
        }

        if (movieResultsContainer) {
            applyTvHorizontalCardCap();
            capObserver = new MutationObserver(() => {
                if (!tvIsMutatingCards) applyTvHorizontalCardCap();
            });
            capObserver.observe(movieResultsContainer, { childList: true, subtree: false });

            // Release detached cards when results container is cleared/hidden
            new MutationObserver(() => {
                if (movieResultsContainer.hidden && movieResultsContainer.childElementCount === 0) {
                    tvExtraCardQueue = [];
                    tvRowItems = [];
                    tvActiveCard = null;
                }
            }).observe(movieResultsContainer, { attributes: true, attributeFilter: ["hidden"] });

            movieResultsContainer.addEventListener("focusin", (e) => {
                const item = e.target.closest(".subsource-movie-card, .tv-load-more-btn");
                if (!item) return;
                setFocusedCard(item);
                const idx = tvRowItems.indexOf(item);
                if (idx !== -1) scrollIndexIntoViewInstant(idx);
            });

            movieResultsContainer.addEventListener("focusout", (e) => {
                if (!movieResultsContainer.contains(e.relatedTarget)) {
                    setFocusedCard(null);
                }
            });
        }

        // =========================================================
        // 2. TV-ONLY SUBTITLE RELEASE CAP (6 AT A TIME + LOAD MORE)
        // =========================================================
        const TV_SUB_BATCH_SIZE = 6;
        let tvExtraSubQueue = [];
        let tvSubItems = [];
        let tvTotalSubCount = 0;
        let tvActiveSubItem = null;
        let tvIsMutatingSubs = false;
        let tvSubObserver = null;

        function discardOwnSubMutations() {
            if (!tvSubObserver) return;
            try { tvSubObserver.takeRecords(); } catch (_) {}
        }

        function setFocusedSubItem(el) {
            if (tvActiveSubItem && tvActiveSubItem !== el) {
                tvActiveSubItem.classList.remove("tv-sub-focused");
            }
            tvActiveSubItem = el || null;
            if (tvActiveSubItem) {
                tvActiveSubItem.classList.add("tv-sub-focused");
            }
        }

        function prepSubCardForTv(card) {
            if (card.getAttribute("tabindex") !== "0") {
                card.setAttribute("tabindex", "0");
            }
            const innerBtns = card.querySelectorAll("button, a");
            for (let j = 0; j < innerBtns.length; j++) {
                if (innerBtns[j].getAttribute("tabindex") !== "-1") {
                    innerBtns[j].setAttribute("tabindex", "-1");
                }
            }
        }

        function refreshSubItemsCache() {
            if (!subListContainer) {
                tvSubItems = [];
                return;
            }
            tvSubItems = Array.from(subListContainer.querySelectorAll(".subsource-sub-card, .tv-sub-load-more-btn"));
        }

        function renderSubCountAndMoreButton() {
            if (!subListContainer) return;

            const oldBar = subListContainer.querySelector(".tv-sub-count-bar");
            if (oldBar) oldBar.remove();
            const oldBtn = subListContainer.querySelector(".tv-sub-load-more-btn");
            if (oldBtn) oldBtn.remove();

            const shownCards = subListContainer.querySelectorAll(".subsource-sub-card").length;
            if (shownCards === 0) {
                refreshSubItemsCache();
                return;
            }

            if (tvTotalSubCount > TV_SUB_BATCH_SIZE) {
                const countBar = document.createElement("div");
                countBar.className = "tv-sub-count-bar";
                countBar.textContent = `Showing ${shownCards} of ${tvTotalSubCount} subtitle releases`;
                subListContainer.insertBefore(countBar, subListContainer.firstChild);
            }

            if (tvExtraSubQueue.length > 0) {
                const remaining = tvExtraSubQueue.length;
                const nextCount = Math.min(TV_SUB_BATCH_SIZE, remaining);
                const moreSubBtn = document.createElement("button");
                moreSubBtn.type = "button";
                moreSubBtn.className = "tv-sub-load-more-btn";
                moreSubBtn.setAttribute("tabindex", "0");
                moreSubBtn.textContent = `Load More Subtitles (+${nextCount} of ${remaining} more)`;

                moreSubBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    appendNextSubBatch();
                });

                subListContainer.appendChild(moreSubBtn);
            }

            refreshSubItemsCache();
        }

        function appendNextSubBatch() {
            if (!subListContainer || tvExtraSubQueue.length === 0) return;
            tvIsMutatingSubs = true;
            try {
                const oldBtn = subListContainer.querySelector(".tv-sub-load-more-btn");
                if (oldBtn) oldBtn.remove();

                const nextBatch = tvExtraSubQueue.splice(0, TV_SUB_BATCH_SIZE);
                const frag = document.createDocumentFragment();
                nextBatch.forEach((card) => {
                    prepSubCardForTv(card);
                    frag.appendChild(card);
                });

                subListContainer.appendChild(frag);
                renderSubCountAndMoreButton();

                if (nextBatch[0]) {
                    safeFocus(nextBatch[0]);
                    setFocusedSubItem(nextBatch[0]);
                    scrollElementIntoViewInstant(nextBatch[0]);
                }
            } finally {
                tvIsMutatingSubs = false;
                discardOwnSubMutations();
            }
        }

        function applyTvSubListCap() {
            if (!subListContainer || tvIsMutatingSubs) return;
            tvIsMutatingSubs = true;
            try {
                tvExtraSubQueue = [];
                tvActiveSubItem = null;

                const oldBar = subListContainer.querySelector(".tv-sub-count-bar");
                if (oldBar) oldBar.remove();
                const oldBtn = subListContainer.querySelector(".tv-sub-load-more-btn");
                if (oldBtn) oldBtn.remove();

                const allSubs = Array.from(subListContainer.querySelectorAll(".subsource-sub-card"));
                tvTotalSubCount = allSubs.length;

                allSubs.forEach((card, idx) => {
                    if (idx >= TV_SUB_BATCH_SIZE) {
                        card.remove();
                        tvExtraSubQueue.push(card);
                        return;
                    }
                    prepSubCardForTv(card);
                });

                renderSubCountAndMoreButton();
                if (tvSubItems.length > 0 && busyActive) {
                    hideBusyOverlay(950, false);
                }
            } finally {
                tvIsMutatingSubs = false;
                discardOwnSubMutations();
            }
        }

        if (subListContainer) {
            applyTvSubListCap();
            tvSubObserver = new MutationObserver(() => {
                if (!tvIsMutatingSubs) applyTvSubListCap();
            });
            tvSubObserver.observe(subListContainer, { childList: true, subtree: false });

            subListContainer.addEventListener("focusin", (e) => {
                const item = e.target.closest(".subsource-sub-card, .tv-sub-load-more-btn");
                if (item) setFocusedSubItem(item);
            });

            subListContainer.addEventListener("focusout", (e) => {
                if (!subListContainer.contains(e.relatedTarget)) {
                    setFocusedSubItem(null);
                }
            });
        }

        // Auto-reveal subtitles on selection & release detached subtitle queue when hidden
        if (selectionArea) {
            new MutationObserver(() => {
                if (selectionArea.hidden) {
                    tvExtraSubQueue = [];
                    tvSubItems = [];
                    tvActiveSubItem = null;
                    return;
                }
                if (currentView === "search") {
                    pushOverlayHistory();
                    setTimeout(() => {
                        if (selectionArea.hidden) return;
                        const epArea = document.getElementById("subsourceEpisodeArea");
                        if (epArea && !epArea.hidden && busyActive) {
                            hideBusyOverlay(600, false);
                        }
                        if (tvSubItems.length === 0 && subListContainer) {
                            applyTvSubListCap();
                        }
                        if (tvSubItems.length > 0 && isVisible(tvSubItems[0])) {
                            scrollElementIntoViewInstant(tvSubItems[0]);
                        }
                    }, 120);
                }
            }).observe(selectionArea, { attributes: true, attributeFilter: ["hidden"] });
        }

        // Auto-focus first choice when Multi-SRT ZIP picker opens
        if (srtPicker && srtChoiceList) {
            new MutationObserver(() => {
                if (!srtPicker.hidden) {
                    const firstChoice = srtChoiceList.querySelector("button, [tabindex='0']");
                    if (firstChoice) {
                        safeFocus(firstChoice);
                        scrollElementIntoViewInstant(firstChoice);
                    }
                }
            }).observe(srtPicker, { attributes: true, attributeFilter: ["hidden"] });
        }

        // Auto-focus Download button when Translation Complete card appears
        if (resultCard && downloadBtn) {
            new MutationObserver(() => {
                if (isVisible(resultCard) && isVisible(downloadBtn)) {
                    safeFocus(downloadBtn);
                    scrollElementIntoViewInstant(resultCard);
                }
            }).observe(resultCard, { attributes: true, attributeFilter: ["style", "class", "hidden"] });
        }

        // =========================================================
        // 3. SINGLE UNIFIED CAPTURE-PHASE D-PAD NAVIGATOR
        // O(1) Fast Paths for Nav Bar, Style Strip, Movie Row,
        // Subtitle List, and Translate Button!
        // =========================================================
        let navLastKeyTime = 0;

        const HIDDEN_MOBILE_ANCESTORS =
            ".source-mode-card, .style-card, #customPromptCard, #geminiApiCard, .footer, #cfTurnstileBox";

        function getFocusables() {
            const menuOpen = Boolean(sideMenu && sideMenu.classList.contains("open"));
            const root = menuOpen ? sideMenu : appRoot;
            const sel = "button, a[href], input, select, textarea, [tabindex='0']";
            const nodes = root.querySelectorAll(sel);
            const out = [];
            for (let i = 0; i < nodes.length; i++) {
                const el = nodes[i];
                if (el.disabled) continue;
                if (el.getAttribute("tabindex") === "-1") continue;
                if (el.getAttribute("aria-hidden") === "true") continue;
                if (el.closest("[hidden]")) continue;
                if (el.classList.contains("history-head")) continue;
                if (!menuOpen && el.closest(HIDDEN_MOBILE_ANCESTORS)) continue;
                const parentSub = el.parentElement && el.parentElement.closest(".subsource-sub-card");
                if (parentSub) continue;
                out.push(el);
            }
            return out;
        }

        function spatialNavigate(dir) {
            const current = document.activeElement;

            if (!current || current === document.body || current === document.documentElement) {
                const all = getFocusables();
                for (let i = 0; i < all.length; i++) {
                    const r = all[i].getBoundingClientRect();
                    if (r.width > 0 && r.height > 0) {
                        safeFocus(all[i]);
                        return true;
                    }
                }
                return false;
            }

            const c = current.getBoundingClientRect();
            const cy = c.top + c.height / 2;

            const all = getFocusables();
            let best = null;
            let bestRect = null;
            let bestScore = Infinity;

            for (let i = 0; i < all.length; i++) {
                const el = all[i];
                if (el === current) continue;
                if (el.contains(current) || current.contains(el)) continue;

                const r = el.getBoundingClientRect();
                if (r.width === 0 && r.height === 0) continue;

                const ey = r.top + r.height / 2;
                let gap, score;

                if (dir === "right" || dir === "left") {
                    gap = (dir === "right") ? (r.left - c.right) : (c.left - r.right);
                    if (gap < -4) continue;
                    const vOverlap = Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top);
                    if (vOverlap < Math.min(c.height, r.height) * 0.45) continue;
                    score = gap + Math.abs(ey - cy) * 0.4;
                } else {
                    gap = (dir === "down") ? (r.top - c.bottom) : (c.top - r.bottom);
                    if (gap < -4) continue;
                    const hOverlap = Math.min(c.right, r.right) - Math.max(c.left, r.left);
                    const hGap = Math.max(0, Math.max(c.left - r.right, r.left - c.right));
                    score = gap + (hOverlap > 0 ? 0 : hGap * 1.6);
                }

                if (score < bestScore) {
                    bestScore = score;
                    best = el;
                    bestRect = r;
                }
            }

            if (best) {
                const inMovieRow = Boolean(movieResultsContainer && movieResultsContainer.contains(best));
                if (!inMovieRow && bestRect) {
                    const offScreen =
                        bestRect.top < 16 ||
                        bestRect.bottom > window.innerHeight - 16;
                    if (offScreen) {
                        scrollElementIntoViewInstant(best);
                    }
                }
                safeFocus(best);
                return true;
            }
            return false;
        }

        function indexInMovieRow(el) {
            if (!el || tvRowItems.length === 0) return -1;
            let idx = tvRowItems.indexOf(el);
            if (idx !== -1) return idx;
            const item = el.closest && el.closest(".subsource-movie-card, .tv-load-more-btn");
            return item ? tvRowItems.indexOf(item) : -1;
        }

        function indexInSubList(el) {
            if (!el || tvSubItems.length === 0) return -1;
            let idx = tvSubItems.indexOf(el);
            if (idx !== -1) return idx;
            const item = el.closest && el.closest(".subsource-sub-card, .tv-sub-load-more-btn");
            return item ? tvSubItems.indexOf(item) : -1;
        }

        function triggerSubCardAction(card) {
            if (!card) return;
            if (card.classList.contains("tv-sub-load-more-btn")) {
                card.click();
                return;
            }
            const btn = card.querySelector("button");
            if (btn) {
                btn.click();
            } else {
                card.click();
            }
        }

        document.addEventListener("keydown", (e) => {
            const code = e.keyCode;
            const key = e.key;
            const ae = document.activeElement;

            // Absorb remote presses during startup splash so inputs don't queue up and cause lag
            if (splashActive) {
                e.preventDefault();
                e.stopImmediatePropagation();
                return;
            }
            // While searching/loading subtitles, block navigation keys (Back cancels overlay)
            if (busyActive) {
                const isBackKey = key === "Escape" || key === "GoBack" || key === "BrowserBack" || code === 4 || code === 27 || code === 10009;
                if (isBackKey) {
                    hideBusyOverlay(0);
                }
                e.preventDefault();
                e.stopImmediatePropagation();
                return;
            }

            // Reliable OK / Select / DPAD_CENTER handling across ALL TV buttons, links, file input, locked inputs & cards
            if (key === "Enter" || key === "Select" || code === 13 || code === 23 || code === 66) {
                if (!ae) return;
                // Press OK on a locked Search / Season / Episode input -> open keyboard!
                if (isTvInputLocked(ae)) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    unlockTvInputForTyping(ae, false);
                    return;
                }
                // If actively typing in Search and user hits Enter -> let search submit, show overlay, then re-lock
                if (ae === searchQueryInput && ae.dataset.tvTyping === "1" && (key === "Enter" || code === 13 || code === 66)) {
                    if (ae.value.trim()) {
                        showBusyOverlay("Searching Movies...", "Fetching results from SubSource", "movies");
                    }
                    setTimeout(() => {
                        lockTvInput(ae);
                    }, 60);
                    return;
                }
                const movieCard = ae.closest && ae.closest(".subsource-movie-card, .tv-load-more-btn");
                if (movieCard) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    if (movieCard.classList.contains("subsource-movie-card")) {
                        showBusyOverlay("Loading Subtitles...", "Fetching available releases", "subtitles");
                    }
                    movieCard.click();
                    return;
                }
                const subItem = ae.closest && ae.closest(".subsource-sub-card, .tv-sub-load-more-btn");
                if (subItem) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    if (subItem.classList.contains("subsource-sub-card")) {
                        showBusyOverlay("Downloading Subtitle...", "Preparing English SRT", "download");
                    }
                    triggerSubCardAction(subItem);
                    return;
                }
                if (code === 23 && !ae.disabled) {
                    const isFileInput = ae.tagName === "INPUT" && (ae.getAttribute("type") || "").toLowerCase() === "file";
                    if (ae.tagName === "BUTTON" || ae.tagName === "A" || isFileInput) {
                        const nowClick = performance.now();
                        if (nowClick - lastSelectClickTime > 160) {
                            lastSelectClickTime = nowClick;
                            e.preventDefault();
                            e.stopImmediatePropagation();
                            ae.click();
                        }
                    }
                }
                return;
            }

            let dir = null;
            if (key === "ArrowRight" || code === 39) dir = "right";
            else if (key === "ArrowLeft" || code === 37) dir = "left";
            else if (key === "ArrowDown" || code === 40) dir = "down";
            else if (key === "ArrowUp" || code === 38) dir = "up";
            if (!dir) return;

            if (ae && ae.tagName === "TEXTAREA") return;
            if (ae && ae.tagName === "INPUT") {
                if (!isTvInputLocked(ae)) {
                    const t = (ae.getAttribute("type") || "text").toLowerCase();
                    // Only keep Left/Right inside text inputs while actively typing; ALWAYS allow Up/Down!
                    const isTextEntry = t === "text" || t === "search" || t === "password" || t === "email" || t === "url" || t === "tel";
                    if (isTextEntry && (dir === "left" || dir === "right")) return;
                    if (t === "range" && (dir === "left" || dir === "right")) return;
                }
            }

            // Physical IR/BT remotes often fire rapid bursts with e.repeat === false on Android WebView.
            // Enforce an unconditional minimum gap so hardware bursts never queue layout work.
            const now = performance.now();
            const minGap = e.repeat
                ? ((dir === "up" || dir === "down") ? 95 : 75)
                : 50;
            if (now - navLastKeyTime < minGap) {
                e.preventDefault();
                e.stopImmediatePropagation();
                return;
            }
            navLastKeyTime = now;

            const inNav = navButtons.indexOf(ae);
            const inStyle = styleButtons.indexOf(ae);
            const rowIdx = indexInMovieRow(ae);
            const isSearchControl = ae === searchQueryInput || ae === searchBtnEl;

            // FAST PATH 1: Horizontal (Left/Right) — O(1), zero layout reads
            if (dir === "left" || dir === "right") {
                if (inNav !== -1) {
                    const nextNav = navButtons[dir === "right" ? inNav + 1 : inNav - 1];
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    if (nextNav) safeFocus(nextNav);
                    return;
                }

                if (inStyle !== -1) {
                    const nextStyle = styleButtons[dir === "right" ? inStyle + 1 : inStyle - 1];
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    if (nextStyle) safeFocus(nextStyle);
                    return;
                }

                if (isSearchControl) {
                    if (dir === "right" && ae === searchQueryInput && isVisible(searchBtnEl)) {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        safeFocus(searchBtnEl);
                        return;
                    }
                    if (dir === "left" && ae === searchBtnEl && isVisible(searchQueryInput)) {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        safeFocus(searchQueryInput);
                        return;
                    }
                }

                if (rowIdx !== -1) {
                    const nextIdx = dir === "right" ? rowIdx + 1 : rowIdx - 1;
                    const next = tvRowItems[nextIdx];
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    if (next) {
                        safeFocus(next);
                        setFocusedCard(next);
                        scrollIndexIntoViewInstant(nextIdx);
                    }
                    return;
                }
            }

            // FAST PATH 2: Vertical (Up/Down) — O(1) across Top Nav, Style, Search, Movie Row & Subtitles
            if (dir === "up" || dir === "down") {
                const activeNavBtn = navButtons.find((b) => b.classList.contains("active")) || tabSearch;
                const activeStyleBtn = styleButtons.find((b) => b.classList.contains("active")) || styleButtons[0];

                // Top Nav -> Down
                if (inNav !== -1 && dir === "down") {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    if (currentView !== "api" && isVisible(activeStyleBtn)) {
                        safeFocus(activeStyleBtn);
                    } else if (currentView === "api") {
                        safeFocus(isVisible(editApiBtnTv) ? editApiBtnTv : (isVisible(apiInputTv) ? apiInputTv : closeApiBtn));
                    } else if (currentView === "history") {
                        spatialNavigate("down");
                    }
                    return;
                }

                // Style Strip -> Up / Down
                if (inStyle !== -1) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    if (dir === "up") {
                        safeFocus(activeNavBtn);
                    } else if (currentView === "search" && isVisible(searchQueryInput)) {
                        safeFocus(searchQueryInput);
                    } else if (currentView === "manual") {
                        safeFocus(isVisible(srtFileInput) ? srtFileInput : translateBtn);
                    } else if (currentView === "prompt") {
                        safeFocus(isVisible(editPromptBtnTv) ? editPromptBtnTv : (isVisible(promptInput) ? promptInput : closePromptBtn));
                    }
                    return;
                }

                // Search Bar -> Up (directly to Style Strip, zero DOM scan)
                if (isSearchControl && dir === "up") {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    safeFocus(isVisible(activeStyleBtn) ? activeStyleBtn : activeNavBtn);
                    return;
                }

                // Search Bar -> Down (if no recent chips visible, jump straight to Movie Row or Translate)
                if (isSearchControl && dir === "down") {
                    const recentRow = document.getElementById("subsourceRecentRow");
                    const hasRecent = isVisible(recentRow) && recentChipsContainer && recentChipsContainer.querySelector(".subsource-recent-chip");
                    if (!hasRecent) {
                        if (tvRowItems.length > 0 && isVisible(tvRowItems[0])) {
                            e.preventDefault();
                            e.stopImmediatePropagation();
                            safeFocus(tvRowItems[0]);
                            setFocusedCard(tvRowItems[0]);
                            scrollIndexIntoViewInstant(0);
                            return;
                        }
                        if (translateBtn && !translateBtn.disabled && isVisible(translateBtn)) {
                            e.preventDefault();
                            e.stopImmediatePropagation();
                            safeFocus(translateBtn);
                            return;
                        }
                    }
                }

                // Movie Row -> Up (directly to Recent or Search Bar)
                if (rowIdx !== -1 && dir === "up") {
                    const recentChip = recentChipsContainer && recentChipsContainer.querySelector(".subsource-recent-chip");
                    const targetUp = (recentChip && isVisible(recentChip)) ? recentChip : searchQueryInput;
                    if (targetUp && isVisible(targetUp)) {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        safeFocus(targetUp);
                        scrollElementIntoViewInstant(targetUp);
                        return;
                    }
                }

                // Subtitle Release List Up/Down <-> Translate SRT (O(1))
                const subIdx = indexInSubList(ae);
                if (subIdx !== -1) {
                    const nextSubIdx = dir === "down" ? subIdx + 1 : subIdx - 1;
                    if (nextSubIdx >= 0 && nextSubIdx < tvSubItems.length) {
                        const targetItem = tvSubItems[nextSubIdx];
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        safeFocus(targetItem);
                        setFocusedSubItem(targetItem);
                        scrollElementIntoViewInstant(targetItem);
                        return;
                    }
                    if (dir === "down" && translateBtn && !translateBtn.disabled && isVisible(translateBtn)) {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        safeFocus(translateBtn);
                        scrollElementIntoViewInstant(translateBtn);
                        return;
                    }
                }

                if (dir === "up" && ae === translateBtn && currentView === "search" && tvSubItems.length > 0 && isVisible(tvSubItems[tvSubItems.length - 1])) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    const lastSub = tvSubItems[tvSubItems.length - 1];
                    safeFocus(lastSub);
                    setFocusedSubItem(lastSub);
                    scrollElementIntoViewInstant(lastSub);
                    return;
                }
            }

            if (spatialNavigate(dir)) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
        }, true);

        // Suppress trailing native WebView keyup on DPAD arrows so Android doesn't run a second focus pass
        document.addEventListener("keyup", (e) => {
            const c = e.keyCode;
            if (c === 37 || c === 38 || c === 39 || c === 40) {
                const ae = document.activeElement;
                if (ae && ae.tagName === "TEXTAREA") return;
                if (ae && ae.tagName === "INPUT" && !isTvInputLocked(ae) && (c === 37 || c === 39)) return;
                e.preventDefault();
            }
        }, true);

        // =========================================================
        // 4. MANUAL SRT FILE MANAGER RETURN RECOVERY
        // =========================================================
        function recoverFocusAfterFilePicker() {
            if (!waitingForFilePicker) return;
            waitingForFilePicker = false;
            setTimeout(() => {
                if (currentView !== "manual") return;
                if (document.activeElement && typeof document.activeElement.blur === "function") {
                    try { document.activeElement.blur(); } catch (_) {}
                }
                if (translateBtn && !translateBtn.disabled && isVisible(translateBtn)) {
                    safeFocus(translateBtn);
                } else if (isVisible(srtFileInput)) {
                    safeFocus(srtFileInput);
                } else {
                    safeFocus(tabManual);
                }
            }, 140);
        }

        if (srtFileInput) {
            srtFileInput.addEventListener("click", () => {
                waitingForFilePicker = true;
            });
            srtFileInput.addEventListener("change", () => {
                recoverFocusAfterFilePicker();
            });
        }

        window.addEventListener("focus", () => {
            if (waitingForFilePicker) recoverFocusAfterFilePicker();
        });

        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible" && waitingForFilePicker) {
                recoverFocusAfterFilePicker();
            }
        });

        // =========================================================
        // 5. BULLETPROOF RELOAD APP FOR TV WEBVIEW
        // =========================================================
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

        // =========================================================
        // 6. CLEAN RECENT SEARCH CHIPS FOR TV REMOTE
        // =========================================================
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
            new MutationObserver(sanitizeRecentChipsForTv)
                .observe(recentChipsContainer, { childList: true, subtree: true });
        }

        // =========================================================
        // 7. SIDE MENU, DRAWERS, VIEWS, BACK BUTTON & SEARCH WATCHDOG
        // =========================================================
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
            safeFocus(pillMenu);
            return true;
        }

        function exitSelectionAreaSafely() {
            if (currentView !== "search" || !selectionArea || selectionArea.hidden) return false;
            if (changeTitleBtn && isVisible(changeTitleBtn)) {
                changeTitleBtn.click();
            } else {
                selectionArea.hidden = true;
            }
            if (tvRowItems.length > 0 && isVisible(tvRowItems[0])) {
                safeFocus(tvRowItems[0]);
            } else {
                safeFocus(searchQueryInput || tabSearch);
            }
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
            const saved = (localStorage.getItem(safePromptStorageKey()) || "").trim();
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
            const saved = (localStorage.getItem(safeApiStorageKey()) || "").trim();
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
            waitingForFilePicker = false;

            resetMovieRowScroll();

            appRoot.classList.remove(
                "tv-view-search",
                "tv-view-manual",
                "tv-view-prompt",
                "tv-view-api",
                "tv-view-history"
            );
            appRoot.classList.add("tv-view-" + view);

            if (subsourceCard) subsourceCard.hidden = view !== "search";
            if (manualUploadCard) manualUploadCard.hidden = view !== "manual";
            if (promptDrawer) promptDrawer.hidden = view !== "prompt";
            if (apiDrawer) apiDrawer.hidden = view !== "api";

            [tabSearch, tabManual, pillHistory, pillPrompt, pillApi].forEach((el) => {
                if (el) el.classList.remove("active");
            });

            if (view === "search") {
                if (typeof switchSourceMode === "function") switchSourceMode("search");
                if (tabSearch) tabSearch.classList.add("active");
            } else if (view === "manual") {
                if (typeof switchSourceMode === "function") switchSourceMode("manual");
                if (tabManual) tabManual.classList.add("active");
            } else if (view === "history") {
                if (pillHistory) pillHistory.classList.add("active");
                pushOverlayHistory();
                if (window.ShitSubHistory && ShitSubHistory.openCard) ShitSubHistory.openCard();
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
            const savedKey = (localStorage.getItem(safeApiStorageKey()) || "").trim();
            if (apiBadge) {
                apiBadge.classList.toggle("ready", Boolean(savedKey));
            }
            if (apiBadgeText) {
                apiBadgeText.textContent = savedKey ? "Connected" : "Not Connected";
            }
            if (pillApi) {
                pillApi.textContent = savedKey ? "API Key •" : "Gemini API Key";
            }

            const currentPreset = localStorage.getItem(safePresetStorageKey()) || "adult";
            styleButtons.forEach((btn) => {
                const isActive = btn.dataset.tvPreset === currentPreset;
                btn.classList.toggle("active", isActive);
                btn.setAttribute("aria-checked", isActive ? "true" : "false");
            });

            const promptVal = (localStorage.getItem(safePromptStorageKey()) || "").trim();
            if (pillPrompt) {
                pillPrompt.textContent = promptVal ? "Custom Prompt •" : "Custom Prompt";
            }
        }

        if (tabSearch) tabSearch.addEventListener("click", () => {
            setActiveView("search");
            safeFocus(tabSearch);
        });
        if (tabManual) tabManual.addEventListener("click", () => {
            setActiveView("manual");
            safeFocus(tabManual);
        });

        if (pillHistory) {
            pillHistory.addEventListener("click", () => {
                setActiveView(currentView === "history" ? "search" : "history");
                if (currentView === "history") {
                    // history is rebuilt on open; focus stays on the tab so the remote can go Down into the list
                    safeFocus(pillHistory);
                }
            });
        }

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
                const focusMenuFirst = () => {
                    const firstMenuBtn = sideMenu && sideMenu.querySelector("#reloadBtn, #menuCloseBtn, button");
                    if (isVisible(firstMenuBtn)) safeFocus(firstMenuBtn);
                };
                requestAnimationFrame(focusMenuFirst);
                setTimeout(focusMenuFirst, 70);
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

        styleButtons.forEach((btn) => {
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
                localStorage.setItem(safePromptStorageKey(), cleaned);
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
                localStorage.setItem(safeApiStorageKey(), keyVal);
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
            if (currentView === "prompt" || currentView === "api" || currentView === "history") {
                setActiveView("search");
                safeFocus(tabSearch);
                return;
            }
            exitSelectionAreaSafely();
        });

        document.addEventListener("keydown", (e) => {
            const isBack = e.key === "Escape" || e.key === "GoBack" || e.key === "BrowserBack" || e.keyCode === 4 || e.keyCode === 27 || e.keyCode === 10009;
            if (!isBack) return;

            if (document.activeElement && document.activeElement.dataset && document.activeElement.dataset.tvTyping === "1") {
                lockTvInput(document.activeElement);
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            if (closeSideMenuSafely()) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            if (currentView === "prompt" || currentView === "api" || currentView === "history") {
                setActiveView("search");
                safeFocus(tabSearch);
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            if (exitSelectionAreaSafely()) {
                e.preventDefault();
                e.stopPropagation();
            }
        });

        // Watch #subsourceStatus to drive TV loading overlay + 12s stall watchdog
        const statusEl = document.getElementById("subsourceStatus");
        let searchHangTimer = 0;
        if (statusEl) {
            const watchStatus = () => {
                const rawTxt = (statusEl.textContent || "").trim();
                const txt = rawTxt.toLowerCase();
                clearTimeout(searchHangTimer);

                const isDoneOrError =
                    statusEl.hidden ||
                    !txt ||
                    txt.includes("found") ||
                    txt.includes("ready") ||
                    txt.includes("loaded") ||
                    txt.includes("select") ||
                    txt.includes("error") ||
                    txt.includes("fail") ||
                    txt.includes("no ") ||
                    txt.includes("could not") ||
                    txt.includes("taking too long");

                const isBusy =
                    !isDoneOrError &&
                    (txt.includes("search") || txt.includes("loading") || txt.includes("fetching") || txt.includes("downloading") || txt.includes("getting") || txt.includes("verif"));

                const isErrorText =
                    txt.includes("error") ||
                    txt.includes("fail") ||
                    txt.includes("no ") ||
                    txt.includes("could not") ||
                    txt.includes("taking too long");

                if (isBusy) {
                    const nextMode = txt.includes("search")
                        ? "movies"
                        : txt.includes("download")
                            ? "download"
                            : "subtitles";
                    const label = nextMode === "movies"
                        ? "Searching Movies..."
                        : nextMode === "download"
                            ? "Downloading Subtitle..."
                            : "Loading Subtitles...";
                    showBusyOverlay(label, rawTxt, nextMode);

                    searchHangTimer = setTimeout(() => {
                        if (!statusEl.hidden && busyActive) {
                            hideBusyOverlay(0, true);
                            statusEl.textContent = "Search taking too long. Press Retry or use Manual SRT.";
                            const retryRow = document.getElementById("subsourceRetryRow");
                            if (retryRow) retryRow.hidden = false;
                        }
                    }, 15000);
                } else if (busyActive) {
                    if (isErrorText) {
                        // Errors dismiss immediately so user sees Retry without waiting 6s
                        hideBusyOverlay(0, true);
                    } else if (busyMode === "movies") {
                        hideBusyAfterImagesSettle(movieResultsContainer, 900, 4500);
                    } else if (busyMode === "subtitles") {
                        hideBusyOverlay(950, false);
                    } else {
                        hideBusyOverlay(750, false);
                    }
                }
            };
            new MutationObserver(watchStatus).observe(statusEl, { childList: true, characterData: true, subtree: true, attributes: true });
        }

        // Re-entrancy guarded focus trap: prevents focus from getting lost in hidden nodes
        document.addEventListener("focusin", (e) => {
            if (isFixingFocus) return;
            const target = e.target;
            if (!target || target === document.body || target === document.documentElement) return;
            if (target.closest("[hidden]") || target.id === "cfTurnstileBox" || target.id === "subsourceMovieResults") {
                isFixingFocus = true;
                try {
                    if (currentView === "manual") {
                        safeFocus(isVisible(srtFileInput) ? srtFileInput : tabManual);
                    } else if (currentView === "prompt") {
                        safeFocus(isVisible(editPromptBtnTv) ? editPromptBtnTv : closePromptBtn);
                    } else if (currentView === "api") {
                        safeFocus(isVisible(editApiBtnTv) ? editApiBtnTv : closeApiBtn);
                    } else {
                        safeFocus(isVisible(searchQueryInput) ? searchQueryInput : tabSearch);
                    }
                } finally {
                    isFixingFocus = false;
                }
            }
        }, true);

        setActiveView("search", true);
        refreshTvBadges();

        requestAnimationFrame(() => {
            if (!document.activeElement || document.activeElement === document.body) {
                safeFocus(tabSearch);
            }
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initTvMode);
    } else {
        initTvMode();
    }
})();
