/* =========================================================
   SHITSUB - Publish to Stremio
   Adds a small form to the result card. Sends the translated
   SRT to the ShitSub Stremio Worker, which serves it to Stremio.
   ========================================================= */

// Set this to your deployed Worker URL (see stremio-worker/README.md)
const STREMIO_ADDON_URL = "https://shitsub-stremio.fadilshit3.workers.dev";

(function () {

    // Remember the movie/series chosen in SubSource search, because the
    // search area can be cleared before the translation finishes.
    let picked = null;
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
            msg.textContent = "IMDb ID filled in from your selection.";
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
            <button type="button" id="stremioToggle" class="secondary-btn stremio-toggle">Publish to Stremio</button>
            <div id="stremioForm" class="stremio-form" hidden>
                <p class="stremio-hint">Share this Malayalam subtitle in the ShitSub Stremio add-on so it appears under Malayalam for this title.</p>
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
                <button type="button" id="stremioSend" class="secondary-btn stremio-send">Publish</button>
                <div id="stremioMsg" class="stremio-msg"></div>
            </div>`;
        downloadBtn.insertAdjacentElement("afterend", wrap);

        const $ = (id) => document.getElementById(id);
        const form = $("stremioForm");

        $("stremioToggle").addEventListener("click", () => {
            const show = form.hidden;
            form.hidden = !show;
            if (show) autofill();
        });

        $("stremioSend").addEventListener("click", async () => {
            const msg = $("stremioMsg");
            const btn = $("stremioSend");
            // outputText is the translated SRT held by app.js
            if (typeof outputText === "undefined" || !outputText) {
                msg.textContent = "Translate a file first.";
                return;
            }
            const imdb = $("stremioImdb").value.trim();
            if (!/tt\d{6,10}/i.test(imdb)) { msg.textContent = "Enter a valid IMDb ID (tt1234567)."; return; }

            btn.disabled = true;
            msg.textContent = "Publishing…";

            try {
                const res = await fetch(STREMIO_ADDON_URL + "/publish", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        imdb,
                        season: $("stremioSeason").value,
                        episode: $("stremioEpisode").value,
                        srt: outputText
                    })
                });
                const data = await res.json().catch(() => ({}));
                msg.textContent = res.ok
                    ? "Published as " + data.id + ". Open it in Stremio and pick Malayalam."
                    : (data.error || "Publish failed (HTTP " + res.status + ").");
            } catch {
                msg.textContent = "Could not reach the Stremio add-on server.";
            } finally {
                btn.disabled = false;
            }
        });
    }

    // Install card in the side menu (stays inside ShitSub, no separate page)
    function setupInstallCard() {
        const btn = document.getElementById("stremioMenuBtn");
        const card = document.getElementById("stremioCard");
        const install = document.getElementById("stremioInstallLink");
        const copy = document.getElementById("stremioCopyBtn");
        if (!btn || !card) return;

        const host = STREMIO_ADDON_URL.replace(/^https?:\/\//, "").replace(/\/+$/, "");
        const manifestUrl = "https://" + host + "/manifest.json";
        if (install) install.setAttribute("href", "stremio://" + host + "/manifest.json");

        btn.addEventListener("click", () => {
            const open = card.hidden;
            card.hidden = !open;
            btn.setAttribute("aria-expanded", String(open));
        });

        if (copy) {
            copy.addEventListener("click", async () => {
                let ok = false;
                try {
                    await navigator.clipboard.writeText(manifestUrl);
                    ok = true;
                } catch {
                    const i = document.createElement("input");
                    i.value = manifestUrl;
                    i.style.cssText = "position:fixed;opacity:0;font-size:16px";
                    document.body.appendChild(i);
                    i.focus();
                    i.setSelectionRange(0, manifestUrl.length);
                    try { ok = document.execCommand("copy"); } catch { }
                    document.body.removeChild(i);
                }
                copy.textContent = ok ? "Copied!" : manifestUrl;
                setTimeout(() => { copy.textContent = "Copy Manifest"; }, 2500);
            });
        }
    }

    function init() { build(); setupInstallCard(); }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
