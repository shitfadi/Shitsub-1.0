/* =========================================================
   SHITSUB - SubSource Search & Download Integration
   - English source language permanently fixed
   - Local API key management (localStorage)
   - Movie/TV search with posters.medium + fallback
   - TV Series season/episode filtering
   - Paginated English subtitle discovery
   - Safe ZIP extraction -> File object -> existing upload handler
========================================================= */

const SubSource = (() => {
    const BASE_URL = "https://shitsub-subsource-proxy.fadilshit3.workers.dev";
    const PAGE_SIZE = 10;

    // ---------------------------------------------------------
    // Safe API Error Classifier (never leaks API key)
    // ---------------------------------------------------------

    function mapHttpError(status, fallbackMessage) {
        if (status === 401 || status === 403) {
            return "Invalid, expired, or unauthorized SubSource API key.";
        }
        if (status === 404) {
            return "Requested movie or subtitle was not found on SubSource.";
        }
        if (status === 429) {
            return "SubSource API rate limit reached. Please wait a moment and retry.";
        }
        if (status >= 500) {
            return "SubSource server error. Please try again shortly.";
        }
        return fallbackMessage || `SubSource request failed (HTTP ${status}).`;
    }

    async function requestJson(path) {
        const headers = { "Accept": "application/json" };

        let response;
        try {
            response = await fetch(`${BASE_URL}${path}`, {
                method: "GET",
                headers
            });
        } catch (err) {
            if (err && err.name === "AbortError") {
                throw new Error("SubSource request timed out. Please retry.");
            }
            throw new Error(
                "Network or CORS error connecting to SubSource. Check your internet connection or browser permissions."
            );
        }

        let data = null;
        try {
            data = await response.json();
        } catch {
            data = null;
        }

        if (!response.ok) {
            const apiMsg = (data && typeof data.message === "string") ? data.message : "";
            throw new Error(mapHttpError(response.status, apiMsg));
        }

        return data;
    }

    // ---------------------------------------------------------
    // Response Normalizers
    // ---------------------------------------------------------

    function extractArray(payload, candidateKeys) {
        if (Array.isArray(payload)) return payload;
        if (!payload || typeof payload !== "object") return [];

        for (const key of candidateKeys) {
            if (Array.isArray(payload[key])) return payload[key];
        }
        if (payload.data && typeof payload.data === "object") {
            if (Array.isArray(payload.data)) return payload.data;
            for (const key of candidateKeys) {
                if (Array.isArray(payload.data[key])) return payload.data[key];
            }
        }
        return [];
    }

    function detectSeasonNumber(raw, title) {
        const direct = raw.season ?? raw.seasonNumber ?? raw.season_number ?? null;
        if (direct !== null && direct !== undefined && direct !== "") {
            const parsedNum = parseInt(String(direct).trim(), 10);
            if (Number.isFinite(parsedNum) && parsedNum > 0) {
                return parsedNum;
            }
        }

        const haystack = [
            title,
            raw.slug,
            raw.link,
            raw.url
        ].filter(Boolean).join(" ");

        const m = haystack.match(/(?:season[\s\-_]*|s)(\d{1,2})/i);
        if (m && m[1]) {
            const num = parseInt(m[1], 10);
            if (Number.isFinite(num) && num > 0) {
                return num;
            }
        }
        return null;
    }

    function normalizeMovieItem(raw) {
        const movieId = raw.movieId ?? raw.id ?? raw._id ?? null;
        const title = String(raw.title || raw.name || "Untitled").trim();
        const year = raw.releaseYear ?? raw.year ?? "";
        const rawType = String(raw.type || raw.contentType || raw.mediaType || "").toLowerCase();
        const seasonNumber = detectSeasonNumber(raw, title);
        const isSeries =
            rawType.includes("tv") ||
            rawType.includes("series") ||
            rawType.includes("show") ||
            raw.isSeries === true ||
            seasonNumber !== null;

        const posters = (raw.posters && typeof raw.posters === "object") ? raw.posters : {};
        const rawCandidates = [
            posters.medium,
            posters.large,
            posters.original,
            posters.small,
            raw.poster
        ];
        const posterCandidates = [];
        for (const candidate of rawCandidates) {
            if (typeof candidate !== "string") continue;
            let cleanUrl = candidate.trim();
            if (!cleanUrl) continue;
            if (cleanUrl.startsWith("//")) {
                cleanUrl = "https:" + cleanUrl;
            } else if (cleanUrl.startsWith("/")) {
                cleanUrl = "https://subsource.net" + cleanUrl;
            }
            if (!posterCandidates.includes(cleanUrl)) {
                posterCandidates.push(cleanUrl);
            }
        }
        const posterUrl = posterCandidates[0] || "";

        const subCount =
            raw.subtitlesCount ??
            raw.subtitleCount ??
            raw.totalSubtitles ??
            raw.count ??
            null;

        return {
            movieId,
            title,
            year: year ? String(year) : "",
            seasonNumber,
            isSeries,
            typeLabel: seasonNumber !== null
                ? `Season ${seasonNumber}`
                : (isSeries ? "TV Series" : "Movie"),
            posterUrl,
            posterCandidates,
            subCount: typeof subCount === "number" ? subCount : null
        };
    }

    function isEnglishSubtitle(sub) {
        const lang = String(
            sub.language ||
            sub.lang ||
            sub.languageName ||
            sub.languageCode ||
            ""
        ).trim().toLowerCase();

        if (!lang) return false;
        return (
            lang === "en" ||
            lang === "eng" ||
            lang === "english" ||
            lang.startsWith("english")
        );
    }

    function normalizeSubtitleItem(raw) {
        const subtitleId = raw.subtitleId ?? raw.id ?? raw._id ?? null;

        let releaseName = "";
        if (Array.isArray(raw.releaseInfo) && raw.releaseInfo.length > 0) {
            releaseName = raw.releaseInfo.filter(Boolean).join(" / ");
        } else if (typeof raw.releaseInfo === "string" && raw.releaseInfo.trim()) {
            releaseName = raw.releaseInfo.trim();
        } else if (Array.isArray(raw.files) && raw.files.length > 0) {
            releaseName = String(raw.files[0] || "").trim();
        } else {
            releaseName = String(raw.title || raw.name || `Subtitle #${subtitleId || ""}`).trim();
        }

        const releaseType = String(raw.releaseType || "").trim();
        const productionType = String(raw.productionType || "").trim();
        const downloads = Number.isFinite(Number(raw.downloads)) ? Number(raw.downloads) : null;
        const size = raw.size ?? null;
        const framerate = raw.framerate ? String(raw.framerate).trim() : "";
        const hearingImpaired = Boolean(raw.hearingImpaired);
        const rating = raw.rating !== undefined && raw.rating !== null && raw.rating !== ""
            ? String(raw.rating).trim()
            : "";

        return {
            subtitleId,
            releaseName,
            releaseType,
            productionType,
            downloads,
            size,
            framerate,
            hearingImpaired,
            rating,
            season: raw.season ?? null,
            episode: raw.episode ?? null
        };
    }

    // ---------------------------------------------------------
    // API Operations
    // ---------------------------------------------------------

    function assignSequentialSeasonsForDuplicates(items) {
        const groups = new Map();
        items.forEach((item, idx) => {
            if (!item.isSeries) return;
            const key = `${item.title.toLowerCase()}||${item.posterUrl}`;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push({ item, idx });
        });

        for (const group of groups.values()) {
            if (group.length <= 1) continue;
            const missingAnySeason = group.some((g) => g.item.seasonNumber === null);
            if (missingAnySeason) {
                group.forEach((g, orderIdx) => {
                    if (g.item.seasonNumber === null) {
                        g.item.seasonNumber = orderIdx + 1;
                        g.item.typeLabel = `Season ${g.item.seasonNumber}`;
                    }
                });
            }
        }
        return items;
    }

    async function searchMovies(query) {
        const q = String(query || "").trim();
        if (!q) {
            throw new Error("Please enter a movie or TV series title.");
        }

        const encoded = encodeURIComponent(q);
        const payload = await requestJson(`/movies/search?searchType=text&q=${encoded}`);
        const list = extractArray(payload, ["results", "movies", "items", "data"]);
        const normalized = list
            .map(normalizeMovieItem)
            .filter((item) => item.movieId !== null && item.movieId !== undefined);
        return assignSequentialSeasonsForDuplicates(normalized);
    }

    async function fetchEnglishSubtitles(movieId, season, episode) {
        if (movieId === null || movieId === undefined || movieId === "") {
            throw new Error("Invalid title selection.");
        }

        const params = new URLSearchParams();
        params.set("movieId", String(movieId));
        params.set("language", "english");

        const hasSeason = season !== null && season !== undefined && String(season).trim() !== "";
        const hasEpisode = episode !== null && episode !== undefined && String(episode).trim() !== "";

        if (hasSeason) {
            params.set("season", String(season).trim());
        }
        if (hasEpisode) {
            params.set("episode", String(episode).trim());
        }

        const payload = await requestJson(`/subtitles?${params.toString()}`);
        const rawList = extractArray(payload, ["subtitles", "results", "items", "data"]);

        // Enforce English-only strictly on client side as well
        let englishOnly = rawList.filter(isEnglishSubtitle).map(normalizeSubtitleItem)
            .filter((s) => s.subtitleId !== null && s.subtitleId !== undefined);

        // Client-side episode/season narrowing if API returns full-season or mixed items
        if (hasSeason || hasEpisode) {
            const sNum = hasSeason ? parseInt(String(season).trim(), 10) : null;
            const eNum = hasEpisode ? parseInt(String(episode).trim(), 10) : null;

            const filtered = englishOnly.filter((sub) => {
                // If structured season/episode fields exist on item, check them
                if (sub.season !== null && sNum !== null && Number(sub.season) !== sNum) {
                    return false;
                }
                if (sub.episode !== null && eNum !== null && Number(sub.episode) !== eNum) {
                    return false;
                }
                // Also check release name patterns like S01E02 or 1x02 when structured fields are absent
                if (sub.season === null && sub.episode === null && sNum !== null && eNum !== null) {
                    const sPad = String(sNum).padStart(2, "0");
                    const ePad = String(eNum).padStart(2, "0");
                    const rx = new RegExp(`(?:s0?${sNum}e0?${eNum}|s${sPad}e${ePad}|\\b${sNum}x${ePad}\\b)`, "i");
                    const anyEpRx = /(?:s\d{1,2}e\d{1,2}|\b\d{1,2}x\d{2}\b)/i;
                    if (anyEpRx.test(sub.releaseName) && !rx.test(sub.releaseName)) {
                        return false;
                    }
                }
                return true;
            });

            if (filtered.length > 0) {
                englishOnly = filtered;
            }
        }

        return englishOnly;
    }

    async function downloadZipBuffer(subtitleId) {
        const headers = {};

        let response;
        try {
            response = await fetch(`${BASE_URL}/subtitles/${encodeURIComponent(String(subtitleId))}/download`, {
                method: "GET",
                headers
            });
        } catch {
            throw new Error("Download interrupted or blocked by network/CORS permissions.");
        }

        if (!response.ok) {
            throw new Error(mapHttpError(response.status, "Failed to download subtitle ZIP."));
        }

        return await response.arrayBuffer();
    }

    function formatSize(size) {
        if (size === null || size === undefined || size === "") return "";
        const num = Number(size);
        if (!Number.isFinite(num)) return String(size);
        if (num < 1024) return `${num} B`;
        if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
        return `${(num / (1024 * 1024)).toFixed(2)} MB`;
    }

    return {
        PAGE_SIZE,
        searchMovies,
        fetchEnglishSubtitles,
        downloadZipBuffer,
        formatSize
    };
})();
