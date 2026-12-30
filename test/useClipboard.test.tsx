(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

import { afterEach, describe, expect, it } from 'bun:test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useClipboard } from '../src/use-clipboard';

const setClipboard = (value: unknown) => {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value,
  });
};

afterEach(() => setClipboard(undefined));

describe('useClipboard', () => {
  it('copies through the underlying API and flips copied to true', async () => {
    const written: string[] = [];
    setClipboard({ writeText: async (t: string) => void written.push(t) });

    const { result } = renderHook(() => useClipboard({ copiedTimeout: 0 }));
    await act(async () => {
      await result.current.copy('hooked!');
    });
    expect(written).toEqual(['hooked!']);
    await waitFor(() => expect(result.current.copied).toBe(true), { timeout: 3000 });
    expect(result.current.error).toBeNull();
  });

  it('auto-resets copied after copiedTimeout', async () => {
    setClipboard({ writeText: async () => {} });

    const { result } = renderHook(() => useClipboard({ copiedTimeout: 30 }));
    await act(async () => {
      await result.current.copy('x');
    });
    await waitFor(() => expect(result.current.copied).toBe(true), { timeout: 3000 });
    await waitFor(() => expect(result.current.copied).toBe(false), { timeout: 1000 });
  }, 5000);

  it('surfaces errors instead of throwing, keeping copied false', async () => {
    setClipboard(undefined);

    const { result } = renderHook(() => useClipboard({ copiedTimeout: 0 }));
    await act(async () => {
      await result.current.copy('nope');
    });
    await waitFor(() => expect(result.current.error).not.toBeNull(), { timeout: 3000 });
    expect(result.current.copied).toBe(false);
  });

  it('reset() clears error state manually', async () => {
    setClipboard(undefined);

    const { result } = renderHook(() => useClipboard({ copiedTimeout: 0 }));
    await act(async () => {
      await result.current.copy('nope');
    });
    await waitFor(() => expect(result.current.error).not.toBeNull(), { timeout: 3000 });
    act(() => {
      result.current.reset();
    });
    expect(result.current.error).toBeNull();
  });
});

describe('useClipboard options passthrough', () => {
  it('retries transient failures when options.retries is set', async () => {
    let calls = 0;
    setClipboard({
      writeText: async () => {
        calls++;
        if (calls < 3) throw new Error('transient');
      },
    });

    const { result } = renderHook(() => useClipboard({ copiedTimeout: 0 }));
    const ok = await act(async () => {
      const value = await result.current.copy('x', { retries: 3, retryDelay: 1 });
      return value;
    });
    expect(ok).toBe(true);
    expect(calls).toBe(3);
    await waitFor(() => expect(result.current.copied).toBe(true), { timeout: 3000 });
  });

  it('surfaces the final error when retries are exhausted', async () => {
    let calls = 0;
    setClipboard({
      writeText: async () => {
        calls++;
        throw new Error('always down');
      },
    });

    const { result } = renderHook(() => useClipboard({ copiedTimeout: 0 }));
    await act(async () => {
      await result.current.copy('x', { retries: 2, retryDelay: 1 });
    });
    expect(calls).toBe(3);
    await waitFor(() => expect(result.current.error?.message).toBe('always down'));
    expect(result.current.copied).toBe(false);
  });
});

it('tracks overlapping copies in React loading state', async () => {
  const finishes: Array<() => void> = [];
  setClipboard({ writeText: () => new Promise<void>((resolve) => finishes.push(resolve)) });
  const { result } = renderHook(() => useClipboard({ copiedTimeout: 0 }));
  let first!: Promise<boolean>;
  let second!: Promise<boolean>;
  act(() => {
    first = result.current.copy('a');
    second = result.current.copy('b');
  });
  expect(result.current.loading).toBe(true);
  await act(async () => {
    finishes[0]();
    await first;
  });
  expect(result.current.loading).toBe(true);
  await act(async () => {
    finishes[1]();
    await second;
  });
  expect(result.current.loading).toBe(false);
});

it('applies hook-level defaults and lets call options override them', async () => {
  let calls = 0;
  setClipboard({
    writeText: async () => {
      if (++calls < 2) throw new Error('temporary');
    },
  });
  const { result } = renderHook(() =>
    useClipboard({ copiedTimeout: 0, retries: 1, retryDelay: 0 }),
  );
  await act(async () => {
    expect(await result.current.copy('default')).toBe(true);
  });
  expect(calls).toBe(2);

  calls = 0;
  setClipboard({
    writeText: async () => {
      calls++;
      throw new Error('temporary');
    },
  });
  await act(async () => {
    expect(await result.current.copy('override', { retries: 0 })).toBe(false);
  });
  expect(calls).toBe(1);
});
