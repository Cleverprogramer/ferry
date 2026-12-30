import { writable, type Readable } from 'svelte/store';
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

export interface UseClipboardStores {
  /** Copy text (or rich HTML via options); resolves true on success. */
  copy: (content: string, options?: CopyOptions) => Promise<boolean>;
  /** Store: true while any copy is in progress. */
  loading: Readable<boolean>;
  /** Store: true after a successful copy; auto-resets after copiedTimeout. */
  copied: Readable<boolean>;
  /** Store: the last rejection surfaced by the copy attempt, if any. */
  error: Readable<Error | null>;
  /** Manually clear copied/error state. */
  reset: () => void;
  /** Store of recent successful copies, oldest first. */
  history: Readable<ClipboardHistoryEntry[]>;
  /** Copy a retained history entry without adding a duplicate entry. */
  replay: (id: number) => Promise<boolean>;
  /** Remove all retained copy entries. */
  clearHistory: () => void;
}

/**
 * Svelte adapter over ferry's clipboard APIs — plain svelte/store writables,
 * so it works unchanged across Svelte 3, 4, and 5.
 *
 * ```svelte
 * <script>
 *   import { useClipboard } from 'ferry/svelte';
 *   const { copy, copied } = useClipboard();
 * </script>
 * <button on:click={() => copy('hello')}>{$copied ? 'Copied!' : 'Copy'}</button>
 * ```
 */
export function useClipboard({
  copiedTimeout = 2000,
  historyLimit = 0,
  ...defaults
}: UseClipboardOptions = {}): UseClipboardStores {
  const copied = writable(false);
  const loading = writable(false);
  let pending = 0;
  let requestId = 0;
  const error = writable<Error | null>(null);
  const history = writable<ClipboardHistoryEntry[]>([]);
  const historyStore = createClipboardHookHistory(historyLimit);
  let timer: number | undefined;

  const reset = () => {
    requestId++;
    copied.set(false);
    error.set(null);
  };

  const performCopy = async (
    content: string,
    options: CopyOptions | undefined,
    remember: boolean,
  ): Promise<boolean> => {
    const thisRequest = ++requestId;
    pending++;
    loading.set(true);
    const resolved = resolveHookCopyOptions(content, defaults, options);
    try {
      await copyToClipboard(content, resolved);
      if (remember) history.set(historyStore.record(resolved.text ?? content, resolved.html));
      if (thisRequest === requestId) {
        copied.set(true);
        error.set(null);
        if (copiedTimeout > 0 && typeof window !== 'undefined') {
          window.clearTimeout(timer);
          timer = window.setTimeout(() => copied.set(false), copiedTimeout);
        }
      }
      return true;
    } catch (err) {
      if (thisRequest === requestId) {
        copied.set(false);
        error.set(err as Error);
      }
      return false;
    } finally {
      pending--;
      loading.set(pending > 0);
    }
  };

  const copy = (content: string, options?: CopyOptions) => performCopy(content, options, true);
  const replay = (id: number): Promise<boolean> => {
    const entry = historyStore.find(id);
    if (!entry) return Promise.resolve(false);
    return performCopy(
      entry.text,
      {
        text: entry.text,
        ...(entry.html === undefined ? {} : { html: entry.html }),
      },
      false,
    );
  };
  const clearHistory = () => {
    historyStore.clear();
    history.set([]);
  };

  return { copy, copied, loading, error, reset, history, replay, clearHistory };
}

/** Svelte store and event handler for paste content. */
export function usePaste({ onPaste }: PasteHookOptions = {}) {
  const content = writable<PasteContent | null>(null);
  const handlePaste = (event: PasteEventLike) => {
    const next = parsePaste(event.clipboardData);
    content.set(next);
    onPaste?.(next, event);
  };
  const reset = () => content.set(null);
  return { content: content as Readable<PasteContent | null>, handlePaste, reset };
}

export function useReadClipboard(defaults: ReadOptions = {}) {
  const data = writable<ReadClipboardItem[] | null>(null);
  const loading = writable(false);
  const error = writable<Error | null>(null);
  let pending = 0;
  let requestId = 0;
  const read = async (options: ReadOptions = {}) => {
    const thisRequest = ++requestId;
    pending++;
    loading.set(true);
    try {
      const result = await readClipboard({ ...defaults, ...options });
      if (thisRequest === requestId) {
        data.set(result);
        error.set(null);
      }
      return result;
    } catch (err) {
      if (thisRequest === requestId) error.set(err as Error);
      return null;
    } finally {
      pending--;
      loading.set(pending > 0);
    }
  };
  const reset = () => {
    requestId++;
    data.set(null);
    error.set(null);
  };
  return {
    data: data as Readable<ReadClipboardItem[] | null>,
    loading: loading as Readable<boolean>,
    error: error as Readable<Error | null>,
    read,
    reset,
  };
}
