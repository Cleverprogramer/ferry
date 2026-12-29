import { afterEach, describe, expect, it } from 'bun:test';
import { copyItems } from '../src/index';

class Item {
  constructor(public formats: Record<string, Blob>) {}
}
const install = (write: (items: Item[]) => Promise<void>) => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: { write },
  });
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: Item });
};
afterEach(() => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('copyItems', () => {
  it('writes grouped MIME representations', async () => {
    let written: Item[] = [];
    install(async (items) => {
      written = items;
    });
    const image = new Blob(['image'], { type: 'image/png' });
    await copyItems([
      { 'text/plain': 'hello', 'text/html': '<b>hello</b>' },
      { 'image/png': image },
    ]);
    expect(written).toHaveLength(2);
    expect(await written[0].formats['text/html'].text()).toBe('<b>hello</b>');
    expect(written[0].formats['text/plain'].type).toBe('text/plain');
    expect(written[1].formats['image/png']).toBe(image);
  });
  it('rejects empty items and unsupported environments', async () => {
    install(async () => {});
    await expect(copyItems([{}])).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
    Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
    await expect(copyItems([{ 'text/plain': 'x' }])).rejects.toMatchObject({ code: 'UNSUPPORTED' });
  });
  it('cancels a pending write', async () => {
    install(() => new Promise(() => {}));
    const controller = new AbortController();
    const result = copyItems([{ 'text/plain': 'x' }], { signal: controller.signal });
    controller.abort();
    await expect(result).rejects.toMatchObject({ code: 'ABORTED' });
  });
});
