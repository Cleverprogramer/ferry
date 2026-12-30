import { afterEach, describe, expect, it } from 'bun:test';
import { copyTable, parseTable } from '../src/index';
import { listenPaste as tableListenPaste, parsePaste as tableParsePaste } from '../src/tables';

afterEach(() => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('table clipboard helpers', () => {
  it('exports paste helpers from the tables entry point', () => {
    expect(tableParsePaste(null)).toEqual({ text: '', html: '', files: [], custom: {} });
    expect(tableListenPaste).toBeTypeOf('function');
  });
  it('copies HTML and quoted CSV text', async () => {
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
    await copyTable(
      [
        ['A&B', 'a,"b"'],
        [null, 42],
      ],
      { format: 'csv' },
    );
    expect(await written['text/plain'].text()).toBe('A&B,"a,""b"""\r\n,42');
    expect(await written['text/html'].text()).toContain('<td>A&amp;B</td>');
  });
  it('parses CSV and TSV with quotes, empty cells and multiline values', () => {
    expect(parseTable('"a,b","line\nnext",\r\n"x""y",2,3', 'csv')).toEqual([
      ['a,b', 'line\nnext', ''],
      ['x"y', '2', '3'],
    ]);
    expect(parseTable('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseTable('')).toEqual([]);
    expect(() => parseTable('"unfinished', 'csv')).toThrow('unterminated');
  });
  it('prefers an HTML table in pasted content', () => {
    expect(
      parseTable({ text: 'fallback', html: '<table><tr><td>A</td><td>B</td></tr></table>' }),
    ).toEqual([['A', 'B']]);
  });
});
