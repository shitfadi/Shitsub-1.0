/* =========================================================
   SHITSUB - Batch History
   Finished batches (a season of a show, or several movies) are kept
   for 14 days inside the History card. Open one to see every episode:
   download, publish to Stremio and CloudStream, or delete.
   Published copies are removed from the add-on when deleted here.
   Settings are in batch-config.js.
   ========================================================= */
window.ShitSubBatchHistory = (function () {

    if (typeof BATCH_CONFIG === "undefined" || !BATCH_CONFIG.ENABLED) return {};

    const DAY = 86400000;
    const DAYS = BATCH_CONFIG.HISTORY_DAYS || 14;
    const MAX_VERSIONS = 5;
    const PUB_KEY = "shitsub.published";
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    let list = [];
    let mountEl = null;
    const ui = { open: "", publish: "", busy: "", note: "", bad: false, progress: "", results: [] };

    // ---------- published list shared with the single-file publish form ----------
    function readMine() {
        try { const v = JSON.parse(localStorage.getItem(PUB_KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
    }
    function writeMine(l) { try { localStorage.setItem(PUB_KEY, JSON.stringify(l.slice(0, 80))); } catch { } }

    const alive = (p) => p && p.ts > Date.now() - DAYS * DAY;
    const livePubs = (item) => (item.pubs || []).filter(alive);
    const daysLeft = (ts) => Math.max(0, Math.ceil((ts + DAYS * DAY - Date.now()) / DAY));
    const dayWord = (n) => (n === 1 ? "1 day" : n + " days");

    // ---------- storage ----------
    async function reload() {
        let all = [];
        try { all = await ShitSubBatchStore.all("history"); } catch { }
        const keep = [];
        for (const e of all) {
            const fresh = e.ts > Date.now() - DAYS * DAY;
            const anyLive = (e.items || []).some((i) => livePubs(i).length);
            if (fresh || anyLive) keep.push(e);
            else { try { await ShitSubBatchStore.del("history", e.id); } catch { } }
        }
        keep.sort((a, b) => b.ts - a.ts);
        list = keep.slice(0, BATCH_CONFIG.HISTORY_MAX_BATCHES || 12);
        for (const e of keep.slice(list.length)) { try { await ShitSubBatchStore.del("history", e.id); } catch { } }
        refreshAll();
    }
    function save(entry) { return ShitSubBatchStore.put("history", entry); }

    function refreshAll() {
        if (window.ShitSubHistory && ShitSubHistory.refresh) ShitSubHistory.refresh();
        else render();
    }

    // ---------- helpers ----------
    function entryTitle(e) {
        if (e.kind === "movies") return "Movies · " + e.items.length + " file" + (e.items.length > 1 ? "s" : "");
        return (e.show || "Series") + (e.season ? " · Season " + e.season : "");
    }
    function whenText(ts) {
        const d = Math.floor((Date.now() - ts) / DAY);
        return d <= 0 ? "Today" : d === 1 ? "Yesterday" : d + " days ago";
    }
    function itemLabel(e, i) {
        return e.kind === "movies"
            ? (i.movie || i.file) + (i.year ? " (" + i.year + ")" : "")
            : "E" + ShitSubBatchParse.pad(i.episode || 0) + (e.season === "" ? " · S" + ShitSubBatchParse.pad(i.season || 0) : "");
    }
    const validImdb = (v) => /tt\d{6,10}/i.test(String(v || ""));
    const imdbOf = (e, i) => String((e.kind === "movies" ? i.imdb : e.imdb) || "").match(/tt\d{6,10}/i);

    // ---------- actions ----------
    function zipOf(e) {
        const sorted = ShitSubBatchParse.sortItems(e.items);
        return ShitSubZip.build(sorted.map((i) => ({ name: i.name, text: i.srt })));
    }
    function downloadZip(e) {
        const name = ShitSubBatchParse.zipName(e.kind === "movies" ? "movies" : "series", e.show, e.season);
        ShitSubBatch.downloadBlob(zipOf(e), name);
        setNote("Zip download started.", false);
    }
    function downloadItem(e, i) {
        if (typeof downloadSrtFile === "function") downloadSrtFile(i.srt, i.name, true);
        setNote("Download started.", false);
    }

    async function removeFromAddon(item) {
        for (const p of livePubs(item)) {
            const res = await fetch(STREMIO_ADDON_URL + "/remove", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: p.id, slot: p.slot, code: p.code })
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                // Already gone from the add-on is fine
                if (res.status !== 404) throw new Error(data.error || "The add-on refused to remove it.");
            }
            writeMine(readMine().filter((x) => !(x.id === p.id && x.slot === p.slot)));
        }
        item.pubs = [];
    }

    async function deleteItem(e, i) {
        if (ui.busy) return;
        const live = livePubs(i).length > 0;
        if (!window.confirm(live ? "Delete this subtitle? It will also be removed from Stremio and CloudStream." : "Delete this subtitle from History?")) return;
        ui.busy = i.id; setNote(live ? "Removing from Stremio and CloudStream…" : "Deleting…", false);
        try { await removeFromAddon(i); }
        catch (err) { ui.busy = ""; setNote((err && err.message ? err.message : "Could not reach the add-on server.") + " Nothing was deleted.", true); return; }
        e.items = e.items.filter((x) => x.id !== i.id);
        ui.busy = "";
        if (!e.items.length) { await ShitSubBatchStore.del("history", e.id); list = list.filter((x) => x.id !== e.id); ui.open = ""; }
        else await save(e);
        document.dispatchEvent(new Event("shitsub:published-changed"));
        setNote("Deleted.", false);
        refreshAll();
    }

    async function deleteEntry(e) {
        if (ui.busy) return;
        const liveN = e.items.reduce((n, i) => n + livePubs(i).length, 0);
        if (!window.confirm(liveN ? "Delete this whole batch? Published episodes will also be removed from Stremio and CloudStream." : "Delete this whole batch from History?")) return;
        ui.busy = e.id; setNote(liveN ? "Removing from Stremio and CloudStream…" : "Deleting…", false);
        try { for (const i of e.items) await removeFromAddon(i); }
        catch (err) { ui.busy = ""; await save(e); setNote((err && err.message ? err.message : "Could not reach the add-on server.") + " The batch was kept.", true); return; }
        await ShitSubBatchStore.del("history", e.id);
        list = list.filter((x) => x.id !== e.id);
        ui.busy = ""; ui.open = "";
        document.dispatchEvent(new Event("shitsub:published-changed"));
        setNote("Deleted.", false);
        refreshAll();
    }

    async function publishOne(e, i) {
        const m = imdbOf(e, i);
        if (!m) throw new Error("Missing IMDb ID");
        const body = { imdb: m[0].toLowerCase(), srt: i.srt, release: i.file || i.name };
        if (e.kind === "series") {
            body.season = String(i.season !== "" && i.season != null ? i.season : e.season);
            body.episode = String(i.episode);
            if (body.season === "" || !body.episode) throw new Error("Missing season or episode");
        } else { body.season = ""; body.episode = ""; }

        let lastErr = null;
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const res = await fetch(STREMIO_ADDON_URL + "/publish", {
                    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) { const er = new Error(data.error || "Publish failed (HTTP " + res.status + ")"); er.final = res.status < 500; throw er; }
                const pub = { id: data.id, slot: data.slot, code: data.deleteCode, label: data.label, ts: Date.now() };
                i.pubs = (i.pubs || []).concat([pub]);
                const mine = readMine();
                mine.unshift({ id: pub.id, slot: pub.slot, code: pub.code, label: pub.label, title: e.kind === "series" ? e.show : (i.movie || ""), ts: pub.ts });
                writeMine(mine);
                return data;
            } catch (err) {
                lastErr = err;
                if (err && err.final) break;
            }
        }
        throw new Error(lastErr && lastErr.message ? (lastErr.name === "TypeError" ? "Could not reach the add-on server." : lastErr.message) : "Publish failed");
    }

    async function publishItems(e, items) {
        ui.busy = e.id; ui.results = []; let ok = 0;
        for (let n = 0; n < items.length; n++) {
            const i = items[n];
            ui.progress = `Publishing ${n + 1} of ${items.length}…`; render();
            try { await publishOne(e, i); ok++; ui.results.push({ label: itemLabel(e, i), ok: true }); }
            catch (err) { ui.results.push({ label: itemLabel(e, i), ok: false, text: err.message }); }
            await save(e);
        }
        ui.busy = ""; ui.progress = ""; ui.publish = "";
        ui.note = `${ok} of ${items.length} published.` + (ok < items.length ? " Some could not be published, see below." : " They now show in Stremio and CloudStream.");
        ui.bad = ok < items.length;
        document.dispatchEvent(new Event("shitsub:published-changed"));
        refreshAll();
    }

    function setNote(text, bad) { ui.note = text; ui.bad = !!bad; ui.results = ui.results; render(); }

    // ---------- rendering ----------
    function itemRow(e, i) {
        const live = livePubs(i);
        const soonest = live.length ? Math.min.apply(null, live.map((p) => daysLeft(p.ts))) : 0;
        const needImdb = e.kind === "movies" && !live.length;
        return `
        <div class="bh-item" data-eid="${esc(e.id)}" data-iid="${esc(i.id)}">
            <div class="bh-item-main">
                <div class="history-name">${esc(itemLabel(e, i))}</div>
                <div class="history-sub">${esc(i.name)}</div>
                ${live.length ? `<div class="history-badge"><span>Published</span><em>expires in ${dayWord(soonest)}</em></div>` : ""}
                ${needImdb ? `<input class="bh-imdb" type="text" data-act="imdb" value="${esc(i.imdb || "")}" placeholder="IMDb ID to publish (tt1234567)" autocapitalize="off" spellcheck="false">` : ""}
            </div>
            <div class="history-actions">
                <button type="button" class="history-btn" data-act="dl-item"${ui.busy ? " disabled" : ""}>Download</button>
                ${live.length ? "" : `<button type="button" class="history-btn" data-act="pub-item"${ui.busy ? " disabled" : ""}>Publish</button>`}
                <button type="button" class="history-btn history-del" data-act="del-item"${ui.busy ? " disabled" : ""}>Delete</button>
            </div>
        </div>`;
    }

    function publishPanel(e) {
        const pending = e.items.filter((i) => !livePubs(i).length);
        const missing = e.kind === "movies" ? pending.filter((i) => !imdbOf(e, i)) : [];
        return `
        <div class="bh-publish">
            <div class="stremio-confirm-kicker">Check before publishing</div>
            <div class="stremio-confirm-title">${esc(e.kind === "series" ? (e.show || "Series") + (e.season ? " · Season " + e.season : "") : "Movies")}</div>
            <div class="stremio-confirm-sub">${pending.length} subtitle${pending.length === 1 ? "" : "s"} will be published</div>
            ${e.kind === "series" ? `
                <label class="stremio-label">IMDb ID</label>
                <div class="batch-inline"><input class="bh-imdb-all" type="text" value="${esc(e.imdb || "")}" placeholder="tt0944947" autocapitalize="off" spellcheck="false"><button type="button" class="subsource-mini-btn" data-act="find-all">Find</button></div>` : ""}
            ${missing.length ? `<div class="batch-warn small">${missing.length} movie${missing.length > 1 ? "s have" : " has"} no IMDb ID and will be skipped.</div>` : ""}
            <div class="stremio-confirm-note">A wrong IMDb ID or episode number puts the subtitle on the wrong video. Up to ${MAX_VERSIONS} versions can be published for each title.</div>
            ${ui.progress ? `<div class="batch-hint">${esc(ui.progress)}</div>` : ""}
            <button type="button" class="secondary-btn stremio-send" data-act="pub-go"${ui.busy ? " disabled" : ""}>Yes, publish</button>
            <button type="button" class="secondary-btn stremio-back" data-act="pub-cancel"${ui.busy ? " disabled" : ""}>Cancel</button>
        </div>`;
    }

    function entryHtml(e) {
        const live = e.items.reduce((n, i) => n + livePubs(i).length, 0);
        const soon = live ? Math.min.apply(null, e.items.flatMap((i) => livePubs(i)).map((p) => daysLeft(p.ts))) : 0;
        const open = ui.open === e.id;
        let sub = `${e.items.length} file${e.items.length > 1 ? "s" : ""} · ${esc(whenText(e.ts))}`;
        if (!live) sub += " · kept " + dayWord(daysLeft(e.ts)) + " more";
        let html = `
        <div class="bh-entry${open ? " open" : ""}" data-eid="${esc(e.id)}">
            <button type="button" class="bh-head" data-act="open" aria-expanded="${open}">
                <span class="bh-text">
                    <span class="history-name">${esc(entryTitle(e))}</span>
                    <span class="history-sub">${sub}</span>
                    ${live ? `<span class="history-badge"><span>${live} published · Stremio · CloudStream</span><em>expires in ${dayWord(soon)}</em></span>` : ""}
                </span>
                <span class="history-chev${open ? " open" : ""}" aria-hidden="true">›</span>
            </button>`;
        if (open) {
            const sorted = ShitSubBatchParse.sortItems(e.items);
            html += `<div class="bh-body">
                <div class="bh-actions">
                    <button type="button" class="history-btn" data-act="zip"${ui.busy ? " disabled" : ""}>Download zip</button>
                    <button type="button" class="history-btn" data-act="pub-all"${ui.busy ? " disabled" : ""}>Publish</button>
                    <button type="button" class="history-btn history-del" data-act="del-all"${ui.busy ? " disabled" : ""}>Delete all</button>
                </div>
                ${ui.publish === e.id ? publishPanel(e) : ""}
                ${sorted.map((i) => itemRow(e, i)).join("")}
            </div>`;
        }
        return html + `</div>`;
    }

    function render() {
        if (!mountEl || !document.body.contains(mountEl)) return;
        const a = document.activeElement;
        if (a && mountEl.contains(a) && a.tagName === "INPUT") return;
        if (!list.length) { mountEl.innerHTML = ""; return; }
        mountEl.innerHTML = `
            <div class="history-group-label">Batches</div>
            ${ui.note ? `<div class="history-note${ui.bad ? " bad" : ""}">${esc(ui.note)}</div>` : ""}
            ${ui.results.some((r) => !r.ok) ? `<div class="history-note bad">${ui.results.filter((r) => !r.ok).map((r) => esc(r.label + ": " + r.text)).join("<br>")}</div>` : ""}
            ${list.map(entryHtml).join("")}`;
    }

    function find(eid) { return list.find((x) => x.id === eid); }

    function onClick(ev) {
        const t = ev.target.closest("[data-act]");
        if (!t) return;
        const box = t.closest("[data-eid]");
        const e = box ? find(box.dataset.eid) : null;
        if (!e) return;
        const itemBox = t.closest("[data-iid]");
        const item = itemBox ? e.items.find((x) => x.id === itemBox.dataset.iid) : null;
        const act = t.dataset.act;
        if (act === "open") { ui.open = ui.open === e.id ? "" : e.id; ui.note = ""; ui.results = []; ui.publish = ""; render(); }
        else if (act === "zip") downloadZip(e);
        else if (act === "dl-item" && item) downloadItem(e, item);
        else if (act === "del-item" && item) deleteItem(e, item);
        else if (act === "del-all") deleteEntry(e);
        else if (act === "pub-all") { ui.publish = e.id; ui.note = ""; ui.results = []; render(); }
        else if (act === "pub-cancel") { ui.publish = ""; render(); }
        else if (act === "pub-item" && item) {
            if (!imdbOf(e, item)) { setNote("Type the IMDb ID first.", true); return; }
            if (!window.confirm("Publish " + itemLabel(e, item) + " to Stremio and CloudStream?")) return;
            publishItems(e, [item]);
        }
        else if (act === "pub-go") {
            if (e.kind === "series" && !imdbOf(e, { imdb: e.imdb })) { setNote("Enter a valid IMDb ID (tt1234567).", true); return; }
            const pending = e.items.filter((i) => !livePubs(i).length && (e.kind === "series" || imdbOf(e, i)));
            if (!pending.length) { setNote("Nothing to publish.", true); return; }
            publishItems(e, pending);
        }
        else if (act === "find-all") {
            const title = e.show;
            ui.note = "Finding…"; ui.bad = false; render();
            fetch(STREMIO_ADDON_URL + "/lookup?title=" + encodeURIComponent(title) + "&year=&type=series")
                .then((r) => r.json()).then(async (d) => {
                    if (d && d.imdb) { e.imdb = d.imdb; await save(e); ui.note = "Found " + d.imdb + ". Check it is right."; }
                    else { ui.note = "Could not find it. Please type the IMDb ID."; ui.bad = true; }
                    render();
                }).catch(() => { ui.note = "Could not find it. Please type the IMDb ID."; ui.bad = true; render(); });
        }
    }

    // Typed IMDb IDs are saved when the field loses focus
    function onChange(ev) {
        const t = ev.target;
        const box = t.closest("[data-eid]");
        const e = box ? find(box.dataset.eid) : null;
        if (!e) return;
        if (t.classList.contains("bh-imdb-all")) { e.imdb = t.value.trim(); save(e); }
        else if (t.classList.contains("bh-imdb")) {
            const ib = t.closest("[data-iid]");
            const it = ib && e.items.find((x) => x.id === ib.dataset.iid);
            if (it) { it.imdb = t.value.trim(); save(e); }
        }
    }

    // Called by history.js every time it draws its card
    function mount(el) {
        mountEl = el;
        if (!el.dataset.bound) {
            el.dataset.bound = "1";
            el.addEventListener("click", onClick);
            el.addEventListener("change", onChange);
        }
        render();
    }

    // Open the History card and show one batch (from the "done" screen)
    function focus(entryId, publish) {
        ui.open = entryId || (list[0] && list[0].id) || "";
        ui.publish = publish ? ui.open : "";
        ui.note = ""; ui.results = [];
        if (window.ShitSubHistory && ShitSubHistory.openCard) ShitSubHistory.openCard();
        refreshAll();
        const card = document.getElementById("historyCard");
        if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    reload();
    document.addEventListener("shitsub:published-changed", () => render());

    return {
        reload, mount, focus,
        count: () => list.length,
        allSync: () => list
    };
})();
