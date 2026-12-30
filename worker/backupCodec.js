// Versioned lossless cloud backup format. Binary gzip is stored as ASCII
// base64 in existing D1 TEXT rows; no schema change or external codec needed.
export const BACKUP_FORMAT_VERSION = 1;
export const MAX_BACKUP_DECODE_BYTES = 32 * 1024 * 1024;
const COMPRESSION_THRESHOLD = 4096;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const corrupt = () => new Error('Backup is incomplete, corrupted or uses an unsupported format.');
const positiveInt = (n, max) => Number.isSafeInteger(n) && n > 0 && n <= max;
async function hashBytes(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    n => n.toString(16).padStart(2, '0')).join('');
}
async function collect(stream, limit) {
  const reader = stream.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw corrupt();
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  const flat = new Uint8Array(size);
  let pos = 0;
  for (const chunk of chunks) { flat.set(chunk, pos); pos += chunk.byteLength; }
  return flat;
}
function source(bytes) {
  // Read as bounded chunks instead of loading an extra Blob/Response copy.
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset === bytes.byteLength) return controller.close();
      const end = Math.min(bytes.byteLength, offset + 65536);
      controller.enqueue(bytes.subarray(offset, end));
      offset = end;
    },
  });
}
function toBase64(bytes) {
  // Encode in small, 3-byte aligned pieces to avoid stack/argument limits.
  const out = [];
  for (let i = 0; i < bytes.length; i += 24576)
    out.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
  return out.join('');
}
function fromBase64(text) {
  if (text.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) throw corrupt();
  const decoded = atob(text);
  return Uint8Array.from(decoded, c => c.charCodeAt(0));
}

export async function encodeBackupPayload(json) {
  const bytes = encoder.encode(json);
  const sizeBytes = bytes.byteLength;
  // Large existing datasets must remain writable/restorable via the legacy raw
  // chunk format. The gzip limit applies only to the new versioned codec.
  if (!positiveInt(sizeBytes, MAX_BACKUP_DECODE_BYTES)) return { payload: json, sizeBytes };
  const sha256 = await hashBytes(bytes);
  if (sizeBytes >= COMPRESSION_THRESHOLD) {
    try {
      // gzip can expand incompressible input slightly; allow the bound for gzip
      // overhead, then keep raw when base64 storage would not save enough.
      const compressed = await collect(source(bytes).pipeThrough(new CompressionStream('gzip')), sizeBytes + Math.ceil(sizeBytes / 64) + 1024);
      const storedBytes = 4 * Math.ceil(compressed.byteLength / 3);
      if (storedBytes <= sizeBytes * .95) return {
        payload: toBase64(compressed),
        formatVersion: BACKUP_FORMAT_VERSION, encoding: 'gzip-base64',
        sizeBytes, storedBytes, compressedBytes: compressed.byteLength, sha256,
      };
    } catch {
      // A missing/failed native compressor must not block a legitimate write.
      // Raw versioned backups still retain the same digest and byte checks.
    }
  }
  return { payload: json, formatVersion: BACKUP_FORMAT_VERSION, encoding: 'raw',
    sizeBytes, storedBytes: sizeBytes, compressedBytes: null, sha256 };
}

export function assertBackupMeta(meta) {
  if (meta.formatVersion !== BACKUP_FORMAT_VERSION ||
      !positiveInt(meta.sizeBytes, MAX_BACKUP_DECODE_BYTES) ||
      !positiveInt(meta.storedBytes, MAX_BACKUP_DECODE_BYTES) ||
      !/^[0-9a-f]{64}$/.test(meta.sha256 || '')) throw corrupt();
  if (meta.encoding === 'raw') {
    if (meta.storedBytes !== meta.sizeBytes || meta.compressedBytes !== null) throw corrupt();
  } else if (meta.encoding === 'gzip-base64') {
    if (!positiveInt(meta.compressedBytes, MAX_BACKUP_DECODE_BYTES) ||
        meta.storedBytes !== 4 * Math.ceil(meta.compressedBytes / 3)) throw corrupt();
  } else throw corrupt();
}

export async function decodeBackupPayload(meta, chunks) {
  assertBackupMeta(meta);
  let bytes;
  if (meta.encoding === 'raw') {
    bytes = encoder.encode(chunks.join(''));
  } else {
    let index = 0, compressedCount = 0;
    const stream = new ReadableStream({
      pull(controller) {
        if (index === chunks.length) {
          if (compressedCount !== meta.compressedBytes) return controller.error(corrupt());
          return controller.close();
        }
        try {
          const chunk = chunks[index++];
          if (index < chunks.length && chunk.includes('=')) throw corrupt();
          const part = fromBase64(chunk);
          compressedCount += part.byteLength;
          if (compressedCount > meta.compressedBytes) throw corrupt();
          controller.enqueue(part);
        } catch (error) { controller.error(error); }
      },
    });
    try { bytes = await collect(stream.pipeThrough(new DecompressionStream('gzip')), meta.sizeBytes); }
    catch { throw corrupt(); }
  }
  if (bytes.byteLength !== meta.sizeBytes || await hashBytes(bytes) !== meta.sha256) throw corrupt();
  return decoder.decode(bytes);
}
