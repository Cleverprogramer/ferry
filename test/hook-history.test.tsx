(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

import { afterEach, describe, expect, it } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { get } from 'svelte/store';
import { useClipboard as useReactClipboard } from '../src/use-clipboard';
import { useClipboard as useVueClipboard } from '../src/use-clipboard-vue';
import { useClipboard as useSvelteClipboard } from '../src/use-clipboard-svelte';

const setClipboard = (value: unknown) => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value,
  });
};

afterEach(() => {
  setClipboard(undefined);
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('framework clipboard hook history', () => {
  it('retains bounded React copies, replays without duplicating, and clears', async () => {
    const written: string[] = [];
    setClipboard({
      writeText: async (text: string) => {
        if (text === 'bad') throw new Error('write failed');
        written.push(text);
      },
    });
    const { result } = renderHook(() => useReactClipboard({ copiedTimeout: 0, historyLimit: 2 }));

    await act(async () => {
      await result.current.copy('one');
      await result.current.copy('two');
      await result.current.copy('three');
      expect(await result.current.copy('bad')).toBe(false);
    });
    expect(result.current.history.map(({ text }) => text)).toEqual(['two', 'three']);
    await act(async () => {
      expect(await result.current.replay(result.current.history[0].id)).toBe(true);
    });
    expect(written.at(-1)).toBe('two');
    expect(result.current.history.map(({ text }) => text)).toEqual(['two', 'three']);
    act(() => result.current.clearHistory());
    expect(result.current.history).toEqual([]);
  });

  it('tracks Vue history as a ref and replays rich content', async () => {
    let written: Record<string, Blob> = {};
    Object.defineProperty(globalThis, 'ClipboardItem', {
      configurable: true,
      value: class {
        constructor(public data: Record<string, Blob>) {}
      },
    });
    setClipboard({
      writeText: async () => {},
      write: async (items: Array<{ data: Record<string, Blob> }>) => {
        written = items[0].data;
      },
    });
    const hook = useVueClipboard({ copiedTimeout: 0, historyLimit: 1 });

    await hook.copy('plain', { text: 'plain', html: '<b>rich</b>' });
    expect(hook.history.value.map(({ text, html }) => ({ text, html }))).toEqual([
      { text: 'plain', html: '<b>rich</b>' },
    ]);
    await hook.replay(hook.history.value[0].id);
    expect(await written['text/html'].text()).toBe('<b>rich</b>');
    expect(hook.history.value).toHaveLength(1);
    hook.clearHistory();
    expect(hook.history.value).toEqual([]);
  });

  it('exposes Svelte history as a readable store', async () => {
    const written: string[] = [];
    setClipboard({ writeText: async (text: string) => void written.push(text) });
    const hook = useSvelteClipboard({ copiedTimeout: 0, historyLimit: 1 });

    await hook.copy('first');
    await hook.copy('last');
    expect(get(hook.history).map(({ text }) => text)).toEqual(['last']);
    await hook.replay(get(hook.history)[0].id);
    expect(written.at(-1)).toBe('last');
    expect(get(hook.history)).toHaveLength(1);
    hook.clearHistory();
    expect(get(hook.history)).toEqual([]);
  });
});
