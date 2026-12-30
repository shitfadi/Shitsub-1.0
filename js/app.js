/* =========================================================
   SHITSUB - Main Application
========================================================= */

// =========================================================
// STALE PAGE GUARD
// If an old cached index.html is paired with these newer scripts, the page
// would be dead (no button works). Reload once with a fresh address so the
// browser fetches the current page. Never loops.
// =========================================================

(function () {
    const outOfDate =
        typeof DEFAULT_PRESET === "undefined" ||
        !document.getElementById("styleCard");

    if (!outOfDate) {
        return;
    }

    try {
        if (sessionStorage.getItem("shitsubStaleReload")) {
            return;
        }

        sessionStorage.setItem("shitsubStaleReload", "1");
    }
    catch (e) {
        return;
    }

    const url = new URL(window.location.href);
    url.searchParams.set("r", String(Date.now()));
    window.location.replace(url.toString());
})();

// =========================================================
// DOM ELEMENTS
// =========================================================

const geminiApiCard = document.getElementById("geminiApiCard");
const geminiKeyDot = document.getElementById("geminiKeyDot");
const apiKeyInput = document.getElementById("apiKey");
const saveApiKeyBtn = document.getElementById("saveApiKeyBtn");
const editApiKeyBtn = document.getElementById("editApiKeyBtn");
const apiKeyStatus = document.getElementById("apiKeyStatus");

const srtFile = document.getElementById("srtFile");
const fileName = document.getElementById("fileName");

// Source mode & SubSource elements
const modeManualBtn = document.getElementById("modeManualBtn");
const modeSearchBtn = document.getElementById("modeSearchBtn");
const manualUploadCard = document.getElementById("manualUploadCard");
const subsourceCard = document.getElementById("subsourceCard");

const subsourceQueryInput = document.getElementById("subsourceQuery");
const subsourceClearQueryBtn = document.getElementById("subsourceClearQueryBtn");
const subsourceClearResultsBtn = document.getElementById("subsourceClearResultsBtn");
const subsourceRecentRow = document.getElementById("subsourceRecentRow");
const subsourceRecentChips = document.getElementById("subsourceRecentChips");
const subsourceSearchBtn = document.getElementById("subsourceSearchBtn");
const subsourceStatus = document.getElementById("subsourceStatus");
const subsourceRetryRow = document.getElementById("subsourceRetryRow");
const subsourceRetryBtn = document.getElementById("subsourceRetryBtn");
const subsourceSwitchManualBtn = document.getElementById("subsourceSwitchManualBtn");

const subsourceMovieResults = document.getElementById("subsourceMovieResults");
const subsourceSelectionArea = document.getElementById("subsourceSelectionArea");
const subsourceSelectedTitle = document.getElementById("subsourceSelectedTitle");
const subsourceSelectedMeta = document.getElementById("subsourceSelectedMeta");
const subsourceJumpTranslateBtn = document.getElementById("subsourceJumpTranslateBtn");
const subsourceChangeTitleBtn = document.getElementById("subsourceChangeTitleBtn");
const customPromptCard = document.getElementById("customPromptCard");
const customPromptDot = document.getElementById("customPromptDot");
const customPromptStatus = document.getElementById("customPromptStatus");
const srtLineBadge = document.getElementById("srtLineBadge");

const subsourceEpisodeArea = document.getElementById("subsourceEpisodeArea");
const subsourceSeasonInput = document.getElementById("subsourceSeason");
const subsourceEpisodeInput = document.getElementById("subsourceEpisode");
const subsourceFindSubtitlesBtn = document.getElementById("subsourceFindSubtitlesBtn");

const subsourceSrtPicker = document.getElementById("subsourceSrtPicker");
const subsourceSrtChoiceList = document.getElementById("subsourceSrtChoiceList");
const subsourceSubList = document.getElementById("subsourceSubList");
const subsourcePagination = document.getElementById("subsourcePagination");
const subsourcePrevPageBtn = document.getElementById("subsourcePrevPageBtn");
const subsourceNextPageBtn = document.getElementById("subsourceNextPageBtn");
const subsourcePageInfo = document.getElementById("subsourcePageInfo");

const editPromptBtn = document.getElementById("editPromptBtn");
const savePromptBtn = document.getElementById("savePromptBtn");
const promptEditor = document.getElementById("promptEditor");
const customPrompt = document.getElementById("customPrompt");

const styleCard = document.getElementById("styleCard");
const presetButtons = document.querySelectorAll(".preset-btn");
const presetHint = document.getElementById("presetHint");

const translateBtn = document.getElementById("translateBtn");
const mainError = document.getElementById("mainError");

const statusCard = document.getElementById("statusCard");
const statusText = document.getElementById("statusText");
const progressBar = document.getElementById("progressBar");
const progressPercent = document.getElementById("progressPercent");
const activityText = document.getElementById("activityText");

const resultCard = document.getElementById("resultCard");
const resultInfo = document.getElementById("resultInfo");
const downloadBtn = document.getElementById("downloadBtn");
const newFileBtn = document.getElementById("newFileBtn");

const menuBtn = document.getElementById("menuBtn");
const menuBackdrop = document.getElementById("menuBackdrop");
const sideMenu = document.getElementById("sideMenu");
const menuCloseBtn = document.getElementById("menuCloseBtn");
const reloadBtn = document.getElementById("reloadBtn");

// =========================================================
// STATE
// =========================================================

let outputText = "";
let outputName = "";

// Holds the active SRT File object (from manual file input OR SubSource ZIP extraction)
let activeSrtFile = null;

// Selected translation style (for example 18+ or Family Friendly)
let selectedPreset = DEFAULT_PRESET;

// SubSource UI state
const subsourceState = {
    mode: "search",
    movies: [],
    selectedMovie: null,
    subtitles: [],
    currentPage: 1,
    lastRetryAction: null,
    extractedEntries: [],
    busy: false
};

// =========================================================
// INITIALIZATION
// =========================================================

function init() {
    loadSavedSettings();
    setupEventListeners();
    initSubSourceUI();
    switchSourceMode("search");

    if (apiKeyInput && !apiKeyInput.disabled) {
        apiKeyInput.focus();
    }

    if (promptEditor) {
        promptEditor.style.display = "none";
    }

    if (statusCard) {
        statusCard.style.display = "none";
    }

    if (resultCard) {
        resultCard.style.display = "none";
    }

    if (progressBar) {
        progressBar.style.width = "0%";
    }

    if (progressPercent) {
        progressPercent.textContent = "0%";
    }

    // The Android phone APK and its note are useless on iPhone / iPad.
    // The Android TV app stays, so it can be downloaded or shared from here.
    if (isIOS()) {
        document
            .querySelectorAll('.menu-item[href$="/ShitSub.apk"], .menu-note[data-for="phone"]')
            .forEach((el) => {
                el.style.display = "none";
            });
    }

    // Inside the ShitSub Android app itself: the app is already installed, so the
    // "Download ShitSub App" item and its "Install unknown apps" note are hidden.
    // They stay on the website in a normal browser.
    const inAndroidApp =
        typeof AndroidDownload !== "undefined" ||
        /\bShitSubApp\b|;\s*wv\)/i.test(navigator.userAgent || "");

    if (inAndroidApp) {
        document
            .querySelectorAll('.menu-item[href$="/ShitSub.apk"], .menu-note[data-for="phone"]')
            .forEach((el) => {
                el.style.display = "none";
            });
    }

    // In a normal browser: once the APK has been downloaded, the "Install unknown apps"
    // note is not needed any more, so it is removed and stays gone.
    try {
        const apkLink = document.querySelector('.menu-item[href$="/ShitSub.apk"]');
        const apkNote = document.querySelector('.menu-note[data-for="phone"]');

        if (apkNote && localStorage.getItem("shitsub.apkDownloaded") === "1") {
            apkNote.remove();
        }

        if (apkLink && apkNote) {
            apkLink.addEventListener("click", () => {
                try { localStorage.setItem("shitsub.apkDownloaded", "1"); } catch (e) {}
                setTimeout(() => apkNote.remove(), 600);
            });
        }
    } catch (e) {}

    // iPhone / iPad: the Android TV app download is always shown in the menu.
    if (isIOS()) {
        const tvLink = document.querySelector('.menu-item[href$="ShitSub-TV.apk"]');

        if (tvLink) {
            tvLink.style.display = "flex";
            tvLink.hidden = false;
        }
    }

    // iPhone / iPad: show how to add the site to the Home Screen,
    // unless it is already running from the Home Screen
    const iosInstallCard = document.getElementById("iosInstallCard");

    if (iosInstallCard) {
        iosInstallCard.hidden = !(isIOS() && !isStandalone());
    }
}

// =========================================================
// LOAD SAVED SETTINGS
// =========================================================

function loadSavedSettings() {
    loadSavedApiKey();

    // The Custom Prompt box holds only the user's EXTRA instructions.
    // They are saved per language under their own key (getCustomPromptKey),
    // so an old saved full prompt can never fight with the selected style.
    customPrompt.value =
        localStorage.getItem(getCustomPromptKey()) || "";
    syncCustomPromptStatus();

    setupStylePresets();
}

// =========================================================
// API KEY
// =========================================================

function maskGeminiKey(key) {
    const clean = String(key || "").trim();
    if (clean.length <= 6) return "Saved on this device";
    return `Connected • ••••${clean.slice(-4)}`;
}

function loadSavedApiKey() {
    const savedApiKey = localStorage.getItem(
        CONFIG.STORAGE_KEYS.API_KEY
    );

    if (savedApiKey) {
        apiKeyInput.value = savedApiKey;
        apiKeyInput.disabled = true;
        saveApiKeyBtn.style.display = "none";
        editApiKeyBtn.style.display = "inline-flex";
        apiKeyStatus.textContent = maskGeminiKey(savedApiKey);
        if (geminiApiCard) geminiApiCard.classList.add("is-saved");
        if (geminiKeyDot) geminiKeyDot.classList.add("saved");
    }
    else {
        apiKeyInput.disabled = false;
        saveApiKeyBtn.style.display = "inline-flex";
        editApiKeyBtn.style.display = "none";
        apiKeyStatus.textContent = "Enter your Gemini API key to translate";
        if (geminiApiCard) geminiApiCard.classList.remove("is-saved");
        if (geminiKeyDot) geminiKeyDot.classList.remove("saved");
    }
}

// Reads the key from the field, or from storage when iOS has blanked the
// field while the key is still saved.
function getApiKey() {
    const typed = apiKeyInput.value.trim();

    if (typed) {
        return typed;
    }

    return (
        localStorage.getItem(CONFIG.STORAGE_KEYS.API_KEY) || ""
    ).trim();
}

// Puts the saved key back in the field if iOS blanked or changed it.
// Does nothing while the person is typing a new key (field enabled).
function syncSavedApiKey() {
    const saved = localStorage.getItem(
        CONFIG.STORAGE_KEYS.API_KEY
    );

    if (
        saved &&
        apiKeyInput.disabled &&
        apiKeyInput.value !== saved
    ) {
        loadSavedApiKey();
    }
}

// =========================================================
// SAVE API KEY
// =========================================================

function handleSaveApiKey() {
    const apiKey = apiKeyInput.value.trim();

    if (!apiKey) {
        apiKeyStatus.textContent = "Please enter your Gemini API key";
        apiKeyInput.focus();
        return;
    }

    localStorage.setItem(
        CONFIG.STORAGE_KEYS.API_KEY,
        apiKey
    );

    apiKeyInput.disabled = true;
    saveApiKeyBtn.style.display = "none";
    editApiKeyBtn.style.display = "inline-flex";
    apiKeyStatus.textContent = maskGeminiKey(apiKey);
    if (geminiApiCard) geminiApiCard.classList.add("is-saved");
    if (geminiKeyDot) geminiKeyDot.classList.add("saved");
}

// =========================================================
// EDIT API KEY
// =========================================================

function handleEditApiKey() {
    apiKeyInput.disabled = false;
    saveApiKeyBtn.style.display = "inline-flex";
    editApiKeyBtn.style.display = "none";
    apiKeyStatus.textContent = "Update your Gemini API key below";
    if (geminiApiCard) geminiApiCard.classList.remove("is-saved");
    if (geminiKeyDot) geminiKeyDot.classList.remove("saved");
    apiKeyInput.focus();
    apiKeyInput.select();
}

// =========================================================
// EVENT LISTENERS
// =========================================================

function setupEventListeners() {
    saveApiKeyBtn.addEventListener("click", handleSaveApiKey);
    editApiKeyBtn.addEventListener("click", handleEditApiKey);
    srtFile.addEventListener("change", handleFileSelection);
    editPromptBtn.addEventListener("click", handleEditPrompt);
    savePromptBtn.addEventListener("click", handleSavePrompt);
    translateBtn.addEventListener("click", handleTranslate);
    downloadBtn.addEventListener("click", handleDownload);
    newFileBtn.addEventListener("click", handleNewFile);
    document.addEventListener("keydown", handleKeyboardNavigation);

    // Source Mode switching
    if (modeManualBtn) {
        modeManualBtn.addEventListener("click", () => switchSourceMode("manual"));
    }
    if (modeSearchBtn) {
        modeSearchBtn.addEventListener("click", () => switchSourceMode("search"));
    }

    // iOS can blank the saved key field when the app is restored or
    // comes back from the share sheet. Put it back.
    window.addEventListener("pageshow", () => {
        syncSavedApiKey();
    });

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            syncSavedApiKey();
        }
    });

    // Style presets
    presetButtons.forEach((button) => {
        button.addEventListener("click", () => {
            selectPreset(button.dataset.preset, true);
        });
    });

    // Hamburger menu
    menuBtn.addEventListener("click", toggleMenu);
    menuCloseBtn.addEventListener("click", closeMenu);
    reloadBtn.addEventListener("click", handleReload);
    menuBackdrop.addEventListener("click", closeMenu);

    sideMenu.querySelectorAll(".menu-item").forEach((item) => {
        item.addEventListener("click", () => {
            setTimeout(closeMenu, 300);
        });
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            closeMenu();
        }
    });
}

// =========================================================
// SOURCE MODE SWITCH (Manual SRT Upload vs Search Subtitles)
// =========================================================

function setTranslationLock(locked) {
    const isLocked = Boolean(locked);
    if (modeManualBtn) modeManualBtn.disabled = isLocked;
    if (modeSearchBtn) modeSearchBtn.disabled = isLocked;
    if (subsourceChangeTitleBtn) subsourceChangeTitleBtn.disabled = isLocked;
    if (subsourceJumpTranslateBtn) subsourceJumpTranslateBtn.disabled = isLocked;
    if (subsourceSearchBtn) subsourceSearchBtn.disabled = isLocked;
    if (subsourceClearResultsBtn) subsourceClearResultsBtn.disabled = isLocked;
}

function updateLoadedSrtBadge(file) {
    if (!srtLineBadge) return;
    if (!file || typeof SRTParser === "undefined") {
        srtLineBadge.hidden = true;
        return;
    }
    file.text().then((txt) => {
        const parsed = SRTParser.parse(txt);
        if (parsed && parsed.length > 0) {
            srtLineBadge.textContent = `${parsed.length} lines`;
            srtLineBadge.hidden = false;
        } else {
            srtLineBadge.hidden = true;
        }
    }).catch(() => {
        srtLineBadge.hidden = true;
    });
}

function switchSourceMode(mode) {
    if (Translator && Translator.isTranslating) {
        return;
    }
    subsourceState.mode = mode === "search" ? "search" : "manual";
    const isSearch = subsourceState.mode === "search";

    if (modeManualBtn) {
        modeManualBtn.classList.toggle("active", !isSearch);
        modeManualBtn.setAttribute("aria-selected", !isSearch ? "true" : "false");
    }
    if (modeSearchBtn) {
        modeSearchBtn.classList.toggle("active", isSearch);
        modeSearchBtn.setAttribute("aria-selected", isSearch ? "true" : "false");
    }
    if (manualUploadCard) {
        manualUploadCard.hidden = isSearch;
    }
    if (subsourceCard) {
        subsourceCard.hidden = !isSearch;
    }
}

// =========================================================
// SUBSOURCE INTEGRATION
// =========================================================

const RECENT_SEARCHES_KEY = "shitsub_recent_searches_v1";
const MAX_RECENT_SEARCHES = 6;

function getRecentSearches() {
    try {
        const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string" && x.trim()) : [];
    } catch {
        return [];
    }
}

function saveRecentSearch(query) {
    const clean = String(query || "").trim();
    if (!clean) return;
    const existing = getRecentSearches().filter(
        (item) => item.toLowerCase() !== clean.toLowerCase()
    );
    const updated = [clean, ...existing].slice(0, MAX_RECENT_SEARCHES);
    try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch {
        // Ignore storage errors
    }
    renderRecentSearches();
}

function removeRecentSearch(query) {
    const updated = getRecentSearches().filter(
        (item) => item.toLowerCase() !== String(query || "").toLowerCase()
    );
    try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch {
        // Ignore storage errors
    }
    renderRecentSearches();
}

function renderRecentSearches() {
    if (!subsourceRecentRow || !subsourceRecentChips) return;
    const items = getRecentSearches();
    subsourceRecentChips.innerHTML = "";

    if (!items.length) {
        subsourceRecentRow.hidden = true;
        return;
    }

    subsourceRecentRow.hidden = false;
    items.forEach((term) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "subsource-recent-chip";
        chip.title = `Search "${term}"`;

        const label = document.createElement("span");
        label.textContent = term;
        chip.appendChild(label);

        const removeBtn = document.createElement("span");
        removeBtn.className = "subsource-recent-chip-remove";
        removeBtn.setAttribute("role", "button");
        removeBtn.setAttribute("aria-label", `Remove ${term}`);
        removeBtn.textContent = "×";
        removeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            removeRecentSearch(term);
        });
        chip.appendChild(removeBtn);

        chip.addEventListener("click", () => {
            subsourceQueryInput.value = term;
            if (subsourceClearQueryBtn) {
                subsourceClearQueryBtn.hidden = false;
            }
            handleSubsourceSearch();
        });

        subsourceRecentChips.appendChild(chip);
    });
}

function updateClearResultsVisibility() {
    if (!subsourceClearResultsBtn) return;
    const hasContent =
        !subsourceMovieResults.hidden ||
        !subsourceSelectionArea.hidden ||
        !subsourceStatus.hidden;
    subsourceClearResultsBtn.hidden = !hasContent;
}

function clearSubsourceResults() {
    subsourceState.movies = [];
    subsourceState.selectedMovie = null;
    subsourceState.subtitles = [];
    subsourceState.currentPage = 1;
    subsourceState.extractedEntries = [];
    subsourceState.lastRetryAction = null;

    subsourceMovieResults.innerHTML = "";
    subsourceMovieResults.hidden = true;
    subsourceSelectionArea.hidden = true;
    subsourceSrtPicker.hidden = true;
    subsourceSrtChoiceList.innerHTML = "";
    subsourceSubList.innerHTML = "";
    subsourcePagination.hidden = true;
    clearSubsourceStatus();
    updateClearResultsVisibility();
}

function initZoomLock() {
    document.addEventListener("gesturestart", (e) => e.preventDefault(), { passive: false });
    document.addEventListener("gesturechange", (e) => e.preventDefault(), { passive: false });
    document.addEventListener("gestureend", (e) => e.preventDefault(), { passive: false });

    let lastTouchEnd = 0;
    document.addEventListener(
        "touchend",
        (e) => {
            const now = Date.now();
            if (now - lastTouchEnd <= 300) {
                e.preventDefault();
            }
            lastTouchEnd = now;
        },
        { passive: false }
    );
}

function initSubSourceUI() {
    initZoomLock();

    if (typeof SubSource === "undefined") {
        return;
    }

    renderRecentSearches();

    if (subsourceClearResultsBtn) {
        subsourceClearResultsBtn.addEventListener("click", () => {
            clearSubsourceResults();
            subsourceQueryInput.value = "";
            if (subsourceClearQueryBtn) {
                subsourceClearQueryBtn.hidden = true;
            }
            subsourceQueryInput.focus();
        });
    }

    if (subsourceClearQueryBtn) {
        subsourceClearQueryBtn.addEventListener("click", () => {
            subsourceQueryInput.value = "";
            subsourceClearQueryBtn.hidden = true;
            subsourceQueryInput.focus();
        });
    }

    subsourceQueryInput.addEventListener("input", () => {
        if (subsourceClearQueryBtn) {
            subsourceClearQueryBtn.hidden = subsourceQueryInput.value.length === 0;
        }
    });

    subsourceSearchBtn.addEventListener("click", handleSubsourceSearch);
    subsourceQueryInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            handleSubsourceSearch();
        }
    });

    subsourceRetryBtn.addEventListener("click", () => {
        if (typeof subsourceState.lastRetryAction === "function") {
            subsourceState.lastRetryAction();
        }
    });

    subsourceSwitchManualBtn.addEventListener("click", () => {
        switchSourceMode("manual");
    });

    if (subsourceJumpTranslateBtn) {
        subsourceJumpTranslateBtn.addEventListener("click", () => {
            const target = translateBtn || styleCard;
            if (target) {
                target.scrollIntoView({ behavior: "smooth", block: "center" });
            }
        });
    }

    subsourceChangeTitleBtn.addEventListener("click", () => {
        if (Translator && Translator.isTranslating) return;
        subsourceSelectionArea.hidden = true;
        subsourceSrtPicker.hidden = true;
        subsourceMovieResults.hidden = false;
        clearSubsourceStatus();
    });

    subsourceFindSubtitlesBtn.addEventListener("click", handleFindEpisodeSubtitles);

    subsourcePrevPageBtn.addEventListener("click", () => {
        if (subsourceState.currentPage > 1) {
            subsourceState.currentPage -= 1;
            renderSubtitlePage();
        }
    });

    subsourceNextPageBtn.addEventListener("click", () => {
        const totalPages = Math.max(
            1,
            Math.ceil(subsourceState.subtitles.length / SubSource.PAGE_SIZE)
        );
        if (subsourceState.currentPage < totalPages) {
            subsourceState.currentPage += 1;
            renderSubtitlePage();
        }
    });
}

function setSubsourceStatus(message, type = "normal", retryFn = null) {
    subsourceStatus.hidden = false;
    subsourceStatus.className = "subsource-status" + (type === "error" ? " error" : type === "ok" ? " ok" : "");
    subsourceStatus.textContent = message;

    subsourceState.lastRetryAction = typeof retryFn === "function" ? retryFn : null;
    subsourceRetryRow.hidden = !(type === "error");
    updateClearResultsVisibility();
}

function clearSubsourceStatus() {
    subsourceStatus.hidden = true;
    subsourceStatus.textContent = "";
    subsourceRetryRow.hidden = true;
    subsourceState.lastRetryAction = null;
    updateClearResultsVisibility();
}

async function handleSubsourceSearch() {
    if (subsourceState.busy) return;


    const query = subsourceQueryInput.value.trim();
    if (!query) {
        setSubsourceStatus("Please enter a movie or TV series name to search.", "error");
        subsourceQueryInput.focus();
        return;
    }

    subsourceState.busy = true;
    subsourceSearchBtn.disabled = true;
    subsourceSelectionArea.hidden = true;
    subsourceSrtPicker.hidden = true;
    subsourceMovieResults.hidden = true;
    subsourceMovieResults.innerHTML = "";

    setSubsourceStatus("Searching…");

    try {
        const movies = await SubSource.searchMovies(query);
        subsourceState.movies = movies;

        if (!movies.length) {
            setSubsourceStatus(
                "No matching movie or TV series found on SubSource.",
                "error",
                handleSubsourceSearch
            );
            return;
        }

        saveRecentSearch(query);
        clearSubsourceStatus();
        renderMovieCards(movies);
        updateClearResultsVisibility();
    } catch (err) {
        setSubsourceStatus(
            err?.message || "Search failed. Please try again.",
            "error",
            handleSubsourceSearch
        );
    } finally {
        subsourceState.busy = false;
        subsourceSearchBtn.disabled = false;
    }
}

function renderMovieCards(movies) {
    subsourceMovieResults.innerHTML = "";
    subsourceMovieResults.hidden = false;

    movies.forEach((movie) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "subsource-movie-card";

        const posterWrap = document.createElement("div");
        posterWrap.className = "subsource-poster-wrap";

        const pill = document.createElement("span");
        pill.className = "subsource-type-pill";
        pill.textContent = movie.isSeries ? "TV Series" : "Movie";
        posterWrap.appendChild(pill);

        if (movie.seasonNumber) {
            const seasonCorner = document.createElement("span");
            seasonCorner.className = "subsource-season-corner";
            seasonCorner.textContent = `Season ${movie.seasonNumber}`;
            posterWrap.appendChild(seasonCorner);
        }

        const candidates = Array.isArray(movie.posterCandidates) && movie.posterCandidates.length > 0
            ? movie.posterCandidates
            : (movie.posterUrl ? [movie.posterUrl] : []);

        if (candidates.length > 0) {
            let candidateIdx = 0;
            const img = document.createElement("img");
            img.alt = movie.title;
            img.loading = "eager";
            img.referrerPolicy = "no-referrer";
            img.decoding = "async";

            const tryNextPoster = () => {
                if (candidateIdx >= candidates.length) {
                    img.remove();
                    posterWrap.appendChild(createPosterFallback(movie.title));
                    return;
                }
                img.src = candidates[candidateIdx++];
            };

            img.onerror = tryNextPoster;
            tryNextPoster();
            posterWrap.appendChild(img);
        } else {
            posterWrap.appendChild(createPosterFallback(movie.title));
        }

        const titleEl = document.createElement("div");
        titleEl.className = "subsource-movie-title";
        titleEl.textContent = movie.title;

        const metaEl = document.createElement("div");
        metaEl.className = "subsource-movie-meta";

        const yearSpan = document.createElement("span");
        yearSpan.textContent = movie.seasonNumber
            ? `S${movie.seasonNumber}${movie.year ? " • " + movie.year : ""}`
            : (movie.year || "Year N/A");
        metaEl.appendChild(yearSpan);

        if (movie.subCount !== null) {
            const countSpan = document.createElement("span");
            countSpan.textContent = `${movie.subCount} subs`;
            metaEl.appendChild(countSpan);
        }

        btn.appendChild(posterWrap);
        btn.appendChild(titleEl);
        btn.appendChild(metaEl);

        btn.addEventListener("click", () => handleSelectMovie(movie));
        subsourceMovieResults.appendChild(btn);
    });
}

function createPosterFallback(title) {
    const box = document.createElement("div");
    box.className = "subsource-poster-fallback";
    box.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="4" width="20" height="16" rx="3"/>
            <path d="M7 15h4M13 15h4M7 11h10"/>
        </svg>
    `;
    const label = document.createElement("span");
    label.textContent = title || "No Poster";
    box.appendChild(label);
    return box;
}

async function handleSelectMovie(movie) {
    subsourceState.selectedMovie = movie;
    subsourceState.subtitles = [];
    subsourceState.currentPage = 1;
    subsourceSrtPicker.hidden = true;
    subsourceSubList.innerHTML = "";
    subsourcePagination.hidden = true;

    subsourceMovieResults.hidden = true;
    subsourceSelectionArea.hidden = false;

    subsourceSelectedTitle.textContent = movie.year
        ? `${movie.title} (${movie.year})`
        : movie.title;

    const countInfo = movie.subCount !== null ? ` • ${movie.subCount} total subtitles` : "";
    subsourceSelectedMeta.textContent = `${movie.typeLabel} • English Subtitles Only${countInfo}`;

    if (movie.isSeries) {
        // TV Series: pre-fill season if detected on poster/title, otherwise ask manually
        subsourceEpisodeArea.hidden = false;
        subsourceSeasonInput.value = movie.seasonNumber ? String(movie.seasonNumber) : "";
        subsourceEpisodeInput.value = "";
        if (movie.seasonNumber) {
            setSubsourceStatus(`Detected Season ${movie.seasonNumber}. Enter Episode number and tap Find English Subtitles.`);
            subsourceEpisodeInput.focus();
        } else {
            setSubsourceStatus("Enter Season and Episode numbers, then tap Find English Subtitles.");
            subsourceSeasonInput.focus();
        }
    } else {
        // Movie: hide Season/Episode and load English subtitles immediately
        subsourceEpisodeArea.hidden = true;
        await loadEnglishSubtitlesForSelection(null, null);
    }
}

async function handleFindEpisodeSubtitles() {
    const movie = subsourceState.selectedMovie;
    if (!movie) return;

    const seasonVal = subsourceSeasonInput.value.trim();
    const episodeVal = subsourceEpisodeInput.value.trim();

    if (!seasonVal || Number(seasonVal) < 1) {
        setSubsourceStatus("Please enter a valid Season number.", "error");
        subsourceSeasonInput.focus();
        return;
    }
    if (!episodeVal || Number(episodeVal) < 1) {
        setSubsourceStatus("Please enter a valid Episode number.", "error");
        subsourceEpisodeInput.focus();
        return;
    }

    await loadEnglishSubtitlesForSelection(seasonVal, episodeVal);
}

async function loadEnglishSubtitlesForSelection(season, episode) {
    const movie = subsourceState.selectedMovie;
    if (!movie || subsourceState.busy) return;


    subsourceState.busy = true;
    subsourceFindSubtitlesBtn.disabled = true;
    subsourceSubList.innerHTML = "";
    subsourcePagination.hidden = true;
    subsourceSrtPicker.hidden = true;

    setSubsourceStatus("Loading subtitles…");

    try {
        const list = await SubSource.fetchEnglishSubtitles(
            movie.movieId,
            season,
            episode
        );

        subsourceState.subtitles = list;
        subsourceState.currentPage = 1;

        if (!list.length) {
            const msg = movie.isSeries
                ? `No English subtitles found for Season ${season}, Episode ${episode}.`
                : "No English subtitles found for this movie.";
            setSubsourceStatus(
                msg,
                "error",
                () => loadEnglishSubtitlesForSelection(season, episode)
            );
            return;
        }

        clearSubsourceStatus();
        renderSubtitlePage();
    } catch (err) {
        setSubsourceStatus(
            err?.message || "Failed to load subtitles.",
            "error",
            () => loadEnglishSubtitlesForSelection(season, episode)
        );
    } finally {
        subsourceState.busy = false;
        subsourceFindSubtitlesBtn.disabled = false;
    }
}

function renderSubtitlePage() {
    const all = subsourceState.subtitles;
    const pageSize = SubSource.PAGE_SIZE;
    const totalPages = Math.max(1, Math.ceil(all.length / pageSize));
    const page = Math.min(Math.max(1, subsourceState.currentPage), totalPages);
    subsourceState.currentPage = page;

    const start = (page - 1) * pageSize;
    const slice = all.slice(start, start + pageSize);

    subsourceSubList.innerHTML = "";

    slice.forEach((sub) => {
        const card = document.createElement("div");
        card.className = "subsource-sub-card";

        const main = document.createElement("div");
        main.className = "subsource-sub-main";

        const releaseEl = document.createElement("div");
        releaseEl.className = "subsource-sub-release";
        releaseEl.textContent = sub.releaseName;
        main.appendChild(releaseEl);

        const tags = document.createElement("div");
        tags.className = "subsource-tags";

        const addTag = (text, extraClass = "") => {
            if (!text) return;
            const span = document.createElement("span");
            span.className = "subsource-tag" + (extraClass ? ` ${extraClass}` : "");
            span.textContent = text;
            tags.appendChild(span);
        };

        addTag("English");
        addTag(sub.releaseType);
        addTag(sub.productionType);
        if (sub.downloads !== null) {
            addTag(`${sub.downloads.toLocaleString()} downloads`);
        }
        const formattedSize = SubSource.formatSize(sub.size);
        if (formattedSize) {
            addTag(formattedSize);
        }
        if (sub.framerate) {
            addTag(`${sub.framerate} fps`);
        }
        if (sub.hearingImpaired) {
            addTag("HI", "hi");
        }
        if (sub.rating) {
            addTag(`Rating: ${sub.rating}`);
        }

        main.appendChild(tags);

        const dlBtn = document.createElement("button");
        dlBtn.type = "button";
        dlBtn.className = "subsource-dl-btn";
        dlBtn.textContent = "Download & Translate";
        dlBtn.addEventListener("click", () => handleDownloadAndTranslateSubtitle(sub));

        card.appendChild(main);
        card.appendChild(dlBtn);
        subsourceSubList.appendChild(card);
    });

    if (totalPages > 1) {
        subsourcePagination.hidden = false;
        subsourcePageInfo.textContent = `Page ${page} of ${totalPages} (${all.length} English subtitles)`;
        subsourcePrevPageBtn.disabled = page <= 1;
        subsourceNextPageBtn.disabled = page >= totalPages;
    } else {
        subsourcePagination.hidden = true;
    }
}

async function handleDownloadAndTranslateSubtitle(sub) {
    if (subsourceState.busy || Translator.isTranslating) {
        return;
    }


    subsourceState.busy = true;
    subsourceSrtPicker.hidden = true;
    subsourceSrtChoiceList.innerHTML = "";

    try {
        setSubsourceStatus("Downloading…");
        const zipBuffer = await SubSource.downloadZipBuffer(sub.subtitleId);

        setSubsourceStatus("Extracting ZIP…");
        const srtEntries = await ZipReader.extractSrtFiles(zipBuffer);

        if (srtEntries.length === 1) {
            await processExtractedSrtEntry(srtEntries[0]);
        } else {
            subsourceState.extractedEntries = srtEntries;
            renderMultiSrtPicker(srtEntries);
            setSubsourceStatus(
                `Found ${srtEntries.length} .srt files inside the ZIP. Please choose one below.`
            );
        }
    } catch (err) {
        setSubsourceStatus(
            err?.message || "Failed to download or extract subtitle ZIP.",
            "error",
            () => handleDownloadAndTranslateSubtitle(sub)
        );
    } finally {
        subsourceState.busy = false;
    }
}

function renderMultiSrtPicker(entries) {
    subsourceSrtChoiceList.innerHTML = "";
    subsourceSrtPicker.hidden = false;

    entries.forEach((entry) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "subsource-srt-choice-btn";

        const nameSpan = document.createElement("span");
        nameSpan.textContent = entry.path;

        const sizeSpan = document.createElement("span");
        sizeSpan.textContent = SubSource.formatSize(entry.size);

        btn.appendChild(nameSpan);
        btn.appendChild(sizeSpan);

        btn.addEventListener("click", async () => {
            subsourceSrtPicker.hidden = true;
            await processExtractedSrtEntry(entry);
        });

        subsourceSrtChoiceList.appendChild(btn);
    });
}

async function processExtractedSrtEntry(entry) {
    try {
        setSubsourceStatus("Validating SRT…");

        const fileObj = new File(
            [entry.bytes],
            entry.name,
            { type: "application/x-subrip" }
        );

        // Validate using the exact existing SRTParser before handing off
        const rawText = await fileObj.text();
        const parsed = SRTParser.parse(rawText);
        if (!parsed || parsed.length === 0) {
            throw new Error("The selected .srt file contains no valid subtitle blocks.");
        }

        // Reuse the exact existing manual upload handler
        applyUploadedSrtFile(fileObj);

        setSubsourceStatus(`Loaded "${entry.name}" (${parsed.length} lines). Starting translation…`, "ok");

        // Trigger the exact existing translation pipeline
        await handleTranslate();
    } catch (err) {
        setSubsourceStatus(
            err?.message || "Invalid SRT file extracted from archive.",
            "error"
        );
    }
}

// =========================================================
// HAMBURGER MENU
// =========================================================

function openMenu() {
    sideMenu.classList.add("open");
    document.documentElement.classList.add("menu-open");
    menuBackdrop.classList.add("open");
    menuBtn.classList.add("open");
    menuBtn.setAttribute("aria-expanded", "true");
    sideMenu.setAttribute("aria-hidden", "false");
}

function closeMenu() {
    sideMenu.classList.remove("open");
    document.documentElement.classList.remove("menu-open");
    menuBackdrop.classList.remove("open");
    menuBtn.classList.remove("open");
    menuBtn.setAttribute("aria-expanded", "false");
    sideMenu.setAttribute("aria-hidden", "true");
}

function toggleMenu() {
    if (sideMenu.classList.contains("open")) {
        closeMenu();
    }
    else {
        openMenu();
    }
}

// Reloads the page for a fresh start. The API key, style choice and saved
// prompt live in localStorage, so they are kept, and finished translation
// parts are kept too (saved progress). The changing ?r= value makes the
// browser fetch the page again instead of reusing an old copy.
function handleReload() {
    closeMenu();

    setTimeout(() => {
        const url = new URL(window.location.href);
        url.searchParams.set("r", String(Date.now()));
        window.location.replace(url.toString());
    }, 150);
}

// =========================================================
// STYLE PRESETS (18+ / Family Friendly)
// =========================================================

function setupStylePresets() {

    const presets = getStylePresets();

    // A language without presets simply hides the style card
    if (!presets) {

        selectedPreset = null;

        if (styleCard) {
            styleCard.style.display = "none";
        }

        return;
    }

    if (styleCard) {
        styleCard.style.display = "";
    }

    const saved = localStorage.getItem(getPresetStorageKey());

    selectPreset(
        presets[saved] ? saved : DEFAULT_PRESET,
        false
    );
}

function selectPreset(presetId, save) {

    const presets = getStylePresets();

    if (!presets) {
        return;
    }

    if (!presets[presetId]) {
        presetId = DEFAULT_PRESET;
    }

    selectedPreset = presetId;

    presetButtons.forEach((button) => {
        const active = button.dataset.preset === presetId;

        button.classList.toggle("active", active);
        button.setAttribute("aria-checked", active ? "true" : "false");
    });

    if (presetHint) {
        presetHint.textContent = presets[presetId].hint;
    }

    if (save) {
        localStorage.setItem(getPresetStorageKey(), presetId);
    }
}

// =========================================================
// FILE SELECTION (Shared entry point for Manual & SubSource)
// =========================================================

function applyUploadedSrtFile(file) {
    updateLoadedSrtBadge(file);
    if (file) {
        activeSrtFile = file;
        fileName.textContent = file.name;
        fileName.style.color = "var(--success)";

        // Sync srtFile.files via DataTransfer where supported
        try {
            if (typeof DataTransfer !== "undefined") {
                const dt = new DataTransfer();
                dt.items.add(file);
                srtFile.files = dt.files;
            }
        } catch {
            // Fallback: activeSrtFile holds the File object cleanly
        }
    }
    else {
        activeSrtFile = null;
        fileName.textContent = "No file selected.";
        fileName.style.color = "var(--muted)";
    }
}

function handleFileSelection() {
    if (srtFile.files && srtFile.files.length > 0) {
        applyUploadedSrtFile(srtFile.files[0]);
    }
    else {
        applyUploadedSrtFile(null);
    }
}

// =========================================================
// START ANOTHER TRANSLATION
// =========================================================

function handleNewFile() {
    if (Translator.isTranslating) {
        return;
    }

    outputText = "";
    outputName = "";

    // Clearing the value also lets the same file be picked again
    srtFile.value = "";
    applyUploadedSrtFile(null);

    mainError.textContent = "";
    resultInfo.innerHTML = "";
    resultCard.style.display = "none";
    statusCard.style.display = "none";

    progressBar.style.width = "0%";
    progressPercent.textContent = "0%";
    statusText.textContent = "Getting your subtitles ready...";
    activityText.textContent = "Reading subtitles...";

    // Make sure the saved API key is still shown after starting over
    syncSavedApiKey();

    window.scrollTo({ top: 0, behavior: "smooth" });
}

// =========================================================
// CUSTOM PROMPT
// =========================================================

function syncCustomPromptStatus() {
    const val = (customPrompt && customPrompt.value ? customPrompt.value : "").trim();
    if (customPromptDot) {
        customPromptDot.classList.toggle("saved", val.length > 0);
    }
    if (customPromptStatus) {
        customPromptStatus.textContent = val.length > 0
            ? `Active • ${val.length} chars`
            : "Optional • Extra instructions";
    }
}

function handleEditPrompt() {
    promptEditor.style.display = "block";
    editPromptBtn.style.display = "none";
    if (customPromptCard) customPromptCard.classList.remove("is-saved");
    customPrompt.focus();
}

function handleSavePrompt() {
    customPrompt.value = customPrompt.value.trim();

    localStorage.setItem(
        getCustomPromptKey(),
        customPrompt.value
    );

    syncCustomPromptStatus();
    promptEditor.style.display = "none";
    editPromptBtn.style.display = "inline-flex";
}

// =========================================================
// FRIENDLY PROGRESS MESSAGES
// =========================================================

function getFriendlyProgressMessage(percent, total, message) {
    if (percent < 10) {
        return "Getting your subtitles ready...";
    }

    if (percent < 20) {
        return "Preparing translation...";
    }

    if (percent < 95) {
        return "Translating your subtitles...";
    }

    if (percent < 100) {
        return "Almost finished...";
    }

    return "Translation complete!";
}

function getActivityMessage(percent, total, message) {
    if (percent < 10) {
        return "Reading subtitles...";
    }

    if (percent < 20) {
        return "Preparing translation...";
    }

    if (percent < 95) {
        return "Gemini is translating...";
    }

    if (percent < 100) {
        return "Finishing your subtitles...";
    }

    return "Ready to download";
}

// =========================================================
// TRANSLATE
// =========================================================

async function handleTranslate() {
    if (Translator.isTranslating) {
        return;
    }

    mainError.textContent = "";
    resultCard.style.display = "none";

    // Put the saved key back first if iOS blanked the field
    syncSavedApiKey();

    const apiKey = getApiKey();

    if (!apiKey) {
        showError("Please enter your Gemini API key.");
        apiKeyInput.focus();
        return;
    }

    const file = activeSrtFile || (srtFile.files && srtFile.files.length > 0 ? srtFile.files[0] : null);

    if (!file) {
        showError("Please select an English SRT file or download one via Search Subtitles.");
        if (subsourceState.mode === "search") {
            subsourceQueryInput.focus();
        } else {
            srtFile.focus();
        }
        return;
    }

    // Selected style + the user's own extra instructions
    const finalPrompt = buildFinalPrompt(
        selectedPreset,
        customPrompt.value
    );

    // Disable button & lock source navigation while translating
    setTranslationLock(true);
    translateBtn.disabled = true;
    translateBtn.textContent = "Translating...";

    // Reset progress
    if (progressBar) {
        progressBar.style.width = "0%";
    }

    if (progressPercent) {
        progressPercent.textContent = "0%";
    }

    if (statusText) {
        statusText.textContent = "Getting your subtitles ready...";
    }

    if (activityText) {
        activityText.textContent = "Reading subtitles...";
    }

    statusCard.style.display = "block";
    updateLoadedSrtBadge(file);
    statusCard.scrollIntoView({ behavior: "smooth", block: "nearest" });

    // Show waiting and resume notes from the Gemini code in the activity line
    GeminiAPI.onStatus = (text) => {
        if (activityText) {
            activityText.textContent = text;
        }
    };

    try {
        const result = await Translator.translateFile(
            file,
            apiKey,
            finalPrompt,
            (percent, total, message) => {
                const safePercent = Math.max(
                    0,
                    Math.min(
                        100,
                        Number(percent) || 0
                    )
                );

                progressBar.style.width = `${safePercent}%`;

                if (progressPercent) {
                    progressPercent.textContent = `${safePercent}%`;
                }

                if (statusText) {
                    statusText.textContent = getFriendlyProgressMessage(
                        safePercent,
                        total,
                        message
                    );
                }

                if (activityText) {
                    activityText.textContent = getActivityMessage(
                        safePercent,
                        total,
                        message
                    );
                }
            }
        );

        // Store output
        outputText = result.outputText;
        outputName = result.outputName;

        // Keep a copy in History (14 days)
        try {
            if (window.ShitSubHistory) {
                window.ShitSubHistory.add(outputName, outputText, Number(result.totalSubtitles) || 0);
            }
        } catch (e) { }

        // Complete progress
        if (progressBar) {
            progressBar.style.width = "100%";
        }

        if (progressPercent) {
            progressPercent.textContent = "100%";
        }

        if (statusText) {
            statusText.textContent = "Translation complete!";
        }

        if (activityText) {
            activityText.textContent = "Ready to download";
        }

        // Success information
        const count = Number(result.totalSubtitles) || 0;
        const label = count === 1 ? "subtitle" : "subtitles";

        resultInfo.innerHTML = `
            <div class="result-summary">
                <div class="result-check">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
                         stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M5 13l4 4L19 7"/>
                    </svg>
                </div>
                <div>
                    <div class="result-title">
                        <span class="result-count">${count}</span> ${label} translated
                    </div>
                    <div class="result-sub">
                        Your Malayalam SRT is ready to download
                    </div>
                </div>
            </div>
            <div class="result-file">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
                     stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/>
                    <path d="M14 3v5h5"/>
                </svg>
                <span>${escapeHTML(outputName)}</span>
            </div>
        `;

        resultCard.style.display = "block";

        setTimeout(() => {
            resultCard.scrollIntoView({
                behavior: "smooth",
                block: "center"
            });
        }, 200);
    }
    catch (error) {
        console.error(error);

        showError(
            error?.message ||
            "Translation failed. Please try again."
        );

        if (statusText) {
            statusText.textContent = "Translation failed.";
        }

        if (activityText) {
            activityText.textContent = "Something went wrong.";
        }
    }
    finally {
        setTranslationLock(false);
        GeminiAPI.onStatus = null;
        translateBtn.disabled = false;
        translateBtn.textContent = "Translate SRT";
    }
}

// =========================================================
// DOWNLOAD
// =========================================================

function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

// True when the site was opened from the Home Screen (installed web app)
function isStandalone() {
    return window.navigator.standalone === true ||
        (
            typeof window.matchMedia === "function" &&
            window.matchMedia("(display-mode: standalone)").matches
        );
}

// Opens the iOS share sheet (Save to Files, Open in VLC...).
// A normal download link makes iOS replace the app with a file viewer,
// and the page can come back broken after "Done". The share sheet does not.
// Returns "shared", "cancelled" (person closed the sheet) or false (unsupported).
async function shareSrtFile(textWithBom, fileName) {
    try {
        const file = new File(
            [textWithBom],
            fileName,
            { type: "text/plain" }
        );

        if (!navigator.canShare || !navigator.canShare({ files: [file] })) {
            return false;
        }

        await navigator.share({ files: [file] });

        return "shared";
    }
    catch (error) {
        // Closing the share sheet is not an error. Do not download again.
        if (error && error.name === "AbortError") {
            return "cancelled";
        }

        console.warn("Share failed:", error);

        return false;
    }
}

function browserDownload(textWithBom, fileName, quiet) {
    try {
        const blob = new Blob(
            [textWithBom],
            { type: "application/x-subrip;charset=utf-8" }
        );

        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");

        a.href = url;
        a.download = fileName;
        a.style.display = "none";

        document.body.appendChild(a);
        a.click();
        a.remove();

        setTimeout(() => {
            URL.revokeObjectURL(url);
        }, 1000);

        if (!quiet) showDownloadNote();
    }
    catch (error) {
        console.error(error);
        showError("Could not download the SRT file.");
    }
}

function handleDownload() {
    if (!outputText) {
        return;
    }

    downloadSrtFile(outputText, outputName, false);
}

// Saves any SRT text. Used by the Download button and by History.
function downloadSrtFile(text, fileName, quiet) {
    // UTF-8 BOM for Malayalam support
    const textWithBom = "\uFEFF" + text;

    // Android WebView download handler
    if (
        typeof AndroidDownload !== "undefined" &&
        typeof AndroidDownload.saveSrt === "function"
    ) {
        try {
            const encoder = new TextEncoder();
            const bytes = encoder.encode(textWithBom);

            let binary = "";
            const chunkSize = 0x8000;

            for (let i = 0; i < bytes.length; i += chunkSize) {
                const chunk = bytes.subarray(
                    i,
                    Math.min(i + chunkSize, bytes.length)
                );

                binary += String.fromCharCode(...chunk);
            }

            const base64 = btoa(binary);

            AndroidDownload.saveSrt(base64, fileName);

            if (!quiet) showDownloadNote();

            return;
        }
        catch (error) {
            console.error("Android download failed:", error);
        }
    }

    // iPhone / iPad: share sheet, so the page is never replaced
    if (isIOS()) {
        shareSrtFile(textWithBom, fileName).then((result) => {
            if (result === "shared") {
                if (!quiet) showDownloadNote();
            }
            else if (result === false) {
                browserDownload(textWithBom, fileName, quiet);
            }
        });

        return;
    }

    // Normal browsers
    browserDownload(textWithBom, fileName, quiet);
}

// =========================================================
// KEYBOARD NAVIGATION
// =========================================================

function handleKeyboardNavigation(e) {
    // Escape / Android Back
    if (e.key === "Escape" || e.key === "Back") {
        if (promptEditor.style.display === "block") {
            promptEditor.style.display = "none";
            editPromptBtn.style.display = "block";
            editPromptBtn.focus();
            e.preventDefault();
        }
    }

    // Enter key
    if (e.key === "Enter" && e.target.tagName !== "TEXTAREA") {
        if (document.activeElement === apiKeyInput) {
            srtFile.focus();
            e.preventDefault();
        }
    }
}

// =========================================================
// UTILITIES
// =========================================================

function showError(message) {
    mainError.textContent = message;
}

function showDownloadNote() {
    const old = resultInfo.querySelector(".result-note");

    if (old) {
        old.remove();
    }

    resultInfo.insertAdjacentHTML(
        "beforeend",
        '<div class="result-note">Download started</div>'
    );
}

function escapeHTML(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// =========================================================
// START APPLICATION
// =========================================================

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
}
else {
    init();
}
