import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveHookCopyOptions } from './adapter-options';
import {
  copyToClipboard,
  parsePaste,
  readClipboard,
  type CopyOptions,
  type PasteContent,
  type PasteEventLike,
  type PasteHookOptions,
  type ReadOptions,
  type ReadClipboardItem,
} from './index';

export interface UseClipboardOptions {
  /** How long `copied` stays true before resetting. 0 disables the reset. */
  copiedTimeout?: number;
  retries?: number;
  retryDelay?: number;
  timeout?: number;
  prefer?: 'auto' | 'async' | 'fallback';
  signal?: AbortSignal;
}

export interface UseClipboardResult {
  /** Copy text (or rich HTML via options); resolves true on success. */
  copy: (content: string, options?: CopyOptions) => Promise<boolean>;
  /** True while any copy is in progress. */
  loading: boolean;
  /** True after a successful copy; auto-resets after copiedTimeout. */
  copied: boolean;
  /** The last rejection surfaced by the copy attempt, if any. */
  error: Error | null;
  /** Manually clear copied/error state. */
  reset: () => void;
}

/**
 * React adapter over ferry's clipboard APIs.
 *
 * ```tsx
 * const { copy, copied, error } = useClipboard();
 * <button onClick={() => copy('hello')}>{copied ? 'Copied!' : 'Copy'}</button>
 * ```
 */
export function useClipboard({
  copiedTimeout = 2000,
  ...defaults
}: UseClipboardOptions = {}): UseClipboardResult {
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const pendingRef = useRef(0);
  const requestRef = useRef(0);
  const [error, setError] = useState<Error | null>(null);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined') window.clearTimeout(timerRef.current);
    };
  }, []);

  const reset = useCallback(() => {
    requestRef.current++;
    setCopied(false);
    setError(null);
  }, []);

  const copy = useCallback(
    async (content: string, options?: CopyOptions): Promise<boolean> => {
      const requestId = ++requestRef.current;
      pendingRef.current++;
      setLoading(true);
      try {
        await copyToClipboard(content, resolveHookCopyOptions(content, defaults, options));
        if (requestId === requestRef.current) {
          setCopied(true);
          setError(null);
          if (copiedTimeout > 0 && typeof window !== 'undefined') {
            window.clearTimeout(timerRef.current);
            timerRef.current = window.setTimeout(() => setCopied(false), copiedTimeout);
          }
        }
        return true;
      } catch (err) {
        if (requestId === requestRef.current) {
          setCopied(false);
          setError(err as Error);
        }
        return false;
      } finally {
        pendingRef.current--;
        setLoading(pendingRef.current > 0);
      }
    },
    [copiedTimeout],
  );

  return { copy, copied, loading, error, reset };
}

/** React state and event handler for paste content. */
export function usePaste({ onPaste }: PasteHookOptions = {}) {
  const [content, setContent] = useState<PasteContent | null>(null);
  const handlePaste = useCallback(
    (event: PasteEventLike) => {
      const next = parsePaste(event.clipboardData);
      setContent(next);
      onPaste?.(next, event);
    },
    [onPaste],
  );
  const reset = useCallback(() => setContent(null), []);
  return { content, handlePaste, reset };
}

export interface UseReadClipboardResult {
  data: ReadClipboardItem[] | null;
  loading: boolean;
  error: Error | null;
  read: (options?: ReadOptions) => Promise<ReadClipboardItem[] | null>;
  reset: () => void;
}

/** React state for an explicit clipboard read. */
export function useReadClipboard(defaults: ReadOptions = {}): UseReadClipboardResult {
  const [data, setData] = useState<ReadClipboardItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const pendingRef = useRef(0);
  const requestRef = useRef(0);
  const read = useCallback(
    async (options: ReadOptions = {}) => {
      const requestId = ++requestRef.current;
      pendingRef.current++;
      setLoading(true);
      try {
        const result = await readClipboard({ ...defaults, ...options });
        if (requestId === requestRef.current) {
          setData(result);
          setError(null);
        }
        return result;
      } catch (err) {
        if (requestId === requestRef.current) setError(err as Error);
        return null;
      } finally {
        pendingRef.current--;
        setLoading(pendingRef.current > 0);
      }
    },
    [defaults.signal, defaults.timeout],
  );
  const reset = useCallback(() => {
    requestRef.current++;
    setData(null);
    setError(null);
  }, []);
  return { data, loading, error, read, reset };
}
