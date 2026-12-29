/* =========================================================
   SHITSUB - History
   Every translated file is kept on this device for 14 days.
   From here it can be downloaded again or deleted. A file that
   was published to Stremio / CloudStream shows a badge with the
   days it has left, and deleting it also removes it from there.
   ========================================================= */
(function () {
    const KEY = "shitsub.history";
    const PUB_KEY = "shitsub.published"; // written by stremio-publish.js
    const DAYS = 14;
    const DAY_MS = 86400000;
    const MAX = 12;

    let openState = false;
    let busyId = "";
    let note = "";
    let noteBad = false;

    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    function readJson(key) {
        try {
            const v = JSON.parse(localStorage.getItem(key) || "[]");
            return Array.isArray(v) ? v : [];
        } catch { return []; }
    }

    function published() {
        const limit = Date.now() - DAYS * DAY_MS;
        return readJson(PUB_KEY).filter((x) => x && x.code && x.ts > limit);
    }
    function savePublished(list) {
        try { localStorage.setItem(PUB_KEY, JSON.stringify(list.slice(0, 30))); } catch { }
    }

    function save(list) {
        let items = list.slice(0, MAX);
        while (items.length) {
            try { localStorage.setItem(KEY, JSON.stringify(items)); return; }
            catch { items = items.slice(0, -1); } // storage full: drop the oldest
        }
        try { localStorage.removeItem(KEY); } catch { }
    }

    // Live published versions of an entry (still in the add-on)
    function liveOf(entry, pubs) {
        return (entry.pubs || []).map((k) => pubs.find((p) => p.id + "|" + p.slot === k)).filter(Boolean);
    }

    function load() {
        const pubs = published();
        const limit = Date.now() - DAYS * DAY_MS;
        const raw = readJson(KEY).filter((e) => e && e.id && typeof e.srt === "string");
        const keep = raw.filter((e) => e.ts > limit || liveOf(e, pubs).length > 0);
        if (keep.length !== raw.length) save(keep);
        return keep;
    }

    function daysLeft(ts) {
        const left = ts + DAYS * DAY_MS - Date.now();
        return left <= 0 ? 0 : Math.ceil(left / DAY_MS);
    }
    const dayWord = (n) => (n === 1 ? "1 day" : n + " days");

    function whenText(ts) {
        const d = Math.floor((Date.now() - ts) / DAY_MS);
        return d <= 0 ? "Today" : d === 1 ? "Yesterday" : d + " days ago";
    }

    // ---------------- actions ----------------
    function add(name, text, total) {
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        const list = load();
        list.unshift({ id, name: name || "subtitle.srt", srt: text, ts: Date.now(), total: total || 0, pubs: [] });
        save(list);
        api.currentId = id;
        render();
        return id;
    }

    function markPublished(id, slot) {
        if (!api.currentId) return;
        const list = load();
        const e = list.find((x) => x.id === api.currentId);
        if (!e) return;
        const k = id + "|" + slot;
        if (!(e.pubs || []).includes(k)) e.pubs = (e.pubs || []).concat(k);
        save(list);
        render();
    }

    function download(id) {
        const e = load().find((x) => x.id === id);
        if (!e) return;
        if (typeof downloadSrtFile === "function") downloadSrtFile(e.srt, e.name, true);
        setNote("Download started.", false);
    }

    async function del(id) {
        if (busyId) return;
        const list = load();
        const e = list.find((x) => x.id === id);
        if (!e) return;
        const pubs = published();
        const live = liveOf(e, pubs);
        const ask = live.length
            ? "Delete this subtitle? It will also be removed from Stremio and CloudStream."
            : "Delete this subtitle from History?";
        if (!window.confirm(ask)) return;

        busyId = id;
        setNote(live.length ? "Removing from Stremio and CloudStream…" : "Deleting…", false);
        let failed = "";
        for (const p of live) {
            try {
                const res = await fetch(STREMIO_ADDON_URL + "/remove", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id: p.id, slot: p.slot, code: p.code })
                });
                if (res.ok) {
                    savePublished(published().filter((x) => !(x.id === p.id && x.slot === p.slot)));
                } else {
                    const data = await res.json().catch(() => ({}));
                    failed = data.error || "The add-on refused to remove it.";
                }
            } catch { failed = "Could not reach the add-on server."; }
        }
        busyId = "";
        if (failed) {
            setNote(failed + " Nothing was deleted from History.", true);
            document.dispatchEvent(new Event("shitsub:published-changed"));
            return;
        }
        save(load().filter((x) => x.id !== id));
        if (api.currentId === id) api.currentId = "";
        document.dispatchEvent(new Event("shitsub:published-changed"));
        setNote("Deleted.", false);
    }

    function setNote(text, bad) {
        note = text; noteBad = !!bad;
        render();
    }

    // ---------------- UI ----------------
    let card = null;

    function build() {
        if (card) return;
        const anchor = document.getElementById("batchCard") || document.getElementById("customPromptCard") || document.getElementById("geminiApiCard");
        if (!anchor) return;
        card = document.createElement("section");
        card.id = "historyCard";
        card.className = "card history-card";
        anchor.insertAdjacentElement("afterend", card);
        card.addEventListener("click", (ev) => {
            const t = ev.target.closest("[data-act]");
            if (!t) return;
            const a = t.dataset.act;
            if (a === "toggle") { openState = !openState; note = ""; render(); }
            else if (a === "dl") download(t.dataset.id);
            else if (a === "del") del(t.dataset.id);
        });
        document.addEventListener("shitsub:published-changed", render);
        render();
    }

    const CLOCK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
    const PLAY = '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';

    function render() {
        if (!card) return;
        const list = load();
        const pubs = published();
        const batchN = window.ShitSubBatchHistory && ShitSubBatchHistory.count ? ShitSubBatchHistory.count() : 0;
        let html = `
            <button type="button" class="history-head" data-act="toggle" aria-expanded="${openState}">
                <span class="history-icon">${CLOCK}</span>
                <span class="history-title">History</span>
                <span class="history-count">${list.length + batchN}</span>
                <span class="history-chev${openState ? " open" : ""}" aria-hidden="true">›</span>
            </button>`;
        if (openState) {
            html += `<div class="history-body">`;
            html += `<p class="history-hint">Your translations are kept here for ${DAYS} days.</p>`;
            if (note) html += `<div class="history-note${noteBad ? " bad" : ""}">${esc(note)}</div>`;
            html += `<div id="batchHistoryMount" class="history-batches"></div>`;
            if (batchN && list.length) html += `<div class="history-group-label">Single files</div>`;
            if (!list.length && !batchN) {
                html += `<div class="history-empty">Nothing yet. Files you translate will appear here.</div>`;
            }
            for (const e of list) {
                const live = liveOf(e, pubs);
                let sub = esc(whenText(e.ts)) + (e.total ? " · " + e.total + " subtitles" : "");
                let badge = "";
                if (live.length) {
                    const soonest = Math.min(...live.map((p) => daysLeft(p.ts)));
                    badge = `<div class="history-badge">${PLAY}<span>Stremio · CloudStream</span><em>expires in ${dayWord(soonest)}</em></div>`;
                } else {
                    sub += " · kept " + dayWord(daysLeft(e.ts)) + " more";
                }
                html += `
                    <div class="history-row">
                        <div class="history-text">
                            <div class="history-name">${esc(e.name)}</div>
                            <div class="history-sub">${sub}</div>
                            ${badge}
                        </div>
                        <div class="history-actions">
                            <button type="button" class="history-btn" data-act="dl" data-id="${esc(e.id)}"${busyId ? " disabled" : ""}>Download</button>
                            <button type="button" class="history-btn history-del" data-act="del" data-id="${esc(e.id)}"${busyId ? " disabled" : ""}>Delete</button>
                        </div>
                    </div>`;
            }
            html += `</div>`;
        }
        card.innerHTML = html;
        const bm = document.getElementById("batchHistoryMount");
        if (bm && window.ShitSubBatchHistory && ShitSubBatchHistory.mount) ShitSubBatchHistory.mount(bm);
    }

    const api = { currentId: "", add, markPublished, refresh: render, openCard: () => { openState = true; render(); } };
    window.ShitSubHistory = api;

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
    else build();
})();
