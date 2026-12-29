import { afterEach, describe, expect, it } from 'bun:test';
import { readClipboard } from '../src/index';

const install = (read: () => Promise<unknown[]>) => {
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: { read } });
};
afterEach(() => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
});

describe('readClipboard', () => {
  it('preserves item boundaries and MIME types', async () => {
    const plain = new Blob(['hello'], { type: 'text/plain' });
    const html = new Blob(['<b>hello</b>'], { type: 'text/html' });
    const image = new Blob(['png'], { type: 'image/png' });
    install(async () => [
      {
        types: ['text/plain', 'text/html'],
        getType: async (type: string) => (type === 'text/plain' ? plain : html),
      },
      { types: ['image/png'], getType: async () => image },
    ]);
    expect(await readClipboard()).toEqual([
      { 'text/plain': plain, 'text/html': html },
      { 'image/png': image },
    ]);
  });
  it('returns an empty list for an empty clipboard', async () => {
    install(async () => []);
    expect(await readClipboard()).toEqual([]);
  });
  it('reports unsupported and blocked reads', async () => {
    await expect(readClipboard()).rejects.toMatchObject({ code: 'UNSUPPORTED' });
    install(async () => {
      throw new Error('blocked');
    });
    await expect(readClipboard()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  });
  it('aborts while retrieving a representation', async () => {
    install(async () => [{ types: ['text/plain'], getType: () => new Promise(() => {}) }]);
    const controller = new AbortController();
    const result = readClipboard({ signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    await expect(result).rejects.toMatchObject({ code: 'ABORTED' });
  });
});
