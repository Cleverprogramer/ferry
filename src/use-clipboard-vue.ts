import { ref, type Ref } from 'vue';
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

export interface UseClipboardReturn {
  /** Copy text (or rich HTML via options); resolves true on success. */
  copy: (content: string, options?: CopyOptions) => Promise<boolean>;
  /** Reactive: true while any copy is in progress. */
  loading: Ref<boolean>;
  /** Reactive: true after a successful copy; auto-resets after copiedTimeout. */
  copied: Ref<boolean>;
  /** Reactive: the last rejection surfaced by the copy attempt, if any. */
  error: Ref<Error | null>;
  /** Manually clear copied/error state. */
  reset: () => void;
}

/**
 * Vue adapter over ferry's clipboard APIs.
 *
 * ```vue
 * <script setup>
 * import { useClipboard } from 'ferry/vue';
 * const { copy, copied, error } = useClipboard();
 * </script>
 * <template>
 *   <button @click="copy('hello')">{{ copied ? 'Copied!' : 'Copy' }}</button>
 * </template>
 * ```
 */
export function useClipboard({
  copiedTimeout = 2000,
  ...defaults
}: UseClipboardOptions = {}): UseClipboardReturn {
  const copied = ref(false);
  const loading = ref(false);
  let pending = 0;
  const error = ref<Error | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const reset = () => {
    copied.value = false;
    error.value = null;
  };

  const copy = async (content: string, options?: CopyOptions): Promise<boolean> => {
    pending++;
    loading.value = true;
    try {
      await copyToClipboard(content, resolveHookCopyOptions(content, defaults, options));
      copied.value = true;
      error.value = null;
      if (copiedTimeout > 0 && typeof window !== 'undefined') {
        clearTimeout(timer);
        timer = setTimeout(() => (copied.value = false), copiedTimeout);
      }
      return true;
    } catch (err) {
      copied.value = false;
      error.value = err as Error;
      return false;
    } finally {
      pending--;
      loading.value = pending > 0;
    }
  };

  return { copy, copied, loading, error, reset };
}

/** Vue refs and event handler for paste content. */
export function usePaste({ onPaste }: PasteHookOptions = {}) {
  const content = ref<PasteContent | null>(null);
  const handlePaste = (event: PasteEventLike) => {
    const next = parsePaste(event.clipboardData);
    content.value = next;
    onPaste?.(next, event);
  };
  const reset = () => {
    content.value = null;
  };
  return { content, handlePaste, reset };
}
