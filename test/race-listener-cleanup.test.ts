import { afterEach, describe, expect, it } from 'bun:test';
import { copyToClipboard } from '../src/index';

const originalAdd = AbortSignal.prototype.addEventListener;
const originalRemove = AbortSignal.prototype.removeEventListener;
afterEach(() => {
  AbortSignal.prototype.addEventListener = originalAdd;
  AbortSignal.prototype.removeEventListener = originalRemove;
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
});

describe('abort listener cleanup', () => {
  it('removes the internal race listener after a successful copy', async () => {
    const added: Array<{ signal: AbortSignal; listener: EventListenerOrEventListenerObject }> = [];
    const removed: Array<{ signal: AbortSignal; listener: EventListenerOrEventListenerObject }> =
      [];
    AbortSignal.prototype.addEventListener = function (type, listener, options) {
      if (type === 'abort' && listener) added.push({ signal: this, listener });
      return originalAdd.call(this, type, listener, options);
    };
    AbortSignal.prototype.removeEventListener = function (type, listener, options) {
      if (type === 'abort' && listener) removed.push({ signal: this, listener });
      return originalRemove.call(this, type, listener, options);
    };
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} },
    });
    await copyToClipboard('done');
    expect(added.length).toBeGreaterThan(0);
    expect(removed).toEqual(added);
  });
  it('removes the race listener when the operation rejects', async () => {
    const added: EventListenerOrEventListenerObject[] = [];
    const removed: EventListenerOrEventListenerObject[] = [];
    AbortSignal.prototype.addEventListener = function (type, listener, options) {
      if (type === 'abort' && listener) added.push(listener);
      return originalAdd.call(this, type, listener, options);
    };
    AbortSignal.prototype.removeEventListener = function (type, listener, options) {
      if (type === 'abort' && listener) removed.push(listener);
      return originalRemove.call(this, type, listener, options);
    };
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error('blocked');
        },
      },
    });
    await expect(copyToClipboard('fail')).rejects.toThrow('blocked');
    expect(removed).toEqual(added);
  });
});
