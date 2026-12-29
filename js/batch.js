/* =========================================================
   SHITSUB - Batch translation
   Translate many subtitle files in one go: a season of a TV show,
   or several movies. Pick files, check the list, start. Finished
   files go into one zip and into History (batches).
   Settings (limits, names, estimate) are in batch-config.js.
   Key slots are in keys.js. History is in batch-history.js.
   ========================================================= */
window.ShitSubBatch = (function () {

    if (typeof BATCH_CONFIG === "undefined" || !BATCH_CONFIG.ENABLED) return {};

    const P = ShitSubBatchParse;
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

    // ---------------- state ----------------
    const S = {
        phase: "pick",          // pick | review | running | done
        type: "series",         // series | movies
        items: [],
        show: "", imdb: "", imdbNote: "",
        batchId: "", startedAt: 0, estimateMid: 0, finishedAt: 0,
        cancelled: false, note: "", error: "", expanded: "", toast: "",
        historyId: "", seasonNote: "", readingCount: 0, searching: false, doneAnimated: false
    };
    let card = null, renderTimer = 0, wakeLock = null, savedTitle = "";

    // ---------------- limits ----------------
    function keys() { return Math.max(1, Math.min(4, (window.ShitSubKeys && ShitSubKeys.activeCount) ? ShitSubKeys.activeCount() : 1)); }
    const maxFiles = () => BATCH_CONFIG.MAX_FILES_BY_KEYS[keys() - 1] || 10;
    const filesAtOnce = () => BATCH_CONFIG.FILES_AT_ONCE_BY_KEYS[keys() - 1] || 1;
    const ticked = () => S.items.filter((i) => i.on);

    function remember() {
        try { localStorage.setItem(BATCH_CONFIG.STORAGE.LAST_CHOICES, JSON.stringify({ type: S.type })); } catch { }
    }
    function recall() {
        try {
            const v = JSON.parse(localStorage.getItem(BATCH_CONFIG.STORAGE.LAST_CHOICES) || "{}");
            if (v.type === "movies" || v.type === "series") S.type = v.type;
        } catch { }
    }

    // ---------------- mode switch (Single / Batch) ----------------
    function setMode(mode) {
        const app = document.querySelector(".app");
        if (!app) return;
        if (mode === "batch" && window.Translator && Translator.isTranslating) { toast("Wait for the current translation to finish."); return; }
        if (mode === "single" && S.phase === "running") { toast("A batch is running. Cancel it first."); return; }
        app.classList.toggle("batch-mode", mode === "batch");
        const a = $("modeSingleBtn"), b = $("modeBatchBtn");
        if (a && b) {
            a.classList.toggle("active", mode !== "batch"); a.setAttribute("aria-selected", String(mode !== "batch"));
            b.classList.toggle("active", mode === "batch"); b.setAttribute("aria-selected", String(mode === "batch"));
        }
        try { localStorage.setItem(BATCH_CONFIG.STORAGE.MODE, mode); } catch { }
        if (mode === "batch") render();
    }

    let toastTimer = 0;
    function toast(text) {
        S.toast = text; render();
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { S.toast = ""; render(); }, 3500);
    }

    // ---------------- adding files ----------------
    async function addFiles(fileList) {
        const files = Array.from(fileList || []).filter((f) => /\.(srt|txt)$/i.test(f.name));
        if (!files.length) { S.error = "Please choose .srt subtitle files."; render(); return; }
        S.error = "";
        S.readingCount = files.length; render();
        const fresh = [];
        for (const f of files) {
            let text = "";
            try { text = await f.text(); } catch { }
            const subs = text ? SRTParser.parse(text) : [];
            const info = P.parseName(f.name);
            fresh.push(Object.assign(info, {
                id: uid(), text, lines: subs.length, on: subs.length > 0,
                status: "queued", progress: 0, outputText: "", err: "", imdb: "",
                bad: subs.length === 0 ? "No subtitles found in this file" : ""
            }));
        }
        S.readingCount = 0;
        // The same file chosen twice is added once
        const known = {};
        S.items.forEach((i) => { known[i.file + "|" + i.lines] = true; });
        fresh.forEach((i) => { if (!known[i.file + "|" + i.lines]) S.items.push(i); });

        if (S.phase === "pick") {
            const eps = S.items.filter((i) => i.kind === "episode").length;
            if (!(S.type === "movies" && eps === 0) ) S.type = eps >= S.items.length / 2 ? "series" : "movies";
        }
        if (!S.show) S.show = P.commonShow(S.items);
        S.phase = "review";
        await analyze(true);
    }

    // Files that came from the SubSource search join the normal review screen
    async function ingest(r) {
        const fresh = r.items.map((it) => {
            const info = P.parseName(it.file);
            return Object.assign(info, it, {
                id: uid(), on: it.lines > 0, status: "queued", progress: 0, outputText: "", err: "",
                imdb: it.imdb || "", bad: it.bad || ""
            });
        });
        S.searching = false; S.error = ""; S.type = r.type;
        const known = {};
        S.items.forEach((i) => { known[i.file + "|" + i.lines] = true; });
        fresh.forEach((i) => { if (!known[i.file + "|" + i.lines]) S.items.push(i); });
        if (r.show && !S.show) S.show = r.show;
        if (r.imdb && !S.imdb) S.imdb = r.imdb;
        S.phase = "review";
        await analyze(true);
        if (r.note) toast(r.note);
    }

    // ---------------- checks: limit, duplicates, already translated ----------------
    async function analyze(first) {
        S.items = P.sortItems(S.items);

        // Series: files without a season use the common season
        if (S.type === "series") {
            const seasons = P.seasonsOf(S.items);
            const main = seasons.length ? seasons[0] : 1;
            S.items.forEach((i) => {
                if (i.kind !== "episode") return;
                if (i.season === "") i.season = String(main);
            });
        }

        // Already translated (in batch History, still kept)
        let past = [];
        try { past = (window.ShitSubBatchHistory && ShitSubBatchHistory.allSync) ? ShitSubBatchHistory.allSync() : []; } catch { }
        S.items.forEach((i) => {
            i.already = "";
            if (S.type === "series" && i.kind === "episode" && i.episode) {
                const hit = past.find((e) => e.kind === "series" &&
                    String(e.show).toLowerCase() === String(S.show || i.show).toLowerCase() &&
                    (e.items || []).some((x) => String(x.season) === String(i.season) && String(x.episode) === String(i.episode)));
                if (hit) i.already = "Already translated";
            }
        });

        if (first) {
            // Duplicates and already-translated files start unticked; extra files over the limit too
            P.markDuplicates(S.items);
            S.items.forEach((i) => { if (i.duplicateOf || i.already || i.bad) i.on = false; });
            let n = 0;
            S.items.forEach((i) => { if (i.on) { n++; if (n > maxFiles()) { i.on = false; i.over = true; } } });
        } else {
            P.markDuplicates(S.items.map((i) => i));
        }
        S.seasonNote = "";
        render();
    }

    function seasonCounts() {
        const c = {};
        S.items.forEach((i) => {
            if (i.kind === "episode" && i.season !== "" && !i.bad) {
                const s = parseInt(i.season, 10);
                c[s] = (c[s] || 0) + 1;
            }
        });
        return c;
    }

    // ---------------- IMDb lookup ----------------
    async function findImdb(title, year, type) {
        try {
            const u = STREMIO_ADDON_URL + "/lookup?title=" + encodeURIComponent(title) +
                "&year=" + encodeURIComponent(year || "") + "&type=" + type;
            const data = await (await fetch(u)).json();
            return data && data.imdb ? String(data.imdb) : "";
        } catch { return ""; }
    }

    // ---------------- running ----------------
    function styleLabel() {
        let label = "None";
        try {
            label = { adult: "18+ Raw", family: "Family Friendly", none: "None" }[selectedPreset] || "Custom";
        } catch { }
        let extra = "";
        try { if (customPrompt && customPrompt.value.trim()) extra = " + your custom prompt"; } catch { }
        return label + extra;
    }

    function check() {
        const list = ticked();
        if (!list.length) return "Tick at least one file.";
        if (list.length > maxFiles()) return `You can translate up to ${maxFiles()} files with ${keys()} key${keys() > 1 ? "s" : ""}. Untick some files.`;
        const hasKey = (window.ShitSubKeys && ShitSubKeys.pool().length > 0) || (typeof getApiKey === "function" && getApiKey());
        if (!hasKey) return "Please enter your Gemini API key first.";
        for (const i of list) {
            if (S.type === "series" && !i.episode) return `Set the episode number for ${i.file}.`;
            if (S.type === "movies" && !String(i.movie || i.show || "").trim()) return `Set the movie name for ${i.file}.`;
        }
        if (S.type === "series" && !String(S.show).trim()) return "Type the show name.";
        if (S.type === "series" && P.seasonsOf(list).length > 1) return "These files are from more than one season. Pick one season above.";
        return "";
    }

    function itemTitle(i) {
        if (i.bad) return "Unreadable file";
        if (S.type === "series") return `S${P.pad(i.season || 0)} E${P.pad(i.episode || 0)}`;
        const name = (i.movie || i.show || i.file);
        return name + (i.year ? " (" + i.year + ")" : "");
    }

    function outName(i) {
        return S.type === "series"
            ? P.episodeFileName(S.show, i.season || "0", i.episode)
            : P.movieFileName(i.movie || i.show, i.year);
    }

    async function persistActive() {
        try {
            await ShitSubBatchStore.put("active", {
                id: "current", batchId: S.batchId, type: S.type, show: S.show, imdb: S.imdb,
                startedAt: S.startedAt, estimateMid: S.estimateMid,
                items: S.items.filter((i) => i.on).map((i) => ({
                    id: i.id, file: i.file, kind: i.kind, show: i.show, movie: i.movie, year: i.year,
                    season: i.season, episode: i.episode, release: i.release, imdb: i.imdb,
                    lines: i.lines, text: i.status === "done" ? "" : i.text, outputText: i.outputText,
                    status: i.status === "done" ? "done" : "queued"
                })),
                savedAt: Date.now()
            });
        } catch { }
    }

    async function start(resuming) {
        const problem = resuming ? "" : check();
        if (problem) { S.error = problem; render(); return; }
        S.error = "";
        S.items = S.items.filter((i) => i.on);
        if (!resuming) {
            S.batchId = uid();
            S.startedAt = Date.now();
            const est = ShitSubEstimate.estimate(S.items.map((i) => i.lines), keys(), filesAtOnce());
            S.estimateMid = est.mid;
            S.items.forEach((i) => { i.status = "queued"; i.progress = 0; i.err = ""; });
        }
        S.cancelled = false;
        S.phase = "running";
        S.note = "Starting…";
        render();
        await persistActive();
        await requestWakeLock();
        await runQueue();
    }

    async function runQueue() {
        const prompt = buildFinalPrompt(selectedPreset, customPrompt.value);
        const apiKey = (typeof getApiKey === "function" ? getApiKey() : "");
        const workers = Math.max(1, Math.min(filesAtOnce(), S.items.length));
        const share = Math.max(1, Math.floor(keys() / workers));
        let abortAll = "";

        GeminiAPI.onStatus = (text) => { S.note = text; scheduleRender(); };

        async function work() {
            while (!S.cancelled && !abortAll) {
                const item = S.items.find((i) => i.status === "queued");
                if (!item) return;
                item.status = "running"; item.progress = 0; item.err = "";
                scheduleRender();
                try {
                    const subs = SRTParser.parse(item.text);
                    if (!subs.length) throw new Error("No subtitles found in this file");
                    const chunks = Translator.createChunks(subs, GeminiAPI.planChunkSize(subs.length, share));
                    const out = await GeminiAPI.translateWithThrottling(
                        chunks, apiKey, prompt,
                        (done, total) => { item.progress = total ? done / total : 0; scheduleRender(); },
                        { noResume: true, keyShare: share, isCancelled: () => S.cancelled }
                    );
                    item.outputText = SRTParser.build(out.flat());
                    item.status = "done"; item.progress = 1; item.text = "";
                    await persistActive();
                } catch (e) {
                    if (e && e.cancelled) { item.status = "queued"; return; }
                    item.status = "failed";
                    item.err = String((e && e.message) || e).replace(/^Chunk \d+ failed: /, "").slice(0, 160);
                    if (/used up|No working Gemini API key/i.test(item.err)) abortAll = item.err;
                }
                scheduleRender();
            }
        }

        await Promise.all(Array.from({ length: workers }, work));

        try { GeminiAPI.reset(); } catch { }
        GeminiAPI.onStatus = null;
        await releaseWakeLock();

        if (S.cancelled) {
            S.phase = "done"; S.finishedAt = Date.now(); S.doneAnimated = false;
            S.items.forEach((i) => { if (i.status === "queued" || i.status === "running") i.status = "stopped"; });
            await finish(true);
            return;
        }
        if (abortAll) {
            S.items.forEach((i) => { if (i.status === "queued") { i.status = "failed"; i.err = "Not started: " + abortAll; } });
        }
        S.phase = "done"; S.finishedAt = Date.now(); S.doneAnimated = false;
        await finish(false);
    }

    // Save the finished files to History (batches) and tell the person
    async function finish(cancelled) {
        const done = S.items.filter((i) => i.status === "done");
        if (done.length) {
            const entry = {
                id: S.historyId || ("b" + uid()), kind: S.type, show: S.show, season: "", imdb: S.imdb,
                ts: Date.now(),
                items: done.map((i) => ({
                    id: i.id, name: outName(i), file: i.file, show: S.type === "series" ? S.show : (i.movie || i.show),
                    movie: i.movie || i.show || "", year: i.year, season: i.season, episode: i.episode,
                    release: i.release, imdb: S.type === "movies" ? i.imdb : S.imdb, lines: i.lines,
                    srt: i.outputText, pubs: []
                }))
            };
            const seasons = P.seasonsOf(done.map((i) => Object.assign({ on: true }, i)));
            entry.season = seasons.length === 1 ? String(seasons[0]) : "";
            S.historyId = entry.id;
            try { await ShitSubBatchStore.put("history", entry); } catch { }
            if (window.ShitSubBatchHistory) await ShitSubBatchHistory.reload();
        }
        try { await ShitSubBatchStore.del("active", "current"); } catch { }
        if (!cancelled && done.length) {
            ShitSubEstimate.remember(S.estimateMid, (S.finishedAt - S.startedAt) / 1000);
            signalDone();
        }
        render();
    }

    function signalDone() {
        if (document.visibilityState === "visible") return;
        savedTitle = savedTitle || document.title;
        document.title = "✅ ShitSub done";
    }
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            if (savedTitle) { document.title = savedTitle; savedTitle = ""; }
            if (S.phase === "running") requestWakeLock();
        }
    });

    async function requestWakeLock() {
        try { if (navigator.wakeLock && !wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => { wakeLock = null; }); } } catch { wakeLock = null; }
    }
    async function releaseWakeLock() {
        try { if (wakeLock) await wakeLock.release(); } catch { }
        wakeLock = null;
    }

    function cancel() {
        if (!window.confirm("Stop this batch? Files already finished are kept.")) return;
        S.cancelled = true; S.note = "Stopping after the current step…"; render();
    }

    function retryFailed() {
        const failed = S.items.filter((i) => i.status === "failed" || i.status === "stopped");
        if (!failed.length) return;
        failed.forEach((i) => { i.status = "queued"; i.err = ""; i.progress = 0; });
        // Their source text may have been dropped when saved; re-read is not needed in this session
        S.phase = "running"; S.cancelled = false; S.startedAt = S.startedAt || Date.now();
        render();
        persistActive();
        requestWakeLock().then(runQueue);
    }

    // ---------------- resume banner ----------------
    async function checkResume() {
        let active = null;
        try { active = await ShitSubBatchStore.get("active", "current"); } catch { }
        const box = $("batchResume");
        if (!box) return;
        if (!active || !active.items || !active.items.length || S.phase === "running") { box.hidden = true; return; }
        // Older than a day: drop it
        if (Date.now() - (active.savedAt || 0) > 24 * 3600 * 1000) { try { await ShitSubBatchStore.del("active", "current"); } catch { } box.hidden = true; return; }
        const done = active.items.filter((i) => i.status === "done").length;
        const title = active.type === "series" ? `${active.show || "Series"}` : "Movies";
        box.hidden = false;
        box.innerHTML = `
            <div class="batch-resume-text">
                <div class="batch-resume-title">Resume your ${esc(title)} batch</div>
                <div class="batch-resume-sub">${done} of ${active.items.length} done</div>
            </div>
            <div class="batch-resume-actions">
                <button type="button" class="subsource-mini-btn primary-pill" data-resume="go">Resume</button>
                <button type="button" class="subsource-mini-btn" data-resume="drop">Discard</button>
            </div>`;
        box.onclick = async (ev) => {
            const t = ev.target.closest("[data-resume]");
            if (!t) return;
            if (t.dataset.resume === "drop") {
                if (!window.confirm("Discard this unfinished batch?")) return;
                await ShitSubBatchStore.del("active", "current"); box.hidden = true; return;
            }
            S.type = active.type; S.show = active.show; S.imdb = active.imdb || "";
            S.batchId = active.batchId; S.startedAt = Date.now(); S.estimateMid = active.estimateMid || 0;
            S.items = active.items.map((i) => Object.assign({}, i, { on: true, progress: i.status === "done" ? 1 : 0, err: "" }));
            S.historyId = "";
            box.hidden = true;
            setMode("batch");
            await start(true);
        };
    }

    // ---------------- rendering ----------------
    function scheduleRender() {
        if (renderTimer) return;
        renderTimer = setTimeout(() => { renderTimer = 0; render(); }, 250);
    }

    function chip(i) {
        if (i.bad) return `<span class="batch-chip bad">No lines</span>`;
        if (i.status === "running") return `<span class="batch-chip wait">${Math.round((i.progress || 0) * 100)}%</span>`;
        if (i.status === "done") return `<span class="batch-chip ok">Done</span>`;
        if (i.status === "failed") return `<span class="batch-chip bad">Failed</span>`;
        if (i.status === "stopped") return `<span class="batch-chip">Stopped</span>`;
        if (S.phase === "running") return `<span class="batch-chip">Waiting</span>`;
        return "";
    }

    function rowHtml(i) {
        const review = S.phase === "review";
        const notes = [];
        if (i.duplicateOf && i.on === false) notes.push("Duplicate");
        else if (i.duplicateOf) notes.push("Duplicate of another file");
        if (i.already) notes.push(i.already);
        if (i.over) notes.push("Over the limit");
        if (i.err) notes.push(i.err);
        if (review && i.on && S.type === "series" && !i.episode) notes.push("Set episode");
        const open = review && S.expanded === i.id;
        const bar = S.phase === "running" && i.status === "running"
            ? `<div class="batch-mini"><span style="width:${Math.round((i.progress || 0) * 100)}%"></span></div>` : "";
        return `
        <div class="batch-row${i.on || !review ? "" : " is-off"}${notes.length ? " has-note" : ""}" data-id="${esc(i.id)}">
            ${review ? `<button type="button" class="batch-tick${i.on ? " on" : ""}" data-act="tick" aria-pressed="${i.on}" aria-label="Include this file"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>` : ""}
            <div class="batch-row-main"${review ? ' data-act="expand"' : ""}>
                <div class="batch-row-title">${esc(itemTitle(i))}</div>
                <div class="batch-row-sub">${esc(i.file)} · ${i.lines} lines</div>
                ${notes.length ? `<div class="batch-row-note">${esc(notes.join(" · "))}</div>` : ""}
                ${bar}
            </div>
            ${chip(i)}
        </div>
        ${open ? editorHtml(i) : ""}`;
    }

    function editorHtml(i) {
        if (S.type === "series") {
            return `
            <div class="batch-editor" data-id="${esc(i.id)}">
                <div class="batch-grid">
                    <div><label class="stremio-label">Season</label><input type="number" min="0" inputmode="numeric" data-f="season" value="${esc(i.season)}"></div>
                    <div><label class="stremio-label">Episode</label><input type="number" min="1" inputmode="numeric" data-f="episode" value="${esc(i.episode)}"></div>
                </div>
            </div>`;
        }
        return `
            <div class="batch-editor" data-id="${esc(i.id)}">
                <label class="stremio-label">Movie name</label>
                <input type="text" data-f="movie" value="${esc(i.movie || i.show)}" autocomplete="off">
                <div class="batch-grid">
                    <div><label class="stremio-label">Year</label><input type="number" inputmode="numeric" data-f="year" value="${esc(i.year)}"></div>
                    <div><label class="stremio-label">IMDb ID (for publishing)</label><input type="text" data-f="imdb" value="${esc(i.imdb)}" placeholder="tt1234567" autocapitalize="off" spellcheck="false"></div>
                </div>
                <button type="button" class="subsource-mini-btn" data-act="find" data-id="${esc(i.id)}">Find IMDb ID</button>
            </div>`;
    }

    function pickHtml() {
        if (S.searching && window.ShitSubBatchSearch) return ShitSubBatchSearch.html();
        return `
        <div class="section-title">Batch translation</div>
        <p class="batch-hint">Translate a whole season or several movies at once. Choose your English subtitle files.</p>
        <button type="button" class="batch-drop" data-act="pick-files">
            <span class="batch-drop-title">Choose SRT files</span>
            <span class="batch-drop-sub">Up to ${maxFiles()} files with ${keys()} key${keys() > 1 ? "s" : ""}</span>
        </button>
        <input id="batchFiles" class="batch-file-input" type="file" multiple accept=".srt,.txt,text/plain,application/x-subrip">
        ${window.ShitSubBatchSearch && BATCH_CONFIG.SUBSOURCE_SEARCH !== false ? `<button type="button" class="secondary-btn batch-wide" data-act="ss-start">Search SubSource</button>` : ""}
        ${S.readingCount ? `<div class="batch-hint">Reading ${S.readingCount} files…</div>` : ""}
        ${S.error ? `<div class="error">${esc(S.error)}</div>` : ""}`;
    }

    function reviewHtml() {
        const on = ticked();
        const counts = seasonCounts();
        const seasonKeys = Object.keys(counts);
        const est = ShitSubEstimate.estimate(on.map((i) => i.lines), keys(), filesAtOnce());
        const left = (window.ShitSubKeys && ShitSubKeys.leftToday) ? ShitSubKeys.leftToday() : null;
        const lowLeft = left !== null && est.requests > left;
        const multiSeason = S.type === "series" && seasonKeys.length > 1;
        return `
        <div class="batch-head">
            <div class="section-title">Check your files</div>
            <button type="button" class="subsource-mini-btn" data-act="reset">Start over</button>
        </div>
        <div class="source-mode-group batch-type" role="tablist" aria-label="Batch type">
            <button type="button" class="source-mode-btn${S.type === "series" ? " active" : ""}" data-act="type" data-type="series"><span class="preset-name">TV show</span><span class="preset-sub">One show, one season</span></button>
            <button type="button" class="source-mode-btn${S.type === "movies" ? " active" : ""}" data-act="type" data-type="movies"><span class="preset-name">Movies</span><span class="preset-sub">Several movies</span></button>
        </div>
        ${S.type === "series" ? `
            <label class="stremio-label" for="batchShow">Show name</label>
            <input id="batchShow" type="text" value="${esc(S.show)}" placeholder="Game of Thrones" autocomplete="off">
            <label class="stremio-label" for="batchImdb">IMDb ID (needed only to publish)</label>
            <div class="batch-inline">
                <input id="batchImdb" type="text" value="${esc(S.imdb)}" placeholder="tt0944947" autocapitalize="off" spellcheck="false">
                <button type="button" class="subsource-mini-btn" data-act="findShow">Find</button>
            </div>
            ${S.imdbNote ? `<div class="batch-hint">${esc(S.imdbNote)}</div>` : ""}` : ""}
        ${multiSeason ? `
            <div class="batch-warn">
                <div>These files are from more than one season. A batch is saved as one season, so pick one to translate now.</div>
                <div class="batch-season-chips">${seasonKeys.map((k) => `<button type="button" class="subsource-mini-btn" data-act="season" data-season="${k}">Season ${k} (${counts[k]})</button>`).join("")}</div>
            </div>` : ""}
        <div class="batch-count">
            <span><strong>${on.length}</strong> of ${S.items.length} selected · limit ${maxFiles()}</span>
            <span class="batch-count-actions">
                <button type="button" class="batch-link" data-act="all">Select all</button>
                <button type="button" class="batch-link" data-act="none">Clear</button>
                <label class="batch-link" for="batchMore">Add more</label>
            </span>
        </div>
        <input id="batchMore" class="batch-file-input" type="file" multiple accept=".srt,.txt,text/plain,application/x-subrip">
        <div class="batch-list">${S.items.map(rowHtml).join("")}</div>
        <div class="batch-start">
            <div class="batch-start-line"><span>Style</span><strong>${esc(styleLabel())}</strong></div>
            <div class="batch-start-line"><span>Estimated time</span><strong>${on.length ? esc(ShitSubEstimate.range(est)) : "–"}</strong></div>
            <div class="batch-start-line"><span>Requests needed</span><strong>about ${est.requests}${left !== null ? ` · about ${left} left today` : ""}</strong></div>
            ${lowLeft ? `<div class="batch-warn small">Your keys may not have enough requests left today.</div>` : ""}
            <div class="batch-hint">Keep this screen on while it runs. This is an estimate.</div>
            ${S.error ? `<div class="error">${esc(S.error)}</div>` : ""}
            <button type="button" class="secondary-btn translate-btn" data-act="start"${on.length ? "" : " disabled"}>Start translating</button>
        </div>`;
    }

    function overall() {
        const total = S.items.reduce((a, i) => a + i.lines, 0) || 1;
        const done = S.items.reduce((a, i) => a + i.lines * (i.status === "done" ? 1 : (i.progress || 0)), 0);
        return Math.min(1, done / total);
    }

    function runningHtml() {
        const p = overall();
        const elapsed = (Date.now() - S.startedAt) / 1000;
        let leftText = "Estimating…";
        if (p > 0.08 && elapsed > 6) leftText = ShitSubEstimate.left(elapsed * (1 - p) / p);
        else if (S.estimateMid) leftText = ShitSubEstimate.left(S.estimateMid * (1 - p));
        const doneN = S.items.filter((i) => i.status === "done").length;
        return `
        <div class="batch-head">
            <div class="section-title">Translating ${S.items.length} file${S.items.length > 1 ? "s" : ""}</div>
            <button type="button" class="subsource-mini-btn" data-act="cancel">Cancel</button>
        </div>
        <div class="progress-header"><div class="progress-text">${doneN} of ${S.items.length} done · ${esc(leftText)}</div><div class="progress-percent">${Math.round(p * 100)}%</div></div>
        <div class="progress-container"><div class="progress-bar" style="width:${Math.round(p * 100)}%"></div></div>
        <div class="batch-hint">${esc(S.note || "")}</div>
        <div class="batch-hint">Keep this screen on until it finishes.</div>
        <div class="batch-list">${S.items.map(rowHtml).join("")}</div>`;
    }

    const MARK_SVG = '<svg viewBox="0 0 64 64" width="64" height="64" fill="none" aria-hidden="true"><circle class="bd-halo" cx="32" cy="32" r="28"/><circle class="bd-ring" cx="32" cy="32" r="28" pathLength="100"/><path class="bd-tick" d="M20 33.5l8.5 8.5L44.5 24" pathLength="100"/></svg>';
    const WARN_SVG = '<svg viewBox="0 0 64 64" width="64" height="64" fill="none" aria-hidden="true"><circle class="bd-halo" cx="32" cy="32" r="28"/><circle class="bd-ring" cx="32" cy="32" r="28" pathLength="100"/><path class="bd-tick" d="M32 19v16" pathLength="100"/><circle class="bd-dot" cx="32" cy="43.5" r="2.2"/></svg>';

    function doneHtml() {
        const done = S.items.filter((i) => i.status === "done");
        const failed = S.items.filter((i) => i.status === "failed" || i.status === "stopped");
        const secs = Math.max(1, Math.round((S.finishedAt - S.startedAt) / 1000));
        const play = !S.doneAnimated; S.doneAnimated = true;
        const state = !done.length ? "none" : failed.length ? "partial" : "ok";
        const title = state === "ok" ? "Batch complete" : state === "partial" ? "Partly done" : "Nothing finished";
        return `
        <div class="batch-done ${state}${play ? " play" : ""}">
            <div class="batch-done-mark">${state === "ok" ? MARK_SVG : WARN_SVG}</div>
            <div class="result-title batch-done-title">${title}</div>
            <div class="batch-done-stats">
                <span class="batch-stat ok"><strong>${done.length}</strong> translated</span>
                ${failed.length ? `<span class="batch-stat warn"><strong>${failed.length}</strong> not finished</span>` : ""}
                <span class="batch-stat"><strong>${esc(ShitSubEstimate.text(secs))}</strong></span>
            </div>
        </div>
        ${done.length ? `
        <div class="batch-done-actions">
            <button type="button" class="secondary-btn download-btn batch-main-action" data-act="zip">Download zip</button>
            <div class="batch-done-pair">
                <button type="button" class="secondary-btn" data-act="publish">Publish</button>
                <button type="button" class="secondary-btn" data-act="history">History</button>
            </div>
        </div>` : ""}
        ${failed.length ? `<div class="history-group-label">Not finished</div>
        <div class="batch-list">${failed.map(rowHtml).join("")}</div>
        <button type="button" class="secondary-btn batch-wide" data-act="retry">Retry ${failed.length} file${failed.length > 1 ? "s" : ""}</button>` : ""}
        <button type="button" class="batch-link batch-newlink" data-act="reset">Start a new batch</button>`;
    }

    function render() {
        card = card || $("batchCard");
        if (!card) return;
        let html = "";
        if (S.phase === "pick") html = pickHtml();
        else if (S.phase === "review") html = reviewHtml();
        else if (S.phase === "running") html = runningHtml();
        else html = doneHtml();
        if (S.toast) html += `<div class="batch-toast">${esc(S.toast)}</div>`;
        // Never rebuild the card while a field in it is being typed in
        const a = document.activeElement;
        if (a && card.contains(a) && (a.tagName === "INPUT" && a.type !== "file")) return;
        card.innerHTML = html;
    }

    // ---------------- zip ----------------
    function zipBlob() {
        const done = S.items.filter((i) => i.status === "done");
        const sorted = P.sortItems(done);
        return ShitSubZip.build(sorted.map((i) => ({ name: outName(i), text: i.outputText })));
    }
    function downloadBlob(blob, name) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }

    // ---------------- events ----------------
    function onClick(ev) {
        const t = ev.target.closest("[data-act]");
        if (!t) return;
        const act = t.dataset.act;
        if (act === "pick-files") { const f = $("batchFiles"); if (f) f.click(); return; }
        if (act === "ss-start") { S.searching = true; render(); return; }
        if (act.indexOf("ss-") === 0) { if (window.ShitSubBatchSearch) ShitSubBatchSearch.click(t); return; }
        const row = t.closest("[data-id]");
        const item = row ? S.items.find((i) => i.id === row.dataset.id) : null;
        if (act === "tick" && item) {
            if (!item.on && ticked().length >= maxFiles()) { toast(`Limit is ${maxFiles()} files with ${keys()} key${keys() > 1 ? "s" : ""}.`); return; }
            item.on = !item.on; item.over = false; P.markDuplicates(S.items); render();
        }
        else if (act === "expand" && item) { S.expanded = S.expanded === item.id ? "" : item.id; render(); }
        else if (act === "all") {
            let n = ticked().length;
            S.items.forEach((i) => { if (!i.on && !i.bad && n < maxFiles()) { i.on = true; i.over = false; n++; } });
            P.markDuplicates(S.items); render();
        }
        else if (act === "none") { S.items.forEach((i) => { i.on = false; }); render(); }
        else if (act === "type") {
            S.type = t.dataset.type;
            S.items.forEach((i) => { if (S.type === "movies" && !i.movie) i.movie = i.show || ""; });
            remember(); analyze(false);
        }
        else if (act === "season") {
            const s = parseInt(t.dataset.season, 10);
            S.items.forEach((i) => { i.on = i.kind === "episode" && parseInt(i.season, 10) === s && !i.bad && !i.duplicateOf; });
            let n = 0; S.items.forEach((i) => { if (i.on) { n++; if (n > maxFiles()) { i.on = false; i.over = true; } } });
            render();
        }
        else if (act === "findShow") {
            const show = ($("batchShow") || {}).value || S.show;
            S.show = show; S.imdbNote = "Finding…"; render();
            findImdb(show, "", "series").then((id) => {
                if (id) { S.imdb = id; S.imdbNote = "Found " + id + " for " + show + ". Check it is right."; }
                else S.imdbNote = "Could not find it. Please type the IMDb ID.";
                render();
            });
        }
        else if (act === "find" && item) {
            const title = item.movie || item.show;
            findImdb(title, item.year, "movie").then((id) => {
                if (id) { item.imdb = id; toast("Found " + id + ". Check it is right."); } else toast("Could not find it. Please type it.");
                render();
            });
        }
        else if (act === "start") start(false);
        else if (act === "cancel") cancel();
        else if (act === "retry") retryFailed();
        else if (act === "reset") {
            if (S.items.length && S.phase === "review" && !window.confirm("Remove these files from the batch?")) return;
            Object.assign(S, { doneAnimated: false, searching: false, phase: "pick", items: [], show: "", imdb: "", imdbNote: "", error: "", expanded: "", historyId: "", cancelled: false });
            render();
        }
        else if (act === "zip") {
            const seasons = P.seasonsOf(S.items.filter((i) => i.status === "done").map((i) => Object.assign({ on: true }, i)));
            downloadBlob(zipBlob(), P.zipName(S.type === "series" ? "series" : "movies", S.show, seasons[0] || ""));
        }
        else if (act === "publish") {
            if (window.ShitSubBatchHistory) ShitSubBatchHistory.focus(S.historyId, true);
        }
        else if (act === "history") {
            if (window.ShitSubBatchHistory) ShitSubBatchHistory.focus(S.historyId, false);
        }
    }

    function onInput(ev) {
        const t = ev.target;
        if (t.id === "ssQuery" || t.id === "ssCount") { ShitSubBatchSearch.input(t); return; }
        if (t.id === "batchShow") { S.show = t.value; return; }
        if (t.id === "batchImdb") { S.imdb = t.value.trim(); return; }
        if (t.dataset && t.dataset.f) {
            const row = t.closest("[data-id]");
            const item = row && S.items.find((i) => i.id === row.dataset.id);
            if (!item) return;
            item[t.dataset.f] = t.value.trim();
            if (t.dataset.f === "movie") item.show = item.show || "";
            P.markDuplicates(S.items);
        }
    }

    function onChange(ev) {
        const t = ev.target;
        if (t.id === "ssCount") { ShitSubBatchSearch.change(t); return; }
        if (t.id === "batchFiles" || t.id === "batchMore") { addFiles(t.files); t.value = ""; return; }
        if (t.id === "batchShow" || t.id === "batchImdb" || (t.dataset && t.dataset.f)) { analyze(false); }
    }

    // ---------------- start-up ----------------
    function init() {
        card = $("batchCard");
        if (!card) return;
        recall();
        card.addEventListener("click", onClick);
        card.addEventListener("input", onInput);
        card.addEventListener("change", onChange);
        card.addEventListener("keydown", (ev) => { if (window.ShitSubBatchSearch && ev.target.id === "ssQuery") ShitSubBatchSearch.key(ev); });
        const a = $("modeSingleBtn"), b = $("modeBatchBtn");
        if (a) a.addEventListener("click", () => setMode("single"));
        if (b) b.addEventListener("click", () => setMode("batch"));
        document.addEventListener("shitsub:keys-changed", () => { if (S.phase === "pick" || S.phase === "review") render(); });
        let mode = "single";
        try { mode = localStorage.getItem(BATCH_CONFIG.STORAGE.MODE) || "single"; } catch { }
        setMode(mode === "batch" ? "batch" : "single");
        checkResume();
        render();
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();

    return {
        setMode, state: S, downloadBlob, render, ingest, toast,
        maxFiles, keyCount: keys,
        backToPick: () => { S.searching = false; render(); }
    };
})();
