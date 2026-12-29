import { afterEach, describe, expect, it } from 'bun:test';
import { copyToClipboard, copyWithResult } from '../src/index';

const install = (value: unknown) =>
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value });
afterEach(() => {
  install(undefined);
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('copyWithResult', () => {
  it('reports async text and attempts after retries', async () => {
    let calls = 0;
    install({
      writeText: async () => {
        if (++calls < 2) throw new Error('retry');
      },
    });
    expect(await copyWithResult('hello', { retries: 1, retryDelay: 0 })).toEqual({
      strategy: 'async-text',
      attempts: 2,
    });
    expect(await copyToClipboard('hello')).toBeUndefined();
  });
  it('reports async items for rich content', async () => {
    Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: class {} });
    install({ write: async () => {}, writeText: async () => {} });
    expect(await copyWithResult('<b>x</b>', true)).toEqual({
      strategy: 'async-items',
      attempts: 1,
    });
  });
  it('reports the legacy fallback', async () => {
    install({ writeText: async () => {} });
    const original = Object.getOwnPropertyDescriptor(document, 'execCommand');
    Object.defineProperty(document, 'execCommand', { configurable: true, value: () => true });
    try {
      expect(await copyWithResult('x', { prefer: 'fallback' })).toEqual({
        strategy: 'fallback',
        attempts: 1,
      });
    } finally {
      if (original) Object.defineProperty(document, 'execCommand', original);
      else Reflect.deleteProperty(document, 'execCommand');
    }
  });
});
