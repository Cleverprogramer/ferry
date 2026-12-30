import type { CopyOptions, RichCopyOptions } from './index';

export type HookCopyDefaults = Omit<RichCopyOptions, 'html' | 'text'>;

export const resolveHookCopyOptions = (
  content: string,
  defaults: HookCopyDefaults,
  options?: CopyOptions,
): CopyOptions => {
  if (options === true) return { ...defaults, html: content, text: content };
  return { ...defaults, ...(typeof options === 'object' && options !== null ? options : {}) };
};
