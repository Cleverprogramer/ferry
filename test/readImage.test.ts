import { afterEach, describe, expect, it } from 'bun:test';
import { readImage, readImages, FerryError } from '../src/index';

const setClipboard = (value: unknown) => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value,
  });
};

const makeItem = (types: string[]) => ({
  types,
  getType: async (type: string) => new Blob(['x'], { type }),
});

// happy-dom does not implement ClipboardItem; the stub only needs to exist.
Object.defineProperty(globalThis, 'ClipboardItem', {
  configurable: true,
  value: class {},
});

afterEach(() => setClipboard(undefined));

describe('readImage', () => {
  it('returns the first image blob on the clipboard', async () => {
    setClipboard({ read: async () => [makeItem(['text/plain', 'image/png'])] });

    const blob = await readImage();
    expect(blob.type).toBe('image/png');
  });

  it('rejects with INVALID_PAYLOAD when only text is present', async () => {
    setClipboard({ read: async () => [makeItem(['text/plain'])] });

    try {
      await readImage();
      expect.unreachable();
    } catch (err) {
      expect((err as FerryError).code).toBe('INVALID_PAYLOAD');
    }
  });

  it('rejects with PERMISSION_DENIED when reading is blocked', async () => {
    setClipboard({
      read: async () => {
        throw new Error('NotAllowedError');
      },
    });

    try {
      await readImage();
      expect.unreachable();
    } catch (err) {
      expect((err as FerryError).code).toBe('PERMISSION_DENIED');
    }
  });

  it('rejects with UNSUPPORTED where clipboard.read is missing', async () => {
    setClipboard({ writeText: async () => {} });

    try {
      await readImage();
      expect.unreachable();
    } catch (err) {
      expect((err as FerryError).code).toBe('UNSUPPORTED');
    }
  });
});

describe('readImages', () => {
  it('returns every image across item boundaries and skips other formats', async () => {
    setClipboard({
      read: async () => [
        {
          types: ['text/plain', 'image/png', 'image/jpeg'],
          getType: async (type: string) => new Blob([type], { type }),
        },
        {
          types: ['image/webp'],
          getType: async (type: string) => new Blob([type], { type }),
        },
      ],
    });
    expect((await readImages()).map((blob) => blob.type)).toEqual([
      'image/png',
      'image/jpeg',
      'image/webp',
    ]);
  });

  it('returns an empty array when no image exists', async () => {
    setClipboard({ read: async () => [makeItem(['text/plain', 'text/html'])] });
    expect(await readImages()).toEqual([]);
  });

  it('preserves abort and permission errors', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(readImages({ signal: controller.signal })).rejects.toMatchObject({
      code: 'ABORTED',
    });
    setClipboard({
      read: async () => {
        throw new Error('blocked');
      },
    });
    await expect(readImages()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  });
});
