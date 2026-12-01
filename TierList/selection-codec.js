(function () {
    'use strict';

    // The positions are part of the .2b/.2z wire format and must not be reordered.
    const COLORS = 'BYPGRACDEFHIJKLMNOQSTUVWXZ';
    const MAX_DATA_BYTES = 1024 * 1024;
    const MAX_COMPRESSED_BYTES = MAX_DATA_BYTES * 2;
    const MAX_VARINT_BYTES = 128;
    const MAX_DECIMAL_DIGITS = 256;
    const MAX_DECKS = 100000;
    const MASK_64 = (1n << 64n) - 1n;
    const FORMAT_ERROR = '分享網址的牌組資料格式不正確。';
    const LIMIT_ERROR = '分享網址的牌組資料超過處理限制。';

    function requireCompression() {
        if (!window.fflate || typeof window.fflate.deflateSync !== 'function' ||
            typeof window.fflate.Inflate !== 'function') {
            throw new Error('網址壓縮元件尚未載入，請檢查網路連線後重新整理。');
        }
    }

    function writeVarint(bytes, value) {
        let count = 0;
        do {
            if (++count > MAX_VARINT_BYTES || bytes.length >= MAX_DATA_BYTES) throw new Error(LIMIT_ERROR);
            let byte = Number(value & 127n);
            value >>= 7n;
            if (value) byte |= 128;
            bytes.push(byte);
        } while (value);
    }

    function readVarint(data, cursor) {
        let value = 0n;
        let shift = 0n;
        for (let count = 0; count < MAX_VARINT_BYTES; count++) {
            if (cursor.offset >= data.length) throw new Error(FORMAT_ERROR);
            const byte = data[cursor.offset++];
            value |= BigInt(byte & 127) << shift;
            if (!(byte & 128)) {
                if (count && !(byte & 127)) throw new Error(FORMAT_ERROR);
                return value;
            }
            shift += 7n;
        }
        throw new Error(LIMIT_ERROR);
    }

    function crc32(data) {
        let crc = 0xffffffff;
        for (const byte of data) {
            crc ^= byte;
            for (let bit = 0; bit < 8; bit++) {
                crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
            }
        }
        return (crc ^ 0xffffffff) >>> 0;
    }

    function withChecksum(bytes) {
        if (bytes.length + 4 > MAX_DATA_BYTES) throw new Error(LIMIT_ERROR);
        const data = new Uint8Array(bytes.length + 4);
        data.set(bytes);
        new DataView(data.buffer).setUint32(bytes.length, crc32(bytes), true);
        return data;
    }

    function verifyChecksum(data) {
        if (data.length > MAX_DATA_BYTES) throw new Error(LIMIT_ERROR);
        if (data.length < 5) throw new Error(FORMAT_ERROR);
        const bytes = data.subarray(0, data.length - 4);
        const expected = new DataView(data.buffer, data.byteOffset, data.byteLength)
            .getUint32(data.length - 4, true);
        if (crc32(bytes) !== expected) throw new Error('分享網址的資料損毀，完整性檢查失敗。');
        return bytes;
    }

    function encodeBase64(data) {
        let binary = '';
        for (let offset = 0; offset < data.length; offset += 8192) {
            binary += String.fromCharCode.apply(null, data.subarray(offset, offset + 8192));
        }
        return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function decodeBase64(value) {
        if (!value || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) {
            throw new Error(FORMAT_ERROR);
        }
        if (value.length > Math.ceil(MAX_COMPRESSED_BYTES * 4 / 3)) throw new Error(LIMIT_ERROR);
        const padded = value.replace(/-/g, '+').replace(/_/g, '/')
            .padEnd(Math.ceil(value.length / 4) * 4, '=');
        let binary;
        try {
            binary = atob(padded);
        } catch (error) {
            throw new Error(FORMAT_ERROR);
        }
        const bytes = Uint8Array.from(binary, function (char) { return char.charCodeAt(0); });
        if (encodeBase64(bytes) !== value) throw new Error(FORMAT_ERROR);
        return bytes;
    }

    function inflateBounded(input) {
        requireCompression();
        const chunks = [];
        let length = 0;
        try {
            const inflater = new window.fflate.Inflate(function (chunk) {
                length += chunk.length;
                if (length > MAX_DATA_BYTES) throw new Error(LIMIT_ERROR);
                chunks.push(chunk);
            });
            // Small input chunks bound the inflater's intermediate allocations.
            for (let offset = 0; offset < input.length; offset += 256) {
                inflater.push(input.subarray(offset, offset + 256), offset + 256 >= input.length);
            }
        } catch (error) {
            if (error.message === LIMIT_ERROR) throw error;
            throw new Error('分享網址的壓縮資料無法解壓縮。');
        }
        const data = new Uint8Array(length);
        let offset = 0;
        chunks.forEach(function (chunk) {
            data.set(chunk, offset);
            offset += chunk.length;
        });
        return data;
    }

    function compareIndexes(a, b) {
        if (a.startsWith('C') !== b.startsWith('C')) return a.startsWith('C') ? 1 : -1;
        return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
    }

    function writeIndex(bytes, index) {
        const isC = index.startsWith('C');
        const digits = isC ? index.slice(1) : index;
        if (digits.length > MAX_DECIMAL_DIGITS) throw new Error(LIMIT_ERROR);
        // Zero escapes C indexes whose leading zeroes must be preserved.
        if (isC && digits.length > 1 && digits[0] === '0') {
            // Zero escapes to sparse 64-bit blocks when any serial is at least 64.
            writeVarint(bytes, 0n);
            writeVarint(bytes, BigInt(digits.length));
            for (const digit of digits) bytes.push(digit.charCodeAt(0));
        } else {
            writeVarint(bytes, BigInt(digits) * 2n + (isC ? 1n : 0n));
        }
    }

    function readIndex(data, cursor) {
        const value = readVarint(data, cursor);
        if (value) {
            const digits = (value >> 1n).toString();
            if (digits.length > MAX_DECIMAL_DIGITS) throw new Error(LIMIT_ERROR);
            return (value & 1n ? 'C' : '') + digits;
        }
        const length = readVarint(data, cursor);
        if (length > BigInt(MAX_DECIMAL_DIGITS)) throw new Error(LIMIT_ERROR);
        if (length < 2n || length > BigInt(data.length - cursor.offset)) throw new Error(FORMAT_ERROR);
        let digits = '';
        for (let i = 0; i < Number(length); i++) {
            const byte = data[cursor.offset++];
            if (byte < 48 || byte > 57) throw new Error(FORMAT_ERROR);
            digits += String.fromCharCode(byte);
        }
        if (digits[0] !== '0') throw new Error(FORMAT_ERROR);
        return 'C' + digits;
    }

    function writeMasks(bytes, blocks) {
        const entries = Array.from(blocks.entries()).sort(function (a, b) {
            return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
        });
        if (entries.length === 1 && entries[0][0] === 0n) {
            writeVarint(bytes, entries[0][1]);
            return;
        }
        writeVarint(bytes, 0n);
        writeVarint(bytes, BigInt(entries.length));
        entries.forEach(function (entry) {
            writeVarint(bytes, entry[0]);
            writeVarint(bytes, entry[1]);
        });
    }

    function readMasks(data, cursor, addSerial) {
        const mask = readVarint(data, cursor);
        if (mask) {
            if (mask > MASK_64) throw new Error(FORMAT_ERROR);
            addSerial(0n, mask);
            return;
        }
        const count = readVarint(data, cursor);
        if (!count || count > BigInt(Math.floor((data.length - cursor.offset) / 2))) {
            throw new Error(FORMAT_ERROR);
        }
        let previous = -1n;
        for (let i = 0; i < Number(count); i++) {
            const block = readVarint(data, cursor);
            const blockMask = readVarint(data, cursor);
            if (block <= previous || !blockMask || blockMask > MASK_64) throw new Error(FORMAT_ERROR);
            if (count === 1n && block === 0n) throw new Error(FORMAT_ERROR);
            previous = block;
            addSerial(block, blockMask);
        }
    }

    function create(seriesIndexes) {
        const indexesBySeries = new Map();
        const seriesByIndex = new Map();
        let indexError = '';
        if (!Array.isArray(seriesIndexes) || !seriesIndexes.length) {
            indexError = '系列索引資料尚未載入。';
        } else {
            seriesIndexes.forEach(function (entry) {
                if (!/^[^-|]{3}$/.test(entry.id) || !/^(?:[1-9]\d*|C\d+)$/.test(entry.index)) {
                    indexError = '系列索引資料不正確，請檢查系列篩選表：' + entry.id;
                } else if (indexesBySeries.has(entry.id) || seriesByIndex.has(entry.index)) {
                    indexError = '系列 ID 或索引重複，請檢查系列篩選表：' + entry.id;
                } else {
                    indexesBySeries.set(entry.id, entry.index);
                    seriesByIndex.set(entry.index, entry.id);
                }
            });
        }

        function encode(ids) {
            requireCompression();
            if (indexError) throw new Error(indexError);
            const distinct = Array.from(new Set(ids));
            if (!distinct.length) throw new Error('請先選取牌組，再複製分享網址。');
            if (distinct.length > MAX_DECKS) throw new Error(LIMIT_ERROR);
            const groups = new Map();
            distinct.forEach(function (id) {
                const match = /^([^-|]{3})-([A-Z])(\d{2,})$/.exec(id);
                if (!match) throw new Error('牌組 ID 格式不正確，無法產生分享網址：' + id);
                const serialText = match[3].replace(/^0+(?=\d)/, '');
                if (serialText.padStart(2, '0') !== match[3]) {
                    throw new Error('牌組 ID 的序號格式不正確，無法產生分享網址：' + id);
                }
                if (serialText.length > MAX_DECIMAL_DIGITS) throw new Error(LIMIT_ERROR);
                const index = indexesBySeries.get(match[1]);
                if (!index) throw new Error('系列缺少索引，無法產生分享網址：' + match[1]);
                const color = COLORS.indexOf(match[2]);
                const serial = BigInt(serialText);
                const block = serial / 64n;
                const bit = serial % 64n;
                if (!groups.has(index)) groups.set(index, new Map());
                const colors = groups.get(index);
                if (!colors.has(color)) colors.set(color, new Map());
                const blocks = colors.get(color);
                blocks.set(block, (blocks.get(block) || 0n) | (1n << bit));
            });

            const bytes = [];
            Array.from(groups.keys()).sort(compareIndexes).forEach(function (index) {
                writeIndex(bytes, index);
                const colors = groups.get(index);
                let colorMask = 0n;
                colors.forEach(function (blocks, color) { colorMask |= 1n << BigInt(color); });
                writeVarint(bytes, colorMask);
                for (let color = 0; color < COLORS.length; color++) {
                    if (colors.has(color)) writeMasks(bytes, colors.get(color));
                }
            });
            const checked = withChecksum(bytes);
            const compressed = distinct.length >= 100;
            const data = compressed ? window.fflate.deflateSync(checked) : checked;
            if (data.length > MAX_COMPRESSED_BYTES) throw new Error(LIMIT_ERROR);
            return (compressed ? '.2z' : '.2b') + encodeBase64(data);
        }

        function decode(value) {
            if (!value || (value.slice(0, 3) !== '.2b' && value.slice(0, 3) !== '.2z')) {
                throw new Error('分享網址的格式不受支援；舊版分享網址已無法使用。');
            }
            if (indexError) throw new Error(indexError);
            const input = decodeBase64(value.slice(3));
            const data = value.startsWith('.2z') ? inflateBounded(input) : input;
            const bytes = verifyChecksum(data);
            const cursor = { offset: 0 };
            const ids = [];
            const seen = new Set();
            while (cursor.offset < bytes.length) {
                const index = readIndex(bytes, cursor);
                const series = seriesByIndex.get(index);
                if (!series) throw new Error('分享網址包含未知的系列索引：' + index);
                if (seen.has(index)) throw new Error(FORMAT_ERROR);
                seen.add(index);
                const colors = readVarint(bytes, cursor);
                if (!colors || colors >= (1n << BigInt(COLORS.length))) throw new Error(FORMAT_ERROR);
                for (let color = 0; color < COLORS.length; color++) {
                    if (!(colors & (1n << BigInt(color)))) continue;
                    readMasks(bytes, cursor, function (block, mask) {
                        for (let bit = 0n; bit < 64n; bit++) {
                            if (!(mask & (1n << bit))) continue;
                            const serial = (block * 64n + bit).toString();
                            if (serial.length > MAX_DECIMAL_DIGITS || ids.length >= MAX_DECKS) {
                                throw new Error(LIMIT_ERROR);
                            }
                            ids.push(series + '-' + COLORS[color] + serial.padStart(2, '0'));
                        }
                    });
                }
            }
            if (!ids.length) throw new Error(FORMAT_ERROR);
            return ids;
        }

        return { encode: encode, decode: decode };
    }

    window.SelectionCodec = { create: create };
}());
