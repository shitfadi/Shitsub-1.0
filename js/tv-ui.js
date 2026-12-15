/* =========================================================
   SHITSUB - Google TV Mode Controller (v13 - Spatial D-Pad Navigator)
   ---------------------------------------------------------
   Changes vs v12:
   - Added document-level spatial D-pad navigator (capture phase)
     replacing the per-element arrow handlers that got stuck.
   - Subtitle release cards (#subsourceSubList .subsource-sub-card)
     are now focusable so Down from a poster reaches the list
     and the Translate SRT button.
   - Initial poster batch raised from 5 -> 8.
   - Card cap / mutation observer debounced to a single rAF.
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
        const searchSubmitBtn = document.getElementById("subsourceSearchBtn");
        const srtFileInput = document.getElementById("srtFile");
        const translateBtn = document.getElementById("translateBtn");

        let currentView = "";
        let overlayHistoryPushed = false;

        if (quickBar) quickBar.hidden = false;
        if (styleStrip) styleStrip.hidden = false;

        // Prevent WebView from EVER focusing non-interactive scrollable containers
        [movieResultsContainer, document.getElementById("subsourceCard"), document.getElementById("cfTurnstileBox")].forEach((el) => {
            if (el) el.setAttribute("tabindex", "-1");
        });

        function safeFocus(el) {
            if (!el || typeof el.focus !== "function") return;
            try {
                el.focus({ preventScroll: true });
            } catch (_) {
                el.focus();
            }
        }

        function isVisible(el) {
            return Boolean(el && !el.hidden && el.offsetParent !== null);
        }

        // =========================================================
        // SPATIAL D-PAD NAVIGATOR (Patch 1)
        // Runs in capture phase so it wins over every old handler.
        // =========================================================

        let navLastKeyTime = 0;

        function getFocusables() {
            const root = (sideMenu && sideMenu.classList.contains("open")) ? sideMenu : document;
            const sel = "button, a[href], input, select, textarea, [tabindex]";
            const nodes = root.querySelectorAll(sel);
            const out = [];
            for (let i = 0; i < nodes.length; i++) {
                const el = nodes[i];
                if (el.disabled) continue;
                if (el.getAttribute("tabindex") === "-1") continue;
                if (el.closest("[hidden]")) continue;
                if (el.getAttribute("aria-hidden") === "true") continue;
                if (el.getClientRects().length === 0) continue;
                out.push(el);
            }
            return out;
        }

        function spatialNavigate(dir) {
            const current = document.activeElement;

            if (!current || current === document.body) {
                const all = getFocusables();
                if (all.length) { safeFocus(all[0]); return true; }
                return false;
            }

            const c = current.getBoundingClientRect();
            const cx = c.left + c.width / 2;
            const cy = c.top + c.height / 2;

            const all = getFocusables();
            let best = null;
            let bestScore = Infinity;

            for (let i = 0; i < all.length; i++) {
                const el = all[i];
                if (el === current) continue;
                if (el.contains(current) || current.contains(el)) continue;

                const r = el.getBoundingClientRect();
                const ex = r.left + r.width / 2;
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
                }
            }

            if (best) {
                try { best.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (_) {}
                safeFocus(best);
                return true;
            }
            return false;
        }

        document.addEventListener("keydown", (e) => {
            let dir = null;
            if (e.key === "ArrowRight" || e.keyCode === 39) dir = "right";
            else if (e.key === "ArrowLeft" || e.keyCode === 37) dir = "left";
            else if (e.key === "ArrowDown" || e.keyCode === 40) dir = "down";
            else if (e.key === "ArrowUp" || e.keyCode === 38) dir = "up";
            if (!dir) return;

            const ae = document.activeElement;
            if (ae && ae.tagName === "TEXTAREA") return;
            if (ae && ae.tagName === "INPUT") {
                const t = (ae.getAttribute("type") || "text").toLowerCase();
                if (dir === "left" || dir === "right") return;
                if (t === "number" || t === "range") return;
            }

            const now = performance.now();
            if (e.repeat && now - navLastKeyTime < 60) {
                e.preventDefault();
                return;
            }
            navLastKeyTime = now;

            if (spatialNavigate(dir)) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
        }, true);

        // =========================================================
        // SUBTITLE RELEASE CARDS FOCUSABLE (Patch 2)
        // =========================================================

        function makeSubCardsFocusable() {
            if (!subListContainer) return;
            const cards = subListContainer.querySelectorAll(".subsource-sub-card");
            for (let i = 0; i < cards.length; i++) {
                const card = cards[i];
                if (!card.hasAttribute("tabindex")) {
                    card.setAttribute("tabindex", "0");
                }
            }
        }

        if (subListContainer) {
            makeSubCardsFocusable();
            new MutationObserver(makeSubCardsFocusable)
                .observe(subListContainer, { childList: true, subtree: true });

            subListContainer.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.keyCode === 13 || e.keyCode === 23) {
                    const card = e.target.closest(".subsource-sub-card");
                    if (card) {
                        e.preventDefault();
                        card.click();
                    }
                }
            });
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
            new MutationObserver(sanitizeRecentChipsForTv)
                .observe(recentChipsContainer, { childList: true, subtree: true });
        }

        // 3. HORIZONTAL SWIPING MOVIE CARDS (8 AT A TIME + LOAD MORE + ZERO-REFLOW MATH)
        const TV_CARD_BATCH_SIZE = 8;   // was 5
        const CARD_STRIDE_PX = 226;
        let tvExtraCardQueue = [];
        let tvRowItems = [];
        let tvActiveCard = null;
        let tvIsMutatingCards = false;
        let tvLastKeyTime = 0;
        let cachedRowWidth = 1192;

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
                    restoreCardImage(card);
                });

                renderLoadMoreCardIfNeeded();
            } finally {
                tvIsMutatingCards = false;
            }
        }

        // Patch 3: debounce card cap so rapid DOM mutations don't stall the UI
        let capScheduled = false;
        function scheduleCardCap() {
            if (capScheduled) return;
            capScheduled = true;
            requestAnimationFrame(() => {
                capScheduled = false;
                if (!tvIsMutatingCards) applyTvHorizontalCardCap();
            });
        }

        if (movieResultsContainer) {
            applyTvHorizontalCardCap();
            new MutationObserver(scheduleCardCap)
                .observe(movieResultsContainer, { childList: true, subtree: false });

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

        // 4. LEGACY D-PAD HANDLERS
        // Kept for Enter/Space/repeat sanity, but arrows are neutralized by
        // the capture-phase spatial navigator above.
        const navButtons = [tabSearch, tabManual, pillPrompt, pillApi, pillMenu].filter(Boolean);
        const styleButtons = Array.from(document.querySelectorAll(".tv-style-chip"));

        function focusRowBelowStyle() {
            if (currentView === "search") {
                safeFocus(searchQueryInput);
            } else if (currentView === "manual") {
                safeFocus(srtFileInput || translateBtn);
            } else if (currentView === "prompt") {
                const target = isVisible(editPromptBtnTv) ? editPromptBtnTv : (isVisible(promptInput) ? promptInput : closePromptBtn);
                safeFocus(target);
            } else if (currentView === "api") {
                const target = isVisible(editApiBtnTv) ? editApiBtnTv : (isVisible(apiInputTv) ? apiInputTv : closeApiBtn);
                safeFocus(target);
            }
        }

        function focusActiveNav() {
            const active = navButtons.find((b) => b.classList.contains("active")) || tabSearch;
            safeFocus(active);
        }

        function focusActiveStyleOrNav() {
            if (currentView !== "api" && isVisible(styleStrip)) {
                const activeStyle = styleButtons.find((b) => b.classList.contains("active")) || styleButtons[0];
                safeFocus(activeStyle);
            } else {
                focusActiveNav();
            }
        }

        if (quickBar) {
            quickBar.addEventListener("keydown", (e) => {
                const idx = navButtons.indexOf(document.activeElement);
                if (idx === -1) return;

                if (e.key === "ArrowRight" || e.keyCode === 39) {
                    if (idx < navButtons.length - 1) {
                        e.preventDefault();
                        e.stopPropagation();
                        safeFocus(navButtons[idx + 1]);
                    }
                } else if (e.key === "ArrowLeft" || e.keyCode === 37) {
                    if (idx > 0) {
                        e.preventDefault();
                        e.stopPropagation();
                        safeFocus(navButtons[idx - 1]);
                    }
                } else if (e.key === "ArrowDown" || e.keyCode === 40) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (currentView === "api") {
                        focusRowBelowStyle();
                    } else {
                        focusActiveStyleOrNav();
                    }
                }
            });
        }

        if (styleStrip) {
            styleStrip.addEventListener("keydown", (e) => {
                const idx = styleButtons.indexOf(document.activeElement);
                if (idx === -1) return;

                if (e.key === "ArrowRight" || e.keyCode === 39) {
                    if (idx < styleButtons.length - 1) {
                        e.preventDefault();
                        e.stopPropagation();
                        safeFocus(styleButtons[idx + 1]);
                    }
                } else if (e.key === "ArrowLeft" || e.keyCode === 37) {
                    if (idx > 0) {
                        e.preventDefault();
                        e.stopPropagation();
                        safeFocus(styleButtons[idx - 1]);
                    }
                } else if (e.key === "ArrowUp" || e.keyCode === 38) {
                    e.preventDefault();
                    e.stopPropagation();
                    focusActiveNav();
                } else if (e.key === "ArrowDown" || e.keyCode === 40) {
                    e.preventDefault();
                    e.stopPropagation();
                    focusRowBelowStyle();
                }
            });
        }

        if (searchQueryInput) {
            searchQueryInput.addEventListener("keydown", (e) => {
                if (e.key === "ArrowUp" || e.keyCode === 38) {
                    e.preventDefault();
                    e.stopPropagation();
                    focusActiveStyleOrNav();
                } else if (e.key === "ArrowDown" || e.keyCode === 40) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (tvRowItems.length > 0 && isVisible(movieResultsContainer)) {
                        safeFocus(tvRowItems[0]);
                        setFocusedCard(tvRowItems[0]);
                        scrollIndexIntoViewNoReflow(0);
                    } else if (translateBtn && !translateBtn.disabled) {
                        safeFocus(translateBtn);
                    }
                }
            });
        }

        if (searchSubmitBtn) {
            searchSubmitBtn.addEventListener("keydown", (e) => {
                if (e.key === "ArrowUp" || e.keyCode === 38) {
                    e.preventDefault();
                    e.stopPropagation();
                    focusActiveStyleOrNav();
                } else if (e.key === "ArrowDown" || e.keyCode === 40) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (tvRowItems.length > 0 && isVisible(movieResultsContainer)) {
                        safeFocus(tvRowItems[0]);
                        setFocusedCard(tvRowItems[0]);
                        scrollIndexIntoViewNoReflow(0);
                    } else if (translateBtn && !translateBtn.disabled) {
                        safeFocus(translateBtn);
                    }
                }
            });
        }

        if (srtFileInput) {
            srtFileInput.addEventListener("keydown", (e) => {
                if (e.key === "ArrowUp" || e.keyCode === 38) {
                    e.preventDefault();
                    e.stopPropagation();
                    focusActiveStyleOrNav();
                } else if (e.key === "ArrowDown" || e.keyCode === 40) {
                    if (translateBtn && !translateBtn.disabled) {
                        e.preventDefault();
                        e.stopPropagation();
                        safeFocus(translateBtn);
                    }
                }
            });
        }

        if (translateBtn) {
            translateBtn.addEventListener("keydown", (e) => {
                if (e.key === "ArrowUp" || e.keyCode === 38) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (currentView === "search") {
                        if (tvRowItems.length > 0 && isVisible(movieResultsContainer)) {
                            safeFocus(tvRowItems[0]);
                            setFocusedCard(tvRowItems[0]);
                        } else {
                            safeFocus(searchQueryInput);
                        }
                    } else if (currentView === "manual") {
                        safeFocus(srtFileInput || styleButtons[0]);
                    }
                }
            });
        }

        if (movieResultsContainer) {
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
                    safeFocus(searchQueryInput || tabSearch);
                } else if (e.key === "ArrowDown" || e.keyCode === 40) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (translateBtn && !translateBtn.disabled) {
                        safeFocus(translateBtn);
                    }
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

            styleButtons.forEach((btn) => {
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
