/* =========================================================
   SHITSUB - Batch: search SubSource
   Search a show, pick a season, tick the episodes, and the page
   downloads one English subtitle for each (the best looking release
   is chosen for you; tap an episode to choose another). The files then
   continue to the normal batch review screen.
   Movies: tick several movies in the results and get one subtitle each.
   Uses the same SubSource connection as Single mode (subsource.js).
   ========================================================= */
window.ShitSubBatchSearch = (function () {

    if (typeof BATCH_CONFIG === "undefined" || !BATCH_CONFIG.ENABLED) return {};

    const P = ShitSubBatchParse;
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    // step: search | pick | download
    const Q = {
        step: "search", query: "", results: [], loading: false, error: "",
        ticked: {}, chosen: null, rows: [], packs: [], movieMode: false, epCount: 24, epTick: {}, hintMax: 0,
        note: "", progress: "", expanded: "", busy: false, cancel: false
    };

    const B = () => window.ShitSubBatch;
    const maxFiles = () => B().maxFiles();

    function reset() {
        Object.assign(Q, {
            step: "search", results: [], loading: false, error: "", ticked: {}, chosen: null,
            rows: [], packs: [], movieMode: false, epCount: 24, epTick: {}, hintMax: 0, note: "", progress: "", expanded: "", busy: false, cancel: false
        });
    }

    // SubSource's check (Turnstile) needs a moment between requests, and only one
    // request at a time. Every SubSource call goes through here: one at a time,
    // a short gap after each, and a few tries when it says "access denied".
    let chain = Promise.resolve(), lastAt = 0;
    function guarded(fn) {
        const run = async () => {
            let err;
            for (let a = 0; a < BATCH_CONFIG.SUBSOURCE_TRIES; a++) {
                const wait = BATCH_CONFIG.SUBSOURCE_GAP_MS * (a + 1) - (Date.now() - lastAt);
                if (wait > 0) await sleep(wait);
                try { const r = await fn(); lastAt = Date.now(); return r; }
                catch (e) {
                    lastAt = Date.now(); err = e;
                    if (!/access denied|verification|rate limit|network|timed out|interrupted/i.test(e.message || "")) break;
                }
            }
            throw err;
        };
        const p = chain.then(run, run);
        chain = p.catch(() => { });
        return p;
    }

    // ---------------- helpers ----------------
    function rankSubs(list) {
        return list.slice().sort((a, b) => {
            if (a.hearingImpaired !== b.hearingImpaired) return a.hearingImpaired ? 1 : -1;
            return (b.downloads || 0) - (a.downloads || 0);
        });
    }

    // "S05E015-S05E22" style names are several episodes in one file, not one episode
    function isRange(name) { return /E0*\d+\s*[-–&+]\s*(?:S\d+)?E?0*\d+/i.test(String(name || "")); }

    function epOf(sub, fallbackSeason) {
        let s = sub.season, e = sub.episode;
        if (e === null || e === undefined || e === "") {
            const info = P.parseName(sub.releaseName || "");
            if (info.kind === "episode" && info.episode) { e = info.episode; if (info.season) s = info.season; }
        }
        if (e === null || e === undefined || e === "") return null;
        const sn = (s === null || s === undefined || s === "") ? fallbackSeason : s;
        return { season: parseInt(sn, 10) || 0, episode: parseInt(e, 10) };
    }

    function buildRows(subs, season) {
        const groups = {}, packs = [];
        subs.forEach((sub) => {
            const ep = epOf(sub, season);
            if (!ep || !ep.episode) { packs.push(sub); return; }
            const k = ep.season + "x" + ep.episode;
            (groups[k] = groups[k] || { season: ep.season, episode: ep.episode, subs: [] }).subs.push(sub);
        });
        const rows = Object.keys(groups).map((k) => {
            const g = groups[k];
            return { id: "r" + k, season: g.season, episode: g.episode, subs: rankSubs(g.subs), pick: 0, on: true };
        }).sort((a, b) => a.season - b.season || a.episode - b.episode);
        return { rows, packs: rankSubs(packs) };
    }

    // ---------------- actions ----------------
    async function doSearch() {
        const q = Q.query.trim();
        if (!q) { Q.error = "Type a show or movie name."; B().render(); return; }
        Q.loading = true; Q.error = ""; Q.results = []; Q.ticked = {}; B().render();
        try {
            Q.results = await guarded(() => SubSource.searchMovies(q));
            if (!Q.results.length) Q.error = "Nothing found. Try another spelling.";
        } catch (e) { Q.error = e.message || "Search failed."; }
        Q.loading = false; B().render();
    }

    async function openSeason(movie) {
        Q.chosen = movie; Q.movieMode = false; Q.loading = true; Q.error = ""; B().render();
        try {
            // One quick look at the season: it shows season packs and how many episodes exist.
            // It is not the full list (SubSource only returns some), so episodes are looked up one by one.
            const subs = await guarded(() => SubSource.fetchEnglishSubtitles(movie.movieId, movie.seasonNumber, ""));
            const built = buildRows(subs, movie.seasonNumber);
            Q.packs = built.packs.concat(subs.filter((x) => isRange(x.releaseName) && built.packs.indexOf(x) < 0));
            Q.hintMax = built.rows.reduce((m, r) => Math.max(m, r.episode), 0);
            Q.epCount = Math.max(Q.hintMax, BATCH_CONFIG.SUBSOURCE_DEFAULT_EPISODES || 24);
            Q.epTick = {}; Q.rows = [];
            Q.step = "eps";
        } catch (e) { Q.error = e.message || "Could not load the season."; }
        Q.loading = false; B().render();
    }

    async function findEpisodes() {
        const nums = Object.keys(Q.epTick).filter((k) => Q.epTick[k]).map(Number).sort((a, b) => a - b);
        if (!nums.length) return;
        Q.busy = true; Q.cancel = false; Q.error = ""; Q.rows = []; Q.step = "find"; B().render();
        const season = Q.chosen.seasonNumber;
        for (let i = 0; i < nums.length; i++) {
            if (Q.cancel) break;
            const ep = nums[i];
            Q.progress = `Finding E${P.pad(ep)} · ${i + 1} of ${nums.length}`; B().render();
            const row = { id: "r" + season + "x" + ep, season, episode: ep, subs: [], pick: 0, on: false };
            try {
                let subs = await guarded(() => SubSource.fetchEnglishSubtitles(Q.chosen.movieId, season, ep));
                const single = subs.filter((x) => !isRange(x.releaseName));
                if (single.length) subs = single;
                // Prefer releases whose own name says this episode
                const exact = subs.filter((x) => { const n = epOf(x, season); return n && n.episode === ep; });
                if (exact.length) subs = exact;
                row.subs = rankSubs(subs); row.on = row.subs.length > 0; row.none = !row.subs.length;
            } catch (e) { row.none = true; row.err = e.message || "Failed"; }
            Q.rows.push(row);
        }
        Q.busy = false; Q.progress = "";
        if (!Q.rows.length) { Q.step = "eps"; Q.error = "Stopped."; }
        else { Q.step = "pick"; if (!Q.rows.some((r) => r.subs.length)) Q.error = "No English subtitles found for those episodes."; }
        B().render();
    }

    async function openMovies() {
        const picked = Q.results.filter((m) => Q.ticked[m.movieId]);
        if (!picked.length) return;
        Q.movieMode = true; Q.loading = true; Q.error = ""; Q.rows = []; Q.packs = []; Q.chosen = null; B().render();
        for (let i = 0; i < picked.length; i++) {
            const m = picked[i];
            Q.progress = `Finding subtitles ${i + 1} of ${picked.length}…`; B().render();
            try {
                const subs = rankSubs(await guarded(() => SubSource.fetchEnglishSubtitles(m.movieId, "", "")));
                if (subs.length) Q.rows.push({ id: "m" + m.movieId, movie: m, subs, pick: 0, on: true });
                else Q.rows.push({ id: "m" + m.movieId, movie: m, subs: [], pick: 0, on: false, none: true });
            } catch (e) {
                Q.rows.push({ id: "m" + m.movieId, movie: m, subs: [], pick: 0, on: false, none: true, err: e.message });
            }
        }
        Q.progress = ""; Q.step = "pick"; Q.loading = false; B().render();
    }

    // Download one subtitle zip and return the .srt that fits best
    async function fetchSrt(sub, wantEpisode) {
        let lastErr = null;
        for (let attempt = 0; attempt < 1; attempt++) {
            try {
                const buf = await guarded(() => SubSource.downloadZipBuffer(sub.subtitleId));
                const entries = await ZipReader.extractSrtFiles(buf);
                let pick = entries[0];
                if (entries.length > 1) {
                    const hit = wantEpisode ? entries.find((e) => {
                        const i = P.parseName(e.name); return i.episode && parseInt(i.episode, 10) === wantEpisode;
                    }) : null;
                    pick = hit || entries.slice().sort((a, b) => b.size - a.size)[0];
                }
                return { entries, entry: pick };
            } catch (e) {
                lastErr = e;
                if (/rate limit/i.test(e.message || "")) await sleep(3500); else if (attempt === 0) await sleep(800);
            }
        }
        throw lastErr || new Error("Download failed");
    }

    async function toItem(entry, base) {
        const file = new File([entry.bytes], entry.name, { type: "application/x-subrip" });
        const text = await file.text();
        const subs = SRTParser.parse(text);
        return Object.assign({
            file: entry.name, text, lines: subs.length, bad: subs.length ? "" : "No subtitles found in this file"
        }, base);
    }

    async function downloadSelected() {
        const picked = Q.rows.filter((r) => r.on && r.subs.length);
        if (!picked.length) return;
        Q.step = "download"; Q.busy = true; Q.cancel = false; Q.error = ""; B().render();
        const stopped = () => Q.cancel;
        const items = [], failed = [];
        for (let i = 0; i < picked.length; i++) {
            if (Q.cancel) break;
            const r = picked[i], sub = r.subs[r.pick];
            const label = Q.movieMode ? r.movie.title : "E" + P.pad(r.episode);
            Q.progress = `Downloading ${i + 1} of ${picked.length} · ${label}`; B().render();
            try {
                const got = await fetchSrt(sub, Q.movieMode ? 0 : r.episode);
                const rel = P.parseName(sub.releaseName || got.entry.name).release;
                if (Q.movieMode) {
                    items.push(await toItem(got.entry, {
                        kind: "movie", show: "", movie: r.movie.title, year: r.movie.year, season: "", episode: "",
                        release: rel, imdb: r.movie.imdbId || ""
                    }));
                } else {
                    items.push(await toItem(got.entry, {
                        kind: "episode", show: Q.chosen.title, movie: "", year: "", season: String(r.season || Q.chosen.seasonNumber || ""),
                        episode: String(r.episode), release: rel, imdb: ""
                    }));
                }
            } catch (e) { failed.push(label + ": " + (e.message || "failed")); }
        }
        Q.busy = false; Q.progress = "";
        if (!items.length) {
            Q.step = "pick"; Q.error = Q.cancel ? "Stopped." : ("Nothing was downloaded. " + failed.join(" · ")); B().render(); return;
        }
        const showName = Q.chosen ? Q.chosen.title : "", showImdb = Q.chosen ? (Q.chosen.imdbId || "") : "";
        const note = failed.length ? `${failed.length} episode${failed.length > 1 ? "s" : ""} could not be downloaded (${failed.slice(0, 3).join(" · ")}). Add them with Choose files.` : "";
        reset();
        B().ingest({
            type: items[0].kind === "movie" ? "movies" : "series",
            show: showName, imdb: showImdb, items, note
        });
    }

    async function usePack(sub) {
        Q.step = "download"; Q.busy = true; Q.error = ""; Q.progress = "Downloading season pack…"; B().render();
        try {
            const got = await fetchSrt(sub, 0);
            const items = [];
            for (const entry of got.entries) {
                const info = P.parseName(entry.name);
                items.push(await toItem(entry, {
                    kind: "episode", show: Q.chosen.title, movie: "", year: "",
                    season: info.season || String(Q.chosen.seasonNumber || ""), episode: info.episode || "",
                    release: info.release, imdb: ""
                }));
            }
            const show = Q.chosen.title, imdb = Q.chosen.imdbId || "";
            reset();
            B().ingest({ type: "series", show, imdb, items, note: `${items.length} files from the season pack.` });
        } catch (e) {
            Q.busy = false; Q.step = "pick"; Q.progress = ""; Q.error = e.message || "Could not use the season pack."; B().render();
        }
    }

    // ---------------- rendering ----------------
    function resultCard(m) {
        const series = m.isSeries;
        const on = !!Q.ticked[m.movieId];
        return `
        <div class="batch-row" data-sid="${esc(m.movieId)}">
            ${series ? "" : `<button type="button" class="batch-tick${on ? " on" : ""}" data-act="ss-tick" aria-pressed="${on}"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>`}
            <div class="batch-row-main" data-act="${series ? "ss-open" : "ss-tick"}">
                <div class="batch-row-title">${esc(m.title)}${m.year ? " (" + esc(m.year) + ")" : ""}</div>
                <div class="batch-row-sub">${esc(m.typeLabel)}${m.subCount ? " · " + m.subCount + " subtitles" : ""}</div>
            </div>
            ${series ? `<span class="batch-chip">Open ›</span>` : ""}
        </div>`;
    }

    function searchHtml() {
        const ticked = Object.keys(Q.ticked).filter((k) => Q.ticked[k]).length;
        return `
        <div class="batch-head">
            <div class="section-title">Search SubSource</div>
            <button type="button" class="subsource-mini-btn" data-act="ss-back">Back</button>
        </div>
        <p class="batch-hint">Find a show to translate a whole season, or tick several movies.</p>
        <div class="batch-inline">
            <input id="ssQuery" type="text" value="${esc(Q.query)}" placeholder="Show or movie name" autocomplete="off" autocapitalize="off" enterkeyhint="search">
            <button type="button" class="subsource-mini-btn primary-pill" data-act="ss-search">Search</button>
        </div>
        ${Q.loading ? `<div class="batch-hint">${esc(Q.progress || "Searching…")}</div>` : ""}
        ${Q.error ? `<div class="error">${esc(Q.error)}</div>` : ""}
        ${Q.results.length ? `<div class="batch-list">${Q.results.map(resultCard).join("")}</div>` : ""}
        ${ticked ? `<button type="button" class="secondary-btn translate-btn batch-wide" data-act="ss-movies"${Q.loading ? " disabled" : ""}>Continue with ${ticked} movie${ticked > 1 ? "s" : ""}</button>` : ""}`;
    }

    function subOption(sub, i, row) {
        const on = row.pick === i;
        return `<button type="button" class="ss-sub${on ? " on" : ""}" data-act="ss-sub" data-i="${i}">
            <span class="ss-sub-name">${esc(sub.releaseName)}</span>
            <span class="ss-sub-meta">${sub.downloads != null ? sub.downloads + " downloads" : ""}${sub.hearingImpaired ? " · hearing impaired" : ""}</span>
        </button>`;
    }

    function rowHtml(r) {
        const open = Q.expanded === r.id;
        const title = Q.movieMode ? esc(r.movie.title) + (r.movie.year ? " (" + esc(r.movie.year) + ")" : "") : "E" + P.pad(r.episode);
        const sub = r.none ? (r.err ? esc(r.err) : "No English subtitle found")
            : esc(r.subs[r.pick].releaseName);
        return `
        <div class="batch-row${r.on ? "" : " is-off"}" data-rid="${esc(r.id)}">
            <button type="button" class="batch-tick${r.on ? " on" : ""}" data-act="ss-rtick" aria-pressed="${r.on}"${r.none ? " disabled" : ""}><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>
            <div class="batch-row-main"${r.none ? "" : ' data-act="ss-expand"'}>
                <div class="batch-row-title">${title}</div>
                <div class="batch-row-sub">${sub}</div>
                ${r.subs.length > 1 ? `<div class="batch-row-sub">${r.subs.length} releases · tap to choose</div>` : ""}
            </div>
        </div>
        ${open ? `<div class="batch-editor ss-subs" data-rid="${esc(r.id)}">${r.subs.map((s, i) => subOption(s, i, r)).join("")}</div>` : ""}`;
    }

    function pickHtml() {
        const on = Q.rows.filter((r) => r.on && r.subs.length).length;
        const title = Q.movieMode ? "Movies" : `${esc(Q.chosen.title)} · ${esc(Q.chosen.typeLabel)}`;
        return `
        <div class="batch-head">
            <div class="section-title">${title}</div>
            <button type="button" class="subsource-mini-btn" data-act="ss-back">Back</button>
        </div>
        <p class="batch-hint">The best looking release is chosen for each ${Q.movieMode ? "movie" : "episode"}. Tap one to choose another.</p>
        ${Q.error ? `<div class="error">${esc(Q.error)}</div>` : ""}
        ${Q.rows.length ? `
        <div class="batch-count">
            <span><strong>${on}</strong> of ${Q.rows.length} selected · limit ${maxFiles()}</span>
            <span class="batch-count-actions">
                <button type="button" class="batch-link" data-act="ss-all">Select all</button>
                <button type="button" class="batch-link" data-act="ss-none">Clear</button>
            </span>
        </div>
        <div class="batch-list">${Q.rows.map(rowHtml).join("")}</div>
        <button type="button" class="secondary-btn translate-btn batch-wide" data-act="ss-download"${on ? "" : " disabled"}>Download ${on} subtitle${on === 1 ? "" : "s"}</button>` : ""}`;
    }

    function epsHtml() {
        const n = Object.keys(Q.epTick).filter((k) => Q.epTick[k]).length;
        let chips = "";
        for (let e = 1; e <= Q.epCount; e++) {
            chips += `<button type="button" class="ss-ep${Q.epTick[e] ? " on" : ""}" data-act="ss-ep" data-ep="${e}" aria-pressed="${!!Q.epTick[e]}">${P.pad(e)}</button>`;
        }
        return `
        <div class="batch-head">
            <div class="section-title">${esc(Q.chosen.title)} · ${esc(Q.chosen.typeLabel)}</div>
            <button type="button" class="subsource-mini-btn" data-act="ss-back">Back</button>
        </div>
        <p class="batch-hint">Choose the episodes you want. ShitSub then looks up the best English subtitle for each one.</p>
        ${Q.error ? `<div class="error">${esc(Q.error)}</div>` : ""}
        <div class="batch-inline">
            <label class="batch-hint" for="ssCount" style="margin:0">Episodes in this season</label>
            <input id="ssCount" type="number" inputmode="numeric" min="1" max="60" value="${Q.epCount}" style="max-width:84px">
        </div>
        <div class="batch-count">
            <span><strong>${n}</strong> selected · limit ${maxFiles()}</span>
            <span class="batch-count-actions">
                <button type="button" class="batch-link" data-act="ss-epall">Select all</button>
                <button type="button" class="batch-link" data-act="ss-epnone">Clear</button>
            </span>
        </div>
        <div class="ss-eps">${chips}</div>
        <button type="button" class="secondary-btn translate-btn batch-wide" data-act="ss-find"${n ? "" : " disabled"}>Find subtitles for ${n} episode${n === 1 ? "" : "s"}</button>
        ${Q.packs.length ? `
        <div class="history-group-label">Season packs</div>
        <div class="batch-list">${Q.packs.slice(0, 5).map((p, i) => `
            <div class="batch-row" data-pack="${i}">
                <div class="batch-row-main"><div class="batch-row-title">Whole season</div><div class="batch-row-sub">${esc(p.releaseName)}</div></div>
                <button type="button" class="subsource-mini-btn" data-act="ss-pack">Use</button>
            </div>`).join("")}</div>` : ""}`;
    }

    function findHtml() {
        return `
        <div class="batch-head">
            <div class="section-title">Finding subtitles</div>
            <button type="button" class="subsource-mini-btn" data-act="ss-stop">Stop</button>
        </div>
        <div class="batch-hint">${esc(Q.progress || "Working…")}</div>
        <div class="progress-container"><div class="progress-bar" style="width:100%;opacity:.35"></div></div>`;
    }

    function downloadHtml() {
        return `
        <div class="batch-head">
            <div class="section-title">Getting your subtitles</div>
            <button type="button" class="subsource-mini-btn" data-act="ss-stop">Stop</button>
        </div>
        <div class="batch-hint">${esc(Q.progress || "Working…")}</div>
        <div class="progress-container"><div class="progress-bar" style="width:100%;opacity:.35"></div></div>
        <div class="batch-hint">SubSource may ask for a quick check for each download.</div>`;
    }

    function html() {
        if (Q.step === "pick") return pickHtml();
        if (Q.step === "download") return downloadHtml();
        if (Q.step === "eps") return epsHtml();
        if (Q.step === "find") return findHtml();
        return searchHtml();
    }

    // ---------------- events (called by batch.js) ----------------
    function click(t) {
        const act = t.dataset.act;
        const card = t.closest("[data-sid]");
        const rowEl = t.closest("[data-rid]");
        const row = rowEl ? Q.rows.find((r) => r.id === rowEl.dataset.rid) : null;
        if (act === "ss-search") doSearch();
        else if (act === "ss-back") {
            if (Q.step === "pick" && !Q.movieMode) { Q.step = "eps"; Q.error = ""; B().render(); }
            else if (Q.step === "pick" || Q.step === "eps") { Q.step = "search"; Q.error = ""; Q.rows = []; Q.packs = []; B().render(); }
            else { reset(); B().backToPick(); }
        }
        else if (act === "ss-tick" && card) {
            const id = card.dataset.sid;
            const n = Object.keys(Q.ticked).filter((k) => Q.ticked[k]).length;
            if (!Q.ticked[id] && n >= maxFiles()) { B().toast(`Limit is ${maxFiles()} files with ${B().keyCount()} key${B().keyCount() > 1 ? "s" : ""}.`); return; }
            Q.ticked[id] = !Q.ticked[id]; B().render();
        }
        else if (act === "ss-open" && card) {
            const m = Q.results.find((x) => String(x.movieId) === card.dataset.sid);
            if (m) openSeason(m);
        }
        else if (act === "ss-movies") openMovies();
        else if (act === "ss-rtick" && row) {
            if (!row.on && Q.rows.filter((r) => r.on).length >= maxFiles()) { B().toast(`Limit is ${maxFiles()} files.`); return; }
            row.on = !row.on; B().render();
        }
        else if (act === "ss-expand" && row) { Q.expanded = Q.expanded === row.id ? "" : row.id; B().render(); }
        else if (act === "ss-sub" && row) { row.pick = parseInt(t.dataset.i, 10) || 0; B().render(); }
        else if (act === "ss-all") { let n = 0; Q.rows.forEach((r) => { if (r.subs.length && n < maxFiles()) { r.on = true; n++; } else r.on = false; }); B().render(); }
        else if (act === "ss-none") { Q.rows.forEach((r) => { r.on = false; }); B().render(); }
        else if (act === "ss-download") downloadSelected();
        else if (act === "ss-ep") {
            const e = parseInt(t.dataset.ep, 10);
            const n = Object.keys(Q.epTick).filter((k) => Q.epTick[k]).length;
            if (!Q.epTick[e] && n >= maxFiles()) { B().toast(`Limit is ${maxFiles()} files with ${B().keyCount()} key${B().keyCount() > 1 ? "s" : ""}.`); return; }
            Q.epTick[e] = !Q.epTick[e]; B().render();
        }
        else if (act === "ss-epall") { Q.epTick = {}; for (let e = 1; e <= Q.epCount && e <= maxFiles(); e++) Q.epTick[e] = true; B().render(); }
        else if (act === "ss-epnone") { Q.epTick = {}; B().render(); }
        else if (act === "ss-find") findEpisodes();
        else if (act === "ss-stop") { Q.cancel = true; Q.progress = "Stopping…"; B().render(); }
        else if (act === "ss-pack") {
            const pk = t.closest("[data-pack]");
            const sub = pk ? Q.packs[parseInt(pk.dataset.pack, 10)] : null;
            if (sub) usePack(sub);
        }
    }

    function input(t) {
        if (t.id === "ssQuery") Q.query = t.value;
        if (t.id === "ssCount") { const v = parseInt(t.value, 10); if (v >= 1 && v <= 60) Q.epCount = v; }
    }
    function change(t) { if (t.id === "ssCount") { Q.epTick = Object.fromEntries(Object.entries(Q.epTick).filter(([k]) => +k <= Q.epCount)); B().render(); } }
    function key(ev) { if (ev.target.id === "ssQuery" && ev.key === "Enter") { ev.preventDefault(); Q.query = ev.target.value; ev.target.blur(); doSearch(); } }

    return { html, click, input, change, key, reset, state: Q };
})();
