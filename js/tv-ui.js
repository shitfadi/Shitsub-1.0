/* =========================================================
   SHITSUB - Google TV Mode Controller (v6 - Smooth Cards & Clean Recent)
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

        const closePromptBtn = document.getElementById("tvClosePromptDrawer");
        const closeApiBtn = document.getElementById("tvCloseApiDrawer");

        const promptInput = document.getElementById("tvCustomPromptInput");
        const savePromptBtnTv = document.getElementById("tvSavePromptBtn");
        const apiInputTv = document.getElementById("tvApiKeyInput");
        const saveApiBtnTv = document.getElementById("tvSaveApiKeyBtn");
        const apiMsgTv = document.getElementById("tvApiKeyMsg");
        const apiBadge = document.getElementById("tvApiBadge");
        const apiBadgeText = document.getElementById("tvApiBadgeText");

        const sideMenu = document.getElementById("sideMenu");
        const menuCloseBtn = document.getElementById("menuCloseBtn");
        const recentChipsContainer = document.getElementById("subsourceRecentChips");

        let currentView = "search";
        let overlayHistoryPushed = false;

        if (quickBar) quickBar.hidden = false;
        if (styleStrip) styleStrip.hidden = false;

        // Clean recent search chips for TV remote: remove/disable the 'x' delete buttons
        // so D-pad focus lands directly on the movie name and Select searches it immediately.
        function sanitizeRecentChipsForTv() {
            if (!recentChipsContainer) return;
            const buttons = recentChipsContainer.querySelectorAll("button, span, a");
            buttons.forEach((el) => {
                const text = (el.textContent || "").trim();
                const aria = (el.getAttribute("aria-label") || "").toLowerCase();
                const title = (el.getAttribute("title") || "").toLowerCase();
                const isDeleteBtn =
                    text === "×" ||
                    text === "x" ||
                    text === "X" ||
                    text === "✕" ||
                    text === "✖" ||
                    aria.includes("remove") ||
                    aria.includes("delete") ||
                    title.includes("remove") ||
                    title.includes("delete") ||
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
            const recentObserver = new MutationObserver(sanitizeRecentChipsForTv);
            recentObserver.observe(recentChipsContainer, { childList: true, subtree: true });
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
                if (promptInput) {
                    promptInput.value = localStorage.getItem(getCustomPromptKey()) || "";
                    promptInput.focus();
                }
            } else if (view === "api") {
                if (pillApi) pillApi.classList.add("active");
                pushOverlayHistory();
                if (apiInputTv) {
                    apiInputTv.value = localStorage.getItem(CONFIG.STORAGE_KEYS.API_KEY) || "";
                    apiInputTv.focus();
                }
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

        if (tabSearch) {
            tabSearch.addEventListener("click", () => setActiveView("search"));
        }

        if (tabManual) {
            tabManual.addEventListener("click", () => setActiveView("manual"));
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
                setTimeout(() => {
                    const firstMenuBtn = sideMenu && sideMenu.querySelector("#reloadBtn, #menuCloseBtn, button");
                    if (firstMenuBtn) firstMenuBtn.focus();
                }, 40);
            });
        }

        if (closePromptBtn) closePromptBtn.addEventListener("click", () => setActiveView("search"));
        if (closeApiBtn) closeApiBtn.addEventListener("click", () => setActiveView("search"));

        // Always-visible Style chips (hidden only in API Key view via CSS)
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
                setActiveView("search");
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
                setActiveView("search");
            });
        }

        // Intercept Android TV Back via popstate (closes Menu or returns from API/Prompt to Search)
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
