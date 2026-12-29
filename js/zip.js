/* =========================================================
   SHITSUB - Zip maker
   Builds a plain .zip (no compression) in the browser, no library.
   SRT files are small, so storing them as they are is fine.
   Usage: const blob = ShitSubZip.build([{ name: "a.srt", text: "..." }])
   ========================================================= */
const ShitSubZip = (function () {

    let table = null;

    function crcTable() {
        if (table) return table;
        table = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            table[n] = c >>> 0;
        }
        return table;
    }

    function crc32(bytes) {
        const t = crcTable();
        let c = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
        return (c ^ 0xFFFFFFFF) >>> 0;
    }

    function dosDateTime(d) {
        const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
        const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
        return { time: time & 0xFFFF, date: date & 0xFFFF };
    }

    // A file name that is safe inside a zip (no folders, no odd characters)
    function safeName(name) {
        return String(name || "file")
            .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
            .replace(/\s+/g, " ")
            .trim() || "file";
    }

    // Two files with the same name get " (2)", " (3)" ...
    function uniqueNames(files) {
        const seen = {};
        return files.map((f) => {
            let name = safeName(f.name);
            const dot = name.lastIndexOf(".");
            const base = dot > 0 ? name.slice(0, dot) : name;
            const ext = dot > 0 ? name.slice(dot) : "";
            let candidate = name;
            let n = 1;
            while (seen[candidate.toLowerCase()]) {
                n++;
                candidate = base + " (" + n + ")" + ext;
            }
            seen[candidate.toLowerCase()] = true;
            return candidate;
        });
    }

    function build(files) {
        const enc = new TextEncoder();
        const now = dosDateTime(new Date());
        const names = uniqueNames(files);
        const parts = [];
        const central = [];
        let offset = 0;

        files.forEach((f, i) => {
            const nameBytes = enc.encode(names[i]);
            // SRT text is saved with a BOM so players show Malayalam correctly
            const body = enc.encode(f.bom === false ? f.text : "\uFEFF" + f.text);
            const crc = crc32(body);

            const local = new DataView(new ArrayBuffer(30));
            local.setUint32(0, 0x04034B50, true);
            local.setUint16(4, 20, true);
            local.setUint16(6, 0x0800, true);          // UTF-8 names
            local.setUint16(8, 0, true);               // stored
            local.setUint16(10, now.time, true);
            local.setUint16(12, now.date, true);
            local.setUint32(14, crc, true);
            local.setUint32(18, body.length, true);
            local.setUint32(22, body.length, true);
            local.setUint16(26, nameBytes.length, true);
            local.setUint16(28, 0, true);

            parts.push(local.buffer, nameBytes, body);

            const cen = new DataView(new ArrayBuffer(46));
            cen.setUint32(0, 0x02014B50, true);
            cen.setUint16(4, 20, true);
            cen.setUint16(6, 20, true);
            cen.setUint16(8, 0x0800, true);
            cen.setUint16(10, 0, true);
            cen.setUint16(12, now.time, true);
            cen.setUint16(14, now.date, true);
            cen.setUint32(16, crc, true);
            cen.setUint32(20, body.length, true);
            cen.setUint32(24, body.length, true);
            cen.setUint16(28, nameBytes.length, true);
            cen.setUint32(42, offset, true);
            central.push(cen.buffer, nameBytes);

            offset += 30 + nameBytes.length + body.length;
        });

        const centralSize = central.reduce((n, p) => n + (p.byteLength || p.length), 0);

        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054B50, true);
        end.setUint16(8, files.length, true);
        end.setUint16(10, files.length, true);
        end.setUint32(12, centralSize, true);
        end.setUint32(16, offset, true);

        return new Blob(parts.concat(central, [end.buffer]), { type: "application/zip" });
    }

    return { build, crc32, safeName };
})();
