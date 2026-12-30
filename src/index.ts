/** Machine-readable reasons a clipboard operation can fail. */
export type FerryErrorCode =
  | 'UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'COPY_FAILED'
  | 'INVALID_PAYLOAD'
  | 'FETCH_FAILED'
  | 'ABORTED';

/**
 * Error thrown/rejected by every ferry API.
 * Carries a stable `code` so callers can branch on failure kinds
 * without matching on message strings.
 */
export class FerryError extends Error {
  readonly code: FerryErrorCode;

  constructor(code: FerryErrorCode, message: string) {
    super(message);
    this.name = 'FerryError';
    this.code = code;
  }
}

export interface ErrorGuidance {
  /** Stable Ferry error code, or UNKNOWN for errors from outside Ferry. */
  code: FerryErrorCode | 'UNKNOWN';
  title: string;
  description: string;
  suggestions: string[];
}

const errorGuidance: Record<FerryErrorCode, Omit<ErrorGuidance, 'code'>> = {
  UNSUPPORTED: {
    title: 'Clipboard access is unavailable',
    description: 'This environment does not support the requested clipboard operation.',
    suggestions: ['Check support before showing this action.', 'Offer a manual copy option.'],
  },
  PERMISSION_DENIED: {
    title: 'Clipboard access was blocked',
    description: 'The browser blocked clipboard access.',
    suggestions: [
      'Retry from a secure page after a user action.',
      'Check the site clipboard permission.',
    ],
  },
  COPY_FAILED: {
    title: 'The clipboard could not be updated',
    description: 'The browser could not complete the clipboard write.',
    suggestions: ['Try again from a user gesture.', 'Keep a manual copy option available.'],
  },
  INVALID_PAYLOAD: {
    title: 'Clipboard content is invalid',
    description: 'The supplied content is invalid for this clipboard operation.',
    suggestions: [
      'Check the content and selected format.',
      'Validate clipboard data before parsing or displaying it.',
    ],
  },
  FETCH_FAILED: {
    title: 'Clipboard content could not be loaded',
    description: 'A resource needed for this operation could not be fetched.',
    suggestions: [
      'Check the URL and network connection.',
      'Check cross-origin access for remote resources.',
    ],
  },
  ABORTED: {
    title: 'Clipboard operation canceled',
    description: 'The operation was stopped before it finished.',
    suggestions: ['Start the operation again if the content is still needed.'],
  },
};

const unknownErrorGuidance: ErrorGuidance = {
  code: 'UNKNOWN',
  title: 'Clipboard operation failed',
  description: 'The clipboard operation could not be completed.',
  suggestions: ['Try the action again.', 'Keep a manual fallback available.'],
};

/** Return UI-ready recovery guidance for Ferry errors and unknown values. */
export const getErrorGuidance = (error: unknown): ErrorGuidance => {
  try {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      const code = (error as { code?: unknown }).code;
      if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(errorGuidance, code)) {
        const known = code as FerryErrorCode;
        return {
          code: known,
          ...errorGuidance[known],
          suggestions: [...errorGuidance[known].suggestions],
        };
      }
    }
  } catch {
    // Malformed or proxied unknown values use the safe fallback below.
  }
  return { ...unknownErrorGuidance, suggestions: [...unknownErrorGuidance.suggestions] };
};

/**
 * Granular control over what lands in each clipboard slot, plus delivery
 * tuning. When omitted, `text` defaults to `content` and `html` defaults to
 * `content` for rich copies (`options === true`).
 */
export interface RichCopyOptions extends OperationOptions {
  /** Markup written to the text/html slot */
  html?: string;
  /** Plain text written to the text/plain slot */
  text?: string;
  /** Force a strategy: 'auto' (default), 'async' (Clipboard API only), or 'fallback' (execCommand only) */
  prefer?: 'auto' | 'async' | 'fallback';
  /** Extra attempts after the first try fails (default 0) */
  retries?: number;
  /** Base delay in ms before a retry; doubles each attempt (default 100) */
  retryDelay?: number;
}

export type CopyOptions = boolean | RichCopyOptions;

/** Options accepted by read-style APIs. */
export interface OperationOptions {
  /** Abort the operation before or while it runs. */
  signal?: AbortSignal;
  /** Overall deadline in milliseconds. Zero or omitted disables the deadline. */
  timeout?: number;
}

export type ReadOptions = OperationOptions;

const abortError = (signal: AbortSignal): FerryError =>
  signal.reason instanceof FerryError
    ? signal.reason
    : new FerryError('ABORTED', 'ferry: the operation was aborted');

const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw abortError(signal);
};

const validateOperationOptions = (options: OperationOptions): void => {
  if (options.timeout !== undefined && (!Number.isFinite(options.timeout) || options.timeout < 0)) {
    throw new FerryError('INVALID_PAYLOAD', 'ferry: timeout must be a finite non-negative number');
  }
};

/** Reject as soon as the signal aborts, even if the underlying promise never settles. */
const raceAbort = <T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError(signal));
      return;
    }
    const onAbort = () => {
      cleanup();
      reject(abortError(signal));
    };
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
};

/** Apply a deadline to the entire operation, including native promise resolution. */
const withDeadline = async <T>(
  options: OperationOptions,
  operation: (signal?: AbortSignal) => Promise<T>,
): Promise<T> => {
  validateOperationOptions(options);
  throwIfAborted(options.signal);
  if (options.timeout === undefined || options.timeout === 0) {
    return raceAbort(operation(options.signal), options.signal);
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(
    () =>
      controller.abort(
        new FerryError('ABORTED', `ferry: operation timed out after ${options.timeout}ms`),
      ),
    options.timeout,
  );
  try {
    return await raceAbort(operation(controller.signal), controller.signal);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
};

/**
 * Detects whether any clipboard strategy is available in the current environment.
 * Safe to call in non-browser (SSR/Node) contexts.
 */

/**
 * Copies content to the clipboard.
 * Prefers the async Clipboard API and falls back to a hidden textarea +
 * document.execCommand('copy'). Rejects with an Error when copying fails
 * or the environment offers no clipboard support.
 */
/** The strategy used by a successful clipboard write. */
export type CopyStrategy = 'async-text' | 'async-items' | 'fallback';

export interface CopyResult {
  strategy: CopyStrategy;
  attempts: number;
}

/** Copy content and report the successful strategy and number of attempts. */
export const copyWithResult = async (
  content: string,
  options: CopyOptions = false,
): Promise<CopyResult> => {
  validateOperationOptions(typeof options === 'object' && options !== null ? options : {});
  if (!isSupported()) {
    throw new FerryError('UNSUPPORTED', 'ferry: no clipboard support detected in this environment');
  }

  const richHtml = options === true;
  const explicit = typeof options === 'object' && options !== null ? options : {};

  throwIfAborted(explicit.signal);

  // Combine the caller's signal with the optional timeout into one deadline.
  const deadline = new AbortController();
  const onOuterAbort = () => deadline.abort();
  if (explicit.signal?.aborted) deadline.abort();
  else explicit.signal?.addEventListener('abort', onOuterAbort);
  const timeoutId =
    explicit.timeout &&
    setTimeout(
      () =>
        deadline.abort(
          new FerryError('ABORTED', `ferry: copy timed out after ${explicit.timeout}ms`),
        ),
      explicit.timeout,
    );
  throwIfAborted(deadline.signal);

  const html = explicit.html ?? (richHtml ? content : undefined);
  const text = explicit.text ?? content;
  const preferAsync =
    explicit.prefer === 'auto' || explicit.prefer === 'async' || explicit.prefer === undefined;

  const attempt = async (): Promise<CopyStrategy> => {
    throwIfAborted(deadline.signal);

    if (
      preferAsync &&
      html !== undefined &&
      typeof navigator.clipboard?.write === 'function' &&
      typeof ClipboardItem === 'function'
    ) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        }),
      ]);
      return 'async-items';
    }

    if (preferAsync && html === undefined && typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return 'async-text';
    }

    if (typeof document.execCommand !== 'function') {
      throw new FerryError(
        'UNSUPPORTED',
        'ferry: prefer "fallback" was requested but execCommand is not available',
      );
    }

    const textArea = document.createElement('textarea');
    textArea.style.maxHeight = '0';
    textArea.style.height = '0';
    textArea.style.opacity = '0';
    textArea.value = text;
    document.body.appendChild(textArea);
    textArea.select();

    const listener = (e: ClipboardEvent) => {
      e.preventDefault();

      if (e.clipboardData) {
        e.clipboardData.setData('text/html', html as string);
        e.clipboardData.setData('text/plain', text);
      }
    };

    let succeeded = false;
    try {
      document.addEventListener('copy', listener);
      succeeded = document.execCommand('copy');
    } finally {
      document.removeEventListener('copy', listener);
      document.body.removeChild(textArea);
    }

    if (!succeeded) {
      throw new FerryError('COPY_FAILED', 'ferry: execCommand("copy") fallback failed');
    }
    return 'fallback';
  };

  const attempts = Math.max(0, Math.floor(explicit.retries ?? 0)) + 1;
  const baseDelay = Math.max(0, explicit.retryDelay ?? 100);

  try {
    for (let round = 0; round < attempts; round++) {
      try {
        const strategy = await raceAbort(attempt(), deadline.signal);
        return { strategy, attempts: round + 1 };
      } catch (err) {
        const code = err instanceof FerryError ? err.code : undefined;
        const fatal = code === 'ABORTED' || code === 'UNSUPPORTED' || code === 'INVALID_PAYLOAD';
        if (fatal || round === attempts - 1) {
          throw err;
        }
        if (baseDelay > 0) {
          await raceAbort(
            new Promise((resolve) => setTimeout(resolve, baseDelay * 2 ** round)),
            deadline.signal,
          );
        }
      }
    }
    throw new FerryError('COPY_FAILED', 'ferry: no copy attempts were made');
  } finally {
    clearTimeout(timeoutId);
    explicit.signal?.removeEventListener('abort', onOuterAbort);
  }
};

/** Copy content to the clipboard. */
export const copyToClipboard = async (
  content: string,
  options: CopyOptions = false,
): Promise<void> => {
  await copyWithResult(content, options);
};

/**
 * Reads the current text content of the clipboard.
 * Requires the async Clipboard API and read permission; rejects with a
 * descriptive Error where reading is unsupported or denied.
 */
const readTextImpl = async (options: ReadOptions = {}): Promise<string> => {
  throwIfAborted(options.signal);

  if (typeof navigator === 'undefined' || typeof navigator.clipboard?.readText !== 'function') {
    throw new FerryError(
      'UNSUPPORTED',
      'ferry: reading the clipboard is not supported in this environment',
    );
  }

  try {
    return await raceAbort(navigator.clipboard.readText(), options.signal);
  } catch (err) {
    if (err instanceof FerryError) throw err;
    throw new FerryError(
      'PERMISSION_DENIED',
      'ferry: clipboard read was blocked by the browser or denied by the user',
    );
  }
};

/**
 * Reads the clipboard's text/html slot (rich paste). Returns the markup
 * copied by copyToClipboard's rich path, or the HTML that apps like
 * browsers and docs editors place on the clipboard. Requires the async
 * Clipboard API with ClipboardItem support; rejects with INVALID_PAYLOAD
 * when no html slot is present.
 */
const readHtmlImpl = async (options: ReadOptions = {}): Promise<string> => {
  throwIfAborted(options.signal);

  if (
    typeof navigator === 'undefined' ||
    typeof navigator.clipboard?.read !== 'function' ||
    typeof ClipboardItem !== 'function'
  ) {
    throw new FerryError(
      'UNSUPPORTED',
      'ferry: reading rich HTML from the clipboard is not supported in this environment',
    );
  }

  let items: ClipboardItem[];
  try {
    items = await raceAbort(navigator.clipboard.read(), options.signal);
  } catch (err) {
    if (err instanceof FerryError) throw err;
    throw new FerryError(
      'PERMISSION_DENIED',
      'ferry: clipboard read was blocked by the browser or denied by the user',
    );
  }

  const item = items[0];
  if (!item || !item.types.includes('text/html')) {
    throw new FerryError('INVALID_PAYLOAD', 'ferry: the clipboard has no text/html slot');
  }

  try {
    const blob = await item.getType('text/html');
    return await blob.text();
  } catch (err) {
    if (err instanceof FerryError) throw err;
    throw new FerryError(
      'PERMISSION_DENIED',
      'ferry: the text/html slot could not be read from the clipboard',
    );
  }
};

/**
 * Copies an image to the clipboard via ClipboardItem.
 * Accepts an image Blob directly, or a URL string which is fetched and
 * converted to a Blob automatically. Rejects with a descriptive Error
 * where image copying is unsupported, the payload is not an image,
 * or the browser denies the write.
 */
const copyImageImpl = async (
  source: Blob | string | (() => Promise<Blob>),
  options: ReadOptions & { type?: string } = {},
): Promise<void> => {
  throwIfAborted(options.signal);

  if (
    typeof navigator === 'undefined' ||
    typeof navigator.clipboard?.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    throw new FerryError(
      'UNSUPPORTED',
      'ferry: copying images is not supported in this environment',
    );
  }

  // Safari requires ClipboardItem to be constructed while the user gesture is
  // still active, so factories may be handed straight through as Promise payloads.
  if (typeof source === 'function') {
    const { type, signal } = options;
    throwIfAborted(signal);
    if (!type) {
      throw new FerryError(
        'INVALID_PAYLOAD',
        'ferry: an async image factory requires an explicit "type" option for Safari compatibility',
      );
    }

    let promise: Promise<Blob>;
    try {
      promise = source();
    } catch {
      throw new FerryError('INVALID_PAYLOAD', 'ferry: the image factory threw synchronously');
    }
    promise.catch(() => {}); // avoid unhandled rejections when the clipboard ignores it

    try {
      await navigator.clipboard.write([new ClipboardItem({ [type]: promise })]);
      return;
    } catch (err) {
      if (err instanceof FerryError) throw err;
      throw new FerryError(
        'PERMISSION_DENIED',
        'ferry: the clipboard rejected this image payload or permission was denied',
      );
    }
  }

  let blob: Blob;
  if (typeof source === 'string') {
    const response = await fetch(source, { signal: options.signal });
    if (!response.ok) {
      throw new FerryError(
        'FETCH_FAILED',
        `ferry: failed to fetch image from "${source}" (HTTP ${response.status})`,
      );
    }
    blob = await response.blob();
  } else {
    blob = source;
  }

  if (!blob.type.startsWith('image/')) {
    throw new FerryError(
      'INVALID_PAYLOAD',
      `ferry: expected an image blob but received type "${blob.type || 'unknown'}"`,
    );
  }

  try {
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
  } catch {
    throw new FerryError(
      'PERMISSION_DENIED',
      'ferry: the clipboard rejected this image payload or permission was denied',
    );
  }
};

/**
 * Overwrites the clipboard with an empty string, effectively wiping it.
 * Requires the async Clipboard API; rejects where unavailable.
 */
const clearImpl = async (options: ReadOptions = {}): Promise<void> => {
  throwIfAborted(options.signal);

  if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
    throw new FerryError(
      'UNSUPPORTED',
      'ferry: clearing the clipboard is not supported in this environment',
    );
  }

  try {
    await raceAbort(navigator.clipboard.writeText(''), options.signal);
  } catch (err) {
    if (err instanceof FerryError) throw err;
    throw new FerryError(
      'PERMISSION_DENIED',
      'ferry: the clipboard could not be cleared because the write was denied',
    );
  }
};

/**
 * Serializes a value to JSON and copies it.
 * Pass `pretty = true` for 2-space indented output.
 * Throws INVALID_PAYLOAD for values JSON cannot represent (e.g. BigInt).
 */
export const copyJson = async (
  value: unknown,
  pretty = false,
  options: RichCopyOptions = {},
): Promise<void> => {
  let json: string | undefined;
  try {
    json = pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value);
  } catch (err) {
    throw new FerryError(
      'INVALID_PAYLOAD',
      `ferry: value is not JSON-serializable (${(err as Error).message})`,
    );
  }
  if (json === undefined) {
    throw new FerryError('INVALID_PAYLOAD', 'ferry: value is not JSON-serializable');
  }

  return copyToClipboard(json, options);
};

/**
 * Copies an Element's markup (outerHTML) as rich HTML content, so pasting
 * into rich editors preserves formatting while plain editors get the text.
 */
export const copyElement = async (
  element: Element,
  options: RichCopyOptions = {},
): Promise<void> => {
  if (
    typeof element !== 'object' ||
    element === null ||
    typeof (element as Element).outerHTML !== 'string'
  ) {
    throw new FerryError('INVALID_PAYLOAD', 'ferry: copyElement expects a DOM Element');
  }

  return copyToClipboard(element.outerHTML, {
    ...options,
    html: options.html ?? element.outerHTML,
    text: options.text ?? element.textContent ?? '',
  });
};

/**
 * Returns the first image payload found on the clipboard as a Blob.
 * Requires the async Clipboard API with read access; rejects with
 * INVALID_PAYLOAD when no image is present and PERMISSION_DENIED or
 * UNSUPPORTED where reading fails or is unavailable.
 */
const readImageImpl = async (options: ReadOptions = {}): Promise<Blob> => {
  throwIfAborted(options.signal);

  if (
    typeof navigator === 'undefined' ||
    typeof navigator.clipboard?.read !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    throw new FerryError(
      'UNSUPPORTED',
      'ferry: reading images from the clipboard is not supported in this environment',
    );
  }

  let items: ClipboardItem[];
  try {
    items = await raceAbort(navigator.clipboard.read(), options.signal);
  } catch (err) {
    if (err instanceof FerryError) throw err;
    throw new FerryError(
      'PERMISSION_DENIED',
      'ferry: clipboard read was blocked by the browser or denied by the user',
    );
  }

  for (const item of items) {
    const imageType = item.types.find((type) => type.startsWith('image/'));
    if (imageType) {
      return item.getType(imageType);
    }
  }

  throw new FerryError('INVALID_PAYLOAD', 'ferry: the clipboard does not contain an image');
};

/**
 * Collects non-plain-text clipboard entries (images, HTML payloads, custom
 * formats) and returns them as File objects, named clipboard-N.ext.
 * Returns an empty array when the clipboard holds only plain text.
 */
const readFilesImpl = async (options: ReadOptions = {}): Promise<File[]> => {
  throwIfAborted(options.signal);

  if (
    typeof navigator === 'undefined' ||
    typeof navigator.clipboard?.read !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    throw new FerryError(
      'UNSUPPORTED',
      'ferry: reading files from the clipboard is not supported in this environment',
    );
  }

  let items: ClipboardItem[];
  try {
    items = await raceAbort(navigator.clipboard.read(), options.signal);
  } catch (err) {
    if (err instanceof FerryError) throw err;
    throw new FerryError(
      'PERMISSION_DENIED',
      'ferry: clipboard read was blocked by the browser or denied by the user',
    );
  }

  const files: File[] = [];
  for (const item of items) {
    for (const type of item.types) {
      if (type === 'text/plain') continue;
      const blob = await item.getType(type);
      const ext = type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin';
      files.push(new File([blob], `clipboard-${files.length + 1}.${ext}`, { type }));
    }
  }

  return files;
};

/**
 * Fine-grained view of what the current environment supports, so apps can
 * branch on concrete features instead of parsing user agents.
 * Safe to call in non-browser (SSR/Node) contexts.
 */
export interface FerryCapabilities {
  /** navigator.clipboard.writeText is available (async text writes and clear) */
  asyncWrite: boolean;
  /** navigator.clipboard.readText is available */
  asyncRead: boolean;
  /** navigator.clipboard.read + ClipboardItem are available */
  asyncReadItems: boolean;
  /** navigator.clipboard.write + ClipboardItem are available */
  asyncWriteItems: boolean;
  /** @deprecated Alias for asyncReadItems. Use explicit read/write flags. */
  asyncItems: boolean;
  /** document.execCommand('copy') fallback is available */
  execCommand: boolean;
  /** navigator.permissions.query is available (queryPermission works) */
  permissionsApi: boolean;
}

export const getCapabilities = (): FerryCapabilities => {
  const nav = (globalThis as { navigator?: Navigator }).navigator;
  const clip = nav?.clipboard;
  return {
    asyncWrite: typeof clip?.writeText === 'function',
    asyncRead: typeof clip?.readText === 'function',
    asyncReadItems: typeof clip?.read === 'function' && typeof ClipboardItem !== 'undefined',
    asyncWriteItems: typeof clip?.write === 'function' && typeof ClipboardItem !== 'undefined',
    asyncItems: typeof clip?.read === 'function' && typeof ClipboardItem !== 'undefined',
    execCommand: typeof document !== 'undefined' && typeof document.execCommand === 'function',
    permissionsApi: typeof nav?.permissions?.query === 'function',
  };
};

/**
 * Detects whether any clipboard strategy is available in the current environment.
 * Safe to call in non-browser (SSR/Node) contexts.
 */
export const isSupported = (): boolean => {
  const caps = getCapabilities();
  return caps.asyncWrite || caps.execCommand;
};

/** Result of a clipboard permission query. */
export type FerryPermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported';

/**
 * Queries the current clipboard permission state via the Permissions API.
 * Returns 'unsupported' where the Permissions API is missing or rejects,
 * which is common outside secure contexts and in older browsers.
 */
export const queryPermission = async (
  action: 'read' | 'write' = 'write',
): Promise<FerryPermissionState> => {
  if (typeof navigator === 'undefined' || typeof navigator.permissions?.query !== 'function') {
    return 'unsupported';
  }

  try {
    // lib.dom's PermissionName does not include the clipboard-* names yet
    const descriptor = {
      name: action === 'read' ? 'clipboard-read' : 'clipboard-write',
    } as unknown as PermissionDescriptor;
    const status = await navigator.permissions.query(descriptor);
    return status.state as FerryPermissionState;
  } catch {
    return 'unsupported';
  }
};

export interface ClipboardDiagnostics {
  /** Secure-context state, or null where the environment does not expose it. */
  secureContext: boolean | null;
  /** Whether at least one clipboard write strategy is available. */
  supported: boolean;
  capabilities: FerryCapabilities;
  permissions: { read: FerryPermissionState; write: FerryPermissionState };
  recommendations: string[];
}

/** Combine feature detection, secure-context state and permission queries. */
export const diagnoseClipboard = async (): Promise<ClipboardDiagnostics> => {
  const capabilities = getCapabilities();
  const secureContext =
    typeof globalThis.isSecureContext === 'boolean' ? globalThis.isSecureContext : null;
  const [read, write] = await Promise.all([queryPermission('read'), queryPermission('write')]);
  const recommendations: string[] = [];

  if (secureContext === false) {
    recommendations.push('Use HTTPS or localhost to enable secure clipboard APIs.');
  }
  if (!capabilities.asyncRead && !capabilities.asyncReadItems) {
    recommendations.push('This environment does not expose asynchronous clipboard reads.');
  }
  if (!capabilities.asyncWrite && !capabilities.execCommand) {
    recommendations.push('No clipboard write strategy is available in this environment.');
  }
  if (read === 'denied')
    recommendations.push('Clipboard read permission is denied in this browser.');
  if (write === 'denied')
    recommendations.push('Clipboard write permission is denied in this browser.');

  return {
    secureContext,
    supported: capabilities.asyncWrite || capabilities.execCommand,
    capabilities,
    permissions: { read, write },
    recommendations,
  };
};

/** One clipboard item, with a value for each MIME representation. */
export type ClipboardFormats = Record<string, Blob | string>;

/**
 * Write one or more items using the browser's async Clipboard API.
 * Browsers may restrict the number of items or supported MIME types.
 */
const copyItemsImpl = async (
  items: readonly ClipboardFormats[],
  options: ReadOptions = {},
): Promise<void> => {
  throwIfAborted(options.signal);
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.clipboard?.write !== 'function' ||
    typeof ClipboardItem !== 'function'
  ) {
    throw new FerryError('UNSUPPORTED', 'ferry: writing clipboard items is not supported');
  }
  if (
    !Array.isArray(items) ||
    !items.length ||
    items.some((item) => !item || !Object.keys(item).length)
  ) {
    throw new FerryError('INVALID_PAYLOAD', 'ferry: provide at least one non-empty clipboard item');
  }

  try {
    const nativeItems = items.map((item) => {
      const formats: Record<string, Blob> = {};
      for (const [type, value] of Object.entries(item)) {
        if (typeof value !== 'string' && !(value instanceof Blob)) {
          throw new FerryError(
            'INVALID_PAYLOAD',
            'ferry: clipboard values must be strings or blobs',
          );
        }
        formats[type] = typeof value === 'string' ? new Blob([value], { type }) : value;
      }
      return new ClipboardItem(formats);
    });
    await raceAbort(navigator.clipboard.write(nativeItems), options.signal);
  } catch (err) {
    if (err instanceof FerryError) throw err;
    throw new FerryError('PERMISSION_DENIED', 'ferry: clipboard items could not be written');
  }
};

/** MIME representations of one item returned by readClipboard. */
export type ReadClipboardItem = Record<string, Blob>;

/** Read every available representation while preserving clipboard item boundaries. */
const readClipboardImpl = async (options: ReadOptions = {}): Promise<ReadClipboardItem[]> => {
  throwIfAborted(options.signal);
  if (typeof navigator === 'undefined' || typeof navigator.clipboard?.read !== 'function') {
    throw new FerryError('UNSUPPORTED', 'ferry: reading clipboard items is not supported');
  }

  try {
    const items = await raceAbort(navigator.clipboard.read(), options.signal);
    return await raceAbort(
      Promise.all(
        items.map(async (item) => {
          const entries = await Promise.all(
            item.types.map(async (type) => [type, await item.getType(type)] as const),
          );
          return Object.fromEntries(entries);
        }),
      ),
      options.signal,
    );
  } catch (err) {
    if (err instanceof FerryError) throw err;
    throw new FerryError('PERMISSION_DENIED', 'ferry: clipboard items could not be read');
  }
};

/** Content available synchronously during a paste event. */
export interface PasteContent {
  text: string;
  html: string;
  files: File[];
  /** Text payloads keyed by nonstandard MIME type. */
  custom: Record<string, string>;
}

/** Synchronous HTML sanitizer supplied by the application. */
export type PasteHtmlSanitizer = (html: string) => string;

/** Apply an explicitly supplied sanitizer without changing the original content. */
export const sanitizePaste = (
  content: PasteContent,
  sanitizeHtml: PasteHtmlSanitizer,
): PasteContent => ({
  ...content,
  html: content.html ? sanitizeHtml(content.html) : content.html,
  files: [...content.files],
  custom: { ...content.custom },
});

/**
 * Extract clipboard data from a paste event or its DataTransfer.
 * Call during the event handler while clipboardData is available.
 */
export const parsePaste = (source: ClipboardEvent | DataTransfer | null): PasteContent => {
  const data = source && 'clipboardData' in source ? source.clipboardData : source;
  if (!data) return { text: '', html: '', files: [], custom: {} };
  const custom: Record<string, string> = {};
  for (const type of Array.from(data.types)) {
    if (type !== 'text/plain' && type !== 'text/html' && type !== 'Files') {
      custom[type] = data.getData(type);
    }
  }
  return {
    text: data.getData('text/plain'),
    html: data.getData('text/html'),
    files: Array.from(data.files),
    custom,
  };
};

/** Read text with optional cancellation and an overall deadline. */
export const readText = (options: ReadOptions = {}): Promise<string> =>
  withDeadline(options, (signal) => readTextImpl({ signal }));

/** Read and parse JSON text from the clipboard. */
export const readJson = async <T = unknown>(options: ReadOptions = {}): Promise<T> => {
  const text = await readText(options);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new FerryError('INVALID_PAYLOAD', 'ferry: clipboard text is not valid JSON');
  }
};

/** Read HTML with optional cancellation and an overall deadline. */
export const readHtml = (options: ReadOptions = {}): Promise<string> =>
  withDeadline(options, (signal) => readHtmlImpl({ signal }));

/** Copy an image with optional cancellation and an overall deadline. */
export const copyImage = (
  source: Blob | string | (() => Promise<Blob>),
  options: ReadOptions & { type?: string } = {},
): Promise<void> =>
  withDeadline(options, (signal) => copyImageImpl(source, { ...options, signal }));

/** Clear the clipboard with optional cancellation and an overall deadline. */
export const clear = (options: ReadOptions = {}): Promise<void> =>
  withDeadline(options, (signal) => clearImpl({ signal }));

/** Read an image with optional cancellation and an overall deadline. */
export const readImage = (options: ReadOptions = {}): Promise<Blob> =>
  withDeadline(options, (signal) => readImageImpl({ signal }));

/** Read every image payload from the clipboard in item and MIME order. */
export const readImages = async (options: ReadOptions = {}): Promise<Blob[]> => {
  const items = await readClipboard(options);
  return items.flatMap((item) =>
    Object.entries(item)
      .filter(([type]) => type.startsWith('image/'))
      .map(([, blob]) => blob),
  );
};

/** Read files with optional cancellation and an overall deadline. */
export const readFiles = (options: ReadOptions = {}): Promise<File[]> =>
  withDeadline(options, (signal) => readFilesImpl({ signal }));

/** Write grouped MIME representations with optional cancellation and deadline. */
export const copyItems = (
  items: readonly ClipboardFormats[],
  options: ReadOptions = {},
): Promise<void> => withDeadline(options, (signal) => copyItemsImpl(items, { signal }));

/** Read grouped MIME representations with optional cancellation and deadline. */
export const readClipboard = (options: ReadOptions = {}): Promise<ReadClipboardItem[]> =>
  withDeadline(options, (signal) => readClipboardImpl({ signal }));

/** Copy Markdown with a plain-text representation for compatible editors. */
export const copyMarkdown = (markdown: string, options: OperationOptions = {}): Promise<void> => {
  if (!getCapabilities().asyncWriteItems) return copyToClipboard(markdown, options);
  return copyItems([{ 'text/markdown': markdown, 'text/plain': markdown }], options);
};

/** Read Markdown when available, falling back to plain clipboard text. */
export const readMarkdown = async (options: ReadOptions = {}): Promise<string> => {
  if (getCapabilities().asyncReadItems) {
    const items = await readClipboard(options);
    for (const item of items) {
      if (item['text/markdown']) return item['text/markdown'].text();
    }
    for (const item of items) {
      if (item['text/plain']) return item['text/plain'].text();
    }
  }
  return readText(options);
};

export type TableCell = string | number | boolean | null | undefined;
export type TableRows = readonly (readonly TableCell[])[];

export interface TableCopyOptions extends Omit<RichCopyOptions, 'html' | 'text'> {
  /** Format for the plain-text representation. HTML is also included. */
  format?: 'tsv' | 'csv';
}

const escapeCell = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const serializeTable = (rows: TableRows, format: 'tsv' | 'csv') => {
  const cells = rows.map((row) => row.map((cell) => String(cell ?? '')));
  const delimiter = format === 'csv' ? ',' : '\t';
  const text = cells
    .map((row) =>
      row
        .map((cell) =>
          cell.includes(delimiter) || /["\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell,
        )
        .join(delimiter),
    )
    .join('\r\n');
  const html = `<table>${cells
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeCell(cell)}</td>`).join('')}</tr>`)
    .join('')}</table>`;
  return { text, html };
};

/** Copy rows as a rich HTML table and a TSV or CSV text representation. */
export const copyTable = async (rows: TableRows, options: TableCopyOptions = {}): Promise<void> => {
  const { format = 'tsv', ...copyOptions } = options;
  const { text, html } = serializeTable(rows, format);
  return copyToClipboard(text, { ...copyOptions, text, html });
};

/**
 * Parse a pasted HTML table or delimited text. For text, tabs take precedence
 * over commas unless a format is specified.
 */
export const parseTable = (
  input: string | Pick<PasteContent, 'text' | 'html'>,
  format?: 'tsv' | 'csv',
): string[][] => {
  if (typeof input !== 'string' && input.html && typeof DOMParser !== 'undefined') {
    const table = new DOMParser().parseFromString(input.html, 'text/html').querySelector('table');
    if (table)
      return Array.from(table.rows, (row) =>
        Array.from(row.cells, (cell) => cell.textContent ?? ''),
      );
  }
  const text = typeof input === 'string' ? input : input.text;
  if (!text) return [];
  const delimiter = format === 'csv' ? ',' : format === 'tsv' || text.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (char === '\r' && text[i + 1] === '\n') i++;
    } else cell += char;
  }
  if (quoted) throw new FerryError('INVALID_PAYLOAD', 'ferry: unterminated quoted table cell');
  if (cell || row.length || !/[\r\n]$/.test(text)) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
};

export interface ReadTableOptions extends ReadOptions {
  /** Force CSV or TSV parsing for plain-text clipboard content. */
  format?: 'csv' | 'tsv';
}

/** Read the clipboard and parse an HTML table or delimited text. */
export const readTable = async (options: ReadTableOptions = {}): Promise<string[][]> => {
  if (getCapabilities().asyncReadItems) {
    const items = await readClipboard(options);
    for (const item of items) {
      const html = await item['text/html']?.text();
      const text = await item['text/plain']?.text();
      if (html || text) return parseTable({ html: html ?? '', text: text ?? '' }, options.format);
    }
  }
  return parseTable(await readText(options), options.format);
};

/** Write one arbitrary typed Blob to the clipboard. */
export const copyBlob = (
  blob: Blob,
  options: ReadOptions & { type?: string } = {},
): Promise<void> => {
  if (typeof Blob === 'undefined' || !(blob instanceof Blob)) {
    return Promise.reject(new FerryError('INVALID_PAYLOAD', 'ferry: copyBlob expects a Blob'));
  }
  const type = options.type ?? blob.type;
  if (!type) {
    return Promise.reject(
      new FerryError('INVALID_PAYLOAD', 'ferry: copyBlob requires a MIME type'),
    );
  }
  const payload = blob.type === type ? blob : new Blob([blob], { type });
  return copyItems([{ [type]: payload }], options);
};

/** Read the first clipboard Blob matching a MIME type. */
export const readBlob = async (type: string, options: ReadOptions = {}): Promise<Blob> => {
  if (!type.trim()) throw new FerryError('INVALID_PAYLOAD', 'ferry: readBlob requires a MIME type');
  const items = await readClipboard(options);
  const blob = items.find((item) => item[type])?.[type];
  if (!blob) throw new FerryError('INVALID_PAYLOAD', `ferry: clipboard has no ${type} payload`);
  return blob;
};

/** The portion of a paste event used by the framework adapters. */
export interface PasteEventLike {
  clipboardData: DataTransfer | null;
  preventDefault(): void;
}

export interface PasteHookOptions {
  /** Called synchronously after extracting the paste content. */
  onPaste?: (content: PasteContent, event: PasteEventLike) => void;
}

export interface ListenPasteOptions {
  /** Cancel the browser's default paste behavior before calling the handler. */
  preventDefault?: boolean;
}

/** Attach a synchronous paste handler and return a function that removes it. */
export const listenPaste = (
  target: EventTarget,
  handler: (content: PasteContent, event: PasteEventLike) => void,
  options: ListenPasteOptions = {},
): (() => void) => {
  const listener = (event: Event) => {
    const pasteEvent = event as ClipboardEvent;
    if (options.preventDefault) pasteEvent.preventDefault();
    handler(parsePaste(pasteEvent), pasteEvent);
  };
  target.addEventListener('paste', listener);
  return () => target.removeEventListener('paste', listener);
};

export type ClipboardDefaults = Omit<RichCopyOptions, 'html' | 'text'>;

export interface ClipboardClientOptions extends ClipboardDefaults {
  /** Maximum number of successful text and rich-text copies retained in memory. Zero disables history. */
  historyLimit?: number;
}

export interface ClipboardHistoryEntry {
  id: number;
  text: string;
  html?: string;
  createdAt: number;
}

/** Create a reusable clipboard client with overridable operation defaults. */
export const createClipboard = (clientOptions: ClipboardClientOptions = {}) => {
  const { historyLimit: requestedLimit = 0, ...defaults } = clientOptions;
  const limit = Number.isFinite(requestedLimit) ? Math.max(0, Math.floor(requestedLimit)) : 0;
  let nextHistoryId = 1;
  const entries: ClipboardHistoryEntry[] = [];
  const remember = (text: string, html?: string): void => {
    if (!limit) return;
    entries.push({
      id: nextHistoryId++,
      text,
      ...(html === undefined ? {} : { html }),
      createdAt: Date.now(),
    });
    if (entries.length > limit) entries.splice(0, entries.length - limit);
  };
  const copyOptions = (content: string, options: CopyOptions = false): RichCopyOptions => ({
    ...defaults,
    ...(options === true
      ? { html: content, text: content }
      : typeof options === 'object'
        ? options
        : {}),
  });
  return {
    copy: async (content: string, options?: CopyOptions) => {
      const resolved = copyOptions(content, options);
      await copyToClipboard(content, resolved);
      remember(resolved.text ?? content, resolved.html ?? (options === true ? content : undefined));
    },
    copyWithResult: async (content: string, options?: CopyOptions) => {
      const resolved = copyOptions(content, options);
      const result = await copyWithResult(content, resolved);
      remember(resolved.text ?? content, resolved.html ?? (options === true ? content : undefined));
      return result;
    },
    copyItems: async (items: readonly ClipboardFormats[], options: ReadOptions = {}) => {
      await copyItems(items, { ...defaults, ...options });
      const first = items[0];
      if (typeof first?.['text/plain'] === 'string') {
        remember(
          first['text/plain'],
          typeof first['text/html'] === 'string' ? first['text/html'] : undefined,
        );
      }
    },
    copyCanvas: (canvas: HTMLCanvasElement, options: OperationOptions = {}) =>
      copyCanvas(canvas, { ...defaults, ...options }),
    copyBlob: (blob: Blob, options: ReadOptions & { type?: string } = {}) =>
      copyBlob(blob, { ...defaults, ...options }),
    readBlob: (type: string, options: ReadOptions = {}) =>
      readBlob(type, { ...defaults, ...options }),
    copyImage: (
      source: Parameters<typeof copyImage>[0],
      options: Parameters<typeof copyImage>[1] = {},
    ) => copyImage(source, { ...defaults, ...options }),
    copyJson: async (value: unknown, pretty = false, options: RichCopyOptions = {}) => {
      const json = JSON.stringify(value, null, pretty ? 2 : undefined);
      await copyJson(value, pretty, { ...defaults, ...options });
      if (json !== undefined) remember(json);
    },
    copyElement: async (element: Element, options: RichCopyOptions = {}) => {
      await copyElement(element, { ...defaults, ...options });
      remember(options.text ?? element.textContent ?? '', options.html ?? element.outerHTML);
    },
    copyTable: async (rows: TableRows, options: TableCopyOptions = {}) => {
      await copyTable(rows, { ...defaults, ...options });
      const { text, html } = serializeTable(rows, options.format ?? 'tsv');
      remember(text, html);
    },
    readText: (options: ReadOptions = {}) => readText({ ...defaults, ...options }),
    readJson: <T = unknown>(options: ReadOptions = {}) => readJson<T>({ ...defaults, ...options }),
    readHtml: (options: ReadOptions = {}) => readHtml({ ...defaults, ...options }),
    readImage: (options: ReadOptions = {}) => readImage({ ...defaults, ...options }),
    readFiles: (options: ReadOptions = {}) => readFiles({ ...defaults, ...options }),
    readClipboard: (options: ReadOptions = {}) => readClipboard({ ...defaults, ...options }),
    clear: (options: ReadOptions = {}) => clear({ ...defaults, ...options }),
    getHistory: (): ClipboardHistoryEntry[] => entries.map((entry) => ({ ...entry })),
    clearHistory: (): void => {
      entries.length = 0;
    },
    replay: async (id: number, options: RichCopyOptions = {}) => {
      const entry = entries.find((candidate) => candidate.id === id);
      if (!entry)
        throw new FerryError('INVALID_PAYLOAD', 'ferry: clipboard history entry was not found');
      await copyToClipboard(entry.text, {
        ...defaults,
        ...(entry.html ? { html: entry.html } : {}),
        ...options,
      });
      return entry;
    },
  };
};

/** Copy a canvas bitmap as PNG while preserving the original user gesture. */
export const copyCanvas = (
  canvas: HTMLCanvasElement,
  options: OperationOptions = {},
): Promise<void> => {
  if (!canvas || typeof canvas.toBlob !== 'function') {
    return Promise.reject(new FerryError('INVALID_PAYLOAD', 'ferry: copyCanvas expects a canvas'));
  }
  return copyImage(
    () =>
      new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) =>
            blob
              ? resolve(blob)
              : reject(
                  new FerryError(
                    'INVALID_PAYLOAD',
                    'ferry: the canvas could not be encoded as PNG',
                  ),
                ),
          'image/png',
        );
      }),
    { ...options, type: 'image/png' },
  );
};

/** MIME type used for a named Ferry JSON clipboard payload. */
export const typedMimeType = (name: string): string => {
  if (!/^[a-z0-9][a-z0-9.+-]{0,62}$/i.test(name)) {
    throw new FerryError(
      'INVALID_PAYLOAD',
      'ferry: typed MIME name must use letters, digits, dot, plus or hyphen',
    );
  }
  return `application/vnd.ferry.${name.toLowerCase()}+json`;
};

/** Serialize a typed JSON payload into custom and plain-text clipboard formats. */
export const copyTyped = async <T>(
  name: string,
  value: T,
  options: OperationOptions = {},
): Promise<void> => {
  const mime = typedMimeType(name);
  let json: string | undefined;
  try {
    json = JSON.stringify(value);
  } catch (err) {
    throw new FerryError(
      'INVALID_PAYLOAD',
      `ferry: typed value is not JSON-serializable (${(err as Error).message})`,
    );
  }
  if (json === undefined)
    throw new FerryError('INVALID_PAYLOAD', 'ferry: typed value is not JSON-serializable');
  return copyItems([{ [mime]: json, 'text/plain': json }], options);
};

/** Read and parse the first matching typed JSON payload from the clipboard. */
export const readTyped = async <T>(name: string, options: ReadOptions = {}): Promise<T> => {
  const mime = typedMimeType(name);
  const items = await readClipboard(options);
  const blob = items.find((item) => item[mime])?.[mime];
  if (!blob) throw new FerryError('INVALID_PAYLOAD', `ferry: clipboard has no ${mime} payload`);
  try {
    return JSON.parse(await blob.text()) as T;
  } catch {
    throw new FerryError('INVALID_PAYLOAD', `ferry: clipboard ${mime} payload is not valid JSON`);
  }
};
