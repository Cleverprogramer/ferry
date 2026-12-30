import { afterEach, describe, expect, it } from 'bun:test';
import { createClipboard } from '../src/index';

afterEach(() => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('clipboard client history', () => {
  it('is opt-in and keeps only the configured number of copies', async () => {
    const written: string[] = [];
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          written.push(text);
        },
      },
    });
    const client = createClipboard({ historyLimit: 2 });
    await client.copy('one');
    await client.copy('two');
    await client.copy('three');
    expect(client.getHistory().map((entry) => entry.text)).toEqual(['two', 'three']);
    const entry = client.getHistory()[0];
    await client.replay(entry.id);
    expect(written.at(-1)).toBe('two');
    expect(client.getHistory()).toHaveLength(2);
  });
  it('keeps rich content and can clear all entries', async () => {
    let written: Record<string, Blob> = {};
    Object.defineProperty(globalThis, 'ClipboardItem', {
      configurable: true,
      value: class {
        constructor(public data: Record<string, Blob>) {}
      },
    });
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {},
        write: async (items: Array<{ data: Record<string, Blob> }>) => {
          written = items[0].data;
        },
      },
    });
    const client = createClipboard({ historyLimit: 2 });
    await client.copy('plain', { html: '<b>rich</b>', text: 'plain' });
    expect(client.getHistory()[0]).toMatchObject({ text: 'plain', html: '<b>rich</b>' });
    await client.replay(client.getHistory()[0].id);
    expect(await written['text/html'].text()).toBe('<b>rich</b>');
    client.clearHistory();
    expect(client.getHistory()).toEqual([]);
    await expect(client.replay(1)).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
  });
  it('does not store copies when history is disabled', async () => {
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} },
    });
    const client = createClipboard();
    await client.copy('private by default');
    expect(client.getHistory()).toEqual([]);
  });
});

it('preserves quoted CSV and rich HTML when replaying table history', async () => {
  let written: Record<string, Blob> = {};
  Object.defineProperty(globalThis, 'ClipboardItem', {
    configurable: true,
    value: class {
      constructor(public data: Record<string, Blob>) {}
    },
  });
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async () => {},
      write: async (items: Array<{ data: Record<string, Blob> }>) => {
        written = items[0].data;
      },
    },
  });
  const client = createClipboard({ historyLimit: 3 });
  await client.copyTable(
    [
      ['Name', 'Value'],
      ['a,b', 'q"z'],
    ],
    { format: 'csv' },
  );
  const entry = client.getHistory()[0];
  expect(entry.text).toBe('Name,Value\r\n"a,b","q""z"');
  expect(entry.html).toContain('<td>a,b</td>');
  await client.replay(entry.id);
  expect(await written['text/plain'].text()).toBe(entry.text);
  expect(await written['text/html'].text()).toBe(entry.html);
});
