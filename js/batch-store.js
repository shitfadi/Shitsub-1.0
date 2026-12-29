/* =========================================================
   SHITSUB - Batch storage
   Batches hold many subtitle files, too much for the small
   browser storage used elsewhere, so they live in IndexedDB.
   If IndexedDB is blocked (private mode), they live in memory
   until the page is closed.
   Stores: "active" (the batch being translated, so it can be
   resumed) and "history" (finished batches).
   ========================================================= */
const ShitSubBatchStore = (function () {

    const NAME = "shitsub-batch", VERSION = 1;
    let dbPromise = null;
    const mem = { active: {}, history: {} };

    function open() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve) => {
            try {
                if (!window.indexedDB) return resolve(null);
                const req = indexedDB.open(NAME, VERSION);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains("active")) db.createObjectStore("active", { keyPath: "id" });
                    if (!db.objectStoreNames.contains("history")) db.createObjectStore("history", { keyPath: "id" });
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => resolve(null);
                req.onblocked = () => resolve(null);
            } catch { resolve(null); }
        });
        return dbPromise;
    }

    function run(store, mode, fn) {
        return open().then((db) => {
            if (!db) return null;
            return new Promise((resolve) => {
                try {
                    const tx = db.transaction(store, mode);
                    const out = fn(tx.objectStore(store));
                    tx.oncomplete = () => resolve(out && "result" in out ? out.result : true);
                    tx.onerror = () => resolve(null);
                    tx.onabort = () => resolve(null);
                } catch { resolve(null); }
            });
        });
    }

    async function put(store, value) {
        const ok = await run(store, "readwrite", (s) => s.put(value));
        if (ok === null) mem[store][value.id] = value;
        else delete mem[store][value.id];
        return true;
    }
    async function get(store, id) {
        if (mem[store][id]) return mem[store][id];
        const r = await run(store, "readonly", (s) => s.get(id));
        return r && r !== true ? r : null;
    }
    async function all(store) {
        const r = await run(store, "readonly", (s) => s.getAll());
        const list = Array.isArray(r) ? r : [];
        Object.keys(mem[store]).forEach((id) => { if (!list.some((x) => x.id === id)) list.push(mem[store][id]); });
        return list;
    }
    async function del(store, id) {
        delete mem[store][id];
        await run(store, "readwrite", (s) => s.delete(id));
        return true;
    }

    return { put, get, all, del };
})();
