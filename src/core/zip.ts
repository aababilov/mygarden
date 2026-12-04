const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

export type ZipInputData = Uint8Array | ArrayBuffer | Blob | string;

export interface ZipWriteEntry {
  name: string;
  data: ZipInputData;
  date?: Date;
}

export interface ZipReadEntry {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] ?? 0;
    const t = CRC_TABLE[(c ^ b) & 0xff] ?? 0;
    c = t ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()): { dosTime: number; dosDate: number } {
  const yr = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((yr - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

async function toUint8Array(data: ZipInputData): Promise<Uint8Array<ArrayBuffer>> {
  if (data instanceof Uint8Array) return new Uint8Array(data);
  if (typeof data === 'string') return new Uint8Array(encoder.encode(data));
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (data && typeof data.arrayBuffer === 'function') {
    return new Uint8Array(await data.arrayBuffer());
  }
  throw new TypeError('Unsupported ZIP entry data type');
}

/** Create a standard ZIP Blob (STORE / method 0, UTF-8 filenames). */
export async function createZipBlob(entries: readonly ZipWriteEntry[]): Promise<Blob> {
  const localParts: Uint8Array<ArrayBuffer>[] = [];
  const centralParts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  let count = 0;

  for (const entry of entries || []) {
    const cleanName = String(entry.name || '').replace(/^\/+/, '');
    if (!cleanName || cleanName.includes('..') || cleanName.includes('\\')) {
      throw new Error(`Unsafe ZIP entry name: ${entry.name}`);
    }

    const nameBytes = encoder.encode(cleanName);
    const payload = await toUint8Array(entry.data);
    const sum = crc32(payload);
    const size = payload.length >>> 0;
    const { dosTime, dosDate } = dosDateTime(entry.date || new Date());

    // Local File Header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    // Central Directory Header (46 bytes + name)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset >>> 0, true);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, payload);
    centralParts.push(cdh);
    offset += lfh.length + payload.length;
    count++;
  }

  let cdSize = 0;
  for (const part of centralParts) cdSize += part.length;

  // End of Central Directory (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, count, true);
  ev.setUint16(10, count, true);
  ev.setUint32(12, cdSize >>> 0, true);
  ev.setUint32(16, offset >>> 0, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' });
}

async function inflateRaw(compBytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Browser does not support DEFLATE decompression (DecompressionStream)');
  }
  const stream = new Blob([compBytes])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

/** Parse a ZIP archive Blob (supports STORE method 0 and DEFLATE method 8). */
export async function parseZipBlob(blob: Blob): Promise<ZipReadEntry[]> {
  const ab = await blob.arrayBuffer();
  const bytes = new Uint8Array(ab);
  const view = new DataView(ab);

  const minOff = Math.max(0, bytes.length - 65557);
  let eocdOff = -1;
  for (let i = bytes.length - 22; i >= minOff; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen === bytes.length) {
        eocdOff = i;
        break;
      }
    }
  }
  if (eocdOff < 0) {
    throw new Error('File is not a valid ZIP archive');
  }

  const diskNum = view.getUint16(eocdOff + 4, true);
  const cdDisk = view.getUint16(eocdOff + 6, true);
  const entryCount = view.getUint16(eocdOff + 10, true);
  const cdSize = view.getUint32(eocdOff + 12, true);
  const cdOffset = view.getUint32(eocdOff + 16, true);

  if (diskNum !== 0 || cdDisk !== 0 || entryCount === 0xffff || cdOffset === 0xffffffff) {
    throw new Error('Multi-disk and Zip64 archives are not supported');
  }
  if (cdOffset + cdSize > eocdOff) {
    throw new Error('Corrupted ZIP central directory');
  }

  const out: ZipReadEntry[] = [];
  let ptr = cdOffset;

  for (let i = 0; i < entryCount; i++) {
    if (ptr + 46 > eocdOff || view.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error('Corrupted ZIP central directory entry');
    }

    const flags = view.getUint16(ptr + 8, true);
    const method = view.getUint16(ptr + 10, true);
    const expectedCrc = view.getUint32(ptr + 16, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);

    const nameBytes = bytes.subarray(ptr + 46, ptr + 46 + nameLen);
    const name = decoder.decode(nameBytes);
    ptr += 46 + nameLen + extraLen + commentLen;

    const segments = name.split('/');
    if (name.startsWith('/') || name.includes('\\') || segments.includes('..')) {
      throw new Error(`Unsafe path in ZIP archive: ${name}`);
    }
    if (!name || name.endsWith('/')) continue;
    if (flags & 0x0001) {
      throw new Error(`Encrypted ZIP archives are not supported (${name})`);
    }

    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`Corrupted ZIP local file header (${name})`);
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;

    if (dataEnd > bytes.length) {
      throw new Error(`Unexpected end of ZIP archive (${name})`);
    }

    const compBytes = new Uint8Array(bytes.subarray(dataStart, dataEnd));
    let extracted: Uint8Array<ArrayBuffer>;
    if (method === 0) {
      extracted = compBytes;
    } else if (method === 8) {
      extracted = await inflateRaw(compBytes);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for ${name}`);
    }

    if (crc32(extracted) !== expectedCrc) {
      throw new Error(`CRC-32 checksum mismatch for ${name}`);
    }

    out.push({ name, bytes: extracted });
  }

  return out;
}
