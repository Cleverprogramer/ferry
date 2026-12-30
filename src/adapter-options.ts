import type { ClipboardHistoryEntry, CopyOptions, RichCopyOptions } from './index';

export type HookCopyDefaults = Omit<RichCopyOptions, 'html' | 'text'>;

export const resolveHookCopyOptions = (
  content: string,
  defaults: HookCopyDefaults,
  options?: CopyOptions,
): RichCopyOptions => {
  if (options === true) return { ...defaults, html: content, text: content };
  return { ...defaults, ...(typeof options === 'object' && options !== null ? options : {}) };
};

export const createClipboardHookHistory = (requestedLimit = 0) => {
  const limit = Number.isFinite(requestedLimit) ? Math.max(0, Math.floor(requestedLimit)) : 0;
  const entries: ClipboardHistoryEntry[] = [];
  let nextId = 1;

  return {
    record: (text: string, html?: string): ClipboardHistoryEntry[] => {
      if (!limit) return [];
      entries.push({
        id: nextId++,
        text,
        ...(html === undefined ? {} : { html }),
        createdAt: Date.now(),
      });
      if (entries.length > limit) entries.splice(0, entries.length - limit);
      return entries.map((entry) => ({ ...entry }));
    },
    find: (id: number): ClipboardHistoryEntry | undefined => {
      const entry = entries.find((candidate) => candidate.id === id);
      return entry ? { ...entry } : undefined;
    },
    get: (): ClipboardHistoryEntry[] => entries.map((entry) => ({ ...entry })),
    clear: (): void => {
      entries.length = 0;
    },
  };
};
