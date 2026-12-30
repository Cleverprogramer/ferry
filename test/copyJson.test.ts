import { afterEach, describe, expect, it } from 'bun:test';
import { copyJson, FerryError, readJson } from '../src/index';

const setClipboard = (value: unknown) => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value,
  });
};

afterEach(() => setClipboard(undefined));

describe('copyJson', () => {
  it('copies compact JSON by default', async () => {
    const written: string[] = [];
    setClipboard({ writeText: async (t: string) => void written.push(t) });

    await copyJson({ a: 1, b: [2, 3] });
    expect(written).toEqual(['{"a":1,"b":[2,3]}']);
  });

  it('pretty-prints with two spaces when requested', async () => {
    const written: string[] = [];
    setClipboard({ writeText: async (t: string) => void written.push(t) });

    await copyJson({ a: 1 }, true);
    expect(written).toEqual(['{\n  "a": 1\n}']);
  });

  it('rejects with INVALID_PAYLOAD for unserializable values', async () => {
    setClipboard({ writeText: async () => {} });

    try {
      await copyJson({ big: 1n });
      expect.unreachable();
    } catch (err) {
      expect((err as FerryError).code).toBe('INVALID_PAYLOAD');
    }
  });
  it('rejects values that produce no JSON output and still copies null', async () => {
    const written: unknown[] = [];
    setClipboard({ writeText: async (text: unknown) => void written.push(text) });

    for (const value of [undefined, () => {}, Symbol('value')]) {
      await expect(copyJson(value)).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
    }
    await copyJson(null);
    expect(written).toEqual(['null']);
  });
});

describe('readJson', () => {
  it('parses clipboard JSON with an inferred type', async () => {
    setClipboard({ readText: async () => '{"a":1,"b":[2,3]}' });
    const result = await readJson<{ a: number; b: number[] }>();
    expect(result).toEqual({ a: 1, b: [2, 3] });
  });

  it('rejects invalid clipboard JSON as INVALID_PAYLOAD', async () => {
    setClipboard({ readText: async () => '{unfinished' });
    await expect(readJson()).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
  });

  it('preserves errors from reading the clipboard', async () => {
    setClipboard({
      readText: async () => {
        throw new Error('blocked');
      },
    });
    await expect(readJson()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  });
});
