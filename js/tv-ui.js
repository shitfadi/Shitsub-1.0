/* =========================================================
   SHITSUB - Google TV Mode Controller (v3 - Fast & Clean)
   ========================================================= */

(function () {
    function isGoogleTvEnvironment() {
        const ua = String(navigator.userAgent || "");
        const params = new URLSearchParams(window.location.search);
        if (params.get("tv") === "1") return true;
        if (typeof window.AndroidTV !== "undefined") return true;
        if (/Android TV|GoogleTV|BRAVIA|AFT|MiTV|Shield|Leanback|SmartTV|TV/i.test(ua)) return true;

        const isAndroid = /Android/i.test(ua);
        const noTouch = !navigator.maxTouchPoints || navigator.maxTouchPoints === 0;
        const coarsePointer = window.matchMedia ? window.matchMedia("(pointer: coarse)").matches : false;
        const wideLandscape = window.innerWidth >= 900 && window.innerWidth > window.innerHeight;
        return isAndroid && wideLandscape && (noTouch || !coarsePointer);
    }

    if (!isGoogleTvEnvironment()) {
        return;
    }

    function initTvMode() {
        document.body.classList.add("tv-mode");

        // Stop & unload background video completely so TV GPU/RAM stays free
        const bgVideo = document.getElementById("backgroundVideo");
        if (bgVideo) {
            try {
                bgVideo.pause();
                bgVideo.removeAttribute("src");
                bgVideo.innerHTML = "";
                bgVideo.load();
                bgVideo.remove();
            } catch (_) {}
        }

        const quickBar = document.getElementById("tvQuickBar");
        const footerHints = document.getElementById("tvFooterHints");
        const tabSearch = document.getElementById("tvTabSearch");
        const tabManual = document.getElementById("tvTabManual");
        const pillStyle = document.getElementById("tvPillStyle");
        const pillPrompt = document.getElementById("tvPillPrompt");
        const pillApi = document.getElementById("tvPillApi");
        const pillMenu = document.getElementById("tvPillMenu");

        const styleDrawer = document.getElementById("tvStyleDrawer");
        const promptDrawer = document.getElementById("tvPromptDrawer");
        const apiDrawer = document.getElementById("tvApiDrawer");

        const closeStyleBtn = document.getElementById("tvCloseStyleDrawer");
        const closePromptBtn = document.getElementById("tvClosePromptDrawer");
        const closeApiBtn = document.getElementById("tvCloseApiDrawer");

        const promptInput = document.getElementById("tvCustomPromptInput");
        const savePromptBtnTv = document.getElementById("tvSavePromptBtn");
        const apiInputTv = document.getElementById("tvApiKeyInput");
        const saveApiBtnTv = document.getElementById("tvSaveApiKeyBtn");
        const apiMsgTv = document.getElementById("tvApiKeyMsg");
        const apiBadge = document.getElementById("tvApiBadge");

        if (quickBar) quickBar.hidden = false;
        if (footerHints) footerHints.hidden = false;

        function hideAllDrawers() {
            if (styleDrawer) styleDrawer.hidden = true;
            if (promptDrawer) promptDrawer.hidden = true;
            if (apiDrawer) apiDrawer.hidden = true;
        }

        function toggleDrawer(targetDrawer) {
            if (!targetDrawer) return;
            const willOpen = targetDrawer.hidden;
            hideAllDrawers();
            targetDrawer.hidden = !willOpen;
            if (!targetDrawer.hidden) {
                const focusable = targetDrawer.querySelector("button, input, textarea");
                if (focusable) focusable.focus();
            }
        }

        function refreshTvBadges() {
            const savedKey = (localStorage.getItem(CONFIG.STORAGE_KEYS.API_KEY) || "").trim();
            if (apiBadge) {
                apiBadge.textContent = savedKey ? "API Ready" : "API Key Needed";
                apiBadge.classList.toggle("ready", Boolean(savedKey));
            }
            if (pillApi) {
                pillApi.textContent = savedKey ? "API Key •" : "Gemini API Key";
            }

            const presetKey = typeof getPresetStorageKey === "function"
                ? getPresetStorageKey()
                : "shitsub_style_preset_malayalam";
            const currentPreset = localStorage.getItem(presetKey) || "adult";
            const labelMap = {
                adult: "18+",
                family: "Family",
                none: "None"
            };
            if (pillStyle) {
                pillStyle.textContent = `Style: ${labelMap[currentPreset] || "18+"}`;
            }
            document.querySelectorAll(".tv-drawer-preset").forEach((btn) => {
                btn.classList.toggle("active", btn.dataset.tvPreset === currentPreset);
            });

            const promptVal = (localStorage.getItem(getCustomPromptKey()) || "").trim();
            if (pillPrompt) {
                pillPrompt.textContent = promptVal ? "Custom Prompt •" : "Custom Prompt";
            }
        }

        if (tabSearch) {
            tabSearch.addEventListener("click", () => {
                hideAllDrawers();
                if (typeof switchSourceMode === "function") switchSourceMode("search");
                tabSearch.classList.add("active");
                if (tabManual) tabManual.classList.remove("active");
            });
        }

        if (tabManual) {
            tabManual.addEventListener("click", () => {
                hideAllDrawers();
                if (typeof switchSourceMode === "function") switchSourceMode("manual");
                tabManual.classList.add("active");
                if (tabSearch) tabSearch.classList.remove("active");
            });
        }

        if (pillStyle) {
            pillStyle.addEventListener("click", () => {
                refreshTvBadges();
                toggleDrawer(styleDrawer);
            });
        }

        if (pillPrompt) {
            pillPrompt.addEventListener("click", () => {
                if (promptInput) {
                    promptInput.value = localStorage.getItem(getCustomPromptKey()) || "";
                }
                toggleDrawer(promptDrawer);
            });
        }

        if (pillApi) {
            pillApi.addEventListener("click", () => {
                if (apiInputTv) {
                    apiInputTv.value = localStorage.getItem(CONFIG.STORAGE_KEYS.API_KEY) || "";
                }
                toggleDrawer(apiDrawer);
            });
        }

        if (pillMenu) {
            pillMenu.addEventListener("click", () => {
                hideAllDrawers();
                if (typeof openMenu === "function") openMenu();
            });
        }

        if (closeStyleBtn) closeStyleBtn.addEventListener("click", () => { styleDrawer.hidden = true; });
        if (closePromptBtn) closePromptBtn.addEventListener("click", () => { promptDrawer.hidden = true; });
        if (closeApiBtn) closeApiBtn.addEventListener("click", () => { apiDrawer.hidden = true; });

        document.querySelectorAll(".tv-drawer-preset").forEach((btn) => {
            btn.addEventListener("click", () => {
                const chosen = btn.dataset.tvPreset;
                if (typeof selectPreset === "function") {
                    selectPreset(chosen, true);
                }
                refreshTvBadges();
                if (styleDrawer) styleDrawer.hidden = true;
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
                if (promptDrawer) promptDrawer.hidden = true;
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
                if (apiDrawer) apiDrawer.hidden = true;
            });
        }

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" || e.keyCode === 4) {
                const openDrawer = [styleDrawer, promptDrawer, apiDrawer].find((d) => d && !d.hidden);
                if (openDrawer) {
                    openDrawer.hidden = true;
                    e.preventDefault();
                }
            }
        });

        refreshTvBadges();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initTvMode);
    } else {
        initTvMode();
    }
})();
