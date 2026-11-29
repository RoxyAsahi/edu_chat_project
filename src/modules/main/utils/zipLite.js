const zlib = require('zlib');

/**
 * A small zip writer and reader on top of Node's zlib, for the learning-record
 * backup file and for reading Office files (.pptx). No dependency.
 *
 * Writer: stored or deflated entries, UTF-8 names, no zip64 (files < 4 GB).
 * Reader: stored and deflated entries from the central directory; refuses
 * encrypted entries, zip64, names that climb out of the archive, and archives
 * that would unpack past the size limits (so a crafted file cannot fill memory).
 */

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const METHOD_STORE = 0;
const METHOD_DEFLATE = 8;

const DEFAULT_LIMITS = Object.freeze({
    maxEntries: 5000,
    maxEntryBytes: 128 * 1024 * 1024,
    maxTotalBytes: 256 * 1024 * 1024,
});

let crcTable = null;
function crc32(buf) {
    if (!crcTable) {
        crcTable = new Uint32Array(256);
        for (let n = 0; n < 256; n += 1) {
            let c = n;
            for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            crcTable[n] = c >>> 0;
        }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const year = Math.max(1980, d.getFullYear());
    return {
        time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
        date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    };
}

function cleanEntryName(name) {
    const n = String(name || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!n || n.split('/').some((part) => part === '..')) return '';
    return n;
}

/**
 * @param {{name: string, data: Buffer|string}[]} entries
 * @param {{date?: Date}} [options]
 * @returns {Buffer}
 */
function createZip(entries = [], { date = new Date() } = {}) {
    const { time, date: dosDate } = dosDateTime(date);
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const entry of entries) {
        const name = cleanEntryName(entry?.name);
        if (!name) throw new Error(`zip entry name is not allowed: ${entry?.name}`);
        const nameBuf = Buffer.from(name, 'utf8');
        const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data ?? ''), 'utf8');
        const deflated = zlib.deflateRawSync(data);
        const useDeflate = deflated.length < data.length;
        const body = useDeflate ? deflated : data;
        const method = useDeflate ? METHOD_DEFLATE : METHOD_STORE;
        const crc = crc32(data);

        const local = Buffer.alloc(30);
        local.writeUInt32LE(SIG_LOCAL, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(FLAG_UTF8, 6);
        local.writeUInt16LE(method, 8);
        local.writeUInt16LE(time, 10);
        local.writeUInt16LE(dosDate, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(body.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        local.writeUInt16LE(0, 28);
        locals.push(local, nameBuf, body);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(SIG_CENTRAL, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(FLAG_UTF8, 8);
        central.writeUInt16LE(method, 10);
        central.writeUInt16LE(time, 12);
        central.writeUInt16LE(dosDate, 14);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(body.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(nameBuf.length, 28);
        central.writeUInt32LE(offset, 42);
        centrals.push(central, nameBuf);

        offset += local.length + nameBuf.length + body.length;
    }
    const cd = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(SIG_END, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(cd.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cd, end]);
}

function zipError(message) {
    const error = new Error(message);
    error.code = 'EZIP';
    return error;
}

function findEnd(buf) {
    const min = Math.max(0, buf.length - 22 - 0xffff);
    for (let i = buf.length - 22; i >= min; i -= 1) {
        if (buf.readUInt32LE(i) === SIG_END) return i;
    }
    return -1;
}

/**
 * Lists entries and unpacks the ones `only(name)` accepts (all by default).
 * @param {Buffer} buf
 * @param {{only?: (name: string) => boolean, limits?: object}} [options]
 * @returns {Map<string, Buffer>}
 */
function readZip(buf, { only = null, limits = {} } = {}) {
    if (!Buffer.isBuffer(buf) || buf.length < 22) throw zipError('不是有效的压缩文件');
    const lim = { ...DEFAULT_LIMITS, ...limits };
    const endAt = findEnd(buf);
    if (endAt < 0) throw zipError('不是有效的压缩文件');
    const count = buf.readUInt16LE(endAt + 10);
    const cdSize = buf.readUInt32LE(endAt + 12);
    const cdOffset = buf.readUInt32LE(endAt + 16);
    if (count === 0xffff || cdOffset === 0xffffffff) throw zipError('不支持超大压缩文件');
    if (count > lim.maxEntries) throw zipError('压缩文件里的文件太多');
    if (cdOffset + cdSize > buf.length) throw zipError('压缩文件不完整');

    const out = new Map();
    let total = 0;
    let p = cdOffset;
    for (let i = 0; i < count; i += 1) {
        if (p + 46 > buf.length || buf.readUInt32LE(p) !== SIG_CENTRAL) throw zipError('压缩文件目录损坏');
        const flags = buf.readUInt16LE(p + 8);
        const method = buf.readUInt16LE(p + 10);
        const crc = buf.readUInt32LE(p + 16);
        const csize = buf.readUInt32LE(p + 20);
        const usize = buf.readUInt32LE(p + 24);
        const nameLen = buf.readUInt16LE(p + 28);
        const extraLen = buf.readUInt16LE(p + 30);
        const commentLen = buf.readUInt16LE(p + 32);
        const localAt = buf.readUInt32LE(p + 42);
        const rawName = buf.subarray(p + 46, p + 46 + nameLen);
        const name = rawName.toString(flags & FLAG_UTF8 ? 'utf8' : 'latin1');
        p += 46 + nameLen + extraLen + commentLen;

        if (name.endsWith('/')) continue; // folder
        const clean = cleanEntryName(name);
        if (!clean) throw zipError(`压缩文件里有不安全的文件名：${name}`);
        if (only && !only(clean)) continue;
        if (flags & 0x1) throw zipError('不支持加密的压缩文件');
        if (csize === 0xffffffff || usize === 0xffffffff) throw zipError('不支持超大压缩文件');
        if (usize > lim.maxEntryBytes) throw zipError(`压缩文件里的 ${clean} 太大`);
        total += usize;
        if (total > lim.maxTotalBytes) throw zipError('压缩文件解开后太大');

        if (localAt + 30 > buf.length || buf.readUInt32LE(localAt) !== SIG_LOCAL) throw zipError('压缩文件内容损坏');
        const dataAt = localAt + 30 + buf.readUInt16LE(localAt + 26) + buf.readUInt16LE(localAt + 28);
        if (dataAt + csize > buf.length) throw zipError('压缩文件不完整');
        const body = buf.subarray(dataAt, dataAt + csize);
        let data;
        if (method === METHOD_STORE) {
            data = Buffer.from(body);
        } else if (method === METHOD_DEFLATE) {
            try {
                data = zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, usize) });
            } catch (_error) {
                throw zipError(`压缩文件里的 ${clean} 解不开`);
            }
        } else {
            throw zipError(`不支持的压缩方式（${method}）`);
        }
        if (data.length !== usize || crc32(data) !== crc) throw zipError(`压缩文件里的 ${clean} 已损坏`);
        out.set(clean, data);
    }
    return out;
}

module.exports = {
    createZip,
    readZip,
    crc32,
    DEFAULT_LIMITS,
};
