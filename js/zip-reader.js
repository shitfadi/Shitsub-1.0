/* =========================================================
   SHITSUB - Safe Browser ZIP Reader (.srt extraction)
   Pure browser implementation (no external CDN dependency).
   Supports Stored (method 0) and Deflate (method 8) entries via
   Central Directory parsing + DecompressionStream("deflate-raw").
========================================================= */

const ZipReader = (() => {
    const MAX_ZIP_BYTES = 25 * 1024 * 1024;       // 25 MB archive limit
    const MAX_ENTRY_BYTES = 10 * 1024 * 1024;     // 10 MB per extracted SRT
    const MAX_TOTAL_OUT_BYTES = 30 * 1024 * 1024; // 30 MB total extracted
    const MAX_ENTRIES = 250;

    const SIG_EOCD = 0x06054b50;
    const SIG_CDFH = 0x02014b50;
    const SIG_LFH  = 0x04034b50;

    function isSafePath(rawName) {
        if (!rawName || typeof rawName !== "string") return false;
        const normalized = rawName.replace(/\\/g, "/");
        if (normalized.startsWith("/") || normalized.startsWith("~")) return false;
        if (/^[a-zA-Z]:/.test(normalized)) return false;
        const parts = normalized.split("/");
        for (const part of parts) {
            if (part === ".." || part === ".") return false;
            if (part.includes("\0")) return false;
        }
        return true;
    }

    function baseName(filePath) {
        const normalized = String(filePath || "").replace(/\\/g, "/");
        const idx = normalized.lastIndexOf("/");
        return idx >= 0 ? normalized.slice(idx + 1) : normalized;
    }

    function decodeFilename(bytes, isUtf8) {
        try {
            return new TextDecoder(isUtf8 ? "utf-8" : "utf-8", { fatal: false }).decode(bytes);
        } catch {
            let out = "";
            for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
            return out;
        }
    }

    async function inflateRaw(compressedBytes) {
        if (typeof DecompressionStream === "undefined") {
            throw new Error("This browser does not support built-in ZIP decompression.");
        }
        const ds = new DecompressionStream("deflate-raw");
        const writer = ds.writable.getWriter();
        writer.write(compressedBytes);
        writer.close();

        const reader = ds.readable.getReader();
        const chunks = [];
        let total = 0;

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) {
                total += value.byteLength;
                if (total > MAX_ENTRY_BYTES) {
                    try { await reader.cancel(); } catch {}
                    throw new Error("Extracted subtitle file exceeds safety size limit.");
                }
                chunks.push(value);
            }
        }

        const merged = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
            merged.set(c, offset);
            offset += c.byteLength;
        }
        return merged;
    }

    function findEOCD(view, length) {
        const minOffset = Math.max(0, length - 65557);
        for (let i = length - 22; i >= minOffset; i--) {
            if (view.getUint32(i, true) === SIG_EOCD) {
                return i;
            }
        }
        return -1;
    }

    /**
     * Extract all valid .srt files from a ZIP ArrayBuffer.
     * Returns [{ path, name, bytes, size }]
     */
    async function extractSrtFiles(arrayBuffer) {
        if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength === 0) {
            throw new Error("Downloaded ZIP archive is empty.");
        }
        if (arrayBuffer.byteLength > MAX_ZIP_BYTES) {
            throw new Error("Downloaded ZIP archive is too large.");
        }

        const bytes = new Uint8Array(arrayBuffer);
        const view = new DataView(arrayBuffer);
        const eocdOffset = findEOCD(view, bytes.length);

        if (eocdOffset < 0) {
            throw new Error("Malformed ZIP file (directory header not found).");
        }

        const diskNumber = view.getUint16(eocdOffset + 4, true);
        const cdDisk = view.getUint16(eocdOffset + 6, true);
        if (diskNumber !== 0 || cdDisk !== 0) {
            throw new Error("Multi-disk ZIP archives are not supported.");
        }

        const entryCount = view.getUint16(eocdOffset + 10, true);
        const cdSize = view.getUint32(eocdOffset + 12, true);
        const cdOffset = view.getUint32(eocdOffset + 16, true);

        if (entryCount === 0) {
            throw new Error("The downloaded ZIP archive is empty.");
        }
        if (entryCount > MAX_ENTRIES) {
            throw new Error("ZIP archive contains too many entries.");
        }
        if (cdOffset + cdSize > bytes.length) {
            throw new Error("Malformed ZIP central directory.");
        }

        const srtEntries = [];
        let cursor = cdOffset;
        let totalExtracted = 0;

        for (let i = 0; i < entryCount; i++) {
            if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== SIG_CDFH) {
                throw new Error("Corrupted ZIP central directory entry.");
            }

            const flags = view.getUint16(cursor + 8, true);
            const method = view.getUint16(cursor + 10, true);
            const compSize = view.getUint32(cursor + 20, true);
            const uncompSize = view.getUint32(cursor + 24, true);
            const nameLen = view.getUint16(cursor + 28, true);
            const extraLen = view.getUint16(cursor + 30, true);
            const commentLen = view.getUint16(cursor + 32, true);
            const localHeaderOffset = view.getUint32(cursor + 42, true);

            const nameStart = cursor + 46;
            const nameEnd = nameStart + nameLen;
            if (nameEnd > bytes.length) {
                throw new Error("Truncated ZIP entry filename.");
            }

            const isUtf8 = Boolean(flags & 0x0800);
            const rawPath = decodeFilename(bytes.subarray(nameStart, nameEnd), isUtf8);

            cursor = nameEnd + extraLen + commentLen;

            // Skip directories and macOS resource fork metadata
            if (rawPath.endsWith("/") || rawPath.endsWith("\\")) {
                continue;
            }
            if (!isSafePath(rawPath)) {
                throw new Error("Unsafe file path detected inside ZIP archive.");
            }

            const fileName = baseName(rawPath);
            if (!fileName || fileName.startsWith("._") || rawPath.startsWith("__MACOSX/")) {
                continue;
            }

            // Only extract .srt files
            if (!/\.srt$/i.test(fileName)) {
                continue;
            }

            if (flags & 0x0001) {
                throw new Error("Password-protected ZIP archives are not supported.");
            }
            if (uncompSize > MAX_ENTRY_BYTES || compSize > MAX_ZIP_BYTES) {
                throw new Error("Subtitle file inside ZIP exceeds allowed size.");
            }

            // Read Local File Header to find exact data start
            if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== SIG_LFH) {
                throw new Error("Malformed ZIP local file header.");
            }
            const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
            const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
            const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
            const dataEnd = dataStart + compSize;

            if (dataEnd > bytes.length) {
                throw new Error("Truncated ZIP file payload.");
            }

            const compressedSlice = bytes.subarray(dataStart, dataEnd);
            let extractedBytes;

            if (method === 0) {
                extractedBytes = new Uint8Array(compressedSlice);
            } else if (method === 8) {
                extractedBytes = await inflateRaw(compressedSlice);
            } else {
                throw new Error(`Unsupported ZIP compression method (${method}).`);
            }

            if (extractedBytes.byteLength === 0) {
                continue;
            }

            totalExtracted += extractedBytes.byteLength;
            if (totalExtracted > MAX_TOTAL_OUT_BYTES) {
                throw new Error("Total extracted subtitle size exceeds safety limit.");
            }

            srtEntries.push({
                path: rawPath,
                name: fileName,
                bytes: extractedBytes,
                size: extractedBytes.byteLength
            });
        }

        if (srtEntries.length === 0) {
            throw new Error("No .srt subtitle file was found inside the downloaded ZIP.");
        }

        return srtEntries;
    }

    return { extractSrtFiles };
})();
