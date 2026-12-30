import { afterEach, describe, expect, it } from 'bun:test';
import { copyCanvas } from '../src/index';

afterEach(() => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('copyCanvas', () => {
  it('creates a PNG blob from the canvas in the write gesture', async () => {
    let payload: unknown;
    Object.defineProperty(globalThis, 'ClipboardItem', {
      configurable: true,
      value: class {
        data: Record<string, unknown>;
        constructor(data: Record<string, unknown>) {
          this.data = data;
          payload = data['image/png'];
        }
      },
    });
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (items: Array<{ data: Record<string, unknown> }>) => {
          await Promise.all(Object.values(items[0].data));
        },
      },
    });
    const blob = new Blob(['png'], { type: 'image/png' });
    const canvas = {
      toBlob: (callback: BlobCallback, type?: string) => {
        expect(type).toBe('image/png');
        callback(blob);
      },
    } as HTMLCanvasElement;
    await copyCanvas(canvas);
    expect(payload).toBeInstanceOf(Promise);
    await expect(payload as Promise<Blob>).resolves.toBe(blob);
  });
  it('reports encoding failures and invalid input', async () => {
    Object.defineProperty(globalThis, 'ClipboardItem', {
      configurable: true,
      value: class {
        constructor(public data: Record<string, unknown>) {}
      },
    });
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (items: Array<{ data: Record<string, unknown> }>) => {
          await Promise.all(Object.values(items[0].data));
        },
      },
    });
    const canvas = { toBlob: (callback: BlobCallback) => callback(null) } as HTMLCanvasElement;
    await expect(copyCanvas(canvas)).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
    await expect(copyCanvas({} as HTMLCanvasElement)).rejects.toMatchObject({
      code: 'INVALID_PAYLOAD',
    });
  });
});
