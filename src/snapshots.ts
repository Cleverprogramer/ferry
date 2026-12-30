import {
  copyItems,
  FerryError,
  readClipboard,
  type ClipboardFormats,
  type ReadOptions,
} from './index';

export const CLIPBOARD_SNAPSHOT_VERSION = 1 as const;
const DEFAULT_CLIPBOARD_SNAPSHOT_MAX_BYTES = 5 * 1024 * 1024;

export interface ClipboardSnapshotPayload {
  encoding: 'base64';
  data: string;
}

export interface ClipboardSnapshot {
  version: typeof CLIPBOARD_SNAPSHOT_VERSION;
  items: Array<Record<string, ClipboardSnapshotPayload>>;
}

export interface ClipboardSnapshotOptions extends ReadOptions {
  /** Maximum combined payload size, in bytes. Defaults to 5 MiB. */
  maxBytes?: number;
}

const snapshotByteLimit = (value: number | undefined): number => {
  if (value === undefined) return DEFAULT_CLIPBOARD_SNAPSHOT_MAX_BYTES;
  if (!Number.isFinite(value) || value < 0) {
    throw new FerryError(
      'INVALID_PAYLOAD',
      'ferry: snapshot maxBytes must be a non-negative number',
    );
  }
  return Math.floor(value);
};

const encodeBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
};

const decodeBase64 = (value: unknown, remainingBytes: number): Uint8Array => {
  if (
    typeof value !== 'string' ||
    value.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  ) {
    throw new FerryError('INVALID_PAYLOAD', 'ferry: snapshot contains invalid base64 data');
  }
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const decodedLength = (value.length / 4) * 3 - padding;
  if (decodedLength > remainingBytes) {
    throw new FerryError('INVALID_PAYLOAD', 'ferry: clipboard snapshot exceeds the size limit');
  }
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

/** Capture MIME items into a versioned local snapshot, bounded by `maxBytes`. */
export const snapshotClipboard = async (
  options: ClipboardSnapshotOptions = {},
): Promise<ClipboardSnapshot> => {
  const { maxBytes: requestedMaxBytes, ...readOptions } = options;
  const maxBytes = snapshotByteLimit(requestedMaxBytes);
  const items = await readClipboard(readOptions);
  let totalBytes = 0;
  const snapshotItems: ClipboardSnapshot['items'] = [];
  for (const item of items) {
    const snapshotItem = Object.create(null) as Record<string, ClipboardSnapshotPayload>;
    for (const [type, blob] of Object.entries(item)) {
      totalBytes += blob.size;
      if (totalBytes > maxBytes) {
        throw new FerryError('INVALID_PAYLOAD', 'ferry: clipboard snapshot exceeds the size limit');
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (options.signal?.aborted) {
        throw new FerryError('ABORTED', 'ferry: clipboard snapshot was aborted');
      }
      snapshotItem[type] = { encoding: 'base64', data: encodeBase64(bytes) };
    }
    snapshotItems.push(snapshotItem);
  }
  return { version: CLIPBOARD_SNAPSHOT_VERSION, items: snapshotItems };
};

/** Restore a local snapshot after validating its version and combined payload size. */
export const restoreClipboard = async (
  snapshot: unknown,
  options: ClipboardSnapshotOptions = {},
): Promise<void> => {
  const { maxBytes: requestedMaxBytes, ...writeOptions } = options;
  const maxBytes = snapshotByteLimit(requestedMaxBytes);
  if (
    !snapshot ||
    typeof snapshot !== 'object' ||
    !('version' in snapshot) ||
    snapshot.version !== CLIPBOARD_SNAPSHOT_VERSION ||
    !('items' in snapshot) ||
    !Array.isArray(snapshot.items) ||
    snapshot.items.length === 0
  ) {
    throw new FerryError(
      'INVALID_PAYLOAD',
      'ferry: clipboard snapshot has an invalid version or shape',
    );
  }

  let totalBytes = 0;
  const items: ClipboardFormats[] = snapshot.items.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || !Object.keys(item).length) {
      throw new FerryError('INVALID_PAYLOAD', 'ferry: clipboard snapshot contains an invalid item');
    }
    const restored = Object.create(null) as ClipboardFormats;
    for (const [type, payload] of Object.entries(item)) {
      if (
        !type ||
        !payload ||
        typeof payload !== 'object' ||
        !('encoding' in payload) ||
        payload.encoding !== 'base64' ||
        !('data' in payload)
      ) {
        throw new FerryError(
          'INVALID_PAYLOAD',
          'ferry: clipboard snapshot contains an invalid payload',
        );
      }
      const bytes = decodeBase64(payload.data, maxBytes - totalBytes);
      totalBytes += bytes.byteLength;
      const buffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(buffer).set(bytes);
      restored[type] = new Blob([buffer], { type });
    }
    return restored;
  });
  await copyItems(items, writeOptions);
};
