import type { FerryErrorCode } from './index';

export interface ErrorGuidance {
  /** Stable Ferry error code, or UNKNOWN for errors from outside Ferry. */
  code: FerryErrorCode | 'UNKNOWN';
  title: string;
  description: string;
  suggestions: string[];
}

const guidance: Record<FerryErrorCode, Omit<ErrorGuidance, 'code'>> = {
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

const unknownGuidance: ErrorGuidance = {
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
      if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(guidance, code)) {
        const known = code as FerryErrorCode;
        return { code: known, ...guidance[known], suggestions: [...guidance[known].suggestions] };
      }
    }
  } catch {
    // Malformed or proxied unknown values use the safe fallback below.
  }
  return { ...unknownGuidance, suggestions: [...unknownGuidance.suggestions] };
};
