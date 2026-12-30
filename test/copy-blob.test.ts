import { afterEach, describe, expect, it } from 'bun:test';
import { copyBlob, createClipboard, readBlob } from '../src/index';

class Item {
  constructor(public data: Record<string, Blob>) {}
  get types() {
    return Object.keys(this.data);
  }
  async getType(type: string) {
    return this.data[type];
  }
}
afterEach(() => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('copyBlob and readBlob', () => {
  it('round-trips a typed payload and applies an explicit MIME type', async () => {
    let items: Item[] = [];
    Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: Item });
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (next: Item[]) => {
          items = next;
        },
        read: async () => items,
        writeText: async () => {},
      },
    });
    await copyBlob(new Blob(['pdf'], { type: 'application/octet-stream' }), {
      type: 'application/pdf',
    });
    expect(items[0].types).toEqual(['application/pdf']);
    expect(await (await readBlob('application/pdf')).text()).toBe('pdf');
  });
  it('rejects missing MIME types and absent formats', async () => {
    Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: Item });
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async () => {},
        read: async () => [],
        writeText: async () => {},
      },
    });
    await expect(copyBlob(new Blob(['x']))).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
    await expect(readBlob('application/pdf')).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
  });
  it('supports both helpers through a configured client', async () => {
    let items: Item[] = [];
    Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: Item });
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (next: Item[]) => {
          items = next;
        },
        read: async () => items,
        writeText: async () => {},
      },
    });
    const client = createClipboard({ timeout: 100 });
    await client.copyBlob(new Blob(['data'], { type: 'application/json' }));
    expect(await (await client.readBlob('application/json')).text()).toBe('data');
  });
});
