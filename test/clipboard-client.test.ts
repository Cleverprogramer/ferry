import { afterEach, describe, expect, it } from 'bun:test';
import { createClipboard } from '../src/index';

const install = (value: unknown) =>
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value });
afterEach(() => {
  install(undefined);
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('createClipboard', () => {
  it('applies retry defaults and supports per-call overrides', async () => {
    let calls = 0;
    install({
      writeText: async () => {
        if (++calls % 2) throw new Error('temporary');
      },
    });
    const client = createClipboard({ retries: 1, retryDelay: 0 });
    expect(await client.copyWithResult('hello')).toEqual({ strategy: 'async-text', attempts: 2 });
    await expect(client.copy('hello', { retries: 0 })).rejects.toThrow('temporary');
  });
  it('applies deadlines to reads and lets callers override them', async () => {
    install({ readText: () => new Promise(() => {}) });
    const client = createClipboard({ timeout: 15 });
    await expect(client.readText()).rejects.toMatchObject({ code: 'ABORTED' });
    install({ readText: async () => 'ready' });
    expect(await client.readText({ timeout: 0 })).toBe('ready');
  });
  it('applies client defaults to JSON reads', async () => {
    install({ readText: () => new Promise(() => {}) });
    const client = createClipboard({ timeout: 15 });
    await expect(client.readJson()).rejects.toMatchObject({ code: 'ABORTED' });
  });
  it('preserves rich boolean copy behavior', async () => {
    let html = '';
    Object.defineProperty(globalThis, 'ClipboardItem', {
      configurable: true,
      value: class {
        constructor(public data: Record<string, Blob>) {}
      },
    });
    install({
      writeText: async () => {},
      write: async (items: Array<{ data: Record<string, Blob> }>) => {
        html = await items[0].data['text/html'].text();
      },
    });
    await createClipboard().copy('<b>hello</b>', true);
    expect(html).toBe('<b>hello</b>');
  });
});
