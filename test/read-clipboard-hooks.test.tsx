(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

import { afterEach, describe, expect, it } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { get } from 'svelte/store';
import { useReadClipboard as reactRead } from '../src/use-clipboard';
import { useReadClipboard as vueRead } from '../src/use-clipboard-vue';
import { useReadClipboard as svelteRead } from '../src/use-clipboard-svelte';
import { useClipboard as reactCopy } from '../src/use-clipboard';
import { useClipboard as vueCopy } from '../src/use-clipboard-vue';
import { useClipboard as svelteCopy } from '../src/use-clipboard-svelte';

const setClipboard = (value: unknown) =>
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value });
afterEach(() => {
  setClipboard(undefined);
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: undefined });
});

describe('React useReadClipboard', () => {
  it('reads, reports loading and resets data', async () => {
    setClipboard({
      read: async () => [{ types: ['text/plain'], getType: async () => new Blob(['hello']) }],
    });
    const { result } = renderHook(() => reactRead());
    let readPromise!: ReturnType<typeof result.current.read>;
    act(() => {
      readPromise = result.current.read();
    });
    expect(result.current.loading).toBe(true);
    await act(async () => {
      await readPromise;
    });
    expect(result.current.data?.[0]['text/plain']).toBeInstanceOf(Blob);
    expect(result.current.loading).toBe(false);
    act(() => result.current.reset());
    expect(result.current.data).toBeNull();
  });
});

describe('Vue useReadClipboard', () => {
  it('reads data and surfaces blocked access', async () => {
    setClipboard({
      read: async () => [{ types: ['text/plain'], getType: async () => new Blob(['vue']) }],
    });
    const state = vueRead();
    expect(await state.read()).toHaveLength(1);
    expect(state.data.value?.[0]['text/plain']).toBeInstanceOf(Blob);
    setClipboard({
      read: async () => {
        throw new Error('blocked');
      },
    });
    expect(await state.read()).toBeNull();
    expect(state.error.value).toBeInstanceOf(Error);
    expect(state.error.value?.message).toBe('ferry: clipboard items could not be read');
  });
});

describe('Svelte useReadClipboard', () => {
  it('reads data and resets it', async () => {
    setClipboard({
      read: async () => [{ types: ['text/plain'], getType: async () => new Blob(['svelte']) }],
    });
    const state = svelteRead();
    expect(await state.read()).toHaveLength(1);
    expect(get(state.data)?.[0]['text/plain']).toBeInstanceOf(Blob);
    state.reset();
    expect(get(state.data)).toBeNull();
  });
});

describe('latest-started adapter copy state', () => {
  it('does not schedule copied resets for stale successes', async () => {
    const originalSetTimeout = window.setTimeout;
    const originalClearTimeout = window.clearTimeout;
    let scheduled = 0;
    window.setTimeout = (() => ++scheduled) as typeof window.setTimeout;
    window.clearTimeout = (() => {}) as typeof window.clearTimeout;

    try {
      const reactResolvers: Array<() => void> = [];
      setClipboard({
        writeText: () => new Promise<void>((resolve) => reactResolvers.push(resolve)),
      });
      const { result } = renderHook(() => reactCopy());
      let reactFirst!: Promise<boolean>;
      let reactSecond!: Promise<boolean>;
      act(() => {
        reactFirst = result.current.copy('first');
        reactSecond = result.current.copy('second');
      });
      await act(async () => {
        reactResolvers[1]!();
        await reactSecond;
      });
      await act(async () => {
        reactResolvers[0]!();
        await reactFirst;
      });
      expect(scheduled).toBe(1);

      const vueResolvers: Array<() => void> = [];
      setClipboard({
        writeText: () => new Promise<void>((resolve) => vueResolvers.push(resolve)),
      });
      const vueState = vueCopy();
      const vueFirst = vueState.copy('first');
      const vueSecond = vueState.copy('second');
      vueResolvers[1]!();
      await vueSecond;
      vueResolvers[0]!();
      await vueFirst;
      expect(scheduled).toBe(2);

      const svelteResolvers: Array<() => void> = [];
      setClipboard({
        writeText: () => new Promise<void>((resolve) => svelteResolvers.push(resolve)),
      });
      const svelteState = svelteCopy();
      const svelteFirst = svelteState.copy('first');
      const svelteSecond = svelteState.copy('second');
      svelteResolvers[1]!();
      await svelteSecond;
      svelteResolvers[0]!();
      await svelteFirst;
      expect(scheduled).toBe(3);
    } finally {
      window.setTimeout = originalSetTimeout;
      window.clearTimeout = originalClearTimeout;
    }
  });

  it('keeps the latest React result when an earlier request fails later', async () => {
    let rejectFirst!: (reason: Error) => void;
    let resolveSecond!: () => void;
    let calls = 0;
    setClipboard({
      writeText: () =>
        ++calls === 1
          ? new Promise<void>((_resolve, reject) => {
              rejectFirst = reject;
            })
          : new Promise<void>((resolve) => {
              resolveSecond = resolve;
            }),
    });
    const { result } = renderHook(() => reactCopy({ copiedTimeout: 0 }));
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    act(() => {
      first = result.current.copy('first');
      second = result.current.copy('second');
    });
    await act(async () => {
      resolveSecond();
      await second;
    });
    expect(result.current.loading).toBe(true);
    expect(result.current.copied).toBe(true);
    await act(async () => {
      rejectFirst(new Error('old failure'));
      await first;
    });
    expect(result.current.copied).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it('keeps the latest Vue and Svelte results when older copies settle later', async () => {
    for (const kind of ['vue', 'svelte'] as const) {
      let rejectFirst!: (reason: Error) => void;
      let resolveSecond!: () => void;
      let calls = 0;
      setClipboard({
        writeText: () =>
          ++calls === 1
            ? new Promise<void>((_resolve, reject) => {
                rejectFirst = reject;
              })
            : new Promise<void>((resolve) => {
                resolveSecond = resolve;
              }),
      });
      if (kind === 'vue') {
        const state = vueCopy({ copiedTimeout: 0 });
        const first = state.copy('first');
        const second = state.copy('second');
        resolveSecond();
        await second;
        expect(state.loading.value).toBe(true);
        rejectFirst(new Error('old failure'));
        await first;
        expect(state.copied.value).toBe(true);
        expect(state.error.value).toBeNull();
        expect(state.loading.value).toBe(false);
      } else {
        const state = svelteCopy({ copiedTimeout: 0 });
        const first = state.copy('first');
        const second = state.copy('second');
        resolveSecond();
        await second;
        expect(get(state.loading)).toBe(true);
        rejectFirst(new Error('old failure'));
        await first;
        expect(get(state.copied)).toBe(true);
        expect(get(state.error)).toBeNull();
        expect(get(state.loading)).toBe(false);
      }
    }
  });
});
