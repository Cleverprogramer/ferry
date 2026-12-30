import { afterEach, describe, expect, it } from 'bun:test';
import { copyElement, FerryError } from '../src/index';

const setClipboard = (value: unknown) => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value,
  });
};

afterEach(() => {
  setClipboard(undefined);
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('copyElement', () => {
  it('copies HTML and plain text representations by default', async () => {
    let written: Record<string, Blob> = {};
    Object.defineProperty(globalThis, 'ClipboardItem', {
      configurable: true,
      value: class {
        constructor(public data: Record<string, Blob>) {}
      },
    });
    setClipboard({
      writeText: async () => {},
      write: async (items: Array<{ data: Record<string, Blob> }>) => {
        written = items[0].data;
      },
    });
    const el = document.createElement('div');
    el.innerHTML = '<b>hi</b>';
    await copyElement(el);
    expect(await written['text/html'].text()).toBe('<div><b>hi</b></div>');
    expect(await written['text/plain'].text()).toBe('hi');
  });

  it('respects explicit HTML and text overrides', async () => {
    let written: Record<string, Blob> = {};
    Object.defineProperty(globalThis, 'ClipboardItem', {
      configurable: true,
      value: class {
        constructor(public data: Record<string, Blob>) {}
      },
    });
    setClipboard({
      writeText: async () => {},
      write: async (items: Array<{ data: Record<string, Blob> }>) => {
        written = items[0].data;
      },
    });
    await copyElement(document.createElement('div'), { html: '<i>custom</i>', text: 'custom' });
    expect(await written['text/html'].text()).toBe('<i>custom</i>');
    expect(await written['text/plain'].text()).toBe('custom');
  });

  it('rejects with INVALID_PAYLOAD for non-elements', async () => {
    setClipboard({ writeText: async () => {} });

    try {
      await copyElement('not-an-element' as unknown as Element);
      expect.unreachable();
    } catch (err) {
      expect((err as FerryError).code).toBe('INVALID_PAYLOAD');
    }
  });
});
