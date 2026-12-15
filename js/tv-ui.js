/* =========================================================
   SHITSUB - Google TV Mode Controller (v15 - Zero Freeze / Pro Optimized)
   ---------------------------------------------------------
   Fixes:
   1. Synchronous 5-card poster cap (stops 25+ off-screen images from
      decoding right after search, cutting the 5-10s post-search lag).
   2. O(1) Up/Down fast path inside #subsourceSubList + inner buttons
      set to tabindex="-1" (eliminates the complete freeze when pressing
      Up/Down continuously through subtitle releases).
   3. Manual SRT File Manager return recovery: restores WebView D-pad
      focus cleanly on change, window focus, and visibilitychange, and
      never blocks Left/Right on input[type="file"].
   4. Filtered spatial navigator skips hidden mobile sections and uses
      strict repeat throttling so slow TV CPUs never queue key floods.
   5. Safe fallbacks for getCustomPromptKey / getPresetStorageKey and
      removal of all redundant legacy arrow-key listeners.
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
        const subListContainer = document.getElementById("subsourceSubList");
        const searchQueryInput = document.getElementById("subsourceQuery");
        const srtFileInput = document.getElementById("srtFile");
        const translateBtn = document.getElementById("translateBtn");

        const styleButtons = Array.from(document.querySelectorAll(".tv-style-chip"));

        let currentView = "";
        let overlayHistoryPushed = false;
        let waitingForFilePicker = false;

        if (quickBar) quickBar.hidden = false;
        if (styleStrip) styleStrip.hidden = false;

        // Prevent WebView from EVER focusing non-interactive scrollable containers
        [
            movieResultsContainer,
            subListContainer,
            document.getElementById("subsourceCard"),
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

        // =========================================================
        // 1. HORIZONTAL MOVIE ROW (5-CARD SYNC CAP + SMOOTH SWIPE)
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

        function discardOwnMutations() {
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
            }, 350);
        }

        function scrollIndexIntoViewNoReflow(index) {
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
                    scrollIndexIntoViewNoReflow(newIdx);
                }
            } finally {
                tvIsMutatingCards = false;
                discardOwnMutations();
            }
        }

        // Runs SYNCHRONOUSLY in the MutationObserver microtask so cards 6+ never start decoding images!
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
            } finally {
                tvIsMutatingCards = false;
                discardOwnMutations();
            }
        }

        if (movieResultsContainer) {
            applyTvHorizontalCardCap();
            capObserver = new MutationObserver(() => {
                if (!tvIsMutatingCards) applyTvHorizontalCardCap();
            });
            capObserver.observe(movieResultsContainer, { childList: true, subtree: false });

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
        }

        // =========================================================
        // 2. SUBTITLE RELEASE LIST: CACHED O(1) VERTICAL FAST PATH
        // Eliminates the complete freeze on rapid Up/Down presses!
        // =========================================================
        let tvSubCards = [];
        let tvActiveSubCard = null;
        let tvSubObserver = null;

        function setFocusedSubCard(card) {
            if (tvActiveSubCard && tvActiveSubCard !== card) {
                tvActiveSubCard.classList.remove("tv-sub-focused");
            }
            tvActiveSubCard = card || null;
            if (tvActiveSubCard) {
                tvActiveSubCard.classList.add("tv-sub-focused");
            }
        }

        function refreshSubCardsCache() {
            if (!subListContainer) {
                tvSubCards = [];
                return;
            }
            const cards = Array.from(subListContainer.querySelectorAll(".subsource-sub-card"));
            for (let i = 0; i < cards.length; i++) {
                const card = cards[i];
                if (card.getAttribute("tabindex") !== "0") {
                    card.setAttribute("tabindex", "0");
                }
                // Make child buttons non-focusable so Up/Down never traps between card and inner button
                const innerBtns = card.querySelectorAll("button, a");
                for (let j = 0; j < innerBtns.length; j++) {
                    if (innerBtns[j].getAttribute("tabindex") !== "-1") {
                        innerBtns[j].setAttribute("tabindex", "-1");
                    }
                }
            }
            tvSubCards = cards;
            if (tvSubObserver) {
                try { tvSubObserver.takeRecords(); } catch (_) {}
            }
        }

        function scrollElementIntoViewFast(el) {
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const margin = 48;
            if (rect.bottom > window.innerHeight - margin) {
                window.scrollBy(0, rect.bottom - window.innerHeight + margin + 24);
            } else if (rect.top < margin) {
                window.scrollBy(0, rect.top - margin - 24);
            }
        }

        if (subListContainer) {
            refreshSubCardsCache();
            tvSubObserver = new MutationObserver(refreshSubCardsCache);
            tvSubObserver.observe(subListContainer, { childList: true, subtree: false });

            subListContainer.addEventListener("focusin", (e) => {
                const card = e.target.closest(".subsource-sub-card");
                if (card) setFocusedSubCard(card);
            });

            subListContainer.addEventListener("focusout", (e) => {
                if (!subListContainer.contains(e.relatedTarget)) {
                    setFocusedSubCard(null);
                }
            });
        }

        // =========================================================
        // 3. SINGLE UNIFIED CAPTURE-PHASE D-PAD NAVIGATOR
        // Fast paths for Movie Row (L/R) & Subtitle List (U/D),
        // filtered spatial nav for everything else.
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
                if (!menuOpen && el.closest(HIDDEN_MOBILE_ANCESTORS)) continue;
                // Skip child elements inside subtitle cards (the card itself is the target)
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
                        scrollElementIntoViewFast(best);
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
            if (!el || tvSubCards.length === 0) return -1;
            let idx = tvSubCards.indexOf(el);
            if (idx !== -1) return idx;
            const card = el.closest && el.closest(".subsource-sub-card");
            return card ? tvSubCards.indexOf(card) : -1;
        }

        function triggerCardAction(card) {
            if (!card) return;
            // If a subtitle card contains an explicit action button, click it; otherwise click the card
            const btn = card.querySelector("button");
            if (btn && card.classList.contains("subsource-sub-card")) {
                btn.click();
            } else {
                card.click();
            }
        }

        document.addEventListener("keydown", (e) => {
            const code = e.keyCode;
            const key = e.key;

            // Handle Enter / TV Select cleanly on custom focusable cards
            if (key === "Enter" || code === 13 || code === 23) {
                const ae = document.activeElement;
                if (ae) {
                    const movieCard = ae.closest && ae.closest(".subsource-movie-card, .tv-load-more-btn");
                    if (movieCard) {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        movieCard.click();
                        return;
                    }
                    const subCard = ae.closest && ae.closest(".subsource-sub-card");
                    if (subCard) {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        triggerCardAction(subCard);
                        return;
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

            const ae = document.activeElement;
            if (ae && ae.tagName === "TEXTAREA") return;
            if (ae && ae.tagName === "INPUT") {
                const t = (ae.getAttribute("type") || "text").toLowerCase();
                // Allow full D-pad navigation off file/button/checkbox inputs!
                const isTextEntry = t === "text" || t === "search" || t === "password" || t === "email" || t === "url" || t === "tel";
                if (isTextEntry && (dir === "left" || dir === "right")) return;
                if (t === "number" || t === "range") return;
            }

            // Throttle held D-pad repeats so weak TV CPUs never back up the event queue
            const now = performance.now();
            const minGap = (dir === "up" || dir === "down") ? 80 : 65;
            if (e.repeat && now - navLastKeyTime < minGap) {
                e.preventDefault();
                e.stopImmediatePropagation();
                return;
            }
            navLastKeyTime = now;

            // FAST PATH 1: Left/Right inside Movie Row (O(1), zero layout reads)
            if (dir === "left" || dir === "right") {
                const rowIdx = indexInMovieRow(ae);
                if (rowIdx !== -1) {
                    const nextIdx = dir === "right" ? rowIdx + 1 : rowIdx - 1;
                    const next = tvRowItems[nextIdx];
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    if (next) {
                        safeFocus(next);
                        setFocusedCard(next);
                        scrollIndexIntoViewNoReflow(nextIdx);
                    }
                    return;
                }
            }

            // FAST PATH 2: Up/Down inside Subtitle Release List (O(1), zero querySelectorAll!)
            if (dir === "up" || dir === "down") {
                const subIdx = indexInSubList(ae);
                if (subIdx !== -1) {
                    const nextSubIdx = dir === "down" ? subIdx + 1 : subIdx - 1;
                    if (nextSubIdx >= 0 && nextSubIdx < tvSubCards.length) {
                        const targetCard = tvSubCards[nextSubIdx];
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        safeFocus(targetCard);
                        setFocusedSubCard(targetCard);
                        scrollElementIntoViewFast(targetCard);
                        return;
                    }
                    // At top or bottom edge of subtitle list: fall through to spatialNavigate once
                }
            }

            if (spatialNavigate(dir)) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
        }, true);

        // =========================================================
        // 4. MANUAL SRT FILE MANAGER RETURN RECOVERY
        // Fixes WebView getting stuck after returning from Android File Manager
        // =========================================================
        function recoverFocusAfterFilePicker() {
            if (!waitingForFilePicker && currentView !== "manual") return;
            waitingForFilePicker = false;
            setTimeout(() => {
                if (currentView !== "manual") return;
                // Force blur first to reset Android WebView's native input focus lock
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
            }, 120);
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
            if (waitingForFilePicker || currentView === "manual") {
                recoverFocusAfterFilePicker();
            }
        });

        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible" && (waitingForFilePicker || currentView === "manual")) {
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
        // 7. SIDE MENU, DRAWERS, VIEWS & BACK BUTTON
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

            resetMovieRowScroll();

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

        // Guard against focus ever slipping into hidden containers
        document.addEventListener("focusin", (e) => {
            const target = e.target;
            if (!target || target === document.body || target === document.documentElement) return;
            if (target.closest("[hidden]") || target.id === "cfTurnstileBox" || target.id === "subsourceMovieResults") {
                if (currentView === "manual") {
                    safeFocus(srtFileInput || tabManual);
                } else if (currentView === "prompt") {
                    safeFocus(isVisible(editPromptBtnTv) ? editPromptBtnTv : closePromptBtn);
                } else if (currentView === "api") {
                    safeFocus(isVisible(editApiBtnTv) ? editApiBtnTv : closeApiBtn);
                } else {
                    safeFocus(searchQueryInput || tabSearch);
                }
            }
        }, true);

        setActiveView("search", true);
        refreshTvBadges();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initTvMode);
    } else {
        initTvMode();
    }
})();
