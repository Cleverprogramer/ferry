import { describe, expect, it } from 'bun:test';
import { parsePaste } from '../src/index';

describe('parsePaste', () => {
  it('extracts text, markup and multiple files from the event', () => {
    const files = [new File(['a'], 'a.txt'), new File(['b'], 'b.txt')];
    const values: Record<string, string> = {
      'text/plain': 'hello',
      'text/html': '<b>hello</b>',
      'application/x-example': '{"value":1}',
      'text/uri-list': 'https://example.test/item',
    };
    const data = {
      types: [...Object.keys(values), 'Files'],
      getData: (type: string) => values[type] ?? '',
      files,
    };
    const event = { clipboardData: data } as unknown as ClipboardEvent;
    expect(parsePaste(event)).toEqual({
      text: 'hello',
      html: '<b>hello</b>',
      files,
      custom: {
        'application/x-example': '{"value":1}',
        'text/uri-list': 'https://example.test/item',
      },
    });
  });
  it('accepts a DataTransfer and handles missing clipboard data', () => {
    const data = { types: [], getData: () => '', files: [] } as unknown as DataTransfer;
    expect(parsePaste(data)).toEqual({ text: '', html: '', files: [], custom: {} });
    expect(parsePaste(null)).toEqual({ text: '', html: '', files: [], custom: {} });
    expect(parsePaste({ clipboardData: null } as ClipboardEvent)).toEqual({
      text: '',
      html: '',
      files: [],
      custom: {},
    });
  });
});
