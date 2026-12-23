/* =========================================================
   SHITSUB - Publish to Stremio
   Adds a small form to the result card. Sends the translated
   SRT to the ShitSub Stremio Worker, which serves it to Stremio.
   ========================================================= */

// Set this to your deployed Worker URL (see stremio-worker/README.md)
const STREMIO_ADDON_URL = "https://shitsub-stremio.fadilshit3.workers.dev";

(function () {

    const MAX_VERSIONS = 5;
    const MINE_KEY = "shitsub.published";
    const MINE_DAYS = 14; // matches the add-on's auto-delete

    function buildId(imdb, season, episode) {
        const m = String(imdb || "").match(/tt\d{6,10}/i);
        if (!m) return "";
        const s = parseInt(season, 10), e = parseInt(episode, 10);
        if (Number.isInteger(s) && Number.isInteger(e) && s >= 0 && e >= 1) return `${m[0].toLowerCase()}:${s}:${e}`;
        return m[0].toLowerCase();
    }

    // The delete codes live only in this browser. They prove a version is yours.
    function loadMine() {
        try {
            const list = JSON.parse(localStorage.getItem(MINE_KEY) || "[]");
            const limit = Date.now() - MINE_DAYS * 86400000;
            return Array.isArray(list) ? list.filter((x) => x && x.code && x.ts > limit) : [];
        } catch { return []; }
    }
    function saveMine(list) {
        try { localStorage.setItem(MINE_KEY, JSON.stringify(list.slice(0, 30))); } catch { }
    }
    function escapeText(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    // Remember the movie/series chosen in SubSource search, because the
    // search area can be cleared before the translation finishes.
    let picked = null;
    let autoImdb = ""; // the IMDb ID filled in from the chosen movie
    function snapshotSelection() {
        try {
            if (typeof subsourceState === "undefined" || !subsourceState.selectedMovie) return;
            const m = subsourceState.selectedMovie;
            picked = {
                movie: m,
                season: (document.getElementById("subsourceSeason") || {}).value || "",
                episode: (document.getElementById("subsourceEpisode") || {}).value || ""
            };
        } catch { }
    }
    setInterval(snapshotSelection, 1000);

    let refreshSlots = function () { };

    async function autofill() {
        snapshotSelection();
        const $ = (id) => document.getElementById(id);
        const msg = $("stremioMsg");
        if (!picked) return; // uploaded manually: user types the IMDb ID
        const m = picked.movie;
        if (m.isSeries) {
            $("stremioSeason").value = picked.season || (m.seasonNumber ? String(m.seasonNumber) : "");
            $("stremioEpisode").value = picked.episode || "";
        } else {
            $("stremioSeason").value = "";
            $("stremioEpisode").value = "";
        }
        if (m.imdbId) {
            $("stremioImdb").value = m.imdbId;
            autoImdb = m.imdbId.toLowerCase();
            msg.textContent = "IMDb ID filled in from your selection.";
            refreshSlots();
            return;
        }
        $("stremioImdb").value = "";
        msg.textContent = "Finding IMDb ID…";
        try {
            const u = STREMIO_ADDON_URL + "/lookup?title=" + encodeURIComponent(m.title) +
                "&year=" + encodeURIComponent(m.year || "") +
                "&type=" + (m.isSeries ? "series" : "movie");
            const data = await (await fetch(u)).json();
            if (data.imdb) {
                $("stremioImdb").value = data.imdb;
                autoImdb = String(data.imdb).toLowerCase();
                refreshSlots();
                msg.textContent = "Found " + data.imdb + " for " + m.title + ". Check it is right.";
            } else {
                msg.textContent = "Could not find the IMDb ID. Please enter it.";
            }
        } catch {
            msg.textContent = "Could not find the IMDb ID. Please enter it.";
        }
    }

    function build() {
        const resultCard = document.getElementById("resultCard");
        const downloadBtn = document.getElementById("downloadBtn");
        if (!resultCard || !downloadBtn) return;

        const wrap = document.createElement("div");
        wrap.className = "stremio-publish";
        wrap.innerHTML = `
            <button type="button" id="stremioToggle" class="secondary-btn stremio-toggle">Publish to Stremio &amp; CloudStream</button>
            <div id="stremioForm" class="stremio-form" hidden>
                <p class="stremio-hint">Share this Malayalam subtitle so it appears for this title in Stremio and CloudStream. Up to ${MAX_VERSIONS} versions can be published for each movie or episode.</p>
                <div id="stremioEdit">
                    <label class="stremio-label" for="stremioImdb">IMDb ID</label>
                    <input id="stremioImdb" type="text" placeholder="tt0944947 or IMDb link" autocomplete="off" autocapitalize="off" spellcheck="false">
                    <div class="stremio-grid">
                        <div>
                            <label class="stremio-label" for="stremioSeason">Season</label>
                            <input id="stremioSeason" type="number" min="0" inputmode="numeric" placeholder="Series only">
                        </div>
                        <div>
                            <label class="stremio-label" for="stremioEpisode">Episode</label>
                            <input id="stremioEpisode" type="number" min="1" inputmode="numeric" placeholder="Series only">
                        </div>
                    </div>
                    <div id="stremioSlots" class="stremio-slots" hidden></div>
                    <button type="button" id="stremioSend" class="secondary-btn stremio-send">Publish</button>
                </div>
                <div id="stremioConfirm" class="stremio-confirm" hidden>
                    <div class="stremio-confirm-kicker">Check before publishing</div>
                    <div id="stremioConfirmTitle" class="stremio-confirm-title"></div>
                    <div id="stremioConfirmSub" class="stremio-confirm-sub"></div>
                    <div id="stremioConfirmNote" class="stremio-confirm-note"></div>
                    <button type="button" id="stremioYes" class="secondary-btn stremio-send">Yes, publish</button>
                    <button type="button" id="stremioBack" class="secondary-btn stremio-back">Go back and change</button>
                </div>
                <div id="stremioMsg" class="stremio-msg"></div>
                <div id="stremioMine" class="stremio-mine" hidden></div>
            </div>`;
        downloadBtn.insertAdjacentElement("afterend", wrap);

        const $ = (id) => document.getElementById(id);
        const form = $("stremioForm");
        let lastCount = null;

        function currentId() {
            return buildId($("stremioImdb").value, $("stremioSeason").value, $("stremioEpisode").value);
        }

        // "2 of 5 versions published" so people know before they publish
        let slotTimer = 0;
        refreshSlots = function () {
            clearTimeout(slotTimer);
            slotTimer = setTimeout(async () => {
                const box = $("stremioSlots");
                const id = currentId();
                if (!id) { box.hidden = true; lastCount = null; return; }
                try {
                    const data = await (await fetch(STREMIO_ADDON_URL + "/versions?id=" + encodeURIComponent(id))).json();
                    if (id !== currentId()) return; // the fields changed meanwhile
                    lastCount = data.count || 0;
                    const names = (data.versions || []).map((v) => v.label).join(", ");
                    if (lastCount === 0) {
                        box.textContent = "No version is published for this title yet.";
                    } else if (lastCount >= MAX_VERSIONS) {
                        box.textContent = `All ${MAX_VERSIONS} versions are taken (${names}). You can publish again when one expires or is removed.`;
                    } else {
                        box.textContent = `${lastCount} of ${MAX_VERSIONS} versions already published (${names}).`;
                    }
                    box.classList.toggle("is-full", lastCount >= MAX_VERSIONS);
                    box.hidden = false;
                } catch { box.hidden = true; }
            }, 350);
        };
        ["stremioImdb", "stremioSeason", "stremioEpisode"].forEach((i) =>
            $(i).addEventListener("input", refreshSlots));

        // ---- the person's own published versions, each with a Remove button ----
        function renderMine() {
            const list = loadMine();
            const box = $("stremioMine");
            if (!list.length) { box.hidden = true; box.innerHTML = ""; return; }
            box.hidden = false;
            box.innerHTML = `<div class="stremio-mine-head">Published from this device</div>` +
                list.map((x, i) => `
                    <div class="stremio-mine-row">
                        <div class="stremio-mine-text">
                            <div class="stremio-mine-name">${escapeText(x.title || x.id.split(":")[0])}${x.id.includes(":") ? " · S" + escapeText(x.id.split(":")[1]) + " E" + escapeText(x.id.split(":")[2]) : ""}</div>
                            <div class="stremio-mine-label">${escapeText(x.label)}</div>
                        </div>
                        <button type="button" class="stremio-mine-remove" data-i="${i}">Remove</button>
                    </div>`).join("");
            box.querySelectorAll(".stremio-mine-remove").forEach((b) =>
                b.addEventListener("click", () => removeMine(parseInt(b.dataset.i, 10), b)));
        }

        async function removeMine(i, btn) {
            const list = loadMine();
            const x = list[i];
            if (!x) return;
            if (!window.confirm("Remove this subtitle from Stremio and CloudStream?")) return;
            btn.disabled = true;
            try {
                const res = await fetch(STREMIO_ADDON_URL + "/remove", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id: x.id, slot: x.slot, code: x.code })
                });
                if (res.ok) {
                    list.splice(i, 1);
                    saveMine(list);
                    try { if (window.ShitSubHistory) window.ShitSubHistory.refresh(); } catch { }
                    $("stremioMsg").textContent = "Removed. You can publish a corrected one now.";
                    refreshSlots();
                } else {
                    const data = await res.json().catch(() => ({}));
                    $("stremioMsg").textContent = data.error || "Could not remove it.";
                }
            } catch {
                $("stremioMsg").textContent = "Could not reach the add-on server.";
            }
            renderMine();
        }

        function showEdit() {
            $("stremioConfirm").hidden = true;
            $("stremioEdit").hidden = false;
        }

        $("stremioToggle").addEventListener("click", () => {
            const show = form.hidden;
            form.hidden = !show;
            if (show) { showEdit(); autofill(); renderMine(); }
        });

        // Step 1: check and show the "is this right?" screen
        $("stremioSend").addEventListener("click", () => {
            const msg = $("stremioMsg");
            if (typeof outputText === "undefined" || !outputText) {
                msg.textContent = "Translate a file first.";
                return;
            }
            const imdb = $("stremioImdb").value.trim();
            if (!/tt\d{6,10}/i.test(imdb)) { msg.textContent = "Enter a valid IMDb ID (tt1234567)."; return; }
            const id = currentId();
            const isEpisode = id.includes(":");
            if (isEpisode === false && ($("stremioSeason").value || $("stremioEpisode").value)) {
                msg.textContent = "Fill both Season and Episode, or leave both empty for a movie.";
                return;
            }
            if (lastCount !== null && lastCount >= MAX_VERSIONS) {
                msg.textContent = `All ${MAX_VERSIONS} versions are taken for this title.`;
                return;
            }

            const tt = id.split(":")[0];
            const useName = picked && autoImdb && autoImdb === tt;
            const name = useName ? picked.movie.title + (picked.movie.year && !isEpisode ? " (" + picked.movie.year + ")" : "") : "IMDb " + tt;
            $("stremioConfirmTitle").textContent = name;
            $("stremioConfirmSub").textContent = isEpisode
                ? `Season ${id.split(":")[1]} · Episode ${id.split(":")[2]}`
                : "Movie";
            $("stremioConfirmNote").textContent = isEpisode
                ? "Is this the right episode? A wrong episode number puts the subtitle on the wrong video."
                : "Is this the right movie? A wrong one puts the subtitle on the wrong video.";
            $("stremioConfirm").dataset.name = useName ? picked.movie.title : "";
            msg.textContent = "";
            $("stremioEdit").hidden = true;
            $("stremioConfirm").hidden = false;
        });

        $("stremioBack").addEventListener("click", showEdit);

        // Step 2: publish
        $("stremioYes").addEventListener("click", async () => {
            const msg = $("stremioMsg");
            const btn = $("stremioYes");
            const id = currentId();
            btn.disabled = true;
            msg.textContent = "Publishing…";

            try {
                const res = await fetch(STREMIO_ADDON_URL + "/publish", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        imdb: $("stremioImdb").value.trim(),
                        season: $("stremioSeason").value,
                        episode: $("stremioEpisode").value,
                        srt: outputText,
                        release: typeof outputName !== "undefined" ? outputName : ""
                    })
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    const list = loadMine();
                    list.unshift({
                        id: data.id, slot: data.slot, code: data.deleteCode, label: data.label,
                        title: $("stremioConfirm").dataset.name || "", ts: Date.now()
                    });
                    saveMine(list);
                    try { if (window.ShitSubHistory) window.ShitSubHistory.markPublished(data.id, data.slot); } catch { }
                    msg.textContent = `Published as “${data.label}” (${data.count} of ${data.max} versions for this title). It now shows in Stremio and CloudStream. If it is wrong, remove it below.`;
                    showEdit();
                    renderMine();
                    refreshSlots();
                } else {
                    msg.textContent = data.error || "Publish failed (HTTP " + res.status + ").";
                    showEdit();
                }
            } catch {
                msg.textContent = "Could not reach the add-on server.";
                showEdit();
            } finally {
                btn.disabled = false;
            }
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", build);
    } else {
        build();
    }
})();
