(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

import { describe, expect, it } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { get } from 'svelte/store';
import { usePaste as reactPaste } from '../src/use-clipboard';
import { usePaste as vuePaste } from '../src/use-clipboard-vue';
import { usePaste as sveltePaste } from '../src/use-clipboard-svelte';
import type { PasteEventLike } from '../src/index';

const event = {
  clipboardData: {
    types: ['text/plain'],
    getData: (type: string) => (type === 'text/plain' ? 'hello' : ''),
    files: [],
  },
  preventDefault: () => {},
} as unknown as PasteEventLike;

describe('usePaste', () => {
  it('updates React state and calls back synchronously', () => {
    let called = false;
    const { result } = renderHook(() =>
      reactPaste({
        onPaste: () => {
          called = true;
        },
      }),
    );
    act(() => result.current.handlePaste(event));
    expect(called).toBe(true);
    expect(result.current.content?.text).toBe('hello');
    act(() => result.current.reset());
    expect(result.current.content).toBeNull();
  });
  it('updates Vue refs and resets', () => {
    const { content, handlePaste, reset } = vuePaste();
    handlePaste(event);
    expect(content.value?.text).toBe('hello');
    reset();
    expect(content.value).toBeNull();
  });
  it('updates Svelte stores and resets', () => {
    const { content, handlePaste, reset } = sveltePaste();
    handlePaste(event);
    expect(get(content)?.text).toBe('hello');
    reset();
    expect(get(content)).toBeNull();
  });
});
