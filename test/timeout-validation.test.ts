import { afterEach, describe, expect, it } from 'bun:test';
import { copyToClipboard, createClipboard, readText } from '../src/index';

afterEach(() => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
});

describe('timeout option validation', () => {
  it('rejects negative and non-finite timeouts for writes before clipboard access', async () => {
    let calls = 0;
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          calls++;
        },
      },
    });
    for (const timeout of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(copyToClipboard('x', { timeout })).rejects.toMatchObject({
        code: 'INVALID_PAYLOAD',
      });
    }
    expect(calls).toBe(0);
  });
  it('rejects invalid read and client defaults, and accepts zero', async () => {
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: { readText: async () => 'ok', writeText: async () => {} },
    });
    await expect(readText({ timeout: -10 })).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
    await expect(createClipboard({ timeout: Number.NaN }).readText()).rejects.toMatchObject({
      code: 'INVALID_PAYLOAD',
    });
    expect(await readText({ timeout: 0 })).toBe('ok');
  });
});
