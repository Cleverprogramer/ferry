import { afterEach, describe, expect, it } from 'bun:test';
import { CLIPBOARD_SNAPSHOT_VERSION, restoreClipboard, snapshotClipboard } from '../src/snapshots';
import type { ClipboardFormats } from '../src/index';

class MockClipboardItem {
  readonly types: string[];

  constructor(readonly formats: Record<string, Blob>) {
    this.types = Object.keys(formats);
  }

  getType(type: string): Promise<Blob> {
    const blob = this.formats[type];
    return blob ? Promise.resolve(blob) : Promise.reject(new Error('missing type'));
  }
}

const item = (formats: ClipboardFormats) => {
  const blobs = Object.fromEntries(
    Object.entries(formats).map(([type, value]) => [
      type,
      typeof value === 'string' ? new Blob([value], { type }) : value,
    ]),
  );
  return new MockClipboardItem(blobs);
};

const setClipboard = (items: MockClipboardItem[]) => {
  let written: MockClipboardItem[] = [];
  Object.defineProperty(globalThis, 'ClipboardItem', {
    configurable: true,
    value: MockClipboardItem,
  });
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: {
      read: async () => items,
      write: async (next: MockClipboardItem[]) => {
        written = next;
      },
    },
  });
  return { getWritten: () => written };
};

afterEach(() => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('clipboard snapshots', () => {
  it('round-trips item boundaries, MIME types, text and binary payloads', async () => {
    const source = [
      item({
        'text/plain': 'hello ferry',
        'application/x-bytes': new Blob([new Uint8Array([0, 255, 1, 42])], {
          type: 'application/x-bytes',
        }),
      }),
      item({ 'text/html': '<strong>hello</strong>' }),
    ];
    const clipboard = setClipboard(source);

    const snapshot = await snapshotClipboard({ maxBytes: 100 });
    expect(snapshot.version).toBe(CLIPBOARD_SNAPSHOT_VERSION);
    expect(snapshot.items).toHaveLength(2);
    expect(Object.keys(snapshot.items[0])).toEqual(['text/plain', 'application/x-bytes']);
    expect(snapshot.items[0]['application/x-bytes'].encoding).toBe('base64');

    await restoreClipboard(snapshot, { maxBytes: 100 });
    const written = clipboard.getWritten();
    expect(written).toHaveLength(2);
    expect(await written[0].getType('text/plain').then((blob) => blob.text())).toBe('hello ferry');
    expect([
      ...new Uint8Array(
        await written[0].getType('application/x-bytes').then((blob) => blob.arrayBuffer()),
      ),
    ]).toEqual([0, 255, 1, 42]);
    expect(await written[1].getType('text/html').then((blob) => blob.text())).toBe(
      '<strong>hello</strong>',
    );
  });

  it('rejects unsupported versions, malformed payloads and empty restore input', async () => {
    setClipboard([]);
    await expect(restoreClipboard({ version: 2, items: [] })).rejects.toMatchObject({
      code: 'INVALID_PAYLOAD',
    });
    await expect(
      restoreClipboard({
        version: 1,
        items: [{ 'text/plain': { encoding: 'base64', data: '%%%' } }],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
    await expect(restoreClipboard({ version: 1, items: [] })).rejects.toMatchObject({
      code: 'INVALID_PAYLOAD',
    });
  });

  it('enforces capture and restore size limits before writing', async () => {
    const clipboard = setClipboard([item({ 'text/plain': 'four' })]);
    await expect(snapshotClipboard({ maxBytes: 3 })).rejects.toMatchObject({
      code: 'INVALID_PAYLOAD',
    });
    await expect(
      restoreClipboard(
        {
          version: 1,
          items: [{ 'text/plain': { encoding: 'base64', data: 'Zm91cg==' } }],
        },
        { maxBytes: 3 },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
    await expect(snapshotClipboard({ maxBytes: -1 })).rejects.toMatchObject({
      code: 'INVALID_PAYLOAD',
    });
    expect(clipboard.getWritten()).toEqual([]);
  });
});
