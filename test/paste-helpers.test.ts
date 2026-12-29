import { describe, expect, it } from 'bun:test';
import { parsePaste } from '../src/index';

describe('parsePaste', () => {
  it('extracts text, markup and multiple files from the event', () => {
    const files = [new File(['a'], 'a.txt'), new File(['b'], 'b.txt')];
    const data = {
      getData: (type: string) => (type === 'text/plain' ? 'hello' : '<b>hello</b>'),
      files,
    };
    const event = { clipboardData: data } as unknown as ClipboardEvent;
    expect(parsePaste(event)).toEqual({ text: 'hello', html: '<b>hello</b>', files });
  });
  it('accepts a DataTransfer and handles missing clipboard data', () => {
    const data = { getData: () => '', files: [] } as unknown as DataTransfer;
    expect(parsePaste(data)).toEqual({ text: '', html: '', files: [] });
    expect(parsePaste(null)).toEqual({ text: '', html: '', files: [] });
    expect(parsePaste({ clipboardData: null } as ClipboardEvent)).toEqual({
      text: '',
      html: '',
      files: [],
    });
  });
});
