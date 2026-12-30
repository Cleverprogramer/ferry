import { useCallback, useEffect, useRef, useState } from 'react';
import { createClipboardHookHistory, resolveHookCopyOptions } from './adapter-options';
import {
  copyToClipboard,
  parsePaste,
  readClipboard,
  type CopyOptions,
  type ClipboardHistoryEntry,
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
  /** Maximum number of successful copies to retain in memory. Zero disables history. */
  historyLimit?: number;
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
  /** Most recent successful copies, oldest first. */
  history: ClipboardHistoryEntry[];
  /** Copy a retained history entry without adding a duplicate entry. */
  replay: (id: number) => Promise<boolean>;
  /** Remove all retained copy entries. */
  clearHistory: () => void;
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
  historyLimit = 0,
  ...defaults
}: UseClipboardOptions = {}): UseClipboardResult {
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const pendingRef = useRef(0);
  const requestRef = useRef(0);
  const [error, setError] = useState<Error | null>(null);
  const [history, setHistory] = useState<ClipboardHistoryEntry[]>([]);
  const historyRef = useRef(createClipboardHookHistory(historyLimit));
  const defaultsRef = useRef(defaults);
  defaultsRef.current = defaults;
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

  const performCopy = useCallback(
    async (
      content: string,
      options: CopyOptions | undefined,
      remember: boolean,
    ): Promise<boolean> => {
      const requestId = ++requestRef.current;
      pendingRef.current++;
      setLoading(true);
      const resolved = resolveHookCopyOptions(content, defaultsRef.current, options);
      try {
        await copyToClipboard(content, resolved);
        if (remember) {
          setHistory(historyRef.current.record(resolved.text ?? content, resolved.html));
        }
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

  const copy = useCallback(
    (content: string, options?: CopyOptions) => performCopy(content, options, true),
    [performCopy],
  );
  const replay = useCallback(
    (id: number) => {
      const entry = historyRef.current.find(id);
      if (!entry) return Promise.resolve(false);
      return performCopy(
        entry.text,
        {
          text: entry.text,
          ...(entry.html === undefined ? {} : { html: entry.html }),
        },
        false,
      );
    },
    [performCopy],
  );
  const clearHistory = useCallback(() => {
    historyRef.current.clear();
    setHistory([]);
  }, []);

  return { copy, copied, loading, error, reset, history, replay, clearHistory };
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
