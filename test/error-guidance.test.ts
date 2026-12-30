import { describe, expect, it } from 'bun:test';
import { FerryError, getErrorGuidance, type FerryErrorCode } from '../src/index';

const codes: FerryErrorCode[] = [
  'UNSUPPORTED',
  'PERMISSION_DENIED',
  'COPY_FAILED',
  'INVALID_PAYLOAD',
  'FETCH_FAILED',
  'ABORTED',
];

describe('getErrorGuidance', () => {
  for (const code of codes) {
    it(`provides recovery guidance for ${code}`, () => {
      const result = getErrorGuidance(new FerryError(code, 'original message'));
      expect(result.code).toBe(code);
      expect(result.title.length).toBeGreaterThan(0);
      expect(result.description.length).toBeGreaterThan(0);
      expect(result.suggestions.length).toBeGreaterThan(0);
    });
  }

  it('does not change Ferry errors or their codes', () => {
    const error = new FerryError('COPY_FAILED', 'keep this message');
    getErrorGuidance(error);
    expect(error.message).toBe('keep this message');
    expect(error.code).toBe('COPY_FAILED');
  });

  it('returns safe fallback guidance for unknown values without throwing', () => {
    expect(getErrorGuidance(new Error('external'))).toMatchObject({ code: 'UNKNOWN' });
    expect(getErrorGuidance('unknown')).toMatchObject({ code: 'UNKNOWN' });
    expect(getErrorGuidance(null)).toMatchObject({ code: 'UNKNOWN' });
    const malformed = new Proxy(
      {},
      {
        get: () => {
          throw new Error('getter failed');
        },
      },
    );
    expect(getErrorGuidance(malformed).code).toBe('UNKNOWN');
  });

  it('accepts Ferry-like error codes from other realms', () => {
    expect(getErrorGuidance({ code: 'ABORTED', message: 'external' }).code).toBe('ABORTED');
  });
});
