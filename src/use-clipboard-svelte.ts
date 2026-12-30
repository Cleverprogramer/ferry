import { writable, type Readable } from 'svelte/store';
import { resolveHookCopyOptions, type HookCopyDefaults } from './adapter-options';
import {
  copyToClipboard,
  parsePaste,
  type CopyOptions,
  type PasteContent,
  type PasteEventLike,
  type PasteHookOptions,
} from './index';

export interface UseClipboardOptions {
  /** How long `copied` stays true before resetting. 0 disables the reset. */
  copiedTimeout?: number;
  retries?: HookCopyDefaults['retries'];
  retryDelay?: HookCopyDefaults['retryDelay'];
  timeout?: HookCopyDefaults['timeout'];
  prefer?: HookCopyDefaults['prefer'];
  signal?: HookCopyDefaults['signal'];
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
  ...defaults
}: UseClipboardOptions = {}): UseClipboardStores {
  const copied = writable(false);
  const loading = writable(false);
  let pending = 0;
  const error = writable<Error | null>(null);
  let timer: number | undefined;

  const reset = () => {
    copied.set(false);
    error.set(null);
  };

  const copy = async (content: string, options?: CopyOptions): Promise<boolean> => {
    pending++;
    loading.set(true);
    try {
      await copyToClipboard(content, resolveHookCopyOptions(content, defaults, options));
      copied.set(true);
      error.set(null);
      if (copiedTimeout > 0 && typeof window !== 'undefined') {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => copied.set(false), copiedTimeout);
      }
      return true;
    } catch (err) {
      copied.set(false);
      error.set(err as Error);
      return false;
    } finally {
      pending--;
      loading.set(pending > 0);
    }
  };

  return { copy, copied, loading, error, reset };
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
