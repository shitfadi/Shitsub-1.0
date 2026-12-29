/* =========================================================
   SHITSUB - API key slots
   Key 1 is the key box that was always on the page. Keys 2 to 4 are
   optional extras kept under "Extra keys". Every extra key doubles
   Gemini's limits for batches and big files. Each key shows how many
   requests it used today (counted on this device).
   Settings (limits, reset time) are in batch-config.js.
   ========================================================= */
window.ShitSubKeys = (function () {

    if (typeof BATCH_CONFIG === "undefined") return {};

    const ST = BATCH_CONFIG.STORAGE;
    const MAX = Math.max(1, Math.min(4, BATCH_CONFIG.MAX_KEYS || 4));
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    // ---------- storage ----------
    function readExtra() {
        try {
            const v = JSON.parse(localStorage.getItem(ST.EXTRA_KEYS) || "[]");
            const list = Array.isArray(v) ? v : [];
            const out = [];
            for (let i = 0; i < MAX - 1; i++) {
                const x = list[i] || {};
                out.push({ key: String(x.key || "").trim(), enabled: x.enabled !== false });
            }
            return out;
        } catch { return Array.from({ length: MAX - 1 }, () => ({ key: "", enabled: true })); }
    }
    function writeExtra(list) {
        try { localStorage.setItem(ST.EXTRA_KEYS, JSON.stringify(list)); } catch { }
    }
    function key1() {
        try {
            if (typeof getApiKey === "function") return String(getApiKey() || "").trim();
        } catch { }
        try { return (localStorage.getItem(CONFIG.STORAGE_KEYS.API_KEY) || "").trim(); } catch { return ""; }
    }

    // A short code that identifies a key in the counters. The key itself is never stored there.
    function fingerprint(key) {
        let h = 0x811c9dc5;
        for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
        return (h >>> 0).toString(36);
    }

    // ---------- state (not saved) ----------
    const status = {};   // slot id -> "ok" | "bad" | "error" | "testing"
    const reason = {};   // slot id -> short text

    // ---------- the list of keys the engine may use ----------
    let cache = null, cacheAt = 0;
    function pool() {
        const now = Date.now();
        if (cache && now - cacheAt < 700) return cache;
        const list = [];
        const k1 = key1();
        if (k1) list.push({ id: "k1", key: k1, label: "Key 1", fp: fingerprint(k1) });
        readExtra().forEach((x, i) => {
            const id = "k" + (i + 2);
            if (x.key && x.enabled && status[id] !== "bad") {
                list.push({ id, key: x.key, label: "Key " + (i + 2), fp: fingerprint(x.key) });
            }
        });
        cache = list; cacheAt = now;
        return list;
    }
    function invalidate() { cache = null; }
    function activeCount() { return Math.max(1, pool().length); }

    // ---------- daily counter ----------
    function dayString() {
        try {
            return new Intl.DateTimeFormat("en-CA", {
                timeZone: BATCH_CONFIG.QUOTA_RESET_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit"
            }).format(new Date());
        } catch { return new Date().toISOString().slice(0, 10); }
    }
    let daily = null, saveTimer = 0;
    function loadDaily() {
        const today = dayString();
        if (daily && daily.day === today) return daily;
        try {
            const d = JSON.parse(localStorage.getItem(ST.DAILY) || "null");
            daily = d && d.day === today ? d : { day: today, c: {}, full: {} };
        } catch { daily = { day: today, c: {}, full: {} }; }
        return daily;
    }
    function saveDailySoon() {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            try { localStorage.setItem(ST.DAILY, JSON.stringify(daily)); } catch { }
            renderCounters();
        }, 400);
    }
    function fpOf(keyId) {
        const k = pool().find((x) => x.id === keyId);
        return k ? k.fp : keyId;
    }
    const limit = () => BATCH_CONFIG.DAILY_LIMIT_PER_MODEL || 500;

    const quota = {
        isFull(keyId, model) {
            const d = loadDaily(), k = fpOf(keyId) + "|" + model;
            return !!d.full[k] || (d.c[k] || 0) >= limit();
        },
        record(keyId, model) {
            const d = loadDaily(), k = fpOf(keyId) + "|" + model;
            d.c[k] = (d.c[k] || 0) + 1;
            saveDailySoon();
        },
        markFull(keyId, model) {
            const d = loadDaily();
            d.full[fpOf(keyId) + "|" + model] = 1;
            saveDailySoon();
        }
    };

    // used / limit for one key (all models added together)
    function usage(keyId) {
        const d = loadDaily(), fp = fpOf(keyId);
        const models = (typeof GeminiAPI !== "undefined" ? GeminiAPI.getModels() : [CONFIG.MODEL]);
        let used = 0, cap = 0;
        models.forEach((m) => {
            const k = fp + "|" + m;
            used += d.c[k] || 0;
            cap += limit();
            if (d.full[k]) used = Math.max(used, 0);
        });
        return { used, cap };
    }
    // requests left today over all active keys (a full model counts as 0)
    function leftToday() {
        const d = loadDaily();
        const models = GeminiAPI.getModels();
        let left = 0;
        pool().forEach((k) => models.forEach((m) => {
            const key = k.fp + "|" + m;
            left += d.full[key] ? 0 : Math.max(0, limit() - (d.c[key] || 0));
        }));
        return left;
    }

    // ---------- test a key (a model-list request; no translation is used) ----------
    async function testKey(id, key) {
        status[id] = "testing"; reason[id] = "";
        renderRows();
        try {
            const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=" + encodeURIComponent(key));
            if (res.ok) { status[id] = "ok"; reason[id] = "Key works"; }
            else {
                let msg = "";
                try { msg = (await res.json()).error.message || ""; } catch { }
                if (res.status === 400 || res.status === 401 || res.status === 403) { status[id] = "bad"; reason[id] = /expired|invalid/i.test(msg) ? "Not valid" : "Not allowed"; }
                else { status[id] = "error"; reason[id] = "Could not check (" + res.status + ")"; }
            }
        } catch { status[id] = "error"; reason[id] = "No connection"; }
        invalidate();
        renderRows();
        changed();
    }

    function changed() {
        invalidate();
        applyToEngine();
        document.dispatchEvent(new Event("shitsub:keys-changed"));
    }

    // ---------- UI ----------
    let mount = null, open = false;
    const CHIP = { ok: "chip-ok", bad: "chip-bad", error: "chip-warn", testing: "chip-wait" };

    function usageHtml(id) {
        const u = usage(id), share = u.cap ? u.used / u.cap : 0;
        const cls = share >= 1 ? " is-full" : share >= (BATCH_CONFIG.DAILY_WARN_SHARE || 0.8) ? " is-warn" : "";
        return `<div class="key-daily${cls}">Today: ${u.used} / ${u.cap}${share >= 1 ? " · limit reached" : ""}</div>`;
    }

    function renderRows() {
        if (!mount) return;
        const list = readExtra();
        const filled = list.filter((x) => x.key).length;
        const head = mount.querySelector(".extra-keys-head");
        if (head) {
            head.querySelector(".extra-keys-count").textContent = filled ? filled + " added" : "Optional";
            head.setAttribute("aria-expanded", String(open));
            head.querySelector(".extra-keys-chev").classList.toggle("open", open);
        }
        const body = mount.querySelector(".extra-keys-body");
        if (!body) return;
        body.hidden = !open;
        if (!open) return;
        const active = document.activeElement;
        if (active && body.contains(active) && active.tagName === "INPUT") return; // never rebuild while typing

        body.innerHTML = `
            <p class="extra-keys-hint">More keys from other Google accounts give more room for big files and batches. Keys stay on this device only.</p>` +
            list.map((x, i) => {
                const id = "k" + (i + 2);
                const saved = !!x.key;
                const st = status[id];
                return `
                <div class="key-slot${saved ? " is-saved" : ""}" data-id="${id}" data-i="${i}">
                    <div class="key-slot-top">
                        <span class="key-slot-name">Key ${i + 2}</span>
                        ${saved && st ? `<span class="key-chip ${CHIP[st] || ""}">${esc(st === "testing" ? "Testing…" : reason[id] || "")}</span>` : ""}
                        ${saved ? `<label class="key-switch"><input type="checkbox" data-act="toggle"${x.enabled ? " checked" : ""}><span>On</span></label>` : ""}
                    </div>
                    ${saved
                        ? `<div class="key-slot-saved">Saved • ••••${esc(x.key.slice(-4))}</div>
                           ${usageHtml(id)}
                           <div class="key-slot-actions">
                               <button type="button" class="subsource-mini-btn" data-act="test">Test</button>
                               <button type="button" class="subsource-mini-btn" data-act="remove">Remove</button>
                           </div>`
                        : `<div class="api-input-row">
                               <input type="password" placeholder="Paste another Gemini API key (AIza...)" autocomplete="off" spellcheck="false" data-field="key">
                               <button type="button" class="subsource-mini-btn primary-pill api-save-pill" data-act="save">Save</button>
                           </div>`}
                </div>`;
            }).join("");
    }

    // Small usage line under Key 1
    function renderKey1() {
        const editor = document.getElementById("geminiKeyEditor");
        if (!editor) return;
        let line = document.getElementById("key1Daily");
        if (!line) {
            line = document.createElement("div");
            line.id = "key1Daily";
            editor.insertAdjacentElement("afterend", line);
        }
        if (!key1()) { line.hidden = true; return; }
        const u = usage("k1"), share = u.cap ? u.used / u.cap : 0;
        line.hidden = false;
        line.className = "key-daily key1-daily" + (share >= 1 ? " is-full" : share >= (BATCH_CONFIG.DAILY_WARN_SHARE || 0.8) ? " is-warn" : "");
        line.textContent = `Key 1 today: ${u.used} / ${u.cap}${share >= 1 ? " · limit reached" : ""}`;
    }

    function renderCounters() {
        renderKey1();
        if (!mount || !open) return;
        mount.querySelectorAll(".key-slot.is-saved").forEach((slot) => {
            const el = slot.querySelector(".key-daily");
            if (el) el.outerHTML = usageHtml(slot.dataset.id);
        });
    }

    function build() {
        const card = document.getElementById("geminiApiCard");
        if (!card || document.documentElement.classList.contains("tv-mode")) return;
        mount = document.createElement("div");
        mount.className = "extra-keys";
        mount.innerHTML = `
            <button type="button" class="extra-keys-head" aria-expanded="false">
                <span class="extra-keys-title">Extra keys</span>
                <span class="extra-keys-count">Optional</span>
                <span class="extra-keys-chev" aria-hidden="true">›</span>
            </button>
            <div class="extra-keys-body" hidden></div>`;
        card.appendChild(mount);

        mount.querySelector(".extra-keys-head").addEventListener("click", () => { open = !open; renderRows(); });
        mount.addEventListener("click", (ev) => {
            const t = ev.target.closest("[data-act]");
            if (!t) return;
            const slot = t.closest(".key-slot");
            if (!slot) return;
            const i = parseInt(slot.dataset.i, 10), id = slot.dataset.id;
            const list = readExtra();
            if (t.dataset.act === "save") {
                const v = slot.querySelector("[data-field=key]").value.trim();
                if (!v) return;
                if (v === key1() || list.some((x, n) => n !== i && x.key === v)) {
                    reason[id] = "Same key as another slot"; status[id] = "error";
                    list[i] = { key: v, enabled: false };
                } else { list[i] = { key: v, enabled: true }; delete status[id]; }
                writeExtra(list); changed(); renderRows();
                if (list[i].enabled) testKey(id, v);
            } else if (t.dataset.act === "remove") {
                if (!window.confirm("Remove Key " + (i + 2) + " from this device?")) return;
                list[i] = { key: "", enabled: true };
                delete status[id]; delete reason[id];
                writeExtra(list); changed(); renderRows();
            } else if (t.dataset.act === "test") {
                testKey(id, list[i].key);
            }
        });
        mount.addEventListener("change", (ev) => {
            const t = ev.target;
            if (t.dataset && t.dataset.act === "toggle") {
                const slot = t.closest(".key-slot");
                const i = parseInt(slot.dataset.i, 10), list = readExtra();
                list[i].enabled = t.checked;
                writeExtra(list); changed();
            }
        });
        renderRows();
        renderKey1();
        setInterval(renderCounters, 4000);
        // The Key 1 box changes when the person saves or edits it
        const k1btn = document.getElementById("saveApiKeyBtn");
        if (k1btn) k1btn.addEventListener("click", () => setTimeout(() => { changed(); renderKey1(); }, 50));
    }

    // ---------- hook the engine ----------
    function applyToEngine() {
        if (typeof GeminiAPI === "undefined") return;
        GeminiAPI.keySource = pool;
        GeminiAPI.quota = quota;
        GeminiAPI.onKeyDead = (id, why) => {
            status[id] = "bad"; reason[id] = why === "not allowed" ? "Not allowed" : "Not valid";
            invalidate(); renderRows(); document.dispatchEvent(new Event("shitsub:keys-changed"));
        };
    }

    function start() { applyToEngine(); build(); }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();

    return { pool, activeCount, usage, leftToday, quota, refresh: () => { invalidate(); renderRows(); renderKey1(); } };
})();
