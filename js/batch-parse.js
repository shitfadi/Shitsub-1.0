/* =========================================================
   SHITSUB - Batch file-name reading
   Finds the show or movie name, year, season, episode and release
   words (WEB-DL, BluRay ...) from an .srt file name, and builds the
   names used in the zip. Settings are in batch-config.js.
   ========================================================= */
const ShitSubBatchParse = (function () {

    const pad = (n) => {
        const v = parseInt(n, 10);
        return Number.isFinite(v) ? (v >= 100 ? String(v) : String(v).padStart(2, "0")) : "";
    };

    const qualitySet = () => {
        const set = {};
        (BATCH_CONFIG.QUALITY_WORDS || []).forEach((w) => { set[String(w).toLowerCase()] = true; });
        return set;
    };

    function clean(text) {
        return String(text || "")
            .replace(/[._]+/g, " ")
            .replace(/\s*[-–—]\s*$/g, "")
            .replace(/^\s*[-–—]\s*/g, "")
            .replace(/\[[^\]]*\]/g, " ")
            .replace(/\(\s*\)/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }

    // Removes quality / release words from the END of a title part
    function stripQuality(text) {
        const q = qualitySet();
        const words = clean(text).split(" ");
        while (words.length) {
            const w = words[words.length - 1].toLowerCase().replace(/[^a-z0-9.\-]/g, "");
            if (!w || q[w] || /^\d{3,4}p$/.test(w) || /^(x|h)\.?26[45]$/.test(w)) words.pop();
            else break;
        }
        return words.join(" ").trim();
    }

    // The words that describe the release, e.g. "1080p WEB-DL"
    function releaseWords(base) {
        const q = qualitySet();
        const found = [];
        String(base || "").split(/[\s._\[\]()]+/).forEach((tok) => {
            const t = tok.toLowerCase();
            if (!t) return;
            if (/^(web-?dl|webrip|blu-?ray|brrip|bdrip|hdrip|hdtv|dvdrip|dvd|cam|hdcam|remux)$/.test(t)) found.push(tok);
            else if (/^(2160p|1080p|720p|480p|4k)$/.test(t)) found.push(tok);
        });
        return found.join(" ");
    }

    function parseName(fileName) {
        const original = String(fileName || "");
        const base = original.replace(/\.(srt|txt)$/i, "");
        const out = {
            file: original, kind: "unknown", show: "", movie: "", year: "",
            season: "", episode: "", release: releaseWords(base)
        };

        // S01E03, s1e3, S01.E03, S01E03E04 (first episode)
        let m = base.match(/(^|[^a-z0-9])s(\d{1,2})[ ._-]?e(\d{1,3})(?:[ ._-]?e\d{1,3})*/i);
        // 1x03
        if (!m) m = base.match(/(^|[^a-z0-9])(\d{1,2})x(\d{2,3})(?![0-9a-z])/i);
        // Season 1 Episode 3
        if (!m) {
            const w = base.match(/season[ ._-]*(\d{1,2})[ ._-]*(?:episode|ep)[ ._-]*(\d{1,3})/i);
            if (w) m = { index: w.index - 1, 0: w[0], 2: w[1], 3: w[2], isW: true };
        }

        if (m) {
            const at = m.isW ? Math.max(0, m.index + 1) : m.index + (m[1] ? m[1].length : 0);
            out.kind = "episode";
            out.season = String(parseInt(m[2], 10));
            out.episode = String(parseInt(m[3], 10));
            let show = stripQuality(base.slice(0, at));
            show = show.replace(/\s*\(?\b(19|20)\d{2}\)?\s*$/, "").trim();
            out.show = show;
            return out;
        }

        // "Episode 5" / "Ep 5" / "E05" alone (season unknown)
        const alone = base.match(/(^|[^a-z0-9])(?:episode|ep|e)[ ._-]*(\d{1,3})(?![0-9a-z])/i);
        if (alone) {
            out.kind = "episode";
            out.episode = String(parseInt(alone[2], 10));
            out.show = stripQuality(base.slice(0, alone.index + (alone[1] ? alone[1].length : 0)));
            return out;
        }

        // Movie: title then a year
        const y = base.match(/^(.*?)[\s._(\[-]+((?:19|20)\d{2})(?![0-9])/);
        if (y && clean(y[1])) {
            out.kind = "movie";
            out.movie = clean(y[1]);
            out.year = y[2];
            return out;
        }

        const t = stripQuality(base);
        if (t) {
            out.kind = "movie";
            out.movie = t;
        }
        return out;
    }

    function fill(template, vars) {
        return String(template).replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? "" : vars[k]))
            .replace(/\s+/g, " ").trim();
    }

    function today() {
        const d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }

    function episodeFileName(show, season, episode) {
        return ShitSubZip.safeName(fill(BATCH_CONFIG.FILE_NAME_EPISODE, {
            show: show || "Show", season: pad(season) || "00", episode: pad(episode) || "00"
        })) + ".srt";
    }

    function movieFileName(movie, year) {
        const title = movie ? movie + (year ? " (" + year + ")" : "") : "Movie";
        return ShitSubZip.safeName(fill(BATCH_CONFIG.FILE_NAME_MOVIE, { movie: title })) + ".srt";
    }

    function zipName(kind, show, season) {
        const tpl = kind === "movies" ? BATCH_CONFIG.ZIP_NAME_MOVIES : BATCH_CONFIG.ZIP_NAME;
        return ShitSubZip.safeName(fill(tpl, {
            show: show || "Show", season: pad(season) || "00", date: today()
        })) + ".zip";
    }

    // Episodes first by season then episode; movies by title
    function sortItems(items) {
        return items.slice().sort((a, b) => {
            const sa = parseInt(a.season, 10) || 0, sb = parseInt(b.season, 10) || 0;
            if (sa !== sb) return sa - sb;
            const ea = parseInt(a.episode, 10) || 0, eb = parseInt(b.episode, 10) || 0;
            if (ea !== eb) return ea - eb;
            return String(a.movie || a.file).localeCompare(String(b.movie || b.file));
        });
    }

    // Marks later files that claim the same season + episode (or movie + year)
    function markDuplicates(items) {
        const seen = {};
        items.forEach((it) => {
            it.duplicateOf = "";
            if (!it.on) return;
            const key = it.kind === "movie"
                ? "m|" + String(it.movie).toLowerCase() + "|" + it.year
                : "e|" + (parseInt(it.season, 10) || 0) + "|" + (parseInt(it.episode, 10) || 0);
            if (it.kind === "episode" && !it.episode) return;
            if (seen[key]) { it.duplicateOf = seen[key]; }
            else seen[key] = it.file;
        });
        return items;
    }

    // The seasons found among the selected episodes
    function seasonsOf(items) {
        const set = {};
        items.forEach((it) => {
            if (it.on && it.kind === "episode" && it.season !== "") set[parseInt(it.season, 10)] = true;
        });
        return Object.keys(set).map(Number).sort((a, b) => a - b);
    }

    // The most common show name (used as the batch default)
    function commonShow(items) {
        const count = {};
        items.forEach((it) => {
            if (it.kind === "episode" && it.show) {
                const k = it.show.toLowerCase();
                count[k] = count[k] || { n: 0, name: it.show };
                count[k].n++;
            }
        });
        let best = null;
        Object.keys(count).forEach((k) => { if (!best || count[k].n > best.n) best = count[k]; });
        return best ? best.name : "";
    }

    return { parseName, pad, episodeFileName, movieFileName, zipName, sortItems, markDuplicates, seasonsOf, commonShow, fill, today };
})();
