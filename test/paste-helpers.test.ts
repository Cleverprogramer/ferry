import { describe, expect, it } from 'bun:test';
import { listenPaste, parsePaste } from '../src/index';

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
  it('listens synchronously and removes the listener during cleanup', () => {
    const target = new EventTarget();
    let calls = 0;
    let receivedText = '';
    const cleanup = listenPaste(target, (content) => {
      calls++;
      receivedText = content.text;
    });
    const event = new Event('paste', { cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: { types: ['text/plain'], getData: () => 'hello', files: [] },
    });
    target.dispatchEvent(event);
    expect(receivedText).toBe('hello');
    expect(event.defaultPrevented).toBe(false);
    cleanup();
    target.dispatchEvent(event);
    expect(calls).toBe(1);
  });
  it('optionally prevents the browser default paste behavior', () => {
    const target = new EventTarget();
    const event = new Event('paste', { cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: { types: [], getData: () => '', files: [] },
    });
    listenPaste(target, () => {}, { preventDefault: true });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
