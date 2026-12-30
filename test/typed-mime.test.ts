import { afterEach, describe, expect, it } from 'bun:test';
import { copyTyped, readTyped, typedMimeType } from '../src/index';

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

describe('typed MIME helpers', () => {
  it('creates stable validated MIME types', () => {
    expect(typedMimeType('invoice.v2')).toBe('application/vnd.ferry.invoice.v2+json');
    expect(() => typedMimeType('../secret')).toThrow('typed MIME name');
  });
  it('copies and reads typed JSON with a plain-text fallback', async () => {
    let stored: Item[] = [];
    Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: Item });
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (items: Item[]) => {
          stored = items;
        },
        read: async () => stored,
        writeText: async () => {},
      },
    });
    const data = { id: 7, tags: ['a', 'b'] };
    await copyTyped('record', data);
    expect(stored[0].types).toContain('text/plain');
    expect(await readTyped<typeof data>('record')).toEqual(data);
  });
  it('rejects unserializable, missing and malformed data', async () => {
    Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: Item });
    let stored: Item[] = [];
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (items: Item[]) => {
          stored = items;
        },
        read: async () => stored,
        writeText: async () => {},
      },
    });
    await expect(copyTyped('bad', 1n)).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
    await expect(readTyped('missing')).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
    stored = [new Item({ [typedMimeType('bad')]: new Blob(['{']) })];
    await expect(readTyped('bad')).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
  });
});
