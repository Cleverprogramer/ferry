import { afterEach, describe, expect, it } from 'bun:test';
import {
  clear,
  copyElement,
  copyImage,
  copyItems,
  copyJson,
  readClipboard,
  readFiles,
  readHtml,
  readImage,
  readText,
} from '../src/index';

const install = (clipboard: unknown) =>
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: clipboard,
  });
afterEach(() => {
  install(undefined);
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('shared operation options', () => {
  it('applies deadlines to reads and writes that never settle', async () => {
    const never = () => new Promise<never>(() => {});
    install({ readText: never, read: never, write: never, writeText: never });
    Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: class {} });
    for (const operation of [
      () => readText({ timeout: 15 }),
      () => readHtml({ timeout: 15 }),
      () => readImage({ timeout: 15 }),
      () => readFiles({ timeout: 15 }),
      () => readClipboard({ timeout: 15 }),
      () => clear({ timeout: 15 }),
      () => copyItems([{ 'text/plain': 'x' }], { timeout: 15 }),
      () => copyImage(new Blob(['x'], { type: 'image/png' }), { timeout: 15 }),
      () => copyJson({ x: 1 }, false, { timeout: 15 }),
      () => copyElement({ outerHTML: '<b>x</b>' } as Element, { timeout: 15 }),
    ]) {
      await expect(operation()).rejects.toMatchObject({ code: 'ABORTED' });
    }
  });
  it('honors pre-aborted signals without calling the clipboard', async () => {
    let calls = 0;
    install({
      readText: async () => {
        calls++;
        return 'x';
      },
    });
    const controller = new AbortController();
    controller.abort();
    await expect(readText({ signal: controller.signal, timeout: 100 })).rejects.toMatchObject({
      code: 'ABORTED',
    });
    expect(calls).toBe(0);
  });
  it('cancels while retrieving an item representation', async () => {
    install({
      read: async () => [{ types: ['text/plain'], getType: () => new Promise(() => {}) }],
    });
    await expect(readClipboard({ timeout: 15 })).rejects.toMatchObject({ code: 'ABORTED' });
  });
});
