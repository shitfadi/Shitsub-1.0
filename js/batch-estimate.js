/* =========================================================
   SHITSUB - Time estimate
   A rough range shown before translating, and "about N minutes left"
   while a batch runs. It is only an estimate. After every batch the
   real time is saved on this device and used to correct the next one.
   Settings are in batch-config.js.
   ========================================================= */
const ShitSubEstimate = (function () {

    function seconds(lines) {
        return Math.max(8, (BATCH_CONFIG.SECONDS_PER_800_LINES || 28) * (lines / 800));
    }

    function requests(lines) {
        return Math.max(1, Math.round((BATCH_CONFIG.REQUESTS_PER_800_LINES || 14) * (lines / 800)));
    }

    // How much slower or faster this phone's real runs were than the estimate
    function correction() {
        try {
            const list = JSON.parse(localStorage.getItem(BATCH_CONFIG.STORAGE.LAST_TIMES) || "[]");
            const ratios = (Array.isArray(list) ? list : []).map((x) => x && x.ratio).filter((r) => r > 0.3 && r < 4);
            if (!ratios.length) return 1;
            ratios.sort((a, b) => a - b);
            return ratios[Math.floor(ratios.length / 2)];
        } catch { return 1; }
    }

    function remember(estimatedSec, actualSec) {
        if (!(estimatedSec > 5) || !(actualSec > 5)) return;
        try {
            const list = JSON.parse(localStorage.getItem(BATCH_CONFIG.STORAGE.LAST_TIMES) || "[]");
            const next = (Array.isArray(list) ? list : []).concat([{ ratio: actualSec / estimatedSec, at: Date.now() }]).slice(-5);
            localStorage.setItem(BATCH_CONFIG.STORAGE.LAST_TIMES, JSON.stringify(next));
        } catch { }
    }

    // lineCounts: lines per file. keys: active keys. filesAtOnce: files translated together.
    function estimate(lineCounts, keys, filesAtOnce) {
        const counts = lineCounts.filter((n) => n > 0);
        const k = Math.max(1, keys || 1);
        const f = Math.max(1, filesAtOnce || 1);
        const models = (typeof GeminiAPI !== "undefined" ? GeminiAPI.getModels().length : 2);

        // 1) time: longest files first, handed to the free worker
        const workers = new Array(f).fill(0);
        counts.slice().sort((a, b) => b - a).forEach((n) => {
            const i = workers.indexOf(Math.min.apply(null, workers));
            workers[i] += seconds(n);
        });
        const byTime = Math.max.apply(null, workers.concat([0]));

        // 2) requests: how fast Gemini lets us send them
        const totalReq = counts.reduce((a, n) => a + requests(n), 0);
        const perMinute = Math.max(1, k * models * (CONFIG.RPM_PER_MODEL || 10));
        const byRequests = (totalReq / perMinute) * 60;

        const mid = Math.max(byTime, byRequests) * correction();
        return {
            mid,
            low: mid * (BATCH_CONFIG.ESTIMATE_LOW || 0.85),
            high: mid * (BATCH_CONFIG.ESTIMATE_HIGH || 1.3),
            requests: totalReq
        };
    }

    function round(sec) {
        if (sec < 60) return Math.max(5, Math.round(sec / 5) * 5);
        return Math.round(sec / 30) * 30;
    }

    function text(sec) {
        if (sec < 20) { const n = Math.max(1, Math.round(sec)); return n + (n === 1 ? " second" : " seconds"); }
        if (sec < 90) return Math.round(sec / 5) * 5 + " seconds";
        const m = sec / 60;
        return (Math.round(m * 2) / 2) + " minutes";
    }

    // "about 20 to 30 seconds", "about 4 to 6 minutes"
    function range(est) {
        const lo = Math.max(5, est.low), hi = Math.max(lo + 5, est.high);
        if (hi < 90) return "about " + round(lo) + " to " + round(hi) + " seconds";
        const a = Math.round(lo / 60 * 2) / 2, b = Math.max(a + 0.5, Math.round(hi / 60 * 2) / 2);
        return "about " + a + " to " + b + " minutes";
    }

    // time left while running: remaining lines share the same speed
    function left(sec) {
        if (sec < 20) return "a few seconds left";
        if (sec < 90) return "about " + Math.round(sec / 10) * 10 + " seconds left";
        return "about " + Math.max(1, Math.round(sec / 60)) + " minutes left";
    }

    return { estimate, range, left, remember, seconds, requests, text };
})();
