import { afterEach, describe, expect, it } from 'bun:test';
import { diagnoseClipboard, getCapabilities } from '../src/index';

const stubNav = (key: 'clipboard' | 'permissions', value: unknown) => {
  const original = Object.getOwnPropertyDescriptor(navigator, key);
  Object.defineProperty(navigator, key, { configurable: true, value });
  return () => {
    if (original) Object.defineProperty(navigator, key, original);
    else delete (navigator as unknown as Record<string, unknown>)[key];
  };
};

afterEach(() => {
  // Safety net; individual tests restore what they stub.
});

describe('getCapabilities', () => {
  it('reports available features when the full API surface is present', () => {
    // Install our own stubs: other test files' teardowns may have removed globals.
    const restoreClip = stubNav('clipboard', {
      writeText: async () => {},
      readText: async () => '',
      read: async () => [],
      write: async () => {},
    });
    const itemDesc = Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem');
    Object.defineProperty(globalThis, 'ClipboardItem', {
      configurable: true,
      value: class FakeClipboardItem {},
    });
    const caps = getCapabilities();
    expect(caps.asyncWrite).toBe(true);
    expect(caps.asyncRead).toBe(true);
    expect(caps.asyncItems).toBe(true);
    expect(caps.asyncReadItems).toBe(true);
    expect(caps.asyncWriteItems).toBe(true);
    expect(typeof caps.execCommand).toBe('boolean'); // happy-dom lacks execCommand
    expect(typeof caps.permissionsApi).toBe('boolean');
    restoreClip();
    if (itemDesc) Object.defineProperty(globalThis, 'ClipboardItem', itemDesc);
    else delete (globalThis as { ClipboardItem?: unknown }).ClipboardItem;
  });

  it('reflects a missing clipboard as all-false async flags', () => {
    const restore = stubNav('clipboard', undefined);
    const caps = getCapabilities();
    expect(caps.asyncWrite).toBe(false);
    expect(caps.asyncRead).toBe(false);
    expect(caps.asyncItems).toBe(false);
    expect(caps.asyncReadItems).toBe(false);
    expect(caps.asyncWriteItems).toBe(false);
    // execCommand availability is environment-dependent; flags above cover the regression
    restore();
  });

  it('distinguishes ClipboardItem read support from write support', () => {
    const itemDesc = Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem');
    Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: class {} });
    const restore = stubNav('clipboard', { read: async () => [] });
    expect(getCapabilities()).toMatchObject({
      asyncReadItems: true,
      asyncWriteItems: false,
      asyncItems: true,
    });
    restore();
    if (itemDesc) Object.defineProperty(globalThis, 'ClipboardItem', itemDesc);
    else delete (globalThis as { ClipboardItem?: unknown }).ClipboardItem;
  });

  it('treats a missing permissions API as unsupported', () => {
    const restore = stubNav('permissions', undefined);
    expect(getCapabilities().permissionsApi).toBe(false);
    restore();
  });
});

describe('diagnoseClipboard', () => {
  it('combines capabilities, secure context and permission state', async () => {
    const restoreClip = stubNav('clipboard', {
      writeText: async () => {},
      readText: async () => '',
    });
    const restorePermissions = stubNav('permissions', {
      query: async ({ name }: { name: string }) => ({
        state: name === 'clipboard-read' ? 'denied' : 'granted',
      }),
    });
    const secureDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'isSecureContext');
    Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: false });
    try {
      const report = await diagnoseClipboard();
      expect(report.secureContext).toBe(false);
      expect(report.supported).toBe(true);
      expect(report.capabilities.asyncWrite).toBe(true);
      expect(report.permissions).toEqual({ read: 'denied', write: 'granted' });
      expect(report.recommendations).toContain(
        'Use HTTPS or localhost to enable secure clipboard APIs.',
      );
      expect(report.recommendations).toContain(
        'Clipboard read permission is denied in this browser.',
      );
    } finally {
      restoreClip();
      restorePermissions();
      if (secureDescriptor) Object.defineProperty(globalThis, 'isSecureContext', secureDescriptor);
      else delete (globalThis as { isSecureContext?: unknown }).isSecureContext;
    }
  });

  it('returns an unsupported report when clipboard APIs are missing', async () => {
    const restoreClip = stubNav('clipboard', undefined);
    const restorePermissions = stubNav('permissions', undefined);
    try {
      const report = await diagnoseClipboard();
      expect(report.supported).toBe(getCapabilities().execCommand);
      expect(report.permissions).toEqual({ read: 'unsupported', write: 'unsupported' });
      expect(report.recommendations).toContain(
        'This environment does not expose asynchronous clipboard reads.',
      );
    } finally {
      restoreClip();
      restorePermissions();
    }
  });
});
