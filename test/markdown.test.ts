import { afterEach, describe, expect, it } from 'bun:test';
import { copyMarkdown, readMarkdown } from '../src/index';

const setClipboard = (value: unknown) =>
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value });
const setClipboardItem = (value: unknown) =>
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value });

afterEach(() => {
  setClipboard(undefined);
  setClipboardItem(undefined);
});

describe('Markdown clipboard helpers', () => {
  it('writes Markdown and plain-text representations together', async () => {
    let written: Record<string, Blob> = {};
    setClipboardItem(
      class {
        constructor(data: Record<string, Blob>) {
          written = data;
        }
      },
    );
    setClipboard({ write: async () => {} });
    await copyMarkdown('# Heading');
    expect(await written['text/markdown'].text()).toBe('# Heading');
    expect(await written['text/plain'].text()).toBe('# Heading');
  });

  it('falls back to a plain-text write when rich item writes are unavailable', async () => {
    const written: string[] = [];
    setClipboard({ writeText: async (text: string) => written.push(text) });
    await copyMarkdown('**Hello**');
    expect(written).toEqual(['**Hello**']);
  });

  it('prefers Markdown, then plain clipboard item text', async () => {
    setClipboardItem(class {});
    setClipboard({
      read: async () => [
        {
          types: ['text/plain', 'text/markdown'],
          getType: async (type: string) => new Blob([type === 'text/markdown' ? '# MD' : 'plain']),
        },
      ],
    });
    expect(await readMarkdown()).toBe('# MD');
    setClipboard({
      read: async () => [{ types: ['text/plain'], getType: async () => new Blob(['plain']) }],
    });
    expect(await readMarkdown()).toBe('plain');
  });

  it('falls back to readText when item reads are unavailable', async () => {
    setClipboard({ readText: async () => 'plain text' });
    expect(await readMarkdown()).toBe('plain text');
  });
});
